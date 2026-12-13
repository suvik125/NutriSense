// src/services/ragChatbotService.js
// Agentic RAG Copilot: Grounded Q&A + Live System Control + PDF Export + Real-Time SSE Streaming

import { DAYS_OF_WEEK, ILLNESS_OPTIONS, MEAL_CATALOG } from '../data/catalog.js';
import { YOLO_NUTRITION_DB } from '../data/yoloFoodCatalog.js';
import { RAG_FOOD_ITEMS, searchRagFoodItems } from '../data/ragFoodRecipeKb.js';
import { findAllergyConflicts, getTodayISO, summarizeDailyLogs } from '../utils/nutrition.js';
import { retrieveRagContext } from './ragKnowledgeBase.js';
import { exportNutriSensePDF, getPdfReportLabel } from './pdfExportService.js';
import { showToast } from '../components/toast.js';

export const ASSISTANT_QUICK_REPLIES = [
  'Download my weekly meal plan as PDF',
  'I have a fever, activate recovery mode & open planner',
  'Log 2 glasses of water & check today remaining calories',
  'Log 1 plate Rui Fish Curry for lunch',
  'How many calories in Kacchi Biryani vs Khichuri?',
  'Switch to light mode & regenerate today meal plan',
];

const VALID_VIEWS = new Set(['home', 'calculator', 'planner', 'scanner', 'myfoods']);
const VALID_ILLNESSES = new Set(['none', 'fever', 'cold', 'stomach', 'sore_throat', 'fatigue']);
const VALID_SLOTS = new Set(['breakfast', 'lunch', 'snack', 'dinner']);
const VALID_REPORTS = new Set(['meal_plan', 'food_logs', 'nutrition_profile', 'full_report']);

const API_TIMEOUT_MS = 25000;
const ACTION_START = '<<<ACTIONS>>>';
const ACTION_END = '<<<END_ACTIONS>>>';

const COMPACT_ACTION_SCHEMA = `ACTIONS (include ONLY if requested):
navigate(view:home|calculator|planner|scanner|myfoods)
set_theme(theme:dark|light|toggle)
set_illness_mode(illnessMode:none|fever|cold|stomach|sore_throat|fatigue)
regenerate_meal_plan()
regenerate_day_plan(day:Mon..Sun)
swap_meal(day:Mon..Sun,slot:breakfast|lunch|snack|dinner)
log_water(glasses:1..8,reset?:bool)
log_food(foodName:string,mealType:Breakfast|Lunch|Snack|Dinner)
open_notifications() | mark_notifications_read()
export_pdf(reportType:meal_plan|food_logs|nutrition_profile|full_report)`;

