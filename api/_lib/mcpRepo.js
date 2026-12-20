// api/_lib/mcpRepo.js
// Strictly user_id-scoped Supabase Repository for NutriSense Dynamic MCP Server.
// Guarantees 100% data consistency with the Web UI (shared mappers, Mifflin-St Jeor target
// recalculation, allergy checks, 30s duplicate-log guard, and Asia/Dhaka date alignment).

import {
  DAYS_OF_WEEK,
  HEALTH_CONDITIONS,
  ALLERGY_OPTIONS,
  ILLNESS_OPTIONS,
  MEAL_CATALOG,
  RECOVERY_MEALS,
  buildPureWeeklyMealPlan,
} from '../../src/data/catalogData.js';
import {
  RAG_FOOD_ITEMS,
  matchDetectedFoodToRagKb,
  searchRagFoodItems,
} from '../../src/data/ragFoodRecipeKb.js';
import {
  YOLO_NUTRITION_DB,
  getAllSelectableFoodProfiles,
} from '../../src/data/yoloFoodCatalog.js';
import {
  deriveInitials,
  isHealthProfileCompleted,
  mapFoodLogRowToState,
  mapFoodLogToRow,
  mapHealthProfileToRow,
  mapHealthRowToState,
  mapMealPlanItemsToRows,
  mapMealPlanRowsToState,
  mapTargetsRowToState,
  mapTargetsToRow,
} from '../../src/utils/dbMappers.js';
import {
  calculateNutritionPlan,
  findAllergyConflicts,
  summarizeDailyLogs,
} from '../../src/utils/nutrition.js';
import {
  DEFAULT_APP_TIMEZONE,
  getDateISOInTimeZone,
  getOffsetDateISOInTimeZone,
  getTimeLabelInTimeZone,
  getWeekdayShortInTimeZone,
} from '../../src/utils/dateTime.js';
import { extractBaseWeightG, normalizeMealSlot } from '../../src/utils/portionAdvisor.js';
import {
  FIT_DAYS,
  calculateMetCalories,
  createDefaultFitJourneyState,
  generateWeeklyWorkoutPlan,
  validateBodyMeasurement,
  validateFitnessProfile,
} from '../../src/utils/fitjourneyEngine.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Strips HTML tags / angle brackets, null bytes, and control characters from LLM/external strings
 * and enforces strict character-length caps before persisting to Postgres (Stored-XSS defense-in-depth).
 */
