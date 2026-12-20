// src/utils/portionAdvisor.js
// Shared Personalized Portion & Clinical Macro-Balancing Advisor for Scanner + My Foods.
// Computes fixed meal-slot calorie/macro budgets (capped by remaining daily intake),
// balances single or multi-item meals by user biometrics, goals, health conditions,
// active illness mode, and allergies, and suggests safe healthy swaps when needed.

import { ILLNESS_OPTIONS } from '../data/catalogData.js';
import { RAG_FOOD_ITEMS } from '../data/ragFoodRecipeKb.js';
import {
  GOAL_ADJUSTMENTS,
  findAllergyConflicts,
  getTodayISO,
  summarizeDailyLogs,
} from './nutrition.js';

export const MEAL_SLOT_SHARES = {
  Breakfast: 0.25,
  Lunch: 0.35,
  Snack: 0.10,
  Dinner: 0.30,
};

export const MEAL_SLOT_ORDER = ['Breakfast', 'Lunch', 'Snack', 'Dinner'];

const UPCOMING_SLOTS_MAP = {
  Breakfast: ['Lunch', 'Snack', 'Dinner'],
  Lunch: ['Snack', 'Dinner'],
  Snack: ['Dinner'],
  Dinner: [],
};

/**
 * Normalizes a meal slot label into one of Breakfast | Lunch | Snack | Dinner.
 */
export function normalizeMealSlot(slot) {
  const raw = String(slot || 'Lunch').trim().toLowerCase();
  if (raw === 'breakfast') return 'Breakfast';
  if (raw === 'snack' || raw === 'snacks') return 'Snack';
  if (raw === 'dinner') return 'Dinner';
  return 'Lunch';
}

/**
 * Extracts a realistic base cooked weight in grams from an item's estimatedWeightG or portion label.
 */
export function extractBaseWeightG(item = {}) {
  const explicit = Number(item.baseWeightG) || Number(item.estimatedWeightG);
  if (Number.isFinite(explicit) && explicit >= 10) {
    return Math.round(explicit);
  }

  const portionText = String(item.portion || '');
  const matches = Array.from(portionText.matchAll(/(\d+(?:\.\d+)?)\s*g\b/gi));
  if (matches.length > 0) {
    const sumG = matches.reduce((sum, m) => sum + (Number(m[1]) || 0), 0);
    if (sumG >= 15) return Math.round(sumG);
  }

  const kcal = Number(item.calories) || 0;
  if (kcal > 0) {
    return Math.max(60, Math.min(450, Math.round(kcal * 0.82)));
  }
  return 200;
}

/**
 * Formats a gram value rounded to a clean 5g step (or exact small integer below 25g).
 */
export function roundCleanGrams(grams) {
  const g = Math.max(0, Number(grams) || 0);
  if (g === 0) return 0;
  if (g < 25) return Math.max(10, Math.round(g));
  return Math.max(15, Math.round(g / 5) * 5);
}

/**
 * Computes fixed meal-slot calorie & macro budget for today, accounting for already-logged foods
 * today (both overall and inside the selected meal slot) and capping at remaining daily calories.
 */
