// api/_lib/mcpTools.js
// Complete 15-Tool Dynamic MCP Catalog, Prompts & Resources for NutriSense + FitJourney.

import {
  FOOD_KB_CATEGORIES,
  matchDetectedFoodToRagKb,
} from '../../src/data/ragFoodRecipeKb.js';
import {
  EQUIPMENT_OPTIONS,
  EXERCISE_LIBRARY,
  LIMITATION_OPTIONS,
  MUSCLE_GROUPS,
} from '../../src/data/fitjourneyExercises.js';
import {
  getActivePriorityProfile,
  getPrioritizedMenusForFood,
} from '../../src/services/foodPriorityEngine.js';
import { findAllergyConflicts } from '../../src/utils/nutrition.js';
import {
  computeMealSlotBudget,
  normalizeMealSlot,
  recommendMealPortions,
} from '../../src/utils/portionAdvisor.js';
import {
  ALLERGY_OPTIONS,
  HEALTH_CONDITIONS,
  ILLNESS_OPTIONS,
  RAG_FOOD_ITEMS,
  RECOVERY_MEALS,
  deleteUserFoodLogById,
  getCalorieAndMealHistory,
  getFitJourneyOverviewAndHistory,
  getOrSeedUserMealPlan,
  groundFoodItemInput,
  loadUserNutritionState,
  logFitJourneyRecord,
  logFoodEntriesForUser,
  manageUserMealPlan,
  normalizePlannerDay,
  searchUnifiedFoodCatalog,
  updateFitJourneyProfileAndProgram,
  updateUserHealthAndIllnessState,
} from './mcpRepo.js';

