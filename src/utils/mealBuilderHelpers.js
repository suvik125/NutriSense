// src/utils/mealBuilderHelpers.js
// Pure helpers for the redesigned Smart Meal Builder & Portion Advisor:
// - Household measure estimator (cups, pieces, bowls, tbsp) alongside exact grams
// - Visual Calorie Budget Bar segment math
// - Color-coded Plate Balance macro split percentages
// - Google-style Autocomplete ranking across all 130+ Bangladeshi & global foods

function formatCleanAmount(value) {
  const rounded = Math.round(value * 2) / 2; // nearest 0.5 for natural kitchen measures
  if (rounded <= 0) return '0.5';
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1).replace(/\.0$/, '');
}

function formatTenthAmount(value) {
  const rounded = Math.round(value * 10) / 10;
  if (rounded <= 0) return '0.5';
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1).replace(/\.0$/, '');
}

/**
 * Estimates a friendly, relatable household measure alongside an exact gram weight
 * so users aged 15-70 without a kitchen scale immediately know how much to serve.
 */
export function estimateHouseholdMeasure(grams, item = {}) {
  const g = Math.round(Number(grams) || 0);
  if (g <= 0) return 'Avoid';

  const haystack = `${item?.name || ''} ${item?.key || ''} ${item?.category || ''} ${item?.portion || ''}`.toLowerCase();

  // Oils, ghee, butter, achar, chutney, honey
  if (/\b(oil|ghee|butter|achar|chutney|honey|jam|peanut butter|sauce)\b/.test(haystack)) {
    if (g < 12) {
      const tsp = Math.max(1, Math.round(g / 5));
      return `≈ ${tsp} tsp`;
    }
    const tbsp = Math.max(0.5, g / 15);
    return `≈ ${formatCleanAmount(tbsp)} tbsp`;
  }

  // Bhorta (mashed dishes)
  if (/\b(bhorta|vorta)\b/.test(haystack)) {
    if (g <= 80) {
      const tbsp = Math.max(1, Math.round(g / 25));
      return `≈ ${tbsp} tbsp`;
    }
    const bowls = Math.max(0.5, g / 140);
    return `≈ ${formatCleanAmount(bowls)} small ${bowls > 1.25 ? 'bowls' : 'bowl'}`;
  }

  // Paratha & Omelette combo preset
  if (/\bparatha\b/.test(haystack) && /\bomelette|egg\b/.test(haystack)) {
    const plates = Math.max(0.5, g / 240);
    if (plates <= 0.75) return '≈ 1 paratha + 1 egg';
    if (plates <= 1.25) return '≈ 1–2 parathas + omelette';
    return '≈ 2 parathas + 2-egg omelette';
  }

  // Flatbreads, paratha, ruti, naan, toast, pitha
  if (/\b(paratha|porota|naan)\b/.test(haystack)) {
    const pieces = Math.max(0.5, g / 75);
    const label = formatCleanAmount(pieces);
    return `≈ ${label} ${Number(label) <= 1 ? 'piece' : 'pieces'}`;
  }
  if (/\b(ruti|roti|chapati|bread|toast|pitha|singara|samosa|puri)\b/.test(haystack)) {
    const pieces = Math.max(0.5, g / 45);
    const label = formatCleanAmount(pieces);
    return `≈ ${label} medium ${Number(label) <= 1 ? 'piece' : 'pieces'}`;
  }

  // Steamed rice, biryani, polao, khichuri, oats, pasta, noodles
  if (/\b(rice|bhat|ভাত|biryani|biriyani|kacchi|tehari|polao|pulao|khichuri|oats|pasta|noodles|fried rice)\b/.test(haystack)) {
    const cups = Math.max(0.3, g / 150);
    const label = formatTenthAmount(cups);
    return `≈ ${label} ${Number(label) <= 1 ? 'cup' : 'cups'}`;
  }

  // Eggs & Egg Curry
  if (/\b(egg|dim|ডিম|omelette|poached)\b/.test(haystack)) {
    if (/\b(curry|jhol|bhuna|korma)\b/.test(haystack)) {
      const eggs = Math.max(1, Math.round(g / 115));
      return `≈ ${eggs} ${eggs <= 1 ? 'egg' : 'eggs'} + light gravy`;
    }
    const eggs = Math.max(1, Math.round(g / 55));
    return `≈ ${eggs} medium ${eggs <= 1 ? 'egg' : 'eggs'}`;
  }

  // Fish & Seafood
  if (/\b(fish|rui|rohu|katla|hilsha|ilish|pangash|tilapia|koi|pabda|chingri|shrimp|prawn|salmon|tuna|mach)\b/.test(haystack)) {
    if (/\b(chingri|shrimp|prawn|small fish|mola|kachki)\b/.test(haystack)) {
      const bowls = Math.max(0.5, g / 140);
      const label = formatCleanAmount(bowls);
      return `≈ ${label} small ${Number(label) <= 1 ? 'bowl' : 'bowls'}`;
    }
    const pieces = Math.max(0.5, g / 120);
    const label = formatCleanAmount(pieces);
    return `≈ ${label} medium ${Number(label) <= 1 ? 'piece' : 'pieces'}`;
  }

  // Drinks, milk, lassi, borhani, juice, smoothie
  if (/\b(milk|lassi|borhani|juice|smoothie|shake|tea|coffee|water|drink)\b/.test(haystack)) {
    const cups = Math.max(0.5, g / 240);
    const label = formatCleanAmount(cups);
    return `≈ ${label} ${Number(label) <= 1 ? 'glass' : 'glasses'}`;
  }

  // Yogurt, tok doi, dal, soup, payesh, firni
  if (/\b(doi|yogurt|curd|dal|daal|lentil|soup|payesh|firni|kheer|custard)\b/.test(haystack)) {
    const bowls = Math.max(0.5, g / 150);
    const label = formatCleanAmount(bowls);
    return `≈ ${label} small ${Number(label) <= 1 ? 'bowl' : 'bowls'}`;
  }

  // Leafy greens (shak), bhaji, salad, vegetables
  if (/\b(shak|spinach|amaranth|bhaji|salad|vegetable|veg|korola|dharosh|okra|lau|bottle gourd|begun|cabbage|cauliflower|broccoli)\b/.test(haystack)) {
    const cups = Math.max(0.5, g / 140);
    const label = formatCleanAmount(cups);
    return `≈ ${label} ${Number(label) <= 1 ? 'cup' : 'cups'}`;
  }

  // Meat & Chicken curries
  if (/\b(chicken|murgi|beef|goru|mutton|khashi|duck|bhuna|korma|rezala|curry|roast|kebab|tikka)\b/.test(haystack)) {
    if (g <= 115) return '≈ 1 medium piece';
    if (g <= 190) return '≈ 1 small bowl';
    if (g <= 280) return '≈ 1 medium bowl';
    return `≈ ${formatCleanAmount(g / 170)} bowls`;
  }

  // Fruits & nuts
  if (/\b(banana|apple|orange|mango|guava|papaya|fruit)\b/.test(haystack)) {
    const pieces = Math.max(0.5, g / 130);
    const label = formatCleanAmount(pieces);
    return `≈ ${label} medium ${Number(label) <= 1 ? 'serving' : 'servings'}`;
  }
  if (/\b(almond|walnut|peanut|nut|seed|dates|khejur)\b/.test(haystack)) {
    const handfuls = Math.max(0.5, g / 30);
    const label = formatCleanAmount(handfuls);
    return `≈ ${label} ${Number(label) <= 1 ? 'handful' : 'handfuls'}`;
  }

  // Clean general fallback
  if (g <= 125) return '≈ 1 small bowl';
  if (g <= 230) return '≈ 1 medium bowl';
  const cups = Math.max(1, g / 150);
  return `≈ ${formatTenthAmount(cups)} cups`;
}

