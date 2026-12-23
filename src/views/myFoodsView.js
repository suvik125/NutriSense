import { icon, renderFoodImage } from '../components/icons.js';
import { store } from '../state/store.js';
import { ALLERGY_OPTIONS, HEALTH_CONDITIONS, ILLNESS_OPTIONS } from '../data/catalog.js';
import {
  getAllSelectableFoodProfiles,
  resolveNutritionFromKey,
} from '../data/yoloFoodCatalog.js';
import { RAG_FOOD_ITEMS } from '../data/ragFoodRecipeKb.js';
import {
  GOAL_ADJUSTMENTS,
  formatNumber,
  getOffsetDateISO,
  getTodayISO,
  summarizeDailyLogs,
} from '../utils/nutrition.js';
import {
  extractBaseWeightG,
  normalizeMealSlot,
  recommendMealPortions,
} from '../utils/portionAdvisor.js';
import {
  computeCalorieBudgetBar,
  computePlateBalanceMacros,
  estimateHouseholdMeasure,
  searchMealBuilderFoods,
} from '../utils/mealBuilderHelpers.js';
import { renderCalorieRingSVG, renderNutritionHistorySVG } from '../utils/charts.js';
import { getRealTimeGreeting } from '../utils/dateTime.js';
import { showToast } from '../components/toast.js';

const MEAL_SLOT_TABS = [
  { slot: 'Breakfast', emoji: '🌅', label: 'Breakfast' },
  { slot: 'Lunch', emoji: '☀️', label: 'Lunch' },
  { slot: 'Snack', emoji: '🍎', label: 'Snack' },
  { slot: 'Dinner', emoji: '🌙', label: 'Dinner' },
];

const QUICK_ADD_DISHES = [
  { key: 'plain_rice', emoji: '🍚', label: 'Steamed Rice' },
  { key: 'rohu_fish_curry', emoji: '🐟', label: 'Rui Fish Curry' },
  { key: 'lal_shak', emoji: '🥬', label: 'Lal Shak' },
  { key: 'murgi_bhuna', emoji: '🍗', label: 'Chicken Bhuna' },
  { key: 'egg_curry', emoji: '🥚', label: 'Egg Curry' },
  { key: 'tok_doi', emoji: '🥣', label: 'Tok Doi' },
];

const SAMPLE_PLATE_CARDS = [
  {
    comboKeys: ['plain_rice', 'rohu_fish_curry', 'lal_shak'],
    emoji: '🍛',
    title: 'Classic Bangladeshi Thali',
    subtitle: 'Steamed Rice + Rui Fish + Lal Shak',
    badge: 'Balanced Plate',
  },
  {
    comboKeys: ['kacchi_biryani', 'tok_doi'],
    emoji: '🍗',
    title: 'Kacchi Biryani + Tok Doi',
    subtitle: 'Mutton Kacchi + Cooling Sour Yogurt',
    badge: 'Smart Portion Control',
  },
  {
    comboKeys: ['preset-avocado'],
    emoji: '🍳',
    title: 'Paratha & Omelette',
    subtitle: 'Whole Wheat/Flaky Paratha + Egg Omelette',
    badge: 'Quick Energy',
  },
];

