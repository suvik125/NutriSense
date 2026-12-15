import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateMetCalories,
  computeBmi,
  computeFitJourneyMetrics,
  computeLiveTimerMetrics,
  computeMuscleHeatmap,
  evaluateReadinessScreening,
  formatLiveClock,
  generateAdaptivePlanProposal,
  generateWeeklyWorkoutPlan,
  stepLiveSessionTick,
  validateBodyMeasurement,
  validateFitnessProfile,
} from './fitjourneyEngine.js';
import {
  getFitJourneyAssets,
  isSafeMediaUrl,
  resolveExerciseMedia,
  resolveFitJourneyGenderVariant,
} from './fitjourneyAssets.js';
import {
  CURATED_EXERCISE_DB_MAP,
  FREE_EXERCISE_DB_IMG_BASE,
  matchExerciseFromCatalog,
} from '../services/fitjourneyMedia.js';
import { EXERCISE_LIBRARY } from '../data/fitjourneyExercises.js';

test('MET calorie estimation follows MET * weightKg * hours accurately', () => {
  const res = calculateMetCalories({ met: 5.0, weightKg: 72, durationMinutes: 30 });
  assert.equal(res.calories, 180);
  assert.equal(res.source, 'formula_estimated');
  assert.match(res.label, /Estimated/i);

  const zeroRes = calculateMetCalories({ met: 0, weightKg: 72, durationMinutes: 30 });
  assert.equal(zeroRes.calories, 0);
});

test('Gender-based asset manager isolates male, female, and neutral assets strictly', () => {
  assert.equal(resolveFitJourneyGenderVariant('male'), 'male');
  assert.equal(resolveFitJourneyGenderVariant('Female'), 'female');
  assert.equal(resolveFitJourneyGenderVariant('other'), 'neutral');
  assert.equal(resolveFitJourneyGenderVariant(''), 'neutral');

  const maleAssets = getFitJourneyAssets('male');
  const femaleAssets = getFitJourneyAssets('female');
  const neutralAssets = getFitJourneyAssets(null);

  assert.match(maleAssets.heroImage, /\/assets\/fitjourney\/male\/hero\.svg$/);
  assert.match(femaleAssets.heroImage, /\/assets\/fitjourney\/female\/hero\.svg$/);
  assert.match(neutralAssets.heroImage, /\/assets\/fitjourney\/neutral\/hero\.svg$/);
  assert.ok(!femaleAssets.getExerciseVisual('strength').includes('/male/'));
  assert.ok(!maleAssets.getExerciseVisual('cardio').includes('/female/'));
});

test('Readiness screening flags medical risk and caps intensity to mobility_only', () => {
  const medicalFlagged = evaluateReadinessScreening({ chestPain: true });
  assert.equal(medicalFlagged.cleared, false);
  assert.equal(medicalFlagged.level, 'medical_review_required');
  assert.equal(medicalFlagged.recommendedIntensityCap, 'mobility_only');

  const plan = generateWeeklyWorkoutPlan(
    {
      experienceLevel: 'intermediate',
      equipment: 'full_gym',
      availableMinutes: 45,
      preferredDays: ['Mon', 'Wed', 'Fri'],
      readiness: { chestPain: true },
    },
    { biometrics: { goal: 'lose', weightKg: 75 } }
  );
  const trainingDays = plan.days.filter((d) => !d.isRestDay);
  assert.equal(trainingDays.length, 3);
  trainingDays.forEach((day) => {
    day.exercises.forEach((ex) => {
      assert.ok(
        ['Warm-up', 'Mobility', 'Cool-down', 'Recovery'].includes(ex.category),
        `Expected mobility-safe exercise, got ${ex.category}`
      );
    });
  });
});

test('Weekly plan respects equipment limits, joint limitations, and rest days', () => {
  const plan = generateWeeklyWorkoutPlan(
    {
      experienceLevel: 'beginner',
      equipment: 'no_equipment',
      availableMinutes: 30,
      preferredDays: ['Mon', 'Tue', 'Thu', 'Sat'],
      limitations: ['knee', 'high_impact'],
      readiness: {},
    },
    { biometrics: { goal: 'lose', weightKg: 70 } }
  );

  assert.equal(plan.days.length, 7);
  const activeDays = plan.days.filter((d) => !d.isRestDay);
  const restDays = plan.days.filter((d) => d.isRestDay);
  assert.equal(activeDays.length, 4);
  assert.equal(restDays.length, 3);

  activeDays.forEach((day) => {
    assert.ok(day.exercises.length >= 4);
    day.exercises.forEach((ex) => {
      assert.equal(ex.equipment, 'no_equipment');
      const fullDef = EXERCISE_LIBRARY.find((e) => e.id === ex.exerciseId);
      assert.ok(!(fullDef.contraindications || []).includes('knee'));
      assert.ok(!(fullDef.contraindications || []).includes('high_impact'));
    });
  });
});

