// src/services/ragChatbotService.js
// Agentic RAG Copilot: Groq Llama-3.3-70B Primary + Gemini Backup + Phonetic Banglish RAG
// Replies in clean বাংলা হরফ for Bangla/Banglish queries and English for English queries.

import { DAYS_OF_WEEK, ILLNESS_OPTIONS, MEAL_CATALOG } from '../data/catalog.js';
import { YOLO_NUTRITION_DB } from '../data/yoloFoodCatalog.js';
import { RAG_FOOD_ITEMS, searchRagFoodItems } from '../data/ragFoodRecipeKb.js';
import { findAllergyConflicts, getTodayISO, summarizeDailyLogs } from '../utils/nutrition.js';
import { extractBaseWeightG } from '../utils/portionAdvisor.js';
import { retrieveRagContext } from './ragKnowledgeBase.js';
import { exportNutriSensePDF, getPdfReportLabel } from './pdfExportService.js';
import { showToast } from '../components/toast.js';

export const ASSISTANT_QUICK_REPLIES = [
  'Amar diabetes ase, dupure bhat ar rui mach koto gram khabo?',
  'Ami 2 glass pani khaisi ar ajker baki calorie koto?',
  'Amar jor asche, recovery mode on kore meal plan dekhao',
  'Kacchi biriyani naki khichuri — weight loss er jonno konta valo?',
  'Download my weekly meal plan as PDF',
  'Log 1 plate Rui Fish Curry for lunch',
];

const VALID_VIEWS = new Set(['home', 'calculator', 'planner', 'scanner', 'myfoods']);
const VALID_ILLNESSES = new Set(['none', 'fever', 'cold', 'stomach', 'sore_throat', 'fatigue']);
const VALID_SLOTS = new Set(['breakfast', 'lunch', 'snack', 'dinner']);
const VALID_REPORTS = new Set(['meal_plan', 'food_logs', 'nutrition_profile', 'full_report']);

const API_TIMEOUT_MS = 25000;
const GROQ_DEV_BASE = 'https://api.groq.com/openai/v1';
const GROQ_DEV_ENDPOINT = `${GROQ_DEV_BASE}/chat/completions`;
const GROQ_DEV_MODELS_ENDPOINT = `${GROQ_DEV_BASE}/models`;

const RETIRED_GROQ_MODELS = new Set([
  'llama3-8b-8192',
  'llama3-70b-8192',
  'mixtral-8x7b-32768',
  'gemma-7b-it',
  'gemma2-9b-it',
  'llama-3.2-1b-preview',
  'llama-3.2-3b-preview',
  'llama-3.2-11b-vision-preview',
  'llama-3.2-90b-vision-preview',
  'llama-3.3-70b-specdec',
  'deepseek-r1-distill-llama-70b',
]);

const DEFAULT_GROQ_PRODUCTION_CANDIDATES = [
  'openai/gpt-oss-120b',
  'qwen/qwen3.8-27b',
  'openai/gpt-oss-20b',
];

let devGroqCachedModels = null;
let devGroqCachedAt = 0;

const COMPACT_ACTION_SCHEMA = `AVAILABLE APP ACTIONS (emit in "actions" array ONLY when user explicitly commands an app update; for questions/advice return []):
- {"type":"navigate","view":"home"|"calculator"|"planner"|"scanner"|"myfoods"}
- {"type":"set_theme","theme":"dark"|"light"|"toggle"}
- {"type":"set_illness_mode","illnessMode":"none"|"fever"|"cold"|"stomach"|"sore_throat"|"fatigue"}
- {"type":"regenerate_meal_plan"}
- {"type":"regenerate_day_plan","day":"Mon".."Sun"}
- {"type":"swap_meal","day":"Mon".."Sun","slot":"breakfast"|"lunch"|"snack"|"dinner"}
- {"type":"log_water","glasses":1..8,"reset":false}
- {"type":"log_food","foodName":"exact dish name","mealType":"Breakfast"|"Lunch"|"Snack"|"Dinner","grams":optional_number}
- {"type":"open_notifications"} | {"type":"mark_notifications_read"}
- {"type":"open_weekly_nutricard"}
- {"type":"export_pdf","reportType":"meal_plan"|"food_logs"|"nutrition_profile"|"full_report"}`;

const BANGLISH_WORD_REGEX =
  /\b(ami|amar|amr|amake|amader|tumi|tomar|tmr|apni|apnar|apnr|bhai|vai|bon|ki|keno|kivabe|kibhabe|kamne|kemne|koto|kototuku|kokhon|kon|konta|kothay|khabo|khawa|khaia|khaya|khabar|khaisi|khaichi|kheyechi|khelam|khailam|khele|khai|uchit|ucit|valo|bhalo|tik|thik|kharap|kom|beshi|komano|komate|barano|barate|baki|ase|ache|nai|nei|hobe|hoba|hoy|hoise|hoyeche|korbo|koro|korun|korte|dao|daw|din|dekhao|jao|niye|bolo|bolun|sokal|shokal|sokale|shokale|nasta|dupur|dupure|bikal|bikale|raat|rat|rata|rater|raatre|raate|rate|aj|ajke|ajker|kal|kalker|pani|jol|bhat|vaat|vat|bhaat|mach|mas|maach|murgi|murgir|goru|gorur|mangsho|mangso|dim|dimer|dal|daal|ruti|porota|biriyani|khichuri|shak|sak|sobji|shobji|bhorta|vorta|jor|sordi|thanda|pet|gastric|gola|klanto|durbol|ojon|rog|peshar|presar|diabetis|naki|ebong|kintu|tahole|taile|jodi|ektu|ekta|duita|tinta|calori|kalori|poriman)\b/i;

const BANGLA_DIGIT_MAP = {
  '০': '0',
  '১': '1',
  '২': '2',
  '৩': '3',
  '৪': '4',
  '৫': '5',
  '৬': '6',
  '৭': '7',
  '৮': '8',
  '৯': '9',
};

const NUMBER_WORD_MAP = {
  ek: '1',
  ekta: '1',
  'এক': '1',
  'একটা': '1',
  dui: '2',
  duita: '2',
  'দুই': '2',
  'দুইটা': '2',
  'দুটা': '2',
  tin: '3',
  tinta: '3',
  'তিন': '3',
  'তিনটা': '3',
  char: '4',
  charta: '4',
  'চার': '4',
  pach: '5',
  'পাঁচ': '5',
  choy: '6',
  'ছয়': '6',
  'ছয়': '6',
  sat: '7',
  'সাত': '7',
  at: '8',
  aat: '8',
  'আট': '8',
};

