/**
 * NutriSense FitJourney — Pure Deterministic Fitness Engine
 * Zero browser globals; 100% unit-testable via node:test.
 */

import { EXERCISE_LIBRARY, MUSCLE_GROUPS, getExerciseById } from '../data/fitjourneyExercises.js';

export const FIT_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function createDefaultFitJourneyState() {
  return {
    onboardingCompleted: false,
    fitnessProfile: {
      experienceLevel: 'beginner',
      preferredDays: ['Mon', 'Wed', 'Fri', 'Sat'],
      availableMinutes: 30,
      equipment: 'no_equipment',
      limitations: [],
      readiness: {
        chestPain: false,
        dizziness: false,
        jointInjury: false,
        doctorAdvisedLimit: false,
        notes: '',
      },
      targetWeightKg: null,
      updatedAt: null,
    },
    activeProgram: null,
    dailyChecklists: {}, // { 'YYYY-MM-DD': { [planExerciseKey]: true } }
    workoutLogs: [], // Completed or logged workout sessions
    activityCalorieLogs: [], // Explicit calorie logs (formula_estimated | manual | wearable_imported)
    bodyMeasurements: [], // Weight, Waist, Chest, Arm, Hip, optional BodyFat
    recoveryLogs: [], // Soreness, fatigue, pain flag, notes, routine completed
    planProposals: [], // Adaptive plan review proposals
    activeLiveSession: null, // Unfinished session resumable state
    emailPreferences: {
      weeklyWorkoutPlan: false,
      workoutReminder: false,
      weeklyProgressReport: false,
      missedWorkoutReminder: false,
      adaptivePlanUpdate: false,
      timezone: 'Asia/Dhaka',
      reminderTime: '07:30',
      recipientEmail: '',
    },
    emailDeliveries: [],
  };
}

/**
 * Evaluate PAR-Q inspired exercise readiness screening safely.
 * Flags medical/injury conditions and prevents unsafe demanding prescriptions.
 */
export function evaluateReadinessScreening(readiness = {}, limitations = []) {
  const warnings = [];
  const medicalFlags = [];

  if (readiness.chestPain) {
    medicalFlags.push('Chest discomfort during activity');
  }
  if (readiness.dizziness) {
    medicalFlags.push('Dizziness or balance loss during exertion');
  }
  if (readiness.doctorAdvisedLimit) {
    medicalFlags.push('Clinician-advised exercise restriction');
  }

  if (medicalFlags.length > 0) {
    warnings.push(
      `Medical clearance recommended before intense exercise (${medicalFlags.join('; ')}). FitJourney has capped your plan to gentle mobility and breathing routines until you confirm clearance with a qualified healthcare professional.`
    );
    return {
      cleared: false,
      level: 'medical_review_required',
      warnings,
      recommendedIntensityCap: 'mobility_only',
    };
  }

  if (readiness.jointInjury || (Array.isArray(limitations) && limitations.length > 0)) {
    warnings.push(
      'Joint sensitivity or physical limitations noted. High-impact or contraindicated exercises are automatically swapped for safer low-impact alternatives.'
    );
    return {
      cleared: true,
      level: 'caution',
      warnings,
      recommendedIntensityCap: 'low_impact',
    };
  }

  return {
    cleared: true,
    level: 'cleared',
    warnings: [],
    recommendedIntensityCap: 'standard',
  };
}

export function validateFitnessProfile(input = {}) {
  const errors = [];
  const validExp = ['beginner', 'intermediate', 'advanced'];
  const validEquip = [
    'no_equipment',
    'home_equipment',
    'dumbbells',
    'resistance_bands',
    'full_gym',
  ];

  if (!validExp.includes(input.experienceLevel)) {
    errors.push('Select a valid experience level (Beginner, Intermediate, or Advanced).');
  }
  if (!validEquip.includes(input.equipment)) {
    errors.push('Select an available equipment tier.');
  }
  const mins = Number(input.availableMinutes);
  if (!Number.isFinite(mins) || mins < 15 || mins > 120) {
    errors.push('Available workout time must be between 15 and 120 minutes.');
  }
  const days = Array.isArray(input.preferredDays)
    ? input.preferredDays.filter((d) => FIT_DAYS.includes(d))
    : [];
  if (days.length < 1 || days.length > 6) {
    errors.push('Choose between 1 and 6 preferred workout days so at least 1 rest day is preserved.');
  }

  return { valid: errors.length === 0, errors };
}

