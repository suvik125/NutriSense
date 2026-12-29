// src/utils/hydrationEngine.js
// Deterministic Personalized Hydration Target Calculator for NutriSense.
// Combines biometrics (weight, gender, height, age), daily job activity, exercise load,
// fitness goal, live "I'm Feeling Unwell" symptoms, health conditions (with medical
// fluid-restriction guardrails), and allergy-aware hydration guidance.

export const GLASS_SIZE_ML = 250;
export const MIN_HYDRATION_ML = 1500; // 6 glasses
export const MAX_HYDRATION_ML = 4500; // 18 glasses
export const FALLBACK_BASE_ML = 2000; // 8 glasses when weight is missing

const FLUID_RESTRICTION_PATTERN =
  /\b(kidney\s*disease|chronic\s*kidney|ckd|renal\s*(failure|disease|insufficiency)|heart\s*failure|chf|congestive\s*heart|edema|oedema|fluid\s*restrict|dialysis)\b/i;

const HYDRATION_SUPPORT_CONDITION_PATTERN =
  /\b(diabetes|blood\s*sugar|hyperglycemia|gout|kidney\s*stone|uric\s*acid)\b/i;

function normalizeText(value) {
  return String(value ?? '')
    .trim()
    .toLowerCase();
}

function classifyJobActivity(jobType) {
  const raw = normalizeText(jobType);
  if (!raw || /\b(desk|sedentary|student|office|remote|sitting)\b/.test(raw)) {
    return { ml: 0, label: 'Desk / Sedentary', reason: 'Standard seated workday' };
  }
  if (/\b(heavy|outdoor|labor|labour|construction|physical|manual)\b/.test(raw)) {
    return { ml: 600, label: 'Heavy Physical / Outdoor', reason: 'High sweat & physical demand' };
  }
  if (/\b(active|fieldwork|field|commut|delivery|courier|warehouse)\b/.test(raw) && !raw.includes('light')) {
    return { ml: 400, label: 'Active / Fieldwork', reason: 'On-the-move daily schedule' };
  }
  if (/\b(light|standing|teaching|teacher|retail|nurse|chef|light_active)\b/.test(raw)) {
    return { ml: 200, label: 'Light / Standing', reason: 'Standing & light daily movement' };
  }
  return { ml: 0, label: 'Desk / Sedentary', reason: 'Standard daily routine' };
}

function classifyExerciseLevel(activityLevel) {
  const raw = normalizeText(activityLevel);
  if (!raw || /\b(none|sedentary)\b/.test(raw)) {
    return { ml: 0, label: 'Sedentary', reason: 'No regular sweat sessions' };
  }
  if (/\b(very|athlete|intense|5\+|6\+|daily)\b/.test(raw)) {
    return { ml: 700, label: 'Very Active / Athlete', reason: '5+ training days/week' };
  }
  if (/\b(moderate|3-4|3–4|medium)\b/.test(raw)) {
    return { ml: 450, label: 'Moderate (3–4d/wk)', reason: 'Regular sweat replenishment' };
  }
  if (/\b(light|1-2|1–2|casual)\b/.test(raw)) {
    return { ml: 250, label: 'Light (1–2d/wk)', reason: 'Light weekly workouts' };
  }
  return { ml: 0, label: 'Sedentary', reason: 'Baseline activity' };
}

function classifyFitnessGoal(goal, healthConditions = []) {
  const raw = normalizeText(goal);
  const hasGymFocus = (healthConditions || []).some((c) => /gym|muscle/i.test(String(c)));

  if (/\b(lose|fat\s*loss|cut|cutting|weight\s*loss|slim)\b/.test(raw)) {
    return { ml: 250, label: 'Fat Loss', reason: 'Supports metabolism & satiety' };
  }
  if (/\b(gain|bulk|muscle|recomp|high\s*protein|lean)\b/.test(raw)) {
    return {
      ml: 300,
      label: raw.includes('recomp') ? 'Body Recomp' : 'Muscle Gain',
      reason: 'Supports higher protein turnover',
    };
  }
  if (hasGymFocus) {
    return { ml: 300, label: 'Muscle Focus', reason: 'Supports higher protein turnover' };
  }
  return { ml: 0, label: 'Maintain', reason: 'Balanced everyday maintenance' };
}