function cleanEnv(val) {
  return String(val || '')
    .trim()
    .replace(/^['"]+|['"]+$/g, '')
    .trim();
}

function normalizeBanglaNumbers(input) {
  let s = String(input || '').replace(/[০-৯]/g, (d) => BANGLA_DIGIT_MAP[d] || d);
  Object.entries(NUMBER_WORD_MAP).forEach(([word, num]) => {
    const rx = new RegExp(`(^|\\s)${word}(?=\\s|$)`, 'gi');
    s = s.replace(rx, `$1${num}`);
  });
  return s;
}

function normalizeDay(input, fallbackDay = 'Mon') {
  const raw = String(input || '').trim().toLowerCase();
  const map = {
    mon: 'Mon', monday: 'Mon', sombar: 'Mon', shombar: 'Mon', 'সোমবার': 'Mon',
    tue: 'Tue', tuesday: 'Tue', mongolbar: 'Tue', 'মঙ্গলবার': 'Tue',
    wed: 'Wed', wednesday: 'Wed', budhbar: 'Wed', 'বুধবার': 'Wed',
    thu: 'Thu', thursday: 'Thu', brihospotibar: 'Thu', 'বৃহস্পতিবার': 'Thu',
    fri: 'Fri', friday: 'Fri', sukrobar: 'Fri', shukrobar: 'Fri', 'শুক্রবার': 'Fri',
    sat: 'Sat', saturday: 'Sat', sonibar: 'Sat', shonibar: 'Sat', 'শনিবার': 'Sat',
    sun: 'Sun', sunday: 'Sun', robibar: 'Sun', 'রবিবার': 'Sun',
  };
  return map[raw] || (DAYS_OF_WEEK.includes(fallbackDay) ? fallbackDay : 'Mon');
}

export function detectLanguageStyle(text) {
  const s = String(text || '');
  if (/[\u0980-\u09FF]/.test(s)) return 'bn';
  if (BANGLISH_WORD_REGEX.test(s)) return 'banglish';
  return 'en';
}

export function wantsBanglaScriptReply(text, preferredLanguage = 'auto') {
  if (String(preferredLanguage || '').trim().toLowerCase().startsWith('bn')) {
    return true;
  }
  const style = detectLanguageStyle(text);
  return style === 'bn' || style === 'banglish';
}

function phoneticKey(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/bh/g, 'b')
    .replace(/v/g, 'b')
    .replace(/chh/g, 's')
    .replace(/ch/g, 's')
    .replace(/sh/g, 's')
    .replace(/kh/g, 'k')
    .replace(/gh/g, 'g')
    .replace(/th/g, 't')
    .replace(/dh/g, 'd')
    .replace(/aa/g, 'a')
    .replace(/ee/g, 'i')
    .replace(/oo/g, 'u')
    .replace(/iy/g, 'i')
    .replace(/(.)\1+/g, '$1')
    .trim();
}

const BANGLISH_DISH_ALIASES = {
  bhat: 'plain_rice',
  vaat: 'plain_rice',
  vat: 'plain_rice',
  bhaat: 'plain_rice',
  'ভাত': 'plain_rice',
  'সাদা ভাত': 'plain_rice',
  'রুই মাছ': 'rohu_fish_curry',
  'রুই': 'rohu_fish_curry',
  'rui mach': 'rohu_fish_curry',
  'rui mas': 'rohu_fish_curry',
  'machher jhol': 'rohu_fish_curry',
  'maser jhol': 'rohu_fish_curry',
  'ইলিশ': 'ilish_bhuna',
  ilish: 'ilish_bhuna',
  'কাচ্চি': 'kacchi_biryani',
  kacchi: 'kacchi_biryani',
  'kacchi biriyani': 'kacchi_biryani',
  'চিকেন বিরিয়ানি': 'chicken_biryani',
  'chicken biriyani': 'chicken_biryani',
  'খিচুড়ি': 'bhuna_khichuri',
  'খিচুড়ি': 'bhuna_khichuri',
  khichuri: 'bhuna_khichuri',
  'মুরগি': 'murgi_bhuna',
  'মুরগির মাংস': 'murgi_bhuna',
  'murgi': 'murgi_bhuna',
  'murgir mangsho': 'murgi_bhuna',
  'ডিম': 'egg_curry',
  'ডিমের তরকারি': 'egg_curry',
  'dim': 'egg_curry',
  'লাল শাক': 'lal_shak',
  'lal shak': 'lal_shak',
  'টক দই': 'tok_doi',
  'tok doi': 'tok_doi',
};

function findFoodInDatabases(foodQuery) {
  const q = String(foodQuery || '').toLowerCase().trim();
  if (!q) return null;

  const aliasKey = BANGLISH_DISH_ALIASES[q];
  if (aliasKey) {
    if (YOLO_NUTRITION_DB[aliasKey]) return YOLO_NUTRITION_DB[aliasKey];
    const ragAlias = RAG_FOOD_ITEMS.find((f) => f.id === aliasKey);
    if (ragAlias) {
      return { ...ragAlias, key: ragAlias.id, portion: '1 standard serving (220g)' };
    }
  }

  for (const [phrase, mappedKey] of Object.entries(BANGLISH_DISH_ALIASES)) {
    if (phrase.length >= 3 && q.includes(phrase)) {
      if (YOLO_NUTRITION_DB[mappedKey]) return YOLO_NUTRITION_DB[mappedKey];
      const ragHit = RAG_FOOD_ITEMS.find((f) => f.id === mappedKey);
      if (ragHit) {
        return { ...ragHit, key: ragHit.id, portion: '1 standard serving (220g)' };
      }
    }
  }

  const exactRag = RAG_FOOD_ITEMS.find(
    (f) => f.id === q || (f.aliases || []).some((a) => a.toLowerCase() === q)
  );
  if (exactRag) {
    return {
      ...exactRag,
      key: exactRag.id,
      portion: '1 standard serving (220g)',
    };
  }

  if (YOLO_NUTRITION_DB[q]) return YOLO_NUTRITION_DB[q];

  const ragHits = searchRagFoodItems(q, 'all', 1);
  if (ragHits.length > 0) {
    return {
      ...ragHits[0],
      key: ragHits[0].id,
      portion: '1 standard serving (220g)',
    };
  }

  const yoloList = Object.values(YOLO_NUTRITION_DB);
  const yoloMatch =
    yoloList.find((item) => item.key.replace(/_/g, ' ') === q) ||
    yoloList.find((item) => item.name.toLowerCase().includes(q)) ||
    yoloList.find((item) => q.includes(item.key.replace(/_/g, ' ')));
  if (yoloMatch) return yoloMatch;

  const catalogItems = Object.values(MEAL_CATALOG).flat();
  const catMatch =
    catalogItems.find((m) => m.name.toLowerCase().includes(q)) ||
    catalogItems.find((m) => q.includes(m.name.toLowerCase()));
  if (catMatch) return catMatch;

  const qPh = phoneticKey(q);
  const tokens = q.split(/\s+/).filter((w) => w.length >= 3);
  if (tokens.length > 0) {
    let best = null;
    let bestHits = 0;
    [...yoloList, ...catalogItems, ...RAG_FOOD_ITEMS].forEach((item) => {
      const hay = `${item.name} ${item.key || item.id || ''} ${(item.aliases || []).join(' ')}`.toLowerCase();
      const hayPh = phoneticKey(hay);
      const hits = tokens.filter((t) => hay.includes(t) || hayPh.includes(phoneticKey(t))).length;
      if (hits > bestHits || (qPh.length >= 4 && hayPh.includes(qPh) && hits >= bestHits)) {
        bestHits = Math.max(hits, 1);
        best = item.id && !item.portion ? { ...item, key: item.id, portion: '1 standard serving (220g)' } : item;
      }
    });
    if (best && bestHits >= 1) return best;
  }

  return null;
}

function inferMealSlotFromText(q, fallback = 'Lunch') {
  if (/\b(breakfast|sokal|shokal|sokale|shokale|nasta)\b|সকাল|নাস্তা/i.test(q)) return 'Breakfast';
  if (/\b(lunch|dupur|dupure)\b|দুপুর|লাঞ্চ/i.test(q)) return 'Lunch';
  if (/\b(snack|snacks|bikal|bikale|sondha)\b|বিকাল|বিকেল|সন্ধ্যা/i.test(q)) return 'Snack';
  if (/\b(dinner|raat|rat|rata|rater|raatre|raate|rate)\b|রাত|ডিনার/i.test(q)) return 'Dinner';
  return fallback;
}

export function detectDeterministicActions(userMessage, state) {
  const normalizedInput = normalizeBanglaNumbers(userMessage);
  const q = normalizedInput.toLowerCase();
  const actions = [];

  const isHypotheticalOrAdviceQuestion =
    /\b(should i|can i|could i|would it|is it safe|is it ok|what if|khele ki|khawa ki|khabo naki|koto gram|kototuku|koto calorie|koto calori|uchit|ucit|valo hobe|bhalo hobe|thik hobe|somossa|naki)\b|কত\s*গ্রাম|খাওয়া\s*উচিত|খাওয়া\s*উচিত|খেলে\s*কি|ভালো\s*হবে/i.test(
      q
    );

  // 0. Weekly NutriCard Studio (English + Banglish + Bangla)
  const wantsWeeklyNutriCard =
    /\b(weekly\s*nutri\s*card|nutri\s*card|weekly\s*(?:summary\s*|nutrition\s*|story\s*|share\s*)?card|wrapped\s*card|share\s*my\s*week|saptahik\s*card|weekly\s*card)\b|সাপ্তাহিক\s*(?:নিউট্রিকার্ড|নিউট্রি\s*কার্ড|কার্ড)|উইকলি\s*(?:নিউট্রিকার্ড|কার্ড)|নিউট্রিকার্ড/i.test(
      q
    );
  if (wantsWeeklyNutriCard) {
    actions.push({ type: 'open_weekly_nutricard' });
  }

  // 1. PDF Export (English + Banglish + Bangla)
  if (!wantsWeeklyNutriCard && /\b(pdf|download|export|print)\b|পিডিএফ|ডাউনলোড|প্রিন্ট/i.test(q)) {
    const wantsMealPlan = /\b(meal\s*plan|weekly|diet\s*plan|routine)\b|মিল\s*প্ল্যান|রুটিন/i.test(q);
    const wantsFoodLogs = /\b(food\s*log|history|intake|eaten|logged)\b|ফুড\s*লগ|হিস্ট্রি/i.test(q);
    const wantsProfile = /\b(profile|target|bmi|macro|biometric)\b|প্রোফাইল/i.test(q);
    const wantsFull = /\b(full|complete|everything|all)\b|সম্পূর্ণ|সব/i.test(q);

    let reportType = 'full_report';
    if (wantsMealPlan && !wantsFoodLogs && !wantsProfile && !wantsFull) {
      reportType = 'meal_plan';
    } else if (wantsFoodLogs && !wantsMealPlan && !wantsProfile && !wantsFull) {
      reportType = 'food_logs';
    } else if (wantsProfile && !wantsMealPlan && !wantsFoodLogs && !wantsFull) {
      reportType = 'nutrition_profile';
    }
    actions.push({ type: 'export_pdf', reportType });
  }

  // 2. Theme Switching
  if (/\b(dark\s*mode|dark\s*theme)\b|ডার্ক\s*মোড/i.test(q)) {
    actions.push({ type: 'set_theme', theme: 'dark' });
  } else if (/\b(light\s*mode|light\s*theme)\b|লাইট\s*মোড/i.test(q)) {
    actions.push({ type: 'set_theme', theme: 'light' });
  } else if (/\b(toggle\s*theme|switch\s*theme|change\s*theme|theme\s*change)\b|থিম\s*বদলাও/i.test(q)) {
    actions.push({ type: 'set_theme', theme: 'toggle' });
  }

  // 3. Illness / Recovery Mode
  const wantsIllnessChange =
    /\b(mode|activate|set|switch|turn\s*on|have|feeling|sick|ill|unwell|recover|recovering|recovery|amar|ache|ase|asche|hoyeche|hoise|lagche)\b|আমার|আসছে|হয়েছে|হয়েছে|মনে হচ্ছে|চালু/i.test(
      q
    );
  if (wantsIllnessChange && !isHypotheticalOrAdviceQuestion) {
    if (/\b(normal\s*mode|feeling\s*great|reset\s*illness|turn\s*off\s*recovery|disable\s*recovery|healthy\s*mode|normal\s*koro)\b|সুস্থ/i.test(q)) {
      actions.push({ type: 'set_illness_mode', illnessMode: 'none' });
    } else if (/\b(fever|jor)\b|জ্বর/i.test(q)) {
      actions.push({ type: 'set_illness_mode', illnessMode: 'fever' });
    } else if (/\b(cold|congestion|sordi|thanda)\b|সর্দি|ঠান্ডা/i.test(q)) {
      actions.push({ type: 'set_illness_mode', illnessMode: 'cold' });
    } else if (/\b(stomach|upset|gastric|acidity|diarrhea|pet\s*kharap)\b|পেট\s*খারাপ|গ্যাস্ট্রিক/i.test(q)) {
      actions.push({ type: 'set_illness_mode', illnessMode: 'stomach' });
    } else if (/\b(sore\s*throat|throat|gola\s*byatha|gola\s*betha)\b|গলা\s*ব্যথা/i.test(q)) {
      actions.push({ type: 'set_illness_mode', illnessMode: 'sore_throat' });
    } else if (/\b(fatigue|tired|exhausted|weak|klanto|durbol)\b|ক্লান্ত|দুর্বল/i.test(q)) {
      actions.push({ type: 'set_illness_mode', illnessMode: 'fatigue' });
    } else if (/\b(unwell|sick|ill|recovery\s*(?:meal\s*)?mode)\b|অসুস্থ|রিকভারি\s*মোড/i.test(q)) {
      actions.push({ type: 'set_illness_mode', illnessMode: 'fever' });
    }
  }

  // 4. Water Logging (Supports BOTH English SVO & Bangla/Banglish SOV word orders!)
  const isHypotheticalWater = /\b(should i|uchit|ucit|koto\s*glass\s*pani\s*khabo)\b|খাওয়া\s*উচিত/i.test(q);
  if (!isHypotheticalWater) {
    const waterVerbFirst = q.match(
      /(?:log|add|drank|drink|khaisi|khaichi|kheyechi|khelam)\s+(\d+)?\s*(?:glass|glasses|cup|cups|গ্লাস)?\s*(?:of\s+)?(?:water|pani|jol|পানি|জল)/i
    );
    const waterNounFirst = q.match(
      /(?:(\d+)\s*)?(?:glass|glasses|cup|cups|গ্লাস)\s*(?:of\s+)?(?:water|pani|jol|পানি|জল)\s*(?:khaisi|khaichi|kheyechi|khelam|khailam|add|log|অ্যাড|লগ|খাইছি|খেয়েছি|খেয়েছি|খেলাম)/i
    );
    const waterPostQty = q.match(
      /(?:water|pani|jol|পানি|জল)\s*(?:khaisi|khaichi|kheyechi|khelam|khailam|add|log|খাইছি|খেয়েছি|খেয়েছি|খেলাম)\s*(\d+)?\s*(?:glass|glasses|গ্লাস)?/i
    );

    const matchedWater = waterNounFirst || waterVerbFirst || waterPostQty;
    if (matchedWater) {
      const qty = Math.max(1, Math.min(8, Number(matchedWater[1]) || 1));
      actions.push({ type: 'log_water', glasses: qty });
    } else if (/\b(reset\s*water|clear\s*water|pani\s*reset)\b/i.test(q)) {
      actions.push({ type: 'log_water', reset: true });
    }
  }

  // 5. Meal Plan Regenerate / Swap
  if (/\b(regenerate|refresh|new)\b.*\b(weekly|week|full)\b.*\b(meal|plan)\b|সাপ্তাহিক.*প্ল্যান.*নতুন/i.test(q)) {
    actions.push({ type: 'regenerate_meal_plan' });
  } else if (
    /\b(regenerate|refresh|change|bodlao|notun)\b.*\b(today|mon|tue|wed|thu|fri|sat|sun|day|meal\s*plan|plan)\b|মিল\s*প্ল্যান.*বদলাও/i.test(
      q
    ) &&
    !/\b(recovery|fever|jor|cold|sordi)\b/i.test(q)
  ) {
    const dayMatch = q.match(
      /\b(mon|monday|tue|tuesday|wed|wednesday|thu|thursday|fri|friday|sat|saturday|sun|sunday|sombar|mongolbar|budhbar|brihospotibar|sukrobar|sonibar|robibar)\b/i
    );
    const targetDay = dayMatch
      ? normalizeDay(dayMatch[1], state?.selectedPlannerDay)
      : state?.selectedPlannerDay || 'Mon';
    actions.push({ type: 'regenerate_day_plan', day: targetDay });
  } else if (/\b(swap|replace|bodlao)\b.*\b(breakfast|lunch|snack|dinner|nasta|dupur|raat)\b/i.test(q)) {
    const slot = inferMealSlotFromText(q, 'Lunch').toLowerCase();
    const dayMatch = q.match(
      /\b(mon|monday|tue|tuesday|wed|wednesday|thu|thursday|fri|friday|sat|saturday|sun|sunday)\b/i
    );
    actions.push({
      type: 'swap_meal',
      day: dayMatch ? normalizeDay(dayMatch[1], state?.selectedPlannerDay) : state?.selectedPlannerDay || 'Mon',
      slot,
    });
  }

  // 6. Food Logging (English + Banglish + Bangla, with optional gram extraction)
  const explicitFoodLogIntent =
    /\b(log|add|record|track)\b|লগ\s*কর|অ্যাড\s*কর/i.test(q) ||
    /\b(khaisi|khaichi|kheyechi|khelam)\b.*\b(log|add|track|hisabe|rakho)\b/i.test(q);

  if (
    explicitFoodLogIntent &&
    !/\b(water|pani|jol|pdf|food\s*log)\b|পানি|জল|পিডিএফ/i.test(q) &&
    !isHypotheticalOrAdviceQuestion &&
    !/[?؟]/.test(q)
  ) {
    const gramMatch = q.match(/(\d+)\s*(?:g|gm|gram|grams|গ্রাম)\b/i);
    const customGrams = gramMatch ? Math.max(15, Math.min(900, Number(gramMatch[1]))) : null;
    const inferredSlot = inferMealSlotFromText(q, '');

    const cleanedFoodPhrase = q
      .replace(/(\d+)\s*(?:g|gm|gram|grams|গ্রাম)\b/gi, ' ')
      .replace(
        /\b(please|can you|log|add|record|track|koro|korun|dao|daw|ami|amar|ajke|me|my|for|as|to|e|te|1|2|plate|bowl|cup|piece|pieces|serving|of|breakfast|lunch|snack|dinner|sokal|shokal|sokale|nasta|dupur|dupure|bikal|bikale|raat|rate|food|khaisi|khaichi|kheyechi|khelam)\b|লগ|অ্যাড|করো|করুন|প্লেট|বাটি/gi,
        ' '
      )
      .replace(/\s+/g, ' ')
      .trim();

    const matchedFood = findFoodInDatabases(cleanedFoodPhrase);
    if (matchedFood) {
      actions.push({
        type: 'log_food',
        foodName: matchedFood.name,
        foodKey: matchedFood.key || null,
        mealType: inferredSlot || matchedFood.mealType || 'Lunch',
        grams: customGrams,
      });
    }
  }

  // 7. View Navigation (English + Banglish + Bangla)
  if (
    /\b(open|go\s*to|show|navigate|switch\s*to|dekhao|jao|niye\s*jao|kholo)\b|দেখাও|যাও|খোলো/i.test(
      q
    )
  ) {
    if (/\b(planner|meal\s*plan)\b|মিল\s*প্ল্যান|প্ল্যানার/i.test(q) && !/\b(pdf|download|export)\b|পিডিএফ/i.test(q)) {
      actions.push({ type: 'navigate', view: 'planner' });
    } else if (/\b(scanner|photo\s*scan|camera)\b|স্ক্যানার|ক্যামেরা/i.test(q)) {
      actions.push({ type: 'navigate', view: 'scanner' });
    } else if (/\b(calculator|bmi|targets)\b|ক্যালকুলেটর/i.test(q) && !/\b(pdf|download|export)\b/i.test(q)) {
      actions.push({ type: 'navigate', view: 'calculator' });
    } else if (/\b(my\s*foods|myfoods|food\s*history|logs)\b|মাই\s*ফুড/i.test(q) && !/\b(pdf|download|export)\b/i.test(q)) {
      actions.push({ type: 'navigate', view: 'myfoods' });
    } else if (/\b(home|dashboard)\b|হোম|ড্যাশবোর্ড/i.test(q)) {
      actions.push({ type: 'navigate', view: 'home' });
    } else if (/\b(notifications|reminders)\b|নোটিফিকেশন/i.test(q)) {
      actions.push({ type: 'open_notifications' });
    }
  }

  return actions;
}

function getActionSignature(act) {
  if (!act || !act.type) return '';
  switch (act.type) {
    case 'navigate':
      return `navigate:${String(act.view || '').toLowerCase()}`;
    case 'set_theme':
      return `set_theme:${String(act.theme || 'toggle').toLowerCase()}`;
    case 'set_illness_mode':
      return `set_illness_mode:${String(act.illnessMode || 'none').toLowerCase()}`;
    case 'regenerate_meal_plan':
    case 'open_notifications':
    case 'mark_notifications_read':
    case 'open_weekly_nutricard':
      return act.type;
    case 'regenerate_day_plan':
      return `regenerate_day_plan:${normalizeDay(act.day)}`;
    case 'swap_meal':
      return `swap_meal:${normalizeDay(act.day)}:${String(act.slot || '').toLowerCase()}`;
    case 'log_water':
      return act.reset
        ? 'log_water:reset'
        : `log_water:${Math.max(1, Math.min(8, Number(act.glasses) || 1))}`;
    case 'log_food':
      return `log_food:${String(act.foodKey || act.foodName || '').toLowerCase().trim()}:${String(act.mealType || '').toLowerCase()}`;
    case 'export_pdf':
      return `export_pdf:${String(act.reportType || 'full_report').toLowerCase()}`;
    default:
      return JSON.stringify(act);
  }
}

async function executeSystemActions(rawActions = [], storeInstance) {
  const executed = [];
  let pdfAction = null;
  const seen = new Set();

  for (const act of rawActions) {
    if (!act || !act.type) continue;
    const sig = getActionSignature(act);
    if (!sig || seen.has(sig)) continue;
    seen.add(sig);

    const state = storeInstance.getState();

    switch (act.type) {
      case 'navigate': {
        const view = String(act.view || '').toLowerCase();
        if (VALID_VIEWS.has(view)) {
          await storeInstance.setView(view);
          executed.push(`Navigated to ${view.charAt(0).toUpperCase() + view.slice(1)}`);
        }
        break;
      }

      case 'set_theme': {
        const desired = String(act.theme || 'toggle').toLowerCase();
        if (
          desired === 'toggle' ||
          (desired === 'dark' && state.theme !== 'dark') ||
          (desired === 'light' && state.theme !== 'light')
        ) {
          storeInstance.toggleTheme();
          const nextTheme = storeInstance.getState().theme;
          executed.push(`Switched theme to ${nextTheme} mode`);
          showToast(`Theme switched to ${nextTheme} mode`);
        }
        break;
      }

      case 'set_illness_mode': {
        const mode = String(act.illnessMode || 'none').toLowerCase();
        if (VALID_ILLNESSES.has(mode)) {
          await storeInstance.setIllnessMode(mode);
          const info = ILLNESS_OPTIONS.find((i) => i.id === mode);
          executed.push(`Recovery Mode → ${info?.label || mode}`);
          showToast(`Meal plan adapted: ${info?.label || mode}`);
        }
        break;
      }

      case 'regenerate_meal_plan': {
        await storeInstance.generateMealPlan();
        executed.push('Regenerated 7-day weekly meal plan');
        showToast('Weekly meal plan regenerated');
        break;
      }

      case 'regenerate_day_plan': {
        const day = normalizeDay(act.day, state.selectedPlannerDay);
        await storeInstance.regenerateDay(day);
        storeInstance.setSelectedPlannerDay(day);
        executed.push(`Regenerated ${day} meal plan`);
        showToast(`Refreshed meals for ${day}`);
        break;
      }

      case 'swap_meal': {
        const day = normalizeDay(act.day, state.selectedPlannerDay);
        const slot = String(act.slot || '').toLowerCase();
        if (VALID_SLOTS.has(slot)) {
          const nextMeal = storeInstance.swapMeal(day, slot);
          storeInstance.setSelectedPlannerDay(day);
          executed.push(`Swapped ${day} ${slot} → ${nextMeal?.name || 'new dish'}`);
          showToast(`Swapped ${day} ${slot}`);
        }
        break;
      }

      case 'log_water': {
        if (act.reset) {
          storeInstance.resetWaterTracker();
          executed.push('Reset daily water tracker');
        } else {
          const delta = Math.max(1, Math.min(8, Number(act.glasses) || 1));
          storeInstance.addWaterGlass(delta);
          const h = storeInstance.getState().hydration;
          executed.push(`Logged +${delta} glass${delta > 1 ? 'es' : ''} water (${h.glasses}/${h.goalGlasses})`);
          showToast(`Hydration updated: ${h.glasses}/${h.goalGlasses} glasses`);
        }
        break;
      }

      case 'log_food': {
        const dbMatch = findFoodInDatabases(act.foodKey || act.foodName);
        if (dbMatch) {
          const allergies = state?.profile?.allergies || [];
          const conflicts = findAllergyConflicts(dbMatch.allergens || [], allergies);
          const baseG = extractBaseWeightG(dbMatch);
          const reqG = Number(act.grams) > 0 ? Math.round(Number(act.grams)) : null;
          const mult = reqG ? reqG / Math.max(1, baseG) : 1;
          const finalCalories = Math.round((Number(dbMatch.calories) || 0) * mult);

          const logged = await storeInstance.addFoodLog({
            name: dbMatch.name,
            mealType: act.mealType || dbMatch.mealType || 'Lunch',
            calories: finalCalories,
            proteinG: Math.round((Number(dbMatch.proteinG) || 0) * mult),
            carbsG: Math.round((Number(dbMatch.carbsG) || 0) * mult),
            fatG: Math.round((Number(dbMatch.fatG) || 0) * mult),
            fiberG: Math.round((Number(dbMatch.fiberG) || 0) * mult),
            portion: reqG ? `~${reqG}g` : dbMatch.portion || '1 serving',
            image: dbMatch.image,
            allergens: dbMatch.allergens || [],
            source: 'AI Copilot',
          });
          if (logged) {
            const warnText = conflicts.length > 0 ? ` (Allergy alert: ${conflicts.join(', ')})` : '';
            executed.push(`Logged ${dbMatch.name}${reqG ? ` (~${reqG}g)` : ''} (+${finalCalories} kcal)${warnText}`);
            showToast(`Logged ${dbMatch.name}`);
          }
        }
        break;
      }

      case 'open_notifications': {
        storeInstance.setUI({ notificationsOpen: true });
        executed.push('Opened Notifications & Reminders drawer');
        break;
      }

      case 'mark_notifications_read': {
        storeInstance.markAllNotificationsRead();
        executed.push('Marked all notifications as read');
        break;
      }

      case 'open_weekly_nutricard': {
        storeInstance.setUI({
          weeklyCardModalOpen: true,
          chatFullPage: false,
          chatDrawerOpen: false,
        });
        executed.push('Opened Weekly NutriCard Studio');
        showToast('Opened Weekly NutriCard Studio');
        break;
      }

      case 'export_pdf': {
        const reportType = VALID_REPORTS.has(act.reportType) ? act.reportType : 'full_report';
        const res = exportNutriSensePDF(reportType, storeInstance.getState());
        pdfAction = {
          reportType,
          title: getPdfReportLabel(reportType),
        };
        if (res.ok) {
          executed.push(`Exported PDF: ${res.title}`);
          showToast(`Opening PDF print/save for ${res.title}`);
        }
        break;
      }

      default:
        break;
    }
  }

  return { executed, pdfAction };
}

function getQueryPlan(userMessage, deterministicActions) {
  const q = String(userMessage || '').trim();
  const lower = normalizeBanglaNumbers(q).toLowerCase();

  const isGreeting =
    /^(hi|hello|hey|hlw|assalamu\s?alaikum|salam|good\s*(morning|afternoon|evening)|kemon\s*aso|kemon\s*achen|হাই|হ্যালো|সালাম|আসসালামু\s*আলাইকুম|কেমন\s*আছো?)[!.,?\s]*$/i.test(
      lower
    );

  const isProgressCheck =
    /\b(remaining|left|progress|today'?s?\s*(calorie|calories|macro|macros|intake|summary|water|hydration)|baki\s*(calorie|calori|kcal)|calorie\s*baki|ajker\s*(calorie|calori|hisab)|koto\s*(calorie|calori|kcal)\s*baki)\b|কত\s*ক্যালরি\s*বাকি|আজকের\s*হিসাব|বাকি\s*ক্যালরি/i.test(
      lower
    );

  // Only count as an open advice/domain question if it isn't purely asking "how many calories remaining today?"
  const cleanedForOpenCheck = lower.replace(
    /\b(ajker\s*baki\s*(calorie|calori|kcal)\s*koto|baki\s*(calorie|calori|kcal)\s*koto|koto\s*(calorie|calori|kcal)\s*baki|how\s*many\s*calories\s*(left|remaining))\b/gi,
    ''
  );

  const hasOpenQuestionOrAdvice =
    /\b(why|how|what|which|compare|vs|versus|naki|konta|suggest|recommend|advice|best|better|healthy|unhealthy|lose|gain|muscle|allergy|allergies|diabetes|diabetis|sugar|peshar|presar|bp|cholesterol|anemia|recipe|alternative|substitute|diet\s*plan|explain|should\s*i|can\s*i|kivabe|kemne|kamne|keno|ki\s*khabo|koto\s*gram|kototuku|uchit|ucit|valo|bhalo|somossa)\b/i.test(
      cleanedForOpenCheck
    ) ||
    /(কি\s*খাব|কী\s*খাব|কত\s*গ্রাম|খাওয়া\s*উচিত|খাওয়া\s*উচিত|কেন|কিভাবে|কীভাবে|ভালো|তুলনা|ডায়েট|ডায়াবেটিস|প্রেশার|এলার্জি)/.test(
      q
    );

  const hasIllnessAction = deterministicActions.some(
    (a) => a.type === 'set_illness_mode' && a.illnessMode !== 'none'
  );

  const canUseFastPath =
    isGreeting ||
    (!hasOpenQuestionOrAdvice &&
      !hasIllnessAction &&
      (deterministicActions.length > 0 || isProgressCheck));

  const isComplexPlan =
    /\b(meal\s*plan|diet\s*plan|weekly|routine|compare|vs|versus|naki|konta|allergy|fever|jor|cold|sordi|stomach|sore\s*throat|fatigue|recovery|weight\s*loss|muscle|diabetes|diabetis|peshar|bp|gram|uchit|ucit|explain)\b/i.test(
      lower
    ) || /(ডায়েট|রুটিন|তুলনা|এলার্জি|জ্বর|সর্দি|ডায়াবেটিস|কত\s*গ্রাম)/.test(q);

  let topK = 4;
  let maxContextChars = 1700;
  let historyLimit = 3;
  let maxOutputTokens = 750;

  if (isComplexPlan) {
    topK = 5;
    maxContextChars = 2400;
    historyLimit = 4;
    maxOutputTokens = 950;
  }

  return {
    isGreeting,
    isProgressCheck,
    canUseFastPath,
    topK,
    maxContextChars,
    historyLimit,
    maxOutputTokens,
  };
}

function formatTodaySummaryBlock(state, useBangla = false) {
  const today = getTodayISO();
  const todayTotals = summarizeDailyLogs(state?.foodLogs || [], today);
  const targets = state?.nutritionTargets || {};
  const targetKcal = targets.targetCalories || 2000;
  const targetProtein = targets.proteinG || 140;
  const remainingKcal = Math.max(0, targetKcal - todayTotals.calories);
  const remainingProtein = Math.max(0, targetProtein - todayTotals.proteinG);
  const glasses = state?.hydration?.glasses || 0;
  const goalGlasses = state?.hydration?.goalGlasses || 8;

  if (useBangla) {
    return [
      `**আজকের পুষ্টি অগ্রগতি (${today}):**`,
      `- **ক্যালরি:** ${todayTotals.calories} / ${targetKcal} kcal (**${remainingKcal} kcal বাকি আছে**)`,
      `- **ম্যাক্রো:** প্রোটিন ${todayTotals.proteinG}g (${remainingProtein}g বাকি) · কার্ব ${todayTotals.carbsG}g · ফ্যাট ${todayTotals.fatG}g`,
      `- **পানি (Hydration):** ${glasses}/${goalGlasses} গ্লাস`,
    ].join('\n');
  }

  return [
    `**Today's Progress (${today}):**`,
    `- **Calories:** ${todayTotals.calories} / ${targetKcal} kcal (**${remainingKcal} kcal remaining**)`,
    `- **Macros:** ${todayTotals.proteinG}g Protein (${remainingProtein}g left) · ${todayTotals.carbsG}g Carbs · ${todayTotals.fatG}g Fat`,
    `- **Hydration:** ${glasses}/${goalGlasses} glasses`,
  ].join('\n');
}

function localizeActionSummaryBangla(actionLabel) {
  const raw = String(actionLabel || '').trim();
  if (!raw) return '';

  const waterAdd = raw.match(/^Logged \+?(\d+) glass(?:es)? water \((\d+)\/(\d+)\)/i);
  if (waterAdd) {
    return `${waterAdd[1]} গ্লাস পানি লগ করা হয়েছে (${waterAdd[2]}/${waterAdd[3]} গ্লাস)।`;
  }
  const waterSet = raw.match(/^Set daily water to (\d+)\/(\d+) glasses/i);
  if (waterSet) {
    return `আজকের পানি ${waterSet[1]}/${waterSet[2]} গ্লাস সেট করা হয়েছে।`;
  }
  if (/^Reset today's water tracker/i.test(raw)) {
    return 'আজকের পানির হিসাব রিসেট করা হয়েছে।';
  }
  const foodLogged = raw.match(/^Logged (.+?) \(([^)]+)\)/i);
  if (foodLogged) {
    return `${foodLogged[1]} লগ করা হয়েছে (${foodLogged[2]})।`;
  }
  const navMatch = raw.match(/^Navigated to (.+)$/i);
  if (navMatch) {
    return `${navMatch[1]} পেজে নিয়ে যাওয়া হয়েছে।`;
  }
  const themeMatch = raw.match(/^Switched to (dark|light) theme/i);
  if (themeMatch) {
    return themeMatch[1].toLowerCase() === 'dark'
      ? 'ডার্ক থিম চালু করা হয়েছে।'
      : 'লাইট থিম চালু করা হয়েছে।';
  }
  const illnessMatch = raw.match(/^Activated (.+?) recovery mode/i);
  if (illnessMatch) {
    return `${illnessMatch[1]} রিকভারি মোড চালু করা হয়েছে।`;
  }
  if (/^Restored standard meal plan/i.test(raw)) {
    return 'স্বাভাবিক মিল প্ল্যান ফিরিয়ে আনা হয়েছে।';
  }
  if (/^Regenerated /i.test(raw)) {
    return 'আপনার মিল প্ল্যান নতুন করে তৈরি করা হয়েছে।';
  }
  if (/^Swapped /i.test(raw)) {
    return 'খাবারটি বিকল্প স্বাস্থ্যকর খাবারের সাথে বদলানো হয়েছে।';
  }
  if (/^Opened /i.test(raw)) {
    return 'অনুরোধকৃত সেকশনটি খোলা হয়েছে।';
  }
  return raw;
}

