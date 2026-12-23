// src/data/catalogData.js
// Pure JS Meal Catalog, Illness Recovery Rules & Clinical Constants (100% Node & Browser compatible).

import { FOOD_IMAGES } from './foodImagesRegistry.js';

export { FOOD_IMAGES };

export const DAYS_OF_WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export const HEALTH_CONDITIONS = [
  'Diabetes / Blood Sugar',
  'Hypertension',
  'Asthma',
  'GYM / Muscle Focus',
  'High Cholesterol',
  'PCOS',
  'Anemia',
];

export const ALLERGY_OPTIONS = [
  'Dairy',
  'Gluten',
  'Peanuts',
  'Tree Nuts',
  'Shellfish',
  'Soy',
  'Eggs',
  'Fish',
];

export const ILLNESS_OPTIONS = [
  {
    id: 'none',
    label: 'Feeling Great',
    shortLabel: 'Normal',
    guidance: 'Standard traditional Bangladeshi meals balanced around your daily macro targets.',
  },
  {
    id: 'fever',
    label: 'Fever',
    shortLabel: 'Fever',
    guidance:
      'Prioritizing easy-to-digest rice porridge (jau), thin moong dal with papaya mash, warm ginger tea, and soft rice with tender chicken broth. These food adjustments are supportive only and not medical advice.',
  },
  {
    id: 'cold',
    label: 'Cold & Congestion',
    shortLabel: 'Cold',
    guidance:
      'Swapping in warm ginger-honey red tea with light ruti, pepper-garlic lentil soup with steamed rice, warm lemon honey water, and desi chicken soup to help clear airways. Consult a clinician for persistent symptoms.',
  },
  {
    id: 'stomach',
    label: 'Stomach Upset',
    shortLabel: 'Stomach',
    guidance:
      'Adapting meals to gut-gentle, low-spice, low-fat options like thin rice congee, soft plain moong dal khichuri, probiotic low-fat curd/borhani, and soft rice with boiled potato mash. Seek medical care if symptoms persist.',
  },
  {
    id: 'sore_throat',
    label: 'Sore Throat',
    shortLabel: 'Sore Throat',
    guidance:
      'Prioritizing smooth, soothing, easy-to-swallow textures—warm milk with honey & soft bread, soft blended dal & mashed rice, ginger honey infusion, and tender fish broth with soft rice.',
  },
  {
    id: 'fatigue',
    label: 'Fatigue',
    shortLabel: 'Fatigue',
    guidance:
      'Focusing on sustained recovery energy with chira-doi-gur, nutrient-dense polao with chicken roast or rich dal, muri-chana-jaggery mix, and steamed rice with egg curry or fish.',
  },
];