export function validateBodyMeasurement(input = {}) {
  const errors = [];
  const weightKg = Number(input.weightKg);
  if (!Number.isFinite(weightKg) || weightKg < 25 || weightKg > 300) {
    errors.push('Weight must be between 25 kg and 300 kg.');
  }
  const optionalRanges = [
    { key: 'targetWeightKg', label: 'Target weight', min: 25, max: 300 },
    { key: 'waistCm', label: 'Waist', min: 40, max: 200 },
    { key: 'chestCm', label: 'Chest', min: 50, max: 200 },
    { key: 'armCm', label: 'Arm', min: 15, max: 80 },
    { key: 'hipCm', label: 'Hip', min: 50, max: 220 },
    { key: 'bodyFatPct', label: 'Body fat %', min: 4, max: 60 },
  ];

  optionalRanges.forEach(({ key, label, min, max }) => {
    if (input[key] !== null && input[key] !== undefined && input[key] !== '') {
      const val = Number(input[key]);
      if (!Number.isFinite(val) || val < min || val > max) {
        errors.push(`${label} must be between ${min} and ${max}.`);
      }
    }
  });

  return { valid: errors.length === 0, errors };
}

export function computeBmi(weightKg, heightCm) {
  const w = Number(weightKg);
  const h = Number(heightCm);
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return null;
  const meters = h / 100;
  const bmi = Math.round((w / (meters * meters)) * 10) / 10;
  let category = 'Healthy';
  if (bmi < 18.5) category = 'Underweight';
  else if (bmi < 25) category = 'Healthy';
  else if (bmi < 30) category = 'Overweight';
  else category = 'Obese';
  return { bmi, category };
}

/**
 * Calculate estimated calories burned using MET formula:
 * Estimated Calories = MET × Weight (kg) × Duration (hours)
 */
export function calculateMetCalories({ met, weightKg, durationMinutes }) {
  const m = Number(met);
  const w = Number(weightKg);
  const mins = Number(durationMinutes);
  if (!Number.isFinite(m) || !Number.isFinite(w) || !Number.isFinite(mins) || m <= 0 || w <= 0 || mins <= 0) {
    return {
      calories: 0,
      source: 'formula_estimated',
      label: 'Estimated (MET)',
    };
  }
  const calories = Math.round(m * w * (mins / 60));
  return {
    calories,
    source: 'formula_estimated',
    label: 'Estimated (MET)',
  };
}

function getAllowedEquipmentSet(equipmentTier) {
  switch (equipmentTier) {
    case 'full_gym':
      return new Set(['no_equipment', 'home_equipment', 'dumbbells', 'resistance_bands', 'full_gym']);
    case 'dumbbells':
      return new Set(['no_equipment', 'home_equipment', 'dumbbells']);
    case 'resistance_bands':
      return new Set(['no_equipment', 'home_equipment', 'resistance_bands']);
    case 'home_equipment':
      return new Set(['no_equipment', 'home_equipment']);
    case 'no_equipment':
    default:
      return new Set(['no_equipment']);
  }
}

function filterSafeExercises(pool, { allowedEquip, limitations, experienceLevel, intensityCap }) {
  const limSet = new Set(limitations || []);
  if (intensityCap === 'low_impact') {
    limSet.add('high_impact');
  }
  const diffRank = { beginner: 1, intermediate: 2, advanced: 3 };
  const maxRank = diffRank[experienceLevel] || 1;

  return pool.filter((ex) => {
    if (!allowedEquip.has(ex.equipment)) return false;
    if ((diffRank[ex.difficulty] || 1) > maxRank) return false;
    if (intensityCap === 'mobility_only' && !['Warm-up', 'Mobility', 'Cool-down', 'Recovery'].includes(ex.category)) {
      return false;
    }
    const contra = ex.contraindications || [];
    if (contra.some((flag) => limSet.has(flag))) return false;
    return true;
  });
}

function tuneExerciseVolume(ex, { experienceLevel, goal, deload = false }) {
  const baseSets = ex.defaultSets || 3;
  let sets = baseSets;
  if (experienceLevel === 'beginner') sets = Math.max(2, Math.min(3, baseSets));
  if (experienceLevel === 'advanced' && ex.category === 'Strength') sets = Math.min(4, baseSets + 1);
  if (deload) sets = Math.max(2, sets - 1);

  let reps = ex.defaultReps;
  if (reps !== null && reps !== undefined) {
    if (goal === 'gain') reps = Math.max(8, reps - 2);
    else if (goal === 'lose') reps = reps + 2;
    if (deload) reps = Math.max(8, reps - 2);
  }

  let durationSec = ex.defaultDurationSec;
  if (durationSec !== null && durationSec !== undefined && deload) {
    durationSec = Math.max(20, Math.round(durationSec * 0.8));
  }

  return {
    planExerciseId: `${ex.id}-${Math.random().toString(36).slice(2, 6)}`,
    exerciseId: ex.id,
    name: ex.name,
    category: ex.category,
    visualKey: ex.visualKey,
    primaryMuscle: ex.primaryMuscle,
    secondaryMuscles: ex.secondaryMuscles,
    equipment: ex.equipment,
    metValue: ex.metValue,
    sets,
    reps,
    durationSec,
    restSec: ex.defaultRestSec || 45,
  };
}