export function computeMealSlotBudget(state, rawSlot = 'Lunch', dateISO = getTodayISO()) {
  const mealSlot = normalizeMealSlot(rawSlot);
  const share = MEAL_SLOT_SHARES[mealSlot] ?? 0.35;
  const targets = state?.nutritionTargets || {
    targetCalories: 2000,
    proteinG: 140,
    carbsG: 210,
    fatG: 65,
    fiberG: 28,
    sodiumMg: 2300,
    ironMg: 12,
  };

  const allLogs = Array.isArray(state?.foodLogs) ? state.foodLogs : [];
  const todayLogs = allLogs.filter((entry) => entry.dateISO === dateISO);
  const todayStats = summarizeDailyLogs(todayLogs, dateISO);
  const slotLogs = todayLogs.filter(
    (entry) => normalizeMealSlot(entry.mealType) === mealSlot
  );
  const slotConsumed = summarizeDailyLogs(slotLogs, dateISO);

  const dailyTargetKcal = Math.max(1000, Math.round(Number(targets.targetCalories) || 2000));
  const consumedDailyKcal = Math.round(todayStats.calories || 0);
  const remainingDailyKcal = Math.max(0, dailyTargetKcal - consumedDailyKcal);

  const nominalSlotKcal = Math.round(dailyTargetKcal * share);
  const unfilledSlotKcal = Math.max(0, nominalSlotKcal - slotConsumed.calories);

  const isOverDailyBudget = remainingDailyKcal <= 0;
  const isSlotAlreadyFilled = slotConsumed.calories >= nominalSlotKcal && nominalSlotKcal > 0;

  let effectiveKcal = 0;
  let budgetStatus = 'normal'; // 'normal' | 'capped_by_daily' | 'slot_topped_up' | 'daily_exceeded'

  if (isOverDailyBudget) {
    // Allow only a minimal light micro-portion (e.g. 90 kcal) if daily target is already exhausted
    effectiveKcal = 90;
    budgetStatus = 'daily_exceeded';
  } else if (isSlotAlreadyFilled) {
    // Slot fixed quota already met today, allow a modest light top-up within remaining daily budget
    effectiveKcal = Math.min(remainingDailyKcal, Math.max(90, Math.round(nominalSlotKcal * 0.3)));
    budgetStatus = 'slot_topped_up';
  } else if (remainingDailyKcal < unfilledSlotKcal) {
    effectiveKcal = Math.max(90, remainingDailyKcal);
    budgetStatus = 'capped_by_daily';
  } else {
    effectiveKcal = Math.max(90, unfilledSlotKcal);
    budgetStatus = 'normal';
  }

  const effectiveRatio = Math.max(0.05, effectiveKcal / dailyTargetKcal);
  const upcomingSlots = UPCOMING_SLOTS_MAP[mealSlot] || [];
  const reservedForLaterKcal = Math.max(0, remainingDailyKcal - effectiveKcal);

  return {
    mealSlot,
    share,
    sharePercent: Math.round(share * 100),
    dailyTargetKcal,
    consumedDailyKcal,
    remainingDailyKcal,
    nominalSlotKcal,
    slotAlreadyConsumedKcal: Math.round(slotConsumed.calories || 0),
    unfilledSlotKcal,
    effectiveKcal,
    reservedForLaterKcal,
    upcomingSlots,
    budgetStatus,
    isOverDailyBudget,
    isSlotAlreadyFilled,
    isCappedByDaily: budgetStatus === 'capped_by_daily',
    proteinG: Math.max(6, Math.round((Number(targets.proteinG) || 120) * effectiveRatio)),
    carbsG: Math.max(8, Math.round((Number(targets.carbsG) || 200) * effectiveRatio)),
    fatG: Math.max(4, Math.round((Number(targets.fatG) || 60) * effectiveRatio)),
    fiberG: Math.max(3, Math.round((Number(targets.fiberG) || 26) * effectiveRatio)),
    sodiumCeilingMg: Math.max(
      250,
      Math.round((Number(targets.sodiumMg) || 2300) * Math.max(share, effectiveRatio))
    ),
    ironTargetMg: Math.round((Number(targets.ironMg) || 10) * share * 10) / 10,
    todayStats,
  };
}

/**
 * Inspects an item's nutritional densities and name/ingredients to classify clinical traits.
 */
