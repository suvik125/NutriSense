// src/services/foodPriorityEngine.js
// Smart Clinical & Fitness Priority Engine for NutriSense RAG Food Menus
// Ranks 5+ recipes per food item dynamically using user's Allergy, Pressure (BP), Diabetic, Asthma & GYM profile.

import { buildMenusForFoodItem, buildShwapnoPurchaseUrl, matchDetectedFoodToRagKb } from '../data/ragFoodRecipeKb.js';
import { findAllergyConflicts } from '../utils/nutrition.js';

/**
 * Extracts normalized 5-pillar preference flags from NutriSense state.profile
 */
export function getActivePriorityProfile(profile = {}) {
  const conditions = Array.isArray(profile.healthConditions) ? profile.healthConditions : [];
  const allergies = Array.isArray(profile.allergies) ? profile.allergies : [];
  const bio = profile.biometrics || {};

  const hasPressure = conditions.includes('Hypertension');
  const hasDiabetic = conditions.includes('Diabetes / Blood Sugar');
  const hasAsthma = conditions.includes('Asthma');
  const hasGym =
    conditions.includes('GYM / Muscle Focus') ||
    bio.goal === 'gain' ||
    bio.activityLevel === 'very' ||
    bio.activityLevel === 'athlete';

  return {
    allergies,
    conditions,
    hasAllergies: allergies.length > 0,
    hasPressure,
    hasDiabetic,
    hasAsthma,
    hasGym,
    activeCount:
      (allergies.length > 0 ? 1 : 0) +
      (hasPressure ? 1 : 0) +
      (hasDiabetic ? 1 : 0) +
      (hasAsthma ? 1 : 0) +
      (hasGym ? 1 : 0),
  };
}

/**
 * Ranks all 5+ menu options for a given food item according to the user's active profile.
 */
