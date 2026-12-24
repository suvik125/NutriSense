-- =============================================================================
-- NutriSense AI Copilot — Multi-Session Chat History Migration
-- Safe, Idempotent Migration for Supabase Dashboard -> SQL Editor
-- =============================================================================
-- Adds:
--   1. public.ai_chat_sessions (user-owned conversation headers + RLS + index)
--   2. public.ai_chat_messages.session_id FK (ON DELETE CASCADE + indexes)
--   3. Safe cleanup of orphaned empty welcome-only rows
--   4. Zero-loss migration of any real legacy messages into "Previous Conversation"
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- -----------------------------------------------------------------------------
-- 1. Create public.ai_chat_sessions
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ai_chat_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title TEXT NOT NULL DEFAULT 'New Chat',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Fast sidebar query index: latest sessions per user
CREATE INDEX IF NOT EXISTS idx_ai_chat_sessions_user_updated
  ON public.ai_chat_sessions (user_id, updated_at DESC);

-- Ensure updated_at trigger stays idempotent
CREATE OR REPLACE FUNCTION public.handle_ai_chat_sessions_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_ai_chat_sessions_updated_at ON public.ai_chat_sessions;
CREATE TRIGGER trg_ai_chat_sessions_updated_at
  BEFORE UPDATE ON public.ai_chat_sessions
  FOR EACH ROW EXECUTE FUNCTION public.handle_ai_chat_sessions_updated_at();

-- -----------------------------------------------------------------------------
-- 2. Enable Strict Per-User Row Level Security (RLS) on public.ai_chat_sessions
-- -----------------------------------------------------------------------------
ALTER TABLE public.ai_chat_sessions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "ai_chat_sessions_select_own" ON public.ai_chat_sessions;
CREATE POLICY "ai_chat_sessions_select_own" ON public.ai_chat_sessions
  FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "ai_chat_sessions_insert_own" ON public.ai_chat_sessions;
CREATE POLICY "ai_chat_sessions_insert_own" ON public.ai_chat_sessions
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "ai_chat_sessions_update_own" ON public.ai_chat_sessions;
CREATE POLICY "ai_chat_sessions_update_own" ON public.ai_chat_sessions
  FOR UPDATE TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "ai_chat_sessions_delete_own" ON public.ai_chat_sessions;
CREATE POLICY "ai_chat_sessions_delete_own" ON public.ai_chat_sessions
  FOR DELETE TO authenticated
  USING ((SELECT auth.uid()) = user_id);

-- -----------------------------------------------------------------------------
-- 3. Safely Alter public.ai_chat_messages (Zero Data Loss)
-- -----------------------------------------------------------------------------
ALTER TABLE public.ai_chat_messages
  ADD COLUMN IF NOT EXISTS session_id UUID REFERENCES public.ai_chat_sessions(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS idx_ai_chat_messages_session_created
  ON public.ai_chat_messages (session_id, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_ai_chat_messages_user_session
  ON public.ai_chat_messages (user_id, session_id);

-- Keep RLS enabled and verify existing per-user policies remain intact
ALTER TABLE public.ai_chat_messages ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'ai_chat_messages'
      AND policyname = 'ai_chat_messages_select_own'
  ) THEN
    CREATE POLICY "ai_chat_messages_select_own" ON public.ai_chat_messages
      FOR SELECT TO authenticated
      USING ((SELECT auth.uid()) = user_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'ai_chat_messages'
      AND policyname = 'ai_chat_messages_insert_own'
  ) THEN
    CREATE POLICY "ai_chat_messages_insert_own" ON public.ai_chat_messages
      FOR INSERT TO authenticated
      WITH CHECK ((SELECT auth.uid()) = user_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'ai_chat_messages'
      AND policyname = 'ai_chat_messages_update_own'
  ) THEN
    CREATE POLICY "ai_chat_messages_update_own" ON public.ai_chat_messages
      FOR UPDATE TO authenticated
      USING ((SELECT auth.uid()) = user_id)
      WITH CHECK ((SELECT auth.uid()) = user_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'ai_chat_messages'
      AND policyname = 'ai_chat_messages_delete_own'
  ) THEN
    CREATE POLICY "ai_chat_messages_delete_own" ON public.ai_chat_messages
      FOR DELETE TO authenticated
      USING ((SELECT auth.uid()) = user_id);
  END IF;
END
$$;

-- -----------------------------------------------------------------------------
-- 4. Clean Up Orphaned Empty Welcome Rows & Migrate Legacy Conversations Safely
-- -----------------------------------------------------------------------------
-- 4a. Delete ONLY orphaned duplicate welcome messages (never deletes real chats)
DELETE FROM public.ai_chat_messages
WHERE session_id IS NULL
  AND role = 'assistant'
  AND message_text LIKE 'Hello! I am **NutriSense AI Copilot**%';

-- 4b. Attach any remaining real legacy messages (session_id IS NULL) to one
--     "Previous Conversation" session per affected user so zero history is lost.
DO $$
DECLARE
  rec RECORD;
  v_session_id UUID;
BEGIN
  FOR rec IN
    SELECT
      user_id,
      MIN(created_at) AS first_msg_at,
      MAX(created_at) AS last_msg_at
    FROM public.ai_chat_messages
    WHERE session_id IS NULL
    GROUP BY user_id
  LOOP
    INSERT INTO public.ai_chat_sessions (user_id, title, created_at, updated_at)
    VALUES (
      rec.user_id,
      'Previous Conversation',
      COALESCE(rec.first_msg_at, NOW()),
      COALESCE(rec.last_msg_at, NOW())
    )
    RETURNING id INTO v_session_id;

    UPDATE public.ai_chat_messages
    SET session_id = v_session_id
    WHERE user_id = rec.user_id
      AND session_id IS NULL;
  END LOOP;
END
$$;
