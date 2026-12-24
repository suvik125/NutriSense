// src/services/ragKnowledgeBase.js
// Hybrid RAG Knowledge Base & Pre-Indexed BM25 Retriever for NutriSense (English + Bangla/Banglish)

import {
  ANALYZER_PRESETS,
  DAYS_OF_WEEK,
  ILLNESS_OPTIONS,
  MEAL_CATALOG,
  NUTRI_NOTES,
  RECOVERY_MEALS,
} from '../data/catalog.js';
import { YOLO_NUTRITION_DB, resolveNutritionFromKey } from '../data/yoloFoodCatalog.js';
import { RAG_FOOD_ITEMS, buildMenusForFoodItem } from '../data/ragFoodRecipeKb.js';
import { findAllergyConflicts, getTodayISO, summarizeDailyLogs } from '../utils/nutrition.js';
import {
  MEAL_SLOT_ORDER,
  computeMealSlotBudget,
  recommendMealPortions,
} from '../utils/portionAdvisor.js';

const STOP_WORDS = new Set([
  'the', 'is', 'am', 'are', 'was', 'were', 'be', 'been', 'to', 'of', 'and', 'in', 'that', 'have',
  'it', 'for', 'not', 'on', 'with', 'he', 'as', 'you', 'do', 'at', 'this', 'but', 'his', 'by',
  'from', 'they', 'we', 'say', 'her', 'she', 'or', 'an', 'will', 'my', 'one', 'all', 'would',
  'there', 'their', 'what', 'so', 'up', 'out', 'if', 'about', 'who', 'get', 'which', 'go', 'me',
  'can', 'please', 'tell', 'give', 'show', 'how', 'much', 'many', 'should', 'could', 'ami', 'amar',
  'tumi', 'koro', 'korbo', 'ki', 'kemon', 'koto', 'ache', 'khabo', 'chai', 'dao', 'daw', 'er', 'ta',
]);