function buildFastPathReply(userMessage, plan, state, executedActions, options = {}) {
  const useBangla = wantsBanglaScriptReply(userMessage, options?.preferredLanguage);
  const voiceMode = Boolean(options?.voiceMode);

  if (plan.isGreeting && executedActions.length === 0) {
    const name = state?.profile?.name ? ` ${state.profile.name}` : '';
    if (useBangla) {
      return voiceMode
        ? `হ্যালো${name}! আমি আপনার NutriSense AI Copilot। খাবার, ক্যালোরি, পানি বা মিল প্ল্যান নিয়ে যেকোনো প্রশ্ন করতে পারেন।`
        : `হ্যালো${name}! আমি আপনার **NutriSense AI Copilot**। যেকোনো খাবারের ক্যালরি, আপনার প্রোফাইল অনুযায়ী কত গ্রাম খাবার খাওয়া উচিত, মিল প্ল্যান, পানি বা ফুড লগ নিয়ে বাংলা, Banglish বা English-এ প্রশ্ন করতে পারেন।`;
    }
    return voiceMode
      ? `Hello${name}! I'm your NutriSense AI Copilot. Ask me about calories, portions, water, or your meal plan.`
      : `Hello${name}! I'm your **NutriSense AI Copilot**. Ask me about food calories, personalized gram portions, meal plans, allergy-safe swaps, or quick app actions.`;
  }

  const lines = [];
  if (executedActions.length > 0) {
    if (useBangla) {
      const bnActions = executedActions.map(localizeActionSummaryBangla).filter(Boolean);
      if (voiceMode) {
        lines.push(`সম্পন্ন হয়েছে! ${bnActions.join(' ')}`);
      } else {
        lines.push('**সম্পন্ন হয়েছে!** আপনার নির্দেশ অনুযায়ী NutriSense আপডেট করা হয়েছে:');
        bnActions.forEach((a) => lines.push(`- ${a}`));
      }
    } else {
      lines.push(voiceMode ? 'Done!' : '**Done!** Executed on NutriSense:');
      executedActions.forEach((a) => lines.push(voiceMode ? a : `- ${a}`));
    }
  }

  const loggedFoodOrWater = executedActions.some(
    (a) => a.startsWith('Logged ') || a.startsWith('Reset ')
  );
  if (plan.isProgressCheck || loggedFoodOrWater) {
    if (lines.length > 0) lines.push('');
    lines.push(formatTodaySummaryBlock(state, useBangla));
  }

  return lines.join('\n') || (useBangla ? 'সম্পন্ন হয়েছে!' : 'Done!');
}