test('Metrics return authentic zero/empty states when user has no logs', () => {
  const metrics = computeFitJourneyMetrics({
    workoutLogs: [],
    activityCalorieLogs: [],
    plan: null,
    bodyMeasurements: [],
    timeframe: '1W',
    referenceDateISO: '2026-05-14',
  });

  assert.equal(metrics.totalWorkouts, 0);
  assert.equal(metrics.workoutsCompletedThisWeek, 0);
  assert.equal(metrics.totalActiveMinutes, 0);
  assert.equal(metrics.estimatedCaloriesBurned, 0);
  assert.equal(metrics.currentStreak, 0);
  assert.deepEqual(metrics.personalRecords, []);
  assert.equal(metrics.latestMeasurement, null);
});

test('Metrics and muscle heatmap aggregate real logged workouts accurately', () => {
  const plan = generateWeeklyWorkoutPlan(
    {
      experienceLevel: 'beginner',
      equipment: 'dumbbells',
      availableMinutes: 30,
      preferredDays: ['Mon', 'Wed', 'Fri'],
    },
    { biometrics: { goal: 'recomp', weightKg: 74 } }
  );

  const logs = [
    {
      id: 'wlog-1',
      dateISO: '2026-05-13',
      status: 'completed',
      durationMinutes: 32,
      estimatedCalories: 195,
      difficultyFeedback: 'just_right',
      exercises: [
        {
          exerciseId: 'ex-goblet-squat',
          name: 'Dumbbell Goblet Squat',
          primaryMuscle: 'quads',
          secondaryMuscles: ['glutes', 'abs'],
          completedSets: 3,
          actualReps: 12,
          weightKg: 16,
        },
        {
          exerciseId: 'ex-db-floor-press',
          name: 'Dumbbell Floor / Bench Press',
          primaryMuscle: 'chest',
          secondaryMuscles: ['arms', 'shoulders'],
          completedSets: 3,
          actualReps: 12,
          weightKg: 14,
        },
      ],
    },
    {
      id: 'wlog-2',
      dateISO: '2026-05-14',
      status: 'completed',
      durationMinutes: 28,
      estimatedCalories: 170,
      difficultyFeedback: 'just_right',
      exercises: [
        {
          exerciseId: 'ex-bent-over-row-db',
          name: 'Dumbbell Bent-Over Row',
          primaryMuscle: 'back',
          secondaryMuscles: ['arms'],
          completedSets: 3,
          actualReps: 12,
          weightKg: 14,
        },
      ],
    },
  ];

  const metrics = computeFitJourneyMetrics({
    workoutLogs: logs,
    plan,
    timeframe: '1W',
    referenceDateISO: '2026-05-14',
  });

  assert.equal(metrics.totalWorkouts, 2);
  assert.equal(metrics.workoutsCompletedThisWeek, 2);
  assert.equal(metrics.totalActiveMinutes, 60);
  assert.equal(metrics.estimatedCaloriesBurned, 365);
  assert.equal(metrics.currentStreak, 2);
  assert.equal(metrics.personalRecords.length, 3);

  const heatmap = computeMuscleHeatmap(logs, EXERCISE_LIBRARY, '2026-05-14');
  assert.ok(heatmap.quads.intensity > 0);
  assert.ok(heatmap.chest.intensity > 0);
  assert.ok(heatmap.back.intensity > 0);
  assert.equal(heatmap.calves.intensity, 0);
  assert.equal(heatmap.quads.recentExercises[0].name, 'Dumbbell Goblet Squat');
});

test('Adaptive proposal responds to high fatigue with deload and never crams missed workouts', () => {
  const fitnessProfile = {
    experienceLevel: 'intermediate',
    equipment: 'no_equipment',
    availableMinutes: 30,
    preferredDays: ['Mon', 'Tue', 'Thu', 'Fri'],
    limitations: [],
    readiness: {},
  };
  const currentPlan = generateWeeklyWorkoutPlan(fitnessProfile, {
    biometrics: { goal: 'recomp', weightKg: 72 },
  });

  const deloadProp = generateAdaptivePlanProposal({
    fitnessProfile,
    currentPlan,
    workoutLogs: [],
    recoveryLogs: [{ fatigueLevel: 5, sorenessLevel: 4, painReported: false }],
    referenceDateISO: '2026-05-14',
  });
  assert.equal(deloadProp.proposalType, 'deload_recovery');
  assert.equal(deloadProp.proposedPlan.deload, true);
  assert.equal(deloadProp.summary.neverCrammedMissedDays, true);

  const rebalanceProp = generateAdaptivePlanProposal({
    fitnessProfile,
    currentPlan,
    workoutLogs: [],
    recoveryLogs: [],
    referenceDateISO: '2026-05-16',
  });
  assert.equal(rebalanceProp.proposalType, 'rebalance_schedule');
  assert.ok(rebalanceProp.proposedFitnessProfile.preferredDays.length < fitnessProfile.preferredDays.length);
});