export function sanitizePlainText(value, maxLen = 120, fallback = '') {
  const cleaned = String(value ?? '')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/[<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
  return cleaned || fallback;
}

function clampFinite(value, min, max, fallback = 0) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

const DEFAULT_BIOMETRICS = {
  age: 28,
  gender: 'male',
  heightCm: 172,
  weightKg: 70,
  heightUnit: 'cm',
  weightUnit: 'kg',
  jobType: 'desk',
  activityLevel: 'moderate',
  goal: 'recomp',
};

export function assertValidUserId(userId) {
  const id = String(userId || '').trim();
  if (!UUID_REGEX.test(id)) {
    throw new Error('Security assertion failed: valid authenticated user_id UUID is required.');
  }
  return id;
}

function isMissingTableError(error) {
  if (!error) return false;
  const code = String(error.code || '');
  const msg = String(error.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    msg.includes('does not exist') ||
    msg.includes('could not find the table')
  );
}

export function resolveDateWindow({
  preset = 'last_7_days',
  startDate,
  endDate,
  timeZone = DEFAULT_APP_TIMEZONE,
} = {}) {
  const todayISO = getDateISOInTimeZone(new Date(), timeZone);
  const normPreset = String(preset || 'last_7_days').trim().toLowerCase();

  let fromISO = todayISO;
  let toISO = todayISO;

  if (startDate && ISO_DATE_REGEX.test(String(startDate).trim())) {
    fromISO = String(startDate).trim();
    toISO =
      endDate && ISO_DATE_REGEX.test(String(endDate).trim())
        ? String(endDate).trim()
        : todayISO;
  } else if (normPreset === 'today') {
    fromISO = todayISO;
    toISO = todayISO;
  } else if (normPreset === 'yesterday') {
    fromISO = getOffsetDateISOInTimeZone(1, timeZone);
    toISO = fromISO;
  } else if (normPreset === 'last_14_days') {
    fromISO = getOffsetDateISOInTimeZone(13, timeZone);
    toISO = todayISO;
  } else if (normPreset === 'last_30_days') {
    fromISO = getOffsetDateISOInTimeZone(29, timeZone);
    toISO = todayISO;
  } else {
    // Default: last_7_days (today + previous 6 days = 7 calendar days)
    fromISO = getOffsetDateISOInTimeZone(6, timeZone);
    toISO = todayISO;
  }

  if (fromISO > toISO) {
    const tmp = fromISO;
    fromISO = toISO;
    toISO = tmp;
  }

  // Cap single range query to max 90 days to protect Free tier bandwidth & LLM token context
  const startMs = Date.parse(`${fromISO}T00:00:00Z`);
  const endMs = Date.parse(`${toISO}T00:00:00Z`);
  let totalDays = Math.max(1, Math.round((endMs - startMs) / 86_400_000) + 1);
  if (totalDays > 90) {
    const clampedStart = new Date(endMs - 89 * 86_400_000).toISOString().slice(0, 10);
    fromISO = clampedStart;
    totalDays = 90;
  }

  return { fromISO, toISO, todayISO, totalDays };
}

/**
 * Unified food search across RAG_FOOD_ITEMS (105+), YOLO_NUTRITION_DB (39), and MEAL_CATALOG.
 */
export function searchUnifiedFoodCatalog(query = '', { category = 'all', limit = 8 } = {}) {
  const safeLimit = Math.max(1, Math.min(25, Number(limit) || 8));
  const q = String(query || '').trim();
  const qLower = q.toLowerCase();

  const results = [];
  const seenNames = new Set();

  // 1. Primary 105+ Bangladeshi & daily RAG KB search (supports Bangla, Banglish, English)
  const ragMatches = searchRagFoodItems(q, category, safeLimit);
  ragMatches.forEach((item) => {
    const key = item.name.toLowerCase();
    if (seenNames.has(key)) return;
    seenNames.add(key);
    results.push({
      id: item.id,
      sourceCatalog: 'nutrisense_rag_kb',
      name: item.name,
      shortName: item.shortEn || item.name,
      category: item.category,
      defaultMealSlot: item.mealType || 'Lunch',
      portion: '1 standard serving (220g)',
      baseWeightG: 220,
      calories: item.calories,
      proteinG: item.proteinG,
      carbsG: item.carbsG,
      fatG: item.fatG,
      fiberG: item.fiberG,
      sodiumMg: item.sodiumMg,
      ironMg: item.ironMg,
      allergens: item.allergens || [],
      sensitivityNote: item.sensitivityNote || '',
      aliases: item.aliases || [],
    });
  });

  // 2. Also search 39 rich YOLO / Restaurant & Street Dish profiles
  if (qLower) {
    Object.values(YOLO_NUTRITION_DB).forEach((dish) => {
      if (results.length >= safeLimit) return;
      const hay = `${dish.key} ${dish.name} ${(dish.ingredients || []).join(' ')}`.toLowerCase();
      if (hay.includes(qLower) && !seenNames.has(dish.name.toLowerCase())) {
        seenNames.add(dish.name.toLowerCase());
        results.push({
          id: dish.key,
          sourceCatalog: 'nutrisense_dish_db',
          name: dish.name,
          shortName: dish.name,
          category: 'Restaurant & Traditional Dishes',
          defaultMealSlot: dish.mealType || 'Lunch',
          portion: dish.portion,
          baseWeightG: extractBaseWeightG(dish),
          calories: dish.calories,
          proteinG: dish.proteinG,
          carbsG: dish.carbsG,
          fatG: dish.fatG,
          fiberG: dish.fiberG,
          sodiumMg: dish.sodiumMg || 0,
          ironMg: dish.ironMg || 0,
          allergens: dish.allergens || [],
          ingredients: dish.ingredients || [],
        });
      }
    });
  }

  return results.slice(0, safeLimit);
}

/**
 * Grounds a raw dish name + optional weightG/servings/fallbackMacros into a complete food item.
 */
export function groundFoodItemInput(input = {}) {
  const rawName = sanitizePlainText(input.name || input.foodName || input.query || '', 120);
  if (!rawName) {
    throw new Error('Food item "name" is required.');
  }

  const lower = rawName.toLowerCase();
  const yoloHit = Object.values(YOLO_NUTRITION_DB).find(
    (d) => d.key === lower || d.name.toLowerCase() === lower || d.name.toLowerCase().includes(lower)
  );
  const ragDirectHits = searchRagFoodItems(rawName, 'all', 1);
  const matchedKb =
    ragDirectHits[0] ||
    (yoloHit ? null : matchDetectedFoodToRagKb(rawName, input.allergens || [], input));

  const isCustomFallback =
    !ragDirectHits[0] && !yoloHit && String(matchedKb?.id || '').startsWith('custom_');

  const baseSource = ragDirectHits[0]
    ? {
        id: ragDirectHits[0].id,
        name: ragDirectHits[0].name,
        portion: '1 standard serving (220g)',
        baseWeightG: 220,
        calories: ragDirectHits[0].calories,
        proteinG: ragDirectHits[0].proteinG,
        carbsG: ragDirectHits[0].carbsG,
        fatG: ragDirectHits[0].fatG,
        fiberG: ragDirectHits[0].fiberG,
        sodiumMg: ragDirectHits[0].sodiumMg || 280,
        ironMg: ragDirectHits[0].ironMg || 1.8,
        allergens: ragDirectHits[0].allergens || [],
        ingredients: [ragDirectHits[0].mainIng || ragDirectHits[0].shortEn || ragDirectHits[0].name],
        mealType: ragDirectHits[0].mealType || 'Lunch',
        groundedInCatalog: true,
      }
    : yoloHit
      ? {
          id: yoloHit.key,
          name: yoloHit.name,
          portion: yoloHit.portion,
          baseWeightG: extractBaseWeightG(yoloHit),
          calories: yoloHit.calories,
          proteinG: yoloHit.proteinG,
          carbsG: yoloHit.carbsG,
          fatG: yoloHit.fatG,
          fiberG: yoloHit.fiberG,
          sodiumMg: yoloHit.sodiumMg || 350,
          ironMg: yoloHit.ironMg || 2.0,
          allergens: yoloHit.allergens || [],
          ingredients: yoloHit.ingredients || [],
          mealType: yoloHit.mealType || 'Lunch',
          groundedInCatalog: true,
        }
      : !isCustomFallback && matchedKb
        ? {
            id: matchedKb.id,
            name: matchedKb.name,
            portion: '1 standard serving (220g)',
            baseWeightG: 220,
            calories: matchedKb.calories,
            proteinG: matchedKb.proteinG,
            carbsG: matchedKb.carbsG,
            fatG: matchedKb.fatG,
            fiberG: matchedKb.fiberG,
            sodiumMg: matchedKb.sodiumMg || 280,
            ironMg: matchedKb.ironMg || 1.8,
            allergens: matchedKb.allergens || [],
            ingredients: [matchedKb.mainIng || matchedKb.shortEn || matchedKb.name],
            mealType: matchedKb.mealType || 'Lunch',
            groundedInCatalog: true,
          }
        : {
            id: `mcp_custom_${lower.replace(/[^a-z0-9]+/g, '_').slice(0, 32) || 'dish'}`,
            name: rawName,
            portion: sanitizePlainText(
              input.portion || (input.estimatedWeightG ? `${Math.round(clampFinite(input.estimatedWeightG, 5, 3000, 200))}g` : '1 serving (200g)'),
              80,
              '1 serving'
            ),
            baseWeightG: clampFinite(Number(input.estimatedWeightG) || Number(input.weightG), 5, 3000, 200),
            calories: clampFinite(input.calories, 0, 10000, 280),
            proteinG: clampFinite(input.proteinG, 0, 1000, 12),
            carbsG: clampFinite(input.carbsG, 0, 1000, 32),
            fatG: clampFinite(input.fatG, 0, 1000, 10),
            fiberG: clampFinite(input.fiberG, 0, 500, 3),
            sodiumMg: clampFinite(input.sodiumMg, 0, 20000, 320),
            ironMg: clampFinite(input.ironMg, 0, 200, 1.5),
            allergens: Array.isArray(input.allergens)
              ? input.allergens.slice(0, 12).map((a) => sanitizePlainText(a, 40)).filter(Boolean)
              : [],
            ingredients: Array.isArray(input.ingredients)
              ? input.ingredients.slice(0, 20).map((i) => sanitizePlainText(i, 60)).filter(Boolean)
              : [rawName],
            mealType: input.mealType || 'Lunch',
            groundedInCatalog: false,
          };

  const rawReqWeight = Number(input.weightG) || Number(input.estimatedWeightG) || 0;
  const requestedWeightG = rawReqWeight > 0 ? clampFinite(rawReqWeight, 5, 3000, 0) : 0;
  const servings = Number(input.servings) > 0 ? clampFinite(input.servings, 0.1, 20, 1) : 0;

  let scale = 1;
  let effectiveWeightG = baseSource.baseWeightG;
  let portionLabel = sanitizePlainText(input.portion || baseSource.portion, 80, '1 serving');

  if (baseSource.groundedInCatalog && requestedWeightG >= 10) {
    effectiveWeightG = Math.round(requestedWeightG);
    scale = effectiveWeightG / Math.max(10, baseSource.baseWeightG);
    portionLabel = `${effectiveWeightG}g cooked`;
  } else if (servings > 0 && servings !== 1) {
    scale = servings;
    effectiveWeightG = Math.round(baseSource.baseWeightG * servings);
    portionLabel = `${servings}x (${effectiveWeightG}g)`;
  }

  // If caller explicitly passed calories on a non-catalog custom dish, keep caller's macros unscaled
  const finalScale = !baseSource.groundedInCatalog && Number(input.calories) > 0 ? 1 : scale;

  // Pre-computed macros (e.g. Portion Advisor recommended portions) must be persisted exactly as given
  if (input.useProvidedMacros === true && Number.isFinite(Number(input.calories))) {
    const cleanAllergens = Array.isArray(input.allergens)
      ? input.allergens.slice(0, 12).map((a) => sanitizePlainText(a, 40)).filter(Boolean)
      : [];
    return {
      id: baseSource.id,
      name: rawName,
      matchedCatalogName: baseSource.name,
      groundedInCatalog: baseSource.groundedInCatalog,
      mealType: normalizeMealSlot(input.mealType || baseSource.mealType),
      baseWeightG: baseSource.baseWeightG,
      estimatedWeightG: requestedWeightG || baseSource.baseWeightG,
      portion: sanitizePlainText(input.portion || baseSource.portion, 80, '1 serving'),
      calories: Math.round(clampFinite(input.calories, 0, 10000, 0)),
      proteinG: Math.round(clampFinite(input.proteinG, 0, 1000, 0)),
      carbsG: Math.round(clampFinite(input.carbsG, 0, 1000, 0)),
      fatG: Math.round(clampFinite(input.fatG, 0, 1000, 0)),
      fiberG: Math.round(clampFinite(input.fiberG, 0, 500, 0)),
      sodiumMg: Math.round(clampFinite(input.sodiumMg, 0, 20000, 0)),
      ironMg: Math.round(clampFinite(input.ironMg, 0, 200, 0) * 10) / 10,
      confidence: Math.round(clampFinite(input.confidence, 50, 100, 94)),
      allergens: Array.from(new Set([...(baseSource.allergens || []), ...cleanAllergens])),
      ingredients: baseSource.ingredients || [],
    };
  }

  const extraAllergens = Array.isArray(input.allergens)
    ? input.allergens.slice(0, 12).map((a) => sanitizePlainText(a, 40)).filter(Boolean)
    : [];

  return {
    id: baseSource.id,
    name: input.keepRawName && rawName ? rawName : baseSource.name,
    matchedCatalogName: baseSource.name,
    groundedInCatalog: baseSource.groundedInCatalog,
    mealType: normalizeMealSlot(input.mealType || baseSource.mealType),
    baseWeightG: baseSource.baseWeightG,
    estimatedWeightG: effectiveWeightG,
    portion: portionLabel,
    calories: Math.round(clampFinite(baseSource.calories * finalScale, 0, 10000, 0)),
    proteinG: Math.round(clampFinite(baseSource.proteinG * finalScale, 0, 1000, 0)),
    carbsG: Math.round(clampFinite(baseSource.carbsG * finalScale, 0, 1000, 0)),
    fatG: Math.round(clampFinite(baseSource.fatG * finalScale, 0, 1000, 0)),
    fiberG: Math.round(clampFinite(baseSource.fiberG * finalScale, 0, 500, 0)),
    sodiumMg: Math.round(clampFinite(baseSource.sodiumMg * finalScale, 0, 20000, 0)),
    ironMg: Math.round(clampFinite(baseSource.ironMg * finalScale, 0, 200, 0) * 10) / 10,
    confidence: Math.round(clampFinite(input.confidence, 50, 100, 94)),
    allergens: Array.from(new Set([...(baseSource.allergens || []), ...extraAllergens])),
    ingredients: baseSource.ingredients || [],
  };
}

/**
 * Loads the authenticated user's profile, biometrics, targets, and today's food logs,
 * returning a state snapshot compatible with portionAdvisor.js & foodPriorityEngine.js.
 */
export async function loadUserNutritionState(db, rawUserId, timeZone = DEFAULT_APP_TIMEZONE) {
  const userId = assertValidUserId(rawUserId);
  const todayISO = getDateISOInTimeZone(new Date(), timeZone);
  const todayWeekday = getWeekdayShortInTimeZone(new Date(), timeZone);

  const [profileRes, healthRes, targetsRes, todayLogsRes] = await Promise.all([
    db.from('user_profiles').select('*').eq('user_id', userId).maybeSingle(),
    db.from('user_health_profiles').select('*').eq('user_id', userId).maybeSingle(),
    db.from('nutrition_targets').select('*').eq('user_id', userId).maybeSingle(),
    db
      .from('food_logs')
      .select('*')
      .eq('user_id', userId)
      .eq('logged_date', todayISO)
      .order('created_at', { ascending: false }),
  ]);

  if (profileRes.error) throw new Error(`Failed to read user_profiles: ${profileRes.error.message}`);
  if (healthRes.error) throw new Error(`Failed to read user_health_profiles: ${healthRes.error.message}`);
  if (targetsRes.error) throw new Error(`Failed to read nutrition_targets: ${targetsRes.error.message}`);
  if (todayLogsRes.error) throw new Error(`Failed to read today's food_logs: ${todayLogsRes.error.message}`);

  let profileRow = profileRes.data;
  if (!profileRow) {
    const { data: seeded, error: seedErr } = await db
      .from('user_profiles')
      .upsert(
        {
          user_id: userId,
          name: 'Member',
          email: '',
          avatar_initials: 'NS',
          theme: 'dark',
          illness_mode: 'none',
          selected_planner_day: todayWeekday,
          chart_range_days: 7,
        },
        { onConflict: 'user_id' }
      )
      .select()
      .single();
    if (seedErr) throw new Error(`Failed to initialize user_profiles: ${seedErr.message}`);
    profileRow = seeded;
  }

  const hasSavedHealthProfile = isHealthProfileCompleted(healthRes.data);
  const healthState = hasSavedHealthProfile
    ? mapHealthRowToState(healthRes.data)
    : {
        biometrics: { ...DEFAULT_BIOMETRICS },
        healthConditions: [],
        allergies: [],
      };

  const nutritionTargets = targetsRes.data
    ? mapTargetsRowToState(targetsRes.data)
    : calculateNutritionPlan(healthState.biometrics, healthState.healthConditions);

  const todayLogs = (todayLogsRes.data || []).map(mapFoodLogRowToState);
  const todaySummary = summarizeDailyLogs(todayLogs, todayISO);

  const state = {
    authUserId: userId,
    hasSavedHealthProfile,
    todayISO,
    todayWeekday,
    timeZone,
    profile: {
      id: userId,
      name: profileRow.name || 'Member',
      email: profileRow.email || '',
      illnessMode: profileRow.illness_mode || 'none',
      biometrics: healthState.biometrics,
      healthConditions: healthState.healthConditions,
      allergies: healthState.allergies,
    },
    nutritionTargets,
    foodLogs: todayLogs,
    todaySummary: {
      ...todaySummary,
      remainingCalories: Math.max(0, nutritionTargets.targetCalories - todaySummary.calories),
      overCalories: Math.max(0, todaySummary.calories - nutritionTargets.targetCalories),
    },
  };

  return state;
}

/**
 * Updates user biometrics, health conditions, allergies, or illness recovery mode
 * while preserving 100% cross-table consistency (recalculating nutrition_targets & syncing meal_plans).
 */
export async function updateUserHealthAndIllnessState(
  db,
  rawUserId,
  updates = {},
  timeZone = DEFAULT_APP_TIMEZONE
) {
  const userId = assertValidUserId(rawUserId);
  const current = await loadUserNutritionState(db, userId, timeZone);

  const validGenders = ['male', 'female', 'other'];
  const validJobs = ['desk', 'light_active', 'standing', 'physical'];
  const validActivities = ['sedentary', 'light', 'moderate', 'very', 'athlete'];
  const validGoals = ['lose', 'maintain', 'recomp', 'gain'];
  const validIllness = ILLNESS_OPTIONS.map((i) => i.id);

  const nextBio = { ...current.profile.biometrics };
  if (updates.age !== undefined) {
    const a = Math.round(Number(updates.age));
    if (!Number.isFinite(a) || a < 13 || a > 100) throw new Error('age must be between 13 and 100.');
    nextBio.age = a;
  }
  if (updates.gender !== undefined) {
    const g = String(updates.gender).toLowerCase().trim();
    if (!validGenders.includes(g)) throw new Error('gender must be male, female, or other.');
    nextBio.gender = g;
  }
  if (updates.heightCm !== undefined) {
    const h = Number(updates.heightCm);
    if (!Number.isFinite(h) || h < 100 || h > 240) throw new Error('heightCm must be between 100 and 240.');
    nextBio.heightCm = Math.round(h * 10) / 10;
  }
  if (updates.weightKg !== undefined) {
    const w = Number(updates.weightKg);
    if (!Number.isFinite(w) || w < 30 || w > 250) throw new Error('weightKg must be between 30 and 250.');
    nextBio.weightKg = Math.round(w * 10) / 10;
  }
  if (updates.jobType !== undefined) {
    const j = String(updates.jobType).toLowerCase().trim();
    if (!validJobs.includes(j)) throw new Error(`jobType must be one of: ${validJobs.join(', ')}`);
    nextBio.jobType = j;
  }
  if (updates.activityLevel !== undefined) {
    const act = String(updates.activityLevel).toLowerCase().trim();
    if (!validActivities.includes(act)) {
      throw new Error(`activityLevel must be one of: ${validActivities.join(', ')}`);
    }
    nextBio.activityLevel = act;
  }
  if (updates.goal !== undefined) {
    const gl = String(updates.goal).toLowerCase().trim();
    if (!validGoals.includes(gl)) throw new Error(`goal must be one of: ${validGoals.join(', ')}`);
    nextBio.goal = gl;
  }

  let nextConditions = [...current.profile.healthConditions];
  if (Array.isArray(updates.healthConditions)) {
    nextConditions = updates.healthConditions
      .map((c) => {
        const lower = String(c).toLowerCase().trim();
        return HEALTH_CONDITIONS.find((hc) => hc.toLowerCase().includes(lower)) || null;
      })
      .filter(Boolean);
    nextConditions = Array.from(new Set(nextConditions));
  }

  let nextAllergies = [...current.profile.allergies];
  if (Array.isArray(updates.allergies)) {
    nextAllergies = updates.allergies
      .slice(0, 20)
      .map((a) => {
        const clean = sanitizePlainText(a, 40);
        const lower = clean.toLowerCase();
        return ALLERGY_OPTIONS.find((ao) => ao.toLowerCase() === lower) || clean;
      })
      .filter(Boolean);
    nextAllergies = Array.from(new Set(nextAllergies));
  }

  let nextIllnessMode = current.profile.illnessMode;
  let illnessChanged = false;
  if (updates.illnessMode !== undefined) {
    const im = String(updates.illnessMode).toLowerCase().trim();
    if (!validIllness.includes(im)) {
      throw new Error(`illnessMode must be one of: ${validIllness.join(', ')}`);
    }
    illnessChanged = im !== nextIllnessMode;
    nextIllnessMode = im;
  }

  const nextProfile = {
    ...current.profile,
    illnessMode: nextIllnessMode,
    biometrics: nextBio,
    healthConditions: nextConditions,
    allergies: nextAllergies,
  };

  const nextTargets = calculateNutritionPlan(nextBio, nextConditions);

  const safeNamePatch = updates.name ? sanitizePlainText(updates.name, 80) : '';
  const [profUpdateRes, healthUpsertRes, targetsUpsertRes] = await Promise.all([
    db
      .from('user_profiles')
      .update({
        illness_mode: nextIllnessMode,
        ...(safeNamePatch
          ? { name: safeNamePatch, avatar_initials: deriveInitials(safeNamePatch) }
          : {}),
      })
      .eq('user_id', userId),
    db
      .from('user_health_profiles')
      .upsert(mapHealthProfileToRow(userId, nextProfile), { onConflict: 'user_id' }),
    db
      .from('nutrition_targets')
      .upsert(mapTargetsToRow(userId, nextTargets), { onConflict: 'user_id' }),
  ]);

  if (profUpdateRes.error) throw new Error(`Failed updating user_profiles: ${profUpdateRes.error.message}`);
  if (healthUpsertRes.error) throw new Error(`Failed saving user_health_profiles: ${healthUpsertRes.error.message}`);
  if (targetsUpsertRes.error) throw new Error(`Failed saving nutrition_targets: ${targetsUpsertRes.error.message}`);

  let mealPlanAdapted = false;
  if (illnessChanged || updates.regenerateMealPlan === true) {
    const freshPlan = buildPureWeeklyMealPlan({
      allergies: nextAllergies,
      illnessMode: nextIllnessMode,
      findAllergyConflictsFn: findAllergyConflicts,
    });
    await saveCompleteMealPlanForUser(db, userId, freshPlan);
    mealPlanAdapted = true;
  }

  return {
    profile: nextProfile,
    nutritionTargets: nextTargets,
    mealPlanAdapted,
  };
}

/**
 * Queries real `public.food_logs` over any preset or custom date range (zero synthetic wave data).
 */
export async function getCalorieAndMealHistory(
  db,
  rawUserId,
  { preset = 'last_7_days', startDate, endDate, mealType, timeZone = DEFAULT_APP_TIMEZONE } = {}
) {
  const userId = assertValidUserId(rawUserId);
  const { fromISO, toISO, todayISO, totalDays } = resolveDateWindow({
    preset,
    startDate,
    endDate,
    timeZone,
  });

  const userState = await loadUserNutritionState(db, userId, timeZone);
  const targetKcal = userState.nutritionTargets.targetCalories;

  let query = db
    .from('food_logs')
    .select('*')
    .eq('user_id', userId)
    .gte('logged_date', fromISO)
    .lte('logged_date', toISO)
    .order('logged_date', { ascending: false })
    .order('created_at', { ascending: false });

  if (mealType) {
    query = query.eq('meal_type', normalizeMealSlot(mealType));
  }

  const { data: rows, error } = await query;
  if (error) throw new Error(`Failed querying food_logs: ${error.message}`);

  const logs = (rows || []).map(mapFoodLogRowToState);

  const byDateMap = new Map();
  const bySlotTotals = {
    Breakfast: { count: 0, calories: 0, proteinG: 0 },
    Lunch: { count: 0, calories: 0, proteinG: 0 },
    Snack: { count: 0, calories: 0, proteinG: 0 },
    Dinner: { count: 0, calories: 0, proteinG: 0 },
  };
  const dishFreqMap = new Map();

  let totalCalories = 0;
  let totalProteinG = 0;
  let totalCarbsG = 0;
  let totalFatG = 0;
  let totalFiberG = 0;

  logs.forEach((entry) => {
    totalCalories += entry.calories;
    totalProteinG += entry.proteinG;
    totalCarbsG += entry.carbsG;
    totalFatG += entry.fatG;
    totalFiberG += entry.fiberG;

    const slot = normalizeMealSlot(entry.mealType);
    bySlotTotals[slot].count += 1;
    bySlotTotals[slot].calories += entry.calories;
    bySlotTotals[slot].proteinG += entry.proteinG;

    const freq = dishFreqMap.get(entry.name) || { name: entry.name, count: 0, totalCalories: 0 };
    freq.count += 1;
    freq.totalCalories += entry.calories;
    dishFreqMap.set(entry.name, freq);

    if (!byDateMap.has(entry.dateISO)) {
      byDateMap.set(entry.dateISO, {
        dateISO: entry.dateISO,
        calories: 0,
        proteinG: 0,
        carbsG: 0,
        fatG: 0,
        fiberG: 0,
        entriesCount: 0,
        meals: [],
      });
    }
    const dayBucket = byDateMap.get(entry.dateISO);
    dayBucket.calories += entry.calories;
    dayBucket.proteinG += entry.proteinG;
    dayBucket.carbsG += entry.carbsG;
    dayBucket.fatG += entry.fatG;
    dayBucket.fiberG += entry.fiberG;
    dayBucket.entriesCount += 1;
    dayBucket.meals.push({
      id: entry.id,
      name: entry.name,
      mealType: entry.mealType,
      portion: entry.portion,
      calories: entry.calories,
      proteinG: entry.proteinG,
      carbsG: entry.carbsG,
      fatG: entry.fatG,
      fiberG: entry.fiberG,
      timeLabel: entry.timeLabel,
      source: entry.source,
    });
  });

  const loggedDays = Array.from(byDateMap.values()).map((d) => ({
    ...d,
    targetCalories: targetKcal,
    deltaFromTargetKcal: d.calories - targetKcal,
    status:
      d.calories > targetKcal * 1.1
        ? 'over_target'
        : d.calories < targetKcal * 0.75
          ? 'under_target'
          : 'on_track',
  }));

  const activeLoggedDaysCount = loggedDays.length;
  const topFoods = Array.from(dishFreqMap.values())
    .sort((a, b) => b.count - a.count || b.totalCalories - a.totalCalories)
    .slice(0, 6);

  return {
    window: {
      fromISO,
      toISO,
      todayISO,
      calendarDaysInWindow: totalDays,
      activeLoggedDays: activeLoggedDaysCount,
      unloggedDays: Math.max(0, totalDays - activeLoggedDaysCount),
    },
    dailyTargets: {
      targetCalories: targetKcal,
      proteinG: userState.nutritionTargets.proteinG,
      carbsG: userState.nutritionTargets.carbsG,
      fatG: userState.nutritionTargets.fatG,
      fiberG: userState.nutritionTargets.fiberG,
    },
    summary: {
      totalMealsLogged: logs.length,
      totalCalories,
      totalProteinG,
      totalCarbsG,
      totalFatG,
      totalFiberG,
      avgCaloriesPerLoggedDay: activeLoggedDaysCount
        ? Math.round(totalCalories / activeLoggedDaysCount)
        : 0,
      avgCaloriesAcrossCalendarWindow: Math.round(totalCalories / totalDays),
      avgProteinPerLoggedDayG: activeLoggedDaysCount
        ? Math.round(totalProteinG / activeLoggedDaysCount)
        : 0,
      targetAdherencePercentOnLoggedDays:
        activeLoggedDaysCount && targetKcal > 0
          ? Math.round((totalCalories / (activeLoggedDaysCount * targetKcal)) * 100)
          : 0,
      byMealSlot: bySlotTotals,
      topFoods,
    },
    days: loggedDays,
  };
}

/**
 * Logs 1 or more eaten food items to `public.food_logs` with 30-second duplicate retry guard.
 */
export async function logFoodEntriesForUser(
  db,
  rawUserId,
  rawItems = [],
  {
    mealType = 'Lunch',
    dateISO,
    timeLabel,
    source = 'MCP Assistant',
    allowDuplicate = false,
    allowAllergyOverride = false,
    timeZone = DEFAULT_APP_TIMEZONE,
  } = {}
) {
  const userId = assertValidUserId(rawUserId);
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    throw new Error('At least one food item is required to log.');
  }
  if (rawItems.length > 15) {
    throw new Error('Maximum 15 food items can be logged in a single call.');
  }

  const userState = await loadUserNutritionState(db, userId, timeZone);
  const targetDateISO =
    dateISO && ISO_DATE_REGEX.test(String(dateISO).trim())
      ? String(dateISO).trim()
      : getDateISOInTimeZone(new Date(), timeZone);
  const effectiveTimeLabel = timeLabel || getTimeLabelInTimeZone(new Date(), timeZone);
  const normalizedMeal = normalizeMealSlot(mealType);

  const groundedList = rawItems.map((it) =>
    groundFoodItemInput({
      ...it,
      mealType: it.mealType || normalizedMeal,
    })
  );

  // Allergy safety check
  const allergyWarnings = [];
  groundedList.forEach((g) => {
    const conflicts = findAllergyConflicts(g.allergens, userState.profile.allergies);
    if (conflicts.length > 0) {
      allergyWarnings.push({
        food: g.name,
        conflicts,
      });
    }
  });

  if (allergyWarnings.length > 0 && !allowAllergyOverride) {
    return {
      logged: false,
      blockedByAllergyGuard: true,
      allergyWarnings,
      message:
        'Allergy conflict detected against user profile! Confirm with the user before setting allowAllergyOverride: true, or log an allergy-safe swap instead.',
    };
  }

  // 30-second duplicate write guard against accidental LLM retries
  let recentRows = [];
  if (!allowDuplicate) {
    const thirtySecAgoISO = new Date(Date.now() - 30_000).toISOString();
    const { data: recent } = await db
      .from('food_logs')
      .select('id, name, meal_type, calories, logged_date')
      .eq('user_id', userId)
      .eq('logged_date', targetDateISO)
      .gte('created_at', thirtySecAgoISO);
    recentRows = recent || [];
  }

  const rowsToInsert = [];
  const skippedDuplicates = [];

  groundedList.forEach((g) => {
    const isDup =
      !allowDuplicate &&
      recentRows.some(
        (r) =>
          r.name.toLowerCase() === g.name.toLowerCase() &&
          r.meal_type === g.mealType &&
          Number(r.calories) === g.calories
      );

    if (isDup) {
      skippedDuplicates.push(g.name);
      return;
    }

    rowsToInsert.push(
      mapFoodLogToRow(userId, {
        name: g.name,
        mealType: g.mealType,
        calories: g.calories,
        proteinG: g.proteinG,
        carbsG: g.carbsG,
        fatG: g.fatG,
        fiberG: g.fiberG,
        portion: g.portion,
        image: '',
        confidence: g.confidence,
        allergens: g.allergens,
        dateISO: targetDateISO,
        timeLabel: effectiveTimeLabel,
        source,
      })
    );
  });

  let insertedEntries = [];
  if (rowsToInsert.length > 0) {
    const { data: inserted, error } = await db
      .from('food_logs')
      .insert(rowsToInsert)
      .select('*');
    if (error) throw new Error(`Failed inserting food_logs: ${error.message}`);
    insertedEntries = (inserted || []).map(mapFoodLogRowToState);
  }

  // Re-summarize target date totals
  const { data: updatedDayRows } = await db
    .from('food_logs')
    .select('*')
    .eq('user_id', userId)
    .eq('logged_date', targetDateISO);
  const dayLogs = (updatedDayRows || []).map(mapFoodLogRowToState);
  const dayTotals = summarizeDailyLogs(dayLogs, targetDateISO);

  return {
    logged: insertedEntries.length > 0,
    dateISO: targetDateISO,
    insertedCount: insertedEntries.length,
    insertedEntries,
    skippedDuplicates,
    allergyWarnings,
    dayProgress: {
      consumedCalories: dayTotals.calories,
      targetCalories: userState.nutritionTargets.targetCalories,
      remainingCalories: Math.max(0, userState.nutritionTargets.targetCalories - dayTotals.calories),
      proteinG: dayTotals.proteinG,
      carbsG: dayTotals.carbsG,
      fatG: dayTotals.fatG,
      fiberG: dayTotals.fiberG,
    },
  };
}