function buildCompactHistory(chatHistory = [], limit = 3, maxChars = 240) {
  if (!Array.isArray(chatHistory) || chatHistory.length === 0 || limit <= 0) return '';
  return chatHistory
    .slice(-limit)
    .map((m) => {
      const role = m?.role === 'user' ? 'User' : 'Assistant';
      const cleaned = String(m?.text || m?.content || '').replace(/\s+/g, ' ').trim();
      if (!cleaned) return '';
      const clipped = cleaned.length > maxChars ? `${cleaned.slice(0, maxChars)}…` : cleaned;
      return `${role}: ${clipped}`;
    })
    .filter(Boolean)
    .join('\n');
}

function buildBudgetedRagContext(ragResult, state, maxContextChars) {
  const chunks = Array.isArray(ragResult?.retrievedChunks) ? ragResult.retrievedChunks : [];
  const rawSources = Array.isArray(ragResult?.sources) ? ragResult.sources : [];

  if (chunks.length === 0) {
    const fallbackText = String(ragResult?.contextText || '').trim();
    return {
      contextText: fallbackText.slice(0, maxContextChars),
      sources: rawSources,
      keptChunks: [],
    };
  }

  const allergies = Array.isArray(state?.profile?.allergies) ? state.profile.allergies : [];
  const kept = [];
  const keptSources = [];
  let usedChars = 0;

  chunks.forEach((chunk, origIdx) => {
    const isCriticalLive =
      String(chunk?.id || '').startsWith('live:profile') ||
      String(chunk?.id || '').startsWith('live:portion_advice') ||
      String(chunk?.id || '').startsWith('live:allergy') ||
      (Array.isArray(chunk?.allergyConflicts) && chunk.allergyConflicts.length > 0);

    const title = String(chunk?.title || 'Context').trim();
    const body = String(chunk?.content || '').replace(/\s+/g, ' ').trim();
    if (!body) return;

    const warnTag =
      Array.isArray(chunk?.allergyConflicts) && chunk.allergyConflicts.length > 0
        ? ` [ALLERGY CONFLICT: ${chunk.allergyConflicts.join(', ')}]`
        : '';

    const fullEntry = `${title}${warnTag}: ${body}`;
    const remaining = maxContextChars - usedChars;

    if (!isCriticalLive && remaining < 120) return;

    let finalBody = body;
    if (!isCriticalLive && fullEntry.length > remaining) {
      const allowance = Math.max(80, remaining - title.length - warnTag.length - 6);
      finalBody = `${body.slice(0, allowance)}…`;
    }

    const sourceIndex = kept.length + 1;
    kept.push({
      chunk,
      line: `[S${sourceIndex}] ${title}${warnTag}: ${finalBody}`,
    });
    if (rawSources[origIdx]) {
      keptSources.push(rawSources[origIdx]);
    }
    usedChars += title.length + warnTag.length + finalBody.length + 8;
  });

  const allergyGuard =
    allergies.length > 0 && !kept.some((k) => k.line.toLowerCase().includes(allergies[0].toLowerCase()))
      ? `USER ALLERGIES (STRICT): ${allergies.join(', ')}\n`
      : '';

  return {
    contextText: `${allergyGuard}${kept.map((k) => k.line).join('\n')}`.trim(),
    sources: keptSources.length > 0 ? keptSources : rawSources,
    keptChunks: kept.map((k) => k.chunk),
  };
}