export const MCP_TOOLS = [
  // ======================== 1. PROFILE & HEALTH STATE ========================
  {
    name: 'get_user_nutrition_context',
    description:
      'Get the authenticated NutriSense user snapshot: biometrics, BMR/TDEE/BMI, daily calorie & macro targets, allergies, clinical health conditions, active illness recovery mode, and today’s consumed vs remaining calories.',
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        timeZone: {
          type: 'string',
          description: 'IANA timezone (defaults to Asia/Dhaka)',
          default: 'Asia/Dhaka',
        },
      },
    },
  },
  {
    name: 'update_health_state',
    description:
      'Update user biometrics (weightKg, heightCm, age, goal, activityLevel), healthConditions, allergies, or illnessMode (none, fever, cold, stomach, sore_throat, fatigue). Automatically recalculates BMR/TDEE/macro targets and adapts weekly meal plan when illnessMode changes.',
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        weightKg: { type: 'number', description: 'Body weight in kg (30–250)' },
        heightCm: { type: 'number', description: 'Height in cm (100–240)' },
        age: { type: 'number', description: 'Age in years (13–100)' },
        gender: { type: 'string', enum: ['male', 'female', 'other'] },
        activityLevel: {
          type: 'string',
          enum: ['sedentary', 'light', 'moderate', 'very', 'athlete'],
        },
        jobType: {
          type: 'string',
          enum: ['desk', 'light_active', 'standing', 'physical'],
        },
        goal: {
          type: 'string',
          enum: ['lose', 'maintain', 'recomp', 'gain'],
          description: 'lose = Fat Loss, maintain = Maintain, recomp = Body Recomp, gain = Lean Muscle',
        },
        healthConditions: {
          type: 'array',
          items: { type: 'string' },
          description: `Subset of: ${HEALTH_CONDITIONS.join(', ')}`,
        },
        allergies: {
          type: 'array',
          items: { type: 'string' },
          description: `Allergens to exclude, e.g. ${ALLERGY_OPTIONS.join(', ')}`,
        },
        illnessMode: {
          type: 'string',
          enum: ['none', 'fever', 'cold', 'stomach', 'sore_throat', 'fatigue'],
          description: 'Set illness recovery mode (none = normal healthy diet)',
        },
        regenerateMealPlan: {
          type: 'boolean',
          description: 'Force regenerate 7-day meal plan with updated profile',
        },
      },
    },
  },

  // ======================== 2. FOOD NUTRITION SEARCH ========================
  {
    name: 'search_food_nutrition',
    description:
      'Search 140+ Bangladeshi, South Asian & global foods (supports English, Bangla script & Banglish queries like "kacchi", "রুই মাছ", "lal shak", "bhorta") for calories, protein, carbs, fat, fiber, sodium, iron, allergens, and personalized safety warnings for the user.',
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Food or dish name in English, Banglish, or Bangla (e.g. "Kacchi Biryani", "Bhuna Khichuri", "Rui Fish", "Chingri")',
        },
        category: {
          type: 'string',
          description: 'Optional category filter (e.g. "Fish & Seafood", "Shak & Greens", "Meat & Chicken", "Bhorta & Daal", "Rice, Ruti & Breads", "all")',
          default: 'all',
        },
        limit: { type: 'number', default: 6, description: 'Max matches to return (1–20)' },
      },
      required: ['query'],
    },
  },

  // ======================== 3. CALORIE HISTORY & FOOD LOGS ========================
  {
    name: 'get_calorie_and_meal_history',
    description:
      'Retrieve the user’s actual logged food history, total & average daily calories, macro breakdown, target adherence %, top eaten dishes, and day-by-day meal logs for the last 1 week, 30 days, today, or any custom startDate–endDate period.',
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        preset: {
          type: 'string',
          enum: ['today', 'yesterday', 'last_7_days', 'last_14_days', 'last_30_days', 'custom'],
          default: 'last_7_days',
        },
        startDate: {
          type: 'string',
          description: 'Optional start date YYYY-MM-DD (used when preset is "custom" or to override start)',
        },
        endDate: {
          type: 'string',
          description: 'Optional end date YYYY-MM-DD (defaults to today in Asia/Dhaka)',
        },
        mealType: {
          type: 'string',
          enum: ['Breakfast', 'Lunch', 'Snack', 'Dinner'],
          description: 'Optional filter for a single meal slot',
        },
        timeZone: { type: 'string', default: 'Asia/Dhaka' },
      },
    },
  },
  {
    name: 'log_food_intake',
    description:
      'Log one or multiple eaten foods into the user’s NutriSense daily food_logs. Automatically resolves Bangladeshi/global nutrition by weightG or servings from the NutriSense catalog, or uses provided custom macros, and checks user allergies.',
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    inputSchema: {
      type: 'object',
      properties: {
        items: {
          type: 'array',
          description: 'List of foods eaten in this meal',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string', description: 'Dish name (e.g. "Steamed Rice", "Rui Fish Curry")' },
              weightG: { type: 'number', description: 'Optional cooked weight in grams (e.g. 180)' },
              servings: { type: 'number', description: 'Optional serving multiplier (e.g. 1, 1.5)' },
              portion: { type: 'string', description: 'Human-readable portion label (e.g. "1 plate (220g)")' },
              calories: { type: 'number', description: 'Optional override/fallback calories if custom dish' },
              proteinG: { type: 'number' },
              carbsG: { type: 'number' },
              fatG: { type: 'number' },
              fiberG: { type: 'number' },
              allergens: { type: 'array', items: { type: 'string' } },
            },
            required: ['name'],
          },
        },
        mealType: {
          type: 'string',
          enum: ['Breakfast', 'Lunch', 'Snack', 'Dinner'],
          default: 'Lunch',
        },
        dateISO: {
          type: 'string',
          description: 'Optional YYYY-MM-DD log date (defaults to today in Asia/Dhaka)',
        },
        allowAllergyOverride: {
          type: 'boolean',
          default: false,
          description: 'Set true ONLY after user explicitly confirms logging despite an allergy warning',
        },
      },
      required: ['items'],
    },
  },
  {
    name: 'delete_food_log',
    description: 'Delete a specific food log entry from the user’s history by its UUID logId.',
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        logId: { type: 'string', description: 'UUID of the food log entry from get_calorie_and_meal_history' },
      },
      required: ['logId'],
    },
  },

  // ======================== 4. WEEKLY MEAL PLANNER ========================
  {
    name: 'get_weekly_meal_plan',
    description:
      'View the user’s adaptive 7-day meal plan (Mon–Sun across breakfast, lunch, snack, dinner) or a specific day ("today", "tomorrow", "Fri"), including daily calorie/macro totals and active illness recovery mode.',
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        day: {
          type: 'string',
          description: 'Optional filter: "all", "today", "tomorrow", or "Mon".."Sun" (default: "all")',
          default: 'all',
        },
        timeZone: { type: 'string', default: 'Asia/Dhaka' },
      },
    },
  },
  {
    name: 'manage_meal_plan',
    description:
      'Add or assign specific foods/recipes into the user’s weekly meal plan (single slot or multiple slots across days), swap a meal slot, or regenerate a single day or full week. Enforces user allergy guardrails.',
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['set_slots', 'swap_slot', 'regenerate_day', 'regenerate_week'],
          default: 'set_slots',
          description:
            'set_slots = add/replace specific meal(s); swap_slot = cycle to next safe meal; regenerate_day / regenerate_week = auto-fill balanced meals',
        },
        entries: {
          type: 'array',
          description: 'Used with action="set_slots": one or more day/slot assignments',
          items: {
            type: 'object',
            properties: {
              day: {
                type: 'string',
                description: '"today", "tomorrow", or "Mon" | "Tue" | "Wed" | "Thu" | "Fri" | "Sat" | "Sun"',
              },
              slot: {
                type: 'string',
                enum: ['breakfast', 'lunch', 'snack', 'dinner'],
              },
              foodName: {
                type: 'string',
                description: 'Dish or recipe name to add to this meal plan slot',
              },
              weightG: { type: 'number', description: 'Optional target portion in grams' },
              portion: { type: 'string', description: 'Optional portion label (e.g. "1 bowl (250g)")' },
              calories: { type: 'number', description: 'Optional custom calories if off-catalog dish' },
              proteinG: { type: 'number' },
              carbsG: { type: 'number' },
              fatG: { type: 'number' },
              fiberG: { type: 'number' },
              prepMins: { type: 'number' },
            },
            required: ['day', 'slot', 'foodName'],
          },
        },
        day: {
          type: 'string',
          description: 'Target day for swap_slot or regenerate_day (e.g. "today" or "Fri")',
        },
        slot: {
          type: 'string',
          enum: ['breakfast', 'lunch', 'snack', 'dinner'],
          description: 'Target slot for swap_slot',
        },
        illnessMode: {
          type: 'string',
          enum: ['none', 'fever', 'cold', 'stomach', 'sore_throat', 'fatigue'],
          description: 'Optional illness mode when running regenerate_week',
        },
        allowAllergyOverride: { type: 'boolean', default: false },
      },
    },
  },

  // ======================== 5. LLM VISION SCANNER BRIDGE, PORTIONS & RECIPES ========================
  {
    name: 'analyze_detected_food_plate',
    description:
      'NutriSense Scanner Intelligence Bridge for LLM Vision: When you (ChatGPT, Gemini, Claude) detect food items from a user-uploaded photo (or text plate description), pass the detected items + estimated grams here. Grounds dishes in NutriSense’s Bangladeshi food KB, computes today’s remaining meal-slot calorie budget, recommends exact personalized gram portions per item, flags allergy/clinical warnings (Diabetes, High BP, Asthma, GYM, PCOS, Anemia), suggests healthier swap items, returns top ranked recipes + Shwapno grocery links, and can optionally log the meal.',
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    inputSchema: {
      type: 'object',
      properties: {
        detectedItems: {
          type: 'array',
          description: 'Food items detected from the user’s image or meal description',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string', description: 'Detected dish/item name (e.g. "White Rice", "Beef Kala Bhuna", "Masoor Dal")' },
              estimatedWeightG: { type: 'number', description: 'Visual estimated weight in grams on the plate (e.g. 240)' },
              confidence: { type: 'number', description: 'Detection confidence 0–100', default: 92 },
              calories: { type: 'number', description: 'Fallback calories if novel non-South-Asian dish' },
              proteinG: { type: 'number' },
              carbsG: { type: 'number' },
              fatG: { type: 'number' },
              fiberG: { type: 'number' },
              allergens: { type: 'array', items: { type: 'string' } },
            },
            required: ['name'],
          },
        },
        mealSlot: {
          type: 'string',
          enum: ['Breakfast', 'Lunch', 'Snack', 'Dinner'],
          default: 'Lunch',
        },
        includeRecipes: {
          type: 'boolean',
          default: true,
          description: 'Include top personalized healthy recipe variations & Shwapno ingredient links',
        },
        autoLog: {
          type: 'boolean',
          default: false,
          description: 'Set true ONLY if the user explicitly asked to log the scanned meal right away',
        },
        useRecommendedPortionsForLog: {
          type: 'boolean',
          default: true,
          description: 'When autoLog=true, log the advisor’s recommended gram portions (true) or raw detected portions (false)',
        },
      },
      required: ['detectedItems'],
    },
  },
  {
    name: 'get_smart_food_recommendations',
    description:
      'Recommend the best Bangladeshi & healthy meal options with exact gram portions for a target mealSlot (Breakfast, Lunch, Snack, Dinner) tailored to the user’s remaining calories today, protein needs, allergies, health conditions (Diabetes, Hypertension, Asthma, GYM, PCOS, Anemia), and active illness mode.',
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        mealSlot: {
          type: 'string',
          enum: ['Breakfast', 'Lunch', 'Snack', 'Dinner'],
          default: 'Lunch',
        },
        category: {
          type: 'string',
          description: 'Optional category focus (e.g. "Fish & Seafood", "Meat & Chicken", "Shak & Greens", "Eggs & Dairy", "all")',
          default: 'all',
        },
        limit: { type: 'number', default: 5, description: 'Number of recommended dishes (1–10)' },
      },
    },
  },
  {
    name: 'get_personalized_recipes_and_grocery',
    description:
      'Get 5 clinical & fitness priority-ranked recipe variations (Diabetic Low-GI, BP Low-Sodium, Asthma Warm Soothing, GYM High-Protein, Allergy-Safe Swap) for any food item, complete with match %, step-by-step cooking instructions, health tips, and Shwapno online grocery shopping links.',
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        foodQuery: {
          type: 'string',
          description: 'Dish or main ingredient name (e.g. "Rui Fish", "Chicken", "Khichuri", "Lal Shak", "Egg", "Oats")',
        },
        maxRecipes: {
          type: 'number',
          default: 5,
          description: 'Number of ranked recipe variations to return (1–6)',
        },
      },
      required: ['foodQuery'],
    },
  },

  // ======================== 6. FITJOURNEY WORKOUT & BODY SUITE ========================
  {
    name: 'get_fitjourney_overview_and_history',
    description:
      'Get the user’s FitJourney fitness profile, active 7-day workout schedule, today’s scheduled workout, completed workout sessions, exercise calories burned, net calorie balance (Food Eaten minus Exercise Burned), body measurements trend, and muscle recovery logs.',
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        preset: {
          type: 'string',
          enum: ['today', 'last_7_days', 'last_14_days', 'last_30_days', 'custom'],
          default: 'last_7_days',
        },
        startDate: { type: 'string', description: 'Optional YYYY-MM-DD' },
        endDate: { type: 'string', description: 'Optional YYYY-MM-DD' },
        timeZone: { type: 'string', default: 'Asia/Dhaka' },
      },
    },
  },
  {
    name: 'search_exercise_library',
    description:
      'Search NutriSense FitJourney’s structured exercise library by muscle group, equipment tier, category, or keyword—automatically flagging joint/injury contraindications against the user’s saved limitations and returning sets/reps, MET burn rate, form cues, and safe alternatives.',
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Optional exercise keyword (e.g. "squat", "push", "plank", "mobility")' },
        primaryMuscle: {
          type: 'string',
          enum: ['chest', 'shoulders', 'arms', 'abs', 'back', 'glutes', 'quads', 'hamstrings', 'calves'],
        },
        equipment: {
          type: 'string',
          enum: ['no_equipment', 'home_equipment', 'dumbbells', 'resistance_bands', 'full_gym'],
        },
        category: {
          type: 'string',
          enum: ['Strength', 'Cardio', 'Mobility', 'Warm-up', 'Cool-down', 'Recovery'],
        },
        limit: { type: 'number', default: 8 },
      },
    },
  },
  {
    name: 'manage_fitjourney_workout_plan',
    description:
      'Update the user’s FitJourney fitness preferences (experienceLevel, equipment, availableMinutes, preferredDays, joint limitations, targetWeightKg) and generate/save a personalized 7-day weekly workout program (or deload recovery week) in Supabase.',
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        experienceLevel: { type: 'string', enum: ['beginner', 'intermediate', 'advanced'] },
        equipment: {
          type: 'string',
          enum: ['no_equipment', 'home_equipment', 'dumbbells', 'resistance_bands', 'full_gym'],
        },
        availableMinutes: { type: 'number', description: 'Minutes per session (15–120)' },
        preferredDays: {
          type: 'array',
          items: { type: 'string', enum: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] },
          description: '1 to 6 workout days per week (at least 1 rest day preserved)',
        },
        limitations: {
          type: 'array',
          items: { type: 'string', enum: ['knee', 'lower_back', 'shoulder', 'wrist', 'high_impact'] },
        },
        targetWeightKg: { type: 'number' },
        deload: { type: 'boolean', default: false, description: 'Generate a lighter deload recovery week' },
        weekLabel: { type: 'string', default: 'Week 1' },
        regenerateProgram: { type: 'boolean', default: true },
      },
    },
  },
  {
    name: 'log_workout_measurement_or_recovery',
    description:
      'Log a completed FitJourney workout session (auto-calculating MET calories burned), standalone cardio/activity calorie burn, body measurement check-in (weightKg, waistCm, bodyFatPct — syncing nutrition targets), or muscle soreness/fatigue recovery log.',
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    inputSchema: {
      type: 'object',
      properties: {
        recordType: {
          type: 'string',
          enum: ['workout', 'activity_burn', 'body_measurement', 'recovery'],
          default: 'workout',
        },
        dateISO: { type: 'string', description: 'Optional YYYY-MM-DD (defaults to today in Asia/Dhaka)' },
        title: { type: 'string', description: 'Workout or activity name (e.g. "Upper Body Strength", "Brisk Evening Walk")' },
        durationMinutes: { type: 'number', description: 'Duration in minutes (for workout / activity_burn)' },
        metValue: { type: 'number', description: 'Optional MET intensity (default 5.0; e.g. 3.5 walk, 6.0 strength, 8.0 run)' },
        caloriesBurned: { type: 'number', description: 'Optional explicit calories burned override' },
        difficultyFeedback: { type: 'string', enum: ['too_easy', 'just_right', 'too_hard'] },
        weightKg: { type: 'number', description: 'Body weight in kg (required when recordType="body_measurement")' },
        targetWeightKg: { type: 'number' },
        waistCm: { type: 'number' },
        chestCm: { type: 'number' },
        armCm: { type: 'number' },
        hipCm: { type: 'number' },
        bodyFatPct: { type: 'number' },
        sorenessLevel: { type: 'number', description: '1 (fresh) to 5 (very sore) for recordType="recovery"' },
        fatigueLevel: { type: 'number', description: '1 (energized) to 5 (exhausted) for recordType="recovery"' },
        painReported: { type: 'boolean' },
        affectedMuscles: { type: 'array', items: { type: 'string' } },
        notes: { type: 'string' },
      },
      required: ['recordType'],
    },
  },
];