export async function deleteUserFoodLogById(db, rawUserId, logId) {
  const userId = assertValidUserId(rawUserId);
  const cleanLogId = String(logId || '').trim();
  if (!UUID_REGEX.test(cleanLogId)) {
    throw new Error('Valid UUID "logId" is required to delete a food log.');
  }

  const { data, error } = await db
    .from('food_logs')
    .delete()
    .eq('id', cleanLogId)
    .eq('user_id', userId)
    .select('*')
    .maybeSingle();

  if (error) throw new Error(`Failed deleting food log: ${error.message}`);
  if (!data) {
    return {
      deleted: false,
      message: 'No matching food log entry found for your account with that logId.',
    };
  }

  return {
    deleted: true,
    removedEntry: mapFoodLogRowToState(data),
  };
}

export async function saveCompleteMealPlanForUser(db, rawUserId, mealPlan) {
  const userId = assertValidUserId(rawUserId);
  const { data: planRow, error: planErr } = await db
    .from('meal_plans')
    .upsert(
      {
        user_id: userId,
        adapted_for_illness: mealPlan.adaptedForIllness || 'none',
        wellness_summary: mealPlan.wellnessSummary || '',
        generated_at: mealPlan.generatedAt || new Date().toISOString(),
      },
      { onConflict: 'user_id' }
    )
    .select('*')
    .single();

  if (planErr) throw new Error(`Failed upserting meal_plans: ${planErr.message}`);

  const itemRows = mapMealPlanItemsToRows(userId, planRow.id, mealPlan.days);
  if (itemRows.length > 0) {
    const { error: itemsErr } = await db
      .from('meal_plan_items')
      .upsert(itemRows, { onConflict: 'meal_plan_id,day_of_week,meal_slot' });
    if (itemsErr) throw new Error(`Failed upserting meal_plan_items: ${itemsErr.message}`);
  }

  return { ...mealPlan, id: planRow.id };
}