test('Validation helpers reject out-of-range measurements and invalid profiles', () => {
  assert.equal(validateFitnessProfile({ experienceLevel: 'beginner', equipment: 'dumbbells', availableMinutes: 30, preferredDays: ['Mon', 'Wed', 'Fri'] }).valid, true);
  assert.equal(validateFitnessProfile({ experienceLevel: 'beginner', equipment: 'dumbbells', availableMinutes: 5, preferredDays: [] }).valid, false);

  assert.equal(validateBodyMeasurement({ weightKg: 72, waistCm: 80, bodyFatPct: 18.5 }).valid, true);
  assert.equal(validateBodyMeasurement({ weightKg: 10 }).valid, false);

  const bmiRes = computeBmi(72, 173);
  assert.equal(bmiRes.bmi, 24.1);
  assert.equal(bmiRes.category, 'Healthy');
});

test('resolveExerciseMedia enforces strict gender isolation for Supabase overrides', () => {
  const exercise = { id: 'ex-bodyweight-squat', visualKey: 'strength' };
  const importedMediaMap = {
    'ex-bodyweight-squat': {
      male_image_url: 'https://cdn.example.com/male-squat.jpg',
      female_image_url: 'https://cdn.example.com/female-squat.jpg',
      neutral_image_url: 'https://cdn.example.com/neutral-squat.jpg',
      imageUrls: [
        `${FREE_EXERCISE_DB_IMG_BASE}Bodyweight_Squat/0.jpg`,
        `${FREE_EXERCISE_DB_IMG_BASE}Bodyweight_Squat/1.jpg`,
      ],
    },
  };

  const maleRes = resolveExerciseMedia(exercise, 'male', importedMediaMap);
  assert.equal(maleRes.genderVariant, 'male');
  assert.equal(maleRes.primaryUrl, 'https://cdn.example.com/male-squat.jpg');
  assert.equal(maleRes.secondaryUrl, null);
  assert.equal(maleRes.hasSecondaryPosition, false);
  assert.equal(maleRes.fallbackUrl, '/assets/fitjourney/male/workout-strength.svg');

  const femaleRes = resolveExerciseMedia(exercise, 'female', importedMediaMap);
  assert.equal(femaleRes.genderVariant, 'female');
  assert.equal(femaleRes.primaryUrl, 'https://cdn.example.com/female-squat.jpg');
  assert.notEqual(femaleRes.primaryUrl, maleRes.primaryUrl);
  assert.ok(!femaleRes.primaryUrl.includes('/male-squat'));
  assert.equal(femaleRes.fallbackUrl, '/assets/fitjourney/female/workout-strength.svg');

  // If ONLY male override exists, female must NEVER receive male_image_url
  const maleOnlyMap = {
    'ex-bodyweight-squat': {
      male_image_url: 'https://cdn.example.com/male-only.jpg',
      female_image_url: '',
      neutral_image_url: '',
      imageUrls: [
        `${FREE_EXERCISE_DB_IMG_BASE}Bodyweight_Squat/0.jpg`,
        `${FREE_EXERCISE_DB_IMG_BASE}Bodyweight_Squat/1.jpg`,
      ],
    },
  };
  const femaleFallbackToDb = resolveExerciseMedia(exercise, 'female', maleOnlyMap);
  assert.equal(
    femaleFallbackToDb.primaryUrl,
    `${FREE_EXERCISE_DB_IMG_BASE}Bodyweight_Squat/0.jpg`
  );
  assert.equal(
    femaleFallbackToDb.secondaryUrl,
    `${FREE_EXERCISE_DB_IMG_BASE}Bodyweight_Squat/1.jpg`
  );
  assert.equal(femaleFallbackToDb.hasSecondaryPosition, true);
  assert.equal(femaleFallbackToDb.fallbackUrl, '/assets/fitjourney/female/workout-strength.svg');

  // If ONLY female override exists, male must NEVER receive female_image_url
  const femaleOnlyMap = {
    'ex-bodyweight-squat': {
      male_image_url: '',
      female_image_url: 'https://cdn.example.com/female-only.jpg',
      neutral_image_url: '',
      imageUrls: [],
    },
  };
  const maleFallbackToSvg = resolveExerciseMedia(exercise, 'male', femaleOnlyMap);
  assert.equal(maleFallbackToSvg.primaryUrl, '/assets/fitjourney/male/workout-strength.svg');
  assert.equal(maleFallbackToSvg.fallbackUrl, '/assets/fitjourney/male/workout-strength.svg');
  assert.equal(maleFallbackToSvg.hasSecondaryPosition, false);
});

