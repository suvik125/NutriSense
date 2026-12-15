/**
 * NutriSense FitJourney — Supabase Persistence & Safe Local Fallback Layer
 * Keeps FitJourney DB access isolated from existing NutriSense supabaseDb.js.
 */

import { supabase } from '../supabaseClient.js';
import { createDefaultFitJourneyState } from '../utils/fitjourneyEngine.js';

const FITJOURNEY_LOCAL_KEY = 'nutrisense_fitjourney_v1';

export function loadLocalFitJourneyState() {
  const defaults = createDefaultFitJourneyState();
  if (typeof localStorage === 'undefined') return defaults;
  try {
    const raw = localStorage.getItem(FITJOURNEY_LOCAL_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    return {
      ...defaults,
      ...parsed,
      fitnessProfile: {
        ...defaults.fitnessProfile,
        ...(parsed.fitnessProfile || {}),
        readiness: {
          ...defaults.fitnessProfile.readiness,
          ...(parsed.fitnessProfile?.readiness || {}),
        },
      },
      emailPreferences: {
        ...defaults.emailPreferences,
        ...(parsed.emailPreferences || {}),
      },
    };
  } catch {
    return defaults;
  }
}

export function saveLocalFitJourneyState(fjState) {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(FITJOURNEY_LOCAL_KEY, JSON.stringify(fjState));
  } catch {
    // Ignore storage quota errors
  }
}

function isMissingTableError(error) {
  if (!error) return false;
  const code = String(error.code || '');
  const msg = String(error.message || '').toLowerCase();
  return code === '42P01' || code === 'PGRST205' || msg.includes('does not exist') || msg.includes('could not find the table');
}

function isMissingColumnOrTableError(error) {
  if (!error) return false;
  const code = String(error.code || '');
  const msg = String(error.message || '').toLowerCase();
  return (
    isMissingTableError(error) ||
    code === '42703' ||
    code === 'PGRST204' ||
    msg.includes('column')
  );
}

/**
 * Fetches gender-separated media overrides from Supabase `exercise_library`.
 * Silently returns [] when Supabase is unconfigured, offline, or unmigrated.
 */
export async function fetchExerciseLibraryMedia() {
  try {
    if (!supabase || typeof supabase.from !== 'function') return [];
    const { data, error } = await supabase
      .from('exercise_library')
      .select('*');
    if (error) {
      if (isMissingColumnOrTableError(error)) return [];
      return [];
    }
    if (!Array.isArray(data)) return [];
    return data
      .filter((row) => row && row.id)
      .map((row) => ({
        id: row.id,
        male_image_url: typeof row.male_image_url === 'string' ? row.male_image_url : '',
        female_image_url: typeof row.female_image_url === 'string' ? row.female_image_url : '',
        neutral_image_url: typeof row.neutral_image_url === 'string' ? row.neutral_image_url : '',
        image_urls: Array.isArray(row.image_urls) ? row.image_urls : [],
      }));
  } catch {
    return [];
  }
}

/**
 * Fetches FitJourney records for an authenticated Supabase user.
 * Gracefully degrades to local state if migration 002_fitjourney_schema.sql hasn't been run yet.
 */