export const MEAL_CATALOG = {
  breakfast: [
    {
      id: 'bk-avo-eggs',
      name: 'Haluwa & Ruti',
      calories: 410,
      proteinG: 14,
      carbsG: 56,
      fatG: 14,
      fiberG: 6,
      portion: '2 whole wheat ruti + sujir haluwa (290g)',
      image: FOOD_IMAGES.bdParatha,
      allergens: ['Gluten'],
      prepMins: 14,
      tags: ['Warm Morning', 'Steady Energy'],
    },
    {
      id: 'bk-berry-parfait',
      name: 'Porotha & Egg Omelette',
      calories: 440,
      proteinG: 22,
      carbsG: 34,
      fatG: 24,
      fiberG: 8,
      portion: '2 parathas + 2-egg omelette (320g)',
      image: FOOD_IMAGES.bdParatha,
      allergens: ['Gluten', 'Eggs'],
      prepMins: 12,
      tags: ['Traditional Breakfast'],
    },
    {
      id: 'bk-oat-protein',
      name: 'Chitoi Pitha & Gur',
      calories: 365,
      proteinG: 12,
      carbsG: 58,
      fatG: 8,
      fiberG: 5,
      portion: '3 warm chitoi pithas + khejurer gur (280g)',
      image: FOOD_IMAGES.bdPitha,
      allergens: [],
      prepMins: 10,
      tags: ['Gluten-Free', 'Morning Fuel'],
    },
  ],
  lunch: [
    {
      id: 'ln-quinoa-chicken',
      name: 'Rui Fish Curry & Rice',
      calories: 520,
      proteinG: 42,
      carbsG: 48,
      fatG: 16,
      fiberG: 5,
      portion: '1 plate steamed rice + rui fish curry (390g)',
      image: FOOD_IMAGES.bdFishCurry,
      allergens: ['Fish'],
      prepMins: 20,
      tags: ['Omega-3 Rich', 'High Protein'],
    },
    {
      id: 'ln-salmon-greens',
      name: 'Traditional Rice, Dal & Bhorta',
      calories: 560,
      proteinG: 46,
      carbsG: 48,
      fatG: 19,
      fiberG: 9,
      portion: '1 plate rice, dal & mixed bhorta (410g)',
      image: FOOD_IMAGES.bdRiceBhortaDal,
      allergens: [],
      prepMins: 18,
      tags: ['Desi Comfort Meal'],
    },
    {
      id: 'ln-avo-quinoa',
      name: 'Chicken Khichuri',
      calories: 545,
      proteinG: 38,
      carbsG: 54,
      fatG: 18,
      fiberG: 7,
      portion: '1 warm bowl bhuna khichuri + chicken (420g)',
      image: FOOD_IMAGES.bdKhichuri,
      allergens: [],
      prepMins: 22,
      tags: ['One-Pot Classic', 'Allergen-Safe'],
    },
  ],
  snack: [
    {
      id: 'sn-yogurt-almonds',
      name: 'Muri & Chanachur',
      calories: 230,
      proteinG: 9,
      carbsG: 28,
      fatG: 9,
      fiberG: 4,
      portion: '1 bowl puffed rice, chanachur & mustard oil (160g)',
      image: FOOD_IMAGES.bdMuriChanachur,
      allergens: ['Peanuts'],
      prepMins: 3,
      tags: ['Crispy', 'Afternoon Tea Time'],
    },
    {
      id: 'sn-avo-toast-half',
      name: 'Pitha & Puffed Rice',
      calories: 245,
      proteinG: 18,
      carbsG: 20,
      fatG: 10,
      fiberG: 4,
      portion: '1 bowl traditional snacks (280g)',
      image: FOOD_IMAGES.bdPitha,
      allergens: [],
      prepMins: 5,
      tags: ['Evening Energy'],
    },
    {
      id: 'sn-broth-cup',
      name: 'Singara & Tea',
      calories: 265,
      proteinG: 8,
      carbsG: 34,
      fatG: 11,
      fiberG: 4,
      portion: '2 potato singaras + hot cup of tea (210g)',
      image: FOOD_IMAGES.bdParatha,
      allergens: ['Gluten'],
      prepMins: 6,
      tags: ['Savory', 'Street Classic'],
    },
  ],
  dinner: [
    {
      id: 'dn-grilled-salmon',
      name: 'Chicken Roast & Polao',
      calories: 590,
      proteinG: 40,
      carbsG: 56,
      fatG: 22,
      fiberG: 4,
      portion: '1 plate fragrant polao + chicken roast (440g)',
      image: FOOD_IMAGES.bdPolaoRoast,
      allergens: ['Dairy'],
      prepMins: 25,
      tags: ['High Protein', 'Festive Favorite'],
    },
    {
      id: 'dn-chicken-bowl',
      name: 'Steamed Rice & Meat/Fish Curry',
      calories: 575,
      proteinG: 45,
      carbsG: 50,
      fatG: 20,
      fiberG: 8,
      portion: '1 large bowl rice & meat curry (430g)',
      image: FOOD_IMAGES.bdFishCurry,
      allergens: ['Fish'],
      prepMins: 22,
      tags: ['Balanced Dinner'],
    },
    {
      id: 'dn-turmeric-soup',
      name: 'Traditional Rice, Dal & Bhorta',
      calories: 495,
      proteinG: 24,
      carbsG: 62,
      fatG: 15,
      fiberG: 9,
      portion: '1 dinner plate rice, masoor dal & bhorta (400g)',
      image: FOOD_IMAGES.bdRiceBhortaDal,
      allergens: [],
      prepMins: 20,
      tags: ['Allergen-Safe', 'Light Evening'],
    },
  ],
};