/**
 * Computes safe percentage widths for the single Visual Calorie Budget Bar:
 * [Eaten Today] + [This Meal Budget] + [Saved for Later] <= 100%.
 */
export function computeCalorieBudgetBar({
  dailyTargetKcal = 2000,
  consumedDailyKcal = 0,
  slotBudgetKcal = 0,
  reservedForLaterKcal = 0,
} = {}) {
  const safeTarget = Math.max(1, Math.round(Number(dailyTargetKcal) || 2000));
  const eatenKcal = Math.max(0, Math.round(Number(consumedDailyKcal) || 0));
  const thisMealKcal = Math.max(0, Math.round(Number(slotBudgetKcal) || 0));
  const laterKcal = Math.max(0, Math.round(Number(reservedForLaterKcal) || 0));
  const isOverTarget = eatenKcal >= safeTarget;

  const rawEatenPct = Math.min(100, (eatenKcal / safeTarget) * 100);
  const remainingTrack = Math.max(0, 100 - rawEatenPct);
  const rawMealPct = Math.min(remainingTrack, (thisMealKcal / safeTarget) * 100);
  const rawLaterPct = Math.max(0, Math.min(remainingTrack - rawMealPct, (laterKcal / safeTarget) * 100));

  return {
    dailyTargetKcal: safeTarget,
    eatenKcal,
    thisMealKcal,
    laterKcal,
    isOverTarget,
    eatenPct: Math.round(rawEatenPct * 10) / 10,
    thisMealPct: Math.round(rawMealPct * 10) / 10,
    laterPct: Math.round(rawLaterPct * 10) / 10,
  };
}

/**
 * Computes color-coded macro percentages (by calories: 4/4/9 kcal per g) for the Plate Balance Bar.
 */