function analyzeItemTraits(item, baseWeightG) {
  const safeG = Math.max(10, baseWeightG);
  const kcal = Math.max(0, Number(item.calories) || 0);
  const proteinG = Math.max(0, Number(item.proteinG) || 0);
  const carbsG = Math.max(0, Number(item.carbsG) || 0);
  const fatG = Math.max(0, Number(item.fatG) || 0);
  const fiberG = Math.max(0, Number(item.fiberG) || 0);
  const sodiumMg = Math.max(0, Number(item.sodiumMg) || 0);
  const ironMg = Math.max(0, Number(item.ironMg) || 0);

  const kcalPerG = kcal / safeG;
  const macroKcal = Math.max(1, proteinG * 4 + carbsG * 4 + fatG * 9);
  const proteinShare = (proteinG * 4) / macroKcal;
  const carbShare = (carbsG * 4) / macroKcal;
  const fatShare = (fatG * 9) / macroKcal;
  const sodiumPer100g = (sodiumMg / safeG) * 100;
  const fiberPer100g = (fiberG / safeG) * 100;
  const ironPer100g = (ironMg / safeG) * 100;

  const text = `${item.name || ''} ${(item.ingredients || []).join(' ')}`.toLowerCase();

  const isSweetOrDessert =
    /\b(mishti|roshogolla|sweet|sugar|gur|jaggery|haluwa|halwa|payesh|firni|jalebi|cake|pastry|ice cream|pitha|shemai|soda|cola|juice)\b/.test(
      text
    );

  const isRefinedGrainOrHighCarb =
    isSweetOrDessert ||
    /\b(white rice|steamed rice|plain rice|সাদা ভাত|ভাত|polao|pulao|biryani|tehari|khichuri|paratha|porotha|luchi|naan|white bread|noodles|pasta|potato|aloo|আলু)\b/.test(
      text
    ) ||
    (carbShare >= 0.58 && fiberPer100g < 3.2);

  const isFriedOrRichFat =
    /\b(fried|bhaja|ভাজা|biryani|kacchi|tehari|roast|malaikari|korma|rezala|paratha|porotha|luchi|singara|samosa|pakora|peyaju|beguni|burger|pizza|butter|ghee|rich gravy|kalo bhuna|beef|mutton|খাসি|গরু)\b/.test(
      text
    ) || fatShare >= 0.42;

  const isHighSodium =
    /\b(shutki|শুঁটকি|achar|আচার|pickle|chanachur|salted|chips|processed|sauce|soy sauce|street|instant noodles)\b/.test(
      text
    ) ||
    sodiumPer100g >= 270 ||
    sodiumMg >= 560;

  const isLeanProtein =
    !isSweetOrDessert &&
    (proteinShare >= 0.25 ||
      /\b(fish|রুই|কাতলা|মাছ|salmon|tuna|tilapia|pangash|chicken|মুরগি|murgi|egg|ডিম|dal|ডাল|lentil|chola|chickpea|tofu|yogurt|tok doi|টক দই|paneer)\b/.test(
        text
      )) &&
    fatShare < 0.48;

  const isHighFiberVeg =
    !isSweetOrDessert &&
    (/\b(shak|শাক|spinach|amaranth|vegetable|সবজি|bhaji|korola|dharosh|okra|broccoli|salad|cucumber|laau|gourd|pepe|papaya|beans|sim|cabbage|cauliflower|tomato)\b/.test(
      text
    ) ||
      (fiberPer100g >= 2.4 && kcalPerG <= 1.25));

  const isIronRich =
    ironPer100g >= 1.4 ||
    /\b(lal shak|kochu|palong|spinach|amaranth|loti|lentil|dal|ডাল|liver|beef|kalo bhuna|egg|ডিম|chola)\b/.test(
      text
    );

  const isHeavyForIllness =
    isFriedOrRichFat ||
    isHighSodium ||
    /\b(spicy|chili|মরিচ|shutki|achar|ice|cold|soda|biryani|kacchi|paratha|singara|samosa|chanachur)\b/.test(
      text
    );

  // Sensible max weight per single item category so low-calorie sides aren't scaled to absurd weights
  let maxRealisticGrams = 380;
  if (isHighFiberVeg) maxRealisticGrams = 260;
  else if (isHighSodium) maxRealisticGrams = 140;
  else if (isSweetOrDessert) maxRealisticGrams = 120;
  else if (isLeanProtein) maxRealisticGrams = 300;
  else if (isRefinedGrainOrHighCarb) maxRealisticGrams = 320;

  return {
    kcal,
    proteinG,
    carbsG,
    fatG,
    fiberG,
    sodiumMg,
    ironMg,
    kcalPerG,
    proteinShare,
    carbShare,
    fatShare,
    sodiumPer100g,
    fiberPer100g,
    ironPer100g,
    isSweetOrDessert,
    isRefinedGrainOrHighCarb,
    isFriedOrRichFat,
    isHighSodium,
    isLeanProtein,
    isHighFiberVeg,
    isIronRich,
    isHeavyForIllness,
    maxRealisticGrams,
  };
}

/**
 * Picks a safe, condition-friendly Bangladeshi/Global swap from RAG_FOOD_ITEMS when an item
 * triggers an allergy block, health-condition warning, or severe calorie-density mismatch.
 */