function safeParseJsonResponse(rawText) {
  const text = String(rawText || '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .trim();
  if (!text) return null;

  const cleaned = text.replace(/^```(?:json)?\s*/i, '').replace(/```$/i, '').trim();
  if (!cleaned) return null;

  const normalizeObj = (obj) => {
    if (!obj || typeof obj !== 'object') return null;
    const reply = obj.reply ?? obj.response ?? obj.answer ?? obj.message ?? obj.text ?? '';
    if (typeof reply === 'string' && reply.trim()) {
      return {
        reply: reply.trim(),
        actions: Array.isArray(obj.actions) ? obj.actions : [],
      };
    }
    return null;
  };

  try {
    const direct = normalizeObj(JSON.parse(cleaned));
    if (direct) return direct;
  } catch {
    // try substring extraction below
  }

  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start !== -1 && end > start) {
    try {
      const sub = normalizeObj(JSON.parse(cleaned.slice(start, end + 1)));
      if (sub) return sub;
    } catch {
      // fall back to plain markdown text
    }
  }

  return { reply: cleaned, actions: [] };
}

function scoreDevGroqModel(id) {
  const lower = String(id || '').toLowerCase();
  if (lower === 'openai/gpt-oss-120b') return 100;
  if (lower === 'llama-3.3-70b-versatile') return 96;
  if (lower.includes('llama-4-maverick')) return 94;
  if (lower.includes('llama-4-scout')) return 92;
  if (lower.includes('kimi')) return 90;
  if (lower.includes('qwen3-32b') || lower.includes('qwen3.8')) return 88;
  if (lower === 'openai/gpt-oss-20b') return 86;
  if (lower.includes('llama-3.3') || lower.includes('70b')) return 82;
  if (lower.includes('qwen')) return 78;
  if (lower.includes('gpt-oss')) return 76;
  if (lower.includes('llama-4')) return 74;
  if (lower === 'llama-3.1-8b-instant') return 65;
  return 50;
}

