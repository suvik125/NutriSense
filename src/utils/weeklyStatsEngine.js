// Pure deterministic Weekly NutriCard stats aggregator, persona classifier,
// real ISO QR matrix generator, and social share caption builder.
import QRCode from 'qrcode';
import { calculatePersonalizedHydrationTarget } from './hydrationEngine.js';
import { getLocalDateKey } from './dateTime.js';

export const NUTRISENSE_PUBLIC_URL = 'https://nutri-sense-gamma.vercel.app/';
export const NUTRISENSE_DISPLAY_HOST = 'nutri-sense-gamma.vercel.app';
export const NUTRISENSE_LOGO_PRIMARY_SRC =
  '/assets/aistudio/5388a4f0-137c-45be-8c5b-2f9d7c93e6f7_9b3c729f.png';
export const NUTRISENSE_LOGO_FALLBACK_SRC = '/favicon.png';

const MONTH_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

const DESHI_DISH_PATTERN =
  /\b(rui|hilsa|hilsha|ilish|khichuri|bhuna|bhat|bhaat|dal|daal|bhorta|vorta|shak|shobji|sobji|korola|ruti|roti|paratha|porota|dim|egg\s*curry|fish\s*curry|panta|masoor|moong|muri|chira|chotpoti|haleem|kacchi|tehari|biriyani|biryani|shorshe|chingri|pangas|tilapia|katla|lau|begun|aloo|palak|paneer|tandoori|tikka|curry|masala)\b/i;

const DESHI_SAMPLE_DISHES = [
  {
    name: 'Rice & Rui Fish Curry',
    calories: 520,
    proteinG: 34,
    count: 4,
    sourceLabel: '4× logged',
  },
  {
    name: 'Oats & Boiled Eggs',
    calories: 390,
    proteinG: 26,
    count: 4,
    sourceLabel: '4× logged',
  },
  {
    name: 'Bhuna Khichuri & Egg',
    calories: 485,
    proteinG: 22,
    count: 3,
    sourceLabel: '3× logged',
  },
];

/**
 * Generates a real, ISO-compliant QR matrix using `qrcode` (error correction M).
 * Returns `{ size, modules }` where `modules[row][col]` is `true` for dark modules.
 */
export function generateQrMatrix(url = NUTRISENSE_PUBLIC_URL, errorCorrectionLevel = 'M') {
  const safeUrl = String(url || NUTRISENSE_PUBLIC_URL).trim() || NUTRISENSE_PUBLIC_URL;
  const qr = QRCode.create(safeUrl, { errorCorrectionLevel });
  const size = qr.modules.size;
  const modules = [];
  for (let r = 0; r < size; r += 1) {
    const row = [];
    for (let c = 0; c < size; c += 1) {
      row.push(Boolean(qr.modules.get(r, c)));
    }
    modules.push(row);
  }
  return { size, modules, url: safeUrl, errorCorrectionLevel };
}

/**
 * Returns an array of 7 local ISO date keys (`YYYY-MM-DD`) ending on `endDate` (oldest -> newest).
 */
export function getLastSevenDateKeys(endDate = new Date()) {
  const anchor = endDate instanceof Date && !Number.isNaN(endDate.getTime()) ? endDate : new Date();
  const keys = [];
  for (let offset = 6; offset >= 0; offset -= 1) {
    const d = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate() - offset);
    keys.push(getLocalDateKey(d));
  }
  return keys;
}

/**
 * Formats a 7-day range ending on `endDate`, e.g. `"Dec 22 – Dec 28, 2026"`.
 */
export function formatWeekDateRange(endDate = new Date()) {
  const anchor = endDate instanceof Date && !Number.isNaN(endDate.getTime()) ? endDate : new Date();
  const start = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate() - 6);
  const startStr = `${MONTH_SHORT[start.getMonth()]} ${start.getDate()}`;
  const endStr = `${MONTH_SHORT[anchor.getMonth()]} ${anchor.getDate()}, ${anchor.getFullYear()}`;
  if (start.getFullYear() !== anchor.getFullYear()) {
    return `${startStr}, ${start.getFullYear()} – ${endStr}`;
  }
  return `${startStr} – ${endStr}`;
}

