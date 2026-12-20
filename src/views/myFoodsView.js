import { icon, renderFoodImage } from '../components/icons.js';
import { store } from '../state/store.js';
import { ALLERGY_OPTIONS, HEALTH_CONDITIONS, ILLNESS_OPTIONS } from '../data/catalog.js';
import {
  getAllSelectableFoodProfiles,
  resolveNutritionFromKey,
} from '../data/yoloFoodCatalog.js';
import { FOOD_KB_CATEGORIES, RAG_FOOD_ITEMS } from '../data/ragFoodRecipeKb.js';
import {
  GOAL_ADJUSTMENTS,
  formatNumber,
  getOffsetDateISO,
  getTodayISO,
  summarizeDailyLogs,
} from '../utils/nutrition.js';
import {
  MEAL_SLOT_ORDER,
  MEAL_SLOT_SHARES,
  extractBaseWeightG,
  normalizeMealSlot,
  recommendMealPortions,
} from '../utils/portionAdvisor.js';
import { renderCalorieRingSVG, renderNutritionHistorySVG } from '../utils/charts.js';
import { getRealTimeGreeting } from '../utils/dateTime.js';
import { showToast } from '../components/toast.js';

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildAdvisorItemFromKey(key, customGrams = null) {
  const profile = resolveNutritionFromKey(key, 98);
  const baseWeightG = extractBaseWeightG(profile);
  const chosenWeightG =
    Number.isFinite(Number(customGrams)) && Number(customGrams) > 0
      ? Math.round(Number(customGrams))
      : baseWeightG;

  return {
    uid: `mf-item-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    key: profile.key || profile.id || key,
    name: profile.name,
    portion: profile.portion,
    baseWeightG,
    chosenWeightG,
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

  // Build unified catalog with category metadata for searching & filtering
  const ragCategoryByKey = new Map(RAG_FOOD_ITEMS.map((f) => [f.id, f.category || 'all']));
  const allCatalogFoods = getAllSelectableFoodProfiles();
  const advQuery = String(advisorUI.searchQuery || '').toLowerCase().trim();
  const advCat = advisorUI.category || 'all';

  const matchingCatalogFoods = allCatalogFoods.filter((f) => {
    const itemCat = ragCategoryByKey.get(f.key) || 'all';
    const catOk = advCat === 'all' || itemCat === advCat;
    if (!catOk) return false;
    if (!advQuery) return true;
    return (
      String(f.name || '').toLowerCase().includes(advQuery) ||
      String(f.key || '').toLowerCase().includes(advQuery) ||
      (f.ingredients || []).some((ing) => String(ing).toLowerCase().includes(advQuery))
    );
  });

  const quickPickKeys = advQuery || advCat !== 'all'
    ? matchingCatalogFoods.slice(0, 8).map((f) => f.key)
    : [
        'plain_rice',
        'rohu_fish_curry',
        'lal_shak',
        'murgi_bhuna',
        'egg_curry',
        'kacchi_biryani',
        'tok_doi',
        'preset-avocado',
      ];
  const quickPickFoods = quickPickKeys
    .map((k) => allCatalogFoods.find((f) => f.key === k))
    .filter(Boolean);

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

      <!-- Smart Meal Builder & Personalized Portion Advisor (My Foods) -->
      <section
        id="myfoods-portion-advisor"
        class="rounded-3xl bg-white dark:bg-[#131518] border border-[#B8F527]/45 p-5 sm:p-7 space-y-5 shadow-sm"
      >
        <div class="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
          <div class="space-y-1.5">
            <div class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#B8F527]/15 border border-[#B8F527]/40 text-[11px] font-bold text-[#658C0A] dark:text-[#B8F527]">
              ${icon('heartPulse', 'w-3.5 h-3.5')}
              <span>Smart Meal Builder &amp; Portion Advisor</span>
            </div>
            <h2 class="font-display text-xl sm:text-2xl font-bold text-zinc-950 dark:text-white">
              How Many Grams Should You Eat Right Now?
            </h2>
            <p class="text-xs text-zinc-600 dark:text-zinc-400 max-w-2xl leading-relaxed">
              Pick a meal slot and choose one or more dishes. NutriSense calculates the exact gram portion (<span class="font-mono-num font-semibold text-zinc-900 dark:text-[#B8F527]">mno g</span>) tailored to your age, weight, goal, health conditions, allergies, and today's remaining calories while reserving budget for upcoming meals.
            </p>
          </div>

          <!-- Meal Slot Fixed-Share Tabs -->
          <div class="flex flex-wrap items-center gap-1.5 shrink-0">
            ${MEAL_SLOT_ORDER.map((slot) => {
              const pct = Math.round((MEAL_SLOT_SHARES[slot] || 0.25) * 100);
              const active = advisorSlot === slot;
              return `
                <button
                  type="button"
                  data-mf-advisor-slot="${slot}"
                  class="px-3.5 py-2 rounded-full text-xs font-bold transition-colors ${
                    active
                      ? 'bg-[#B8F527] text-zinc-950 shadow-sm'
                      : 'bg-zinc-100 dark:bg-[#1C1F25] text-zinc-600 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white'
                  }"
                >${slot} (${pct}%)</button>
              `;
            }).join('')}
          </div>
        </div>

        <!-- Live Daily & Slot Budget Summary Banner -->
        <div class="p-4 rounded-2xl bg-zinc-50 dark:bg-[#171A20] border border-zinc-200 dark:border-[#262A34] space-y-3">
          <div class="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div class="p-2.5 rounded-xl bg-white dark:bg-[#121419] border border-zinc-200/70 dark:border-[#232730]">
              <p class="text-[11px] text-zinc-500 dark:text-zinc-400">Daily Target</p>
              <p class="font-mono-num text-base font-bold text-zinc-950 dark:text-white mt-0.5">${formatNumber(advisorEval.slotBudget.dailyTargetKcal)} kcal</p>
            </div>
            <div class="p-2.5 rounded-xl bg-white dark:bg-[#121419] border border-zinc-200/70 dark:border-[#232730]">
              <p class="text-[11px] text-zinc-500 dark:text-zinc-400">Already Eaten Today</p>
              <p class="font-mono-num text-base font-bold text-zinc-950 dark:text-white mt-0.5">${formatNumber(advisorEval.slotBudget.consumedDailyKcal)} kcal</p>
            </div>
            <div class="p-2.5 rounded-xl bg-white dark:bg-[#121419] border border-zinc-200/70 dark:border-[#232730]">
              <p class="text-[11px] text-zinc-500 dark:text-zinc-400">${advisorSlot} Target (${advisorEval.slotBudget.sharePercent}%)</p>
              <p class="font-mono-num text-base font-bold text-[#658C0A] dark:text-[#B8F527] mt-0.5">~${formatNumber(advisorEval.slotBudget.effectiveKcal)} kcal</p>
            </div>
            <div class="p-2.5 rounded-xl bg-white dark:bg-[#121419] border border-zinc-200/70 dark:border-[#232730]">
              <p class="text-[11px] text-zinc-500 dark:text-zinc-400">
                ${advisorEval.slotBudget.upcomingSlots.length > 0 ? `Left for ${advisorEval.slotBudget.upcomingSlots.join(' & ')}` : 'Remaining After Meal'}
              </p>
              <p class="font-mono-num text-base font-bold text-zinc-950 dark:text-white mt-0.5">~${formatNumber(advisorEval.slotBudget.reservedForLaterKcal)} kcal</p>
            </div>
          </div>

          <p class="text-xs text-zinc-600 dark:text-zinc-300 leading-relaxed">
            ${esc(advisorEval.headlineNote)}
          </p>

          <div class="flex flex-wrap items-center gap-1.5">
            <span class="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400 mr-1">Active Profile:</span>
            ${advisorEval.profileTags
              .map(
                (tag) =>
                  `<span class="px-2 py-0.5 rounded-md bg-zinc-200/80 dark:bg-[#232730] text-[10.5px] font-semibold text-zinc-700 dark:text-zinc-200">${esc(tag)}</span>`
              )
              .join('')}
          </div>
        </div>

        <!-- Food Search, Category Filter & Catalog Picker -->
        <div class="space-y-3">
          <div class="grid grid-cols-1 md:grid-cols-12 gap-2.5">
            <div class="relative md:col-span-4">
              <span class="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400">${icon('search', 'w-4 h-4')}</span>
              <input
                id="mf-advisor-search"
                type="search"
                value="${esc(advisorUI.searchQuery || '')}"
                placeholder="Search rice, fish, biryani, shak, egg..."
                aria-label="Search dishes for portion advice"
                class="w-full pl-9 pr-3 py-2.5 rounded-xl bg-zinc-50 dark:bg-[#1B1D23] border border-zinc-200 dark:border-[#2B2E36] text-xs text-zinc-900 dark:text-white focus:outline-none focus:border-[#B8F527]"
              />
            </div>

            <div class="md:col-span-3">
              <select
                id="mf-advisor-cat"
                aria-label="Filter food category"
                class="w-full px-3 py-2.5 rounded-xl bg-zinc-50 dark:bg-[#1B1D23] border border-zinc-200 dark:border-[#2B2E36] text-xs font-semibold text-zinc-900 dark:text-white focus:outline-none focus:border-[#B8F527]"
              >
                ${FOOD_KB_CATEGORIES.map(
                  (cat) =>
                    `<option value="${esc(cat.id)}" ${advCat === cat.id ? 'selected' : ''}>${esc(cat.label)}</option>`
                ).join('')}
              </select>
            </div>

            <div class="md:col-span-5 flex gap-2">
              <select
                id="mf-advisor-select"
                aria-label="Choose dish from catalog"
                class="flex-1 min-w-0 px-3 py-2.5 rounded-xl bg-zinc-50 dark:bg-[#1B1D23] border border-zinc-200 dark:border-[#2B2E36] text-xs font-semibold text-zinc-900 dark:text-white focus:outline-none focus:border-[#B8F527]"
              >
                ${(matchingCatalogFoods.length > 0 ? matchingCatalogFoods : allCatalogFoods)
                  .map((f) => {
                    const g = extractBaseWeightG(f);
                    return `<option value="${esc(f.key)}">${esc(f.name)} (~${g}g · ${f.calories} kcal)</option>`;
                  })
                  .join('')}
              </select>
              <button
                type="button"
                data-action="mf-add-selected"
                class="px-4 py-2.5 rounded-xl bg-[#B8F527] hover:bg-[#A8E51B] text-zinc-950 text-xs font-bold whitespace-nowrap shrink-0 inline-flex items-center gap-1 transition-colors"
              >
                ${icon('plus', 'w-3.5 h-3.5')}
                <span>Add Dish</span>
              </button>
            </div>
          </div>

          <!-- 1-Click Quick-Add Food Chips -->
          <div class="flex flex-wrap items-center gap-1.5">
            <span class="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400 mr-1">Quick Add:</span>
            ${quickPickFoods
              .map(
                (f) => `
              <button
                type="button"
                data-mf-quick-add="${esc(f.key)}"
                class="px-2.5 py-1 rounded-full bg-zinc-100 dark:bg-[#1C1F25] hover:bg-[#B8F527]/20 hover:border-[#B8F527] border border-zinc-200 dark:border-[#2A2E37] text-[11px] font-medium text-zinc-800 dark:text-zinc-200 transition-colors"
              >+ ${esc(f.name.split('(')[0].trim())}</button>
            `
              )
              .join('')}
          </div>
        </div>

        <!-- Candidate Meal Tray & Per-Item Gram Recommendations -->
        ${
          advisorItems.length === 0
            ? `
          <div class="p-6 rounded-2xl bg-zinc-50 dark:bg-[#17191E] border border-dashed border-zinc-200 dark:border-[#292D36] text-center space-y-3">
            <p class="text-sm font-semibold text-zinc-900 dark:text-white">
              Add 1 or more dishes above to see your personalized gram portion (<span class="font-mono-num text-[#658C0A] dark:text-[#B8F527]">mno g</span>)
            </p>
            <p class="text-xs text-zinc-500 dark:text-zinc-400 max-w-lg mx-auto">
              Or try a 1-click multi-item sample plate for <strong>${advisorSlot}</strong> to see how NutriSense balances carbs, protein, and health conditions:
            </p>
            <div class="flex flex-wrap items-center justify-center gap-2 pt-1">
              <button
                type="button"
                data-mf-combo="plain_rice,rohu_fish_curry,lal_shak"
                class="px-3.5 py-2 rounded-full bg-[#B8F527] hover:bg-[#A8E51B] text-zinc-950 text-xs font-bold transition-colors"
              >Try Bangladeshi Thali (Rice + Rui Fish + Lal Shak)</button>
              <button
                type="button"
                data-mf-combo="kacchi_biryani,tok_doi"
                class="px-3.5 py-2 rounded-full border border-zinc-300 dark:border-[#2D313B] hover:border-[#B8F527] text-xs font-semibold text-zinc-800 dark:text-zinc-200 transition-colors"
              >Try Kacchi Biryani + Tok Doi</button>
              <button
                type="button"
                data-mf-combo="preset-avocado"
                class="px-3.5 py-2 rounded-full border border-zinc-300 dark:border-[#2D313B] hover:border-[#B8F527] text-xs font-semibold text-zinc-800 dark:text-zinc-200 transition-colors"
              >Try Paratha &amp; Omelette</button>
            </div>
          </div>
        `
            : `
          <div class="space-y-3">
            ${advisorItems
              .map((item) => {
                const adv = advisorMap.get(item.uid);
                if (!adv) return '';
                return `
                  <div class="p-4 rounded-2xl bg-zinc-50 dark:bg-[#181A20] border border-zinc-200 dark:border-[#262A34] space-y-3">
                    <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div class="flex items-center gap-3 min-w-0">
                        <div class="w-12 h-12 rounded-xl overflow-hidden shrink-0">
                          ${renderFoodImage(item.image, item.name, 'w-full h-full object-cover')}
                        </div>
                        <div class="min-w-0">
                          <p class="text-sm font-bold text-zinc-950 dark:text-white truncate">${esc(item.name)}</p>
                          <p class="text-[11px] font-mono-num text-zinc-500 dark:text-zinc-400 mt-0.5">
                            Chosen: <strong class="text-zinc-900 dark:text-white">${adv.currentWeightG}g</strong> · ${adv.currentNutrition.calories} kcal · P ${adv.currentNutrition.proteinG}g · C ${adv.currentNutrition.carbsG}g · F ${adv.currentNutrition.fatG}g
                          </p>
                        </div>
                      </div>

                      <!-- Custom Gram Stepper & Remove -->
                      <div class="flex items-center gap-1.5 self-start sm:self-center shrink-0">
                        <button
                          type="button"
                          data-mf-step-uid="${esc(item.uid)}"
                          data-step="-25"
                          class="px-2 py-1 rounded-lg bg-zinc-200/80 dark:bg-[#242832] hover:bg-zinc-300 text-xs font-mono-num font-bold text-zinc-800 dark:text-zinc-200"
                        >-25g</button>
                        <label class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white dark:bg-[#121419] border border-zinc-200 dark:border-[#2B2E36] text-xs font-mono-num">
                          <input
                            type="number"
                            min="0"
                            max="900"
                            step="5"
                            data-mf-gram-input="${esc(item.uid)}"
                            value="${adv.currentWeightG}"
                            aria-label="Grams for ${esc(item.name)}"
                            class="w-14 bg-transparent text-center font-bold text-zinc-950 dark:text-white focus:outline-none"
                          />
                          <span class="text-zinc-400">g</span>
                        </label>
                        <button
                          type="button"
                          data-mf-step-uid="${esc(item.uid)}"
                          data-step="25"
                          class="px-2 py-1 rounded-lg bg-zinc-200/80 dark:bg-[#242832] hover:bg-zinc-300 text-xs font-mono-num font-bold text-zinc-800 dark:text-zinc-200"
                        >+25g</button>
                        <button
                          type="button"
                          data-mf-remove-uid="${esc(item.uid)}"
                          aria-label="Remove ${esc(item.name)}"
                          class="w-8 h-8 rounded-full flex items-center justify-center text-zinc-400 hover:text-red-500 hover:bg-red-500/10 transition-colors"
                        >${icon('trash', 'w-4 h-4')}</button>
                      </div>
                    </div>

                    <!-- Personalized Recommendation Box -->
                    <div class="p-3 rounded-xl border text-xs space-y-1.5 ${
                      adv.severity === 'danger'
                        ? 'bg-red-500/10 border-red-500/40 text-red-700 dark:text-red-300'
                        : adv.severity === 'caution'
                          ? 'bg-amber-500/10 border-amber-500/40 text-amber-800 dark:text-amber-200'
                          : 'bg-[#B8F527]/10 border-[#B8F527]/35 text-zinc-800 dark:text-zinc-200'
                    }">
                      <div class="flex flex-wrap items-center justify-between gap-2">
                        <span>
                          ${
                            adv.recommendedWeightG === 0
                              ? `<strong>Recommended for you: 0g (Avoid — Allergy Risk)</strong>`
                              : `Better for you: <strong class="font-mono-num text-sm text-zinc-950 dark:text-[#B8F527]">~${adv.recommendedWeightG}g</strong> <span class="font-mono-num opacity-90">(${adv.recommendedNutrition.calories} kcal · P ${adv.recommendedNutrition.proteinG}g · C ${adv.recommendedNutrition.carbsG}g · F ${adv.recommendedNutrition.fatG}g)</span>`
                          }
                        </span>
                        ${
                          adv.recommendedWeightG === 0
                            ? `<button type="button" data-mf-remove-uid="${esc(item.uid)}" class="px-2.5 py-1 rounded-full bg-red-500 text-white text-[11px] font-bold">Remove Risky Dish</button>`
                            : Math.abs(adv.currentWeightG - adv.recommendedWeightG) > 3
                              ? `<button type="button" data-mf-apply-one="${esc(item.uid)}" data-rec-grams="${adv.recommendedWeightG}" class="px-3 py-1 rounded-full bg-[#B8F527] hover:bg-[#A8E51B] text-zinc-950 text-[11px] font-bold transition-colors">Use ${adv.recommendedWeightG}g</button>`
                              : `<span class="px-2.5 py-0.5 rounded-full bg-[#B8F527]/25 text-[#658C0A] dark:text-[#B8F527] text-[11px] font-bold">Matched (${adv.recommendedWeightG}g)</span>`
                        }
                      </div>
                      <p class="text-[11px] opacity-90 leading-snug">${esc(adv.primaryReason)}</p>
                      ${
                        adv.warnings.length > 0 && adv.warnings[0] !== adv.primaryReason
                          ? `<p class="text-[11px] font-semibold leading-snug">⚠ ${esc(adv.warnings[0])}</p>`
                          : ''
                      }
                      ${
                        adv.swap
                          ? `
                        <div class="pt-1.5 flex flex-wrap items-center justify-between gap-2 border-t border-current/15">
                          <span class="text-[11px]">
                            Healthy swap: <strong>${esc(adv.swap.name)}</strong> (~${adv.swap.recommendedWeightG}g · ${adv.swap.calories} kcal) — ${esc(adv.swap.reason)}
                          </span>
                          <button
                            type="button"
                            data-mf-swap-uid="${esc(item.uid)}"
                            data-swap-key="${esc(adv.swap.key)}"
                            data-swap-grams="${adv.swap.recommendedWeightG}"
                            class="px-3 py-1 rounded-full bg-zinc-900 dark:bg-white text-white dark:text-zinc-950 text-[11px] font-bold shrink-0"
                          >Swap to ${esc(adv.swap.name.split('(')[0].trim())}</button>
                        </div>
                      `
                          : ''
                      }
                    </div>
                  </div>
                `;
              })
              .join('')}

            ${
              advisorEval.underTargetTip
                ? `<p class="text-xs text-zinc-500 dark:text-zinc-400 italic px-1">${esc(advisorEval.underTargetTip)}</p>`
                : ''
            }

            <!-- Summary Totals & 1-Click Log Footer -->
            <div class="p-4 rounded-2xl bg-zinc-100/80 dark:bg-[#171A20] border border-zinc-200 dark:border-[#262A34] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div class="space-y-1 text-xs">
                <p class="text-zinc-600 dark:text-zinc-400">
                  Chosen Total:
                  <span class="font-mono-num font-semibold text-zinc-900 dark:text-white">
                    ~${advisorEval.currentTotals.weightG}g · ${advisorEval.currentTotals.calories} kcal · P ${advisorEval.currentTotals.proteinG}g · C ${advisorEval.currentTotals.carbsG}g · F ${advisorEval.currentTotals.fatG}g
                  </span>
                </p>
                <p class="text-zinc-700 dark:text-zinc-200">
                  Recommended for Your Profile (${advisorSlot}):
                  <strong class="font-mono-num text-[#658C0A] dark:text-[#B8F527]">
                    ~${advisorEval.recommendedTotals.weightG}g · ${advisorEval.recommendedTotals.calories} kcal · P ${advisorEval.recommendedTotals.proteinG}g · C ${advisorEval.recommendedTotals.carbsG}g · F ${advisorEval.recommendedTotals.fatG}g
                  </strong>
                </p>
              </div>

              <div class="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  data-action="mf-apply-all-rec"
                  class="px-3.5 py-2.5 rounded-full border border-zinc-300 dark:border-[#2E333E] bg-white dark:bg-[#13151A] hover:border-[#B8F527] text-xs font-bold text-zinc-900 dark:text-white transition-colors"
                >Apply Recommended Grams</button>

                <button
                  type="button"
                  data-action="mf-log-recommended"
                  ${advisorEval.recommendedTotals.weightG <= 0 ? 'disabled' : ''}
                  class="px-5 py-2.5 rounded-full bg-[#B8F527] hover:bg-[#A8E51B] disabled:opacity-45 text-zinc-950 text-xs font-bold inline-flex items-center gap-1.5 transition-colors shadow-sm"
                >
                  ${icon('check', 'w-4 h-4')}
                  <span>Log Recommended (${advisorEval.recommendedTotals.calories} kcal)</span>
                </button>

                <button
                  type="button"
                  data-action="mf-log-chosen"
                  ${advisorEval.currentTotals.weightG <= 0 ? 'disabled' : ''}
                  class="px-3.5 py-2.5 rounded-full border border-zinc-300 dark:border-[#2E333E] hover:border-[#B8F527] disabled:opacity-45 text-xs font-semibold text-zinc-700 dark:text-zinc-300 transition-colors"
                >Log Chosen (${advisorEval.currentTotals.calories} kcal)</button>

                <button
                  type="button"
                  data-action="mf-clear-tray"
                  class="px-3 py-2 rounded-full text-xs font-medium text-zinc-500 hover:text-red-500 transition-colors"
                >Clear</button>
              </div>
            </div>
          </div>
        `
        }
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

  root.querySelectorAll('[data-mf-advisor-slot]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const slot = normalizeMealSlot(btn.getAttribute('data-mf-advisor-slot'));
      updateAdvisorUI({ mealSlot: slot });
    })
  );

  root.querySelector('#mf-advisor-search')?.addEventListener('input', (e) => {
    const val = e.target.value;
    const pos = e.target.selectionStart ?? val.length;
    updateAdvisorUI({ searchQuery: val });
    requestAnimationFrame(() => {
      const inp = document.querySelector('#mf-advisor-search');
      if (inp) {
        inp.focus();
        try {
          inp.setSelectionRange(pos, pos);
        } catch {
          // ignore on search inputs where unsupported
        }
      }
    });
  });

  root.querySelector('#mf-advisor-cat')?.addEventListener('change', (e) => {
    updateAdvisorUI({ category: e.target.value || 'all' });
  });

  root.querySelector('[data-action="mf-add-selected"]')?.addEventListener('click', () => {
    const sel = root.querySelector('#mf-advisor-select');
    const key = sel?.value;
    if (!key) return;
    const cur = store.getUI().myFoodsAdvisor || { selectedItems: [] };
    const newItem = buildAdvisorItemFromKey(key);
    updateAdvisorUI({
      selectedItems: [...(cur.selectedItems || []), newItem],
    });
    showToast(`Added ${newItem.name} to Meal Advisor`);
  });

  root.querySelectorAll('[data-mf-quick-add]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const key = btn.getAttribute('data-mf-quick-add');
      if (!key) return;
      const cur = store.getUI().myFoodsAdvisor || { selectedItems: [] };
      const newItem = buildAdvisorItemFromKey(key);
      updateAdvisorUI({
        selectedItems: [...(cur.selectedItems || []), newItem],
      });
      showToast(`Added ${newItem.name}`);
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
      showToast(`Loaded ${built.length}-item plate into Smart Portion Advisor`);
    })
  );

  root.querySelectorAll('[data-mf-step-uid]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const uid = btn.getAttribute('data-mf-step-uid');
      const step = Number(btn.getAttribute('data-step')) || 0;
      const cur = store.getUI().myFoodsAdvisor || { selectedItems: [] };
      const nextItems = (cur.selectedItems || []).map((it) =>
        it.uid === uid
          ? { ...it, chosenWeightG: Math.max(0, Math.min(900, (Number(it.chosenWeightG) || it.baseWeightG) + step)) }
          : it
      );
      updateAdvisorUI({ selectedItems: nextItems });
    })
  );

  root.querySelectorAll('[data-mf-gram-input]').forEach((inp) =>
    inp.addEventListener('change', (e) => {
      const uid = inp.getAttribute('data-mf-gram-input');
      const grams = Math.max(0, Math.min(900, Math.round(Number(e.target.value) || 0)));
      const cur = store.getUI().myFoodsAdvisor || { selectedItems: [] };
      const nextItems = (cur.selectedItems || []).map((it) =>
        it.uid === uid ? { ...it, chosenWeightG: grams } : it
      );
      updateAdvisorUI({ selectedItems: nextItems });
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

  root.querySelectorAll('[data-mf-apply-one]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const uid = btn.getAttribute('data-mf-apply-one');
      const recGrams = Math.max(0, Math.round(Number(btn.getAttribute('data-rec-grams')) || 0));
      const cur = store.getUI().myFoodsAdvisor || { selectedItems: [] };
      const nextItems = (cur.selectedItems || []).map((it) =>
        it.uid === uid ? { ...it, chosenWeightG: recGrams } : it
      );
      updateAdvisorUI({ selectedItems: nextItems });
      showToast(`Updated portion to recommended ${recGrams}g`);
    })
  );

  root.querySelectorAll('[data-mf-swap-uid]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const uid = btn.getAttribute('data-mf-swap-uid');
      const swapKey = btn.getAttribute('data-swap-key');
      const swapGrams = Number(btn.getAttribute('data-swap-grams')) || 180;
      if (!uid || !swapKey) return;
      const cur = store.getUI().myFoodsAdvisor || { selectedItems: [] };
      const replacement = buildAdvisorItemFromKey(swapKey, swapGrams);
      const nextItems = (cur.selectedItems || []).map((it) =>
        it.uid === uid ? replacement : it
      );
      updateAdvisorUI({ selectedItems: nextItems });
      showToast(`Swapped to ${replacement.name} (~${replacement.chosenWeightG}g)`);
    })
  );

  root.querySelector('[data-action="mf-apply-all-rec"]')?.addEventListener('click', () => {
    const cur = store.getUI().myFoodsAdvisor || { mealSlot: 'Lunch', selectedItems: [] };
    const advice = recommendMealPortions({
      items: cur.selectedItems || [],
      mealSlot: cur.mealSlot || 'Lunch',
      state: store.getState(),
    });
    const recMap = new Map(advice.items.map((it) => [it.uid, it]));
    const nextItems = (cur.selectedItems || [])
      .map((it) => {
        const rec = recMap.get(it.uid);
        if (!rec || rec.recommendedWeightG <= 0) return null;
        return { ...it, chosenWeightG: rec.recommendedWeightG };
      })
      .filter(Boolean);

    updateAdvisorUI({ selectedItems: nextItems });
    showToast(
      `Applied recommended portions (~${advice.recommendedTotals.weightG}g · ${advice.recommendedTotals.calories} kcal)`
    );
  });

  root.querySelector('[data-action="mf-clear-tray"]')?.addEventListener('click', () => {
    updateAdvisorUI({ selectedItems: [] });
  });

  const logAdvisorItems = async (useRecommended = true) => {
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
    for (const item of items) {
      const adv = advMap.get(item.uid);
      if (!adv) continue;
      const targetGrams = useRecommended ? adv.recommendedWeightG : adv.currentWeightG;
      if (targetGrams <= 0) continue;
      const nut = useRecommended ? adv.recommendedNutrition : adv.currentNutrition;

      const saved = await store.addFoodLog({
        name: item.name,
        mealType: mealSlot,
        calories: nut.calories,
        proteinG: nut.proteinG,
        carbsG: nut.carbsG,
        fatG: nut.fatG,
        fiberG: nut.fiberG,
        portion: `~${targetGrams}g (${useRecommended ? 'Recommended Portion' : 'Custom Portion'})`,
        image: item.image,
        confidence: 98,
        allergens: item.allergens || [],
        source: 'Smart Portion Advisor',
      });
      if (saved) loggedCount += 1;
    }

    if (loggedCount > 0) {
      updateAdvisorUI({ selectedItems: [] });
      showToast(
        `Logged ${loggedCount} item${loggedCount === 1 ? '' : 's'} to ${mealSlot} — daily budget updated`
      );
    } else {
      showToast('No safe non-zero items to log', 'warning');
    }
  };

  root.querySelector('[data-action="mf-log-recommended"]')?.addEventListener('click', () => {
    logAdvisorItems(true);
  });

  root.querySelector('[data-action="mf-log-chosen"]')?.addEventListener('click', () => {
    logAdvisorItems(false);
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