async function discoverDevGroqModels(devApiKey) {
  if (devGroqCachedModels && Date.now() - devGroqCachedAt < 10 * 60 * 1000) {
    return devGroqCachedModels;
  }
  try {
    const res = await fetchWithTimeout(
      GROQ_DEV_MODELS_ENDPOINT,
      {
        method: 'GET',
        headers: { Authorization: `Bearer ${devApiKey}` },
      },
      6000
    );
    if (!res.ok) return [];
    const data = await res.json();
    const list = Array.isArray(data?.data) ? data.data : [];
    const ranked = list
      .filter((m) => {
        if (!m || m.active === false) return false;
        const id = String(m.id || '').trim();
        if (!id || RETIRED_GROQ_MODELS.has(id)) return false;
        const lower = id.toLowerCase();
        return !(
          lower.includes('whisper') ||
          lower.includes('tts') ||
          lower.includes('orpheus') ||
          lower.includes('playai') ||
          lower.includes('guard') ||
          lower.includes('safeguard') ||
          lower.includes('moderation') ||
          lower.includes('embed') ||
          lower.includes('rerank') ||
          lower.includes('compound') ||
          lower.includes('allam')
        );
      })
      .map((m) => String(m.id).trim())
      .sort((a, b) => scoreDevGroqModel(b) - scoreDevGroqModel(a));

    if (ranked.length > 0) {
      devGroqCachedModels = ranked;
      devGroqCachedAt = Date.now();
    }
    return ranked;
  } catch {
    return [];
  }
}