export async function getOrSeedUserMealPlan(db, rawUserId, timeZone = DEFAULT_APP_TIMEZONE) {
  const userId = assertValidUserId(rawUserId);
  const userState = await loadUserNutritionState(db, userId, timeZone);

  const { data: planRow, error: planErr } = await db
    .from('meal_plans')
    .select('*')
    .eq('user_id', userId)
    .maybeSingle();
  if (planErr) throw new Error(`Failed reading meal_plans: ${planErr.message}`);

  if (!planRow) {
    const seeded = buildPureWeeklyMealPlan({
      allergies: userState.profile.allergies,
      illnessMode: userState.profile.illnessMode,
      findAllergyConflictsFn: findAllergyConflicts,
    });
    const saved = await saveCompleteMealPlanForUser(db, userId, seeded);
    return { mealPlan: saved, userState };
  }

  const { data: itemRows, error: itemsErr } = await db
    .from('meal_plan_items')
    .select('*')
    .eq('meal_plan_id', planRow.id)
    .eq('user_id', userId);
  if (itemsErr) throw new Error(`Failed reading meal_plan_items: ${itemsErr.message}`);

  if (!itemRows || itemRows.length === 0) {
    const seeded = buildPureWeeklyMealPlan({
      allergies: userState.profile.allergies,
      illnessMode: planRow.adapted_for_illness || userState.profile.illnessMode,
      findAllergyConflictsFn: findAllergyConflicts,
    });
    const saved = await saveCompleteMealPlanForUser(db, userId, seeded);
    return { mealPlan: saved, userState };
  }

  return {
    mealPlan: mapMealPlanRowsToState(planRow, itemRows),
    userState,
  };
}