export function computePlateBalanceMacros({ proteinG = 0, carbsG = 0, fatG = 0 } = {}) {
  const p = Math.max(0, Math.round(Number(proteinG) || 0));
  const c = Math.max(0, Math.round(Number(carbsG) || 0));
  const f = Math.max(0, Math.round(Number(fatG) || 0));

  const pKcal = p * 4;
  const cKcal = c * 4;
  const fKcal = f * 9;
  const totalMacroKcal = pKcal + cKcal + fKcal;

  if (totalMacroKcal <= 0) {
    return {
      proteinG: p,
      carbsG: c,
      fatG: f,
      proteinPct: 0,
      carbsPct: 0,
      fatPct: 0,
    };
  }

  const proteinPct = Math.round((pKcal / totalMacroKcal) * 100);
  const carbsPct = Math.round((cKcal / totalMacroKcal) * 100);
  const fatPct = Math.max(0, 100 - proteinPct - carbsPct);

  return {
    proteinG: p,
    carbsG: c,
    fatG: f,
    proteinPct,
    carbsPct,
    fatPct,
  };
}

/**
 * Resolves a clean human-friendly category badge for any dish in the 130+ catalog.
 */
export function inferCatalogCategory(food = {}, ragCategoryMap = null) {
  const mapped = ragCategoryMap?.get?.(food.key);
  if (mapped && mapped !== 'all') return mapped;

  const text = `${food.name || ''} ${food.key || ''}`.toLowerCase();
  if (/\b(rice|biryani|kacchi|tehari|polao|khichuri|paratha|ruti|bread|oats)\b/.test(text)) {
    return 'Rice & Breads';
  }
  if (/\b(fish|rui|rohu|hilsha|ilish|chingri|shrimp|salmon|katla|tilapia)\b/.test(text)) {
    return 'Fish & Seafood';
  }
  if (/\b(chicken|murgi|beef|mutton|duck|kebab|bhuna|roast)\b/.test(text)) {
    return 'Meat & Poultry';
  }
  if (/\b(egg|dim|omelette|doi|yogurt|milk|paneer)\b/.test(text)) {
    return 'Eggs & Dairy';
  }
  if (/\b(shak|spinach|bhaji|korola|dharosh|salad|veg|lau|begun)\b/.test(text)) {
    return 'Greens & Veg';
  }
  if (/\b(dal|daal|bhorta|vorta|lentil)\b/.test(text)) {
    return 'Dal & Bhorta';
  }
  return 'Everyday Dish';
}

const DEFAULT_SUGGESTION_KEYS = [
  'plain_rice',
  'rohu_fish_curry',
  'lal_shak',
  'murgi_bhuna',
  'egg_curry',
  'kacchi_biryani',
  'tok_doi',
  'preset-avocado',
  'shorshe_hilsha',
  'masoor_dal',
  'korola_bhaji',
  'chingri_malaikari',
];

/**
 * Ranks and filters the 130+ food catalog for the Google-style Smart Autocomplete search bar.
 */
export function searchMealBuilderFoods(allFoods = [], query = '', ragCategoryMap = null, limit = 10) {
  if (!Array.isArray(allFoods) || allFoods.length === 0) return [];
  const q = String(query || '').trim().toLowerCase();

  if (!q) {
    const picked = [];
    const seen = new Set();
    for (const key of DEFAULT_SUGGESTION_KEYS) {
      const found = allFoods.find((f) => f.key === key);
      if (found && !seen.has(found.key)) {
        seen.add(found.key);
        picked.push({
          ...found,
          categoryLabel: inferCatalogCategory(found, ragCategoryMap),
        });
      }
      if (picked.length >= limit) break;
    }
    for (const f of allFoods) {
      if (picked.length >= limit) break;
      if (!seen.has(f.key)) {
        seen.add(f.key);
        picked.push({
          ...f,
          categoryLabel: inferCatalogCategory(f, ragCategoryMap),
        });
      }
    }
    return picked;
  }

  const scored = [];
  for (const food of allFoods) {
    const name = String(food.name || '').toLowerCase();
    const key = String(food.key || '').toLowerCase();
    const cat = inferCatalogCategory(food, ragCategoryMap);
    const catLower = cat.toLowerCase();
    const ingredients = Array.isArray(food.ingredients)
      ? food.ingredients.map((i) => String(i).toLowerCase())
      : [];

    let score = 0;
    if (name === q || key === q) score = 100;
    else if (name.startsWith(q)) score = 85;
    else if (name.includes(` ${q}`) || name.includes(`(${q}`)) score = 72;
    else if (name.includes(q)) score = 60;
    else if (key.includes(q)) score = 50;
    else if (catLower.includes(q)) score = 35;
    else if (ingredients.some((ing) => ing.includes(q))) score = 25;

    if (score > 0) {
      scored.push({
        food: { ...food, categoryLabel: cat },
        score,
      });
    }
  }

  scored.sort((a, b) => b.score - a.score || String(a.food.name).localeCompare(String(b.food.name)));
  return scored.slice(0, limit).map((s) => s.food);
}