// Bangla & Banglish -> English domain expansion map for hybrid retrieval
const SYNONYM_MAP = {
  jor: ['fever', 'jau', 'porridge', 'recovery'],
  'জ্বর': ['fever', 'jau', 'porridge', 'recovery'],
  thanda: ['cold', 'congestion', 'ginger', 'soup'],
  sordi: ['cold', 'congestion', 'ginger', 'soup'],
  'সর্দি': ['cold', 'congestion', 'ginger', 'soup'],
  'ঠান্ডা': ['cold', 'congestion', 'ginger'],
  pet: ['stomach', 'gut', 'khichuri', 'congee'],
  gastric: ['stomach', 'bland', 'congee', 'khichuri'],
  acidity: ['stomach', 'bland', 'recovery'],
  'পেট': ['stomach', 'gut', 'congee'],
  gola: ['sore_throat', 'throat', 'honey', 'soothing'],
  'গলা': ['sore_throat', 'throat', 'honey'],
  klanto: ['fatigue', 'energy', 'chira', 'recovery'],
  durbol: ['fatigue', 'energy', 'recovery'],
  unwell: ['recovery', 'fever', 'porridge', 'soup', 'gentle'],
  gentle: ['recovery', 'porridge', 'congee', 'soft', 'soup'],
  bhaat: ['rice', 'plain_rice', 'steamed'],
  vat: ['rice', 'plain_rice'],
  'ভাত': ['rice', 'plain_rice'],
  mach: ['fish', 'rohu', 'rui', 'ilish', 'curry'],
  maach: ['fish', 'rohu', 'rui', 'ilish'],
  'মাছ': ['fish', 'rohu', 'rui', 'ilish'],
  ilish: ['ilish_bhuna', 'hilsa', 'fish'],
  'ইলিশ': ['ilish_bhuna', 'hilsa', 'fish'],
  dim: ['egg', 'omelette', 'egg_curry'],
  'ডিম': ['egg', 'omelette', 'egg_curry'],
  murgi: ['chicken', 'chicken_curry', 'chicken_roast', 'morog_polao'],
  'মুরগি': ['chicken', 'chicken_curry', 'roast'],
  goru: ['beef', 'beef_kala_bhuna', 'beef_tehari'],
  'গরু': ['beef', 'beef_kala_bhuna', 'beef_tehari'],
  dal: ['masoor_dal', 'lentil', 'moong'],
  'ডাল': ['masoor_dal', 'lentil', 'moong'],
  bhorta: ['alu_bhorta_platter', 'bhorta', 'mashed'],
  'ভর্তা': ['alu_bhorta_platter', 'bhorta'],
  shak: ['shak_bhaji', 'spinach', 'iron', 'greens'],
  'শাক': ['shak_bhaji', 'spinach', 'iron'],
  shobji: ['vegetable', 'vegetables', 'fiber', 'bhaji'],
  'সবজি': ['vegetable', 'vegetables', 'fiber', 'bhaji'],
  biryani: ['kacchi_biryani', 'chicken_biryani', 'biryani'],
  kacchi: ['kacchi_biryani', 'mutton', 'biryani'],
  'কাচ্চি': ['kacchi_biryani', 'biryani'],
  tehari: ['beef_tehari', 'tehari', 'rice'],
  polao: ['morog_polao', 'polao', 'rice'],
  khichuri: ['bhuna_khichuri', 'khichuri'],
  'খিচুড়ি': ['bhuna_khichuri', 'khichuri'],
  ruti: ['roti_paratha', 'roti', 'paratha'],
  porotha: ['roti_paratha', 'paratha'],
  'রুটি': ['roti_paratha', 'roti', 'paratha'],
  chira: ['chira', 'flattened', 'rice', 'energy'],
  muri: ['muri', 'puffed', 'rice', 'snack'],
  doi: ['yogurt', 'curd', 'doi', 'probiotic'],
  nasta: ['breakfast', 'snack'],
  dupur: ['lunch'],
  rat: ['dinner'],
  pani: ['hydration', 'water', 'glasses'],
  jol: ['hydration', 'water', 'glasses'],
  'পানি': ['hydration', 'water', 'glasses'],
  ojon: ['weight', 'bmi', 'fat', 'loss', 'calories'],
  'ওজন': ['weight', 'bmi', 'fat', 'loss', 'calories'],
  diet: ['meal', 'plan', 'weekly', 'calories', 'macros'],
  pdf: ['pdf', 'export', 'download', 'report'],
  allergy: ['allergies', 'allergens', 'safe', 'conflict'],
  diabetes: ['diabetes', 'blood', 'sugar', 'carbs', 'fiber', 'diabetic'],
  pressure: ['hypertension', 'sodium', 'salt', 'bp'],
  asthma: ['asthma', 'warm', 'ginger', 'soothing', 'airway'],
  gym: ['gym', 'protein', 'muscle', 'lean', 'grilled', 'boiled'],
  korola: ['korola_bhaji', 'bitter', 'gourd', 'corolla'],
  corolla: ['korola_bhaji', 'bitter', 'gourd'],
  dharosh: ['dharosh_bhaji', 'okra'],
  loti: ['kochur_loti', 'taro'],
  kochu: ['kochu_shak', 'kochur_loti', 'taro'],
  hilsha: ['shorshe_hilsha', 'ilish', 'hilsa', 'fish'],
  mezbhan: ['mezbhan_beef', 'mezbani', 'beef'],
  pitha: ['bhapa_pitha', 'chitoi_pitha', 'patishapta', 'narikel_pitha', 'tal_er_pitha'],
  halwa: ['gajorer_halwa', 'boot_er_halwa', 'suji_halwa'],
  fuchka: ['fuchka', 'chotpoti'],
  achar: ['achar_pickles', 'pickle', 'sodium'],
  // Expanded Banglish & Bangla spelling variants + health/slot terms
  vaat: ['rice', 'plain_rice', 'steamed'],
  bhat: ['rice', 'plain_rice', 'steamed'],
  mas: ['fish', 'rohu', 'rui', 'ilish', 'curry'],
  machh: ['fish', 'rohu', 'rui', 'ilish', 'curry'],
  mangsho: ['meat', 'chicken', 'beef', 'mutton', 'curry'],
  mangso: ['meat', 'chicken', 'beef', 'mutton', 'curry'],
  'মাংস': ['meat', 'chicken', 'beef', 'mutton'],
  khasi: ['mutton', 'kacchi_biryani'],
  'খাসি': ['mutton', 'kacchi_biryani'],
  biriyani: ['kacchi_biryani', 'chicken_biryani', 'biryani'],
  'বিরিয়ানি': ['kacchi_biryani', 'chicken_biryani', 'biryani'],
  'বিরিয়ানি': ['kacchi_biryani', 'chicken_biryani', 'biryani'],
  porota: ['roti_paratha', 'paratha', 'porotha'],
  parata: ['roti_paratha', 'paratha'],
  'পরোটা': ['roti_paratha', 'paratha'],
  roti: ['roti_paratha', 'roti'],
  vorta: ['alu_bhorta_platter', 'bhorta', 'mashed'],
  vaji: ['bhaji', 'vegetable', 'fried'],
  sobji: ['vegetable', 'vegetables', 'fiber', 'bhaji'],
  sak: ['shak_bhaji', 'spinach', 'iron', 'greens'],
  alu: ['potato', 'alu_bhorta_platter', 'aloo'],
  aloo: ['potato', 'alu_bhorta_platter'],
  'আলু': ['potato', 'alu_bhorta_platter'],
  daal: ['masoor_dal', 'lentil', 'moong'],
  sutki: ['shutki', 'sodium', 'fish'],
  shutki: ['shutki', 'sodium', 'fish'],
  'শুঁটকি': ['shutki', 'sodium', 'fish'],
  singri: ['chingri_malaikari', 'shrimp', 'prawn', 'shellfish'],
  chingri: ['chingri_malaikari', 'shrimp', 'prawn', 'shellfish'],
  'চিংড়ি': ['chingri_malaikari', 'shrimp', 'prawn', 'shellfish'],
  'চিংড়ি': ['chingri_malaikari', 'shrimp', 'prawn', 'shellfish'],
  misti: ['sweet', 'sugar', 'dessert'],
  mishti: ['sweet', 'sugar', 'dessert'],
  'মিষ্টি': ['sweet', 'sugar', 'dessert'],
  sugar: ['diabetes', 'blood', 'sugar', 'carbs', 'fiber'],
  suger: ['diabetes', 'blood', 'sugar', 'carbs', 'fiber'],
  diabetis: ['diabetes', 'blood', 'sugar', 'carbs', 'fiber'],
  'ডায়াবেটিস': ['diabetes', 'blood', 'sugar', 'carbs', 'fiber'],
  'ডায়াবেটিস': ['diabetes', 'blood', 'sugar', 'carbs', 'fiber'],
  'সুগার': ['diabetes', 'blood', 'sugar', 'carbs', 'fiber'],
  peshar: ['hypertension', 'sodium', 'salt', 'bp'],
  presar: ['hypertension', 'sodium', 'salt', 'bp'],
  preasure: ['hypertension', 'sodium', 'salt', 'bp'],
  bp: ['hypertension', 'sodium', 'salt', 'bp'],
  'প্রেশার': ['hypertension', 'sodium', 'salt', 'bp'],
  kolesterol: ['cholesterol', 'fat', 'lean'],
  chorbi: ['fat', 'loss', 'cholesterol', 'calories'],
  'চর্বি': ['fat', 'loss', 'cholesterol'],
  rokto: ['anemia', 'iron', 'spinach'],
  'রক্তশূন্যতা': ['anemia', 'iron', 'spinach'],
  sokal: ['breakfast'],
  shokal: ['breakfast'],
  'সকাল': ['breakfast'],
  'দুপুর': ['lunch'],
  bikal: ['snack'],
  'বিকাল': ['snack'],
  raat: ['dinner'],
  'রাত': ['dinner'],
  calori: ['calories', 'kcal'],
  kalori: ['calories', 'kcal'],
  gram: ['portion', 'grams', 'serving'],
  poriman: ['portion', 'grams', 'serving'],
  'পরিমাণ': ['portion', 'grams', 'serving'],
  komano: ['fat', 'loss', 'calories'],
  komate: ['fat', 'loss', 'calories'],
  barano: ['muscle', 'gain', 'protein'],
  barate: ['muscle', 'gain', 'protein'],
};