export function formatCompactNumber(num) {
  const n = Math.round(Number(num) || 0);
  return n.toLocaleString('en-US');
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function extractDateKeyFromEntry(entry) {
  if (!entry || typeof entry !== 'object') return '';
  if (typeof entry.dateISO === 'string' && /^\d{4}-\d{2}-\d{2}/.test(entry.dateISO)) {
    return entry.dateISO.slice(0, 10);
  }
  if (typeof entry.date === 'string' && /^\d{4}-\d{2}-\d{2}/.test(entry.date)) {
    return entry.date.slice(0, 10);
  }
  if (typeof entry.completedAt === 'string' && /^\d{4}-\d{2}-\d{2}/.test(entry.completedAt)) {
    return entry.completedAt.slice(0, 10);
  }
  if (typeof entry.createdAt === 'string' && /^\d{4}-\d{2}-\d{2}/.test(entry.createdAt)) {
    return entry.createdAt.slice(0, 10);
  }
  return '';
}

function collectPlannedFallbackDishes(mealPlan, excludeNamesSet = new Set(), maxCount = 3) {
  const daysObj = mealPlan?.days;
  if (!daysObj || typeof daysObj !== 'object') return [];
  const counts = new Map();

  for (const dayPlan of Object.values(daysObj)) {
    if (!dayPlan || typeof dayPlan !== 'object') continue;
    for (const slot of ['lunch', 'dinner', 'breakfast', 'snack']) {
      const meal = dayPlan[slot];
      if (!meal || !meal.name) continue;
      const cleanName = String(meal.name).trim();
      const key = cleanName.toLowerCase();
      if (!cleanName || excludeNamesSet.has(key)) continue;
      const prev = counts.get(key) || {
        name: cleanName,
        calories: Math.round(Number(meal.calories) || 0),
        proteinG: Math.round(Number(meal.proteinG) || 0),
        count: 0,
        sourceLabel: 'Planned',
      };
      prev.count += 1;
      counts.set(key, prev);
    }
  }

  return Array.from(counts.values())
    .sort((a, b) => b.count - a.count || b.proteinG - a.proteinG || b.calories - a.calories)
    .slice(0, maxCount);
}

/**
 * Returns the curated rich Sample Full Week showcase dataset (great for new visitors & judges).
 */
export function buildSampleWeeklyNutriStats(state = null, now = new Date()) {
  const dateRange = formatWeekDateRange(now);
  const rawName = state?.isAuthenticated && state?.profile?.name ? String(state.profile.name).trim() : '';
  const memberLabel = rawName ? rawName.split(/\s+/)[0] : 'NutriSense Member';

  return {
    isSampleData: true,
    isDayOneKickoff: false,
    dateRange,
    memberLabel,
    nutriScore: 92,
    scoreBreakdown: {
      caloriePct: 96,
      proteinPct: 92,
      hydrationPct: 91,
      streakPct: 86,
    },
    persona: {
      id: 'deshi_macro_master',
      title: 'DESHI MACRO MASTER',
      subtitle: 'Balanced Deshi meals & steady weekly rhythm',
    },
    bento: {
      calories: {
        label: 'CALORIE BALANCE',
        value: '14,680 kcal',
        subvalue: '96% on target',
        privacyValue: '96% On Target',
        privacySubvalue: 'Balanced daily rhythm',
      },
      streak: {
        label: 'ACTIVE STREAK',
        value: '6 Days',
        subvalue: 'Logged all week',
        privacyValue: '6-Day Streak',
        privacySubvalue: 'Consistent habit',
        hasFlame: true,
      },
      hydration: {
        label: 'HYDRATION',
        value: '19.4 L',
        subvalue: '91% of weekly goal',
        privacyValue: 'Goal Crushed',
        privacySubvalue: '91% hydration flow',
      },
      protein: {
        label: 'PROTEIN FUEL',
        value: '895 g',
        subvalue: '4 Workouts · 128g/day',
        privacyValue: 'High Protein Week',
        privacySubvalue: '4 Workouts logged',
      },
    },
    topDishes: DESHI_SAMPLE_DISHES.map((d) => ({ ...d })),
    topDishesSource: 'Most logged',
    coachHighlight: 'Consistent protein all week — hydration climbed 18%!',
    workoutsCount: 4,
    usedRecoveryMode: false,
    loggedDaysCount: 6,
    totalLogsCount: 19,
  };
}

function selectPersona({
  isDayOneKickoff,
  usedRecoveryMode,
  hydrationPct,
  proteinPct,
  caloriePct,
  workoutsCount,
  hasDeshiDishes,
}) {
  if (isDayOneKickoff) {
    return {
      id: 'day_1_starter',
      title: 'DAY 1 STARTER',
      subtitle: 'Fresh kickoff — your personalized plan is ready',
    };
  }
  if (usedRecoveryMode) {
    return {
      id: 'comeback_warrior',
      title: 'COMEBACK WARRIOR',
      subtitle: 'Nourished smartly through Sick-Day recovery',
    };
  }
  if (hydrationPct >= 88 && hydrationPct >= proteinPct && hydrationPct >= caloriePct) {
    return {
      id: 'hydration_champion',
      title: 'HYDRATION CHAMPION',
      subtitle: 'Crushed personalized daily hydration goals',
    };
  }
  if (proteinPct >= 85 && (proteinPct >= caloriePct || workoutsCount >= 2)) {
    return {
      id: 'protein_powerhouse',
      title: 'PROTEIN POWERHOUSE',
      subtitle:
        workoutsCount >= 2
          ? `${workoutsCount} workouts backed by strong protein`
          : 'Strong lean protein consistency all week',
    };
  }
  if (caloriePct >= 82 && hasDeshiDishes) {
    return {
      id: 'deshi_macro_master',
      title: 'DESHI MACRO MASTER',
      subtitle: 'Local flavors balanced right on target',
    };
  }
  if (caloriePct >= 82) {
    return {
      id: 'balanced_explorer',
      title: 'BALANCED EXPLORER',
      subtitle: 'Steady daily energy & smart macro balance',
    };
  }
  return {
    id: 'balanced_explorer',
    title: 'BALANCED EXPLORER',
    subtitle: 'Building momentum one mindful meal at a time',
  };
}

function buildCoachHighlight({
  isDayOneKickoff,
  usedRecoveryMode,
  hydrationPct,
  proteinPct,
  caloriePct,
  streakDays,
  workoutsCount,
}) {
  if (isDayOneKickoff) {
    return 'Great start — log meals & water daily to unlock your full 7-day score!';
  }
  if (usedRecoveryMode) {
    return 'Gentle recovery nutrition active — steady hydration speeds up bounce-back!';
  }
  if (proteinPct >= 88 && hydrationPct >= 80) {
    return `Consistent protein all week — hydration hit ${hydrationPct}% of your personal goal!`;
  }
  if (hydrationPct >= 90) {
    return `Hydration champion mode — ${hydrationPct}% of your tailored fluid goal completed!`;
  }
  if (workoutsCount >= 2 && proteinPct >= 75) {
    return `${workoutsCount} workouts powered by steady protein — recovery is dialed in!`;
  }
  if (streakDays >= 5) {
    return `${streakDays}-day active streak — calorie consistency stayed at ${caloriePct}%!`;
  }
  if (caloriePct >= 80) {
    return `Calorie balance averaged ${caloriePct}% on target across your logged days.`;
  }
  return 'Momentum is building — keep logging meals & water to push past 85+!';
}

/**
 * Deterministically aggregates real NutriSense weekly state into a structured Weekly NutriCard model.
 */
export function computeWeeklyNutriStats(state = {}, options = {}) {
  const now = options.now instanceof Date ? options.now : new Date();
  if (options.useSampleData) {
    return buildSampleWeeklyNutriStats(state, now);
  }

  const dateKeys = getLastSevenDateKeys(now);
  const dateKeySet = new Set(dateKeys);
  const dateRange = formatWeekDateRange(now);

  const profile = state?.profile || {};
  const targets = state?.nutritionTargets || {};
  const dailyTargetCalories = Math.max(1200, Number(targets.targetCalories) || 2100);
  const dailyTargetProtein = Math.max(40, Number(targets.proteinG) || 135);

  const illnessMode = profile.illnessMode || state?.mealPlan?.adaptedForIllness || 'none';
  const usedRecoveryMode = Boolean(illnessMode && illnessMode !== 'none');

  // Personalized hydration calculation (exact engine used by Daily Hydration)
  const hydrationPlan = calculatePersonalizedHydrationTarget(profile, illnessMode);
  const dailyTargetGlasses = Math.max(
    4,
    Number(state?.hydration?.goalGlasses) || Number(hydrationPlan.targetGlasses) || 10
  );
  const glassMl = Number(hydrationPlan.glassMl) || 250;

  // Aggregate food logs within last 7 days
  const allFoodLogs = Array.isArray(state?.foodLogs) ? state.foodLogs : [];
  const weekLogs = allFoodLogs.filter((log) => {
    const key = extractDateKeyFromEntry(log);
    return key && dateKeySet.has(key);
  });

  const dayMap = new Map();
  const dishFreq = new Map();

  let totalWeekCalories = 0;
  let totalWeekProteinG = 0;

  for (const log of weekLogs) {
    const key = extractDateKeyFromEntry(log);
    const cal = Math.max(0, Number(log.calories) || 0);
    const pro = Math.max(0, Number(log.proteinG) || 0);
    totalWeekCalories += cal;
    totalWeekProteinG += pro;

    const bucket = dayMap.get(key) || { calories: 0, proteinG: 0, count: 0 };
    bucket.calories += cal;
    bucket.proteinG += pro;
    bucket.count += 1;
    dayMap.set(key, bucket);

    const dishName = String(log.name || '').trim();
    if (dishName) {
      const norm = dishName.toLowerCase();
      const prev = dishFreq.get(norm) || {
        name: dishName,
        calories: Math.round(cal),
        proteinG: Math.round(pro),
        count: 0,
      };
      prev.count += 1;
      prev.calories = Math.round((prev.calories * (prev.count - 1) + cal) / prev.count);
      prev.proteinG = Math.round((prev.proteinG * (prev.count - 1) + pro) / prev.count);
      dishFreq.set(norm, prev);
    }
  }

  // FitJourney workouts within last 7 days
  const workoutLogs = Array.isArray(state?.fitjourney?.workoutLogs)
    ? state.fitjourney.workoutLogs
    : [];
  const weekWorkouts = workoutLogs.filter((w) => {
    const key = extractDateKeyFromEntry(w);
    return key && dateKeySet.has(key);
  });
  const workoutsCount = weekWorkouts.length;

  // Active days (food log days, workout days, or today if water logged)
  const activeDaySet = new Set(dayMap.keys());
  weekWorkouts.forEach((w) => {
    const k = extractDateKeyFromEntry(w);
    if (k) activeDaySet.add(k);
  });

  const hydrationGlassesToday = Math.max(0, Number(state?.hydration?.glasses) || 0);
  const hydrationDateKey = extractDateKeyFromEntry(state?.hydration) || dateKeys[dateKeys.length - 1];
  if (hydrationGlassesToday > 0 && dateKeySet.has(hydrationDateKey)) {
    activeDaySet.add(hydrationDateKey);
  }

  const activeDaysCount = activeDaySet.size;

  // Compute consecutive active streak ending at latest active day (today or yesterday)
  let streakDays = 0;
  let idx = dateKeys.length - 1;
  if (!activeDaySet.has(dateKeys[idx]) && idx > 0 && activeDaySet.has(dateKeys[idx - 1])) {
    idx -= 1;
  }
  while (idx >= 0 && activeDaySet.has(dateKeys[idx])) {
    streakDays += 1;
    idx -= 1;
  }
  if (streakDays === 0 && activeDaysCount > 0) {
    streakDays = 1;
  }

  // Hydration totals (if historical hydration map exists in state.hydrationHistory, sum it; otherwise use today's glasses)
  let totalHydrationGlasses = hydrationGlassesToday;
  let hydrationTrackedDays = hydrationGlassesToday > 0 ? 1 : 0;
  if (state?.hydrationHistory && typeof state.hydrationHistory === 'object') {
    let historySum = 0;
    let historyDays = 0;
    for (const k of dateKeys) {
      if (k === hydrationDateKey && hydrationGlassesToday > 0) continue;
      const g = Number(state.hydrationHistory[k]) || 0;
      if (g > 0) {
        historySum += g;
        historyDays += 1;
      }
    }
    totalHydrationGlasses += historySum;
    hydrationTrackedDays += historyDays;
  }

  const totalHydrationLiters = Math.round(((totalHydrationGlasses * glassMl) / 1000) * 10) / 10;
  const hydrationGoalForTracked = Math.max(1, dailyTargetGlasses * Math.max(1, hydrationTrackedDays));
  const hydrationPct =
    totalHydrationGlasses > 0
      ? clamp(Math.round((totalHydrationGlasses / hydrationGoalForTracked) * 100), 0, 100)
      : 0;

  // Calorie consistency (35% weight) & Protein consistency (25% weight)
  const loggedFoodDays = Array.from(dayMap.values());
  let caloriePct = 0;
  let proteinPct = 0;

  if (loggedFoodDays.length > 0) {
    const calScores = loggedFoodDays.map((d) => {
      const diffRatio = Math.abs(d.calories - dailyTargetCalories) / dailyTargetCalories;
      return clamp(1 - diffRatio, 0, 1);
    });
    const avgCalAccuracy = calScores.reduce((a, b) => a + b, 0) / calScores.length;
    caloriePct = clamp(Math.round(avgCalAccuracy * 100), 0, 100);

    const proScores = loggedFoodDays.map((d) => clamp(d.proteinG / dailyTargetProtein, 0, 1));
    const avgProAccuracy = proScores.reduce((a, b) => a + b, 0) / proScores.length;
    proteinPct = clamp(Math.round(avgProAccuracy * 100), 0, 100);
  }

  const streakPct = clamp(Math.round((streakDays / 7) * 100), 0, 100);

  // Detect sparse / first-day state
  const isDayOneKickoff =
    weekLogs.length <= 2 &&
    loggedFoodDays.length <= 1 &&
    totalHydrationGlasses <= 2 &&
    workoutsCount === 0;

  // Weighted NutriScore (35% calorie, 25% protein, 25% hydration, 15% streak)
  const rawScore = Math.round(
    caloriePct * 0.35 + proteinPct * 0.25 + hydrationPct * 0.25 + streakPct * 0.15
  );
  const nutriScore = isDayOneKickoff
    ? clamp(Math.max(rawScore, 68), 0, 100)
    : clamp(rawScore, 10, 100);

  // Top 3 Fuel Dishes (ranked logged dishes + planned fallback so card is never empty)
  const rankedLogged = Array.from(dishFreq.values())
    .sort((a, b) => b.count - a.count || b.proteinG - a.proteinG || b.calories - a.calories)
    .slice(0, 3)
    .map((d) => ({
      name: d.name,
      calories: d.calories,
      proteinG: d.proteinG,
      count: d.count,
      sourceLabel: d.count > 1 ? `${d.count}× logged` : 'Logged',
    }));

  const usedNames = new Set(rankedLogged.map((d) => d.name.toLowerCase()));
  const needed = Math.max(0, 3 - rankedLogged.length);
  const plannedFallbacks =
    needed > 0 ? collectPlannedFallbackDishes(state?.mealPlan, usedNames, needed) : [];

  const topDishes = [...rankedLogged, ...plannedFallbacks];
  if (topDishes.length === 0) {
    topDishes.push(...DESHI_SAMPLE_DISHES.slice(0, 3).map((d) => ({ ...d, sourceLabel: 'Suggested' })));
  }

  const hasDeshiDishes = topDishes.some((d) => DESHI_DISH_PATTERN.test(d.name));
  const persona = selectPersona({
    isDayOneKickoff,
    usedRecoveryMode,
    hydrationPct,
    proteinPct,
    caloriePct,
    workoutsCount,
    hasDeshiDishes,
  });

  const coachHighlight = buildCoachHighlight({
    isDayOneKickoff,
    usedRecoveryMode,
    hydrationPct,
    proteinPct,
    caloriePct,
    streakDays,
    workoutsCount,
  });

  const rawName = state?.isAuthenticated && profile?.name ? String(profile.name).trim() : '';
  const memberLabel = rawName ? rawName.split(/\s+/)[0] : isDayOneKickoff ? 'Day 1 Kickoff' : 'Weekly Recap';

  const avgDailyProtein =
    loggedFoodDays.length > 0 ? Math.round(totalWeekProteinG / loggedFoodDays.length) : 0;

  const proteinPrivacyLabel =
    proteinPct >= 85
      ? 'High Protein Week'
      : proteinPct >= 60
        ? 'Solid Protein Pace'
        : workoutsCount > 0
          ? `${workoutsCount} Workout${workoutsCount > 1 ? 's' : ''}`
          : 'Building Fuel';

  const hydrationPrivacyLabel =
    hydrationPct >= 90
      ? 'Goal Crushed'
      : hydrationPct >= 65
        ? `${hydrationPct}% On Track`
        : totalHydrationGlasses > 0
          ? 'Hydration Started'
          : 'Ready to Hydrate';

  return {
    isSampleData: false,
    isDayOneKickoff,
    dateRange,
    memberLabel,
    nutriScore,
    scoreBreakdown: {
      caloriePct,
      proteinPct,
      hydrationPct,
      streakPct,
    },
    persona,
    bento: {
      calories: {
        label: 'CALORIE BALANCE',
        value:
          totalWeekCalories > 0
            ? `${formatCompactNumber(totalWeekCalories)} kcal`
            : `${formatCompactNumber(dailyTargetCalories)}/day`,
        subvalue:
          totalWeekCalories > 0
            ? `${caloriePct}% on target`
            : 'Personalized target',
        privacyValue: totalWeekCalories > 0 ? `${caloriePct}% On Target` : 'Plan Ready',
        privacySubvalue:
          loggedFoodDays.length > 0
            ? `${loggedFoodDays.length} active day${loggedFoodDays.length > 1 ? 's' : ''}`
            : 'Day 1 kickoff',
      },
      streak: {
        label: 'ACTIVE STREAK',
        value: `${Math.max(1, streakDays)} Day${Math.max(1, streakDays) > 1 ? 's' : ''}`,
        subvalue: isDayOneKickoff ? 'Day 1 Kickoff' : `${activeDaysCount}/7 active days`,
        privacyValue: `${Math.max(1, streakDays)}-Day Streak`,
        privacySubvalue: isDayOneKickoff ? 'Fresh start' : 'Consistent rhythm',
        hasFlame: true,
      },
      hydration: {
        label: 'HYDRATION',
        value:
          totalHydrationLiters > 0
            ? `${totalHydrationLiters.toFixed(1)} L`
            : `0.0 / ${hydrationPlan.targetLiters.toFixed(1)} L`,
        subvalue:
          totalHydrationLiters > 0
            ? `${hydrationPct}% of goal`
            : `Goal: ${hydrationPlan.targetLiters.toFixed(1)}L/day`,
        privacyValue: hydrationPrivacyLabel,
        privacySubvalue:
          totalHydrationGlasses > 0
            ? `${hydrationPct}% of tailored goal`
            : 'Personalized fluid target',
      },
      protein: {
        label: workoutsCount > 0 && totalWeekProteinG === 0 ? 'WORKOUTS' : 'PROTEIN FUEL',
        value:
          totalWeekProteinG > 0
            ? `${formatCompactNumber(totalWeekProteinG)} g`
            : workoutsCount > 0
              ? `${workoutsCount} Workout${workoutsCount > 1 ? 's' : ''}`
              : `${dailyTargetProtein}g/day`,
        subvalue:
          workoutsCount > 0 && totalWeekProteinG > 0
            ? `${workoutsCount} Workout${workoutsCount > 1 ? 's' : ''} · ${avgDailyProtein}g/day`
            : totalWeekProteinG > 0
              ? `${proteinPct}% of target · ${avgDailyProtein}g/day`
              : 'Daily protein goal',
        privacyValue: proteinPrivacyLabel,
        privacySubvalue:
          workoutsCount > 0
            ? `${workoutsCount} Workout${workoutsCount > 1 ? 's' : ''} logged`
            : `${proteinPct || 100}% protein focus`,
      },
    },
    topDishes,
    topDishesSource: rankedLogged.length >= 2 ? 'Most logged' : 'Top planned & logged',
    coachHighlight,
    workoutsCount,
    usedRecoveryMode,
    loggedDaysCount: loggedFoodDays.length,
    totalLogsCount: weekLogs.length,
  };
}

/**
 * Generates a clean, ready-to-paste social caption for Instagram/Facebook/WhatsApp.
 */
export function buildShareCaption(stats, { hideExactNumbers = false } = {}) {
  if (!stats) {
    return `Tracking my weekly nutrition with NutriSense! Try the free AI Nutrition Copilot: ${NUTRISENSE_PUBLIC_URL}`;
  }
  const personaTitle = stats.persona?.title || 'BALANCED EXPLORER';
  const topDish = stats.topDishes?.[0]?.name || 'Balanced Deshi Fuel';
  const metricLine = hideExactNumbers
    ? `NutriScore ${stats.nutriScore}/100 · ${stats.bento.streak.privacyValue} · ${stats.bento.hydration.privacyValue}`
    : `NutriScore ${stats.nutriScore}/100 · ${stats.bento.streak.value} streak · ${stats.bento.hydration.value} hydration`;

  return [
    `My Weekly NutriCard (${stats.dateRange}) ✨`,
    `Badge: ${personaTitle}`,
    `${metricLine}`,
    `#1 Fuel: ${topDish}`,
    `“${stats.coachHighlight}”`,
    '',
    `Try the free AI Nutrition Copilot → ${NUTRISENSE_PUBLIC_URL}`,
    '#NutriSense #WeeklyNutriCard #HealthyHabits',
  ].join('\n');
}