export const RECOVERY_MEALS = {
  fever: {
    breakfast: {
      id: 'rec-fever-bk',
      name: 'Soft Rice Porridge/Jau',
      calories: 231,
      proteinG: 6,
      carbsG: 45,
      fatG: 3,
      fiberG: 2,
      portion: '300g',
      image: FOOD_IMAGES.bdJauPorridge,
      allergens: [],
      prepMins: 14,
      tags: ['Easy Digestion'],
    },
    lunch: {
      id: 'rec-fever-ln',
      name: 'Soft Rice with Thin Moong Dal & Papaya Mash',
      calories: 304,
      proteinG: 12,
      carbsG: 55,
      fatG: 4,
      fiberG: 4,
      portion: '350g',
      image: FOOD_IMAGES.bdRiceBhortaDal,
      allergens: [],
      prepMins: 18,
      tags: ['Hydrating & Light'],
    },
    snack: {
      id: 'rec-fever-sn',
      name: 'Fresh Citrus or Light Warm Ginger Tea',
      calories: 52,
      proteinG: 1,
      carbsG: 12,
      fatG: 0,
      fiberG: 1,
      portion: '200ml',
      image: FOOD_IMAGES.bdGingerTea,
      allergens: [],
      prepMins: 5,
      tags: ['Vitamin C'],
    },
    dinner: {
      id: 'rec-fever-dn',
      name: 'Soft Boiled Rice with Tender Chicken Broth',
      calories: 309,
      proteinG: 18,
      carbsG: 48,
      fatG: 5,
      fiberG: 2,
      portion: '380g',
      image: FOOD_IMAGES.bdKhichuri,
      allergens: [],
      prepMins: 20,
      tags: ['Healing Warmth'],
    },
  },
  cold: {
    breakfast: {
      id: 'rec-cold-bk',
      name: 'Warm Ginger Tea & Light Ruti',
      calories: 149,
      proteinG: 3,
      carbsG: 32,
      fatG: 1,
      fiberG: 1,
      portion: '250g',
      image: FOOD_IMAGES.bdWarmGingerTeaRuti,
      allergens: ['Gluten'],
      prepMins: 10,
      tags: ['Soothing Warmth'],
    },
    lunch: {
      id: 'rec-cold-ln',
      name: 'Steamed Rice with Pepper-Garlic Lentil Soup',
      calories: 341,
      proteinG: 14,
      carbsG: 60,
      fatG: 5,
      fiberG: 5,
      portion: '400g',
      image: FOOD_IMAGES.bdColdDalSoupRice,
      allergens: [],
      prepMins: 18,
      tags: ['Clears Airways'],
    },
    snack: {
      id: 'rec-cold-sn',
      name: 'Warm Lemon Honey Water',
      calories: 32,
      proteinG: 0,
      carbsG: 8,
      fatG: 0,
      fiberG: 0,
      portion: '250ml',
      image: FOOD_IMAGES.bdColdLemonHoney,
      allergens: [],
      prepMins: 4,
      tags: ['Throat Soothing'],
    },
    dinner: {
      id: 'rec-cold-dn',
      name: 'Desi Chicken Soup with Black Pepper & Rice',
      calories: 342,
      proteinG: 22,
      carbsG: 50,
      fatG: 6,
      fiberG: 3,
      portion: '410g',
      image: FOOD_IMAGES.bdColdChickenSoupRice,
      allergens: [],
      prepMins: 20,
      tags: ['Warming Energy'],
    },
  },
  stomach: {
    breakfast: {
      id: 'rec-stom-bk',
      name: 'Thin Rice Congee / Rice Sturd',
      calories: 141,
      proteinG: 3,
      carbsG: 30,
      fatG: 1,
      fiberG: 1,
      portion: '250g',
      image: FOOD_IMAGES.bdJauPorridge,
      allergens: [],
      prepMins: 12,
      tags: ['Gut Gentle'],
    },
    lunch: {
      id: 'rec-stom-ln',
      name: 'Soft Khichuri with Plain Moong Dal',
      calories: 296,
      proteinG: 10,
      carbsG: 55,
      fatG: 4,
      fiberG: 3,
      portion: '350g',
      image: FOOD_IMAGES.bdKhichuri,
      allergens: [],
      prepMins: 16,
      tags: ['Low Spice & Fat'],
    },
    snack: {
      id: 'rec-stom-sn',
      name: 'Plain Low-Fat Curd / Borhani',
      calories: 78,
      proteinG: 5,
      carbsG: 10,
      fatG: 2,
      fiberG: 0,
      portion: '150ml',
      image: FOOD_IMAGES.bdDoiMilk,
      allergens: ['Dairy'],
      prepMins: 3,
      tags: ['Probiotic Gut Health'],
    },
    dinner: {
      id: 'rec-stom-dn',
      name: 'Soft Steamed Rice with Boiled Potato Mash',
      calories: 242,
      proteinG: 6,
      carbsG: 50,
      fatG: 2,
      fiberG: 3,
      portion: '320g',
      image: FOOD_IMAGES.bdRiceBhortaDal,
      allergens: [],
      prepMins: 15,
      tags: ['Bland Diet'],
    },
  },
  sore_throat: {
    breakfast: {
      id: 'rec-throat-bk',
      name: 'Warm Milk with Honey & Soft Bread',
      calories: 220,
      proteinG: 8,
      carbsG: 38,
      fatG: 4,
      fiberG: 1,
      portion: '250g',
      image: FOOD_IMAGES.bdThroatMilkBread,
      allergens: ['Dairy', 'Gluten'],
      prepMins: 6,
      tags: ['Soft Texture'],
    },
    lunch: {
      id: 'rec-throat-ln',
      name: 'Soft Blended Dal & Mashed Rice',
      calories: 279,
      proteinG: 11,
      carbsG: 52,
      fatG: 3,
      fiberG: 3,
      portion: '360g',
      image: FOOD_IMAGES.bdThroatDalRice,
      allergens: [],
      prepMins: 16,
      tags: ['Easy Swallow'],
    },
    snack: {
      id: 'rec-throat-sn',
      name: 'Warm Ginger Honey Infusion',
      calories: 36,
      proteinG: 0,
      carbsG: 9,
      fatG: 0,
      fiberG: 0,
      portion: '200ml',
      image: FOOD_IMAGES.bdThroatGingerInfusion,
      allergens: [],
      prepMins: 5,
      tags: ['Anti-inflammatory'],
    },
    dinner: {
      id: 'rec-throat-dn',
      name: 'Soft Rice with Tender Fish Broth',
      calories: 301,
      proteinG: 19,
      carbsG: 45,
      fatG: 5,
      fiberG: 2,
      portion: '380g',
      image: FOOD_IMAGES.bdThroatFishBrothRice,
      allergens: ['Fish'],
      prepMins: 18,
      tags: ['Soothing & Healing'],
    },
  },
  fatigue: {
    breakfast: {
      id: 'rec-fat-bk',
      name: 'Traditional Chira-Dhi-Gur / Pitha',
      calories: 356,
      proteinG: 9,
      carbsG: 62,
      fatG: 8,
      fiberG: 4,
      portion: '300g',
      image: FOOD_IMAGES.bdDoiMilk,
      allergens: ['Dairy'],
      prepMins: 8,
      tags: ['Sustained Energy'],
    },
    lunch: {
      id: 'rec-fat-ln',
      name: 'Polao Rice with Chicken Roast / Rich Dal',
      calories: 498,
      proteinG: 28,
      carbsG: 65,
      fatG: 14,
      fiberG: 5,
      portion: '420g',
      image: FOOD_IMAGES.bdPolaoRoast,
      allergens: ['Dairy'],
      prepMins: 24,
      tags: ['High Nutrient Power'],
    },
    snack: {
      id: 'rec-fat-sn',
      name: 'Muri, Chana & Jaggery Energy Mix',
      calories: 228,
      proteinG: 6,
      carbsG: 42,
      fatG: 4,
      fiberG: 3,
      portion: '200g',
      image: FOOD_IMAGES.bdMuriChanachur,
      allergens: [],
      prepMins: 4,
      tags: ['Quick Vitality'],
    },
    dinner: {
      id: 'rec-fat-dn',
      name: 'Steamed Rice with Egg Curry or Fish',
      calories: 444,
      proteinG: 26,
      carbsG: 58,
      fatG: 12,
      fiberG: 4,
      portion: '430g',
      image: FOOD_IMAGES.bdFishCurry,
      allergens: ['Eggs', 'Fish'],
      prepMins: 20,
      tags: ['Complete Recovery'],
    },
  },
};