export function normalizePlannerDay(rawDay, timeZone = DEFAULT_APP_TIMEZONE) {
  const str = String(rawDay || 'today').trim();
  if (!str || str.toLowerCase() === 'today') {
    return getWeekdayShortInTimeZone(new Date(), timeZone);
  }
  if (str.toLowerCase() === 'tomorrow') {
    const tomorrow = new Date(Date.now() + 86_400_000);
    return getWeekdayShortInTimeZone(tomorrow, timeZone);
  }
  const hit = DAYS_OF_WEEK.find((d) => str.toLowerCase().startsWith(d.toLowerCase()));
  if (!hit) {
    throw new Error(`Invalid day "${rawDay}". Use Mon, Tue, Wed, Thu, Fri, Sat, Sun, today, or tomorrow.`);
  }
  return hit;
}

function normalizePlannerSlotLower(rawSlot) {
  const lower = String(rawSlot || 'lunch').trim().toLowerCase();
  if (lower === 'breakfast') return 'breakfast';
  if (lower === 'lunch') return 'lunch';
  if (lower === 'snack' || lower === 'snacks') return 'snack';
  if (lower === 'dinner') return 'dinner';
  throw new Error(`Invalid meal slot "${rawSlot}". Use breakfast, lunch, snack, or dinner.`);
}