function cleanEnv(val) {
  return String(val || '')
    .trim()
    .replace(/^['"]+|['"]+$/g, '')
    .trim();
}

function normalizeDay(input, fallbackDay = 'Mon') {
  const raw = String(input || '').trim().toLowerCase();
  const map = {
    mon: 'Mon', monday: 'Mon',
    tue: 'Tue', tuesday: 'Tue',
    wed: 'Wed', wednesday: 'Wed',
    thu: 'Thu', thursday: 'Thu',
    fri: 'Fri', friday: 'Fri',
    sat: 'Sat', saturday: 'Sat',
    sun: 'Sun', sunday: 'Sun',
  };
  return map[raw] || (DAYS_OF_WEEK.includes(fallbackDay) ? fallbackDay : 'Mon');
}

function detectLanguageStyle(text) {
  const s = String(text || '');
  if (/[\u0980-\u09FF]/.test(s)) return 'bn';
  if (/\b(ami|amar|tumi|koto|khabo|khaisi|kheyechi|ajker|pani|jor|sordi|bhalo|kemon|ekta|ar|na|hobe)\b/i.test(s)) {
    return 'banglish';
  }
  return 'en';
}

function findFoodInDatabases(foodQuery) {
  const q = String(foodQuery || '').toLowerCase().trim();
  if (!q) return null;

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

  const tokens = q.split(/\s+/).filter((w) => w.length >= 3);
  if (tokens.length > 0) {
    let best = null;
    let bestHits = 0;
    [...yoloList, ...catalogItems].forEach((item) => {
      const hay = `${item.name} ${item.key || ''}`.toLowerCase();
      const hits = tokens.filter((t) => hay.includes(t)).length;
      if (hits > bestHits) {
        bestHits = hits;
        best = item;
      }
    });
    if (best && bestHits >= 1) return best;
  }

  return null;
}

function detectDeterministicActions(userMessage, state) {
  const q = String(userMessage || '').toLowerCase();
  const actions = [];
  const isHypotheticalQuestion = /\b(should i|can i|could i|would it|is it safe|is it ok|what if)\b/i.test(q);

  if (/\b(pdf|download|export|print)\b/i.test(q)) {
    let reportType = 'full_report';
    if (/\b(meal\s*plan|weekly|diet\s*plan|routine)\b/i.test(q)) {
      reportType = 'meal_plan';
    } else if (/\b(food\s*log|history|intake|eaten|logged)\b/i.test(q)) {
      reportType = 'food_logs';
    } else if (/\b(profile|target|bmi|macro|biometric)\b/i.test(q)) {
      reportType = 'nutrition_profile';
    }
    actions.push({ type: 'export_pdf', reportType });
  }

  if (/\b(dark\s*mode|dark\s*theme)\b/i.test(q)) {
    actions.push({ type: 'set_theme', theme: 'dark' });
  } else if (/\b(light\s*mode|light\s*theme)\b/i.test(q)) {
    actions.push({ type: 'set_theme', theme: 'light' });
  } else if (/\b(toggle\s*theme|switch\s*theme|change\s*theme)\b/i.test(q)) {
    actions.push({ type: 'set_theme', theme: 'toggle' });
  }

  const wantsIllnessChange =
    /\b(mode|activate|set|switch|turn\s*on|have|feeling|sick|ill|recover|recovering|amar|ache|hoyeche)\b/i.test(q);
  if (wantsIllnessChange && !isHypotheticalQuestion) {
    if (/\b(fever|jor)\b|জ্বর/i.test(q)) {
      actions.push({ type: 'set_illness_mode', illnessMode: 'fever' });
    } else if (/\b(cold|congestion|sordi|thanda)\b|সর্দি|ঠান্ডা/i.test(q)) {
      actions.push({ type: 'set_illness_mode', illnessMode: 'cold' });
    } else if (/\b(stomach|upset|gastric|acidity|diarrhea|pet\s*kharap)\b/i.test(q)) {
      actions.push({ type: 'set_illness_mode', illnessMode: 'stomach' });
    } else if (/\b(sore\s*throat|throat|gola\s*byatha)\b/i.test(q)) {
      actions.push({ type: 'set_illness_mode', illnessMode: 'sore_throat' });
    } else if (/\b(fatigue|tired|exhausted|weak|klanto|durbol)\b/i.test(q)) {
      actions.push({ type: 'set_illness_mode', illnessMode: 'fatigue' });
    } else if (/\b(normal\s*mode|feeling\s*great|reset\s*illness|turn\s*off\s*recovery|healthy\s*mode)\b/i.test(q)) {
      actions.push({ type: 'set_illness_mode', illnessMode: 'none' });
    }
  }

  const waterMatch = q.match(
    /(?:log|add|drank|drink|khaisi|kheyechi)\s+(\d+)?\s*(?:glass|glasses|cup|cups)?\s*(?:of\s+)?(?:water|pani|jol)/i
  );
  if (waterMatch && !isHypotheticalQuestion) {
    const qty = Math.max(1, Math.min(8, Number(waterMatch[1]) || 1));
    actions.push({ type: 'log_water', glasses: qty });
  } else if (/\b(reset\s*water|clear\s*water)\b/i.test(q)) {
    actions.push({ type: 'log_water', reset: true });
  }

  if (/\b(regenerate|refresh|new)\b.*\b(weekly|week|full)\b.*\b(meal|plan)\b/i.test(q)) {
    actions.push({ type: 'regenerate_meal_plan' });
  } else if (/\b(regenerate|refresh)\b.*\b(today|mon|tue|wed|thu|fri|sat|sun|day|meal\s*plan)\b/i.test(q)) {
    const dayMatch = q.match(/\b(mon|monday|tue|tuesday|wed|wednesday|thu|thursday|fri|friday|sat|saturday|sun|sunday)\b/i);
    const targetDay = dayMatch
      ? normalizeDay(dayMatch[1], state?.selectedPlannerDay)
      : state?.selectedPlannerDay || 'Mon';
    actions.push({ type: 'regenerate_day_plan', day: targetDay });
  } else if (/\b(swap|change|replace)\b.*\b(breakfast|lunch|snack|dinner)\b/i.test(q)) {
    const slotMatch = q.match(/\b(breakfast|lunch|snack|dinner)\b/i);
    const dayMatch = q.match(/\b(mon|monday|tue|tuesday|wed|wednesday|thu|thursday|fri|friday|sat|saturday|sun|sunday)\b/i);
    if (slotMatch) {
      actions.push({
        type: 'swap_meal',
        day: dayMatch ? normalizeDay(dayMatch[1], state?.selectedPlannerDay) : state?.selectedPlannerDay || 'Mon',
        slot: slotMatch[1].toLowerCase(),
      });
    }
  }

  if (
    /\b(log|add|record|track)\b/i.test(q) &&
    !/\b(water|pani|jol|pdf|food\s*log)\b/i.test(q) &&
    !isHypotheticalQuestion
  ) {
    const mealTypeMatch = q.match(/\b(breakfast|lunch|snack|dinner)\b/i);
    const cleanedFoodPhrase = q
      .replace(
        /\b(please|can you|log|add|record|track|me|my|for|as|to|1|2|plate|bowl|cup|piece|pieces|serving|of|breakfast|lunch|snack|dinner|food)\b/gi,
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
        mealType: mealTypeMatch
          ? mealTypeMatch[1].charAt(0).toUpperCase() + mealTypeMatch[1].slice(1).toLowerCase()
          : matchedFood.mealType || 'Lunch',
      });
    }
  }

  if (/\b(open|go\s*to|show|navigate|switch\s*to)\b/i.test(q)) {
    if (/\b(planner|meal\s*plan)\b/i.test(q) && !/\b(pdf|download|export)\b/i.test(q)) {
      actions.push({ type: 'navigate', view: 'planner' });
    } else if (/\b(scanner|photo\s*scan|camera)\b/i.test(q)) {
      actions.push({ type: 'navigate', view: 'scanner' });
    } else if (/\b(calculator|bmi|profile|targets)\b/i.test(q) && !/\b(pdf|download|export)\b/i.test(q)) {
      actions.push({ type: 'navigate', view: 'calculator' });
    } else if (/\b(my\s*foods|myfoods|food\s*history|logs)\b/i.test(q) && !/\b(pdf|download|export)\b/i.test(q)) {
      actions.push({ type: 'navigate', view: 'myfoods' });
    } else if (/\b(home|dashboard)\b/i.test(q)) {
      actions.push({ type: 'navigate', view: 'home' });
    } else if (/\b(notifications|reminders)\b/i.test(q)) {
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
          const logged = await storeInstance.addFoodLog({
            name: dbMatch.name,
            mealType: act.mealType || dbMatch.mealType || 'Lunch',
            calories: dbMatch.calories,
            proteinG: dbMatch.proteinG,
            carbsG: dbMatch.carbsG,
            fatG: dbMatch.fatG,
            fiberG: dbMatch.fiberG || 0,
            portion: dbMatch.portion || '1 serving',
            image: dbMatch.image,
            allergens: dbMatch.allergens || [],
            source: 'AI Copilot',
          });
          if (logged) {
            const warnText = conflicts.length > 0 ? ` (Allergy alert: ${conflicts.join(', ')})` : '';
            executed.push(`Logged ${dbMatch.name} (+${dbMatch.calories} kcal)${warnText}`);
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
  const lower = q.toLowerCase();

  const isGreeting =
    /^(hi|hello|hey|assalamu\s?alaikum|salam|good\s*(morning|afternoon|evening)|হাই|হ্যালো|সালাম|কেমন\s*আছো?)[!.,\s]*$/i.test(
      lower
    );

  const isProgressCheck =
    /\b(remaining|left|progress|today'?s?\s*(calorie|calories|macro|macros|intake|summary|water|hydration)|koto\s*(calorie|kcal)\s*baki|ajker\s*(calorie|hisab))\b/i.test(
      lower
    );

  const hasOpenQuestionOrAdvice =
    /[?؟]/.test(q) ||
    /\b(why|how|what|which|compare|vs|versus|suggest|recommend|advice|best|better|healthy|unhealthy|weight|lose|gain|muscle|protein\s*rich|allergy|allergies|diabetes|bp|fever|cold|stomach|sore\s*throat|fatigue|sick|ill|jor|sordi|gastric|recipe|alternative|substitute|diet\s*plan|explain|should\s*i|can\s*i|kivabe|keno|ki\s*khabo|bhalo|kemon)\b/i.test(
      lower
    ) ||
    /(কি\s*খাব|কেন|কিভাবে|ভালো|তুলনা|ডায়েট|এলার্জি|জ্বর|সর্দি)/.test(q);

  const mightNeedActions =
    deterministicActions.length > 0 ||
    /\b(open|go\s*to|show|navigate|switch|theme|dark|light|mode|activate|illness|recovery|fever|cold|stomach|throat|fatigue|water|pani|jol|log|add|record|track|khaisi|kheyechi|swap|replace|change|regenerate|refresh|pdf|download|export|print|report|notification|reminder)\b/i.test(
      lower
    ) ||
    /(জ্বর|সর্দি|পানি|খাইছি|খেয়েছি|ডাউনলোড|রিপোর্ট|বদলাও)/.test(q);

  const isComplexPlan =
    /\b(meal\s*plan|diet\s*plan|weekly|routine|compare|vs|versus|allergy|fever|cold|stomach|sore\s*throat|fatigue|recovery|weight\s*loss|muscle|macro\s*split|explain)\b/i.test(
      lower
    ) || /(ডায়েট|রুটিন|তুলনা|এলার্জি|জ্বর|সর্দি)/.test(q);

  const isSimpleLookup =
    /\b(calorie|calories|kcal|protein|carb|carbs|fat|fiber|nutrition|ক্যালরি|প্রোটিন)\b/i.test(lower) &&
    q.length < 85 &&
    !isComplexPlan;

  const hasIllnessAction = deterministicActions.some(
    (a) => a.type === 'set_illness_mode' && a.illnessMode !== 'none'
  );

  const canUseFastPath =
    isGreeting ||
    (!hasOpenQuestionOrAdvice &&
      !hasIllnessAction &&
      (deterministicActions.length > 0 || isProgressCheck));

  let topK = 3;
  let maxContextChars = 1400;
  let historyLimit = 3;
  let maxOutputTokens = 700;

  if (isSimpleLookup) {
    topK = 2;
    maxContextChars = 1000;
    historyLimit = 2;
    maxOutputTokens = 450;
  } else if (isComplexPlan) {
    topK = 5;
    maxContextChars = 2200;
    historyLimit = 4;
    maxOutputTokens = 1000;
  }

  return {
    isGreeting,
    isProgressCheck,
    canUseFastPath,
    mightNeedActions,
    topK,
    maxContextChars,
    historyLimit,
    maxOutputTokens,
  };
}

function formatTodaySummaryBlock(state) {
  const today = getTodayISO();
  const todayTotals = summarizeDailyLogs(state?.foodLogs || [], today);
  const targets = state?.nutritionTargets || {};
  const targetKcal = targets.targetCalories || 2000;
  const targetProtein = targets.proteinG || 140;
  const remainingKcal = Math.max(0, targetKcal - todayTotals.calories);
  const remainingProtein = Math.max(0, targetProtein - todayTotals.proteinG);
  const glasses = state?.hydration?.glasses || 0;
  const goalGlasses = state?.hydration?.goalGlasses || 8;

  return [
    `**Today's Progress (${today}):**`,
    `- **Calories:** ${todayTotals.calories} / ${targetKcal} kcal (**${remainingKcal} kcal remaining**)`,
    `- **Macros:** ${todayTotals.proteinG}g Protein (${remainingProtein}g left) · ${todayTotals.carbsG}g Carbs · ${todayTotals.fatG}g Fat`,
    `- **Hydration:** ${glasses}/${goalGlasses} glasses`,
  ].join('\n');
}

function buildFastPathReply(userMessage, plan, state, executedActions) {
  if (plan.isGreeting && executedActions.length === 0) {
    const lang = detectLanguageStyle(userMessage);
    const name = state?.profile?.name ? ` ${state.profile.name}` : '';
    if (lang === 'bn') {
      return `হ্যালো${name}! আমি আপনার NutriSense AI Copilot। খাবারের ক্যালরি, মিল প্ল্যান, ফুড লগ, বা ডায়েট নিয়ে যেকোনো প্রশ্ন করতে পারেন।`;
    }
    if (lang === 'banglish') {
      return `Hello${name}! Ami tomar NutriSense AI Copilot. Khabarer calorie, meal plan, water/food log, ba diet niye ja janar ache bolo.`;
    }
    return `Hello${name}! I'm your NutriSense AI Copilot. Ask me about food calories, meal plans, allergy-safe swaps, or quick app actions.`;
  }

  const lines = [];
  if (executedActions.length > 0) {
    lines.push('**Done!** Executed on NutriSense:');
    executedActions.forEach((a) => lines.push(`- ${a}`));
  }

  const loggedFoodAction = executedActions.some((a) => a.startsWith('Logged '));
  if (plan.isProgressCheck || loggedFoodAction) {
    if (lines.length > 0) lines.push('');
    lines.push(formatTodaySummaryBlock(state));
  }

  return lines.join('\n') || 'Done!';
}

function buildCompactHistory(chatHistory = [], limit = 3, maxChars = 240) {
  if (!Array.isArray(chatHistory) || chatHistory.length === 0 || limit <= 0) return '';
  return chatHistory
    .slice(-limit)
    .map((m) => {
      const role = m?.role === 'user' ? 'U' : 'A';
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
  const text = String(rawText || '').trim();
  if (!text) return null;

  const cleaned = text.replace(/^```(?:json)?\s*/i, '').replace(/```$/i, '').trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

function parseActionBlock(rawActionSection) {
  if (!rawActionSection) return [];
  const cleaned = String(rawActionSection)
    .replace(ACTION_START, '')
    .replace(ACTION_END, '')
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```$/i, '')
    .trim();
  const start = cleaned.indexOf('[');
  const end = cleaned.lastIndexOf(']');
  if (start === -1 || end <= start) return [];
  try {
    const parsed = JSON.parse(cleaned.slice(start, end + 1));
    return Array.isArray(parsed) ? parsed : [];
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

async function readProxySseStream(response, onChunk) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8');

  let sseBuffer = '';
  let accumulated = '';
  let finalReply = null;
  let finalActions = [];
  let finalMode = 'gemini-rag-stream';

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;

    sseBuffer += decoder.decode(value, { stream: true });
    const lines = sseBuffer.split(/\r?\n/);
    sseBuffer = lines.pop() || '';

    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i].trim();
      if (!line.startsWith('data:')) continue;
      const dataStr = line.slice(5).trim();
      if (!dataStr) continue;

      let evt;
      try {
        evt = JSON.parse(dataStr);
      } catch {
        continue;
      }

      if (evt.type === 'delta' && typeof evt.text === 'string') {
        accumulated += evt.text;
        onChunk?.(accumulated, evt.text);
      } else if (evt.type === 'done') {
        finalReply = typeof evt.reply === 'string' && evt.reply ? evt.reply : accumulated;
        finalActions = Array.isArray(evt.actions) ? evt.actions : [];
        if (evt.mode) finalMode = evt.mode;
      } else if (evt.type === 'error') {
        throw new Error(evt.error || 'Stream error');
      }
    }
  }

  const reply = (finalReply ?? accumulated).trim();
  if (!reply) return null;
  return { reply, actions: finalActions, mode: finalMode };
}

async function readDevGeminiSseStream(response, model, onChunk) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8');

  let sseBuffer = '';
  let pendingVisible = '';
  let fullVisible = '';
  let actionRaw = '';
  let inActionBlock = false;
  const holdbackLen = ACTION_START.length;

  const pushDelta = (delta) => {
    if (!delta) return;
    if (inActionBlock) {
      actionRaw += delta;
      return;
    }
    pendingVisible += delta;
    const idx = pendingVisible.indexOf(ACTION_START);
    if (idx !== -1) {
      const safe = pendingVisible.slice(0, idx);
      if (safe) {
        fullVisible += safe;
        onChunk?.(fullVisible, safe);
      }
      actionRaw += pendingVisible.slice(idx);
      pendingVisible = '';
      inActionBlock = true;
      return;
    }
    if (pendingVisible.length > holdbackLen) {
      const cut = pendingVisible.length - holdbackLen;
      const safe = pendingVisible.slice(0, cut);
      fullVisible += safe;
      onChunk?.(fullVisible, safe);
      pendingVisible = pendingVisible.slice(cut);
    }
  };

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    sseBuffer += decoder.decode(value, { stream: true });
    const lines = sseBuffer.split(/\r?\n/);
    sseBuffer = lines.pop() || '';

    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i].trim();
      if (!line.startsWith('data:')) continue;
      const jsonStr = line.slice(5).trim();
      if (!jsonStr || jsonStr === '[DONE]') continue;
      try {
        const chunkObj = JSON.parse(jsonStr);
        const parts = chunkObj?.candidates?.[0]?.content?.parts || [];
        for (let p = 0; p < parts.length; p += 1) {
          if (!parts[p]?.thought && typeof parts[p]?.text === 'string') {
            pushDelta(parts[p].text);
          }
        }
      } catch {
        // Ignore partial chunk
      }
    }
  }

  if (!inActionBlock && pendingVisible) {
    const idx = pendingVisible.indexOf(ACTION_START);
    if (idx !== -1) {
      const safe = pendingVisible.slice(0, idx);
      if (safe) {
        fullVisible += safe;
        onChunk?.(fullVisible, safe);
      }
      actionRaw += pendingVisible.slice(idx);
    } else {
      fullVisible += pendingVisible;
      onChunk?.(fullVisible, pendingVisible);
    }
  }

  const reply = fullVisible.trim();
  if (!reply) return null;
  return {
    reply,
    actions: parseActionBlock(actionRaw),
    mode: `gemini-rag-local-stream (${model})`,
  };
}

function buildPrompt(userMessage, budgetedContext, plan, state, wantStream) {
  const recentHistory = buildCompactHistory(state?.chatHistory, plan.historyLimit, 240);

  let actionRule;
  let outputFormat;

  if (wantStream) {
    actionRule = plan.mightNeedActions
      ? `4. Only emit actions explicitly requested by the user.\n${COMPACT_ACTION_SCHEMA}`
      : `4. Do NOT emit any action block.`;
    outputFormat = plan.mightNeedActions
      ? `Write your response directly in clean Markdown (do NOT wrap in JSON). Only if triggering actions, append at the very end:\n${ACTION_START}[...]${ACTION_END}`
      : `Write your response directly in clean Markdown (do NOT wrap in JSON).`;
  } else {
    actionRule = plan.mightNeedActions
      ? `4. Only emit "actions" explicitly requested by the user.\n${COMPACT_ACTION_SCHEMA}`
      : `4. Return "actions": [] (no app action requested).`;
    outputFormat = `Return ONLY valid JSON: {"reply":"markdown response","actions":[]}`;
  }

  const promptParts = [
    `You are NutriSense AI Copilot (Bangladeshi & global nutrition assistant).`,
    `RULES:`,
    `1. Ground nutrition facts, targets, logs, and plans in CONTEXT below; cite [S1], [S2].`,
    `2. Reply in the user's language (English, Bangla, or Banglish) using concise, practical bullets.`,
    `3. Always warn on user allergy conflicts. Add a 1-line non-medical-advice note for illness/health advice.`,
    actionRule,
    `CONTEXT:\n${budgetedContext.contextText || 'None'}`,
  ];

  if (recentHistory) {
    promptParts.push(`RECENT CHAT:\n${recentHistory}`);
  }

  promptParts.push(`USER: ${userMessage}`, outputFormat);
  return promptParts.join('\n\n');
}

async function callGeminiRagEngine(userMessage, budgetedContext, plan, state, options = {}) {
  const { onChunk } = options;
  const wantStream = typeof onChunk === 'function';
  const prompt = buildPrompt(userMessage, budgetedContext, plan, state, wantStream);
  const startedAt = Date.now();

  try {
    const proxyRes = await fetchWithTimeout('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        prompt,
        stream: wantStream,
        maxOutputTokens: plan.maxOutputTokens,
      }),
    });

    if (proxyRes.ok) {
      const contentType = proxyRes.headers.get('content-type') || '';

      if (wantStream && contentType.includes('text/event-stream') && proxyRes.body) {
        const streamed = await readProxySseStream(proxyRes, onChunk);
        if (streamed) {
          return {
            ...streamed,
            apiMs: Date.now() - startedAt,
            promptChars: prompt.length,
          };
        }
      } else if (contentType.includes('application/json')) {
        const parsed = await proxyRes.json();
        if (parsed && typeof parsed.reply === 'string') {
          if (wantStream) onChunk(parsed.reply, parsed.reply);
          return {
            reply: parsed.reply,
            actions: Array.isArray(parsed.actions) ? parsed.actions : [],
            mode: parsed.mode || 'gemini-rag-server',
            apiMs: Date.now() - startedAt,
            promptChars: prompt.length,
          };
        }
      }
    }
  } catch {
    // Fall through to local DEV fallback only
  }

  // Local dev fallback only — skipped in production builds
  const isDev = Boolean(import.meta.env?.DEV);
  const devApiKey = isDev ? cleanEnv(import.meta.env?.VITE_GEMINI_API_KEY) : '';
  if (!devApiKey) return null;

  const primaryModel = cleanEnv(import.meta.env?.VITE_GEMINI_MODEL) || 'gemini-2.5-flash';
  const fallbackModel = 'gemini-2.5-flash-lite';
  const modelsToTry = primaryModel === fallbackModel ? [primaryModel] : [primaryModel, fallbackModel];

  for (let i = 0; i < modelsToTry.length; i += 1) {
    const model = modelsToTry[i];
    try {
      if (wantStream) {
        const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse&key=${encodeURIComponent(devApiKey)}`;
        const response = await fetchWithTimeout(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: prompt }] }],
            generationConfig: {
              temperature: 0.3,
              maxOutputTokens: plan.maxOutputTokens,
            },
          }),
        });

        if (response.status === 401 || response.status === 403) break;
        if (!response.ok || !response.body) {
          if (response.status === 404 && i === 0) continue;
          break;
        }

        const streamed = await readDevGeminiSseStream(response, model, onChunk);
        if (streamed) {
          return {
            ...streamed,
            apiMs: Date.now() - startedAt,
            promptChars: prompt.length,
          };
        }
      } else {
        const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(devApiKey)}`;
        const response = await fetchWithTimeout(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: prompt }] }],
            generationConfig: {
              temperature: 0.3,
              maxOutputTokens: plan.maxOutputTokens,
              responseMimeType: 'application/json',
            },
          }),
        });

        if (response.status === 401 || response.status === 403) break;
        if (!response.ok) {
          if (response.status === 404 && i === 0) continue;
          break;
        }

        const data = await response.json();
        const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
        const parsed = safeParseJsonResponse(rawText);
        if (parsed && typeof parsed.reply === 'string') {
          return {
            reply: parsed.reply,
            actions: Array.isArray(parsed.actions) ? parsed.actions : [],
            mode: `gemini-rag-local (${model})`,
            apiMs: Date.now() - startedAt,
            promptChars: prompt.length,
          };
        }
      }
    } catch {
      break;
    }
  }

  return null;
}