export const ANALYZER_PRESETS = [
  {
    id: 'preset-salmon',
    name: 'Rice & Fish Curry',
    mealType: 'Dinner',
    confidence: 94,
    portion: '1 plate steamed rice (200g) + 1 piece fish curry (150g)',
    calories: 367,
    proteinG: 42,
    carbsG: 6,
    fatG: 19,
    fiberG: 4,
    sodiumMg: 380,
    ironMg: 1.8,
    image: FOOD_IMAGES.bdFishCurry,
    allergens: ['Fish'],
    ingredients: ['Steamed white rice', 'Rui/Katla fish curry', 'Mustard oil', 'Green chilies'],
  },
  {
    id: 'preset-avocado',
    name: 'Paratha & Omelette',
    mealType: 'Breakfast',
    confidence: 92,
    portion: '2 parathas + 2-egg omelette',
    calories: 440,
    proteinG: 22,
    carbsG: 34,
    fatG: 24,
    fiberG: 8,
    sodiumMg: 460,
    ironMg: 3.1,
    image: FOOD_IMAGES.bdParatha,
    allergens: ['Gluten', 'Eggs'],
    ingredients: ['Whole wheat paratha', 'Egg omelette', 'Onion', 'Green chilies'],
  },
  {
    id: 'preset-quinoa',
    name: 'Rice, Bhorta & Dal',
    mealType: 'Lunch',
    confidence: 95,
    portion: '1 bowl rice (200g) + dal & mixed bhorta (210g)',
    calories: 560,
    proteinG: 46,
    carbsG: 48,
    fatG: 19,
    fiberG: 9,
    sodiumMg: 510,
    ironMg: 4.2,
    image: FOOD_IMAGES.bdRiceBhortaDal,
    allergens: [],
    ingredients: ['Steamed white rice', 'Masoor dal', 'Mashed potato & eggplant bhorta'],
  },
  {
    id: 'preset-yogurt',
    name: 'Traditional Pitha Platter',
    mealType: 'Snack',
    confidence: 91,
    portion: '1 platter assorted pithas (280g)',
    calories: 345,
    proteinG: 26,
    carbsG: 36,
    fatG: 11,
    fiberG: 7,
    sodiumMg: 120,
    ironMg: 1.9,
    image: FOOD_IMAGES.bdPitha,
    allergens: ['Dairy', 'Tree Nuts'],
    ingredients: ['Rice flour', 'Date palm jaggery (Khejurer gur)', 'Grated coconut'],
  },
];

