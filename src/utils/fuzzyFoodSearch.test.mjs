import test from 'node:test';
import assert from 'node:assert/strict';
import {
  damerauLevenshtein,
  extractDisplayNames,
  fuzzySearchFoods,
  phoneticNormalize,
  resolveBestFuzzyFood,
} from './fuzzyFoodSearch.js';

const SAMPLE_FOODS = [
  {
    id: 'shorshe_hilsha',
    name: 'Shorshe Hilsha / Ilish Fish (সর্ষে ইলিশ)',
    shortEn: 'Shorshe Hilsha (Ilish Fish)',
    category: 'Fish & Seafood',
    aliases: ['hilsha', 'ilish', 'hilsa', 'shorshe ilish', 'ইলিশ'],
  },
  {
    id: 'egg_curry',
    name: 'Egg / Dim (ডিম)',
    shortEn: 'Egg (Dim)',
    category: 'Eggs & Dairy',
    aliases: ['egg', 'dim', 'omelette', 'ডিম'],
  },
  {
    id: 'korola_bhaji',
    name: 'Korola / Bitter Gourd (করলা)',
    shortEn: 'Korola (Bitter Gourd)',
    category: 'Vegetables & Bhaji',
    aliases: ['korola', 'bitter gourd', 'করলা', 'ucche'],
  },
  {
    id: 'lau_shak',
    name: 'Lau Shak / Bottle Gourd Greens (লাউ শাক)',
    shortEn: 'Lau Shak (Bottle Gourd Greens)',
    category: 'Shak & Greens',
    aliases: ['lau shak', 'bottle gourd greens', 'লাউ শাক'],
  },
  {
    id: 'murgi_bhuna',
    name: 'Chicken Bhuna / Murgi (মুরগি ভুনা)',
    shortEn: 'Chicken Bhuna (Murgi)',
    category: 'Meat & Chicken',
    aliases: ['chicken', 'murgi', 'chicken curry', 'মুরগি'],
  },
  {
    id: 'oats',
    name: 'Rolled Oats / Oatmeal (ওটস)',
    shortEn: 'Oats (Oatmeal)',
    category: 'Rice, Ruti & Breads',
    aliases: ['oats', 'oatmeal', 'ওটস'],
  },
];

test('damerauLevenshtein accurately measures edits and adjacent transpositions', () => {
  assert.equal(damerauLevenshtein('korla', 'korola'), 1);
  assert.equal(damerauLevenshtein('chiken', 'chicken'), 1);
  assert.equal(damerauLevenshtein('hlisa', 'hilsa'), 1);
  assert.equal(damerauLevenshtein('oats', 'oats'), 0);
});

test('phoneticNormalize canonicalizes Banglish spelling variations without altering Bangla', () => {
  assert.equal(phoneticNormalize('shak'), phoneticNormalize('sak'));
  assert.equal(phoneticNormalize('daal'), phoneticNormalize('dal'));
  assert.equal(phoneticNormalize('ইলিশ'), 'ইলিশ');
});

test('fuzzySearchFoods resolves typos, Banglish phonetics, prefixes, and Bangla script', () => {
  // hilsa & ilish -> Shorshe Hilsha
  assert.equal(fuzzySearchFoods(SAMPLE_FOODS, { query: 'hilsa' })[0]?.food.id, 'shorshe_hilsha');
  assert.equal(fuzzySearchFoods(SAMPLE_FOODS, { query: 'ilish' })[0]?.food.id, 'shorshe_hilsha');
  assert.equal(fuzzySearchFoods(SAMPLE_FOODS, { query: 'hlisa' })[0]?.food.id, 'shorshe_hilsha');

  // chiken -> Chicken Bhuna (with typo flag)
  const chikenHits = fuzzySearchFoods(SAMPLE_FOODS, { query: 'chiken' });
  assert.equal(chikenHits[0]?.food.id, 'murgi_bhuna');
  assert.equal(chikenHits[0]?.didYouMean, true);

  // lau sak -> Lau Shak
  const lauSakHits = fuzzySearchFoods(SAMPLE_FOODS, { query: 'lau sak' });
  assert.equal(lauSakHits[0]?.food.id, 'lau_shak');

  // dim & eg -> Egg (Dim)
  assert.equal(fuzzySearchFoods(SAMPLE_FOODS, { query: 'dim' })[0]?.food.id, 'egg_curry');
  assert.equal(fuzzySearchFoods(SAMPLE_FOODS, { query: 'eg' })[0]?.food.id, 'egg_curry');

  // korla -> Korola (with typo correction) and no unrelated alias-only fuzzy collision (e.g. "korma")
  const korlaHits = fuzzySearchFoods(
    SAMPLE_FOODS.map((f) =>
      f.id === 'egg_curry' ? { ...f, aliases: [...f.aliases, 'korma'] } : f
    ),
    { query: 'korla' }
  );
  assert.equal(korlaHits[0]?.food.id, 'korola_bhaji');
  assert.equal(korlaHits[0]?.didYouMean, true);
  assert.equal(
    korlaHits.some((h) => h.food.id === 'egg_curry'),
    false,
    'unrelated alias-only fuzzy collision ("korma") should be pruned when strong match exists'
  );

  // Bangla script
  assert.equal(fuzzySearchFoods(SAMPLE_FOODS, { query: 'করলা' })[0]?.food.id, 'korola_bhaji');
  assert.equal(fuzzySearchFoods(SAMPLE_FOODS, { query: 'ডিম' })[0]?.food.id, 'egg_curry');
});

test('fuzzySearchFoods filters by category when query is empty and extractDisplayNames splits Bangla', () => {
  const fishOnly = fuzzySearchFoods(SAMPLE_FOODS, { query: '', category: 'Fish & Seafood' });
  assert.equal(fishOnly.length, 1);
  assert.equal(fishOnly[0].food.id, 'shorshe_hilsha');

  const names = extractDisplayNames(SAMPLE_FOODS[0]);
  assert.equal(names.englishName, 'Shorshe Hilsha (Ilish Fish)');
  assert.equal(names.banglaName, 'সর্ষে ইলিশ');
});

test('resolveBestFuzzyFood widens category fallback if query matches a food outside active category', () => {
  const res = resolveBestFuzzyFood(SAMPLE_FOODS, {
    query: 'korla',
    category: 'Fish & Seafood',
  });
  assert.equal(res.food?.id, 'korola_bhaji');
  assert.equal(res.widenedCategory, true);
  assert.equal(res.didYouMean, true);
});