const DAY_TOKEN_MAP = {
  mon: 'Mon', monday: 'Mon',
  tue: 'Tue', tuesday: 'Tue',
  wed: 'Wed', wednesday: 'Wed',
  thu: 'Thu', thursday: 'Thu',
  fri: 'Fri', friday: 'Fri',
  sat: 'Sat', saturday: 'Sat',
  sun: 'Sun', sunday: 'Sun',
};

const MIN_SCORE_THRESHOLD = 0.45;
const BM25_K1 = 1.4;
const BM25_B = 0.7;

let staticIndexCache = null;

function stripBanglishSuffix(word) {
  if (!word || word.length < 5 || !/^[a-z]+$/.test(word)) return word;
  const suffixes = ['gulo', 'gula', 'khana', 'tar', 'tir', 'der', 'er', 'ta', 'ti', 'te', 'ke'];
  for (let i = 0; i < suffixes.length; i += 1) {
    const suf = suffixes[i];
    if (word.endsWith(suf) && word.length - suf.length >= 3) {
      return word.slice(0, -suf.length);
    }
  }
  if (word.endsWith('r') && /[aeiou]r$/.test(word) && word.length >= 5) {
    return word.slice(0, -1);
  }
  return word;
}

function phoneticBanglishKey(word) {
  if (!word || word.length < 3 || !/^[a-z]+$/.test(word)) return '';
  const normalized = word
    .replace(/bh/g, 'b')
    .replace(/v/g, 'b')
    .replace(/chh/g, 's')
    .replace(/ch/g, 's')
    .replace(/sh/g, 's')
    .replace(/ph/g, 'f')
    .replace(/kh/g, 'k')
    .replace(/gh/g, 'g')
    .replace(/th/g, 't')
    .replace(/dh/g, 'd')
    .replace(/aa/g, 'a')
    .replace(/ee/g, 'i')
    .replace(/oo/g, 'u')
    .replace(/iy/g, 'i')
    .replace(/ou/g, 'o')
    .replace(/ow/g, 'o')
    .replace(/(.)\1+/g, '$1');
  return normalized.length >= 3 ? `ph_${normalized}` : '';
}

function tokenize(text) {
  const rawTokens = String(text || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}_]+/gu, ' ')
    .trim()
    .split(/\s+/)
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));

  const expanded = [];
  const pushWithSynonyms = (candidate) => {
    if (!candidate || candidate.length < 2 || STOP_WORDS.has(candidate)) return;
    expanded.push(candidate);

    const ph = phoneticBanglishKey(candidate);
    if (ph) expanded.push(ph);

    const syns = SYNONYM_MAP[candidate];
    if (syns) {
      for (let j = 0; j < syns.length; j += 1) {
        const s = syns[j];
        expanded.push(s);
        if (s.includes('_')) {
          s.split('_').forEach((part) => {
            if (part.length >= 2 && !STOP_WORDS.has(part)) expanded.push(part);
          });
        }
      }
    }
  };

  for (let i = 0; i < rawTokens.length; i += 1) {
    const tok = rawTokens[i];
    pushWithSynonyms(tok);

    const stripped = stripBanglishSuffix(tok);
    if (stripped && stripped !== tok) {
      pushWithSynonyms(stripped);
    }

    if (tok.includes('_')) {
      tok.split('_').forEach((part) => {
        if (part.length >= 2 && !STOP_WORDS.has(part)) {
          pushWithSynonyms(part);
        }
      });
    }
  }
  return expanded;
}