/**
 * Deterministic 7-Day Workout Plan Generator
 * Structures Warm-up, Main Strength/Cardio, Cool-down, and Active Recovery/Rest Days.
 */
export function generateWeeklyWorkoutPlan(
  fitnessProfile = {},
  nutritionProfile = {},
  { deload = false, weekLabel = 'Week 1', exercises = EXERCISE_LIBRARY } = {}
) {
  const experienceLevel = fitnessProfile.experienceLevel || 'beginner';
  const equipment = fitnessProfile.equipment || 'no_equipment';
  const availableMinutes = Math.max(15, Math.min(120, Number(fitnessProfile.availableMinutes) || 30));
  const limitations = Array.isArray(fitnessProfile.limitations) ? fitnessProfile.limitations : [];
  const preferredDays =
    Array.isArray(fitnessProfile.preferredDays) && fitnessProfile.preferredDays.length > 0
      ? fitnessProfile.preferredDays.filter((d) => FIT_DAYS.includes(d))
      : ['Mon', 'Wed', 'Fri', 'Sat'];
  const goal = nutritionProfile?.biometrics?.goal || 'recomp';
  const weightKg = Number(nutritionProfile?.biometrics?.weightKg) || 72;

  const readinessEval = evaluateReadinessScreening(fitnessProfile.readiness || {}, limitations);
  const allowedEquip = getAllowedEquipmentSet(equipment);
  const safePool = filterSafeExercises(exercises, {
    allowedEquip,
    limitations,
    experienceLevel,
    intensityCap: readinessEval.recommendedIntensityCap,
  });

  const warmups = safePool.filter((e) => e.category === 'Warm-up');
  const cooldowns = safePool.filter((e) => e.category === 'Cool-down' || e.category === 'Recovery');
  const mobility = safePool.filter((e) => e.category === 'Mobility' || e.category === 'Recovery');
  const cardio = safePool.filter((e) => e.category === 'Cardio');
  const lowerBody = safePool.filter(
    (e) => e.category === 'Strength' && ['quads', 'glutes', 'hamstrings', 'calves'].includes(e.primaryMuscle)
  );
  const upperBody = safePool.filter(
    (e) => e.category === 'Strength' && ['chest', 'back', 'shoulders', 'arms'].includes(e.primaryMuscle)
  );
  const core = safePool.filter((e) => e.category === 'Strength' && e.primaryMuscle === 'abs');

  const mainCount = availableMinutes >= 45 ? 5 : availableMinutes >= 30 ? 4 : 3;

  const trainingThemes =
    readinessEval.recommendedIntensityCap === 'mobility_only'
      ? [
          { title: 'Gentle Mobility & Breathwork', focus: 'Mobility', type: 'mobility' },
          { title: 'Joint-Friendly Posture Flow', focus: 'Recovery', type: 'mobility' },
        ]
      : goal === 'lose'
        ? [
            { title: 'Full Body Metabolic Strength', focus: 'Full Body', type: 'full' },
            { title: 'Cardio & Core Conditioning', focus: 'Cardio & Core', type: 'cardio' },
            { title: 'Lower Body & Glute Power', focus: 'Lower Body', type: 'lower' },
            { title: 'Upper Body & Active Burn', focus: 'Upper Body', type: 'upper' },
          ]
        : goal === 'gain'
          ? [
              { title: 'Upper Body Strength Builder', focus: 'Upper Body', type: 'upper' },
              { title: 'Lower Body Foundation', focus: 'Lower Body', type: 'lower' },
              { title: 'Full Body Progressive Overload', focus: 'Full Body', type: 'full' },
              { title: 'Back, Shoulders & Core', focus: 'Upper & Core', type: 'upper' },
            ]
          : [
              { title: 'Full Body Workout', focus: 'Full Body', type: 'full' },
              { title: 'Upper Body & Core Strength', focus: 'Upper Body', type: 'upper' },
              { title: 'Lower Body & Conditioning', focus: 'Lower Body', type: 'lower' },
              { title: 'Cardio, Core & Mobility', focus: 'Cardio & Core', type: 'cardio' },
            ];

  let trainingIndex = 0;
  const pickUnique = (list, count, offset = 0, usedIds = new Set()) => {
    const out = [];
    if (!list.length) return out;
    for (let i = 0; i < list.length && out.length < count; i++) {
      const candidate = list[(i + offset) % list.length];
      if (!usedIds.has(candidate.id)) {
        usedIds.add(candidate.id);
        out.push(candidate);
      }
    }
    return out;
  };

  const days = FIT_DAYS.map((dayName, idx) => {
    const isTrainingDay = preferredDays.includes(dayName);
    if (!isTrainingDay) {
      const isActiveRecovery = idx === 6 || idx === 3;
      const recoveryItems = isActiveRecovery
        ? pickUnique([...mobility, ...cooldowns], 2, idx).map((ex) =>
            tuneExerciseVolume(ex, { experienceLevel, goal, deload })
          )
        : [];
      return {
        dayName,
        dayNumber: idx + 1,
        isRestDay: true,
        isActiveRecovery,
        title: isActiveRecovery ? 'Active Recovery & Mobility' : 'Rest & Muscle Recovery',
        focus: isActiveRecovery ? 'Mobility' : 'Rest',
        estimatedMinutes: isActiveRecovery ? 15 : 0,
        estimatedCalories: isActiveRecovery
          ? calculateMetCalories({ met: 2.4, weightKg, durationMinutes: 15 }).calories
          : 0,
        exercises: recoveryItems,
      };
    }

    const theme = trainingThemes[trainingIndex % trainingThemes.length];
    trainingIndex += 1;
    const usedIds = new Set();
    const selectedRaw = [];

    // 1 Warm-up
    selectedRaw.push(...pickUnique(warmups, 1, trainingIndex, usedIds));

    // Main block
    if (theme.type === 'mobility') {
      selectedRaw.push(...pickUnique([...mobility, ...cooldowns], mainCount, trainingIndex, usedIds));
    } else if (theme.type === 'upper') {
      selectedRaw.push(...pickUnique(upperBody, Math.max(2, mainCount - 1), trainingIndex, usedIds));
      selectedRaw.push(...pickUnique(core, 1, trainingIndex, usedIds));
    } else if (theme.type === 'lower') {
      selectedRaw.push(...pickUnique(lowerBody, Math.max(2, mainCount - 1), trainingIndex, usedIds));
      selectedRaw.push(...pickUnique([...core, ...cardio], 1, trainingIndex, usedIds));
    } else if (theme.type === 'cardio') {
      selectedRaw.push(...pickUnique(cardio, 2, trainingIndex, usedIds));
      selectedRaw.push(...pickUnique(core, Math.max(1, mainCount - 2), trainingIndex, usedIds));
    } else {
      selectedRaw.push(...pickUnique(lowerBody, 2, trainingIndex, usedIds));
      selectedRaw.push(...pickUnique(upperBody, 2, trainingIndex, usedIds));
      selectedRaw.push(...pickUnique([...core, ...cardio], Math.max(1, mainCount - 3), trainingIndex, usedIds));
    }

    // 1 Cool-down
    selectedRaw.push(...pickUnique(cooldowns, 1, trainingIndex, usedIds));

    // Guarantee deterministic exercise ids scoped per day
    const dayExercises = selectedRaw.map((ex, orderIdx) => {
      const tuned = tuneExerciseVolume(ex, { experienceLevel, goal, deload });
      return {
        ...tuned,
        planExerciseId: `${dayName.toLowerCase()}-${orderIdx}-${ex.id}`,
        orderIndex: orderIdx,
      };
    });

    const avgMet =
      dayExercises.length > 0
        ? dayExercises.reduce((sum, e) => sum + (e.metValue || 4), 0) / dayExercises.length
        : 4.0;
    const estCalories = calculateMetCalories({
      met: avgMet,
      weightKg,
      durationMinutes: availableMinutes,
    }).calories;

    return {
      dayName,
      dayNumber: idx + 1,
      isRestDay: false,
      isActiveRecovery: false,
      title: deload ? `${theme.title} (Deload)` : theme.title,
      focus: theme.focus,
      estimatedMinutes: availableMinutes,
      estimatedCalories: estCalories,
      exercises: dayExercises,
    };
  });

  return {
    id: `prog-${Date.now()}`,
    name:
      readinessEval.recommendedIntensityCap === 'mobility_only'
        ? 'Gentle Mobility & Readiness Plan'
        : goal === 'lose'
          ? 'Fat Loss & Metabolic Conditioning'
          : goal === 'gain'
            ? 'Progressive Strength & Hypertrophy'
            : 'Balanced FitJourney Plan',
    weekLabel,
    goal,
    experienceLevel,
    equipment,
    deload,
    readinessEvaluation: readinessEval,
    createdAt: new Date().toISOString(),
    days,
  };
}