function buildLocalRagFallbackReply(userMessage, ragResult, state, executedActions) {
  const lines = [];

  if (executedActions.length > 0) {
    lines.push('**Done!** I executed the requested updates on NutriSense:');
    executedActions.forEach((a) => lines.push(`- ${a}`));
    lines.push('');
  }

  const chunks = Array.isArray(ragResult?.retrievedChunks) ? ragResult.retrievedChunks : [];
  const domainChunks = chunks.filter((c) => !String(c?.id || '').startsWith('live:')).slice(0, 3);

  if (domainChunks.length > 0) {
    lines.push('**Grounded NutriSense Knowledge:**');
    domainChunks.forEach((chunk) => {
      const idx = chunks.findIndex((c) => c.id === chunk.id) + 1;
      const warn =
        Array.isArray(chunk.allergyConflicts) && chunk.allergyConflicts.length > 0
          ? ` *(Allergy Alert: ${chunk.allergyConflicts.join(', ')})*`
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
    /\b(remaining|left|today|target|koto|ajker|progress|compare)\b/i.test(userMessage)
  ) {
    lines.push(formatTodaySummaryBlock(state));
  }

  lines.push('', '_Informational nutrition guidance only — not medical advice._');
  return lines.join('\n');
}

export async function processRagChatMessage(userMessage, storeInstance, options = {}) {
  const { onChunk, onStatus } = options || {};
  const totalStart = Date.now();
  const stateBefore = storeInstance.getState();
  const deterministicActions = detectDeterministicActions(userMessage, stateBefore);
  const plan = getQueryPlan(userMessage, deterministicActions);

  // Fast Path: instant local response (0 Gemini tokens)
  if (plan.canUseFastPath) {
    const { executed, pdfAction } = await executeSystemActions(deterministicActions, storeInstance);
    const finalState = storeInstance.getState();
    const text = buildFastPathReply(userMessage, plan, finalState, executed);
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
  const geminiResult = await callGeminiRagEngine(userMessage, budgeted, plan, stateBefore, {
    onChunk,
  });

  const combinedActions = [
    ...(geminiResult?.actions || []),
    ...deterministicActions,
  ];

  const { executed, pdfAction } = await executeSystemActions(combinedActions, storeInstance);

  const finalState = storeInstance.getState();
  const text = geminiResult?.reply
    ? geminiResult.reply
    : buildLocalRagFallbackReply(userMessage, ragResult, finalState, executed);

  if (!geminiResult?.reply) {
    onChunk?.(text, text);
  }

  return {
    text,
    meta: {
      mode: geminiResult?.mode || 'local-rag',
      sources: budgeted.sources,
      actionsExecuted: executed,
      pdfAction,
      metrics: {
        fastPath: false,
        ragMs,
        apiMs: geminiResult?.apiMs || 0,
        totalMs: Date.now() - totalStart,
        estimatedPromptTokens: geminiResult?.promptChars
          ? Math.ceil(geminiResult.promptChars / 4)
          : 0,
      },
    },
  };
}