export const MCP_RESOURCES = [
  {
    uri: 'nutrisense://catalog/bangladeshi-foods',
    name: 'NutriSense 105+ Bangladeshi & Global Food Catalog Summary',
    mimeType: 'application/json',
    description:
      'Categories, calorie/macro baselines, sodium/iron markers, and allergen metadata across 105+ Bangladeshi & global foods.',
  },
  {
    uri: 'nutrisense://rules/clinical-and-recovery',
    name: 'Clinical Nutrition, Illness Recovery & FitJourney Safety Guidelines',
    mimeType: 'application/json',
    description:
      'Dietary protocols for 5 illness recovery states, 7 clinical health conditions, meal-slot budget ratios, and FitJourney exercise safety tiers.',
  },
];

export const MCP_PROMPTS = [
  {
    name: 'scan-food-photo',
    description:
      'Analyze a food photo uploaded in chat using NutriSense’s clinical Portion Advisor, allergy guardrails, healthier swaps, and priority recipes.',
    arguments: [
      {
        name: 'mealSlot',
        description: 'Breakfast, Lunch, Snack, or Dinner (default: Lunch)',
        required: false,
      },
    ],
  },
  {
    name: 'weekly-nutrition-and-fitness-audit',
    description:
      'Review the user’s last 7 days of food logs, calorie/macro adherence, and FitJourney workouts to deliver personalized coaching.',
    arguments: [],
  },
];