/**
 * Compute authentic FitJourney metrics strictly from real workout logs & body measurements.
 * Never fabricates statistics for new users.
 */
export function computeFitJourneyMetrics({
  workoutLogs = [],
  activityCalorieLogs = [],
  plan = null,
  bodyMeasurements = [],
  timeframe = '1W',
  referenceDateISO = new Date().toISOString().slice(0, 10),
} = {}) {
  const refDate = new Date(`${referenceDateISO}T12:00:00Z`);
  const dayOfWeekIndex = (refDate.getUTCDay() + 6) % 7; // Mon=0 ... Sun=6
  const weekStart = new Date(refDate);
  weekStart.setUTCDate(refDate.getUTCDate() - dayOfWeekIndex);

  const weekDates = FIT_DAYS.map((dayName, idx) => {
    const d = new Date(weekStart);
    d.setUTCDate(weekStart.getUTCDate() + idx);
    return {
      dayName,
      dateISO: d.toISOString().slice(0, 10),
      dayNumber: d.getUTCDate(),
      isToday: d.toISOString().slice(0, 10) === referenceDateISO,
      isPast: d.toISOString().slice(0, 10) < referenceDateISO,
    };
  });

  const weekDateSet = new Set(weekDates.map((d) => d.dateISO));
  const completedLogs = workoutLogs.filter((l) => l.status === 'completed');
  const thisWeekLogs = completedLogs.filter((l) => weekDateSet.has(l.dateISO));

  const plannedDays = plan?.days?.filter((d) => !d.isRestDay) || [];
  const plannedWorkoutsThisWeek = plannedDays.length;
  const completedWeekDates = new Set(thisWeekLogs.map((l) => l.dateISO));
  const workoutsCompletedThisWeek = completedWeekDates.size;

  const totalWorkouts = completedLogs.length;
  const totalActiveMinutes = completedLogs.reduce(
    (sum, l) => sum + (Number(l.durationMinutes) || 0),
    0
  );
  const thisWeekActiveMinutes = thisWeekLogs.reduce(
    (sum, l) => sum + (Number(l.durationMinutes) || 0),
    0
  );

  // Sum workout MET estimates + explicit manual/wearable activity calorie logs (deduplicating linked workout ids)
  const loggedWorkoutIdsWithExplicitCals = new Set(
    activityCalorieLogs.filter((c) => c.workoutLogId).map((c) => c.workoutLogId)
  );
  const workoutEstCals = completedLogs.reduce(
    (sum, l) =>
      loggedWorkoutIdsWithExplicitCals.has(l.id)
        ? sum
        : sum + (Number(l.estimatedCalories) || 0),
    0
  );
  const extraActivityCals = activityCalorieLogs.reduce(
    (sum, c) => sum + (Number(c.calories) || 0),
    0
  );
  const estimatedCaloriesBurned = workoutEstCals + extraActivityCals;

  const thisWeekWorkoutCals = thisWeekLogs.reduce(
    (sum, l) =>
      loggedWorkoutIdsWithExplicitCals.has(l.id)
        ? sum
        : sum + (Number(l.estimatedCalories) || 0),
    0
  );
  const thisWeekExtraCals = activityCalorieLogs
    .filter((c) => weekDateSet.has(c.dateISO))
    .reduce((sum, c) => sum + (Number(c.calories) || 0), 0);
  const thisWeekCaloriesBurned = thisWeekWorkoutCals + thisWeekExtraCals;

  const completionRate =
    plannedWorkoutsThisWeek > 0
      ? Math.min(100, Math.round((workoutsCompletedThisWeek / plannedWorkoutsThisWeek) * 100))
      : 0;

  // Streak: consecutive days with a completed workout (or planned rest day between workouts) ending today or yesterday
  const completedDateSet = new Set(completedLogs.map((l) => l.dateISO));
  let currentStreak = 0;
  let cursor = new Date(refDate);
  if (!completedDateSet.has(cursor.toISOString().slice(0, 10))) {
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }
  while (completedDateSet.has(cursor.toISOString().slice(0, 10))) {
    currentStreak += 1;
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }

  // Personal Records from exercise entries inside completed logs
  const prMap = new Map();
  completedLogs.forEach((log) => {
    (log.exercises || []).forEach((ex) => {
      const weight = Number(ex.weightKg) || 0;
      const reps = Number(ex.actualReps ?? ex.reps) || 0;
      const sets = Number(ex.completedSets ?? ex.sets) || 0;
      const volume = weight > 0 ? weight * reps * sets : reps * sets;
      const existing = prMap.get(ex.exerciseId);
      if (
        !existing ||
        weight > existing.bestWeightKg ||
        (weight === existing.bestWeightKg && reps > existing.bestReps) ||
        volume > existing.bestVolume
      ) {
        prMap.set(ex.exerciseId, {
          exerciseId: ex.exerciseId,
          name: ex.name || getExerciseById(ex.exerciseId)?.name || 'Exercise',
          bestWeightKg: Math.max(weight, existing?.bestWeightKg || 0),
          bestReps: Math.max(reps, existing?.bestReps || 0),
          bestSets: Math.max(sets, existing?.bestSets || 0),
          bestVolume: Math.max(volume, existing?.bestVolume || 0),
          achievedDate: log.dateISO,
        });
      }
    });
  });

  // Weekly calendar statuses (Completed, Planned, Missed, Rest)
  const weeklyCalendar = weekDates.map((wd) => {
    const planDay = plan?.days?.find((d) => d.dayName === wd.dayName);
    const hasCompleted = completedWeekDates.has(wd.dateISO);
    let status = 'rest';
    if (hasCompleted) {
      status = 'completed';
    } else if (planDay && !planDay.isRestDay) {
      status = wd.isPast ? 'missed' : 'planned';
    } else if (planDay?.isActiveRecovery) {
      status = 'recovery';
    }
    return {
      ...wd,
      status,
      title: planDay?.title || 'Rest Day',
    };
  });

  // Chart series for 1W, 1M, 3M, 1Y
  const daysWindow = timeframe === '1Y' ? 365 : timeframe === '3M' ? 90 : timeframe === '1M' ? 30 : 7;
  const bucketCount = timeframe === '1W' ? 7 : timeframe === '1M' ? 6 : timeframe === '3M' ? 6 : 6;
  const bucketSize = Math.max(1, Math.floor(daysWindow / bucketCount));

  const chartSeries = [];
  if (timeframe === '1W') {
    weekDates.forEach((wd) => {
      const dayLogs = completedLogs.filter((l) => l.dateISO === wd.dateISO);
      const mins = dayLogs.reduce((s, l) => s + (Number(l.durationMinutes) || 0), 0);
      const cals = dayLogs.reduce((s, l) => s + (Number(l.estimatedCalories) || 0), 0);
      const pct = dayLogs.length > 0 ? 100 : 0;
      chartSeries.push({ label: wd.dayName, value: pct, minutes: mins, calories: cals, sessions: dayLogs.length });
    });
  } else {
    for (let i = bucketCount - 1; i >= 0; i--) {
      const end = new Date(refDate);
      end.setUTCDate(refDate.getUTCDate() - i * bucketSize);
      const start = new Date(end);
      start.setUTCDate(end.getUTCDate() - bucketSize + 1);
      const startISO = start.toISOString().slice(0, 10);
      const endISO = end.toISOString().slice(0, 10);
      const bucketLogs = completedLogs.filter((l) => l.dateISO >= startISO && l.dateISO <= endISO);
      const mins = bucketLogs.reduce((s, l) => s + (Number(l.durationMinutes) || 0), 0);
      const cals = bucketLogs.reduce((s, l) => s + (Number(l.estimatedCalories) || 0), 0);
      const expectedInBucket = Math.max(1, Math.round((plannedWorkoutsThisWeek || 3) * (bucketSize / 7)));
      const pct = Math.min(100, Math.round((bucketLogs.length / expectedInBucket) * 100));
      const label = `${end.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' })} ${end.getUTCDate()}`;
      chartSeries.push({ label, value: pct, minutes: mins, calories: cals, sessions: bucketLogs.length });
    }
  }

  // Body measurement trend
  const sortedMeasurements = [...bodyMeasurements].sort((a, b) =>
    String(a.dateISO || '').localeCompare(String(b.dateISO || ''))
  );
  const latestMeasurement = sortedMeasurements.length > 0 ? sortedMeasurements[sortedMeasurements.length - 1] : null;
  const previousMeasurement = sortedMeasurements.length > 1 ? sortedMeasurements[sortedMeasurements.length - 2] : null;
  const weightDeltaKg =
    latestMeasurement && previousMeasurement
      ? Math.round((Number(latestMeasurement.weightKg) - Number(previousMeasurement.weightKg)) * 10) / 10
      : null;

  return {
    workoutsCompletedThisWeek,
    plannedWorkoutsThisWeek,
    totalWorkouts,
    totalActiveMinutes,
    thisWeekActiveMinutes,
    estimatedCaloriesBurned,
    thisWeekCaloriesBurned,
    completionRate,
    currentStreak,
    personalRecords: Array.from(prMap.values()).sort((a, b) => b.bestVolume - a.bestVolume).slice(0, 8),
    weeklyCalendar,
    chartSeries,
    latestMeasurement,
    weightDeltaKg,
  };
}