export function getPrioritizedMenusForFood(foodItem, profile = {}) {
  const rawMenus = buildMenusForFoodItem(foodItem);
  const prefs = getActivePriorityProfile(profile);

  const scored = rawMenus.map((menu, originalIdx) => {
    let score = 100 - originalIdx * 2;
    const badges = [];
    const warnings = [];

    const isSwapVariant = String(menu.id || '').includes('_swap') || String(menu.id || '').includes('free_daab');
    const allergyConflicts = findAllergyConflicts(menu.allergens || [], prefs.allergies);
    const hasAllergyConflict = allergyConflicts.length > 0;

    // 1. ALLERGY TRIGGER (Highest safety priority)
    if (hasAllergyConflict) {
      score -= 1200 * allergyConflicts.length;
      const msg = `Allergy Trigger: ${allergyConflicts.join(', ')}`;
      badges.push({ label: msg, tone: 'danger' });
      warnings.push(`Contains ${allergyConflicts.join(', ')} (listed in your Allergy Exclusions).`);
    } else if (prefs.hasAllergies) {
      score += isSwapVariant ? 44 : 26;
      badges.push({ label: 'Allergy Safe', tone: 'emerald' });
    } else if (isSwapVariant) {
      // Keep dedicated allergy-swap slightly below main dishes when user has no allergy conflict
      score -= 18;
    }

    // 2. PRESSURE / HYPERTENSION (Low-sodium, low-oil heart guard)
    if (prefs.hasPressure) {
      const na = Number(menu.sodiumMg) || 300;
      if (na <= 230) {
        score += 38;
        badges.push({ label: `BP Safe · ${na}mg Na`, tone: 'sky' });
      } else if (na <= 350) {
        score += 18;
        badges.push({ label: 'BP Friendly', tone: 'sky' });
      } else if (na >= 550) {
        score -= 56;
        badges.push({ label: `High Salt (${na}mg Na)`, tone: 'amber' });
        warnings.push('High sodium content — limit portion for Blood Pressure control.');
      } else if (na >= 440) {
        score -= 22;
        badges.push({ label: 'Moderate Salt', tone: 'amber' });
      }
    }

    // 3. DIABETIC / BLOOD SUGAR (Low-GI, zero added sugar, high fiber)
    if (prefs.hasDiabetic) {
      const sugar = Number(menu.addedSugarG) || 0;
      const gi = menu.giLevel || 'low';
      const fiber = Number(menu.fiberG) || 0;

      if (gi === 'low' && sugar === 0) {
        score += 40 + Math.min(12, fiber * 2);
        badges.push({ label: 'Diabetic Friendly · Low GI', tone: 'teal' });
      } else if (sugar >= 10 || gi === 'high') {
        score -= 64;
        badges.push({ label: 'High Sugar / GI Caution', tone: 'amber' });
        warnings.push('Elevated glycemic load or added sugar — lower priority for Diabetes.');
      } else {
        score += 6;
      }
    }

    // 4. ASTHMA (Warm anti-inflammatory soothing vs chilled/sulfite/smoky triggers)
    if (prefs.hasAsthma) {
      const ap = menu.asthmaProfile || 'safe';
      if (ap === 'soothing') {
        score += 36;
        badges.push({ label: 'Asthma Soothing · Warm', tone: 'violet' });
      } else if (ap === 'safe') {
        score += 14;
      } else if (ap === 'trigger') {
        score -= 60;
        badges.push({ label: 'Asthma Trigger Caution', tone: 'amber' });
        warnings.push('Chilled dairy/ice or cured sulfites/histamines may irritate Asthma airways.');
      } else if (ap === 'caution') {
        score -= 26;
        badges.push({ label: 'Asthma Caution (Fry/Chill)', tone: 'amber' });
      }
    }

    // 5. GYM / MUSCLE FOCUS (High protein density & clean cooking)
    if (prefs.hasGym) {
      const prot = Number(menu.proteinG) || 0;
      const kcal = Math.max(80, Number(menu.calories) || 200);
      const protCalRatio = (prot * 4) / kcal;

      score += Math.min(44, Math.round(prot * 1.2 + protCalRatio * 36));
      if (menu.gymTier === 'elite') {
        score += 24;
        badges.push({ label: `GYM Top Pick · ${prot}g Protein`, tone: 'lime' });
      } else if (menu.gymTier === 'good') {
        score += 10;
        badges.push({ label: `GYM Fit · ${prot}g P`, tone: 'lime' });
      } else if (menu.gymTier === 'low') {
        score -= 28;
      }
    }

    // Baseline badge when no conditions are active yet so cards always look informative
    if (badges.length === 0) {
      badges.push({
        label: menu.styleLabel || 'Balanced Prep',
        tone: menu.gymTier === 'elite' ? 'lime' : 'teal',
      });
    }

    const normalizedItems = (menu.items || []).map((it) => ({
      ...it,
      purchaseUrl: buildShwapnoPurchaseUrl(it.query || it.name),
    }));

    return {
      ...menu,
      items: normalizedItems,
      priorityScore: score,
      hasAllergyConflict,
      allergyConflicts,
      badges: badges.slice(0, 3),
      warnings,
    };
  });

  scored.sort((a, b) => b.priorityScore - a.priorityScore);

  const topScore = scored[0]?.priorityScore || 100;
  return scored.map((entry, idx) => {
    let matchPercent = 94 - idx * 4;
    if (entry.hasAllergyConflict) {
      matchPercent = Math.max(18, 35 - idx * 3);
    } else if (prefs.activeCount > 0) {
      const diff = Math.max(0, topScore - entry.priorityScore);
      matchPercent = Math.max(48, Math.min(99, Math.round(98 - diff * 0.35)));
    }
    return {
      ...entry,
      rank: idx + 1,
      matchPercent,
    };
  });
}

/**
 * Resolves a single meal/recipe object (e.g., from a weekly Meal Planner card) into a full Recipe & Shwapno Items payload
 */
export function resolveMealForRecipeModal(meal = {}, profile = {}) {
  if (Array.isArray(meal.recipeSteps) && meal.recipeSteps.length > 0 && Array.isArray(meal.items) && meal.items.length > 0) {
    return meal;
  }
  const matchedFood = matchDetectedFoodToRagKb(meal.name, meal.allergens || [], meal);
  const ranked = getPrioritizedMenusForFood(matchedFood, profile);
  const exactOrTop =
    ranked.find((r) => r.name.toLowerCase().includes(String(meal.name || '').toLowerCase().split(' ')[0])) ||
    ranked[0];

  if (!exactOrTop) return null;

  return {
    ...exactOrTop,
    name: meal.name || exactOrTop.name,
    calories: meal.calories ?? exactOrTop.calories,
    proteinG: meal.proteinG ?? exactOrTop.proteinG,
    carbsG: meal.carbsG ?? exactOrTop.carbsG,
    fatG: meal.fatG ?? exactOrTop.fatG,
    fiberG: meal.fiberG ?? exactOrTop.fiberG,
    portion: meal.portion || exactOrTop.portion,
    image: meal.image || exactOrTop.image,
  };
}