export function pickHealthySwap(item, traits, profile = {}, slotBudget = {}) {
  const allergies = Array.isArray(profile.allergies) ? profile.allergies : [];
  const conditions = Array.isArray(profile.healthConditions) ? profile.healthConditions : [];
  const illnessMode = profile.illnessMode || 'none';
  const currentNameLower = String(item.name || '').toLowerCase();

  const safePool = RAG_FOOD_ITEMS.filter((cand) => {
    if (!cand || cand.name.toLowerCase() === currentNameLower) return false;
    if (findAllergyConflicts(cand.allergens || [], allergies).length > 0) return false;
    return true;
  });

  if (safePool.length === 0) return null;

  const hasDiabetes =
    conditions.includes('Diabetes / Blood Sugar') || conditions.includes('PCOS');
  const hasHypertension = conditions.includes('Hypertension');
  const hasCholesterol = conditions.includes('High Cholesterol');
  const hasAnemia = conditions.includes('Anemia');

  // Score candidate swaps based on what problem we're solving
  let best = null;
  let bestScore = -Infinity;
  let swapReason = '';

  for (const cand of safePool) {
    let score = 0;
    const cat = String(cand.category || '');
    const arch = String(cand.archetype || '');

    // General nutritional quality
    score += Math.min(25, (cand.proteinG || 0) * 1.1);
    score += Math.min(18, (cand.fiberG || 0) * 2.5);
    score -= Math.max(0, ((cand.sodiumMg || 0) - 320) * 0.06);
    score -= Math.max(0, ((cand.fatG || 0) - 10) * 1.4);

    if (illnessMode !== 'none' && illnessMode !== 'fatigue') {
      if (cat === 'Bhorta & Daal' || cat === 'Shak & Greens' || arch === 'dal' || cand.calories <= 220) {
        score += 18;
      }
      if ((cand.fatG || 0) > 12) score -= 20;
    }

    if (traits.isRefinedGrainOrHighCarb || hasDiabetes) {
      // Favor lower-carb, higher-fiber or balanced protein alternatives
      score -= Math.max(0, ((cand.carbsG || 0) - 24) * 1.1);
      if (cat === 'Vegetables & Bhaji' || cat === 'Shak & Greens' || cat === 'Fish & Seafood' || cand.id === 'ruti_atta' || cand.id === 'oats_bowl') {
        score += 20;
      }
    }

    if (traits.isHighSodium || hasHypertension) {
      if ((cand.sodiumMg || 0) <= 280) score += 22;
      else score -= 25;
    }

    if (traits.isFriedOrRichFat || hasCholesterol) {
      if ((cand.fatG || 0) <= 9) score += 20;
      if (cat === 'Fish & Seafood' || cat === 'Shak & Greens' || cat === 'Vegetables & Bhaji') {
        score += 14;
      }
    }

    if (hasAnemia && (cand.ironMg || 0) >= 2.5) {
      score += 16;
    }

    // Match culinary role so swaps feel natural
    if (traits.isSweetOrDessert && (cand.id === 'tok_doi' || cat === 'Pitha & Snacks')) {
      if (cand.id === 'tok_doi') score += 35;
    } else if (traits.isLeanProtein && (cat === 'Fish & Seafood' || cat === 'Eggs & Dairy' || cat === 'Meat & Chicken')) {
      score += 15;
    } else if (traits.isRefinedGrainOrHighCarb && (cand.id === 'lal_chal_bhat' || cand.id === 'atta_ruti' || cat === 'Bhorta & Daal')) {
      score += 18;
    }

    if (score > bestScore) {
      bestScore = score;
      best = cand;
    }
  }

  if (!best) return null;

  const targetSwapKcal = Math.min(
    280,
    Math.max(110, Math.round((slotBudget.effectiveKcal || 450) * 0.45))
  );
  const baseSwapG = 220;
  const rawSwapG =
    best.calories > 0 ? (targetSwapKcal / best.calories) * baseSwapG : 160;
  const recSwapG = roundCleanGrams(Math.min(260, Math.max(80, rawSwapG)));
  const swapCalories = Math.round(((best.calories || 160) * recSwapG) / baseSwapG);

  if (findAllergyConflicts(item.allergens || [], allergies).length > 0) {
    swapReason = 'Allergen-free alternative tailored to your profile';
  } else if (hasDiabetes && traits.isRefinedGrainOrHighCarb) {
    swapReason = 'Lower glycemic impact with steadier energy';
  } else if (hasHypertension && traits.isHighSodium) {
    swapReason = 'Much lower sodium for blood-pressure safety';
  } else if (hasCholesterol && traits.isFriedOrRichFat) {
    swapReason = 'Lighter healthy-fat profile for cholesterol control';
  } else if (illnessMode !== 'none') {
    swapReason = 'Gentler, easier-to-digest recovery option';
  } else {
    swapReason = 'Better macro density for your remaining calorie budget';
  }

  return {
    id: best.id,
    key: best.id,
    name: best.shortEn || best.name,
    fullName: best.name,
    recommendedWeightG: recSwapG,
    calories: swapCalories,
    proteinG: Math.round(((best.proteinG || 0) * recSwapG) / baseSwapG),
    carbsG: Math.round(((best.carbsG || 0) * recSwapG) / baseSwapG),
    fatG: Math.round(((best.fatG || 0) * recSwapG) / baseSwapG),
    reason: swapReason,
  };
}

/**
 * Main Smart Portion Advisor entry point.
 * Evaluates 1 or more food items for a selected mealSlot against the user's full profile
 * (age, weight, BMI, goal, health conditions, allergies, illness mode) and today's food logs.
 */