/**
 * Computes per-muscle activation heatmap (0..1) and exercise history strictly from actual workout logs.
 */
export function computeMuscleHeatmap(
  workoutLogs = [],
  exercises = EXERCISE_LIBRARY,
  referenceDateISO = new Date().toISOString().slice(0, 10)
) {
  const refTime = new Date(`${referenceDateISO}T12:00:00Z`).getTime();
  const fourteenDaysMs = 14 * 24 * 60 * 60 * 1000;
  const exMap = new Map(exercises.map((e) => [e.id, e]));

  const stats = {};
  MUSCLE_GROUPS.forEach((m) => {
    stats[m.id] = {
      id: m.id,
      label: m.label,
      side: m.side,
      score: 0,
      intensity: 0,
      levelLabel: 'Untrained',
      sessionsCount: 0,
      totalSets: 0,
      recentExercises: [],
      lastTrainedDate: null,
    };
  });

  const completedLogs = workoutLogs
    .filter((l) => l.status === 'completed')
    .sort((a, b) => String(b.dateISO || '').localeCompare(String(a.dateISO || '')));

  completedLogs.forEach((log) => {
    const logTime = new Date(`${log.dateISO || referenceDateISO}T12:00:00Z`).getTime();
    const ageMs = Math.max(0, refTime - logTime);
    if (ageMs > fourteenDaysMs) return;

    const recencyWeight = ageMs <= 3 * 86400000 ? 1.0 : ageMs <= 7 * 86400000 ? 0.75 : 0.45;
    const touchedInSession = new Set();

    (log.exercises || []).forEach((item) => {
      const def = exMap.get(item.exerciseId);
      const primary = item.primaryMuscle || def?.primaryMuscle;
      const secondaries = item.secondaryMuscles || def?.secondaryMuscles || [];
      const sets = Math.max(1, Number(item.completedSets ?? item.sets) || 1);

      if (primary && stats[primary]) {
        stats[primary].score += sets * 1.0 * recencyWeight;
        stats[primary].totalSets += sets;
        touchedInSession.add(primary);
        if (!stats[primary].lastTrainedDate || log.dateISO > stats[primary].lastTrainedDate) {
          stats[primary].lastTrainedDate = log.dateISO;
        }
        stats[primary].recentExercises.push({
          name: item.name || def?.name || 'Exercise',
          dateISO: log.dateISO,
          sets,
          reps: item.actualReps ?? item.reps ?? null,
          durationSec: item.durationSec ?? null,
          role: 'Primary',
        });
      }

      secondaries.forEach((sec) => {
        if (stats[sec]) {
          stats[sec].score += sets * 0.45 * recencyWeight;
          touchedInSession.add(sec);
          if (!stats[sec].lastTrainedDate || log.dateISO > stats[sec].lastTrainedDate) {
            stats[sec].lastTrainedDate = log.dateISO;
          }
          stats[sec].recentExercises.push({
            name: item.name || def?.name || 'Exercise',
            dateISO: log.dateISO,
            sets,
            reps: item.actualReps ?? item.reps ?? null,
            durationSec: item.durationSec ?? null,
            role: 'Secondary',
          });
        }
      });
    });

    touchedInSession.forEach((mId) => {
      stats[mId].sessionsCount += 1;
    });
  });

  const maxScore = Math.max(6, ...Object.values(stats).map((s) => s.score));
  Object.values(stats).forEach((s) => {
    s.intensity = s.score > 0 ? Math.min(1, Math.round((s.score / maxScore) * 100) / 100) : 0;
    if (s.intensity === 0) s.levelLabel = 'Untrained';
    else if (s.intensity < 0.38) s.levelLabel = 'Light Load';
    else if (s.intensity < 0.72) s.levelLabel = 'Moderate Load';
    else s.levelLabel = 'High Focus';
    s.recentExercises = s.recentExercises.slice(0, 6);
  });

  return stats;
}