test('resolveExerciseMedia rejects unsafe URLs and gracefully falls back to gender SVG', () => {
  assert.equal(isSafeMediaUrl('https://cdn.jsdelivr.net/test.jpg'), true);
  assert.equal(isSafeMediaUrl('/assets/fitjourney/female/workout-core.svg'), true);
  assert.equal(isSafeMediaUrl('javascript:alert(1)'), false);
  assert.equal(isSafeMediaUrl('data:text/html,<script>alert(1)</script>'), false);

  const unsafeMap = {
    'ex-forearm-plank': {
      female_image_url: 'javascript:alert(1)',
      imageUrls: ['javascript:void(0)'],
    },
  };
  const res = resolveExerciseMedia({ id: 'ex-forearm-plank', visualKey: 'core' }, 'female', unsafeMap);
  assert.equal(res.primaryUrl, '/assets/fitjourney/female/workout-core.svg');
  assert.equal(res.fallbackUrl, '/assets/fitjourney/female/workout-core.svg');
  assert.equal(res.hasSecondaryPosition, false);
});

test('Every FitJourney exercise has curated photo mapping and scored keyword fallback works', () => {
  for (const ex of EXERCISE_LIBRARY) {
    assert.ok(
      CURATED_EXERCISE_DB_MAP[ex.id],
      `Missing curated free-exercise-db mapping for ${ex.id}`
    );
  }

  const miniCatalog = [
    {
      id: 'Dumbbell_Lunges',
      name: 'Dumbbell Lunges',
      primaryMuscles: ['quadriceps'],
      equipment: 'dumbbell',
      category: 'strength',
      images: ['Dumbbell_Lunges/0.jpg', 'Dumbbell_Lunges/1.jpg'],
    },
    {
      id: 'Plank',
      name: 'Plank',
      primaryMuscles: ['abdominals'],
      equipment: 'body only',
      category: 'strength',
      images: ['Plank/0.jpg', 'Plank/1.jpg'],
    },
  ];

  const customMatch = matchExerciseFromCatalog(
    {
      id: 'ex-custom-lunge',
      name: 'Walking Dumbbell Lunge',
      primaryMuscle: 'quads',
      equipment: 'dumbbells',
      category: 'Strength',
    },
    miniCatalog
  );
  assert.equal(customMatch.dbId, 'Dumbbell_Lunges');
  assert.equal(customMatch.imageUrls.length, 2);
  assert.match(customMatch.imageUrls[0], /^https:\/\/cdn\.jsdelivr\.net\/gh\/yuhonas\/free-exercise-db@main\/exercises\/Dumbbell_Lunges\/0\.jpg$/);
});

test('Live workout timer helpers format clocks, compute ring metrics, and step ticks cleanly', () => {
  assert.equal(formatLiveClock(0), '00:00');
  assert.equal(formatLiveClock(59), '00:59');
  assert.equal(formatLiveClock(65), '01:05');

  const baseSession = {
    id: 'live-1',
    open: true,
    paused: false,
    mode: 'exercise',
    currentIndex: 0,
    elapsedSeconds: 10,
    timerSeconds: 30,
    exercises: [
      { id: 'ex-1', name: 'Squats', sets: 3, currentSet: 2, durationSec: 60, restSec: 45 },
    ],
  };

  const m1 = computeLiveTimerMetrics(baseSession);
  assert.equal(m1.clockText, '00:30');
  assert.equal(m1.elapsedText, 'Elapsed 00:10');
  assert.equal(m1.phaseLabel, 'Active Exercise Timer');
  assert.equal(m1.statusLabel, 'Set 2 of 3');
  assert.ok(Math.abs(m1.dashOffset - m1.circumference * 0.5) < 0.01);

  const tick1 = stepLiveSessionTick(baseSession);
  assert.equal(tick1.changed, true);
  assert.equal(tick1.phaseChanged, false);
  assert.equal(tick1.session.elapsedSeconds, 11);
  assert.equal(tick1.session.timerSeconds, 29);

  // Paused session does not advance
  const pausedTick = stepLiveSessionTick({ ...baseSession, paused: true });
  assert.equal(pausedTick.changed, false);

  // Rest timer reaching 0 transitions cleanly back to exercise mode & resets duration
  const restEnd = stepLiveSessionTick({
    ...baseSession,
    mode: 'rest',
    timerSeconds: 1,
  });
  assert.equal(restEnd.changed, true);
  assert.equal(restEnd.phaseChanged, true);
  assert.equal(restEnd.nextMode, 'exercise');
  assert.equal(restEnd.session.mode, 'exercise');
  assert.equal(restEnd.session.timerSeconds, 60);
});