export function recommendMealPortions({
  items = [],
  mealSlot = 'Lunch',
  state = {},
  dateISO = getTodayISO(),
} = {}) {
  const normalizedSlot = normalizeMealSlot(mealSlot);
  const slotBudget = computeMealSlotBudget(state, normalizedSlot, dateISO);
  const profile = state?.profile || {};
  const biometrics = profile.biometrics || {};
  const targets = state?.nutritionTargets || {};

  const age = Math.max(13, Number(biometrics.age) || 29);
  const weightKg = Math.max(35, Number(biometrics.weightKg) || 70);
  const heightCm = Math.max(120, Number(biometrics.heightCm) || 170);
  const goalKey = biometrics.goal || 'recomp';
  const goalLabel = GOAL_ADJUSTMENTS[goalKey]?.label || 'Body Recomp';
  const bmi = Number(targets.bmi) || Math.round((weightKg / ((heightCm / 100) ** 2)) * 10) / 10;

  const conditions = Array.isArray(profile.healthConditions) ? profile.healthConditions : [];
  const allergies = Array.isArray(profile.allergies) ? profile.allergies : [];
  const illnessMode = profile.illnessMode || 'none';
  const illnessObj = ILLNESS_OPTIONS.find((i) => i.id === illnessMode) || ILLNESS_OPTIONS[0];

  const hasDiabetes =
    conditions.includes('Diabetes / Blood Sugar') || conditions.includes('PCOS');
  const hasPCOS = conditions.includes('PCOS');
  const hasHypertension = conditions.includes('Hypertension');
  const hasCholesterol = conditions.includes('High Cholesterol');
  const hasGymFocus = conditions.includes('GYM / Muscle Focus');
  const hasAnemia = conditions.includes('Anemia');
  const hasAsthma = conditions.includes('Asthma');

  const activeItems = (items || []).filter(Boolean);
  if (activeItems.length === 0) {
    return {
      mealSlot: normalizedSlot,
      slotBudget,
      profileTags: buildProfileContextTags({
        age,
        weightKg,
        bmi,
        goalLabel,
        conditions,
        illnessMode,
        illnessObj,
      }),
      headlineNote: buildBudgetHeadline(slotBudget),
      items: [],
      recommendedTotals: {
        weightG: 0,
        calories: 0,
        proteinG: 0,
        carbsG: 0,
        fatG: 0,
        fiberG: 0,
        sodiumMg: 0,
      },
      currentTotals: {
        weightG: 0,
        calories: 0,
        proteinG: 0,
        carbsG: 0,
        fatG: 0,
      },
      hasWarnings: slotBudget.isOverDailyBudget,
    };
  }

  // First pass: analyze traits, allergy conflicts, and clinical priority weights per item
  const drafts = activeItems.map((item, idx) => {
    const baseWeightG = extractBaseWeightG(item);
    const currentMult = Number.isFinite(Number(item.portionMultiplier))
      ? Math.max(0, Number(item.portionMultiplier))
      : 1;
    const currentWeightG = Number.isFinite(Number(item.chosenWeightG))
      ? Math.max(0, Math.round(Number(item.chosenWeightG)))
      : Math.round(baseWeightG * currentMult);

    const traits = analyzeItemTraits(item, baseWeightG);
    const allergyConflicts = findAllergyConflicts(item.allergens || [], allergies);

    if (allergyConflicts.length > 0) {
      const swap = pickHealthySwap(item, traits, profile, slotBudget);
      return {
        uid: item.uid || item.key || item.id || `item-${idx}`,
        sourceItem: item,
        baseWeightG,
        currentWeightG,
        traits,
        allergyConflicts,
        blocked: true,
        weightFactor: 0,
        severity: 'danger',
        warnings: [
          `Allergy conflict (${allergyConflicts.join(', ')}) — avoid eating this item (0g).`,
        ],
        reasons: [`Contains ${allergyConflicts.join(', ')} listed in your allergies.`],
        swap,
      };
    }

    let weightFactor = 1.0;
    const reasons = [];
    const warnings = [];
    let severity = 'good'; // 'good' | 'caution' | 'danger'

    // 1. Diabetes / PCOS carbohydrate & glycemic control
    if (hasDiabetes) {
      const condName = hasPCOS && !conditions.includes('Diabetes / Blood Sugar') ? 'PCOS' : 'Diabetes / Blood Sugar';
      if (traits.isSweetOrDessert) {
        weightFactor *= 0.38;
        severity = 'caution';
        warnings.push(`${condName}: sugary/high-GI item — keep to a tiny taste or swap.`);
      } else if (traits.isRefinedGrainOrHighCarb) {
        weightFactor *= 0.62;
        severity = 'caution';
        reasons.push(`Reduced high-GI carb grams for ${condName} glucose control`);
      } else if (traits.isLeanProtein || traits.isHighFiberVeg) {
        weightFactor *= 1.24;
        reasons.push(`Boosted protein/fiber share to steady blood sugar (${condName})`);
      }
    }

    // 2. Hypertension sodium & gravy control
    if (hasHypertension) {
      if (traits.isHighSodium) {
        weightFactor *= 0.52;
        severity = 'caution';
        warnings.push('Hypertension: high-sodium dish — limit portion and extra salted gravy.');
      } else if (traits.isHighFiberVeg) {
        weightFactor *= 1.15;
        reasons.push('Potassium/fiber-rich side supports blood-pressure balance');
      }
    }

    // 3. High Cholesterol fat quality control
    if (hasCholesterol) {
      if (traits.isFriedOrRichFat) {
        weightFactor *= 0.56;
        severity = 'caution';
        warnings.push('High Cholesterol: rich/oily item — trimmed portion to cut saturated fat.');
      } else if (traits.isHighFiberVeg || (traits.isLeanProtein && /fish|রুই|মাছ|salmon|dal|ডাল/i.test(item.name || ''))) {
        weightFactor *= 1.18;
        reasons.push('Heart-friendly lean protein / soluble fiber prioritized');
      }
    }

    // 4. GYM / Muscle Focus & Body Goal adjustments
    if (hasGymFocus || goalKey === 'gain') {
      if (traits.isLeanProtein) {
        weightFactor *= 1.28;
        reasons.push(`Prioritized protein for ${weightKg}kg ${hasGymFocus ? 'GYM / Muscle' : goalLabel} target`);
      }
    }

    if (goalKey === 'lose' || bmi >= 25.5) {
      if (traits.isFriedOrRichFat || traits.isSweetOrDessert) {
        weightFactor *= 0.72;
        reasons.push(`Trimmed calorie-dense fat/sugar for ${goalLabel} (BMI ${bmi.toFixed(1)})`);
      } else if (traits.isRefinedGrainOrHighCarb && !hasDiabetes) {
        weightFactor *= 0.82;
        reasons.push(`Moderated starch portion for ${goalLabel} (${weightKg}kg)`);
      } else if (traits.isHighFiberVeg || traits.isLeanProtein) {
        weightFactor *= 1.15;
        reasons.push(`High-satiety portion for ${goalLabel}`);
      }
    }

    // 5. Anemia iron-rich boost
    if (hasAnemia && traits.isIronRich) {
      weightFactor *= 1.22;
      reasons.push('Anemia support: prioritized iron-rich dish (pair with lemon/Vit C)');
    }

    // 6. Asthma gentle note on sulfite/heavy fried triggers
    if (hasAsthma && traits.isHighSodium && /achar|pickle|shrimp|chingri/i.test(item.name || '')) {
      weightFactor *= 0.75;
      warnings.push('Asthma note: preserved/pickled items can irritate airways in sensitive users.');
      severity = 'caution';
    }

    // 7. Age-based metabolic & digestibility tuning
    if (age >= 55 && (traits.isFriedOrRichFat || traits.isHighSodium)) {
      weightFactor *= 0.86;
      reasons.push(`Age ${age} metabolic adjustment: lighter oil/sodium load`);
    }

    // 8. Active Illness / Recovery mode
    if (illnessMode !== 'none' && illnessMode !== 'fatigue' && traits.isHeavyForIllness) {
      weightFactor *= 0.52;
      severity = 'caution';
      warnings.push(
        `${illnessObj.label} recovery mode: heavy/oily or spicy item — eat minimally or swap for a gentle dish.`
      );
    }

    // Clamp priority weight factor to sensible bounds
    weightFactor = Math.max(0.28, Math.min(1.65, weightFactor));

    return {
      uid: item.uid || item.key || item.id || `item-${idx}`,
      sourceItem: item,
      baseWeightG,
      currentWeightG,
      traits,
      allergyConflicts: [],
      blocked: false,
      weightFactor,
      severity,
      warnings,
      reasons,
      swap: null,
    };
  });

  // Second pass: allocate slotBudget.effectiveKcal across non-blocked items using weighted calories
  const eligible = drafts.filter((d) => !d.blocked);
  const totalWeightedBaseKcal = eligible.reduce(
    (sum, d) => sum + Math.max(15, d.traits.kcal) * d.weightFactor,
    0
  );

  const globalScale =
    totalWeightedBaseKcal > 0 ? slotBudget.effectiveKcal / totalWeightedBaseKcal : 1;

  const finalizedItems = drafts.map((d) => {
    const curRatio = d.baseWeightG > 0 ? d.currentWeightG / d.baseWeightG : 1;
    const currentNutrition = {
      weightG: d.currentWeightG,
      calories: Math.round(d.traits.kcal * curRatio),
      proteinG: Math.round(d.traits.proteinG * curRatio),
      carbsG: Math.round(d.traits.carbsG * curRatio),
      fatG: Math.round(d.traits.fatG * curRatio),
      fiberG: Math.round(d.traits.fiberG * curRatio),
      sodiumMg: Math.round(d.traits.sodiumMg * curRatio),
    };

    if (d.blocked) {
      return {
        uid: d.uid,
        name: d.sourceItem.name,
        blocked: true,
        baseWeightG: d.baseWeightG,
        currentWeightG: d.currentWeightG,
        recommendedWeightG: 0,
        recommendedMultiplier: 0,
        deltaGrams: -d.currentWeightG,
        currentNutrition,
        recommendedNutrition: {
          weightG: 0,
          calories: 0,
          proteinG: 0,
          carbsG: 0,
          fatG: 0,
          fiberG: 0,
          sodiumMg: 0,
        },
        severity: 'danger',
        actionBadge: 'Avoid (0g)',
        primaryReason: d.warnings[0] || d.reasons[0],
        warnings: d.warnings,
        swap: d.swap,
      };
    }

    let rawMult = d.weightFactor * globalScale;

    // Realistic human portion bounds per dish
    const maxMultByGrams = d.traits.maxRealisticGrams / Math.max(20, d.baseWeightG);
    const maxAllowedMult = Math.min(2.0, Math.max(0.5, maxMultByGrams));
    rawMult = Math.max(0.18, Math.min(maxAllowedMult, rawMult));

    // Hard clinical nutrient ceilings per item
    if (hasDiabetes && d.traits.carbsG > 0) {
      const maxItemCarbs = d.traits.isSweetOrDessert
        ? 14
        : Math.max(22, Math.round(slotBudget.carbsG * (eligible.length > 1 ? 0.68 : 0.85)));
      if (d.traits.carbsG * rawMult > maxItemCarbs) {
        rawMult = Math.min(rawMult, maxItemCarbs / d.traits.carbsG);
      }
    }

    if (hasHypertension && d.traits.sodiumMg > 0) {
      const maxItemSodium = Math.max(
        220,
        Math.round(slotBudget.sodiumCeilingMg * (eligible.length > 1 ? 0.58 : 0.8))
      );
      if (d.traits.sodiumMg * rawMult > maxItemSodium) {
        rawMult = Math.min(rawMult, maxItemSodium / d.traits.sodiumMg);
      }
    }

    if (hasCholesterol && d.traits.fatG > 0 && d.traits.isFriedOrRichFat) {
      const maxItemFat = Math.max(8, Math.round(slotBudget.fatG * 0.58));
      if (d.traits.fatG * rawMult > maxItemFat) {
        rawMult = Math.min(rawMult, maxItemFat / d.traits.fatG);
      }
    }

    const recGrams = roundCleanGrams(d.baseWeightG * rawMult);
    const recMult = Math.round((recGrams / Math.max(1, d.baseWeightG)) * 100) / 100;

    const recommendedNutrition = {
      weightG: recGrams,
      calories: Math.round(d.traits.kcal * recMult),
      proteinG: Math.round(d.traits.proteinG * recMult),
      carbsG: Math.round(d.traits.carbsG * recMult),
      fatG: Math.round(d.traits.fatG * recMult),
      fiberG: Math.round(d.traits.fiberG * recMult),
      sodiumMg: Math.round(d.traits.sodiumMg * recMult),
    };

    if (slotBudget.isOverDailyBudget) {
      d.severity = 'caution';
      if (!d.warnings.some((w) => w.includes('Daily calorie'))) {
        d.warnings.unshift(
          'Daily calorie target already reached — capped to a light micro-portion.'
        );
      }
    } else if (slotBudget.isCappedByDaily && recGrams < d.baseWeightG * 0.8) {
      d.reasons.unshift(
        `Scaled to fit your remaining ${slotBudget.remainingDailyKcal} kcal left today`
      );
    }

    const primaryReason =
      d.reasons[0] ||
      `Sized for ${normalizedSlot} (${slotBudget.effectiveKcal} kcal budget · ${age}y, ${weightKg}kg, ${goalLabel})`;

    const needSwap =
      d.severity !== 'good' ||
      (slotBudget.isOverDailyBudget && d.traits.kcalPerG > 1.35);
    const swap = needSwap
      ? pickHealthySwap(d.sourceItem, d.traits, profile, slotBudget)
      : null;

    const diffG = recGrams - d.currentWeightG;
    let actionBadge = 'Optimal Portion';
    if (Math.abs(diffG) <= 10) {
      actionBadge = 'Right on Target';
    } else if (diffG < -10) {
      actionBadge = `Reduce by ${Math.abs(diffG)}g`;
    } else {
      actionBadge = `Can Increase +${diffG}g`;
    }

    return {
      uid: d.uid,
      name: d.sourceItem.name,
      blocked: false,
      baseWeightG: d.baseWeightG,
      currentWeightG: d.currentWeightG,
      recommendedWeightG: recGrams,
      recommendedMultiplier: recMult,
      deltaGrams: diffG,
      currentNutrition,
      recommendedNutrition,
      severity: d.severity,
      actionBadge,
      primaryReason,
      warnings: d.warnings,
      swap,
    };
  });

  const recommendedTotals = finalizedItems.reduce(
    (acc, it) => {
      acc.weightG += it.recommendedNutrition.weightG;
      acc.calories += it.recommendedNutrition.calories;
      acc.proteinG += it.recommendedNutrition.proteinG;
      acc.carbsG += it.recommendedNutrition.carbsG;
      acc.fatG += it.recommendedNutrition.fatG;
      acc.fiberG += it.recommendedNutrition.fiberG;
      acc.sodiumMg += it.recommendedNutrition.sodiumMg;
      return acc;
    },
    { weightG: 0, calories: 0, proteinG: 0, carbsG: 0, fatG: 0, fiberG: 0, sodiumMg: 0 }
  );

  const currentTotals = finalizedItems.reduce(
    (acc, it) => {
      acc.weightG += it.currentNutrition.weightG;
      acc.calories += it.currentNutrition.calories;
      acc.proteinG += it.currentNutrition.proteinG;
      acc.carbsG += it.currentNutrition.carbsG;
      acc.fatG += it.currentNutrition.fatG;
      return acc;
    },
    { weightG: 0, calories: 0, proteinG: 0, carbsG: 0, fatG: 0 }
  );

  // Check if recommended total is notably under slot budget because user only picked low-cal side(s)
  let underTargetTip = '';
  if (
    !slotBudget.isOverDailyBudget &&
    eligible.length > 0 &&
    recommendedTotals.calories < slotBudget.effectiveKcal * 0.65
  ) {
    underTargetTip = `This light selection fills ${recommendedTotals.calories} of your ${slotBudget.effectiveKcal} kcal ${normalizedSlot} budget — you can pair a lean protein or complex carb side if still hungry.`;
  }

  return {
    mealSlot: normalizedSlot,
    slotBudget,
    profileTags: buildProfileContextTags({
      age,
      weightKg,
      bmi,
      goalLabel,
      conditions,
      illnessMode,
      illnessObj,
    }),
    headlineNote: buildBudgetHeadline(slotBudget),
    underTargetTip,
    items: finalizedItems,
    recommendedTotals,
    currentTotals,
    hasWarnings:
      slotBudget.isOverDailyBudget ||
      finalizedItems.some((it) => it.severity !== 'good' || it.warnings.length > 0),
  };
}