async function fetchWithTimeout(url, options, timeoutMs = API_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    clearTimeout(timer);
    return res;
  } catch (err) {
    clearTimeout(timer);
    throw err;
  }
}

function buildPrompts(
  userMessage,
  budgetedContext,
  plan,
  state,
  { voiceMode = false, preferredLanguage = 'auto' } = {}
) {
  const useBangla = wantsBanglaScriptReply(userMessage, preferredLanguage);
  const recentHistory = buildCompactHistory(state?.chatHistory, plan.historyLimit, 240);

  const languageRule = useBangla
    ? `LANGUAGE RULE (STRICT): The user wrote in Bangla or Banglish (Romanized Bengali). You MUST write the entire "reply" in natural, warm, clear Bangladeshi বাংলা হরফ (Bengali Unicode script). Do NOT reply in Romanized Banglish and do NOT reply in English (except short units/labels like kcal, g, mg, BMI, PDF, [S1]). Never mix Hindi words.`
    : `LANGUAGE RULE (STRICT): The user wrote in English. Write the entire "reply" in clear, concise English.`;

  const systemPrompt = voiceMode
    ? [
        `You are NutriSense AI Copilot, a clinical-grade Bangladeshi & global nutrition voice assistant with live app control.`,
        languageRule,
        `VOICE AGENT MODE (STRICT): Your reply will be spoken aloud. Keep "reply" concise, warm, and natural (2-3 short spoken sentences, under 50 words). Do NOT use Markdown bullets, headings, **bold**, [S1] citation tags, or long medical disclaimers.`,
        `GROUNDING & PORTION RULES:`,
        `1. Base all nutrition numbers, user biometrics, health conditions, remaining daily calories, and recommended gram portions strictly on CONTEXT below.`,
        `2. When CONTEXT contains [Smart Portion Advisor] or user asks how much to eat, state the exact recommended gram amount and its calories/macros concisely.`,
        `3. Briefly warn if any dish conflicts with USER ALLERGIES or active health conditions.`,
        COMPACT_ACTION_SCHEMA,
        `OUTPUT FORMAT: Return ONLY a valid JSON object matching {"reply":"plain spoken string","actions":[]}.`,
      ]
        .filter(Boolean)
        .join('\n\n')
    : [
        `You are NutriSense AI Copilot, a clinical-grade Bangladeshi & global nutrition assistant with live app control.`,
        languageRule,
        `GROUNDING & PORTION RULES:`,
        `1. Base all nutrition numbers, user biometrics, health conditions, remaining daily calories, and recommended gram portions (in grams) strictly on CONTEXT below; cite sources like [S1], [S2].`,
        `2. When CONTEXT contains [Smart Portion Advisor] or user asks how much/how many grams to eat, highlight the exact recommended gram amount (in grams), its calories/macros, why it fits their profile/diseases & meal-slot budget, and any HealthySwap.`,
        `3. Always warn clearly if any dish conflicts with USER ALLERGIES or health conditions (Diabetes, Hypertension, High Cholesterol, active illness). Include a brief 1-line note that guidance is informational and not medical advice when discussing diseases/illness.`,
        `4. Format "reply" cleanly using concise Markdown bullets and **bold** key numbers.`,
        COMPACT_ACTION_SCHEMA,
        `OUTPUT FORMAT: Return ONLY a valid JSON object matching {"reply":"markdown string","actions":[]}.`,
      ]
        .filter(Boolean)
        .join('\n\n');

  const userParts = [`CONTEXT:\n${budgetedContext.contextText || 'None'}`];
  if (recentHistory) {
    userParts.push(`RECENT CHAT:\n${recentHistory}`);
  }
  userParts.push(`USER MESSAGE: ${userMessage}`);

  const userPrompt = userParts.join('\n\n');
  const fullPrompt = `${systemPrompt}\n\n${userPrompt}`;

  return { systemPrompt, userPrompt, fullPrompt };
}

