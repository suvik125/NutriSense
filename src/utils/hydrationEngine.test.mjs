import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GLASS_SIZE_ML,
  MAX_HYDRATION_ML,
  MIN_HYDRATION_ML,
  calculatePersonalizedHydrationTarget,
  formatNextReminderCountdown,
} from './hydrationEngine.js';

test('calculates deterministic target from weight, gender, height, job, exercise, and goal', () => {
  // Default demo profile: 76kg male (2660) + desk (0) + moderate (450) + recomp (300) = 3410 -> rounds to 3500ml (14 glasses)
  const res = calculatePersonalizedHydrationTarget({
    biometrics: {
      age: 29,
      gender: 'male',
      heightCm: 178,
      weightKg: 76,
      jobType: 'desk',
      activityLevel: 'moderate',
      goal: 'recomp',
    },
    healthConditions: [],
    allergies: [],
    illnessMode: 'none',
  });

  assert.equal(res.glassSizeMl, GLASS_SIZE_ML);
  assert.equal(res.targetMl, 3500);
  assert.equal(res.targetGlasses, 14);
  assert.equal(res.targetLiters, 3.5);
  assert.equal(res.missingKeyMetrics, false);
  assert.equal(res.isFluidRestricted, false);
  assert.equal(res.symptomBoostMl, 0);
  assert.ok(res.breakdown.length >= 4);
});

test('handles female base rate, tall stature (+100ml), age >= 55 pacing tip, and fat loss goal', () => {
  // 64kg female (1984) + height 182 (+100) + standing (+200) + light exercise (+250) + lose (+250) = 2784 -> 2750ml (11 glasses)
  const res = calculatePersonalizedHydrationTarget({
    biometrics: {
      age: 58,
      gender: 'female',
      heightCm: 182,
      weightKg: 64,
      jobType: 'standing',
      activityLevel: 'light',
      goal: 'lose',
    },
    healthConditions: ['Diabetes / Blood Sugar'],
    allergies: ['Dairy'],
    illnessMode: 'none',
  });

  // With Diabetes (+200): 2784 + 200 = 2984 -> rounds to 3000ml (12 glasses)
  assert.equal(res.targetMl, 3000);
  assert.equal(res.targetGlasses, 12);
  assert.ok(res.agePacingTip.includes('Thirst cues weaken with age'));
  assert.ok(res.allergyTip.toLowerCase().includes('dairy-free'));
  assert.ok(res.breakdown.some((b) => b.label.includes('Stature') && b.ml === 100));
  assert.ok(res.breakdown.some((b) => b.label === 'Health Support' && b.ml === 200));
});

test('boosts target by +500ml (+2 glasses) for Fever or Stomach Upset and +250ml (+1 glass) for Cold/Throat/Fatigue', () => {
  const baseProfile = {
    biometrics: {
      age: 26,
      gender: 'female',
      heightCm: 165,
      weightKg: 60,
      jobType: 'desk',
      activityLevel: 'sedentary',
      goal: 'maintain',
    },
    healthConditions: [],
    allergies: [],
  };

  const normal = calculatePersonalizedHydrationTarget(baseProfile, 'none');
  const fever = calculatePersonalizedHydrationTarget(baseProfile, 'fever');
  const stomach = calculatePersonalizedHydrationTarget(baseProfile, 'stomach');
  const cold = calculatePersonalizedHydrationTarget(baseProfile, 'cold');
  const fatigue = calculatePersonalizedHydrationTarget(baseProfile, 'fatigue');

  assert.equal(fever.symptomBoostMl, 500);
  assert.equal(fever.symptomBoostLabel, 'Recovery Fluid Boost');
  assert.equal(fever.targetMl - normal.targetMl, 500);
  assert.equal(fever.targetGlasses - normal.targetGlasses, 2);

  assert.equal(stomach.symptomBoostMl, 500);
  assert.equal(stomach.targetGlasses - normal.targetGlasses, 2);

  assert.equal(cold.symptomBoostMl, 250);
  assert.equal(cold.symptomBoostLabel, 'Gentle Recovery Boost');
  assert.equal(cold.targetMl - normal.targetMl, 250);
  assert.equal(cold.targetGlasses - normal.targetGlasses, 1);

  assert.equal(fatigue.symptomBoostMl, 250);
  assert.equal(fatigue.targetGlasses - normal.targetGlasses, 1);
});

test('enforces medical safety guardrail for kidney disease / heart failure / edema without high-volume boosts', () => {
  const restricted = calculatePersonalizedHydrationTarget(
    {
      biometrics: {
        age: 62,
        gender: 'male',
        heightCm: 185,
        weightKg: 95,
        jobType: 'physical',
        activityLevel: 'athlete',
        goal: 'gain',
      },
      healthConditions: ['Chronic Kidney Disease'],
      allergies: [],
    },
    'fever'
  );

  assert.equal(restricted.isFluidRestricted, true);
  assert.ok(restricted.medicalSafetyNote.includes("doctor's prescribed daily fluid limit"));
  assert.equal(restricted.symptomBoostMl, 0);
  assert.ok(restricted.targetMl <= 2000 && restricted.targetMl >= MIN_HYDRATION_ML);
});

test('clamps safely between 1,500ml (6 glasses) and 4,500ml (18 glasses) and flags missing weight', () => {
  const low = calculatePersonalizedHydrationTarget({
    biometrics: { weightKg: 35, gender: 'female', jobType: 'desk', activityLevel: 'sedentary', goal: 'maintain' },
  });
  assert.equal(low.targetMl, MIN_HYDRATION_ML);
  assert.equal(low.targetGlasses, 6);

  const high = calculatePersonalizedHydrationTarget(
    {
      biometrics: {
        weightKg: 130,
        heightCm: 196,
        gender: 'male',
        jobType: 'physical',
        activityLevel: 'athlete',
        goal: 'gain',
      },
    },
    'fever'
  );
  assert.equal(high.targetMl, MAX_HYDRATION_ML);
  assert.equal(high.targetGlasses, 18);

  const missing = calculatePersonalizedHydrationTarget({ biometrics: {} });
  assert.equal(missing.missingKeyMetrics, true);
  assert.equal(missing.targetMl, 2000);
  assert.equal(missing.targetGlasses, 8);
});

test('formatNextReminderCountdown formats hours and minutes cleanly when enabled', () => {
  const now = 1_700_000_000_000;
  assert.equal(
    formatNextReminderCountdown({ lastReminderAt: now }, { hydrationIntervalEnabled: false }, now),
    ''
  );
  assert.equal(
    formatNextReminderCountdown(
      { lastReminderAt: now - 2 * 60_000 },
      { hydrationIntervalEnabled: true, hydrationReminderIntervalHours: 2 },
      now
    ),
    'Next sip in 1h 58m'
  );
  assert.equal(
    formatNextReminderCountdown(
      { lastReminderAt: now - 95 * 60_000 },
      { hydrationIntervalEnabled: true, hydrationReminderIntervalHours: 2 },
      now
    ),
    'Next sip in 25m'
  );
  assert.equal(
    formatNextReminderCountdown(
      { lastReminderAt: now - 125 * 60_000 },
      { hydrationIntervalEnabled: true, hydrationReminderIntervalHours: 2 },
      now
    ),
    'Sip due soon'
  );
});