function normalizeDedupeKey(name, category) {
  if (!['Nutrition DB', 'Meal Catalog', 'Scanner Preset'].includes(category)) return null;
  const cleaned = String(name || '')
    .toLowerCase()
    .replace(/\([^)]*\)/g, '')
    .replace(/[^a-z0-9\u0980-\u09FF]+/g, ' ')
    .trim();
  return cleaned || null;
}

function indexDocument(doc) {
  const tokens = tokenize(`${doc.title} ${doc.category} ${doc.content}`);
  const tfMap = new Map();
  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i];
    tfMap.set(tok, (tfMap.get(tok) || 0) + 1);
  }
  return {
    ...doc,
    titleLower: String(doc.title || '').toLowerCase(),
    dedupeKey: normalizeDedupeKey(doc.title, doc.category),
    tfMap,
    tokenLen: tokens.length,
  };
}

function getStaticIndex() {
  if (staticIndexCache) return staticIndexCache;
  const rawDocs = [];

  // 1. Meal Catalog (Breakfast, Lunch, Snack, Dinner)
  Object.entries(MEAL_CATALOG || {}).forEach(([slot, items]) => {
    (items || []).forEach((m) => {
      const tags = (m.tags || []).join(', ');
      const allergens = (m.allergens || []).join(', ') || 'None';
      rawDocs.push({
        id: `catalog:${m.id}`,
        category: 'Meal Catalog',
        title: `${m.name} (${slot})`,
        allergens: m.allergens || [],
        content: `${m.name} [${slot}, ${m.portion}]: ${m.calories} kcal | P:${m.proteinG}g C:${m.carbsG}g F:${m.fatG}g Fib:${m.fiberG || 0}g | Prep:${m.prepMins}m${tags ? ` | Tags:${tags}` : ''} | Allergens:${allergens}`,
      });
    });
  });

  // 2. Illness Options & Recovery Meals
  (ILLNESS_OPTIONS || []).forEach((opt) => {
    const rec = RECOVERY_MEALS?.[opt.id];
    const mealsSummary = rec
      ? Object.entries(rec)
          .map(
            ([slot, m]) =>
              `${slot}:${m.name} (${m.calories}kcal, P:${m.proteinG}g C:${m.carbsG}g F:${m.fatG}g${
                m.allergens?.length ? `, allergens:${m.allergens.join('/')}` : ''
              })`
          )
          .join('; ')
      : 'Standard balanced meals';

    rawDocs.push({
      id: `illness:${opt.id}`,
      category: 'Recovery & Illness Guide',
      title: `Illness Mode: ${opt.label}`,
      allergens: [],
      content: `${opt.label} (${opt.id}) guidance: ${opt.guidance} Meals: ${mealsSummary}`,
    });
  });

  // 3. YOLO 39+ Bangladeshi & Global Food Nutrition DB
  Object.values(YOLO_NUTRITION_DB || {}).forEach((food) => {
    const ingredients = (food.ingredients || []).slice(0, 6).join(', ');
    const allergens = (food.allergens || []).join(', ') || 'None';
    rawDocs.push({
      id: `fooddb:${food.key}`,
      category: 'Nutrition DB',
      title: food.name,
      foodKey: food.key,
      allergens: food.allergens || [],
      content: `${food.name} (${food.key}, ${food.mealType}, ${food.portion}): ${food.calories} kcal | P:${food.proteinG}g C:${food.carbsG}g F:${food.fatG}g Fib:${food.fiberG || 0}g Na:${food.sodiumMg || 0}mg Fe:${food.ironMg || 0}mg${ingredients ? ` | Key ingredients:${ingredients}` : ''} | Allergens:${allergens}`,
    });
  });

  // 3b. Unified 105+ Bangladeshi & Daily Food & 5-Menu Recipe RAG KB
  (RAG_FOOD_ITEMS || []).forEach((food) => {
    const menus = buildMenusForFoodItem(food).slice(0, 5);
    const menuSummary = menus
      .map((m) => `${m.name} (${m.calories}kcal, P:${m.proteinG}g, Na:${m.sodiumMg}mg)`)
      .join('; ');
    const allergens = (food.allergens || []).join(', ') || 'None';
    const aliases = (food.aliases || []).join(', ');
    rawDocs.push({
      id: `ragkb:${food.id}`,
      category: 'Nutrition DB',
      title: food.name,
      foodKey: food.id,
      allergens: food.allergens || [],
      content: `${food.name} [${food.category}, ${food.mealType}] (${aliases}): Base ${food.calories} kcal | P:${food.proteinG}g C:${food.carbsG}g F:${food.fatG}g Fib:${food.fiberG}g Na:${food.sodiumMg}mg Fe:${food.ironMg}mg | Allergens:${allergens}${food.sensitivityNote ? ` | Note:${food.sensitivityNote}` : ''} | 5+ Recipes: ${menuSummary}`,
    });
  });

  // 4. Analyzer Presets
  (ANALYZER_PRESETS || []).forEach((p) => {
    const ingredients = (p.ingredients || []).slice(0, 5).join(', ');
    rawDocs.push({
      id: `preset:${p.id}`,
      category: 'Scanner Preset',
      title: p.name,
      allergens: p.allergens || [],
      content: `${p.name} (${p.mealType}, ${p.portion}): ${p.calories} kcal | P:${p.proteinG}g C:${p.carbsG}g F:${p.fatG}g Fib:${p.fiberG || 0}g Na:${p.sodiumMg || 0}mg Fe:${p.ironMg || 0}mg${ingredients ? ` | Ingredients:${ingredients}` : ''}`,
    });
  });

  // 5. Nutrition Notes
  (NUTRI_NOTES || []).forEach((n, idx) => {
    rawDocs.push({
      id: `note:${idx + 1}`,
      category: 'Nutrition Science',
      title: n.topic,
      allergens: [],
      content: `${n.topic}: ${n.note}`,
    });
  });

  // 6. System Capabilities Doc (compact)
  rawDocs.push({
    id: 'system:capabilities',
    category: 'App Guide',
    title: 'NutriSense Features & Controls',
    allergens: [],
    content:
      'Pages: Home (calories/macros/water), Calculator (BMR/TDEE/BMI, conditions, allergies), Planner (7-day BD meal plan, illness modes: fever/cold/stomach/sore_throat/fatigue, swap/regenerate), Scanner (YOLOv8n photo nutrition), My Foods (logs & charts). Copilot can switch views, toggle theme, set illness mode, log water/food, swap/regenerate plans, and export PDF (meal_plan, food_logs, nutrition_profile, full_report).',
  });

  const docs = rawDocs.map(indexDocument);
  const staticDf = new Map();
  let staticTotalLen = 0;

  for (let i = 0; i < docs.length; i += 1) {
    const doc = docs[i];
    staticTotalLen += doc.tokenLen;
    doc.tfMap.forEach((_freq, tok) => {
      staticDf.set(tok, (staticDf.get(tok) || 0) + 1);
    });
  }

  staticIndexCache = { docs, staticDf, staticTotalLen };
  return staticIndexCache;
}