export function isWriteToolCall(toolName, args = {}) {
  switch (toolName) {
    case 'update_health_state':
    case 'log_food_intake':
    case 'delete_food_log':
    case 'manage_meal_plan':
    case 'manage_fitjourney_workout_plan':
    case 'log_workout_measurement_or_recovery':
      return true;
    case 'analyze_detected_food_plate':
      return Boolean(args?.autoLog);
    default:
      return false;
  }
}

export function readMcpResource(uri) {
  if (uri === 'nutrisense://catalog/bangladeshi-foods') {
    return {
      totalFoodsInRagKb: RAG_FOOD_ITEMS.length,
      categories: FOOD_KB_CATEGORIES,
      sampleFoods: RAG_FOOD_ITEMS.map((f) => ({
        id: f.id,
        name: f.name,
        category: f.category,
        calories: f.calories,
        proteinG: f.proteinG,
        carbsG: f.carbsG,
        fatG: f.fatG,
        fiberG: f.fiberG,
        sodiumMg: f.sodiumMg,
        ironMg: f.ironMg,
        allergens: f.allergens,
      })),
    };
  }

  if (uri === 'nutrisense://rules/clinical-and-recovery') {
    return {
      supportedHealthConditions: HEALTH_CONDITIONS,
      supportedAllergens: ALLERGY_OPTIONS,
      illnessRecoveryModes: ILLNESS_OPTIONS,
      mealSlotCalorieShares: { Breakfast: '25%', Lunch: '35%', Snack: '10%', Dinner: '30%' },
      fitJourneyEquipmentTiers: EQUIPMENT_OPTIONS,
      fitJourneyLimitations: LIMITATION_OPTIONS,
      fitJourneyMuscleGroups: MUSCLE_GROUPS,
      disclaimer:
        'NutriSense provides informational nutrition and fitness guidance only — not medical diagnosis or treatment.',
    };
  }

  return null;
}