export const NUTRI_NOTES = [
  {
    topic: 'Protein Timing',
    note: 'Distributing 25–40g of complete protein across 3–4 meals supports muscle protein synthesis more steadily than loading all protein at dinner.',
  },
  {
    topic: 'Iron Absorption',
    note: 'Pairing plant iron sources like spinach or quinoa with vitamin C from lemon or berries can meaningfully improve non-heme iron uptake.',
  },
  {
    topic: 'Hydration & Recovery',
    note: 'During mild fever or congestion, warm broths deliver sodium and fluids together, helping restore hydration more comfortably than plain water alone.',
  },
  {
    topic: 'Fiber & Glycemic Balance',
    note: 'Starting meals with 6–10g of dietary fiber slows gastric emptying and helps keep post-meal energy levels steady through the afternoon.',
  },
];

export const PRODUCT_INSIGHTS = {
  stats: [
    {
      value: '100+',
      label: 'Local & Global Dishes',
      detail: 'Search, scan, and portion everyday meals with instant nutrition breakdowns.',
    },
    {
      value: '7-Day',
      label: 'Illness-Adaptive Meal Plans',
      detail: 'Monday–Sunday plans tuned to allergies, goals, and sick-day recovery.',
    },
    {
      value: 'AI Vision',
      label: 'Instant Photo Macro & Allergy Scan',
      detail: 'Snap any plate to estimate calories, protein, carbs, fats, and allergens.',
    },
    {
      value: 'FitJourney',
      label: 'Guided Home & Gym Workouts',
      detail: 'Structured routines with real exercise visuals and a live built-in timer.',
    },
  ],
  workflow: [
    {
      step: '01',
      title: 'Calculate Personal Targets',
      desc: 'Enter your biometrics, job demand, training load, health conditions, and allergies using Mifflin-St Jeor equations.',
    },
    {
      step: '02',
      title: 'Adapt Across the Week',
      desc: 'Generate a 7-day plan, swap individual meals safely around allergens, or toggle recovery mode when feeling unwell.',
    },
    {
      step: '03',
      title: 'Scan & Track Progress',
      desc: 'Analyze meal photos for approximate macros, log servings in one tap, and monitor 7- and 30-day target adherence.',
    },
  ],
  testimonials: [
    {
      name: 'Rafiq Ahmed',
      role: 'University Student (21) · Dhaka',
      quote: 'Scanning my daily rice, curry, and snacks takes seconds, and FitJourney keeps my dorm workouts consistent even during exam weeks.',
    },
    {
      name: 'Dr. Maya Patel',
      role: 'Clinical Physiotherapist · London',
      quote: 'The sick-day recovery meal mode is genuinely thoughtful—having gentle, hydrating meal swaps ready when patients feel run down makes nutrition practical.',
    },
    {
      name: 'Robert Miller',
      role: 'Retired Architect (58) · Chicago',
      quote: 'At 58, I wanted something simple without confusing jargon. Clear daily targets, allergy-safe meal swaps, and seamless sync between my phone and laptop made it effortless.',
    },
  ],
};