async function callRagLlmEngine(userMessage, budgetedContext, plan, state, options = {}) {
  const { onChunk, voiceMode = false, preferredLanguage = 'auto' } = options;
  const { systemPrompt, userPrompt, fullPrompt } = buildPrompts(
    userMessage,
    budgetedContext,
    plan,
    state,
    { voiceMode, preferredLanguage }
  );
  const startedAt = Date.now();

  // 1. Primary path: Vercel Serverless Proxy (/api/chat -> Groq Llama-3.3-70B primary + Gemini backup)
  try {
    const proxyRes = await fetchWithTimeout('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemPrompt,
        userPrompt,
        prompt: fullPrompt,
        maxOutputTokens: plan.maxOutputTokens,
      }),
    });

    if (proxyRes.ok) {
      const contentType = proxyRes.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        const parsed = await proxyRes.json();
        if (parsed && typeof parsed.reply === 'string' && parsed.reply.trim()) {
          onChunk?.(parsed.reply, parsed.reply);
          return {
            reply: parsed.reply,
            actions: Array.isArray(parsed.actions) ? parsed.actions : [],
            mode: parsed.mode || 'groq-rag-server',
            apiMs: Date.now() - startedAt,
            promptChars: fullPrompt.length,
          };
        }
      }
    }
  } catch {
    // Fall through to local DEV fallback when running `npm run dev` without Vercel CLI
  }

  // 2. Local Vite dev fallback ONLY (never bundled with secrets in production)
  const isDev = Boolean(import.meta.env?.DEV);
  if (!isDev) return null;

  // 2a. Local Dev Groq Direct (VITE_GROQ_API_KEY) with Live Active-Model Discovery
  const devGroqKey = cleanEnv(import.meta.env?.VITE_GROQ_API_KEY);
  if (devGroqKey) {
    const discovered = await discoverDevGroqModels(devGroqKey);
    const envGroqModel = cleanEnv(import.meta.env?.VITE_GROQ_MODEL);
    const validEnvGroq =
      envGroqModel &&
      !RETIRED_GROQ_MODELS.has(envGroqModel) &&
      (discovered.length === 0 || discovered.includes(envGroqModel))
        ? envGroqModel
        : '';
    const basePool =
      discovered.length > 0 ? discovered : DEFAULT_GROQ_PRODUCTION_CANDIDATES;
    const groqModels = Array.from(
      new Set([validEnvGroq, ...basePool].filter(Boolean))
    ).slice(0, 4);

    for (const model of groqModels) {
      try {
        const lowerModel = model.toLowerCase();
        const isReasoning =
          lowerModel.includes('gpt-oss') ||
          lowerModel.includes('qwen3') ||
          lowerModel.includes('qwq') ||
          lowerModel.includes('deepseek');
        const safeMaxTokens = isReasoning
          ? Math.max(1350, Math.min(1600, Number(plan.maxOutputTokens) || 1200))
          : Math.max(350, Math.min(1200, Number(plan.maxOutputTokens) || 850));

        const buildGroqBody = (useJsonMode) => {
          const payload = {
            model,
            messages: [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: userPrompt },
            ],
            temperature: 0.25,
            max_tokens: safeMaxTokens,
          };
          if (useJsonMode) payload.response_format = { type: 'json_object' };
          if (lowerModel.includes('gpt-oss')) payload.reasoning_effort = 'low';
          return JSON.stringify(payload);
        };

        let res = await fetchWithTimeout(GROQ_DEV_ENDPOINT, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${devGroqKey}`,
          },
          body: buildGroqBody(true),
        });
        if (res.status === 400) {
          res = await fetchWithTimeout(GROQ_DEV_ENDPOINT, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${devGroqKey}`,
            },
            body: buildGroqBody(false),
          });
        }
        if (res.status === 401 || res.status === 403) break;
        if (!res.ok) continue;
        const data = await res.json();
        const rawText = data?.choices?.[0]?.message?.content;
        const parsed = safeParseJsonResponse(rawText);
        if (parsed && typeof parsed.reply === 'string' && parsed.reply.trim()) {
          onChunk?.(parsed.reply, parsed.reply);
          return {
            reply: parsed.reply.trim(),
            actions: Array.isArray(parsed.actions) ? parsed.actions : [],
            mode: `groq-rag-dev (${model})`,
            apiMs: Date.now() - startedAt,
            promptChars: fullPrompt.length,
          };
        }
      } catch {
        continue;
      }
    }
  }

  // 2b. Local Dev Gemini Backup (VITE_GEMINI_API_KEY)
  const devGeminiKey = cleanEnv(import.meta.env?.VITE_GEMINI_API_KEY);
  if (!devGeminiKey) return null;

  const primaryGemini = cleanEnv(import.meta.env?.VITE_GEMINI_MODEL) || 'gemini-2.5-flash';
  const modelsToTry = Array.from(new Set([primaryGemini, 'gemini-2.5-flash-lite']));

  for (const model of modelsToTry) {
    try {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(devGeminiKey)}`;
      const response = await fetchWithTimeout(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: fullPrompt }] }],
          generationConfig: {
            temperature: 0.3,
            maxOutputTokens: plan.maxOutputTokens,
            responseMimeType: 'application/json',
          },
        }),
      });
      if (response.status === 401 || response.status === 403) break;
      if (!response.ok) continue;

      const data = await response.json();
      const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
      const parsed = safeParseJsonResponse(rawText);
      if (parsed && typeof parsed.reply === 'string' && parsed.reply.trim()) {
        onChunk?.(parsed.reply, parsed.reply);
        return {
          reply: parsed.reply.trim(),
          actions: Array.isArray(parsed.actions) ? parsed.actions : [],
          mode: `gemini-rag-dev (${model})`,
          apiMs: Date.now() - startedAt,
          promptChars: fullPrompt.length,
        };
      }
    } catch {
      break;
    }
  }

  return null;
}

function buildLocalRagFallbackReply(
  userMessage,
  ragResult,
  state,
  executedActions,
  options = {}
) {
  const useBangla = wantsBanglaScriptReply(userMessage, options?.preferredLanguage);
  const lines = [];

  if (executedActions.length > 0) {
    lines.push(
      useBangla
        ? '**সম্পন্ন হয়েছে!** আপনার অনুরোধ অনুযায়ী NutriSense আপডেট করা হয়েছে:'
        : '**Done!** I executed the requested updates on NutriSense:'
    );
    executedActions.forEach((a) =>
      lines.push(`- ${useBangla ? localizeActionSummaryBangla(a) : a}`)
    );
    lines.push('');
  }

  const chunks = Array.isArray(ragResult?.retrievedChunks) ? ragResult.retrievedChunks : [];
  const portionChunk = chunks.find((c) => c?.id === 'live:portion_advice');
  const domainChunks = chunks
    .filter((c) => !String(c?.id || '').startsWith('live:'))
    .slice(0, 3);

  if (portionChunk) {
    lines.push(
      useBangla
        ? `**আপনার প্রোফাইল অনুযায়ী সাজেস্টেড পরিমাণ (Smart Portion):**\n- ${portionChunk.content}`
        : `**Personalized Portion Guidance:**\n- ${portionChunk.content}`
    );
    lines.push('');
  }

  if (domainChunks.length > 0) {
    lines.push(
      useBangla ? '**NutriSense পুষ্টি তথ্যভাণ্ডার থেকে:**' : '**Grounded NutriSense Knowledge:**'
    );
    domainChunks.forEach((chunk) => {
      const idx = chunks.findIndex((c) => c.id === chunk.id) + 1;
      const warn =
        Array.isArray(chunk.allergyConflicts) && chunk.allergyConflicts.length > 0
          ? useBangla
            ? ` *(অ্যালার্জি সতর্কতা: ${chunk.allergyConflicts.join(', ')})*`
            : ` *(Allergy Alert: ${chunk.allergyConflicts.join(', ')})*`
          : '';
      const content = String(chunk.content || '');
      lines.push(
        `- **${chunk.title} [S${idx}]${warn}:** ${content.slice(0, 220)}${content.length > 220 ? '...' : ''}`
      );
    });
    lines.push('');
  }

  if (
    domainChunks.length === 0 ||
    /\b(remaining|left|today|target|koto|ajker|baki|progress|compare)\b|বাকি|আজকের/i.test(
      userMessage
    )
  ) {
    lines.push(formatTodaySummaryBlock(state, useBangla));
  }

  lines.push(
    '',
    useBangla
      ? '_এটি শুধুমাত্র পুষ্টি বিষয়ক তথ্যগত সহায়তা — চিকিৎসকের পরামর্শের বিকল্প নয়।_'
      : '_Informational nutrition guidance only — not medical advice._'
  );
  return lines.join('\n');
}

export async function processRagChatMessage(userMessage, storeInstance, options = {}) {
  const { onChunk, onStatus } = options || {};
  const totalStart = Date.now();
  const stateBefore = storeInstance.getState();
  const deterministicActions = detectDeterministicActions(userMessage, stateBefore);
  const plan = getQueryPlan(userMessage, deterministicActions);

  // Fast Path: instant local response (0 LLM tokens)
  if (plan.canUseFastPath) {
    const { executed, pdfAction } = await executeSystemActions(deterministicActions, storeInstance);
    const finalState = storeInstance.getState();
    const text = buildFastPathReply(userMessage, plan, finalState, executed, {
      voiceMode: Boolean(options?.voiceMode),
      preferredLanguage: options?.preferredLanguage,
    });
    onChunk?.(text, text);

    return {
      text,
      meta: {
        mode: 'fast-path-local',
        sources: [],
        actionsExecuted: executed,
        pdfAction,
        metrics: {
          fastPath: true,
          ragMs: 0,
          apiMs: 0,
          totalMs: Date.now() - totalStart,
          estimatedPromptTokens: 0,
        },
      },
    };
  }

  onStatus?.('Searching NutriSense knowledge...');
  const ragStart = Date.now();
  const ragResult = retrieveRagContext(userMessage, stateBefore, plan.topK);
  const budgeted = buildBudgetedRagContext(ragResult, stateBefore, plan.maxContextChars);
  const ragMs = Date.now() - ragStart;

  onStatus?.('Thinking...');
  const llmResult = await callRagLlmEngine(userMessage, budgeted, plan, stateBefore, {
    onChunk,
    voiceMode: Boolean(options?.voiceMode),
    preferredLanguage: options?.preferredLanguage,
  });

  const combinedActions = [
    ...(llmResult?.actions || []),
    ...deterministicActions,
  ];

  const { executed, pdfAction } = await executeSystemActions(combinedActions, storeInstance);

  const finalState = storeInstance.getState();
  const text = llmResult?.reply
    ? llmResult.reply
    : buildLocalRagFallbackReply(userMessage, ragResult, finalState, executed, {
        preferredLanguage: options?.preferredLanguage,
      });

  if (!llmResult?.reply) {
    onChunk?.(text, text);
  }

  return {
    text,
    meta: {
      mode: llmResult?.mode || 'local-rag',
      sources: budgeted.sources,
      actionsExecuted: executed,
      pdfAction,
      metrics: {
        fastPath: false,
        ragMs,
        apiMs: llmResult?.apiMs || 0,
        totalMs: Date.now() - totalStart,
        estimatedPromptTokens: llmResult?.promptChars
          ? Math.ceil(llmResult.promptChars / 4)
          : 0,
      },
    },
  };
}