export function getMcpPromptPayload(name, args = {}) {
  if (name === 'scan-food-photo') {
    const slot = normalizeMealSlot(args?.mealSlot || 'Lunch');
    return {
      description: `NutriSense Vision Plate Scanner workflow for ${slot}`,
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: `Inspect the attached food image carefully. Identify every distinct dish or side item on the plate (using authentic Bangladeshi/South Asian or global names where applicable) and estimate each item's cooked weight in grams. Then call the NutriSense MCP tool "analyze_detected_food_plate" with mealSlot="${slot}", includeRecipes=true, and autoLog=false. Present my today's calorie budget, exact recommended gram portions per item, any allergy/health warnings, recommended swaps, and top recipes—then ask if I want you to log it or add it to my meal plan.`,
          },
        },
      ],
    };
  }

  if (name === 'weekly-nutrition-and-fitness-audit') {
    return {
      description: '7-day NutriSense + FitJourney holistic progress review',
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: 'Call "get_user_nutrition_context", "get_calorie_and_meal_history" (preset="last_7_days"), and "get_fitjourney_overview_and_history" (preset="last_7_days"). Summarize my calorie & protein consistency, net calorie balance, top foods, workout adherence, and give me 3 practical adjustments for next week.',
          },
        },
      ],
    };
  }

  return null;
}

function formatToolJson(payload) {
  return {
    content: [
      {
        type: 'text',
        text: JSON.stringify(payload, null, 2),
      },
    ],
  };
}

/**
 * Executes an authenticated MCP tool call strictly scoped to `authContext.userId`.
 */