function classifySymptomBoost(activeSymptoms) {
  const list = Array.isArray(activeSymptoms)
    ? activeSymptoms.map(normalizeText).filter(Boolean)
    : activeSymptoms && normalizeText(activeSymptoms) !== 'none'
      ? [normalizeText(activeSymptoms)]
      : [];

  if (list.length === 0) {
    return { ml: 0, label: '', badgeText: '', reason: '' };
  }

  const hasFever = list.some((s) => s === 'fever' || s.includes('fever'));
  const hasStomach = list.some((s) => s === 'stomach' || s.includes('stomach'));
  if (hasFever || hasStomach) {
    const symptomName = hasFever ? 'Fever' : 'Stomach Upset';
    return {
      ml: 500,
      label: 'Recovery Fluid Boost',
      badgeText: hasFever ? '+500ml Fever Boost' : '+500ml Recovery Boost',
      reason: `Extra fluids & electrolytes for ${symptomName.toLowerCase()} recovery`,
    };
  }

  const hasCold = list.some((s) => s === 'cold' || s.includes('congestion'));
  const hasSoreThroat = list.some((s) => s === 'sore_throat' || s.includes('throat'));
  const hasFatigue = list.some((s) => s === 'fatigue' || s.includes('tired'));
  if (hasCold || hasSoreThroat || hasFatigue) {
    const symptomName = hasCold
      ? 'Cold & Congestion'
      : hasSoreThroat
        ? 'Sore Throat'
        : 'Fatigue';
    return {
      ml: 250,
      label: 'Gentle Recovery Boost',
      badgeText: `+250ml ${hasCold ? 'Cold' : hasSoreThroat ? 'Throat' : 'Fatigue'} Boost`,
      reason: `Warm fluids support ${symptomName.toLowerCase()} comfort`,
    };
  }

  return { ml: 0, label: '', badgeText: '', reason: '' };
}

function buildAllergyHydrationTip(allergies = [], isFluidRestricted = false) {
  const norm = (Array.isArray(allergies) ? allergies : []).map(normalizeText);
  const hasCitrus = norm.some((a) => /citrus|lemon|orange|lime/.test(a));
  const hasDairy = norm.some((a) => /dairy|milk|lactose/.test(a));
  const hasNuts = norm.some((a) => /nut|peanut|almond|cashew/.test(a));

  if (isFluidRestricted) {
    return 'Sip small, measured portions of plain water spaced evenly through the day and count soups or tea toward your clinician’s limit.';
  }
  if (hasCitrus && hasDairy) {
    return 'Allergy-safe pick: stick to plain filtered water, tender coconut water, or mild ginger-mint herbal tea (skip lemon water & dairy shakes).';
  }
  if (hasCitrus) {
    return 'Citrus-free hydration: enjoy plain water, cucumber-mint infusions, or tender coconut water instead of lemon or citrus drinks.';
  }
  if (hasDairy) {
    return 'Dairy-free hydration: pair plain water with tender coconut water or unsweetened herbal infusions instead of milk-based drinks or lassi.';
  }
  if (hasNuts) {
    return 'Nut-free hydration: stick to plain water, coconut water, or clear herbal tea rather than almond or nut-milk smoothies.';
  }
  return 'Space sips steadily across the day—pair plain water with herbal tea or electrolyte-rich coconut water after workouts.';
}

/**
 * Deterministic Personalized Hydration Engine.
 * Reads full profile biometrics, job type, exercise level, fitness goal,
 * health considerations, allergies, and live "I'm Feeling Unwell" symptoms.
 */