/**
 * Dynamically assigns foods/recipes to specific meal plan slots, swaps slots, or regenerates day/week.
 */
export async function manageUserMealPlan(
  db,
  rawUserId,
  {
    action = 'set_slots',
    entries = [],
    day,
    slot,
    illnessMode,
    allowAllergyOverride = false,
    timeZone = DEFAULT_APP_TIMEZONE,
  } = {}
) {
  const userId = assertValidUserId(rawUserId);
  const { mealPlan, userState } = await getOrSeedUserMealPlan(db, userId, timeZone);
  const allergies = userState.profile.allergies;

  if (action === 'regenerate_week') {
    const validIllnessIds = ILLNESS_OPTIONS.map((i) => i.id);
    const requestedIllness = illnessMode ? String(illnessMode).toLowerCase().trim() : '';
    if (requestedIllness && !validIllnessIds.includes(requestedIllness)) {
      throw new Error(`Invalid illnessMode "${illnessMode}".`);
    }
    const effectiveIllness = requestedIllness || userState.profile.illnessMode || 'none';
    const fresh = buildPureWeeklyMealPlan({
      allergies,
      illnessMode: effectiveIllness,
      seedOffset: Math.floor(Math.random() * 6) + 1,
      findAllergyConflictsFn: findAllergyConflicts,
    });
    if (illnessMode && illnessMode !== userState.profile.illnessMode) {
      await db.from('user_profiles').update({ illness_mode: effectiveIllness }).eq('user_id', userId);
    }
    const saved = await saveCompleteMealPlanForUser(db, userId, fresh);
    return {
      updated: true,
      action: 'regenerate_week',
      adaptedForIllness: saved.adaptedForIllness,
      wellnessSummary: saved.wellnessSummary,
      days: saved.days,
    };
  }

  if (action === 'regenerate_day') {
    const targetDay = normalizePlannerDay(day, timeZone);
    const fresh = buildPureWeeklyMealPlan({
      allergies,
      illnessMode: mealPlan.adaptedForIllness || 'none',
      seedOffset: Math.floor(Math.random() * 5) + 1,
      findAllergyConflictsFn: findAllergyConflicts,
    });
    const dayMeals = fresh.days[targetDay];
    const rows = mapMealPlanItemsToRows(userId, mealPlan.id, { [targetDay]: dayMeals });
    const { error } = await db
      .from('meal_plan_items')
      .upsert(rows, { onConflict: 'meal_plan_id,day_of_week,meal_slot' });
    if (error) throw new Error(`Failed regenerating ${targetDay} meals: ${error.message}`);
    return {
      updated: true,
      action: 'regenerate_day',
      day: targetDay,
      dayMeals,
    };
  }

  if (action === 'swap_slot') {
    const targetDay = normalizePlannerDay(day, timeZone);
    const targetSlot = normalizePlannerSlotLower(slot);
    const currentMeal = mealPlan.days?.[targetDay]?.[targetSlot];
    const pool = (MEAL_CATALOG[targetSlot] || []).filter(
      (m) => findAllergyConflicts(m.allergens, allergies).length === 0
    );
    const candidates = pool.length > 0 ? pool : MEAL_CATALOG[targetSlot] || [];
    const nextMeal =
      candidates.find((m) => m.id !== currentMeal?.id && m.name !== currentMeal?.name) ||
      candidates[0];

    const rows = mapMealPlanItemsToRows(userId, mealPlan.id, {
      [targetDay]: { [targetSlot]: nextMeal },
    });
    const { error } = await db
      .from('meal_plan_items')
      .upsert(rows[0], { onConflict: 'meal_plan_id,day_of_week,meal_slot' });
    if (error) throw new Error(`Failed swapping meal slot: ${error.message}`);

    return {
      updated: true,
      action: 'swap_slot',
      day: targetDay,
      slot: targetSlot,
      previousMeal: currentMeal?.name || null,
      assignedMeal: nextMeal,
    };
  }

  // Default: action === 'set_slots' (add/assign 1 or more dishes into specific day + slot)
  const normalizedEntries =
    Array.isArray(entries) && entries.length > 0
      ? entries
      : day && slot
        ? [{ day, slot, ...entries }]
        : [];

  if (normalizedEntries.length === 0) {
    throw new Error('Provide "entries" array with { day, slot, foodName, ... } when action is "set_slots".');
  }
  if (normalizedEntries.length > 28) {
    throw new Error('Maximum 28 meal plan slots (7 days x 4 slots) can be updated in one call.');
  }

  const daysPatch = {};
  const allergyConflictsFound = [];
  const applied = [];

  normalizedEntries.forEach((item) => {
    const targetDay = normalizePlannerDay(item.day, timeZone);
    const targetSlot = normalizePlannerSlotLower(item.slot);
    const grounded = groundFoodItemInput({
      name: item.foodName || item.name,
      weightG: item.weightG,
      servings: item.servings,
      portion: item.portion,
      calories: item.calories,
      proteinG: item.proteinG,
      carbsG: item.carbsG,
      fatG: item.fatG,
      fiberG: item.fiberG,
      allergens: item.allergens,
      mealType: targetSlot,
    });

    const conflicts = findAllergyConflicts(grounded.allergens, allergies);
    if (conflicts.length > 0) {
      allergyConflictsFound.push({
        day: targetDay,
        slot: targetSlot,
        food: grounded.name,
        conflicts,
      });
    }

    if (!daysPatch[targetDay]) daysPatch[targetDay] = {};
    const mealObj = {
      id: grounded.id,
      name: grounded.name,
      calories: grounded.calories,
      proteinG: grounded.proteinG,
      carbsG: grounded.carbsG,
      fatG: grounded.fatG,
      fiberG: grounded.fiberG,
      portion: grounded.portion,
      image: '',
      allergens: grounded.allergens,
      prepMins: Math.round(clampFinite(item.prepMins, 1, 240, 18)),
      tags:
        Array.isArray(item.tags) && item.tags.length > 0
          ? item.tags.slice(0, 5).map((t) => sanitizePlainText(t, 32)).filter(Boolean)
          : ['Added via MCP'],
    };
    daysPatch[targetDay][targetSlot] = mealObj;
    applied.push({ day: targetDay, slot: targetSlot, meal: mealObj });
  });

  if (allergyConflictsFound.length > 0 && !allowAllergyOverride) {
    return {
      updated: false,
      blockedByAllergyGuard: true,
      allergyConflicts: allergyConflictsFound,
      message:
        'Requested meal conflicts with user allergies! Ask user for confirmation before passing allowAllergyOverride: true, or choose an allergy-safe dish.',
    };
  }

  const upsertRows = mapMealPlanItemsToRows(userId, mealPlan.id, daysPatch);
  const { error } = await db
    .from('meal_plan_items')
    .upsert(upsertRows, { onConflict: 'meal_plan_id,day_of_week,meal_slot' });
  if (error) throw new Error(`Failed updating meal plan slots: ${error.message}`);

  await db
    .from('meal_plans')
    .update({ generated_at: new Date().toISOString() })
    .eq('id', mealPlan.id)
    .eq('user_id', userId);

  return {
    updated: true,
    action: 'set_slots',
    slotsUpdatedCount: applied.length,
    applied,
    allergyWarnings: allergyConflictsFound,
  };
}

// ============================================================================
// FitJourney Workout, Exercise, Measurement & Recovery Operations
// ============================================================================