/**
 * Generates a reviewable, user-approvable Adaptive Weekly Plan Proposal.
 * Strictly avoids cramming missed workouts into the next day.
 */
export function generateAdaptivePlanProposal({
  fitnessProfile,
  currentPlan,
  workoutLogs = [],
  recoveryLogs = [],
  nutritionProfile = {},
  referenceDateISO = new Date().toISOString().slice(0, 10),
}) {
  if (!currentPlan) return null;

  const metrics = computeFitJourneyMetrics({
    workoutLogs,
    plan: currentPlan,
    referenceDateISO,
  });

  const recentRecovery = recoveryLogs.slice(0, 3);
  const highFatigue = recentRecovery.some(
    (r) => Number(r.fatigueLevel) >= 4 || Number(r.sorenessLevel) >= 4 || Boolean(r.painReported)
  );
  const missedCount = metrics.weeklyCalendar.filter((d) => d.status === 'missed').length;
  const hardSessions = workoutLogs
    .slice(0, 4)
    .filter((l) => l.difficultyFeedback === 'too_hard').length;
  const easySessions = workoutLogs
    .slice(0, 4)
    .filter((l) => l.difficultyFeedback === 'too_easy').length;

  let proposalType = 'maintain_steady';
  let title = 'Maintain Current Weekly Rhythm';
  let rationale =
    'Your recent training load is well-balanced. Keep this weekly schedule while focusing on smooth form and consistent recovery.';
  let nextProfile = { ...fitnessProfile };
  let deload = false;

  if (highFatigue || hardSessions >= 2) {
    proposalType = 'deload_recovery';
    title = 'Recovery-First Deload Week Proposal';
    rationale =
      'Recent logs indicate elevated fatigue, soreness, or high session difficulty. We propose reducing working sets slightly next week and prioritizing mobility without pushing through pain.';
    deload = true;
  } else if (missedCount >= 2 && metrics.workoutsCompletedThisWeek < metrics.plannedWorkoutsThisWeek) {
    proposalType = 'rebalance_schedule';
    title = 'Sustainable Schedule Rebalance Proposal';
    const reducedDays =
      (fitnessProfile.preferredDays?.length || 4) > 3
        ? fitnessProfile.preferredDays.slice(0, Math.max(2, fitnessProfile.preferredDays.length - 1))
        : fitnessProfile.preferredDays;
    nextProfile = { ...fitnessProfile, preferredDays: reducedDays };
    rationale =
      'Life gets busy—missed workouts are never crammed into the next day. Instead, we propose trimming next week to a sustainable day count so consistency stays realistic.';
  } else if (metrics.completionRate >= 85 && easySessions >= 2 && !highFatigue) {
    proposalType = 'increase_progression';
    title = 'Gradual Progression Proposal (+5 min)';
    nextProfile = {
      ...fitnessProfile,
      availableMinutes: Math.min(60, (Number(fitnessProfile.availableMinutes) || 30) + 5),
    };
    rationale =
      'You completed over 85% of your plan and rated recent workouts manageable. We propose adding 5 minutes of structured volume next week while keeping all rest days intact.';
  }

  const proposedPlan = generateWeeklyWorkoutPlan(nextProfile, nutritionProfile, {
    deload,
    weekLabel: 'Proposed Next Week',
  });

  return {
    id: `prop-${Date.now()}`,
    status: 'pending',
    proposalType,
    title,
    rationale,
    createdAt: new Date().toISOString(),
    summary: {
      completionRate: metrics.completionRate,
      missedWorkouts: missedCount,
      highFatigueDetected: highFatigue,
      neverCrammedMissedDays: true,
    },
    proposedFitnessProfile: nextProfile,
    proposedPlan,
  };
}