function detectMentionedDay(rawQueryLower, fallbackDay) {
  const match = rawQueryLower.match(
    /\b(mon|monday|tue|tuesday|wed|wednesday|thu|thursday|fri|friday|sat|saturday|sun|sunday)\b/i
  );
  if (match) return DAY_TOKEN_MAP[match[1].toLowerCase()] || fallbackDay || 'Mon';
  return DAYS_OF_WEEK.includes(fallbackDay) ? fallbackDay : 'Mon';
}

function detectQueryMealSlot(rawQueryLower) {
  if (/\b(breakfast|sokal|shokal|sokale|shokale|nasta)\b|সকাল|নাস্তা/i.test(rawQueryLower)) {
    return 'Breakfast';
  }
  if (/\b(snack|snacks|bikal|bikale|sondha|shondha)\b|বিকাল|বিকেল|সন্ধ্যা/i.test(rawQueryLower)) {
    return 'Snack';
  }
  if (/\b(dinner|raat|rat|raate|rate|supper)\b|রাত|ডিনার/i.test(rawQueryLower)) {
    return 'Dinner';
  }
  if (/\b(lunch|dupur|dupure)\b|দুপুর|লাঞ্চ/i.test(rawQueryLower)) {
    return 'Lunch';
  }
  const hr = new Date().getHours();
  if (hr < 11) return 'Breakfast';
  if (hr < 15) return 'Lunch';
  if (hr < 18) return 'Snack';
  return 'Dinner';
}

