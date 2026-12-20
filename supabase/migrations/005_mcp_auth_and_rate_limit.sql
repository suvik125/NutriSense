-- =============================================================================
-- NutriSense — Dynamic MCP Personal Access Keys & Zero-Bloat Rate Limiter (Hardened v2)
-- Migration: 005_mcp_auth_and_rate_limit.sql
-- Run this script in Supabase Dashboard -> SQL Editor -> New Query -> Run.
-- Safe & idempotent: does not alter or drop any existing NutriSense / FitJourney data.
--
-- Security Guarantees:
--   1. Raw tokens are NEVER stored — only 64-char lowercase SHA-256 hex hashes.
--   2. Rate limits (30/min, 500/day, 120 writes/day) are enforced PER USER ACCOUNT
--      in `public.mcp_user_quotas` (inaccessible to client writes), so rotating/deleting
--      keys cannot reset or bypass anti-spam quotas.
--   3. Integrity trigger `protect_mcp_api_key_integrity` prevents authenticated clients
--      from tampering with counters, hashes, expiry, user_id, or un-revoking a revoked key.
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- -----------------------------------------------------------------------------
-- 1. public.mcp_api_keys
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.mcp_api_keys (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  label TEXT NOT NULL DEFAULT 'Personal AI Key'
    CHECK (char_length(trim(label)) BETWEEN 1 AND 80),
  key_prefix TEXT NOT NULL
    CHECK (char_length(key_prefix) BETWEEN 8 AND 36),
  token_hash TEXT NOT NULL UNIQUE
    CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  scopes TEXT[] NOT NULL DEFAULT ARRAY['read', 'write']::TEXT[]
    CHECK (scopes <@ ARRAY['read', 'write']::TEXT[]),
  is_revoked BOOLEAN NOT NULL DEFAULT false,
  expires_at TIMESTAMPTZ,
  last_used_at TIMESTAMPTZ,
  minute_window_start TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  minute_count INTEGER NOT NULL DEFAULT 0 CHECK (minute_count >= 0),
  day_window_date DATE NOT NULL DEFAULT (timezone('utc', now()))::DATE,
  day_count INTEGER NOT NULL DEFAULT 0 CHECK (day_count >= 0),
  day_write_count INTEGER NOT NULL DEFAULT 0 CHECK (day_write_count >= 0),
  total_requests BIGINT NOT NULL DEFAULT 0 CHECK (total_requests >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

CREATE INDEX IF NOT EXISTS idx_mcp_api_keys_user_created
  ON public.mcp_api_keys (user_id, is_revoked, created_at DESC);

DROP TRIGGER IF EXISTS trg_mcp_api_keys_updated_at ON public.mcp_api_keys;
CREATE TRIGGER trg_mcp_api_keys_updated_at
  BEFORE UPDATE ON public.mcp_api_keys
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- -----------------------------------------------------------------------------
-- 2. public.mcp_user_quotas (1 row per user — immune to key deletion/rotation bypass)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.mcp_user_quotas (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  minute_window_start TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  minute_count INTEGER NOT NULL DEFAULT 0 CHECK (minute_count >= 0),
  day_window_date DATE NOT NULL DEFAULT (timezone('utc', now()))::DATE,
  day_count INTEGER NOT NULL DEFAULT 0 CHECK (day_count >= 0),
  day_write_count INTEGER NOT NULL DEFAULT 0 CHECK (day_write_count >= 0),
  total_requests BIGINT NOT NULL DEFAULT 0 CHECK (total_requests >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

ALTER TABLE public.mcp_user_quotas ENABLE ROW LEVEL SECURITY;

-- Users may only read their own quota summary; NO client INSERT/UPDATE/DELETE policies exist
DROP POLICY IF EXISTS "mcp_user_quotas_select_own" ON public.mcp_user_quotas;
CREATE POLICY "mcp_user_quotas_select_own" ON public.mcp_user_quotas
  FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) = user_id);

-- -----------------------------------------------------------------------------
-- 3. Cap active keys at 5 per user & lock immutable columns against DevTools tampering
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enforce_mcp_active_key_limit()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_active_count INTEGER;
BEGIN
  SELECT count(*)
    INTO v_active_count
    FROM public.mcp_api_keys
   WHERE user_id = NEW.user_id
     AND is_revoked = false
     AND (expires_at IS NULL OR expires_at > timezone('utc', now()));

  IF v_active_count >= 5 THEN
    RAISE EXCEPTION 'Maximum 5 active MCP tokens allowed per account. Revoke an unused token first.'
      USING ERRCODE = 'P0001';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_mcp_api_keys_max_active ON public.mcp_api_keys;
CREATE TRIGGER trg_mcp_api_keys_max_active
  BEFORE INSERT ON public.mcp_api_keys
  FOR EACH ROW EXECUTE FUNCTION public.enforce_mcp_active_key_limit();

CREATE OR REPLACE FUNCTION public.protect_mcp_api_key_integrity()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_role TEXT := COALESCE(current_setting('role', true), '');
BEGIN
  -- Trusted server RPC running as SECURITY DEFINER postgres/supabase_admin or service_role
  IF v_role = 'service_role' OR current_user IN ('postgres', 'supabase_admin') THEN
    IF TG_OP = 'UPDATE' AND OLD.is_revoked = true AND NEW.is_revoked = false THEN
      RAISE EXCEPTION 'Revoked MCP tokens cannot be reactivated.' USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    -- Force clean initial telemetry & prevent forged counters/revocation state on client insert
    NEW.label := regexp_replace(trim(COALESCE(NEW.label, 'Personal AI Key')), '[<>]', '', 'g');
    IF char_length(NEW.label) = 0 THEN
      NEW.label := 'Personal AI Key';
    END IF;
    NEW.is_revoked := false;
    NEW.last_used_at := NULL;
    NEW.minute_window_start := timezone('utc', now());
    NEW.minute_count := 0;
    NEW.day_window_date := (timezone('utc', now()))::DATE;
    NEW.day_count := 0;
    NEW.day_write_count := 0;
    NEW.total_requests := 0;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    -- Clients can ONLY update `label` or set `is_revoked = true` (one-way revocation)
    IF NEW.user_id IS DISTINCT FROM OLD.user_id
       OR NEW.token_hash IS DISTINCT FROM OLD.token_hash
       OR NEW.key_prefix IS DISTINCT FROM OLD.key_prefix
       OR NEW.scopes IS DISTINCT FROM OLD.scopes
       OR NEW.expires_at IS DISTINCT FROM OLD.expires_at THEN
      RAISE EXCEPTION 'Immutable MCP token fields cannot be modified.' USING ERRCODE = '42501';
    END IF;

    IF OLD.is_revoked = true AND NEW.is_revoked = false THEN
      RAISE EXCEPTION 'Revoked MCP tokens cannot be reactivated. Generate a new token instead.'
        USING ERRCODE = '42501';
    END IF;

    -- Preserve server-managed telemetry columns unconditionally
    NEW.label := regexp_replace(trim(COALESCE(NEW.label, OLD.label)), '[<>]', '', 'g');
    IF char_length(NEW.label) = 0 THEN
      NEW.label := OLD.label;
    END IF;
    NEW.last_used_at := OLD.last_used_at;
    NEW.minute_window_start := OLD.minute_window_start;
    NEW.minute_count := OLD.minute_count;
    NEW.day_window_date := OLD.day_window_date;
    NEW.day_count := OLD.day_count;
    NEW.day_write_count := OLD.day_write_count;
    NEW.total_requests := OLD.total_requests;
    NEW.created_at := OLD.created_at;
    RETURN NEW;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_mcp_api_keys_integrity ON public.mcp_api_keys;
CREATE TRIGGER trg_mcp_api_keys_integrity
  BEFORE INSERT OR UPDATE ON public.mcp_api_keys
  FOR EACH ROW EXECUTE FUNCTION public.protect_mcp_api_key_integrity();

-- -----------------------------------------------------------------------------
-- 4. Strict Row-Level Security (RLS) on public.mcp_api_keys
-- -----------------------------------------------------------------------------
ALTER TABLE public.mcp_api_keys ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "mcp_api_keys_select_own" ON public.mcp_api_keys;
CREATE POLICY "mcp_api_keys_select_own" ON public.mcp_api_keys
  FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "mcp_api_keys_insert_own" ON public.mcp_api_keys;
CREATE POLICY "mcp_api_keys_insert_own" ON public.mcp_api_keys
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "mcp_api_keys_update_own" ON public.mcp_api_keys;
CREATE POLICY "mcp_api_keys_update_own" ON public.mcp_api_keys
  FOR UPDATE TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "mcp_api_keys_delete_own" ON public.mcp_api_keys;
CREATE POLICY "mcp_api_keys_delete_own" ON public.mcp_api_keys
  FOR DELETE TO authenticated
  USING ((SELECT auth.uid()) = user_id);

-- -----------------------------------------------------------------------------
-- 5. Atomic Account-Scoped Quota Consumer Helper + Key Verification RPC
-- Executed ONLY by Vercel Server using SUPABASE_SERVICE_ROLE_KEY.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.consume_mcp_user_quota(
  p_user_id UUID,
  p_is_write BOOLEAN DEFAULT false,
  p_max_per_minute INTEGER DEFAULT 30,
  p_max_per_day INTEGER DEFAULT 500,
  p_max_writes_per_day INTEGER DEFAULT 120
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_now TIMESTAMPTZ := timezone('utc', now());
  v_today DATE := v_now::DATE;
  v_q public.mcp_user_quotas%ROWTYPE;
  v_min_start TIMESTAMPTZ;
  v_min_count INTEGER;
  v_day_date DATE;
  v_day_count INTEGER;
  v_day_writes INTEGER;
  v_elapsed_sec NUMERIC;
BEGIN
  INSERT INTO public.mcp_user_quotas (user_id, minute_window_start, day_window_date)
  VALUES (p_user_id, v_now, v_today)
  ON CONFLICT (user_id) DO NOTHING;

  SELECT *
    INTO v_q
    FROM public.mcp_user_quotas
   WHERE user_id = p_user_id
   FOR UPDATE;

  v_elapsed_sec := EXTRACT(EPOCH FROM (v_now - v_q.minute_window_start));
  IF v_elapsed_sec >= 60 OR v_elapsed_sec < 0 THEN
    v_min_start := v_now;
    v_min_count := 0;
  ELSE
    v_min_start := v_q.minute_window_start;
    v_min_count := v_q.minute_count;
  END IF;

  IF v_q.day_window_date IS DISTINCT FROM v_today THEN
    v_day_date := v_today;
    v_day_count := 0;
    v_day_writes := 0;
  ELSE
    v_day_date := v_q.day_window_date;
    v_day_count := v_q.day_count;
    v_day_writes := v_q.day_write_count;
  END IF;

  IF v_min_count >= p_max_per_minute THEN
    RETURN jsonb_build_object(
      'ok', false,
      'code', 'RATE_LIMIT_MINUTE',
      'message', format('Rate limit exceeded (%s requests/minute). Please wait briefly before retrying.', p_max_per_minute),
      'retry_after_sec', GREATEST(1, CEIL(60 - v_elapsed_sec)::INTEGER)
    );
  END IF;

  IF v_day_count >= p_max_per_day THEN
    RETURN jsonb_build_object(
      'ok', false,
      'code', 'RATE_LIMIT_DAY',
      'message', format('Daily MCP quota reached (%s requests/day). Quota resets at 00:00 UTC.', p_max_per_day),
      'retry_after_sec', 3600
    );
  END IF;

  IF p_is_write AND v_day_writes >= p_max_writes_per_day THEN
    RETURN jsonb_build_object(
      'ok', false,
      'code', 'RATE_LIMIT_WRITE',
      'message', format('Daily MCP write limit reached (%s updates/day). Read queries remain available.', p_max_writes_per_day),
      'retry_after_sec', 3600
    );
  END IF;

  v_min_count := v_min_count + 1;
  v_day_count := v_day_count + 1;
  IF p_is_write THEN
    v_day_writes := v_day_writes + 1;
  END IF;

  UPDATE public.mcp_user_quotas
     SET minute_window_start = v_min_start,
         minute_count = v_min_count,
         day_window_date = v_day_date,
         day_count = v_day_count,
         day_write_count = v_day_writes,
         total_requests = total_requests + 1,
         updated_at = v_now
   WHERE user_id = p_user_id;

  RETURN jsonb_build_object(
    'ok', true,
    'remaining_minute', GREATEST(0, p_max_per_minute - v_min_count),
    'remaining_day', GREATEST(0, p_max_per_day - v_day_count),
    'day_count', v_day_count,
    'day_write_count', v_day_writes
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.verify_and_consume_mcp_key(
  p_token_hash TEXT,
  p_is_write BOOLEAN DEFAULT false,
  p_max_per_minute INTEGER DEFAULT 30,
  p_max_per_day INTEGER DEFAULT 500,
  p_max_writes_per_day INTEGER DEFAULT 120
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_now TIMESTAMPTZ := timezone('utc', now());
  v_today DATE := v_now::DATE;
  v_clean_hash TEXT := lower(trim(COALESCE(p_token_hash, '')));
  v_key public.mcp_api_keys%ROWTYPE;
  v_quota JSONB;
BEGIN
  IF v_clean_hash !~ '^[0-9a-f]{64}$' THEN
    RETURN jsonb_build_object(
      'ok', false,
      'code', 'INVALID_TOKEN',
      'message', 'Invalid MCP token format.'
    );
  END IF;

  SELECT *
    INTO v_key
    FROM public.mcp_api_keys
   WHERE token_hash = v_clean_hash
   FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'ok', false,
      'code', 'INVALID_TOKEN',
      'message', 'MCP token not recognized. Generate a valid token from NutriSense Profile -> MCP & AI Connect.'
    );
  END IF;

  IF v_key.is_revoked THEN
    RETURN jsonb_build_object(
      'ok', false,
      'code', 'REVOKED_TOKEN',
      'message', 'This MCP token has been revoked. Please generate a new token in NutriSense.'
    );
  END IF;

  IF v_key.expires_at IS NOT NULL AND v_key.expires_at <= v_now THEN
    RETURN jsonb_build_object(
      'ok', false,
      'code', 'EXPIRED_TOKEN',
      'message', 'This MCP token has expired. Please generate a fresh token in NutriSense.'
    );
  END IF;

  IF p_is_write AND NOT ('write' = ANY(v_key.scopes)) THEN
    RETURN jsonb_build_object(
      'ok', false,
      'code', 'INSUFFICIENT_SCOPE',
      'message', 'This MCP token is read-only and cannot modify NutriSense records.'
    );
  END IF;

  -- Enforce account-wide rate limits (immune to key rotation)
  v_quota := public.consume_mcp_user_quota(
    v_key.user_id,
    p_is_write,
    p_max_per_minute,
    p_max_per_day,
    p_max_writes_per_day
  );

  IF COALESCE((v_quota ->> 'ok')::BOOLEAN, false) = false THEN
    RETURN v_quota;
  END IF;

  -- Update per-key usage telemetry for Profile UI display
  UPDATE public.mcp_api_keys
     SET day_window_date = v_today,
         day_count = CASE WHEN day_window_date IS DISTINCT FROM v_today THEN 1 ELSE day_count + 1 END,
         day_write_count = CASE
           WHEN day_window_date IS DISTINCT FROM v_today THEN (CASE WHEN p_is_write THEN 1 ELSE 0 END)
           ELSE day_write_count + (CASE WHEN p_is_write THEN 1 ELSE 0 END)
         END,
         total_requests = total_requests + 1,
         last_used_at = v_now
   WHERE id = v_key.id;

  RETURN jsonb_build_object(
    'ok', true,
    'user_id', v_key.user_id,
    'key_id', v_key.id,
    'label', v_key.label,
    'scopes', to_jsonb(v_key.scopes),
    'remaining_minute', (v_quota ->> 'remaining_minute')::INTEGER,
    'remaining_day', (v_quota ->> 'remaining_day')::INTEGER
  );
END;
$$;

REVOKE ALL ON FUNCTION public.consume_mcp_user_quota(UUID, BOOLEAN, INTEGER, INTEGER, INTEGER)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_mcp_user_quota(UUID, BOOLEAN, INTEGER, INTEGER, INTEGER)
  TO service_role;

REVOKE ALL ON FUNCTION public.verify_and_consume_mcp_key(TEXT, BOOLEAN, INTEGER, INTEGER, INTEGER)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.verify_and_consume_mcp_key(TEXT, BOOLEAN, INTEGER, INTEGER, INTEGER)
  TO service_role;