export async function getFitJourneyOverviewAndHistory(
  db,
  rawUserId,
  { preset = 'last_7_days', startDate, endDate, timeZone = DEFAULT_APP_TIMEZONE } = {}
) {
  const userId = assertValidUserId(rawUserId);
  const { fromISO, toISO, todayISO, totalDays } = resolveDateWindow({
    preset,
    startDate,
    endDate,
    timeZone,
  });
  const todayWeekday = getWeekdayShortInTimeZone(new Date(), timeZone);

  const [
    exProfileRes,
    activeProgRes,
    workoutLogsRes,
    burnLogsRes,
    measureRes,
    recoveryRes,
    foodLogsRes,
  ] = await Promise.all([
    db.from('exercise_profiles').select('*').eq('user_id', userId).maybeSingle(),
    db
      .from('workout_programs')
      .select('*')
      .eq('user_id', userId)
      .eq('is_active', true)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
    db
      .from('workout_logs')
      .select('*')
      .eq('user_id', userId)
      .gte('workout_date', fromISO)
      .lte('workout_date', toISO)
      .order('workout_date', { ascending: false }),
    db
      .from('activity_calorie_logs')
      .select('*')
      .eq('user_id', userId)
      .gte('logged_date', fromISO)
      .lte('logged_date', toISO)
      .order('logged_date', { ascending: false }),
    db
      .from('body_measurements')
      .select('*')
      .eq('user_id', userId)
      .order('measured_date', { ascending: false })
      .limit(12),
    db
      .from('recovery_logs')
      .select('*')
      .eq('user_id', userId)
      .gte('logged_date', fromISO)
      .lte('logged_date', toISO)
      .order('logged_date', { ascending: false }),
    db
      .from('food_logs')
      .select('calories, logged_date')
      .eq('user_id', userId)
      .gte('logged_date', fromISO)
      .lte('logged_date', toISO),
  ]);

  if (isMissingTableError(exProfileRes.error)) {
    return {
      migrated: false,
      message:
        'FitJourney tables are not yet migrated in Supabase. Run supabase/migrations/002_fitjourney_schema.sql in Supabase SQL Editor.',
    };
  }
  if (exProfileRes.error) throw new Error(`Failed reading exercise_profiles: ${exProfileRes.error.message}`);

  const defaults = createDefaultFitJourneyState();
  const ep = exProfileRes.data;
  const fitnessProfile = ep
    ? {
        onboardingCompleted: Boolean(ep.onboarding_completed),
        experienceLevel: ep.experience_level || 'beginner',
        preferredDays: ep.preferred_days || ['Mon', 'Wed', 'Fri', 'Sat'],
        availableMinutes: Number(ep.available_minutes) || 30,
        equipment: ep.equipment || 'no_equipment',
        limitations: ep.limitations || [],
        readiness: ep.readiness_screening || defaults.fitnessProfile.readiness,
        targetWeightKg: ep.target_weight_kg != null ? Number(ep.target_weight_kg) : null,
      }
    : { onboardingCompleted: false, ...defaults.fitnessProfile };

  const activeProgram = activeProgRes.data?.program_snapshot || null;
  const todayScheduledWorkout = Array.isArray(activeProgram?.days)
    ? activeProgram.days.find((d) => d.dayName === todayWeekday) || null
    : null;

  const workoutLogs = (workoutLogsRes.data || []).map((r) => ({
    id: r.id,
    dateISO: r.workout_date,
    dayName: r.day_name,
    title: r.title,
    status: r.status,
    durationMinutes: Number(r.duration_minutes) || 0,
    estimatedCalories: Number(r.estimated_calories) || 0,
    difficultyFeedback: r.difficulty_feedback,
    notes: r.notes,
  }));

  const activityBurnLogs = (burnLogsRes.data || []).map((r) => ({
    id: r.id,
    dateISO: r.logged_date,
    activityName: r.activity_name,
    caloriesBurned: Number(r.calories) || 0,
    durationMinutes: Number(r.duration_minutes) || 0,
    source: r.source,
  }));

  const completedWorkouts = workoutLogs.filter((w) => w.status === 'completed');
  const totalWorkoutMinutes = completedWorkouts.reduce((s, w) => s + w.durationMinutes, 0);
  const totalBurnedFromActivityLogs = activityBurnLogs.reduce((s, a) => s + a.caloriesBurned, 0);
  const totalBurnedFallback = completedWorkouts.reduce((s, w) => s + w.estimatedCalories, 0);
  const totalCaloriesBurned = Math.max(totalBurnedFromActivityLogs, totalBurnedFallback);
  const totalCaloriesEaten = (foodLogsRes.data || []).reduce(
    (s, f) => s + (Number(f.calories) || 0),
    0
  );

  return {
    migrated: true,
    window: { fromISO, toISO, todayISO, todayWeekday, calendarDays: totalDays },
    fitnessProfile,
    todayScheduledWorkout,
    activeWeeklyProgram: activeProgram
      ? {
          name: activeProgram.name,
          weekLabel: activeProgram.weekLabel,
          deload: Boolean(activeProgram.deload),
          days: (activeProgram.days || []).map((d) => ({
            dayName: d.dayName,
            title: d.title,
            focus: d.focus,
            isRestDay: Boolean(d.isRestDay),
            isActiveRecovery: Boolean(d.isActiveRecovery),
            estimatedMinutes: d.estimatedMinutes,
            estimatedCalories: d.estimatedCalories,
            exercisesCount: Array.isArray(d.exercises) ? d.exercises.length : 0,
            exercises: (d.exercises || []).map((ex) => ({
              exerciseId: ex.exerciseId,
              name: ex.name,
              category: ex.category,
              sets: ex.sets,
              reps: ex.reps,
              durationSec: ex.durationSec,
            })),
          })),
        }
      : null,
    periodSummary: {
      completedSessionsCount: completedWorkouts.length,
      totalWorkoutMinutes,
      totalCaloriesBurned,
      totalCaloriesEaten,
      netCalorieBalance: totalCaloriesEaten - totalCaloriesBurned,
    },
    workoutLogs,
    activityBurnLogs,
    recentBodyMeasurements: (measureRes.data || []).map((m) => ({
      dateISO: m.measured_date,
      weightKg: Number(m.weight_kg),
      targetWeightKg: m.target_weight_kg != null ? Number(m.target_weight_kg) : null,
      waistCm: m.waist_cm != null ? Number(m.waist_cm) : null,
      bodyFatPct: m.body_fat_pct != null ? Number(m.body_fat_pct) : null,
      notes: m.notes || '',
    })),
    recoveryLogs: (recoveryRes.data || []).map((r) => ({
      dateISO: r.logged_date,
      sorenessLevel: Number(r.soreness_level),
      fatigueLevel: Number(r.fatigue_level),
      painReported: Boolean(r.pain_reported),
      affectedMuscles: r.affected_muscles || [],
      notes: r.notes || '',
    })),
  };
}

export async function updateFitJourneyProfileAndProgram(
  db,
  rawUserId,
  {
    experienceLevel,
    equipment,
    availableMinutes,
    preferredDays,
    limitations,
    targetWeightKg,
    regenerateProgram = true,
    deload = false,
    weekLabel = 'Week 1',
    timeZone = DEFAULT_APP_TIMEZONE,
  } = {}
) {
  const userId = assertValidUserId(rawUserId);
  const nutritionState = await loadUserNutritionState(db, userId, timeZone);

  const { data: existingEp, error: epReadErr } = await db
    .from('exercise_profiles')
    .select('*')
    .eq('user_id', userId)
    .maybeSingle();

  if (isMissingTableError(epReadErr)) {
    throw new Error(
      'FitJourney tables are missing in Supabase. Run supabase/migrations/002_fitjourney_schema.sql first.'
    );
  }
  if (epReadErr) throw new Error(`Failed reading exercise_profiles: ${epReadErr.message}`);

  const defaults = createDefaultFitJourneyState().fitnessProfile;
  const mergedProfile = {
    experienceLevel: experienceLevel || existingEp?.experience_level || defaults.experienceLevel,
    equipment: equipment || existingEp?.equipment || defaults.equipment,
    availableMinutes:
      availableMinutes !== undefined
        ? Number(availableMinutes)
        : Number(existingEp?.available_minutes) || defaults.availableMinutes,
    preferredDays: Array.isArray(preferredDays)
      ? preferredDays.filter((d) => FIT_DAYS.includes(d))
      : existingEp?.preferred_days || defaults.preferredDays,
    limitations: Array.isArray(limitations)
      ? limitations
      : existingEp?.limitations || defaults.limitations,
    readiness: existingEp?.readiness_screening || defaults.readiness,
    targetWeightKg:
      targetWeightKg !== undefined
        ? Number(targetWeightKg)
        : existingEp?.target_weight_kg != null
          ? Number(existingEp.target_weight_kg)
          : null,
  };

  const validation = validateFitnessProfile(mergedProfile);
  if (!validation.valid) {
    throw new Error(`Invalid FitJourney profile: ${validation.errors.join(' ')}`);
  }

  const { error: upsertErr } = await db.from('exercise_profiles').upsert(
    {
      user_id: userId,
      onboarding_completed: true,
      experience_level: mergedProfile.experienceLevel,
      preferred_days: mergedProfile.preferredDays,
      available_minutes: mergedProfile.availableMinutes,
      equipment: mergedProfile.equipment,
      limitations: mergedProfile.limitations,
      readiness_screening: mergedProfile.readiness,
      target_weight_kg: mergedProfile.targetWeightKg,
    },
    { onConflict: 'user_id' }
  );
  if (upsertErr) throw new Error(`Failed saving exercise_profiles: ${upsertErr.message}`);

  let generatedProgram = null;
  if (regenerateProgram) {
    const safeWeekLabel = sanitizePlainText(weekLabel || 'Week 1', 32, 'Week 1');
    generatedProgram = generateWeeklyWorkoutPlan(mergedProfile, nutritionState.profile, {
      deload: Boolean(deload),
      weekLabel: safeWeekLabel,
    });

    await db
      .from('workout_programs')
      .update({ is_active: false })
      .eq('user_id', userId)
      .eq('is_active', true);

    const { data: progRow, error: progErr } = await db
      .from('workout_programs')
      .insert({
        user_id: userId,
        name: generatedProgram.name,
        week_label: generatedProgram.weekLabel || 'Week 1',
        goal: nutritionState.profile.biometrics.goal || 'recomp',
        experience_level: mergedProfile.experienceLevel,
        equipment: mergedProfile.equipment,
        is_active: true,
        is_deload: Boolean(deload),
        program_snapshot: generatedProgram,
      })
      .select('id')
      .single();
    if (progErr) throw new Error(`Failed saving workout_programs: ${progErr.message}`);
    generatedProgram.programId = progRow?.id;
  }

  return {
    updated: true,
    fitnessProfile: mergedProfile,
    programRegenerated: Boolean(generatedProgram),
    program: generatedProgram,
  };
}