export function calculatePersonalizedHydrationTarget(profile = {}, activeSymptoms = null) {
  const bio = profile?.biometrics || profile || {};
  const healthConditions = Array.isArray(profile?.healthConditions) ? profile.healthConditions : [];
  const allergies = Array.isArray(profile?.allergies) ? profile.allergies : [];
  const symptomsInput =
    activeSymptoms !== null && activeSymptoms !== undefined
      ? activeSymptoms
      : profile?.illnessMode || 'none';

  const rawWeight = Number(bio.weightKg);
  const hasValidWeight = Number.isFinite(rawWeight) && rawWeight >= 25 && rawWeight <= 300;
  const rawHeight = Number(bio.heightCm);
  const hasValidHeight = Number.isFinite(rawHeight) && rawHeight >= 90 && rawHeight <= 250;
  const rawAge = Number(bio.age);
  const hasValidAge = Number.isFinite(rawAge) && rawAge >= 10 && rawAge <= 120;

  const missingKeyMetrics = !hasValidWeight;
  const gender = normalizeText(bio.gender);

  // 1. Base intake by weight & gender
  let mlPerKg = 33;
  let genderLabel = 'Standard';
  if (gender === 'male') {
    mlPerKg = 35;
    genderLabel = 'Male';
  } else if (gender === 'female') {
    mlPerKg = 31;
    genderLabel = 'Female';
  }

  const baseMl = hasValidWeight ? Math.round(rawWeight * mlPerKg) : FALLBACK_BASE_ML;
  const baseLabel = hasValidWeight
    ? `Base (${Math.round(rawWeight)}kg · ${genderLabel})`
    : 'Baseline (Default)';
  const baseReason = hasValidWeight
    ? `${mlPerKg} ml/kg body weight`
    : 'Add weight in your profile for precision';

  // 2. Medical Safety Guardrail check (Kidney Disease / Heart Failure / Edema / Fluid Restriction)
  const conditionText = healthConditions.map((c) => String(c || '')).join(' | ');
  const isFluidRestricted = FLUID_RESTRICTION_PATTERN.test(conditionText);
  const medicalSafetyNote = isFluidRestricted
    ? "Medical Note: Follow your doctor's prescribed daily fluid limit."
    : '';

  const agePacingTip =
    hasValidAge && rawAge >= 55
      ? 'Thirst cues weaken with age — steady small sips help.'
      : '';

  const allergyTip = buildAllergyHydrationTip(allergies, isFluidRestricted);

  const breakdown = [{ label: baseLabel, ml: baseMl, reason: baseReason }];

  if (isFluidRestricted) {
    // Conservative baseline only — suppress all high-volume boosts
    const conservativeMl = Math.max(MIN_HYDRATION_ML, Math.min(2000, baseMl));
    const targetGlasses = Math.max(6, Math.min(8, Math.round(conservativeMl / GLASS_SIZE_ML)));
    const targetMl = targetGlasses * GLASS_SIZE_ML;
    const targetLiters = Number((targetMl / 1000).toFixed(2));
    breakdown[0] = {
      label: 'Conservative Baseline',
      ml: targetMl,
      reason: 'High-volume boosts paused for fluid-safety guardrail',
    };
    return {
      targetMl,
      targetGlasses,
      targetLiters,
      glassSizeMl: GLASS_SIZE_ML,
      breakdown,
      symptomBoostMl: 0,
      symptomBoostLabel: '',
      symptomBadgeText: '',
      allergyTip,
      agePacingTip,
      medicalSafetyNote,
      isFluidRestricted: true,
      missingKeyMetrics,
    };
  }

  let runningMl = baseMl;

  // 3. Height nuance
  if (hasValidHeight && rawHeight >= 180) {
    runningMl += 100;
    breakdown.push({
      label: `Stature (${Math.round(rawHeight)}cm)`,
      ml: 100,
      reason: 'Tall frame fluid buffer',
    });
  }

  // 4. Daily job type / lifestyle activity
  const job = classifyJobActivity(bio.jobType);
  runningMl += job.ml;
  breakdown.push({
    label: `Job (${job.label})`,
    ml: job.ml,
    reason: job.reason,
  });

  // 5. Exercise level
  const exercise = classifyExerciseLevel(bio.activityLevel);
  runningMl += exercise.ml;
  breakdown.push({
    label: `Exercise (${exercise.label})`,
    ml: exercise.ml,
    reason: exercise.reason,
  });

  // 6. Fitness goal
  const goal = classifyFitnessGoal(bio.goal, healthConditions);
  runningMl += goal.ml;
  breakdown.push({
    label: `Goal (${goal.label})`,
    ml: goal.ml,
    reason: goal.reason,
  });

  // 7. Health considerations support (Diabetes / Blood Sugar / Gout / Kidney Stones)
  const hasMetabolicSupport = HYDRATION_SUPPORT_CONDITION_PATTERN.test(conditionText);
  if (hasMetabolicSupport) {
    runningMl += 200;
    breakdown.push({
      label: 'Health Support',
      ml: 200,
      reason: 'Supports blood sugar & metabolic balance',
    });
  }

  // 8. Live "I'm Feeling Unwell" symptom recovery boost
  const symptom = classifySymptomBoost(symptomsInput);
  if (symptom.ml > 0) {
    runningMl += symptom.ml;
    breakdown.push({
      label: symptom.label,
      ml: symptom.ml,
      reason: symptom.reason,
    });
  }

  // 9. Safe physiological clamp (1,500 ml – 4,500 ml) & rounding to nearest 250 ml glass
  const clampedMl = Math.max(MIN_HYDRATION_ML, Math.min(MAX_HYDRATION_ML, runningMl));
  const targetGlasses = Math.max(6, Math.min(18, Math.round(clampedMl / GLASS_SIZE_ML)));
  const targetMl = targetGlasses * GLASS_SIZE_ML;
  const targetLiters = Number((targetMl / 1000).toFixed(2));

  return {
    targetMl,
    targetGlasses,
    targetLiters,
    glassSizeMl: GLASS_SIZE_ML,
    breakdown,
    symptomBoostMl: symptom.ml,
    symptomBoostLabel: symptom.label,
    symptomBadgeText: symptom.badgeText,
    allergyTip,
    agePacingTip,
    medicalSafetyNote: '',
    isFluidRestricted: false,
    missingKeyMetrics,
  };
}

/**
 * Formats a subtle human countdown string for the "Remind every 2 hours" toggle
 * (e.g., "Next sip in 1h 58m" or "Sip due now").
 */
export function formatNextReminderCountdown(hydration, prefs, nowMs = Date.now()) {
  if (!prefs?.hydrationIntervalEnabled) return '';
  const intervalHours = Math.max(0.5, Number(prefs.hydrationReminderIntervalHours) || 2);
  const intervalMs = intervalHours * 60 * 60 * 1000;
  const lastAt = Number(hydration?.lastReminderAt) || nowMs;
  const remainingMs = lastAt + intervalMs - nowMs;

  if (remainingMs <= 30_000) {
    return 'Sip due soon';
  }
  const totalMinutes = Math.ceil(remainingMs / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  if (hours > 0) {
    return `Next sip in ${hours}h ${String(mins).padStart(2, '0')}m`;
  }
  return `Next sip in ${mins}m`;
}
