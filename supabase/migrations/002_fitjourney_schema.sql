-- =============================================================================
-- NutriSense FitJourney — Additive Supabase PostgreSQL Schema & RLS Migration
-- Safe integration: does NOT alter, rename, or drop any existing NutriSense tables.
-- Run this migration in your Supabase Dashboard -> SQL Editor after 001_nutrisense_schema.sql.
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- -----------------------------------------------------------------------------
-- 1. exercise_profiles (1:1 with auth.users, complements user_health_profiles)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.exercise_profiles (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  onboarding_completed BOOLEAN NOT NULL DEFAULT false,
  experience_level TEXT NOT NULL DEFAULT 'beginner'
    CHECK (experience_level IN ('beginner', 'intermediate', 'advanced')),
  preferred_days TEXT[] NOT NULL DEFAULT ARRAY['Mon','Wed','Fri','Sat']::TEXT[],
  available_minutes INTEGER NOT NULL DEFAULT 30 CHECK (available_minutes BETWEEN 15 AND 120),
  equipment TEXT NOT NULL DEFAULT 'no_equipment'
    CHECK (equipment IN ('no_equipment', 'home_equipment', 'dumbbells', 'resistance_bands', 'full_gym')),
  limitations TEXT[] NOT NULL DEFAULT '{}'::TEXT[],
  readiness_screening JSONB NOT NULL DEFAULT '{}'::JSONB,
  target_weight_kg NUMERIC(5, 1) CHECK (target_weight_kg IS NULL OR target_weight_kg BETWEEN 25 AND 300),
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

DROP TRIGGER IF EXISTS trg_exercise_profiles_updated_at ON public.exercise_profiles;
CREATE TRIGGER trg_exercise_profiles_updated_at
  BEFORE UPDATE ON public.exercise_profiles
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- -----------------------------------------------------------------------------
-- 2. exercise_library (Structured Exercise Reference Catalog)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.exercise_library (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('Strength', 'Cardio', 'Mobility', 'Warm-up', 'Cool-down', 'Recovery')),
  visual_key TEXT NOT NULL DEFAULT 'strength' CHECK (visual_key IN ('strength', 'cardio', 'mobility', 'core')),
  primary_muscle TEXT NOT NULL,
  secondary_muscles TEXT[] NOT NULL DEFAULT '{}'::TEXT[],
  difficulty TEXT NOT NULL CHECK (difficulty IN ('beginner', 'intermediate', 'advanced')),
  equipment TEXT NOT NULL CHECK (equipment IN ('no_equipment', 'home_equipment', 'dumbbells', 'resistance_bands', 'full_gym')),
  met_value NUMERIC(4, 2) NOT NULL DEFAULT 4.0 CHECK (met_value > 0),
  default_sets INTEGER NOT NULL DEFAULT 3 CHECK (default_sets BETWEEN 1 AND 10),
  default_reps INTEGER,
  default_duration_sec INTEGER,
  default_rest_sec INTEGER NOT NULL DEFAULT 45 CHECK (default_rest_sec >= 0),
  starting_position TEXT NOT NULL DEFAULT '',
  instructions JSONB NOT NULL DEFAULT '[]'::JSONB,
  correct_form JSONB NOT NULL DEFAULT '[]'::JSONB,
  common_mistakes JSONB NOT NULL DEFAULT '[]'::JSONB,
  safety_notes TEXT NOT NULL DEFAULT '',
  alternatives TEXT[] NOT NULL DEFAULT '{}'::TEXT[],
  contraindications TEXT[] NOT NULL DEFAULT '{}'::TEXT[],
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

-- -----------------------------------------------------------------------------
-- 3. workout_programs (Active & Historical Weekly Programs per User)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.workout_programs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  week_label TEXT NOT NULL DEFAULT 'Week 1',
  goal TEXT NOT NULL DEFAULT 'recomp',
  experience_level TEXT NOT NULL DEFAULT 'beginner',
  equipment TEXT NOT NULL DEFAULT 'no_equipment',
  is_active BOOLEAN NOT NULL DEFAULT true,
  is_deload BOOLEAN NOT NULL DEFAULT false,
  program_snapshot JSONB NOT NULL DEFAULT '{}'::JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

CREATE INDEX IF NOT EXISTS idx_workout_programs_user_active
  ON public.workout_programs (user_id, is_active, created_at DESC);

DROP TRIGGER IF EXISTS trg_workout_programs_updated_at ON public.workout_programs;
CREATE TRIGGER trg_workout_programs_updated_at
  BEFORE UPDATE ON public.workout_programs
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- -----------------------------------------------------------------------------
-- 4. workout_days (Mon-Sun days belonging to a workout_program)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.workout_days (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  program_id UUID NOT NULL REFERENCES public.workout_programs(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  day_name TEXT NOT NULL CHECK (day_name IN ('Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun')),
  day_number INTEGER NOT NULL CHECK (day_number BETWEEN 1 AND 7),
  is_rest_day BOOLEAN NOT NULL DEFAULT false,
  is_active_recovery BOOLEAN NOT NULL DEFAULT false,
  title TEXT NOT NULL,
  focus TEXT NOT NULL DEFAULT 'Full Body',
  estimated_minutes INTEGER NOT NULL DEFAULT 30 CHECK (estimated_minutes >= 0),
  estimated_calories INTEGER NOT NULL DEFAULT 0 CHECK (estimated_calories >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT uq_workout_days_program_day UNIQUE (program_id, day_name)
);

CREATE INDEX IF NOT EXISTS idx_workout_days_user_program
  ON public.workout_days (user_id, program_id);

-- -----------------------------------------------------------------------------
-- 5. workout_exercises (Ordered exercises inside a workout_day)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.workout_exercises (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workout_day_id UUID NOT NULL REFERENCES public.workout_days(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  exercise_id TEXT NOT NULL,
  name TEXT NOT NULL,
  order_index INTEGER NOT NULL DEFAULT 0,
  sets INTEGER NOT NULL DEFAULT 3 CHECK (sets >= 1),
  reps INTEGER,
  duration_sec INTEGER,
  rest_sec INTEGER NOT NULL DEFAULT 45 CHECK (rest_sec >= 0),
  met_value NUMERIC(4, 2) NOT NULL DEFAULT 4.0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

CREATE INDEX IF NOT EXISTS idx_workout_exercises_day_order
  ON public.workout_exercises (workout_day_id, order_index);
CREATE INDEX IF NOT EXISTS idx_workout_exercises_user
  ON public.workout_exercises (user_id);

-- -----------------------------------------------------------------------------
-- 6. workout_logs (Completed / Logged Workout Sessions per User)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.workout_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  program_id UUID REFERENCES public.workout_programs(id) ON DELETE SET NULL,
  workout_date DATE NOT NULL DEFAULT CURRENT_DATE,
  day_name TEXT NOT NULL DEFAULT 'Mon',
  title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('completed', 'in_progress', 'skipped')),
  duration_minutes INTEGER NOT NULL DEFAULT 0 CHECK (duration_minutes >= 0),
  estimated_calories INTEGER NOT NULL DEFAULT 0 CHECK (estimated_calories >= 0),
  difficulty_feedback TEXT NOT NULL DEFAULT 'just_right'
    CHECK (difficulty_feedback IN ('too_easy', 'just_right', 'too_hard')),
  notes TEXT NOT NULL DEFAULT '',
  exercises_snapshot JSONB NOT NULL DEFAULT '[]'::JSONB,
  completed_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

CREATE INDEX IF NOT EXISTS idx_workout_logs_user_date
  ON public.workout_logs (user_id, workout_date DESC, created_at DESC);

DROP TRIGGER IF EXISTS trg_workout_logs_updated_at ON public.workout_logs;
CREATE TRIGGER trg_workout_logs_updated_at
  BEFORE UPDATE ON public.workout_logs
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- -----------------------------------------------------------------------------
-- 7. exercise_progress (Per-exercise sets/reps/weight records & PR tracking)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.exercise_progress (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  workout_log_id UUID REFERENCES public.workout_logs(id) ON DELETE CASCADE,
  exercise_id TEXT NOT NULL,
  exercise_name TEXT NOT NULL,
  primary_muscle TEXT NOT NULL,
  completed_sets INTEGER NOT NULL DEFAULT 1 CHECK (completed_sets >= 0),
  actual_reps INTEGER,
  weight_kg NUMERIC(6, 2),
  duration_sec INTEGER,
  logged_date DATE NOT NULL DEFAULT CURRENT_DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

CREATE INDEX IF NOT EXISTS idx_exercise_progress_user_ex_date
  ON public.exercise_progress (user_id, exercise_id, logged_date DESC);

-- -----------------------------------------------------------------------------
-- 8. activity_calorie_logs (Separated Exercise Burn Logs: MET / Manual / Wearable)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.activity_calorie_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  workout_log_id UUID REFERENCES public.workout_logs(id) ON DELETE SET NULL,
  activity_name TEXT NOT NULL,
  calories INTEGER NOT NULL CHECK (calories >= 0),
  duration_minutes INTEGER NOT NULL DEFAULT 0 CHECK (duration_minutes >= 0),
  source TEXT NOT NULL DEFAULT 'formula_estimated'
    CHECK (source IN ('formula_estimated', 'manual', 'wearable_imported')),
  logged_date DATE NOT NULL DEFAULT CURRENT_DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

CREATE INDEX IF NOT EXISTS idx_activity_calorie_logs_user_date
  ON public.activity_calorie_logs (user_id, logged_date DESC);

-- -----------------------------------------------------------------------------
-- 9. body_measurements (Weight, Circumferences & Optional Body Fat History)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.body_measurements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  measured_date DATE NOT NULL DEFAULT CURRENT_DATE,
  weight_kg NUMERIC(5, 1) NOT NULL CHECK (weight_kg BETWEEN 25 AND 300),
  target_weight_kg NUMERIC(5, 1) CHECK (target_weight_kg IS NULL OR target_weight_kg BETWEEN 25 AND 300),
  waist_cm NUMERIC(5, 1) CHECK (waist_cm IS NULL OR waist_cm BETWEEN 40 AND 200),
  chest_cm NUMERIC(5, 1) CHECK (chest_cm IS NULL OR chest_cm BETWEEN 50 AND 200),
  arm_cm NUMERIC(5, 1) CHECK (arm_cm IS NULL OR arm_cm BETWEEN 15 AND 80),
  hip_cm NUMERIC(5, 1) CHECK (hip_cm IS NULL OR hip_cm BETWEEN 50 AND 220),
  body_fat_pct NUMERIC(4, 1) CHECK (body_fat_pct IS NULL OR body_fat_pct BETWEEN 4 AND 60),
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

CREATE INDEX IF NOT EXISTS idx_body_measurements_user_date
  ON public.body_measurements (user_id, measured_date DESC, created_at DESC);

DROP TRIGGER IF EXISTS trg_body_measurements_updated_at ON public.body_measurements;
CREATE TRIGGER trg_body_measurements_updated_at
  BEFORE UPDATE ON public.body_measurements
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- -----------------------------------------------------------------------------
-- 10. recovery_logs (Soreness, Fatigue, Pain Safety Notes, Mobility Check-ins)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.recovery_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  logged_date DATE NOT NULL DEFAULT CURRENT_DATE,
  soreness_level INTEGER NOT NULL DEFAULT 1 CHECK (soreness_level BETWEEN 1 AND 5),
  fatigue_level INTEGER NOT NULL DEFAULT 1 CHECK (fatigue_level BETWEEN 1 AND 5),
  pain_reported BOOLEAN NOT NULL DEFAULT false,
  affected_muscles TEXT[] NOT NULL DEFAULT '{}'::TEXT[],
  mobility_routine_completed TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

CREATE INDEX IF NOT EXISTS idx_recovery_logs_user_date
  ON public.recovery_logs (user_id, logged_date DESC);

-- -----------------------------------------------------------------------------
-- 11. workout_plan_proposals (Reviewable / User-Approvable Adaptive Plan Changes)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.workout_plan_proposals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  proposal_type TEXT NOT NULL
    CHECK (proposal_type IN ('increase_progression', 'maintain_steady', 'deload_recovery', 'rebalance_schedule')),
  title TEXT NOT NULL,
  rationale TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'dismissed')),
  proposed_payload JSONB NOT NULL DEFAULT '{}'::JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

CREATE INDEX IF NOT EXISTS idx_workout_plan_proposals_user_status
  ON public.workout_plan_proposals (user_id, status, created_at DESC);

DROP TRIGGER IF EXISTS trg_workout_plan_proposals_updated_at ON public.workout_plan_proposals;
CREATE TRIGGER trg_workout_plan_proposals_updated_at
  BEFORE UPDATE ON public.workout_plan_proposals
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- -----------------------------------------------------------------------------
-- 12. fitjourney_email_preferences & fitjourney_email_deliveries (n8n + Gmail Phase 3)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.fitjourney_email_preferences (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  weekly_workout_plan BOOLEAN NOT NULL DEFAULT false,
  workout_reminder BOOLEAN NOT NULL DEFAULT false,
  weekly_progress_report BOOLEAN NOT NULL DEFAULT false,
  missed_workout_reminder BOOLEAN NOT NULL DEFAULT false,
  adaptive_plan_update BOOLEAN NOT NULL DEFAULT false,
  timezone TEXT NOT NULL DEFAULT 'Asia/Dhaka',
  reminder_time TEXT NOT NULL DEFAULT '07:30',
  recipient_email TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

DROP TRIGGER IF EXISTS trg_fitjourney_email_preferences_updated_at ON public.fitjourney_email_preferences;
CREATE TRIGGER trg_fitjourney_email_preferences_updated_at
  BEFORE UPDATE ON public.fitjourney_email_preferences
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

CREATE TABLE IF NOT EXISTS public.fitjourney_email_deliveries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  workflow_type TEXT NOT NULL CHECK (
    workflow_type IN (
      'weekly_workout_plan',
      'workout_reminder',
      'weekly_progress_report',
      'missed_workout_reminder',
      'adaptive_plan_update'
    )
  ),
  idempotency_key TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'sent', 'unconfigured', 'failed')),
  response_message TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT uq_fitjourney_email_idempotency UNIQUE (user_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_fitjourney_email_deliveries_user_created
  ON public.fitjourney_email_deliveries (user_id, created_at DESC);

-- =============================================================================
-- 13. Row Level Security (RLS) — Strict Per-User Isolation via auth.uid()
-- =============================================================================

-- exercise_library: read-only reference catalog for authenticated & anon clients
ALTER TABLE public.exercise_library ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "exercise_library_select_all" ON public.exercise_library;
CREATE POLICY "exercise_library_select_all" ON public.exercise_library
  FOR SELECT TO authenticated, anon USING (true);

-- Helper macro pattern applied explicitly to every user-owned FitJourney table
ALTER TABLE public.exercise_profiles ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "exercise_profiles_select_own" ON public.exercise_profiles;
DROP POLICY IF EXISTS "exercise_profiles_insert_own" ON public.exercise_profiles;
DROP POLICY IF EXISTS "exercise_profiles_update_own" ON public.exercise_profiles;
DROP POLICY IF EXISTS "exercise_profiles_delete_own" ON public.exercise_profiles;
CREATE POLICY "exercise_profiles_select_own" ON public.exercise_profiles FOR SELECT TO authenticated USING ((SELECT auth.uid()) = user_id);
CREATE POLICY "exercise_profiles_insert_own" ON public.exercise_profiles FOR INSERT TO authenticated WITH CHECK ((SELECT auth.uid()) = user_id);
CREATE POLICY "exercise_profiles_update_own" ON public.exercise_profiles FOR UPDATE TO authenticated USING ((SELECT auth.uid()) = user_id) WITH CHECK ((SELECT auth.uid()) = user_id);
CREATE POLICY "exercise_profiles_delete_own" ON public.exercise_profiles FOR DELETE TO authenticated USING ((SELECT auth.uid()) = user_id);

ALTER TABLE public.workout_programs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "workout_programs_select_own" ON public.workout_programs;
DROP POLICY IF EXISTS "workout_programs_insert_own" ON public.workout_programs;
DROP POLICY IF EXISTS "workout_programs_update_own" ON public.workout_programs;
DROP POLICY IF EXISTS "workout_programs_delete_own" ON public.workout_programs;
CREATE POLICY "workout_programs_select_own" ON public.workout_programs FOR SELECT TO authenticated USING ((SELECT auth.uid()) = user_id);
CREATE POLICY "workout_programs_insert_own" ON public.workout_programs FOR INSERT TO authenticated WITH CHECK ((SELECT auth.uid()) = user_id);
CREATE POLICY "workout_programs_update_own" ON public.workout_programs FOR UPDATE TO authenticated USING ((SELECT auth.uid()) = user_id) WITH CHECK ((SELECT auth.uid()) = user_id);
CREATE POLICY "workout_programs_delete_own" ON public.workout_programs FOR DELETE TO authenticated USING ((SELECT auth.uid()) = user_id);

ALTER TABLE public.workout_days ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "workout_days_select_own" ON public.workout_days;
DROP POLICY IF EXISTS "workout_days_insert_own" ON public.workout_days;
DROP POLICY IF EXISTS "workout_days_update_own" ON public.workout_days;
DROP POLICY IF EXISTS "workout_days_delete_own" ON public.workout_days;
CREATE POLICY "workout_days_select_own" ON public.workout_days FOR SELECT TO authenticated USING ((SELECT auth.uid()) = user_id);
CREATE POLICY "workout_days_insert_own" ON public.workout_days FOR INSERT TO authenticated WITH CHECK (
  (SELECT auth.uid()) = user_id
  AND EXISTS (SELECT 1 FROM public.workout_programs wp WHERE wp.id = program_id AND wp.user_id = (SELECT auth.uid()))
);
CREATE POLICY "workout_days_update_own" ON public.workout_days FOR UPDATE TO authenticated USING ((SELECT auth.uid()) = user_id) WITH CHECK ((SELECT auth.uid()) = user_id);
CREATE POLICY "workout_days_delete_own" ON public.workout_days FOR DELETE TO authenticated USING ((SELECT auth.uid()) = user_id);

ALTER TABLE public.workout_exercises ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "workout_exercises_select_own" ON public.workout_exercises;
DROP POLICY IF EXISTS "workout_exercises_insert_own" ON public.workout_exercises;
DROP POLICY IF EXISTS "workout_exercises_update_own" ON public.workout_exercises;
DROP POLICY IF EXISTS "workout_exercises_delete_own" ON public.workout_exercises;
CREATE POLICY "workout_exercises_select_own" ON public.workout_exercises FOR SELECT TO authenticated USING ((SELECT auth.uid()) = user_id);
CREATE POLICY "workout_exercises_insert_own" ON public.workout_exercises FOR INSERT TO authenticated WITH CHECK (
  (SELECT auth.uid()) = user_id
  AND EXISTS (SELECT 1 FROM public.workout_days wd WHERE wd.id = workout_day_id AND wd.user_id = (SELECT auth.uid()))
);
CREATE POLICY "workout_exercises_update_own" ON public.workout_exercises FOR UPDATE TO authenticated USING ((SELECT auth.uid()) = user_id) WITH CHECK ((SELECT auth.uid()) = user_id);
CREATE POLICY "workout_exercises_delete_own" ON public.workout_exercises FOR DELETE TO authenticated USING ((SELECT auth.uid()) = user_id);

ALTER TABLE public.workout_logs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "workout_logs_select_own" ON public.workout_logs;
DROP POLICY IF EXISTS "workout_logs_insert_own" ON public.workout_logs;
DROP POLICY IF EXISTS "workout_logs_update_own" ON public.workout_logs;
DROP POLICY IF EXISTS "workout_logs_delete_own" ON public.workout_logs;
CREATE POLICY "workout_logs_select_own" ON public.workout_logs FOR SELECT TO authenticated USING ((SELECT auth.uid()) = user_id);
CREATE POLICY "workout_logs_insert_own" ON public.workout_logs FOR INSERT TO authenticated WITH CHECK ((SELECT auth.uid()) = user_id);
CREATE POLICY "workout_logs_update_own" ON public.workout_logs FOR UPDATE TO authenticated USING ((SELECT auth.uid()) = user_id) WITH CHECK ((SELECT auth.uid()) = user_id);
CREATE POLICY "workout_logs_delete_own" ON public.workout_logs FOR DELETE TO authenticated USING ((SELECT auth.uid()) = user_id);

ALTER TABLE public.exercise_progress ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "exercise_progress_select_own" ON public.exercise_progress;
DROP POLICY IF EXISTS "exercise_progress_insert_own" ON public.exercise_progress;
DROP POLICY IF EXISTS "exercise_progress_update_own" ON public.exercise_progress;
DROP POLICY IF EXISTS "exercise_progress_delete_own" ON public.exercise_progress;
CREATE POLICY "exercise_progress_select_own" ON public.exercise_progress FOR SELECT TO authenticated USING ((SELECT auth.uid()) = user_id);
CREATE POLICY "exercise_progress_insert_own" ON public.exercise_progress FOR INSERT TO authenticated WITH CHECK ((SELECT auth.uid()) = user_id);
CREATE POLICY "exercise_progress_update_own" ON public.exercise_progress FOR UPDATE TO authenticated USING ((SELECT auth.uid()) = user_id) WITH CHECK ((SELECT auth.uid()) = user_id);
CREATE POLICY "exercise_progress_delete_own" ON public.exercise_progress FOR DELETE TO authenticated USING ((SELECT auth.uid()) = user_id);

ALTER TABLE public.activity_calorie_logs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "activity_calorie_logs_select_own" ON public.activity_calorie_logs;
DROP POLICY IF EXISTS "activity_calorie_logs_insert_own" ON public.activity_calorie_logs;
DROP POLICY IF EXISTS "activity_calorie_logs_update_own" ON public.activity_calorie_logs;
DROP POLICY IF EXISTS "activity_calorie_logs_delete_own" ON public.activity_calorie_logs;
CREATE POLICY "activity_calorie_logs_select_own" ON public.activity_calorie_logs FOR SELECT TO authenticated USING ((SELECT auth.uid()) = user_id);
CREATE POLICY "activity_calorie_logs_insert_own" ON public.activity_calorie_logs FOR INSERT TO authenticated WITH CHECK ((SELECT auth.uid()) = user_id);
CREATE POLICY "activity_calorie_logs_update_own" ON public.activity_calorie_logs FOR UPDATE TO authenticated USING ((SELECT auth.uid()) = user_id) WITH CHECK ((SELECT auth.uid()) = user_id);
CREATE POLICY "activity_calorie_logs_delete_own" ON public.activity_calorie_logs FOR DELETE TO authenticated USING ((SELECT auth.uid()) = user_id);

ALTER TABLE public.body_measurements ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "body_measurements_select_own" ON public.body_measurements;
DROP POLICY IF EXISTS "body_measurements_insert_own" ON public.body_measurements;
DROP POLICY IF EXISTS "body_measurements_update_own" ON public.body_measurements;
DROP POLICY IF EXISTS "body_measurements_delete_own" ON public.body_measurements;
CREATE POLICY "body_measurements_select_own" ON public.body_measurements FOR SELECT TO authenticated USING ((SELECT auth.uid()) = user_id);
CREATE POLICY "body_measurements_insert_own" ON public.body_measurements FOR INSERT TO authenticated WITH CHECK ((SELECT auth.uid()) = user_id);
CREATE POLICY "body_measurements_update_own" ON public.body_measurements FOR UPDATE TO authenticated USING ((SELECT auth.uid()) = user_id) WITH CHECK ((SELECT auth.uid()) = user_id);
CREATE POLICY "body_measurements_delete_own" ON public.body_measurements FOR DELETE TO authenticated USING ((SELECT auth.uid()) = user_id);

ALTER TABLE public.recovery_logs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "recovery_logs_select_own" ON public.recovery_logs;
DROP POLICY IF EXISTS "recovery_logs_insert_own" ON public.recovery_logs;
DROP POLICY IF EXISTS "recovery_logs_update_own" ON public.recovery_logs;
DROP POLICY IF EXISTS "recovery_logs_delete_own" ON public.recovery_logs;
CREATE POLICY "recovery_logs_select_own" ON public.recovery_logs FOR SELECT TO authenticated USING ((SELECT auth.uid()) = user_id);
CREATE POLICY "recovery_logs_insert_own" ON public.recovery_logs FOR INSERT TO authenticated WITH CHECK ((SELECT auth.uid()) = user_id);
CREATE POLICY "recovery_logs_update_own" ON public.recovery_logs FOR UPDATE TO authenticated USING ((SELECT auth.uid()) = user_id) WITH CHECK ((SELECT auth.uid()) = user_id);
CREATE POLICY "recovery_logs_delete_own" ON public.recovery_logs FOR DELETE TO authenticated USING ((SELECT auth.uid()) = user_id);

ALTER TABLE public.workout_plan_proposals ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "workout_plan_proposals_select_own" ON public.workout_plan_proposals;
DROP POLICY IF EXISTS "workout_plan_proposals_insert_own" ON public.workout_plan_proposals;
DROP POLICY IF EXISTS "workout_plan_proposals_update_own" ON public.workout_plan_proposals;
DROP POLICY IF EXISTS "workout_plan_proposals_delete_own" ON public.workout_plan_proposals;
CREATE POLICY "workout_plan_proposals_select_own" ON public.workout_plan_proposals FOR SELECT TO authenticated USING ((SELECT auth.uid()) = user_id);
CREATE POLICY "workout_plan_proposals_insert_own" ON public.workout_plan_proposals FOR INSERT TO authenticated WITH CHECK ((SELECT auth.uid()) = user_id);
CREATE POLICY "workout_plan_proposals_update_own" ON public.workout_plan_proposals FOR UPDATE TO authenticated USING ((SELECT auth.uid()) = user_id) WITH CHECK ((SELECT auth.uid()) = user_id);
CREATE POLICY "workout_plan_proposals_delete_own" ON public.workout_plan_proposals FOR DELETE TO authenticated USING ((SELECT auth.uid()) = user_id);

ALTER TABLE public.fitjourney_email_preferences ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "fitjourney_email_preferences_select_own" ON public.fitjourney_email_preferences;
DROP POLICY IF EXISTS "fitjourney_email_preferences_insert_own" ON public.fitjourney_email_preferences;
DROP POLICY IF EXISTS "fitjourney_email_preferences_update_own" ON public.fitjourney_email_preferences;
DROP POLICY IF EXISTS "fitjourney_email_preferences_delete_own" ON public.fitjourney_email_preferences;
CREATE POLICY "fitjourney_email_preferences_select_own" ON public.fitjourney_email_preferences FOR SELECT TO authenticated USING ((SELECT auth.uid()) = user_id);
CREATE POLICY "fitjourney_email_preferences_insert_own" ON public.fitjourney_email_preferences FOR INSERT TO authenticated WITH CHECK ((SELECT auth.uid()) = user_id);
CREATE POLICY "fitjourney_email_preferences_update_own" ON public.fitjourney_email_preferences FOR UPDATE TO authenticated USING ((SELECT auth.uid()) = user_id) WITH CHECK ((SELECT auth.uid()) = user_id);
CREATE POLICY "fitjourney_email_preferences_delete_own" ON public.fitjourney_email_preferences FOR DELETE TO authenticated USING ((SELECT auth.uid()) = user_id);

ALTER TABLE public.fitjourney_email_deliveries ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "fitjourney_email_deliveries_select_own" ON public.fitjourney_email_deliveries;
DROP POLICY IF EXISTS "fitjourney_email_deliveries_insert_own" ON public.fitjourney_email_deliveries;
DROP POLICY IF EXISTS "fitjourney_email_deliveries_delete_own" ON public.fitjourney_email_deliveries;
CREATE POLICY "fitjourney_email_deliveries_select_own" ON public.fitjourney_email_deliveries FOR SELECT TO authenticated USING ((SELECT auth.uid()) = user_id);
CREATE POLICY "fitjourney_email_deliveries_insert_own" ON public.fitjourney_email_deliveries FOR INSERT TO authenticated WITH CHECK ((SELECT auth.uid()) = user_id);
CREATE POLICY "fitjourney_email_deliveries_delete_own" ON public.fitjourney_email_deliveries FOR DELETE TO authenticated USING ((SELECT auth.uid()) = user_id);