/**
 * Formats seconds as MM:SS for the Live Workout timer & elapsed clock.
 */
export function formatLiveClock(totalSeconds) {
  const safe = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/**
 * Computes deterministic SVG ring dashoffset, labels, and formatted clocks for the Live Workout timer.
 */
export function computeLiveTimerMetrics(session, radius = 84) {
  const exercises = session?.exercises || [];
  const idx = Math.min(Math.max(0, session?.currentIndex || 0), Math.max(0, exercises.length - 1));
  const current = exercises[idx] || null;
  const isResting = session?.mode === 'rest';
  const totalRingSec = isResting
    ? Math.max(10, current?.restSec || 45)
    : Math.max(15, current?.durationSec || 60);
  const remainingSec = Math.max(0, Math.min(totalRingSec, session?.timerSeconds ?? totalRingSec));
  const progressRatio = totalRingSec > 0 ? remainingSec / totalRingSec : 0;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - progressRatio);

  const statusLabel = session?.paused
    ? 'Paused'
    : isResting
      ? 'Rest Period'
      : `Set ${current?.currentSet || 1} of ${current?.sets || 1}`;

  return {
    idx,
    current,
    isResting,
    totalRingSec,
    remainingSec,
    progressRatio,
    radius,
    circumference,
    dashOffset,
    clockText: formatLiveClock(remainingSec),
    elapsedText: `Elapsed ${formatLiveClock(session?.elapsedSeconds || 0)}`,
    phaseLabel: isResting ? 'Rest Recovery Timer' : 'Active Exercise Timer',
    statusLabel,
    ringStroke: isResting ? '#75D66D' : '#B9F43A',
    restButtonLabel: isResting ? 'Skip Rest' : `Rest (${current?.restSec || 45}s)`,
  };
}

/**
 * Pure 1-second state transition for an active Live Workout session.
 * Transitions automatically from 'rest' back to 'exercise' when rest reaches 0.
 */
export function stepLiveSessionTick(session) {
  if (!session || !session.open || session.paused) {
    return { changed: false, phaseChanged: false, session };
  }
  const exercises = session.exercises || [];
  const idx = Math.min(Math.max(0, session.currentIndex || 0), Math.max(0, exercises.length - 1));
  const current = exercises[idx] || null;

  const nextElapsed = (session.elapsedSeconds || 0) + 1;
  const decremented = Math.max(0, (session.timerSeconds || 0) - 1);
  const prevMode = session.mode || 'exercise';
  let nextMode = prevMode;
  let nextTimer = decremented;
  let phaseChanged = false;

  if (decremented === 0 && prevMode === 'rest') {
    nextMode = 'exercise';
    nextTimer = Math.max(15, current?.durationSec || 60);
    phaseChanged = true;
  }

  return {
    changed: true,
    phaseChanged,
    prevMode,
    nextMode,
    session: {
      ...session,
      elapsedSeconds: nextElapsed,
      timerSeconds: nextTimer,
      mode: nextMode,
    },
  };
}