let activeAutocompleteOutsideHandler = null;

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildAdvisorItemFromKey(key, customGrams = null, isCustomWeight = false) {
  const profile = resolveNutritionFromKey(key, 98);
  const baseWeightG = extractBaseWeightG(profile);
  const hasExplicitCustom =
    Number.isFinite(Number(customGrams)) && Number(customGrams) > 0;
  const chosenWeightG = hasExplicitCustom ? Math.round(Number(customGrams)) : baseWeightG;

  return {
    uid: `mf-item-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    key: profile.key || profile.id || key,
    name: profile.name,
    portion: profile.portion,
    baseWeightG,
    chosenWeightG,
    isCustomWeight: Boolean(isCustomWeight && hasExplicitCustom),
    calories: Number(profile.calories) || 0,
    proteinG: Number(profile.proteinG) || 0,
    carbsG: Number(profile.carbsG) || 0,
    fatG: Number(profile.fatG) || 0,
    fiberG: Number(profile.fiberG) || 0,
    sodiumMg: Number(profile.sodiumMg) || 260,
    ironMg: Number(profile.ironMg) || 1.5,
    allergens: Array.isArray(profile.allergens) ? profile.allergens : [],
    ingredients: Array.isArray(profile.ingredients) ? profile.ingredients : [],
    image: profile.image,
  };
}

export function renderMyFoodsView(state, ui) {
  if (!state.isAuthenticated) {
    return `
      <section class="max-w-3xl mx-auto py-8">
        <div class="rounded-3xl bg-white dark:bg-[#131518] border border-zinc-200 dark:border-[#24272F] p-7 sm:p-10 text-center space-y-5">
          <div class="w-14 h-14 mx-auto rounded-2xl bg-[#B8F527]/15 text-[#658C0A] dark:text-[#B8F527] flex items-center justify-center">
            ${icon('lock', 'w-7 h-7')}
          </div>
          <div class="space-y-2">
            <h1 class="font-display text-2xl sm:text-3xl font-bold text-zinc-950 dark:text-white">
              My Foods Member Dashboard
            </h1>
            <p class="text-sm text-zinc-600 dark:text-zinc-400 max-w-lg mx-auto leading-relaxed">
              Sign in or launch instant Demo Mode to unlock daily calorie progress rings, 7/30-day charts, editable biometrics, illness mode sync, and searchable food logs.
            </p>
          </div>
          <div class="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              type="button"
              data-action="myfoods-demo-signin"
              class="px-6 py-3 rounded-full bg-[#B8F527] hover:bg-[#A8E51B] text-zinc-950 text-sm font-semibold transition-colors"
            >
              Demo Sign-in (Alex Mercer)
            </button>
            <button
              type="button"
              data-action="myfoods-open-auth"
              class="px-6 py-3 rounded-full border border-zinc-300 dark:border-[#2C3038] text-zinc-900 dark:text-white text-sm font-semibold hover:border-[#B8F527] transition-colors"
            >
              Sign In / Create Account
            </button>
          </div>
        </div>
      </section>
    `;
  }

  const todayISO = getTodayISO();
  const yesterdayISO = getOffsetDateISO(1);
  const targets = state.nutritionTargets;
  const todayStats = summarizeDailyLogs(state.foodLogs, todayISO);
  const remaining = Math.max(0, targets.targetCalories - todayStats.calories);

  const rangeDays = state.chartRangeDays === 30 ? 30 : 7;
  const chartSeries = buildHistorySeries(state.foodLogs, targets.targetCalories, rangeDays);

  // Filter food logs
  const q = (ui.foodFilter?.query || '').toLowerCase().trim();
  const mealFilter = ui.foodFilter?.mealType || 'All';
  const filteredLogs = state.foodLogs.filter((entry) => {
    const matchQuery =
      !q ||
      entry.name.toLowerCase().includes(q) ||
      (entry.mealType || '').toLowerCase().includes(q);
    const matchMeal = mealFilter === 'All' || entry.mealType === mealFilter;
    return matchQuery && matchMeal;
  });

  // Group by dateISO
  const grouped = filteredLogs.reduce((acc, item) => {
    const key = item.dateISO || todayISO;
    if (!acc[key]) acc[key] = [];
    acc[key].push(item);
    return acc;
  }, {});
  const sortedDates = Object.keys(grouped).sort((a, b) => b.localeCompare(a));

  const formatDateGroup = (iso) => {
    if (iso === todayISO) return 'Today';
    if (iso === yesterdayISO) return 'Yesterday';
    return iso;
  };

  // Smart Meal Builder & Personalized Portion Advisor state
  const advisorUI = ui.myFoodsAdvisor || {
    mealSlot: 'Lunch',
    searchQuery: '',
    category: 'all',
    selectedItems: [],
  };
  const advisorSlot = normalizeMealSlot(advisorUI.mealSlot || 'Lunch');
  const advisorItems = Array.isArray(advisorUI.selectedItems) ? advisorUI.selectedItems : [];
  const advisorEval = recommendMealPortions({
    items: advisorItems,
    mealSlot: advisorSlot,
    state,
    dateISO: todayISO,
  });
  const advisorMap = new Map(advisorEval.items.map((it) => [it.uid, it]));

  // Single Visual Calorie Budget Bar math
  const budgetBar = computeCalorieBudgetBar({
    dailyTargetKcal: advisorEval.slotBudget.dailyTargetKcal,
    consumedDailyKcal: advisorEval.slotBudget.consumedDailyKcal,
    slotBudgetKcal: advisorEval.slotBudget.effectiveKcal,
    reservedForLaterKcal: advisorEval.slotBudget.reservedForLaterKcal,
  });

  // Compute displayed portions (ideal recommended grams by default; custom if manually fine-tuned)
  const plateDisplayRows = advisorItems
    .map((item) => {
      const adv = advisorMap.get(item.uid);
      if (!adv) return null;
      const isCustom = Boolean(item.isCustomWeight);
      const displayWeightG = isCustom ? adv.currentWeightG : adv.recommendedWeightG;
      const displayNutrition = isCustom ? adv.currentNutrition : adv.recommendedNutrition;
      const householdMeasure = estimateHouseholdMeasure(displayWeightG, item);
      return {
        item,
        adv,
        isCustom,
        displayWeightG,
        displayNutrition,
        householdMeasure,
      };
    })
    .filter(Boolean);

  const plateTotals = plateDisplayRows.reduce(
    (acc, row) => ({
      weightG: acc.weightG + row.displayWeightG,
      calories: acc.calories + row.displayNutrition.calories,
      proteinG: acc.proteinG + row.displayNutrition.proteinG,
      carbsG: acc.carbsG + row.displayNutrition.carbsG,
      fatG: acc.fatG + row.displayNutrition.fatG,
      fiberG: acc.fiberG + row.displayNutrition.fiberG,
    }),
    { weightG: 0, calories: 0, proteinG: 0, carbsG: 0, fatG: 0, fiberG: 0 }
  );
  const plateBalance = computePlateBalanceMacros(plateTotals);

  // Live calorie preview for the 3 empty-state Sample Plate Cards
  const samplePlatePreviews =
    advisorItems.length === 0
      ? SAMPLE_PLATE_CARDS.map((card) => {
          const previewItems = card.comboKeys.map((k) => buildAdvisorItemFromKey(k));
          const previewEval = recommendMealPortions({
            items: previewItems,
            mealSlot: advisorSlot,
            state,
            dateISO: todayISO,
          });
          return {
            ...card,
            estimatedKcal: previewEval.recommendedTotals.calories,
          };
        })
      : [];

  return `
    <div class="space-y-8">
      <!-- Top Greeting & Illness Mode Sync Toolbar -->
      <div class="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <p class="text-xs font-semibold text-[#658C0A] dark:text-[#B8F527]">My Foods · Synced Workspace</p>
          <h1 class="font-display text-3xl sm:text-4xl font-bold text-zinc-950 dark:text-white mt-1">
            <span data-realtime-greeting>${getRealTimeGreeting()}</span>, ${esc((state.profile?.name || 'Member').trim().split(/\s+/)[0] || 'Member')}
          </h1>
          <p class="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
            Goal: ${GOAL_ADJUSTMENTS[state.profile.biometrics.goal]?.label || 'Body Recomp'} · ${formatNumber(targets.targetCalories)} kcal/day target
          </p>
        </div>

        <div class="flex flex-wrap items-center gap-2.5">
          <label class="inline-flex items-center gap-2 px-3.5 py-2 rounded-full bg-white dark:bg-[#14161A] border border-zinc-200 dark:border-[#272A32] text-xs">
            <span class="text-zinc-500 dark:text-zinc-400">Wellness Mode:</span>
            <select
              id="myfoods-illness-select"
              aria-label="Synchronized illness mode"
              class="bg-transparent font-semibold text-zinc-950 dark:text-[#B8F527] focus:outline-none"
            >
              ${ILLNESS_OPTIONS.map(
                (opt) =>
                  `<option value="${opt.id}" class="bg-white dark:bg-[#14161A]" ${
                    state.profile.illnessMode === opt.id ? 'selected' : ''
                  }>${opt.label}</option>`
              ).join('')}
            </select>
          </label>

          <button
            type="button"
            data-action="refresh-dashboard"
            class="px-3.5 py-2 rounded-full border border-zinc-200 dark:border-[#272A32] bg-white dark:bg-[#14161A] text-xs font-semibold text-zinc-700 dark:text-zinc-300 hover:border-[#B8F527] inline-flex items-center gap-1.5"
          >
            ${icon('refresh', 'w-3.5 h-3.5')}
            <span>Sync</span>
          </button>

          <button
            type="button"
            data-action="toggle-sim-error"
            class="px-3.5 py-2 rounded-full border border-zinc-200 dark:border-[#272A32] bg-white dark:bg-[#14161A] text-xs font-medium text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white"
          >
            ${ui.simulatedError ? 'Clear Error' : 'Test Error State'}
          </button>
        </div>
      </div>

      ${
        ui.syncError || ui.simulatedError
          ? `
        <div class="p-4 rounded-2xl bg-red-500/10 border border-red-500/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3" role="alert">
          <div class="flex items-start gap-2.5 text-red-600 dark:text-red-400">
            ${icon('alert', 'w-5 h-5 shrink-0 mt-0.5')}
            <div>
              <p class="text-sm font-semibold">${ui.syncError ? 'Supabase Sync Error' : 'Simulated Sync Interruption'}</p>
              <p class="text-xs opacity-90">${
                ui.syncError
                  ? esc(ui.syncError)
                  : 'Unable to reach cloud sync endpoint. Local browser data remains safely cached.'
              }</p>
            </div>
          </div>
          <button
            type="button"
            data-action="retry-sync"
            class="px-4 py-2 rounded-full bg-red-500 hover:bg-red-600 text-white text-xs font-semibold self-start sm:self-center shrink-0"
          >Retry Sync</button>
        </div>
      `
          : ''
      }

      ${
        ui.isLoadingDashboard
          ? `
        <div class="grid grid-cols-1 lg:grid-cols-12 gap-6" aria-busy="true">
          <div class="lg:col-span-5 h-80 rounded-3xl skeleton-shimmer"></div>
          <div class="lg:col-span-7 h-80 rounded-3xl skeleton-shimmer"></div>
        </div>
      `
          : `
        <!-- Daily Rings & 7/30-Day Analytics -->
        <div class="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          <!-- Glowing Progress Ring Card -->
          <section class="lg:col-span-5 rounded-3xl bg-white dark:bg-[#131518] border border-zinc-200 dark:border-[#24272F] p-6 flex flex-col justify-between gap-5">
            <div class="flex items-center justify-between">
              <div>
                <h2 class="font-display text-lg font-bold text-zinc-950 dark:text-white">Today's Intake</h2>
                <p class="text-xs text-zinc-500 dark:text-zinc-400">${formatNumber(remaining)} kcal remaining</p>
              </div>
              <button
                type="button"
                data-nav="scanner"
                class="px-3.5 py-1.5 rounded-full bg-[#B8F527] text-zinc-950 text-xs font-semibold inline-flex items-center gap-1"
              >
                ${icon('plus', 'w-3.5 h-3.5')}
                <span>Scan Food</span>
              </button>
            </div>

            <div class="flex justify-center">
              ${renderCalorieRingSVG({
                consumed: todayStats.calories,
                target: targets.targetCalories,
                size: 205,
                strokeWidth: 16,
                label: 'kcal eaten',
                sublabel: `Goal ${formatNumber(targets.targetCalories)} kcal`,
              })}
            </div>

            <div class="space-y-2.5">
              ${renderMacroBar('Protein', todayStats.proteinG, targets.proteinG, '#B8F527')}
              ${renderMacroBar('Carbs', todayStats.carbsG, targets.carbsG, '#E4E4E7')}
              ${renderMacroBar('Fat', todayStats.fatG, targets.fatG, '#71717A')}
              ${renderMacroBar('Fiber', todayStats.fiberG, targets.fiberG, '#A1A1AA')}
            </div>
          </section>

          <!-- 7 / 30-Day Analytics Chart Card (matching bottom-left Analytics screenshot) -->
          <section class="lg:col-span-7 rounded-3xl bg-white dark:bg-[#131518] border border-zinc-200 dark:border-[#24272F] p-6 flex flex-col justify-between gap-5">
            <div class="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 class="font-display text-lg font-bold text-zinc-950 dark:text-white">Calorie &amp; Target Analytics</h2>
                <p class="text-xs text-zinc-500 dark:text-zinc-400">
                  Average ${formatNumber(
                    Math.round(chartSeries.reduce((s, d) => s + d.calories, 0) / chartSeries.length)
                  )} kcal/day vs ${formatNumber(targets.targetCalories)} kcal target
                </p>
              </div>
              <div class="inline-flex p-1 rounded-xl bg-zinc-100 dark:bg-[#1C1F25]">
                <button
                  type="button"
                  data-chart-range="7"
                  class="px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    rangeDays === 7
                      ? 'bg-[#B8F527] text-zinc-950'
                      : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
                  }"
                >7 Days</button>
                <button
                  type="button"
                  data-chart-range="30"
                  class="px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    rangeDays === 30
                      ? 'bg-[#B8F527] text-zinc-950'
                      : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
                  }"
                >30 Days</button>
              </div>
            </div>

            ${renderNutritionHistorySVG({
              series: chartSeries,
              targetCalories: targets.targetCalories,
              rangeDays,
            })}

            <div class="grid grid-cols-3 gap-3 pt-2 border-t border-zinc-200 dark:border-[#23262E]">
              <div>
                <p class="text-[11px] text-zinc-500 dark:text-zinc-400">Current Weight</p>
                <p class="font-mono-num text-lg font-bold text-zinc-950 dark:text-white">${state.profile.biometrics.weightKg} kg</p>
              </div>
              <div>
                <p class="text-[11px] text-zinc-500 dark:text-zinc-400">BMI Reference</p>
                <p class="font-mono-num text-lg font-bold text-zinc-950 dark:text-white">${Number(targets.bmi).toFixed(1)}</p>
                <p class="text-[11px] text-zinc-500 dark:text-zinc-400">${esc(targets.bmiCategory)}</p>
              </div>
              <div>
                <p class="text-[11px] text-zinc-500 dark:text-zinc-400">Sodium Ceiling</p>
                <p class="font-mono-num text-lg font-bold text-zinc-950 dark:text-[#B8F527]">${formatNumber(targets.sodiumMg)} mg</p>
              </div>
            </div>
          </section>
        </div>
      `
      }

      <!-- Smart Meal Builder & Personalized Portion Advisor (Redesigned 3-Step Flow) -->
      <section
        id="myfoods-portion-advisor"
        class="rounded-3xl bg-white dark:bg-[#131518] border border-zinc-200 dark:border-[#24272F] p-5 sm:p-7 space-y-6 shadow-sm"
      >
        <!-- Header -->
        <div class="space-y-1.5">
          <div class="inline-flex items-center gap-2 text-sm font-bold text-[#4D7C0F] dark:text-[#B8F527]">
            ${icon('heartPulse', 'w-4 h-4')}
            <span>Smart Meal Builder &amp; Portion Advisor</span>
          </div>
          <h2 class="font-display text-2xl sm:text-3xl font-bold text-zinc-950 dark:text-white tracking-tight">
            How Many Grams Should You Eat Right Now?
          </h2>
          <p class="text-sm sm:text-[15px] text-zinc-600 dark:text-zinc-300 max-w-2xl leading-relaxed">
            Pick your meal, choose your dishes, and get exact portions in grams paired with everyday kitchen measures tailored to your daily goal.
          </p>
        </div>

        <!-- STEP 1: Select Meal + Single Visual Calorie Budget Bar -->
        <div class="space-y-4 pt-1">
          <div class="flex items-center gap-2.5">
            <span class="w-7 h-7 rounded-full bg-[#B8F527] text-zinc-950 font-mono-num text-sm font-extrabold flex items-center justify-center shrink-0">1</span>
            <h3 class="font-display text-base sm:text-lg font-bold text-zinc-950 dark:text-white">Select Meal</h3>
          </div>

          <!-- Clean Icon Meal Tabs (No percentage clutter) -->
          <div class="grid grid-cols-2 sm:grid-cols-4 gap-2.5" role="tablist" aria-label="Choose meal slot">
            ${MEAL_SLOT_TABS.map(({ slot, emoji, label }) => {
              const active = advisorSlot === slot;
              return `
                <button
                  type="button"
                  role="tab"
                  aria-selected="${active ? 'true' : 'false'}"
                  data-mf-advisor-slot="${slot}"
                  class="min-h-[46px] px-4 py-2.5 rounded-2xl text-sm sm:text-[15px] font-bold inline-flex items-center justify-center gap-2 transition-all ${
                    active
                      ? 'bg-[#B8F527] text-zinc-950 shadow-sm ring-2 ring-[#B8F527]/35'
                      : 'bg-zinc-100 dark:bg-[#1B1E25] text-zinc-800 dark:text-zinc-200 border border-zinc-200 dark:border-[#2A2E38] hover:border-[#B8F527]/60'
                  }"
                >
                  <span aria-hidden="true" class="text-base leading-none">${emoji}</span>
                  <span>${label}</span>
                </button>
              `;
            }).join('')}
          </div>

          <!-- Single Slim Visual Calorie Budget Bar -->
          <div
            id="mf-calorie-budget-bar"
            class="p-4 sm:p-5 rounded-2xl bg-zinc-50 dark:bg-[#181B22] border border-zinc-200 dark:border-[#262A34] space-y-3"
          >
            <div class="flex flex-col sm:flex-row sm:items-baseline justify-between gap-1.5">
              <p class="font-display text-lg sm:text-xl font-bold text-[#4D7C0F] dark:text-[#B8F527]">
                ${advisorSlot} Budget: ~${formatNumber(budgetBar.thisMealKcal)} kcal
              </p>
              <p class="text-sm font-semibold font-mono-num text-zinc-600 dark:text-zinc-300">
                Daily Goal: ${formatNumber(budgetBar.dailyTargetKcal)} kcal
              </p>
            </div>

            <!-- 3-Segment Horizontal Progress Bar -->
            <div
              class="h-3.5 w-full rounded-full bg-zinc-200 dark:bg-[#252933] overflow-hidden flex"
              role="img"
              aria-label="Daily calorie budget breakdown: ${budgetBar.eatenKcal} kcal eaten today, ${budgetBar.thisMealKcal} kcal for ${advisorSlot}, ${budgetBar.laterKcal} kcal saved for later"
            >
              ${
                budgetBar.eatenPct > 0
                  ? `<div class="h-full bg-[#38BDF8] transition-all duration-300" style="width:${budgetBar.eatenPct}%;"></div>`
                  : ''
              }
              ${
                budgetBar.thisMealPct > 0
                  ? `<div class="h-full bg-[#B8F527] transition-all duration-300" style="width:${budgetBar.thisMealPct}%;"></div>`
                  : ''
              }
              ${
                budgetBar.laterPct > 0
                  ? `<div class="h-full bg-zinc-400/75 dark:bg-zinc-600 transition-all duration-300" style="width:${budgetBar.laterPct}%;"></div>`
                  : ''
              }
            </div>

            <!-- Compact 3-Item Legend -->
            <div class="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-sm text-zinc-700 dark:text-zinc-300">
              <span class="inline-flex items-center gap-2">
                <span class="w-2.5 h-2.5 rounded-full bg-[#38BDF8] shrink-0"></span>
                <span>Eaten Today: <strong class="font-mono-num text-zinc-950 dark:text-white">${formatNumber(budgetBar.eatenKcal)} kcal</strong></span>
              </span>
              <span class="inline-flex items-center gap-2">
                <span class="w-2.5 h-2.5 rounded-full bg-[#B8F527] ring-1 ring-zinc-400/40 dark:ring-0 shrink-0"></span>
                <span>This Meal (${advisorSlot}): <strong class="font-mono-num text-[#4D7C0F] dark:text-[#B8F527]">~${formatNumber(budgetBar.thisMealKcal)} kcal</strong></span>
              </span>
              <span class="inline-flex items-center gap-2">
                <span class="w-2.5 h-2.5 rounded-full bg-zinc-400 dark:bg-zinc-500 shrink-0"></span>
                <span>Saved for Later: <strong class="font-mono-num text-zinc-950 dark:text-white">~${formatNumber(budgetBar.laterKcal)} kcal</strong></span>
              </span>
            </div>
          </div>
        </div>

        <!-- STEP 2: Pick Your Dishes (Google-Style Smart Autocomplete + 6 Quick Add Chips + On Your Plate) -->
        <div class="space-y-4 pt-2 border-t border-zinc-200/80 dark:border-[#23262E]">
          <div class="flex items-center gap-2.5">
            <span class="w-7 h-7 rounded-full bg-[#B8F527] text-zinc-950 font-mono-num text-sm font-extrabold flex items-center justify-center shrink-0">2</span>
            <h3 class="font-display text-base sm:text-lg font-bold text-zinc-950 dark:text-white">Pick Your Dishes</h3>
          </div>

          <!-- 1 Google-Style Smart Autocomplete Search Bar -->
          <div id="mf-autocomplete-wrap" class="relative z-30">
            <div class="relative flex items-center">
              <span class="pointer-events-none absolute left-4 text-zinc-400 dark:text-zinc-400">
                ${icon('search', 'w-5 h-5')}
              </span>
              <input
                id="mf-advisor-search"
                type="text"
                autocomplete="off"
                role="combobox"
                aria-autocomplete="list"
                aria-expanded="false"
                aria-controls="mf-advisor-autocomplete"
                placeholder="Search any dish (e.g., rice, rui fish, egg, shak, biryani)..."
                aria-label="Search any dish to add to your meal"
                class="w-full min-h-[50px] pl-12 pr-12 py-3 rounded-2xl bg-zinc-50 dark:bg-[#1B1E25] border border-zinc-300 dark:border-[#2E333E] text-sm sm:text-base text-zinc-950 dark:text-white placeholder:text-zinc-500 dark:placeholder:text-zinc-400 focus:outline-none focus:border-[#658C0A] dark:focus:border-[#B8F527] focus:ring-2 focus:ring-[#B8F527]/30 transition-all"
              />
              <button
                type="button"
                id="mf-advisor-search-clear"
                aria-label="Clear search"
                class="hidden absolute right-3 w-8 h-8 rounded-full text-zinc-500 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-200 dark:hover:bg-[#2A2E38] items-center justify-center text-lg font-bold"
              >&times;</button>
            </div>

            <!-- Live Floating Suggestion Dropdown (updated in-place without losing focus) -->
            <div
              id="mf-advisor-autocomplete"
              role="listbox"
              aria-label="Matching dishes"
              class="hidden absolute left-0 right-0 top-[calc(100%+6px)] max-h-80 overflow-y-auto rounded-2xl bg-white dark:bg-[#181B22] border border-zinc-200 dark:border-[#2E333E] shadow-2xl divide-y divide-zinc-100 dark:divide-[#242832] z-40"
            ></div>
          </div>

          <!-- 6 Popular Quick Add Chips -->
          <div class="space-y-2">
            <p class="text-sm font-semibold text-zinc-600 dark:text-zinc-300">Quick Add Popular Dishes:</p>
            <div class="flex flex-wrap items-center gap-2">
              ${QUICK_ADD_DISHES.map(
                (dish) => `
                  <button
                    type="button"
                    data-mf-quick-add="${esc(dish.key)}"
                    class="min-h-[44px] px-3.5 py-2 rounded-xl bg-zinc-100 dark:bg-[#1B1E25] hover:bg-[#B8F527]/20 border border-zinc-200 dark:border-[#2A2E38] hover:border-[#658C0A] dark:hover:border-[#B8F527] text-sm font-semibold text-zinc-900 dark:text-zinc-100 inline-flex items-center gap-2 transition-colors"
                  >
                    <span aria-hidden="true" class="text-base leading-none">${dish.emoji}</span>
                    <span>${esc(dish.label)}</span>
                    <span class="text-[#4D7C0F] dark:text-[#B8F527] font-bold">+</span>
                  </button>
                `
              ).join('')}
            </div>
          </div>

          <!-- "On Your Plate" Strip (visible when >= 1 dish is selected) -->
          ${
            plateDisplayRows.length > 0
              ? `
            <div class="p-3.5 rounded-2xl bg-zinc-50 dark:bg-[#181B22] border border-zinc-200 dark:border-[#262A34] space-y-2.5">
              <div class="flex items-center justify-between gap-2">
                <p class="text-sm font-bold text-zinc-900 dark:text-white">
                  On Your Plate (${plateDisplayRows.length})
                </p>
                <button
                  type="button"
                  data-action="mf-clear-tray"
                  class="min-h-[36px] px-2.5 text-sm font-semibold text-zinc-600 dark:text-zinc-400 hover:text-red-600 dark:hover:text-red-400 underline underline-offset-4 transition-colors"
                >Clear all</button>
              </div>
              <div class="flex flex-wrap items-center gap-2">
                ${plateDisplayRows
                  .map(
                    ({ item, displayWeightG }) => `
                  <span class="inline-flex items-center gap-2 pl-3.5 pr-1.5 py-1.5 min-h-[40px] rounded-full bg-white dark:bg-[#121419] border border-zinc-300 dark:border-[#2F3440] text-sm font-semibold text-zinc-900 dark:text-white max-w-full">
                    <span class="truncate max-w-[200px] sm:max-w-[260px]">${esc(item.name.split('(')[0].trim())}</span>
                    <span class="font-mono-num text-sm font-bold text-[#4D7C0F] dark:text-[#B8F527] shrink-0">${displayWeightG}g</span>
                    <button
                      type="button"
                      data-mf-remove-uid="${esc(item.uid)}"
                      aria-label="Remove ${esc(item.name)} from plate"
                      class="w-7 h-7 rounded-full flex items-center justify-center text-zinc-500 hover:text-red-500 hover:bg-red-500/15 text-base font-bold transition-colors shrink-0"
                    >&times;</button>
                  </span>
                `
                  )
                  .join('')}
              </div>
            </div>
          `
              : ''
          }
        </div>

        <!-- STEP 3: Your Ideal Portion -->
        <div class="space-y-4 pt-2 border-t border-zinc-200/80 dark:border-[#23262E]">
          <div class="flex items-center gap-2.5">
            <span class="w-7 h-7 rounded-full bg-[#B8F527] text-zinc-950 font-mono-num text-sm font-extrabold flex items-center justify-center shrink-0">3</span>
            <h3 class="font-display text-base sm:text-lg font-bold text-zinc-950 dark:text-white">Your Ideal Portion</h3>
          </div>

          ${
            plateDisplayRows.length === 0
              ? `
            <!-- Empty State: 3 Visual Sample Plate Cards -->
            <div class="space-y-3">
              <p class="text-sm sm:text-[15px] text-zinc-600 dark:text-zinc-300">
                Search or tap a quick-add dish above — or start with a 1-click sample plate for <strong class="text-zinc-950 dark:text-white">${advisorSlot}</strong>:
              </p>

              <div class="grid grid-cols-1 md:grid-cols-3 gap-4">
                ${samplePlatePreviews
                  .map(
                    (plate) => `
                  <button
                    type="button"
                    data-mf-combo="${esc(plate.comboKeys.join(','))}"
                    class="group text-left p-5 rounded-2xl bg-zinc-50 dark:bg-[#181B22] border border-zinc-200 dark:border-[#282C37] hover:border-[#B8FF2C] hover:shadow-[0_0_26px_-6px_rgba(184,255,44,0.45)] transition-all flex flex-col justify-between gap-4 min-h-[168px]"
                  >
                    <div class="space-y-3">
                      <div class="flex items-start justify-between gap-3">
                        <span class="w-12 h-12 rounded-2xl bg-[#B8F527]/20 dark:bg-[#B8F527]/15 border border-[#B8F527]/40 flex items-center justify-center text-2xl shrink-0" aria-hidden="true">${plate.emoji}</span>
                        <span class="px-2.5 py-1 rounded-lg bg-white dark:bg-[#121419] border border-zinc-200 dark:border-[#2C313D] text-sm font-semibold text-zinc-700 dark:text-zinc-200">
                          ${esc(plate.badge)}
                        </span>
                      </div>
                      <div class="space-y-1">
                        <h4 class="font-display text-base sm:text-lg font-bold text-zinc-950 dark:text-white group-hover:text-[#4D7C0F] dark:group-hover:text-[#B8FF2C] transition-colors">
                          ${esc(plate.title)}
                        </h4>
                        <p class="text-sm text-zinc-600 dark:text-zinc-300 leading-snug">
                          ${esc(plate.subtitle)}
                        </p>
                      </div>
                    </div>

                    <div class="flex items-center justify-between gap-2 pt-3 border-t border-zinc-200/80 dark:border-[#262A34]">
                      <span class="font-mono-num text-sm font-bold text-zinc-700 dark:text-zinc-300">~${formatNumber(plate.estimatedKcal)} kcal</span>
                      <span class="text-sm font-bold text-[#4D7C0F] dark:text-[#B8FF2C] group-hover:translate-x-0.5 transition-transform">
                        Try This Plate &rarr;
                      </span>
                    </div>
                  </button>
                `
                  )
                  .join('')}
              </div>
            </div>
          `
              : `
            <!-- Populated Portion Cards -->
            <div class="space-y-3.5">
              ${plateDisplayRows
                .map(({ item, adv, isCustom, displayWeightG, displayNutrition, householdMeasure }) => {
                  const hasWarning = adv.severity === 'danger' || adv.severity === 'caution';
                  return `
                    <div class="p-4 sm:p-5 rounded-2xl bg-zinc-50 dark:bg-[#181B22] border ${
                      adv.severity === 'danger'
                        ? 'border-red-500/50'
                        : adv.severity === 'caution'
                          ? 'border-amber-500/45'
                          : 'border-zinc-200 dark:border-[#262A34]'
                    } space-y-3.5">
                      <div class="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                        <!-- Dish Info + Exact Grams + Household Measure -->
                        <div class="flex items-start gap-3.5 min-w-0">
                          <div class="w-14 h-14 rounded-xl overflow-hidden shrink-0 border border-zinc-200/80 dark:border-[#2A2E38]">
                            ${renderFoodImage(item.image, item.name, 'w-full h-full object-cover')}
                          </div>
                          <div class="min-w-0 space-y-1.5">
                            <h4 class="font-display text-base sm:text-lg font-bold text-zinc-950 dark:text-white leading-snug">
                              ${esc(item.name)}
                            </h4>

                            <!-- Exact Gram Portion paired directly with Household Measure -->
                            <div class="flex flex-wrap items-center gap-2">
                              <span class="inline-flex items-baseline gap-1.5 px-3 py-1 rounded-xl ${
                                displayWeightG === 0
                                  ? 'bg-red-500/15 text-red-700 dark:text-red-300'
                                  : 'bg-[#B8F527]/20 dark:bg-[#B8F527]/15 text-[#3F6212] dark:text-[#B8F527]'
                              }">
                                <strong class="font-mono-num text-lg sm:text-xl font-extrabold">${displayWeightG}g</strong>
                                <span class="text-sm font-semibold opacity-90">(${esc(householdMeasure)})</span>
                              </span>

                              <span class="font-mono-num text-sm font-semibold text-zinc-700 dark:text-zinc-200">
                                ${displayNutrition.calories} kcal · P ${displayNutrition.proteinG}g · C ${displayNutrition.carbsG}g · F ${displayNutrition.fatG}g
                              </span>
                            </div>
                          </div>
                        </div>

                        <!-- Accessible Gram Fine-Tune Controls -->
                        <div class="flex flex-wrap items-center gap-2 shrink-0">
                          <button
                            type="button"
                            data-mf-step-uid="${esc(item.uid)}"
                            data-current-grams="${displayWeightG}"
                            data-step="-25"
                            aria-label="Decrease ${esc(item.name)} by 25 grams"
                            class="min-h-[44px] min-w-[52px] px-3 py-2 rounded-xl bg-zinc-200/80 dark:bg-[#242832] hover:bg-zinc-300 dark:hover:bg-[#2E3340] text-sm font-mono-num font-bold text-zinc-900 dark:text-white transition-colors"
                          >-25g</button>
                          <label class="inline-flex items-center gap-1 min-h-[44px] px-3 py-2 rounded-xl bg-white dark:bg-[#121419] border border-zinc-300 dark:border-[#2E333E] text-sm font-mono-num">
                            <input
                              type="number"
                              min="0"
                              max="900"
                              step="5"
                              data-mf-gram-input="${esc(item.uid)}"
                              value="${displayWeightG}"
                              aria-label="Portion in grams for ${esc(item.name)}"
                              class="w-16 bg-transparent text-center font-bold text-zinc-950 dark:text-white focus:outline-none"
                            />
                            <span class="text-zinc-500 dark:text-zinc-400 font-semibold">g</span>
                          </label>
                          <button
                            type="button"
                            data-mf-step-uid="${esc(item.uid)}"
                            data-current-grams="${displayWeightG}"
                            data-step="25"
                            aria-label="Increase ${esc(item.name)} by 25 grams"
                            class="min-h-[44px] min-w-[52px] px-3 py-2 rounded-xl bg-zinc-200/80 dark:bg-[#242832] hover:bg-zinc-300 dark:hover:bg-[#2E3340] text-sm font-mono-num font-bold text-zinc-900 dark:text-white transition-colors"
                          >+25g</button>
                          ${
                            isCustom && Math.abs(displayWeightG - adv.recommendedWeightG) > 3
                              ? `<button
                                  type="button"
                                  data-mf-reset-ideal="${esc(item.uid)}"
                                  class="min-h-[44px] px-3 py-2 rounded-xl border border-[#658C0A]/40 dark:border-[#B8F527]/50 text-sm font-bold text-[#4D7C0F] dark:text-[#B8F527] hover:bg-[#B8F527]/15 transition-colors"
                                >Ideal (${adv.recommendedWeightG}g)</button>`
                              : ''
                          }
                          <button
                            type="button"
                            data-mf-remove-uid="${esc(item.uid)}"
                            aria-label="Remove ${esc(item.name)}"
                            class="min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center text-zinc-500 hover:text-red-500 hover:bg-red-500/10 transition-colors"
                          >${icon('trash', 'w-4 h-4')}</button>
                        </div>
                      </div>

                      <!-- Concise Personalized Health Note / Allergy Warning / Healthy Swap -->
                      ${
                        hasWarning || adv.swap || adv.primaryReason
                          ? `
                        <div class="p-3.5 rounded-xl border text-sm space-y-2 ${
                          adv.severity === 'danger'
                            ? 'bg-red-500/10 border-red-500/40 text-red-800 dark:text-red-200'
                            : adv.severity === 'caution'
                              ? 'bg-amber-500/10 border-amber-500/40 text-amber-900 dark:text-amber-100'
                              : 'bg-white dark:bg-[#13161C] border-zinc-200 dark:border-[#252933] text-zinc-700 dark:text-zinc-300'
                        }">
                          <p class="leading-relaxed">
                            ${adv.severity === 'danger' ? '<strong>Allergy Alert:</strong> ' : ''}${esc(adv.primaryReason)}
                          </p>
                          ${
                            adv.warnings.length > 0 && adv.warnings[0] !== adv.primaryReason
                              ? `<p class="font-semibold leading-snug">⚠ ${esc(adv.warnings[0])}</p>`
                              : ''
                          }
                          ${
                            adv.swap
                              ? `
                            <div class="pt-2 flex flex-wrap items-center justify-between gap-2.5 border-t border-current/15">
                              <span>
                                Healthier swap: <strong>${esc(adv.swap.name)}</strong> (~${adv.swap.recommendedWeightG}g · ${adv.swap.calories} kcal)
                              </span>
                              <button
                                type="button"
                                data-mf-swap-uid="${esc(item.uid)}"
                                data-swap-key="${esc(adv.swap.key)}"
                                data-swap-grams="${adv.swap.recommendedWeightG}"
                                class="min-h-[40px] px-4 py-1.5 rounded-xl bg-zinc-950 dark:bg-white text-white dark:text-zinc-950 text-sm font-bold shrink-0 hover:opacity-90 transition-opacity"
                              >Swap to ${esc(adv.swap.name.split('(')[0].trim())}</button>
                            </div>
                          `
                              : ''
                          }
                        </div>
                      `
                          : ''
                      }
                    </div>
                  `;
                })
                .join('')}

              ${
                advisorEval.underTargetTip
                  ? `<p class="text-sm text-zinc-600 dark:text-zinc-300 px-1">${esc(advisorEval.underTargetTip)}</p>`
                  : ''
              }

              <!-- Color-Coded Plate Balance Bar + 1-Click Log Meal CTA -->
              <div
                id="mf-plate-balance-card"
                class="p-5 rounded-2xl bg-zinc-50 dark:bg-[#181B22] border border-zinc-200 dark:border-[#262A34] space-y-4"
              >
                <div class="flex flex-col sm:flex-row sm:items-baseline justify-between gap-1.5">
                  <h4 class="font-display text-base sm:text-lg font-bold text-zinc-950 dark:text-white">
                    Plate Balance
                  </h4>
                  <p class="font-mono-num text-sm sm:text-base font-bold text-zinc-900 dark:text-white">
                    Total: <span class="text-[#4D7C0F] dark:text-[#B8F527]">${formatNumber(plateTotals.calories)} kcal</span> / ~${formatNumber(advisorEval.slotBudget.effectiveKcal)} kcal ${advisorSlot} Budget
                  </p>
                </div>

                <!-- Color-Coded Horizontal Macro Split Bar -->
                <div
                  class="h-3.5 w-full rounded-full bg-zinc-200 dark:bg-[#252933] overflow-hidden flex"
                  role="img"
                  aria-label="Plate macro balance: Protein ${plateBalance.proteinPct} percent, Carbs ${plateBalance.carbsPct} percent, Fat ${plateBalance.fatPct} percent"
                >
                  ${
                    plateBalance.proteinPct > 0
                      ? `<div class="h-full bg-[#22C55E] transition-all duration-300" style="width:${plateBalance.proteinPct}%;"></div>`
                      : ''
                  }
                  ${
                    plateBalance.carbsPct > 0
                      ? `<div class="h-full bg-[#38BDF8] transition-all duration-300" style="width:${plateBalance.carbsPct}%;"></div>`
                      : ''
                  }
                  ${
                    plateBalance.fatPct > 0
                      ? `<div class="h-full bg-[#F59E0B] transition-all duration-300" style="width:${plateBalance.fatPct}%;"></div>`
                      : ''
                  }
                </div>

                <!-- Macro Legend (% & g) -->
                <div class="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-sm font-semibold text-zinc-700 dark:text-zinc-200">
                  <span class="inline-flex items-center gap-2">
                    <span class="w-3 h-3 rounded-full bg-[#22C55E] shrink-0"></span>
                    <span>Protein <strong class="font-mono-num text-zinc-950 dark:text-white">${plateBalance.proteinPct}%</strong> (${plateBalance.proteinG}g)</span>
                  </span>
                  <span class="inline-flex items-center gap-2">
                    <span class="w-3 h-3 rounded-full bg-[#38BDF8] shrink-0"></span>
                    <span>Carbs <strong class="font-mono-num text-zinc-950 dark:text-white">${plateBalance.carbsPct}%</strong> (${plateBalance.carbsG}g)</span>
                  </span>
                  <span class="inline-flex items-center gap-2">
                    <span class="w-3 h-3 rounded-full bg-[#F59E0B] shrink-0"></span>
                    <span>Fat <strong class="font-mono-num text-zinc-950 dark:text-white">${plateBalance.fatPct}%</strong> (${plateBalance.fatG}g)</span>
                  </span>
                </div>

                <!-- 1-Click Neon Lime Log CTA -->
                <div class="pt-1 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <p class="text-sm text-zinc-600 dark:text-zinc-300">
                    Logs <strong class="font-mono-num text-zinc-950 dark:text-white">${plateDisplayRows.filter((r) => r.displayWeightG > 0).length}</strong> dish${plateDisplayRows.filter((r) => r.displayWeightG > 0).length === 1 ? '' : 'es'} (~${formatNumber(plateTotals.weightG)}g) into <strong class="text-zinc-950 dark:text-white">${advisorSlot}</strong>.
                  </p>
                  <button
                    type="button"
                    data-action="mf-log-plate"
                    ${plateTotals.weightG <= 0 ? 'disabled' : ''}
                    class="w-full sm:w-auto min-h-[48px] px-6 py-3 rounded-2xl bg-[#B8F527] hover:bg-[#A8E51B] disabled:opacity-45 text-zinc-950 text-base font-extrabold inline-flex items-center justify-center gap-2 transition-colors shadow-sm"
                  >
                    <span>+ Log This Meal to Today</span>
                  </button>
                </div>
              </div>
            </div>
          `
          }
        </div>
      </section>

      <!-- Bottom Grid: Searchable Food Logs + Editable Profile/Biometrics -->
      <div class="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <!-- Food Logs -->
        <section class="lg:col-span-7 rounded-3xl bg-white dark:bg-[#131518] border border-zinc-200 dark:border-[#24272F] p-5 sm:p-6 space-y-5">
          <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h2 class="font-display text-xl font-bold text-zinc-950 dark:text-white">Food Log History</h2>
            <div class="relative w-full sm:w-60">
              <span class="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400">${icon('search', 'w-4 h-4')}</span>
              <input
                id="food-search-input"
                type="search"
                value="${esc(ui.foodFilter?.query || '')}"
                placeholder="Search logged meals..."
                aria-label="Search logged meals"
                class="w-full pl-9 pr-3 py-2 rounded-xl bg-zinc-50 dark:bg-[#1B1D23] border border-zinc-200 dark:border-[#2B2E36] text-xs text-zinc-900 dark:text-white focus:outline-none focus:border-[#B8F527]"
              />
            </div>
          </div>

          <div class="flex items-center gap-1.5 overflow-x-auto pb-1">
            ${['All', 'Breakfast', 'Lunch', 'Snack', 'Dinner']
              .map(
                (tab) => `
              <button
                type="button"
                data-food-filter="${tab}"
                class="px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                  mealFilter === tab
                    ? 'bg-[#B8F527] text-zinc-950'
                    : 'bg-zinc-100 dark:bg-[#1C1F25] text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-[#252830]'
                }"
              >${tab}</button>
            `
              )
              .join('')}
          </div>

          ${
            sortedDates.length === 0
              ? `
            <div class="py-12 px-4 text-center space-y-3 rounded-2xl bg-zinc-50 dark:bg-[#17191E] border border-dashed border-zinc-200 dark:border-[#292D36]">
              <p class="text-sm font-semibold text-zinc-900 dark:text-white">
                ${state.foodLogs.length === 0 ? 'No foods logged yet' : 'No logged foods match your filter'}
              </p>
              <p class="text-xs text-zinc-500 dark:text-zinc-400">
                Analyze a meal photo or log a planned dish to track daily macros.
              </p>
              <div class="flex justify-center gap-2 pt-1">
                ${
                  state.foodLogs.length > 0
                    ? `<button type="button" data-action="clear-food-filter" class="px-4 py-2 rounded-full border border-zinc-300 dark:border-[#2D313B] text-xs font-semibold text-zinc-700 dark:text-zinc-200">Clear Filters</button>`
                    : ''
                }
                <button type="button" data-nav="scanner" class="px-4 py-2 rounded-full bg-[#B8F527] text-zinc-950 text-xs font-semibold">Scan Food Photo</button>
              </div>
            </div>
          `
              : `
            <div class="space-y-5">
              ${sortedDates
                .map(
                  (dateISO) => `
                <div class="space-y-2.5">
                  <h3 class="text-xs font-semibold text-zinc-500 dark:text-zinc-400">${formatDateGroup(dateISO)}</h3>
                  <div class="space-y-2.5">
                    ${grouped[dateISO]
                      .map(
                        (entry) => `
                      <div class="p-3 rounded-2xl bg-zinc-50 dark:bg-[#181A20] border border-zinc-200/70 dark:border-[#252831] flex items-center gap-3.5">
                        <div class="w-14 h-14 rounded-xl overflow-hidden shrink-0">
                          ${renderFoodImage(entry.image, entry.name, 'w-full h-full object-cover')}
                        </div>
                        <div class="flex-1 min-w-0">
                          <div class="flex items-center justify-between gap-2">
                            <p class="text-sm font-semibold text-zinc-950 dark:text-white truncate">${esc(entry.name)}</p>
                            <span class="font-mono-num text-xs font-bold text-zinc-900 dark:text-[#B8F527] shrink-0">${Number(entry.calories) || 0} kcal</span>
                          </div>
                          <p class="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5 truncate">
                            ${esc(entry.mealType)} · ${esc(entry.timeLabel)} · ${esc(entry.source)}
                          </p>
                          <p class="text-[11px] font-mono-num text-zinc-600 dark:text-zinc-300 mt-1">
                            P ${Number(entry.proteinG) || 0}g · C ${Number(entry.carbsG) || 0}g · F ${Number(entry.fatG) || 0}g
                          </p>
                        </div>
                        <button
                          type="button"
                          data-delete-log="${esc(entry.id)}"
                          aria-label="Delete ${esc(entry.name)}"
                          class="w-9 h-9 rounded-full flex items-center justify-center text-zinc-400 hover:text-red-500 hover:bg-red-500/10 transition-colors shrink-0"
                        >${icon('trash', 'w-4 h-4')}</button>
                      </div>
                    `
                      )
                      .join('')}
                  </div>
                </div>
              `
                )
                .join('')}
            </div>
          `
          }
        </section>

        <!-- Editable Profile, Biometrics, Conditions & Allergies -->
        <section class="lg:col-span-5 rounded-3xl bg-white dark:bg-[#131518] border border-zinc-200 dark:border-[#24272F] p-5 sm:p-6 space-y-5">
          <div>
            <h2 class="font-display text-xl font-bold text-zinc-950 dark:text-white">Profile &amp; Biometrics</h2>
            <p class="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">Updates targets and allergy filters across all screens.</p>
          </div>

          <form id="profile-edit-form" class="space-y-4">
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label for="prof-name" class="block text-xs font-medium text-zinc-600 dark:text-zinc-300 mb-1">Display Name</label>
                <input id="prof-name" name="name" type="text" value="${esc(state.profile.name)}" class="w-full px-3 py-2 rounded-xl bg-zinc-50 dark:bg-[#1B1D23] border border-zinc-200 dark:border-[#2B2E36] text-xs text-zinc-900 dark:text-white" />
              </div>
              <div>
                <label for="prof-age" class="block text-xs font-medium text-zinc-600 dark:text-zinc-300 mb-1">Age (yrs)</label>
                <input id="prof-age" name="age" type="number" step="1" min="13" max="100" value="${state.profile.biometrics.age || 29}" class="w-full px-3 py-2 rounded-xl bg-zinc-50 dark:bg-[#1B1D23] border border-zinc-200 dark:border-[#2B2E36] text-xs font-mono-num text-zinc-900 dark:text-white" />
              </div>
              <div>
                <label for="prof-weight" class="block text-xs font-medium text-zinc-600 dark:text-zinc-300 mb-1">Weight (kg)</label>
                <input id="prof-weight" name="weightKg" type="number" step="0.5" min="35" max="250" value="${state.profile.biometrics.weightKg}" class="w-full px-3 py-2 rounded-xl bg-zinc-50 dark:bg-[#1B1D23] border border-zinc-200 dark:border-[#2B2E36] text-xs font-mono-num text-zinc-900 dark:text-white" />
              </div>
              <div>
                <label for="prof-height" class="block text-xs font-medium text-zinc-600 dark:text-zinc-300 mb-1">Height (cm)</label>
                <input id="prof-height" name="heightCm" type="number" step="0.5" min="110" max="230" value="${state.profile.biometrics.heightCm}" class="w-full px-3 py-2 rounded-xl bg-zinc-50 dark:bg-[#1B1D23] border border-zinc-200 dark:border-[#2B2E36] text-xs font-mono-num text-zinc-900 dark:text-white" />
              </div>
              <div>
                <label for="prof-activity" class="block text-xs font-medium text-zinc-600 dark:text-zinc-300 mb-1">Activity Level</label>
                <select id="prof-activity" name="activityLevel" class="w-full px-3 py-2 rounded-xl bg-zinc-50 dark:bg-[#1B1D23] border border-zinc-200 dark:border-[#2B2E36] text-xs text-zinc-900 dark:text-white">
                  <option value="sedentary" ${state.profile.biometrics.activityLevel === 'sedentary' ? 'selected' : ''}>Sedentary</option>
                  <option value="light" ${state.profile.biometrics.activityLevel === 'light' ? 'selected' : ''}>Lightly Active</option>
                  <option value="moderate" ${(state.profile.biometrics.activityLevel || 'moderate') === 'moderate' ? 'selected' : ''}>Moderately Active</option>
                  <option value="very" ${state.profile.biometrics.activityLevel === 'very' ? 'selected' : ''}>Very Active</option>
                  <option value="athlete" ${state.profile.biometrics.activityLevel === 'athlete' ? 'selected' : ''}>Athlete</option>
                </select>
              </div>
              <div>
                <label for="prof-goal" class="block text-xs font-medium text-zinc-600 dark:text-zinc-300 mb-1">Goal</label>
                <select id="prof-goal" name="goal" class="w-full px-3 py-2 rounded-xl bg-zinc-50 dark:bg-[#1B1D23] border border-zinc-200 dark:border-[#2B2E36] text-xs text-zinc-900 dark:text-white">
                  <option value="lose" ${state.profile.biometrics.goal === 'lose' ? 'selected' : ''}>Fat Loss</option>
                  <option value="maintain" ${state.profile.biometrics.goal === 'maintain' ? 'selected' : ''}>Maintenance</option>
                  <option value="recomp" ${state.profile.biometrics.goal === 'recomp' ? 'selected' : ''}>Body Recomp</option>
                  <option value="gain" ${state.profile.biometrics.goal === 'gain' ? 'selected' : ''}>Lean Gain</option>
                </select>
              </div>
            </div>

            <div>
              <span class="block text-xs font-medium text-zinc-600 dark:text-zinc-300 mb-1.5">Health Conditions</span>
              <div class="flex flex-wrap gap-1.5">
                ${HEALTH_CONDITIONS.map((c) => {
                  const active = state.profile.healthConditions.includes(c);
                  return `
                    <label class="cursor-pointer px-2.5 py-1 rounded-lg text-[11px] font-medium border ${
                      active
                        ? 'bg-[#B8F527]/15 text-[#658C0A] dark:text-[#B8F527] border-[#B8F527]/60'
                        : 'bg-zinc-50 dark:bg-[#1B1D23] text-zinc-600 dark:text-zinc-400 border-zinc-200 dark:border-[#2B2E36]'
                    }">
                      <input type="checkbox" name="conditions" value="${c}" ${active ? 'checked' : ''} class="sr-only" />
                      <span>${c}</span>
                    </label>
                  `;
                }).join('')}
              </div>
            </div>

            <div>
              <span class="block text-xs font-medium text-zinc-600 dark:text-zinc-300 mb-1.5">Allergies</span>
              <div class="flex flex-wrap gap-1.5">
                ${ALLERGY_OPTIONS.map((a) => {
                  const active = state.profile.allergies.includes(a);
                  return `
                    <label class="cursor-pointer px-2.5 py-1 rounded-lg text-[11px] font-medium border ${
                      active
                        ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/60'
                        : 'bg-zinc-50 dark:bg-[#1B1D23] text-zinc-600 dark:text-zinc-400 border-zinc-200 dark:border-[#2B2E36]'
                    }">
                      <input type="checkbox" name="allergies" value="${a}" ${active ? 'checked' : ''} class="sr-only" />
                      <span>${a}</span>
                    </label>
                  `;
                }).join('')}
              </div>
            </div>

            <button
              type="submit"
              class="w-full py-2.5 rounded-full bg-[#B8F527] hover:bg-[#A8E51B] text-zinc-950 text-xs font-bold transition-colors"
            >Save Profile Changes</button>
          </form>
        </section>
      </div>
    </div>
  `;
}

function renderMacroBar(label, current, target, colorHex) {
  const safeTarget = Math.max(1, Number(target) || 100);
  const pct = Math.min(100, Math.round((current / safeTarget) * 100));
  return `
    <div class="space-y-1">
      <div class="flex justify-between text-xs">
        <span class="font-medium text-zinc-600 dark:text-zinc-300">${label}</span>
        <span class="font-mono-num font-semibold text-zinc-900 dark:text-white">${current}g / ${safeTarget}g</span>
      </div>
      <div class="h-2 rounded-full bg-zinc-200 dark:bg-[#24272F] overflow-hidden">
        <div class="h-full rounded-full transition-all duration-300" style="width:${pct}%;background:${colorHex};"></div>
      </div>
    </div>
  `;
}

function buildHistorySeries(foodLogs, targetCalories, rangeDays) {
  const series = [];
  for (let i = rangeDays - 1; i >= 0; i--) {
    const iso = getOffsetDateISO(i);
    const actual = summarizeDailyLogs(foodLogs, iso);
    let calories = actual.calories;
    let proteinG = actual.proteinG;
    let carbsG = actual.carbsG;
    let fatG = actual.fatG;

    // Fill historical days where user has not logged yet with deterministic baseline history
    if (actual.count === 0 && i > 0) {
      const wave = ((i * 7 + 3) % 11) - 5; // -5..+5 deterministic variance
      calories = Math.max(1350, Math.round(targetCalories + wave * 42));
      proteinG = Math.round((calories * 0.3) / 4);
      carbsG = Math.round((calories * 0.42) / 4);
      fatG = Math.round((calories * 0.28) / 9);
    }

    const d = new Date();
    d.setDate(d.getDate() - i);
    const shortLabel =
      rangeDays === 7
        ? d.toLocaleDateString('en-US', { weekday: 'short' })
        : `${d.getMonth() + 1}/${d.getDate()}`;

    series.push({
      iso,
      label: iso,
      shortLabel,
      calories,
      proteinG,
      carbsG,
      fatG,
    });
  }
  return series;
}

export function bindMyFoodsViewEvents(root) {
  root.querySelector('[data-action="myfoods-demo-signin"]')?.addEventListener('click', () => {
    store.demoSignIn();
    showToast('Signed in to Demo Profile');
  });

  root.querySelector('[data-action="myfoods-open-auth"]')?.addEventListener('click', () => {
    store.setUI({ authModalOpen: true, authModalTab: 'login' });
  });

  root.querySelector('#myfoods-illness-select')?.addEventListener('change', (e) => {
    store.setIllnessMode(e.target.value);
    showToast('Synced wellness mode with Meal Planner');
  });

  root.querySelector('[data-action="refresh-dashboard"]')?.addEventListener('click', () => {
    store.refreshWorkspace();
  });

  root.querySelector('[data-action="toggle-sim-error"]')?.addEventListener('click', () => {
    store.setUI({ simulatedError: !store.getUI().simulatedError });
  });

  root.querySelector('[data-action="retry-sync"]')?.addEventListener('click', () => {
    store.setUI({ simulatedError: false, syncError: '' });
    store.refreshWorkspace();
  });

  root.querySelectorAll('[data-chart-range]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const days = Number(btn.getAttribute('data-chart-range')) || 7;
      store.setChartRangeDays(days);
    })
  );

  root.querySelector('#food-search-input')?.addEventListener('input', (e) => {
    const val = e.target.value;
    store.setUI({
      foodFilter: {
        ...store.getUI().foodFilter,
        query: val,
      },
    });
    // Keep focus inside search input after render
    requestAnimationFrame(() => {
      const inp = document.querySelector('#food-search-input');
      if (inp) {
        inp.focus();
        inp.setSelectionRange(val.length, val.length);
      }
    });
  });

  root.querySelectorAll('[data-food-filter]').forEach((btn) =>
    btn.addEventListener('click', () => {
      store.setUI({
        foodFilter: {
          ...store.getUI().foodFilter,
          mealType: btn.getAttribute('data-food-filter'),
        },
      });
    })
  );

  root.querySelector('[data-action="clear-food-filter"]')?.addEventListener('click', () => {
    store.setUI({ foodFilter: { query: '', mealType: 'All' } });
  });

  root.querySelectorAll('[data-delete-log]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-delete-log');
      store.deleteFoodLog(id);
      showToast('Removed food log entry');
    })
  );

  // --- Smart Meal Builder & Personalized Portion Advisor Events (My Foods) ---
  if (activeAutocompleteOutsideHandler) {
    document.removeEventListener('mousedown', activeAutocompleteOutsideHandler);
    activeAutocompleteOutsideHandler = null;
  }

  const updateAdvisorUI = (patch) => {
    const cur = store.getUI().myFoodsAdvisor || {
      mealSlot: 'Lunch',
      searchQuery: '',
      category: 'all',
      selectedItems: [],
    };
    store.setUI({
      myFoodsAdvisor: {
        ...cur,
        ...patch,
      },
    });
  };

  const addDishKeyToPlate = (key) => {
    if (!key) return;
    const cur = store.getUI().myFoodsAdvisor || { selectedItems: [] };
    const newItem = buildAdvisorItemFromKey(key);
    updateAdvisorUI({
      selectedItems: [...(cur.selectedItems || []), newItem],
    });
    showToast(`Added ${newItem.name.split('(')[0].trim()} to your plate`);
  };

  root.querySelectorAll('[data-mf-advisor-slot]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const slot = normalizeMealSlot(btn.getAttribute('data-mf-advisor-slot'));
      updateAdvisorUI({ mealSlot: slot });
    })
  );

  // Google-Style Smart Autocomplete Search Bar (in-place DOM updates; zero focus loss)
  const autoWrap = root.querySelector('#mf-autocomplete-wrap');
  const searchInput = root.querySelector('#mf-advisor-search');
  const searchClearBtn = root.querySelector('#mf-advisor-search-clear');
  const dropdownEl = root.querySelector('#mf-advisor-autocomplete');

  if (autoWrap && searchInput && dropdownEl) {
    const ragCategoryByKey = new Map(RAG_FOOD_ITEMS.map((f) => [f.id, f.category || 'all']));
    const allCatalogFoods = getAllSelectableFoodProfiles();
    let currentSuggestions = [];
    let activeIdx = -1;
    let isOpen = false;

    const closeDropdown = () => {
      isOpen = false;
      activeIdx = -1;
      dropdownEl.classList.add('hidden');
      searchInput.setAttribute('aria-expanded', 'false');
    };

    const syncClearButton = () => {
      if (!searchClearBtn) return;
      if (searchInput.value.trim().length > 0) {
        searchClearBtn.classList.remove('hidden');
        searchClearBtn.classList.add('inline-flex');
      } else {
        searchClearBtn.classList.add('hidden');
        searchClearBtn.classList.remove('inline-flex');
      }
    };

    const renderDropdown = (query) => {
      currentSuggestions = searchMealBuilderFoods(allCatalogFoods, query, ragCategoryByKey, 12);
      if (activeIdx >= currentSuggestions.length) {
        activeIdx = currentSuggestions.length > 0 ? 0 : -1;
      }

      if (currentSuggestions.length === 0) {
        dropdownEl.innerHTML = `
          <div class="px-4 py-5 text-center text-sm text-zinc-500 dark:text-zinc-400">
            No matching dishes found for "<strong class="text-zinc-900 dark:text-white">${esc(query)}</strong>". Try rice, fish, egg, dal, shak, or biryani.
          </div>
        `;
      } else {
        dropdownEl.innerHTML = currentSuggestions
          .map((food, idx) => {
            const isHighlighted = idx === activeIdx;
            const baseG = extractBaseWeightG(food);
            return `
              <button
                type="button"
                role="option"
                aria-selected="${isHighlighted ? 'true' : 'false'}"
                data-mf-suggest-key="${esc(food.key)}"
                data-mf-suggest-idx="${idx}"
                class="w-full min-h-[52px] px-4 py-3 text-left flex items-center justify-between gap-3 transition-colors ${
                  isHighlighted
                    ? 'bg-[#B8F527]/20 dark:bg-[#B8F527]/15'
                    : 'hover:bg-zinc-50 dark:hover:bg-[#20242E]'
                }"
              >
                <div class="min-w-0 space-y-0.5">
                  <p class="text-sm sm:text-[15px] font-bold text-zinc-950 dark:text-white truncate">
                    ${esc(food.name)}
                  </p>
                  <div class="flex flex-wrap items-center gap-2 text-sm text-zinc-600 dark:text-zinc-300">
                    <span class="px-2 py-0.5 rounded-md bg-zinc-100 dark:bg-[#252933] text-xs font-semibold text-zinc-700 dark:text-zinc-200">
                      ${esc(food.categoryLabel)}
                    </span>
                    <span class="font-mono-num text-sm">~${baseG}g · ${food.calories} kcal</span>
                  </div>
                </div>
                <span class="px-3.5 py-1.5 rounded-xl bg-[#B8F527] text-zinc-950 text-sm font-bold shrink-0">
                  + Add
                </span>
              </button>
            `;
          })
          .join('');

        dropdownEl.querySelectorAll('[data-mf-suggest-key]').forEach((rowBtn) => {
          rowBtn.addEventListener('mousedown', (ev) => {
            ev.preventDefault();
            const key = rowBtn.getAttribute('data-mf-suggest-key');
            searchInput.value = '';
            syncClearButton();
            closeDropdown();
            addDishKeyToPlate(key);
          });
        });
      }

      isOpen = true;
      dropdownEl.classList.remove('hidden');
      searchInput.setAttribute('aria-expanded', 'true');
    };

    const highlightActiveRow = () => {
      const rows = dropdownEl.querySelectorAll('[data-mf-suggest-idx]');
      rows.forEach((row, idx) => {
        const active = idx === activeIdx;
        row.setAttribute('aria-selected', active ? 'true' : 'false');
        row.classList.toggle('bg-[#B8F527]/20', active);
        row.classList.toggle('dark:bg-[#B8F527]/15', active);
        if (active) {
          row.scrollIntoView({ block: 'nearest' });
        }
      });
    };

    searchInput.addEventListener('focus', () => {
      renderDropdown(searchInput.value);
    });

    searchInput.addEventListener('input', () => {
      syncClearButton();
      activeIdx = 0;
      renderDropdown(searchInput.value);
    });

    searchInput.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (!isOpen) {
          activeIdx = 0;
          renderDropdown(searchInput.value);
          return;
        }
        if (currentSuggestions.length > 0) {
          activeIdx = (activeIdx + 1) % currentSuggestions.length;
          highlightActiveRow();
        }
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (!isOpen) {
          renderDropdown(searchInput.value);
        }
        if (currentSuggestions.length > 0) {
          activeIdx = activeIdx <= 0 ? currentSuggestions.length - 1 : activeIdx - 1;
          highlightActiveRow();
        }
      } else if (e.key === 'Enter') {
        if (isOpen && currentSuggestions.length > 0) {
          e.preventDefault();
          const chosen = currentSuggestions[activeIdx >= 0 ? activeIdx : 0];
          if (chosen) {
            searchInput.value = '';
            syncClearButton();
            closeDropdown();
            addDishKeyToPlate(chosen.key);
          }
        }
      } else if (e.key === 'Escape') {
        if (isOpen) {
          e.preventDefault();
          closeDropdown();
        }
      }
    });

    searchClearBtn?.addEventListener('click', () => {
      searchInput.value = '';
      syncClearButton();
      activeIdx = -1;
      renderDropdown('');
      searchInput.focus();
    });

    activeAutocompleteOutsideHandler = (e) => {
      if (!autoWrap.contains(e.target)) {
        closeDropdown();
      }
    };
    document.addEventListener('mousedown', activeAutocompleteOutsideHandler);
  }

  root.querySelectorAll('[data-mf-quick-add]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const key = btn.getAttribute('data-mf-quick-add');
      addDishKeyToPlate(key);
    })
  );

  root.querySelectorAll('[data-mf-combo]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const rawKeys = String(btn.getAttribute('data-mf-combo') || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      if (rawKeys.length === 0) return;
      const built = rawKeys.map((k) => buildAdvisorItemFromKey(k));
      updateAdvisorUI({ selectedItems: built });
      showToast(`Loaded ${built.length}-dish plate — portions tailored to your budget`);
    })
  );

  root.querySelectorAll('[data-mf-step-uid]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const uid = btn.getAttribute('data-mf-step-uid');
      const step = Number(btn.getAttribute('data-step')) || 0;
      const displayedNow = Number(btn.getAttribute('data-current-grams'));
      const cur = store.getUI().myFoodsAdvisor || { selectedItems: [] };
      const nextItems = (cur.selectedItems || []).map((it) => {
        if (it.uid !== uid) return it;
        const base = Number.isFinite(displayedNow)
          ? displayedNow
          : Number(it.chosenWeightG) || it.baseWeightG;
        return {
          ...it,
          chosenWeightG: Math.max(0, Math.min(900, Math.round(base + step))),
          isCustomWeight: true,
        };
      });
      updateAdvisorUI({ selectedItems: nextItems });
    })
  );

  root.querySelectorAll('[data-mf-gram-input]').forEach((inp) =>
    inp.addEventListener('change', (e) => {
      const uid = inp.getAttribute('data-mf-gram-input');
      const grams = Math.max(0, Math.min(900, Math.round(Number(e.target.value) || 0)));
      const cur = store.getUI().myFoodsAdvisor || { selectedItems: [] };
      const nextItems = (cur.selectedItems || []).map((it) =>
        it.uid === uid ? { ...it, chosenWeightG: grams, isCustomWeight: true } : it
      );
      updateAdvisorUI({ selectedItems: nextItems });
    })
  );

  root.querySelectorAll('[data-mf-reset-ideal]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const uid = btn.getAttribute('data-mf-reset-ideal');
      const cur = store.getUI().myFoodsAdvisor || { selectedItems: [] };
      const nextItems = (cur.selectedItems || []).map((it) =>
        it.uid === uid ? { ...it, isCustomWeight: false } : it
      );
      updateAdvisorUI({ selectedItems: nextItems });
      showToast('Reset dish to your ideal recommended portion');
    })
  );

  root.querySelectorAll('[data-mf-remove-uid]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const uid = btn.getAttribute('data-mf-remove-uid');
      const cur = store.getUI().myFoodsAdvisor || { selectedItems: [] };
      updateAdvisorUI({
        selectedItems: (cur.selectedItems || []).filter((it) => it.uid !== uid),
      });
    })
  );

  root.querySelectorAll('[data-mf-swap-uid]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const uid = btn.getAttribute('data-mf-swap-uid');
      const swapKey = btn.getAttribute('data-swap-key');
      const swapGrams = Number(btn.getAttribute('data-swap-grams')) || 180;
      if (!uid || !swapKey) return;
      const cur = store.getUI().myFoodsAdvisor || { selectedItems: [] };
      const replacement = buildAdvisorItemFromKey(swapKey, swapGrams, false);
      const nextItems = (cur.selectedItems || []).map((it) =>
        it.uid === uid ? replacement : it
      );
      updateAdvisorUI({ selectedItems: nextItems });
      showToast(`Swapped to ${replacement.name.split('(')[0].trim()}`);
    })
  );

  root.querySelector('[data-action="mf-clear-tray"]')?.addEventListener('click', () => {
    updateAdvisorUI({ selectedItems: [] });
  });

  root.querySelector('[data-action="mf-log-plate"]')?.addEventListener('click', async () => {
    const cur = store.getUI().myFoodsAdvisor || { mealSlot: 'Lunch', selectedItems: [] };
    const mealSlot = normalizeMealSlot(cur.mealSlot || 'Lunch');
    const items = cur.selectedItems || [];
    if (items.length === 0) return;

    const advice = recommendMealPortions({
      items,
      mealSlot,
      state: store.getState(),
    });
    const advMap = new Map(advice.items.map((it) => [it.uid, it]));

    let loggedCount = 0;
    let totalKcalLogged = 0;
    for (const item of items) {
      const adv = advMap.get(item.uid);
      if (!adv) continue;
      const useCustom = Boolean(item.isCustomWeight);
      const targetGrams = useCustom ? adv.currentWeightG : adv.recommendedWeightG;
      if (targetGrams <= 0) continue;
      const nut = useCustom ? adv.currentNutrition : adv.recommendedNutrition;
      const measure = estimateHouseholdMeasure(targetGrams, item);

      const saved = await store.addFoodLog({
        name: item.name,
        mealType: mealSlot,
        calories: nut.calories,
        proteinG: nut.proteinG,
        carbsG: nut.carbsG,
        fatG: nut.fatG,
        fiberG: nut.fiberG,
        portion: `${targetGrams}g (${measure})`,
        image: item.image,
        confidence: 98,
        allergens: item.allergens || [],
        source: 'Smart Meal Builder',
      });
      if (saved) {
        loggedCount += 1;
        totalKcalLogged += Number(nut.calories) || 0;
      }
    }

    if (loggedCount > 0) {
      updateAdvisorUI({ selectedItems: [] });
      showToast(
        `Logged ${loggedCount} dish${loggedCount === 1 ? '' : 'es'} (${formatNumber(totalKcalLogged)} kcal) to ${mealSlot}`
      );
    } else {
      showToast('No safe non-zero dishes to log', 'warning');
    }
  });

  // Instant visual toggle on checkbox labels inside profile form
  root.querySelectorAll('#profile-edit-form input[type="checkbox"]').forEach((cb) =>
    cb.addEventListener('change', () => {
      const form = root.querySelector('#profile-edit-form');
      if (!form) return;
      const conditions = Array.from(form.querySelectorAll('input[name="conditions"]:checked')).map(
        (i) => i.value
      );
      const allergies = Array.from(form.querySelectorAll('input[name="allergies"]:checked')).map(
        (i) => i.value
      );
      store.saveProfileAndTargets({
        name: form.name.value.trim() || store.getState().profile.name,
        biometrics: {
          age: Number(form.age?.value) || store.getState().profile.biometrics.age || 29,
          weightKg: Number(form.weightKg.value) || store.getState().profile.biometrics.weightKg,
          heightCm: Number(form.heightCm.value) || store.getState().profile.biometrics.heightCm,
          activityLevel:
            form.activityLevel?.value || store.getState().profile.biometrics.activityLevel || 'moderate',
          goal: form.goal.value,
        },
        healthConditions: conditions,
        allergies,
      });
      showToast('Updated profile filters & portion recommendations');
    })
  );

  root.querySelector('#profile-edit-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const conditions = Array.from(form.querySelectorAll('input[name="conditions"]:checked')).map(
      (i) => i.value
    );
    const allergies = Array.from(form.querySelectorAll('input[name="allergies"]:checked')).map(
      (i) => i.value
    );
    store.saveProfileAndTargets({
      name: form.name.value.trim() || store.getState().profile.name,
      biometrics: {
        age: Number(form.age?.value) || store.getState().profile.biometrics.age || 29,
        weightKg: Number(form.weightKg.value) || 75,
        heightCm: Number(form.heightCm.value) || 175,
        activityLevel:
          form.activityLevel?.value || store.getState().profile.biometrics.activityLevel || 'moderate',
        goal: form.goal.value,
      },
      healthConditions: conditions,
      allergies,
    });
    showToast('Saved profile & recalculated portion targets');
  });
}