export async function logFitJourneyRecord(
  db,
  rawUserId,
  { recordType = 'workout', dateISO, timeZone = DEFAULT_APP_TIMEZONE, ...payload } = {}
) {
  const userId = assertValidUserId(rawUserId);
  const nutritionState = await loadUserNutritionState(db, userId, timeZone);
  const targetDateISO =
    dateISO && ISO_DATE_REGEX.test(String(dateISO).trim())
      ? String(dateISO).trim()
      : getDateISOInTimeZone(new Date(), timeZone);
  const dayName = getWeekdayShortInTimeZone(new Date(`${targetDateISO}T12:00:00Z`), 'UTC');

  if (recordType === 'workout' || recordType === 'activity_burn') {
    const durationMinutes = Math.max(1, Math.min(300, Math.round(Number(payload.durationMinutes) || 30)));
    const met = Math.max(1.5, Math.min(16, Number(payload.metValue) || 5.0));
    const computedBurn =
      Number(payload.caloriesBurned) > 0
        ? Math.round(Number(payload.caloriesBurned))
        : calculateMetCalories({
            met,
            weightKg: nutritionState.profile.biometrics.weightKg || 70,
            durationMinutes,
          }).calories;

    let workoutLogId = null;
    if (recordType === 'workout') {
      const validFeedback = ['too_easy', 'just_right', 'too_hard'];
      const feedback = validFeedback.includes(payload.difficultyFeedback)
        ? payload.difficultyFeedback
        : 'just_right';

      const safeTitle = sanitizePlainText(payload.title || 'Workout Session', 100, 'Workout Session');
      const safeNotes = sanitizePlainText(payload.notes || '', 400, '');
      const { data: wRow, error: wErr } = await db
        .from('workout_logs')
        .insert({
          user_id: userId,
          workout_date: targetDateISO,
          day_name: FIT_DAYS.includes(dayName) ? dayName : 'Mon',
          title: safeTitle,
          status: payload.status === 'skipped' ? 'skipped' : 'completed',
          duration_minutes: durationMinutes,
          estimated_calories: computedBurn,
          difficulty_feedback: feedback,
          notes: safeNotes,
          exercises_snapshot: Array.isArray(payload.exercises) ? payload.exercises.slice(0, 30) : [],
          completed_at: new Date().toISOString(),
        })
        .select('*')
        .single();
      if (isMissingTableError(wErr)) {
        throw new Error('FitJourney tables are missing. Run 002_fitjourney_schema.sql in Supabase.');
      }
      if (wErr) throw new Error(`Failed logging workout: ${wErr.message}`);
      workoutLogId = wRow.id;
    }

    if (payload.status !== 'skipped') {
      const safeActivityName = sanitizePlainText(
        payload.title || payload.activityName || 'Workout Session',
        100,
        'Workout Session'
      );
      const { error: aErr } = await db.from('activity_calorie_logs').insert({
        user_id: userId,
        workout_log_id: workoutLogId,
        activity_name: safeActivityName,
        calories: computedBurn,
        duration_minutes: durationMinutes,
        source: Number(payload.caloriesBurned) > 0 ? 'manual' : 'formula_estimated',
        logged_date: targetDateISO,
      });
      if (aErr && !isMissingTableError(aErr)) {
        throw new Error(`Failed logging activity_calorie_logs: ${aErr.message}`);
      }
    }

    return {
      logged: true,
      recordType,
      workoutLogId,
      dateISO: targetDateISO,
      durationMinutes,
      caloriesBurned: computedBurn,
    };
  }

  if (recordType === 'body_measurement') {
    const check = validateBodyMeasurement(payload);
    if (!check.valid) throw new Error(check.errors.join(' '));

    const { data: mRow, error: mErr } = await db
      .from('body_measurements')
      .insert({
        user_id: userId,
        measured_date: targetDateISO,
        weight_kg: Number(payload.weightKg),
        target_weight_kg: payload.targetWeightKg != null ? Number(payload.targetWeightKg) : null,
        waist_cm: payload.waistCm != null ? Number(payload.waistCm) : null,
        chest_cm: payload.chestCm != null ? Number(payload.chestCm) : null,
        arm_cm: payload.armCm != null ? Number(payload.armCm) : null,
        hip_cm: payload.hipCm != null ? Number(payload.hipCm) : null,
        body_fat_pct: payload.bodyFatPct != null ? Number(payload.bodyFatPct) : null,
        notes: sanitizePlainText(payload.notes || '', 400, ''),
      })
      .select('*')
      .single();
    if (mErr) throw new Error(`Failed logging body_measurements: ${mErr.message}`);

    // Sync weightKg to user_health_profiles + recalculate nutrition_targets for consistency
    let updatedTargets = null;
    if (payload.syncProfileWeight !== false) {
      const synced = await updateUserHealthAndIllnessState(
        db,
        userId,
        { weightKg: Number(payload.weightKg) },
        timeZone
      );
      updatedTargets = synced.nutritionTargets;
    }

    return {
      logged: true,
      recordType: 'body_measurement',
      measurement: mRow,
      recalculatedNutritionTargets: updatedTargets,
    };
  }

  if (recordType === 'recovery') {
    const soreness = Math.max(1, Math.min(5, Math.round(Number(payload.sorenessLevel) || 2)));
    const fatigue = Math.max(1, Math.min(5, Math.round(Number(payload.fatigueLevel) || 2)));

    const { data: rRow, error: rErr } = await db
      .from('recovery_logs')
      .insert({
        user_id: userId,
        logged_date: targetDateISO,
        soreness_level: soreness,
        fatigue_level: fatigue,
        pain_reported: Boolean(payload.painReported),
        affected_muscles: Array.isArray(payload.affectedMuscles)
          ? payload.affectedMuscles.slice(0, 12).map((m) => sanitizePlainText(m, 40)).filter(Boolean)
          : [],
        mobility_routine_completed: sanitizePlainText(payload.mobilityRoutineCompleted || '', 120, ''),
        notes: sanitizePlainText(payload.notes || '', 400, ''),
      })
      .select('*')
      .single();
    if (rErr) throw new Error(`Failed logging recovery_logs: ${rErr.message}`);

    return {
      logged: true,
      recordType: 'recovery',
      recovery: rRow,
    };
  }

  throw new Error(
    `Unknown recordType "${recordType}". Supported: workout, activity_burn, body_measurement, recovery.`
  );
}

export {
  RAG_FOOD_ITEMS,
  YOLO_NUTRITION_DB,
  MEAL_CATALOG,
  RECOVERY_MEALS,
  ILLNESS_OPTIONS,
  HEALTH_CONDITIONS,
  ALLERGY_OPTIONS,
  getAllSelectableFoodProfiles,
};