function buildLiveUserDocuments(state, rawQueryLower) {
  const rawDocs = [];
  const profile = state?.profile || {};
  const bio = profile.biometrics || {};
  const targets = state?.nutritionTargets || {};
  const today = getTodayISO();
  const allLogs = Array.isArray(state?.foodLogs) ? state.foodLogs : [];
  const todaySummary = summarizeDailyLogs(allLogs, today);
  const hydration = state?.hydration || { glasses: 0, goalGlasses: 8 };

  const targetKcal = targets.targetCalories || 2000;
  const targetProtein = targets.proteinG || 140;
  const remainingCalories = Math.max(0, targetKcal - todaySummary.calories);
  const remainingProtein = Math.max(0, targetProtein - todaySummary.proteinG);

  const conditions = (profile.healthConditions || []).join(', ') || 'None';
  const allergies = (profile.allergies || []).join(', ') || 'None';

  const slotSummaryLine = MEAL_SLOT_ORDER.map((slot) => {
    const b = computeMealSlotBudget(state, slot, today);
    return `${slot}(${b.sharePercent}%):~${b.effectiveKcal}kcal`;
  }).join(', ');

  // ID uses live:profile so ragChatbotService budget guard always preserves it
  rawDocs.push({
    id: 'live:profile',
    category: 'Live User Profile',
    title: `${profile.name || 'User'} Profile & Today`,
    allergens: [],
    content: [
      `User:${profile.name || 'Member'} | Goal:${bio.goal || 'recomp'} | ${bio.age || '-'}y ${bio.gender || '-'}, ${bio.heightCm || '-'}cm, ${bio.weightKg || '-'}kg, ${bio.activityLevel || '-'}`,
      `Conditions:${conditions} | Allergies:${allergies} | IllnessMode:${profile.illnessMode || 'none'}`,
      `Targets:${targetKcal}kcal (BMR:${targets.bmr || '-'}, TDEE:${targets.tdee || '-'}, BMI:${targets.bmi || '-'} ${targets.bmiCategory || ''}), P:${targetProtein}g C:${targets.carbsG || '-'}g F:${targets.fatG || '-'}g Fib:${targets.fiberG || '-'}g NaMax:${targets.sodiumMg || '-'}mg`,
      `Today(${today}): ${todaySummary.calories}kcal eaten, Left:${remainingCalories}kcal, P_left:${remainingProtein}g | Water:${hydration.glasses}/${hydration.goalGlasses} | RemainingSlotBudgets:[${slotSummaryLine}]`,
    ].join(' | '),
  });

  // Recent Food Logs (prioritize today's logs, max 8 compact entries)
  if (allLogs.length > 0) {
    const todayLogs = allLogs.filter((l) => l.dateISO === today);
    const otherLogs = allLogs.filter((l) => l.dateISO !== today);
    const selectedLogs = [...todayLogs, ...otherLogs].slice(0, 8);
    const logLines = selectedLogs
      .map(
        (l) =>
          `${l.dateISO === today ? 'Today' : l.dateISO} ${l.mealType}: ${l.name} (${l.calories}kcal P:${l.proteinG}g C:${l.carbsG}g F:${l.fatG}g)`
      )
      .join('; ');

    rawDocs.push({
      id: 'live:food_logs',
      category: 'Live Food Logs',
      title: 'Recent Logged Meals',
      allergens: [],
      content: `Recent Food Logs: ${logLines}`,
    });
  }

  // Split Meal Plan: focused selected/mentioned day + compact 7-day summary
  const planDays = state?.mealPlan?.days || {};
  const focusDay = detectMentionedDay(rawQueryLower, state?.selectedPlannerDay);
  const adaptedFor = state?.mealPlan?.adaptedForIllness || 'none';
  const fd = planDays[focusDay];

  if (fd) {
    const fmtMeal = (m) =>
      m ? `${m.name} (${m.calories || 0}kcal, P:${m.proteinG || 0}g C:${m.carbsG || 0}g F:${m.fatG || 0}g)` : '-';
    rawDocs.push({
      id: 'live:meal_plan_day',
      category: 'Live Meal Plan',
      title: `${focusDay} Meal Plan`,
      allergens: [],
      content: `${focusDay} Plan (Illness:${adaptedFor}): Breakfast=${fmtMeal(fd.breakfast)} | Lunch=${fmtMeal(fd.lunch)} | Snack=${fmtMeal(fd.snack)} | Dinner=${fmtMeal(fd.dinner)}`,
    });
  }

  const weekLines = DAYS_OF_WEEK.map((day) => {
    const d = planDays[day] || {};
    return `${day}: B=${d.breakfast?.name || '-'}(${d.breakfast?.calories || 0}), L=${d.lunch?.name || '-'}(${d.lunch?.calories || 0}), S=${d.snack?.name || '-'}(${d.snack?.calories || 0}), D=${d.dinner?.name || '-'}(${d.dinner?.calories || 0})`;
  }).join(' | ');

  rawDocs.push({
    id: 'live:meal_plan_week',
    category: 'Live Meal Plan',
    title: 'Weekly 7-Day Meal Plan',
    allergens: [],
    content: `Weekly Plan (Illness:${adaptedFor}): ${weekLines}`,
  });

  return rawDocs.map(indexDocument);
}

/**
 * Retrieves top-K grounded knowledge chunks using pre-indexed BM25 scoring + deduplication + allergy tagging
 */