/**
 * Pure weekly meal plan builder shared between browser store.js and Vercel MCP server.
 */
export function buildPureWeeklyMealPlan({
  allergies = [],
  illnessMode = 'none',
  seedOffset = 0,
  findAllergyConflictsFn,
} = {}) {
  const checkConflicts =
    typeof findAllergyConflictsFn === 'function'
      ? findAllergyConflictsFn
      : (itemAllergens = [], userAllergies = []) => {
          const norm = (userAllergies || []).map((a) => String(a).toLowerCase().trim());
          return (itemAllergens || []).filter((al) =>
            norm.some((u) => al.toLowerCase().includes(u) || u.includes(al.toLowerCase()))
          );
        };

  const pickSafe = (slot, offset = 0) => {
    const options = MEAL_CATALOG[slot] || [];
    const safeOptions = options.filter((m) => checkConflicts(m.allergens, allergies).length === 0);
    const pool = safeOptions.length > 0 ? safeOptions : options;
    return { ...pool[offset % pool.length] };
  };

  const planDays = {};
  const illnessInfo = ILLNESS_OPTIONS.find((i) => i.id === illnessMode) || ILLNESS_OPTIONS[0];

  DAYS_OF_WEEK.forEach((day, idx) => {
    if (illnessMode !== 'none' && RECOVERY_MEALS[illnessMode]) {
      const rec = RECOVERY_MEALS[illnessMode];
      planDays[day] = {
        breakfast:
          checkConflicts(rec.breakfast.allergens, allergies).length === 0
            ? { ...rec.breakfast }
            : pickSafe('breakfast', idx + seedOffset),
        lunch:
          checkConflicts(rec.lunch.allergens, allergies).length === 0
            ? { ...rec.lunch }
            : pickSafe('lunch', idx + seedOffset),
        snack:
          checkConflicts(rec.snack.allergens, allergies).length === 0
            ? { ...rec.snack }
            : pickSafe('snack', idx + seedOffset),
        dinner:
          checkConflicts(rec.dinner.allergens, allergies).length === 0
            ? { ...rec.dinner }
            : pickSafe('dinner', idx + seedOffset),
      };
    } else {
      planDays[day] = {
        breakfast: pickSafe('breakfast', idx + seedOffset),
        lunch: pickSafe('lunch', idx + 1 + seedOffset),
        snack: pickSafe('snack', idx + 2 + seedOffset),
        dinner: pickSafe('dinner', idx + seedOffset),
      };
    }
  });

  return {
    days: planDays,
    adaptedForIllness: illnessMode,
    wellnessSummary: illnessInfo.guidance,
    generatedAt: new Date().toISOString(),
  };
}