function buildProfileContextTags({
  age,
  weightKg,
  bmi,
  goalLabel,
  conditions,
  illnessMode,
  illnessObj,
}) {
  const tags = [
    `${age} yrs`,
    `${weightKg} kg`,
    `BMI ${bmi.toFixed(1)}`,
    goalLabel,
  ];
  conditions.forEach((c) => tags.push(c));
  if (illnessMode && illnessMode !== 'none' && illnessObj?.label) {
    tags.push(`Recovery: ${illnessObj.label}`);
  }
  return tags;
}

function buildBudgetHeadline(slotBudget) {
  const {
    mealSlot,
    sharePercent,
    dailyTargetKcal,
    consumedDailyKcal,
    remainingDailyKcal,
    nominalSlotKcal,
    slotAlreadyConsumedKcal,
    effectiveKcal,
    reservedForLaterKcal,
    upcomingSlots,
    budgetStatus,
  } = slotBudget;

  if (budgetStatus === 'daily_exceeded') {
    return `You have already logged ${consumedDailyKcal} of ${dailyTargetKcal} kcal today (0 kcal remaining). Portions are capped to a light ~${effectiveKcal} kcal micro-serving.`;
  }

  if (budgetStatus === 'slot_topped_up') {
    return `${mealSlot} already has ${slotAlreadyConsumedKcal} kcal logged today (target ${nominalSlotKcal} kcal · ${sharePercent}%). Showing a light ~${effectiveKcal} kcal top-up from your ${remainingDailyKcal} kcal remaining today.`;
  }

  if (budgetStatus === 'capped_by_daily') {
    return `${consumedDailyKcal} of ${dailyTargetKcal} kcal eaten today — ${mealSlot} (${sharePercent}% = ${nominalSlotKcal} kcal) is capped to your remaining ${effectiveKcal} kcal for today.`;
  }

  const slotUsedText =
    slotAlreadyConsumedKcal > 0
      ? ` (${slotAlreadyConsumedKcal} kcal already in ${mealSlot})`
      : '';
  const laterText =
    upcomingSlots.length > 0 && reservedForLaterKcal > 0
      ? `, reserving ~${reservedForLaterKcal} kcal for ${upcomingSlots.join(' & ')}`
      : '';

  return `Today: ${consumedDailyKcal}/${dailyTargetKcal} kcal eaten (${remainingDailyKcal} kcal left)${slotUsedText}. ${mealSlot} budget (${sharePercent}%): ~${effectiveKcal} kcal${laterText}.`;
}

/**
 * Builds a compact, safe JSON profile context payload to send to /api/scan so Gemini Vision's
 * nutritionNote is also aware of the user's biometrics, health conditions, and meal-slot budget.
 */
export function buildVisionProfileContext(state, mealSlot = 'Lunch') {
  const profile = state?.profile || {};
  const bio = profile.biometrics || {};
  const budget = computeMealSlotBudget(state, mealSlot);
  return {
    age: Number(bio.age) || 29,
    gender: bio.gender || 'male',
    weightKg: Number(bio.weightKg) || 70,
    heightCm: Number(bio.heightCm) || 170,
    goal: GOAL_ADJUSTMENTS[bio.goal]?.label || 'Body Recomp',
    healthConditions: Array.isArray(profile.healthConditions) ? profile.healthConditions : [],
    illnessMode: profile.illnessMode || 'none',
    mealSlot: budget.mealSlot,
    dailyTargetKcal: budget.dailyTargetKcal,
    consumedTodayKcal: budget.consumedDailyKcal,
    remainingDailyKcal: budget.remainingDailyKcal,
    slotTargetKcal: budget.effectiveKcal,
  };
}