export async function executeAuthenticatedMcpTool(toolName, args = {}, authContext) {
  const { db, userId } = authContext;
  const timeZone = args?.timeZone || 'Asia/Dhaka';

  switch (toolName) {
    // 1. User Snapshot
    case 'get_user_nutrition_context': {
      const state = await loadUserNutritionState(db, userId, timeZone);
      const priorityFlags = getActivePriorityProfile(state.profile);
      return formatToolJson({
        todayISO: state.todayISO,
        todayWeekday: state.todayWeekday,
        timeZone: state.timeZone,
        hasCompletedOnboarding: state.hasSavedHealthProfile,
        profile: {
          name: state.profile.name,
          illnessMode: state.profile.illnessMode,
          biometrics: state.profile.biometrics,
          healthConditions: state.profile.healthConditions,
          allergies: state.profile.allergies,
          activeClinicalPillars: priorityFlags,
        },
        dailyTargets: state.nutritionTargets,
        todayProgress: {
          mealsLoggedCount: state.todaySummary.count,
          consumedCalories: state.todaySummary.calories,
          remainingCalories: state.todaySummary.remainingCalories,
          overCalories: state.todaySummary.overCalories,
          proteinG: state.todaySummary.proteinG,
          carbsG: state.todaySummary.carbsG,
          fatG: state.todaySummary.fatG,
          fiberG: state.todaySummary.fiberG,
          todayMeals: state.foodLogs.map((l) => ({
            id: l.id,
            mealType: l.mealType,
            name: l.name,
            portion: l.portion,
            calories: l.calories,
            proteinG: l.proteinG,
            timeLabel: l.timeLabel,
          })),
        },
      });
    }

    // 2. Update Health / Biometrics / Illness Mode
    case 'update_health_state': {
      const updated = await updateUserHealthAndIllnessState(db, userId, args, timeZone);
      return formatToolJson({
        updated: true,
        profile: updated.profile,
        recalculatedTargets: updated.nutritionTargets,
        weeklyMealPlanAdapted: updated.mealPlanAdapted,
      });
    }

    // 3. Search 140+ Foods with Personalized Safety Assessment
    case 'search_food_nutrition': {
      const state = await loadUserNutritionState(db, userId, timeZone);
      const matches = searchUnifiedFoodCatalog(args.query, {
        category: args.category || 'all',
        limit: args.limit || 6,
      });

      const enriched = matches.map((food) => {
        const allergyConflicts = findAllergyConflicts(food.allergens, state.profile.allergies);
        const clinicalNotes = [];
        if (allergyConflicts.length > 0) {
          clinicalNotes.push(`ALLERGY ALERT: Contains ${allergyConflicts.join(', ')}`);
        }
        if (state.profile.healthConditions.includes('Hypertension') && food.sodiumMg >= 450) {
          clinicalNotes.push(`High sodium (${food.sodiumMg}mg) — moderate portion for Blood Pressure`);
        }
        if (
          state.profile.healthConditions.includes('Diabetes / Blood Sugar') &&
          food.carbsG >= 45 &&
          food.fiberG < 4
        ) {
          clinicalNotes.push('Higher glycemic carb load — pair with fiber/protein or reduce rice portion');
        }
        if (state.profile.healthConditions.includes('Anemia') && food.ironMg >= 2.5) {
          clinicalNotes.push(`Good iron source (${food.ironMg}mg Fe) supporting Anemia target`);
        }
        return {
          ...food,
          safeForUserAllergies: allergyConflicts.length === 0,
          allergyConflicts,
          personalizedNotes: clinicalNotes,
          percentOfUserDailyCalories: Math.round(
            (food.calories / Math.max(1200, state.nutritionTargets.targetCalories)) * 100
          ),
        };
      });

      return formatToolJson({
        query: args.query,
        matchesCount: enriched.length,
        userContext: {
          dailyTargetCalories: state.nutritionTargets.targetCalories,
          remainingTodayCalories: state.todaySummary.remainingCalories,
          allergies: state.profile.allergies,
          healthConditions: state.profile.healthConditions,
        },
        foods: enriched,
      });
    }

    // 4. Period Calorie & Meal History Analytics
    case 'get_calorie_and_meal_history': {
      const report = await getCalorieAndMealHistory(db, userId, {
        preset: args.preset || 'last_7_days',
        startDate: args.startDate,
        endDate: args.endDate,
        mealType: args.mealType,
        timeZone,
      });
      return formatToolJson(report);
    }

    // 5. Log Food Intake
    case 'log_food_intake': {
      const res = await logFoodEntriesForUser(db, userId, args.items, {
        mealType: args.mealType || 'Lunch',
        dateISO: args.dateISO,
        source: 'MCP Assistant',
        allowAllergyOverride: Boolean(args.allowAllergyOverride),
        timeZone,
      });
      return formatToolJson(res);
    }

    // 6. Delete Food Log
    case 'delete_food_log': {
      const res = await deleteUserFoodLogById(db, userId, args.logId);
      return formatToolJson(res);
    }

    // 7. Get Weekly Meal Plan
    case 'get_weekly_meal_plan': {
      const { mealPlan, userState } = await getOrSeedUserMealPlan(db, userId, timeZone);
      const reqDay = String(args.day || 'all').trim();

      const summarizeDay = (dayKey, slotsObj = {}) => {
        const meals = Object.values(slotsObj).filter(Boolean);
        return {
          day: dayKey,
          totals: {
            calories: meals.reduce((s, m) => s + (Number(m.calories) || 0), 0),
            proteinG: meals.reduce((s, m) => s + (Number(m.proteinG) || 0), 0),
            carbsG: meals.reduce((s, m) => s + (Number(m.carbsG) || 0), 0),
            fatG: meals.reduce((s, m) => s + (Number(m.fatG) || 0), 0),
            fiberG: meals.reduce((s, m) => s + (Number(m.fiberG) || 0), 0),
          },
          slots: slotsObj,
        };
      };

      if (reqDay.toLowerCase() !== 'all') {
        const resolvedDay = normalizePlannerDay(reqDay, timeZone);

        return formatToolJson({
          adaptedForIllness: mealPlan.adaptedForIllness,
          wellnessSummary: mealPlan.wellnessSummary,
          dailyTargetCalories: userState.nutritionTargets.targetCalories,
          dayPlan: summarizeDay(resolvedDay, mealPlan.days[resolvedDay]),
        });
      }

      const fullWeek = {};
      Object.entries(mealPlan.days).forEach(([dKey, slots]) => {
        fullWeek[dKey] = summarizeDay(dKey, slots);
      });

      return formatToolJson({
        todayWeekday: userState.todayWeekday,
        adaptedForIllness: mealPlan.adaptedForIllness,
        wellnessSummary: mealPlan.wellnessSummary,
        dailyTargetCalories: userState.nutritionTargets.targetCalories,
        week: fullWeek,
      });
    }

    // 8. Manage Meal Plan (Add / Swap / Regenerate)
    case 'manage_meal_plan': {
      const res = await manageUserMealPlan(db, userId, {
        action: args.action || 'set_slots',
        entries: args.entries,
        day: args.day,
        slot: args.slot,
        illnessMode: args.illnessMode,
        allowAllergyOverride: Boolean(args.allowAllergyOverride),
        timeZone,
      });
      return formatToolJson(res);
    }

    // 9. LLM Vision Scanner Intelligence Bridge
    case 'analyze_detected_food_plate': {
      const rawItems = Array.isArray(args.detectedItems) ? args.detectedItems : [];
      if (rawItems.length === 0) {
        throw new Error('detectedItems array must contain at least 1 detected food item.');
      }
      if (rawItems.length > 15) {
        throw new Error('Maximum 15 detected food items can be analyzed in a single plate scan.');
      }

      const mealSlot = normalizeMealSlot(args.mealSlot || 'Lunch');
      const userState = await loadUserNutritionState(db, userId, timeZone);

      // Step 1: Ground each detected item in NutriSense's Bangladeshi & Global food catalog
      const groundedItems = rawItems.map((item, index) => {
        const g = groundFoodItemInput({
          ...item,
          mealType: mealSlot,
        });
        // Macros in `g` are already scaled to estimatedWeightG, so anchor the advisor's base weight to it
        return {
          ...g,
          uid: `detected_${index + 1}_${g.id}`,
          baseWeightG: g.estimatedWeightG,
          chosenWeightG: g.estimatedWeightG,
          currentWeightG: g.estimatedWeightG,
        };
      });

      // Step 2: Run NutriSense Clinical Smart Portion Advisor (exact same engine as Scanner UI!)
      const advisorReport = recommendMealPortions({
        items: groundedItems,
        mealSlot,
        state: userState,
        dateISO: userState.todayISO,
      });

      // Step 3: Build top prioritized recipes & Shwapno grocery links per unique dish
      let recommendedRecipes = [];
      if (args.includeRecipes !== false) {
        const seenFoodIds = new Set();
        groundedItems.slice(0, 3).forEach((g) => {
          const kbFood = matchDetectedFoodToRagKb(g.name, g.allergens, g);
          if (!kbFood || seenFoodIds.has(kbFood.id)) return;
          seenFoodIds.add(kbFood.id);
          const rankedMenus = getPrioritizedMenusForFood(kbFood, userState.profile).slice(0, 2);
          recommendedRecipes.push({
            forDetectedFood: g.name,
            topRankedVariations: rankedMenus.map((m) => ({
              rank: m.rank,
              matchPercent: m.matchPercent,
              recipeName: m.name,
              styleLabel: m.styleLabel,
              badges: (m.badges || []).map((b) => b.label),
              calories: m.calories,
              proteinG: m.proteinG,
              carbsG: m.carbsG,
              fatG: m.fatG,
              fiberG: m.fiberG,
              sodiumMg: m.sodiumMg,
              prepMins: m.prepMins,
              healthTip: m.healthTip,
              recipeSteps: m.recipeSteps,
              shwapnoGroceryItems: m.items,
            })),
          });
        });
      }

      // Step 4: Optional immediate food_logs persistence when autoLog === true
      let logResult = null;
      if (args.autoLog === true) {
        const useRec = args.useRecommendedPortionsForLog !== false;
        const itemsToLog = advisorReport.items
          .filter((it) => !(useRec && (it.blocked || it.recommendedWeightG <= 0)))
          .map((it) => {
            const src = groundedItems.find((g) => g.uid === it.uid);
            const nut = useRec ? it.recommendedNutrition : it.currentNutrition;
            return {
              name: it.name,
              portion: `${nut.weightG}g cooked`,
              calories: nut.calories,
              proteinG: nut.proteinG,
              carbsG: nut.carbsG,
              fatG: nut.fatG,
              fiberG: nut.fiberG,
              allergens: src?.allergens || [],
              confidence: src?.confidence || 92,
              keepRawName: true,
              useProvidedMacros: true,
            };
          });

        if (itemsToLog.length > 0) {
          logResult = await logFoodEntriesForUser(db, userId, itemsToLog, {
            mealType: mealSlot,
            dateISO: userState.todayISO,
            source: 'MCP Vision Scan',
            allowAllergyOverride: !useRec,
            timeZone,
          });
        }
      }

      return formatToolJson({
        mealSlot,
        dateISO: userState.todayISO,
        profileContextTags: advisorReport.profileTags,
        budgetHeadline: advisorReport.headlineNote,
        slotBudget: {
          dailyTargetKcal: advisorReport.slotBudget.dailyTargetKcal,
          consumedTodayKcal: advisorReport.slotBudget.consumedDailyKcal,
          remainingDailyKcal: advisorReport.slotBudget.remainingDailyKcal,
          thisSlotTargetKcal: advisorReport.slotBudget.effectiveKcal,
          budgetStatus: advisorReport.slotBudget.budgetStatus,
        },
        plateTotals: {
          asDetectedOnPlate: advisorReport.currentTotals,
          advisorRecommendedPortions: advisorReport.recommendedTotals,
        },
        itemizedPortionAdvice: advisorReport.items.map((it) => ({
          name: it.name,
          detectedWeightG: it.currentWeightG,
          recommendedWeightG: it.recommendedWeightG,
          blockedByAllergy: Boolean(it.blocked || it.recommendedWeightG <= 0),
          severity: it.severity,
          actionBadge: typeof it.actionBadge === 'string' ? it.actionBadge : it.actionBadge?.label || '',
          reason: it.primaryReason,
          warnings: it.warnings,
          detectedNutrition: it.currentNutrition,
          recommendedNutrition: it.recommendedNutrition,
          recommendedHealthySwap: it.swap || null,
        })),
        underTargetTip: advisorReport.underTargetTip || null,
        recommendedRecipes,
        autoLoggedResult: logResult,
        nextActionsHint:
          'You can offer to log the recommended portions via "log_food_intake" or schedule any of these dishes/swaps into the weekly planner via "manage_meal_plan".',
      });
    }

    // 10. Smart Proactive Food Recommendations
    case 'get_smart_food_recommendations': {
      const mealSlot = normalizeMealSlot(args.mealSlot || 'Lunch');
      const limit = Math.max(1, Math.min(10, Number(args.limit) || 5));
      const userState = await loadUserNutritionState(db, userId, timeZone);
      const slotBudget = computeMealSlotBudget(userState, mealSlot, userState.todayISO);
      const prefs = getActivePriorityProfile(userState.profile);
      const illnessMode = userState.profile.illnessMode || 'none';

      // If user is in active illness recovery mode, surface clinical recovery meals too
      let illnessRecoveryPick = null;
      if (illnessMode !== 'none' && RECOVERY_MEALS[illnessMode]) {
        const recSlotMeal = RECOVERY_MEALS[illnessMode][mealSlot.toLowerCase()];
        if (
          recSlotMeal &&
          findAllergyConflicts(recSlotMeal.allergens, userState.profile.allergies).length === 0
        ) {
          illnessRecoveryPick = recSlotMeal;
        }
      }

      const pool = RAG_FOOD_ITEMS.filter((f) => {
        if (args.category && args.category !== 'all' && f.category !== args.category) return false;
        return findAllergyConflicts(f.allergens, userState.profile.allergies).length === 0;
      });

      const scored = pool.map((f) => {
        let score = 50;
        const why = [];

        if (normalizeMealSlot(f.mealType) === mealSlot) {
          score += 18;
        }
        // Closeness to remaining slot calorie budget
        const calDiff = Math.abs(f.calories - slotBudget.effectiveKcal);
        score += Math.max(0, 25 - Math.round(calDiff / 22));

        if (prefs.hasPressure) {
          if (f.sodiumMg <= 260) {
            score += 24;
            why.push(`Low sodium (${f.sodiumMg}mg) for Hypertension`);
          } else if (f.sodiumMg >= 480) {
            score -= 35;
          }
        }
        if (prefs.hasDiabetic) {
          if (f.fiberG >= 4 && f.carbsG <= 38) {
            score += 24;
            why.push(`High fiber (${f.fiberG}g) & controlled glycemic carbs`);
          } else if (f.category === 'Desserts & Drinks') {
            score -= 40;
          }
        }
        if (prefs.hasGym || userState.profile.biometrics.goal === 'gain') {
          if (f.proteinG >= 20) {
            score += 28;
            why.push(`High protein (${f.proteinG}g) for muscle recovery`);
          }
        }
        if (userState.profile.healthConditions.includes('Anemia') && f.ironMg >= 2.5) {
          score += 22;
          why.push(`Iron-rich (${f.ironMg}mg Fe) for Anemia`);
        }
        if (userState.profile.biometrics.goal === 'lose' && f.calories <= 320 && f.proteinG >= 12) {
          score += 18;
          why.push('High satiety-to-calorie ratio for Fat Loss');
        }

        return { food: f, score, why };
      });

      scored.sort((a, b) => b.score - a.score);
      const topCandidates = scored.slice(0, limit).map(({ food, why }) => {
        const portionEval = recommendMealPortions({
          items: [
            {
              id: food.id,
              name: food.name,
              baseWeightG: 220,
              estimatedWeightG: 220,
              calories: food.calories,
              proteinG: food.proteinG,
              carbsG: food.carbsG,
              fatG: food.fatG,
              fiberG: food.fiberG,
              sodiumMg: food.sodiumMg,
              ironMg: food.ironMg,
              allergens: food.allergens,
            },
          ],
          mealSlot,
          state: userState,
          dateISO: userState.todayISO,
        });
        const itemAdvice = portionEval.items[0];
        return {
          id: food.id,
          name: food.name,
          category: food.category,
          recommendedWeightG: itemAdvice?.recommendedWeightG || 220,
          adjustedNutrition: itemAdvice?.recommendedNutrition || {
            calories: food.calories,
            proteinG: food.proteinG,
            carbsG: food.carbsG,
            fatG: food.fatG,
            fiberG: food.fiberG,
          },
          whyRecommended: why.length > 0 ? why : ['Balanced macro fit for your remaining budget'],
        };
      });

      return formatToolJson({
        mealSlot,
        budgetHeadline: `Target ~${slotBudget.effectiveKcal} kcal for ${mealSlot} (${slotBudget.remainingDailyKcal} kcal remaining today)`,
        activeIllnessMode: illnessMode,
        dedicatedIllnessRecoveryOption: illnessRecoveryPick,
        recommendations: topCandidates,
      });
    }

    // 11. 5-Pillar Personalized Recipes & Shwapno Grocery Links
    case 'get_personalized_recipes_and_grocery': {
      const userState = await loadUserNutritionState(db, userId, timeZone);
      const maxRecipes = Math.max(1, Math.min(6, Number(args.maxRecipes) || 5));
      const matchedFood = matchDetectedFoodToRagKb(args.foodQuery);
      const rankedMenus = getPrioritizedMenusForFood(matchedFood, userState.profile).slice(
        0,
        maxRecipes
      );

      return formatToolJson({
        matchedBaseFood: {
          id: matchedFood.id,
          name: matchedFood.name,
          category: matchedFood.category,
        },
        personalizedForProfile: {
          allergies: userState.profile.allergies,
          healthConditions: userState.profile.healthConditions,
          goal: userState.profile.biometrics.goal,
        },
        recipes: rankedMenus.map((m) => ({
          rank: m.rank,
          matchPercent: m.matchPercent,
          id: m.id,
          name: m.name,
          styleLabel: m.styleLabel,
          mealType: m.mealType,
          portion: m.portion,
          prepMins: m.prepMins,
          badges: (m.badges || []).map((b) => b.label),
          warnings: m.warnings,
          nutrition: {
            calories: m.calories,
            proteinG: m.proteinG,
            carbsG: m.carbsG,
            fatG: m.fatG,
            fiberG: m.fiberG,
            sodiumMg: m.sodiumMg,
            giLevel: m.giLevel,
          },
          healthTip: m.healthTip,
          recipeSteps: m.recipeSteps,
          shwapnoGroceryItems: m.items,
        })),
      });
    }

    // 12. FitJourney Overview & History
    case 'get_fitjourney_overview_and_history': {
      const res = await getFitJourneyOverviewAndHistory(db, userId, {
        preset: args.preset || 'last_7_days',
        startDate: args.startDate,
        endDate: args.endDate,
        timeZone,
      });
      return formatToolJson(res);
    }

    // 13. FitJourney Exercise Library Search
    case 'search_exercise_library': {
      const fjOverview = await getFitJourneyOverviewAndHistory(db, userId, {
        preset: 'today',
        timeZone,
      });
      const userLimitations = fjOverview?.fitnessProfile?.limitations || [];
      const q = String(args.query || '').toLowerCase().trim();
      const max = Math.max(1, Math.min(20, Number(args.limit) || 8));

      const filtered = EXERCISE_LIBRARY.filter((ex) => {
        if (args.primaryMuscle && ex.primaryMuscle !== args.primaryMuscle) return false;
        if (args.equipment && ex.equipment !== args.equipment) return false;
        if (args.category && ex.category !== args.category) return false;
        if (q) {
          const hay = `${ex.id} ${ex.name} ${ex.primaryMuscle} ${ex.category}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      }).slice(0, max);

      return formatToolJson({
        userLimitations,
        matchesCount: filtered.length,
        exercises: filtered.map((ex) => {
          const triggeredLimitations = (ex.contraindications || []).filter((c) =>
            userLimitations.includes(c)
          );
          return {
            id: ex.id,
            name: ex.name,
            category: ex.category,
            primaryMuscle: ex.primaryMuscle,
            secondaryMuscles: ex.secondaryMuscles,
            difficulty: ex.difficulty,
            equipment: ex.equipment,
            metValue: ex.metValue,
            defaultSets: ex.defaultSets,
            defaultReps: ex.defaultReps,
            defaultDurationSec: ex.defaultDurationSec,
            safeForUserLimitations: triggeredLimitations.length === 0,
            contraindicationAlerts: triggeredLimitations,
            startingPosition: ex.startingPosition,
            instructions: ex.instructions,
            correctForm: ex.correctForm,
            commonMistakes: ex.commonMistakes,
            safetyNotes: ex.safetyNotes,
            saferAlternatives: ex.alternatives,
          };
        }),
      });
    }

    // 14. Manage FitJourney Workout Plan
    case 'manage_fitjourney_workout_plan': {
      const res = await updateFitJourneyProfileAndProgram(db, userId, {
        ...args,
        timeZone,
      });
      return formatToolJson(res);
    }

    // 15. Log FitJourney Workout / Measurement / Recovery
    case 'log_workout_measurement_or_recovery': {
      const res = await logFitJourneyRecord(db, userId, {
        ...args,
        timeZone,
      });
      return formatToolJson(res);
    }

    default:
      throw new Error(`Unknown MCP tool: "${toolName}"`);
  }
}