export function retrieveRagContext(query, state, topK = 5) {
  const { docs: staticDocs, staticDf, staticTotalLen } = getStaticIndex();
  const rawQueryLower = String(query || '').toLowerCase().trim();
  const liveDocs = buildLiveUserDocuments(state, rawQueryLower);

  const queryTokens = tokenize(rawQueryLower);
  const uniqueQueryTokens = Array.from(new Set(queryTokens));
  const userAllergies = state?.profile?.allergies || [];

  // Compute live-doc DF delta only (fast: 3-4 docs)
  const liveDf = new Map();
  let liveTotalLen = 0;
  for (let i = 0; i < liveDocs.length; i += 1) {
    const doc = liveDocs[i];
    liveTotalLen += doc.tokenLen;
    doc.tfMap.forEach((_freq, tok) => {
      liveDf.set(tok, (liveDf.get(tok) || 0) + 1);
    });
  }

  const totalDocs = Math.max(1, staticDocs.length + liveDocs.length);
  const avgLen = Math.max(1, (staticTotalLen + liveTotalLen) / totalDocs);

  // Precompute IDF for query tokens only
  const queryIdf = new Map();
  for (let i = 0; i < uniqueQueryTokens.length; i += 1) {
    const qTok = uniqueQueryTokens[i];
    const docFreq = (staticDf.get(qTok) || 0) + (liveDf.get(qTok) || 0);
    if (docFreq > 0) {
      queryIdf.set(qTok, Math.log((totalDocs - docFreq + 0.5) / (docFreq + 0.5) + 1));
    }
  }

  const wantsPersonal =
    /\b(my|today|remaining|left|plan|log|logged|eaten|target|calorie|protein|water|bmi|amar|ajker|koto|khaisi|kheyechi)\b/i.test(
      rawQueryLower
    );
  const wantsWeekly = /\b(weekly|week|7[\s-]?day|full\s*plan|all\s*days|soptaho|পুরো\s*সপ্তাহ)\b/i.test(
    rawQueryLower
  );
  const wantsIllness =
    /\b(fever|cold|stomach|gastric|acidity|throat|fatigue|sick|ill|unwell|gentle|recovery|jor|sordi|pet|gola|klanto)\b|জ্বর|সর্দি|পেট|গলা/i.test(
      rawQueryLower
    );

  const scoreDoc = (doc) => {
    let score = 0;

    for (let i = 0; i < uniqueQueryTokens.length; i += 1) {
      const qTok = uniqueQueryTokens[i];
      const tf = doc.tfMap.get(qTok);
      if (tf) {
        const idf = queryIdf.get(qTok) || 0;
        const norm =
          (tf * (BM25_K1 + 1)) /
          (tf + BM25_K1 * (1 - BM25_B + (BM25_B * doc.tokenLen) / avgLen));
        score += idf * norm;
      }
    }

    // Exact title / dish name bonus
    if (rawQueryLower.length >= 3 && doc.titleLower.includes(rawQueryLower)) {
      score += 4.0;
    } else {
      for (let i = 0; i < uniqueQueryTokens.length; i += 1) {
        const qTok = uniqueQueryTokens[i];
        if (qTok.length >= 3 && doc.titleLower.includes(qTok)) {
          score += 1.2;
        }
      }
    }

    // Intent-aware boosts
    if (wantsPersonal && doc.id.startsWith('live:')) {
      score += doc.id === 'live:meal_plan_week' && !wantsWeekly ? 0.5 : 1.6;
    }
    if (wantsWeekly && doc.id === 'live:meal_plan_week') {
      score += 3.0;
    }
    if (wantsIllness && doc.id.startsWith('illness:')) {
      score += 1.5;
    }

    // Slight preference for rich Nutrition DB over Scanner Preset on ties
    if (doc.category === 'Nutrition DB' && score > 0) {
      score += 0.15;
    }

    const conflicts = findAllergyConflicts(doc.allergens || [], userAllergies);

    return {
      id: doc.id,
      category: doc.category,
      title: doc.title,
      foodKey: doc.foodKey,
      allergens: doc.allergens,
      content: doc.content,
      dedupeKey: doc.dedupeKey,
      score: Math.round(score * 100) / 100,
      allergyConflicts: conflicts,
    };
  };

  const allDocs = [...liveDocs, ...staticDocs];
  const scored = allDocs.map(scoreDoc);

  const userProfileChunk = scored.find((d) => d.id === 'live:profile') || null;

  // Sort & deduplicate near-identical food entries across DB/Catalog/Preset
  const candidates = scored
    .filter((d) => d.id !== 'live:profile' && d.score >= MIN_SCORE_THRESHOLD)
    .sort((a, b) => b.score - a.score);

  const rankedOthers = [];
  const seenDishKeys = new Set();
  for (let i = 0; i < candidates.length && rankedOthers.length < topK; i += 1) {
    const item = candidates[i];
    if (item.dedupeKey) {
      if (seenDishKeys.has(item.dedupeKey)) continue;
      seenDishKeys.add(item.dedupeKey);
    }
    rankedOthers.push(item);
  }

  // Minimal fallback only when no chunk met relevance threshold
  if (rankedOthers.length === 0) {
    const wantsAppHelp = /\b(help|feature|features|can\s*you\s*do|what\s*can|guide|app)\b/i.test(
      rawQueryLower
    );
    const fallbackId = wantsAppHelp ? 'system:capabilities' : 'live:meal_plan_day';
    const fallbackDoc = scored.find((d) => d.id === fallbackId);
    if (fallbackDoc) {
      rankedOthers.push({ ...fallbackDoc, score: 0.5 });
    }
  }

  const retrievedChunks = userProfileChunk ? [userProfileChunk, ...rankedOthers] : rankedOthers;

  // Inject personalized Smart Portion Advisor (in grams) calculation for matched dishes in the query
  const isComparisonQuery =
    /\b(vs|versus|compare|naki|konta|which\s+is\s+better)\b|নাকি|অথবা|তুলনা|কোনটা/i.test(
      rawQueryLower
    );

  const foodCandidates = candidates.filter((c) => c.foodKey && c.score >= 1.8);
  const inferBroadRole = (doc) => {
    const t = `${doc.titleLower} ${doc.foodKey || ''}`;
    if (/biryani|tehari|polao|khichuri/.test(t)) return 'one_pot';
    if (/rice|bhaat|bhat|ruti|roti|paratha|porotha|naan|bread|oats/.test(t)) return 'grain';
    if (/fish|rui|rohu|katla|ilish|hilsha|salmon|chingri|prawn|shutki/.test(t)) return 'fish';
    if (/chicken|murgi|beef|mutton|kalo_bhuna|meat/.test(t)) return 'meat';
    if (/egg|dim|omelette|doi|yogurt|milk|paneer/.test(t)) return 'egg_dairy';
    if (/shak|spinach|bhaji|korola|dharosh|dal|lentil|bhorta|salad|veg/.test(t)) return 'veg_dal';
    return `other_${doc.foodKey}`;
  };

  const selectedFoodDocs = [];
  const usedRoles = new Set();
  for (let i = 0; i < foodCandidates.length && selectedFoodDocs.length < 3; i += 1) {
    const cand = foodCandidates[i];
    if (isComparisonQuery) {
      selectedFoodDocs.push(cand);
    } else {
      const role = inferBroadRole(cand);
      if (usedRoles.has(role)) continue;
      usedRoles.add(role);
      selectedFoodDocs.push(cand);
    }
  }

  if (selectedFoodDocs.length > 0) {
    const inferredSlot = detectQueryMealSlot(rawQueryLower);
    const slotBudgetPreview = computeMealSlotBudget(state, inferredSlot);
    let perItemAdviceText = '';
    let headlineNote = '';

    if (isComparisonQuery || selectedFoodDocs.length === 1) {
      // Evaluate each candidate dish standalone against the meal slot budget
      const standaloneSummaries = selectedFoodDocs.map((doc, i) => {
        const singleItem = { ...resolveNutritionFromKey(doc.foodKey, 96), uid: `rag-single-${i}` };
        const singleEval = recommendMealPortions({
          items: [singleItem],
          mealSlot: inferredSlot,
          state,
        });
        headlineNote = singleEval.headlineNote;
        const it = singleEval.items[0];
        if (!it) return '';
        const recText =
          it.recommendedWeightG === 0
            ? `0g (AVOID — ${it.primaryReason})`
            : `If chosen for ${inferredSlot}: Recommended ~${it.recommendedWeightG}g (${it.recommendedNutrition.calories}kcal, P:${it.recommendedNutrition.proteinG}g C:${it.recommendedNutrition.carbsG}g F:${it.recommendedNutrition.fatG}g) vs standard ~${it.baseWeightG}g [${it.primaryReason}]`;
        const swapText = it.swap
          ? ` | HealthySwap: ${it.swap.name} (~${it.swap.recommendedWeightG}g, ${it.swap.calories}kcal)`
          : '';
        return `${it.name}: ${recText}${swapText}`;
      });
      perItemAdviceText = standaloneSummaries.filter(Boolean).join(' ; ');
    } else {
      // Multi-dish combined plate (e.g. "bhat ar rui mach") -> balance together across the slot budget
      const resolvedItems = selectedFoodDocs.map((doc, i) => ({
        ...resolveNutritionFromKey(doc.foodKey, 96),
        uid: `rag-plate-${i}`,
      }));
      const portionAdvice = recommendMealPortions({
        items: resolvedItems,
        mealSlot: inferredSlot,
        state,
      });
      headlineNote = portionAdvice.headlineNote;
      perItemAdviceText = portionAdvice.items
        .map((it) => {
          const recText =
            it.recommendedWeightG === 0
              ? `0g (AVOID — ${it.primaryReason})`
              : `Combined Plate Recommended ~${it.recommendedWeightG}g (${it.recommendedNutrition.calories}kcal, P:${it.recommendedNutrition.proteinG}g C:${it.recommendedNutrition.carbsG}g F:${it.recommendedNutrition.fatG}g) vs standard ~${it.baseWeightG}g [${it.primaryReason}]`;
          const swapText = it.swap
            ? ` | HealthySwap: ${it.swap.name} (~${it.swap.recommendedWeightG}g, ${it.swap.calories}kcal)`
            : '';
          return `${it.name}: ${recText}${swapText}`;
        })
        .join(' ; ');
    }

    if (perItemAdviceText) {
      retrievedChunks.splice(1, 0, {
        id: 'live:portion_advice',
        category: 'Smart Portion Advisor',
        title: `Personalized Portion (${inferredSlot} ~${slotBudgetPreview.effectiveKcal}kcal)`,
        allergens: [],
        allergyConflicts: [],
        score: 9.5,
        content: `${headlineNote} | ${perItemAdviceText}`,
      });
    }
  }

  const contextText = retrievedChunks
    .map((chunk, idx) => {
      const warning =
        chunk.allergyConflicts.length > 0
          ? ` [ALLERGY WARNING: contains ${chunk.allergyConflicts.join(', ')}]`
          : '';
      return `[S${idx + 1} | ${chunk.category} | ${chunk.title}]${warning}\n${chunk.content}`;
    })
    .join('\n\n');

  const sources = retrievedChunks.map((chunk, idx) => ({
    ref: `S${idx + 1}`,
    id: chunk.id,
    title: chunk.title,
    category: chunk.category,
    score: chunk.score,
    hasAllergyConflict: chunk.allergyConflicts.length > 0,
  }));

  return {
    userProfileChunk,
    retrievedChunks,
    contextText,
    sources,
  };
}
