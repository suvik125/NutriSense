import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeCalorieBudgetBar,
  computePlateBalanceMacros,
  estimateHouseholdMeasure,
  inferCatalogCategory,
  searchMealBuilderFoods,
} from './mealBuilderHelpers.js';

test('estimateHouseholdMeasure maps gram weights to realistic household measures by dish type', () => {
  assert.equal(estimateHouseholdMeasure(180, { name: 'Steamed White Rice', key: 'plain_rice' }), '≈ 1.2 cups');
  assert.equal(estimateHouseholdMeasure(120, { name: 'Rui Fish Curry', key: 'rohu_fish_curry' }), '≈ 1 medium piece');
  assert.equal(estimateHouseholdMeasure(240, { name: 'Rui Fish Curry', key: 'rohu_fish_curry' }), '≈ 2 medium pieces');
  assert.equal(estimateHouseholdMeasure(150, { name: 'Sour Yogurt / Tok Doi', key: 'tok_doi' }), '≈ 1 small bowl');
  assert.equal(estimateHouseholdMeasure(15, { name: 'Mustard Oil', key: 'mustard_oil' }), '≈ 1 tbsp');
  assert.equal(estimateHouseholdMeasure(0, { name: 'Peanut Bhorta', key: 'peanut_bhorta' }), 'Avoid');
});

test('computeCalorieBudgetBar calculates safe segment percentages that never exceed 100%', () => {
  const normal = computeCalorieBudgetBar({
    dailyTargetKcal: 2315,
    consumedDailyKcal: 170,
    slotBudgetKcal: 810,
    reservedForLaterKcal: 1335,
  });
  assert.equal(normal.isOverTarget, false);
  assert.equal(normal.eatenKcal, 170);
  assert.equal(normal.thisMealKcal, 810);
  assert.equal(normal.laterKcal, 1335);
  assert.ok(normal.eatenPct + normal.thisMealPct + normal.laterPct <= 100.1);

  const over = computeCalorieBudgetBar({
    dailyTargetKcal: 2000,
    consumedDailyKcal: 2450,
    slotBudgetKcal: 90,
    reservedForLaterKcal: 0,
  });
  assert.equal(over.isOverTarget, true);
  assert.equal(over.eatenPct, 100);
  assert.equal(over.thisMealPct, 0);
  assert.equal(over.laterPct, 0);
});

test('computePlateBalanceMacros computes calorie-weighted Protein/Carbs/Fat percentages summing to 100%', () => {
  const balanced = computePlateBalanceMacros({ proteinG: 42, carbsG: 80, fatG: 18 });
  assert.equal(balanced.proteinPct + balanced.carbsPct + balanced.fatPct, 100);
  assert.ok(balanced.proteinPct > 0 && balanced.carbsPct > 0 && balanced.fatPct > 0);

  const empty = computePlateBalanceMacros({ proteinG: 0, carbsG: 0, fatG: 0 });
  assert.deepEqual(empty, {
    proteinG: 0,
    carbsG: 0,
    fatG: 0,
    proteinPct: 0,
    carbsPct: 0,
    fatPct: 0,
  });
});

test('searchMealBuilderFoods ranks exact/prefix matches first and infers readable categories', () => {
  const catalog = [
    { key: 'plain_rice', name: 'Steamed White / Brown Rice (সাদা / লাল ভাত)', calories: 320, ingredients: ['rice'] },
    { key: 'rohu_fish_curry', name: 'Rui / Katla Machher Jhol (রুই/কাতলা মাছের ঝোল)', calories: 365, ingredients: ['rui fish'] },
    { key: 'lal_shak', name: 'Lal Shak / Red Amaranth (লাল শাক)', calories: 145, ingredients: ['amaranth'] },
  ];
  const ragMap = new Map([['lal_shak', 'Shak & Greens']]);

  const ruiMatches = searchMealBuilderFoods(catalog, 'rui', ragMap, 5);
  assert.equal(ruiMatches.length, 1);
  assert.equal(ruiMatches[0].key, 'rohu_fish_curry');
  assert.equal(ruiMatches[0].categoryLabel, 'Fish & Seafood');

  const banglaMatches = searchMealBuilderFoods(catalog, 'লাল শাক', ragMap, 5);
  assert.equal(banglaMatches.length, 1);
  assert.equal(banglaMatches[0].key, 'lal_shak');
  assert.equal(inferCatalogCategory(catalog[2], ragMap), 'Shak & Greens');
});