export async function fetchFitJourneyWorkspace(userId) {
  if (!userId) return { migrated: false, data: loadLocalFitJourneyState() };

  const [
    profileRes,
    programRes,
    logsRes,
    calLogsRes,
    measureRes,
    recoveryRes,
    proposalsRes,
    emailPrefsRes,
    emailDelivRes,
  ] = await Promise.all([
    supabase.from('exercise_profiles').select('*').eq('user_id', userId).maybeSingle(),
    supabase
      .from('workout_programs')
      .select('*')
      .eq('user_id', userId)
      .eq('is_active', true)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from('workout_logs')
      .select('*')
      .eq('user_id', userId)
      .order('workout_date', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(90),
    supabase
      .from('activity_calorie_logs')
      .select('*')
      .eq('user_id', userId)
      .order('logged_date', { ascending: false })
      .limit(90),
    supabase
      .from('body_measurements')
      .select('*')
      .eq('user_id', userId)
      .order('measured_date', { ascending: false })
      .limit(60),
    supabase
      .from('recovery_logs')
      .select('*')
      .eq('user_id', userId)
      .order('logged_date', { ascending: false })
      .limit(60),
    supabase
      .from('workout_plan_proposals')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(10),
    supabase.from('fitjourney_email_preferences').select('*').eq('user_id', userId).maybeSingle(),
    supabase
      .from('fitjourney_email_deliveries')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(20),
  ]);

  if (isMissingTableError(profileRes.error)) {
    return { migrated: false, data: loadLocalFitJourneyState() };
  }

  const defaults = createDefaultFitJourneyState();
  const ep = profileRes.data;
  const local = loadLocalFitJourneyState();

  return {
    migrated: true,
    data: {
      ...defaults,
      onboardingCompleted: Boolean(ep?.onboarding_completed),
      fitnessProfile: ep
        ? {
            experienceLevel: ep.experience_level || 'beginner',
            preferredDays: Array.isArray(ep.preferred_days) ? ep.preferred_days : ['Mon', 'Wed', 'Fri', 'Sat'],
            availableMinutes: Number(ep.available_minutes) || 30,
            equipment: ep.equipment || 'no_equipment',
            limitations: Array.isArray(ep.limitations) ? ep.limitations : [],
            readiness: ep.readiness_screening || defaults.fitnessProfile.readiness,
            targetWeightKg: ep.target_weight_kg ? Number(ep.target_weight_kg) : null,
            updatedAt: ep.updated_at || null,
          }
        : defaults.fitnessProfile,
      activeProgram: programRes.data?.program_snapshot?.days ? programRes.data.program_snapshot : null,
      dailyChecklists: local.dailyChecklists || {},
      activeLiveSession: local.activeLiveSession || null,
      workoutLogs: (logsRes.data || []).map((r) => ({
        id: r.id,
        dateISO: r.workout_date,
        dayName: r.day_name,
        title: r.title,
        status: r.status,
        durationMinutes: Number(r.duration_minutes) || 0,
        estimatedCalories: Number(r.estimated_calories) || 0,
        difficultyFeedback: r.difficulty_feedback || 'just_right',
        notes: r.notes || '',
        exercises: Array.isArray(r.exercises_snapshot) ? r.exercises_snapshot : [],
        completedAt: r.completed_at,
      })),
      activityCalorieLogs: (calLogsRes.data || []).map((r) => ({
        id: r.id,
        workoutLogId: r.workout_log_id,
        activityName: r.activity_name,
        calories: Number(r.calories) || 0,
        durationMinutes: Number(r.duration_minutes) || 0,
        source: r.source || 'formula_estimated',
        dateISO: r.logged_date,
      })),
      bodyMeasurements: (measureRes.data || []).map((r) => ({
        id: r.id,
        dateISO: r.measured_date,
        weightKg: Number(r.weight_kg),
        targetWeightKg: r.target_weight_kg != null ? Number(r.target_weight_kg) : null,
        waistCm: r.waist_cm != null ? Number(r.waist_cm) : null,
        chestCm: r.chest_cm != null ? Number(r.chest_cm) : null,
        armCm: r.arm_cm != null ? Number(r.arm_cm) : null,
        hipCm: r.hip_cm != null ? Number(r.hip_cm) : null,
        bodyFatPct: r.body_fat_pct != null ? Number(r.body_fat_pct) : null,
        notes: r.notes || '',
      })),
      recoveryLogs: (recoveryRes.data || []).map((r) => ({
        id: r.id,
        dateISO: r.logged_date,
        sorenessLevel: Number(r.soreness_level) || 1,
        fatigueLevel: Number(r.fatigue_level) || 1,
        painReported: Boolean(r.pain_reported),
        affectedMuscles: Array.isArray(r.affected_muscles) ? r.affected_muscles : [],
        mobilityRoutineCompleted: r.mobility_routine_completed || '',
        notes: r.notes || '',
      })),
      planProposals: (proposalsRes.data || []).map((r) => ({
        id: r.id,
        proposalType: r.proposal_type,
        title: r.title,
        rationale: r.rationale,
        status: r.status,
        createdAt: r.created_at,
        ...(r.proposed_payload || {}),
      })),
      emailPreferences: emailPrefsRes.data
        ? {
            weeklyWorkoutPlan: Boolean(emailPrefsRes.data.weekly_workout_plan),
            workoutReminder: Boolean(emailPrefsRes.data.workout_reminder),
            weeklyProgressReport: Boolean(emailPrefsRes.data.weekly_progress_report),
            missedWorkoutReminder: Boolean(emailPrefsRes.data.missed_workout_reminder),
            adaptivePlanUpdate: Boolean(emailPrefsRes.data.adaptive_plan_update),
            timezone: emailPrefsRes.data.timezone || 'Asia/Dhaka',
            reminderTime: emailPrefsRes.data.reminder_time || '07:30',
            recipientEmail: emailPrefsRes.data.recipient_email || '',
          }
        : defaults.emailPreferences,
      emailDeliveries: (emailDelivRes.data || []).map((r) => ({
        id: r.id,
        workflowType: r.workflow_type,
        status: r.status,
        responseMessage: r.response_message,
        createdAt: r.created_at,
      })),
    },
  };
}

export async function syncExerciseProfile(userId, fitnessProfile, onboardingCompleted = true) {
  const { error } = await supabase.from('exercise_profiles').upsert(
    {
      user_id: userId,
      onboarding_completed: Boolean(onboardingCompleted),
      experience_level: fitnessProfile.experienceLevel,
      preferred_days: fitnessProfile.preferredDays,
      available_minutes: Number(fitnessProfile.availableMinutes) || 30,
      equipment: fitnessProfile.equipment,
      limitations: fitnessProfile.limitations || [],
      readiness_screening: fitnessProfile.readiness || {},
      target_weight_kg: fitnessProfile.targetWeightKg ?? null,
    },
    { onConflict: 'user_id' }
  );
  if (error && !isMissingTableError(error)) throw error;
}

export async function syncActiveWorkoutProgram(userId, program) {
  // Deactivate previous active programs
  const { error: deactErr } = await supabase
    .from('workout_programs')
    .update({ is_active: false })
    .eq('user_id', userId)
    .eq('is_active', true);
  if (deactErr && isMissingTableError(deactErr)) return null;

  const { data, error } = await supabase
    .from('workout_programs')
    .insert({
      user_id: userId,
      name: program.name,
      week_label: program.weekLabel || 'Week 1',
      goal: program.goal || 'recomp',
      experience_level: program.experienceLevel || 'beginner',
      equipment: program.equipment || 'no_equipment',
      is_active: true,
      is_deload: Boolean(program.deload),
      program_snapshot: program,
    })
    .select('id')
    .single();
  if (error && !isMissingTableError(error)) throw error;
  return data?.id || null;
}

export async function insertWorkoutLogRow(userId, log) {
  const { data, error } = await supabase
    .from('workout_logs')
    .insert({
      user_id: userId,
      workout_date: log.dateISO,
      day_name: log.dayName || 'Mon',
      title: log.title || 'Workout Session',
      status: log.status || 'completed',
      duration_minutes: Number(log.durationMinutes) || 0,
      estimated_calories: Number(log.estimatedCalories) || 0,
      difficulty_feedback: log.difficultyFeedback || 'just_right',
      notes: log.notes || '',
      exercises_snapshot: log.exercises || [],
      completed_at: log.completedAt || new Date().toISOString(),
    })
    .select('id')
    .single();
  if (error && !isMissingTableError(error)) throw error;
  return data?.id || null;
}

export async function insertActivityCalorieRow(userId, entry) {
  const { error } = await supabase.from('activity_calorie_logs').insert({
    user_id: userId,
    activity_name: entry.activityName,
    calories: Number(entry.calories) || 0,
    duration_minutes: Number(entry.durationMinutes) || 0,
    source: entry.source || 'manual',
    logged_date: entry.dateISO,
  });
  if (error && !isMissingTableError(error)) throw error;
}

export async function insertBodyMeasurementRow(userId, entry) {
  const { error } = await supabase.from('body_measurements').insert({
    user_id: userId,
    measured_date: entry.dateISO,
    weight_kg: Number(entry.weightKg),
    target_weight_kg: entry.targetWeightKg ?? null,
    waist_cm: entry.waistCm ?? null,
    chest_cm: entry.chestCm ?? null,
    arm_cm: entry.armCm ?? null,
    hip_cm: entry.hipCm ?? null,
    body_fat_pct: entry.bodyFatPct ?? null,
    notes: entry.notes || '',
  });
  if (error && !isMissingTableError(error)) throw error;
}

export async function insertRecoveryLogRow(userId, entry) {
  const { error } = await supabase.from('recovery_logs').insert({
    user_id: userId,
    logged_date: entry.dateISO,
    soreness_level: Number(entry.sorenessLevel) || 1,
    fatigue_level: Number(entry.fatigueLevel) || 1,
    pain_reported: Boolean(entry.painReported),
    affected_muscles: entry.affectedMuscles || [],
    mobility_routine_completed: entry.mobilityRoutineCompleted || '',
    notes: entry.notes || '',
  });
  if (error && !isMissingTableError(error)) throw error;
}

export async function syncEmailPreferencesRow(userId, prefs) {
  const { error } = await supabase.from('fitjourney_email_preferences').upsert(
    {
      user_id: userId,
      weekly_workout_plan: Boolean(prefs.weeklyWorkoutPlan),
      workout_reminder: Boolean(prefs.workoutReminder),
      weekly_progress_report: Boolean(prefs.weeklyProgressReport),
      missed_workout_reminder: Boolean(prefs.missedWorkoutReminder),
      adaptive_plan_update: Boolean(prefs.adaptivePlanUpdate),
      timezone: prefs.timezone || 'Asia/Dhaka',
      reminder_time: prefs.reminderTime || '07:30',
      recipient_email: prefs.recipientEmail || '',
    },
    { onConflict: 'user_id' }
  );
  if (error && !isMissingTableError(error)) throw error;
}

export async function triggerFitJourneyEmailAutomation({ workflowType, recipientEmail, timezone, payload, accessToken }) {
  const headers = { 'Content-Type': 'application/json' };
  if (accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }
  const resp = await fetch('/api/fitjourney-automation', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      workflowType,
      recipientEmail,
      timezone,
      payload,
    }),
  });
  const data = await resp.json().catch(() => ({}));
  return { ok: resp.ok, statusCode: resp.status, ...data };
}
