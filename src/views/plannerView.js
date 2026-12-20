import { icon, renderFoodImage } from '../components/icons.js';
import { store } from '../state/store.js';
import { DAYS_OF_WEEK, ILLNESS_OPTIONS } from '../data/catalog.js';
import { findAllergyConflicts, formatNumber } from '../utils/nutrition.js';
import { getRealTimeTodayShort } from '../utils/dateTime.js';
import { showToast } from '../components/toast.js';
import {
  FOOD_KB_CATEGORIES,
  RAG_FOOD_ITEMS,
  searchRagFoodItems,
} from '../data/ragFoodRecipeKb.js';
import { resolveMealForRecipeModal } from '../services/foodPriorityEngine.js';
import { openRecipeItemsModal } from '../components/recipeItemsModal.js';
import {
  bindSmartFoodMenuEvents,
  renderPrioritizedMenuCards,
  renderPriorityFilterBar,
} from '../components/smartFoodMenuWidget.js';

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const MEAL_SLOTS = [
  { key: 'breakfast', label: 'Breakfast' },
  { key: 'lunch', label: 'Lunch' },
  { key: 'snack', label: 'Snack' },
  { key: 'dinner', label: 'Dinner' },
];

function getActivePlannerDay(state = store.getState()) {
  const realTodayShort = getRealTimeTodayShort();
  return DAYS_OF_WEEK.includes(state?.selectedPlannerDay)
    ? state.selectedPlannerDay
    : realTodayShort;
}

export function renderPlannerView(state, ui = store.getUI()) {
  const realTodayShort = getRealTimeTodayShort();
  const activeDay = getActivePlannerDay(state);
  const plannerRag = ui?.plannerRag || {
    query: '',
    category: 'all',
    selectedFoodId: 'egg_curry',
    mealSlot: 'Lunch',
    allergyDrawerOpen: false,
  };
  const matchingRagFoods = searchRagFoodItems(
    plannerRag.query || '',
    plannerRag.category || 'all',
    30
  );
  const selectedRagFood =
    RAG_FOOD_ITEMS.find((f) => f.id === plannerRag.selectedFoodId) ||
    matchingRagFoods[0] ||
    RAG_FOOD_ITEMS[0];
  const dayPlan = state.mealPlan.days?.[activeDay] || {};
  const illnessMode = state.profile.illnessMode || 'none';
  const illnessInfo = ILLNESS_OPTIONS.find((i) => i.id === illnessMode) || ILLNESS_OPTIONS[0];
  const userAllergies = state.profile.allergies || [];
  const hydration = state.hydration || { glasses: 0, goalGlasses: 8 };
  const glasses = Number(hydration.glasses) || 0;
  const goalGlasses = Number(hydration.goalGlasses) || 8;
  const hydrationIntervalEnabled = Boolean(state.notificationPrefs?.hydrationIntervalEnabled);

  const dayTotals = MEAL_SLOTS.reduce(
    (acc, slot) => {
      const m = dayPlan[slot.key];
      if (!m) return acc;
      acc.calories += m.calories || 0;
      acc.proteinG += m.proteinG || 0;
      acc.carbsG += m.carbsG || 0;
      acc.fatG += m.fatG || 0;
      return acc;
    },
    { calories: 0, proteinG: 0, carbsG: 0, fatG: 0 }
  );

  const wellnessButtons = ILLNESS_OPTIONS.map((opt) => {
    const active = opt.id === illnessMode;
    return `
      <button
        type="button"
        data-illness="${opt.id}"
        aria-pressed="${active}"
        class="px-3.5 py-2 rounded-full text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 ${
          active
            ? opt.id === 'none'
              ? 'bg-[#B8F527] text-zinc-950 border-[#B8F527]'
              : 'bg-amber-400 text-zinc-950 border-amber-400'
            : 'bg-zinc-50 dark:bg-[#1B1D23] text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-[#2B2E36] hover:border-zinc-400'
        }"
      >${opt.id === 'none' ? 'Feeling Great' : opt.label}</button>
    `;
  }).join('');

  const dayTabs = DAYS_OF_WEEK.map((d) => {
    const active = d === activeDay;
    const isToday = d === realTodayShort;
    return `
      <button
        type="button"
        role="tab"
        aria-selected="${active}"
        ${isToday ? 'aria-current="date"' : ''}
        data-planner-day="${d}"
        title="${isToday ? `${d} (Today)` : d}"
        class="relative px-4 py-2 rounded-full text-xs font-semibold transition-all whitespace-nowrap shrink-0 ${
          active
            ? 'bg-[#B8F527] text-zinc-950 font-bold shadow-sm'
            : isToday
              ? 'bg-white dark:bg-[#131518] text-zinc-950 dark:text-white border border-[#658C0A]/75 dark:border-[#B8F527]/80 ring-1 ring-[#658C0A]/25 dark:ring-[#B8F527]/30 hover:border-[#B8F527]'
              : 'bg-white dark:bg-[#131518] text-zinc-600 dark:text-zinc-400 border border-zinc-200 dark:border-[#24272F] hover:border-zinc-400'
        }"
      >
        <span>${d}</span>
        ${
          isToday
            ? `<span data-today-dot aria-hidden="true" class="absolute bottom-1 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full ${
                active ? 'bg-zinc-950/75' : 'bg-[#658C0A] dark:bg-[#B8F527]'
              }"></span>`
            : ''
        }
      </button>
    `;
  }).join('');

  const mealCards = MEAL_SLOTS.map((slot) => {
    const meal = dayPlan[slot.key];
    if (!meal) return '';
    const conflicts = findAllergyConflicts(meal.allergens, userAllergies);

    return `
      <article class="rounded-3xl bg-white dark:bg-[#131518] border border-zinc-200 dark:border-[#24272F] overflow-hidden flex flex-col">
        <div class="relative h-44 sm:h-48 overflow-hidden">
          ${renderFoodImage(meal.image, meal.name, 'w-full h-full object-cover')}
          <div class="absolute inset-0 bg-gradient-to-t from-black/80 via-black/25 to-transparent"></div>
          <div class="absolute bottom-3 left-4 right-4 flex items-end justify-between gap-3">
            <div>
              <p class="text-[11px] font-semibold text-[#B8F527]">${slot.label} · ${Number(meal.prepMins) || 15} min</p>
              <h3 class="font-display text-lg font-bold text-white leading-snug">${esc(meal.name)}</h3>
            </div>
            <span class="font-mono-num text-sm font-bold text-white bg-black/55 backdrop-blur-sm px-2.5 py-1 rounded-lg shrink-0">
              ${Number(meal.calories) || 0} kcal
            </span>
          </div>
        </div>

        <div class="p-5 flex-1 flex flex-col justify-between gap-4">
          <div class="space-y-3">
            <div class="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-500 dark:text-zinc-400">
              <span>${esc(meal.portion)}</span>
              <span>${(meal.tags || []).slice(0, 2).map(esc).join(' · ')}</span>
            </div>

            <div class="grid grid-cols-4 gap-2 text-center py-2.5 px-2 rounded-2xl bg-zinc-50 dark:bg-[#1A1C22]">
              <div>
                <p class="text-[10px] text-zinc-500 dark:text-zinc-400">Protein</p>
                <p class="font-mono-num text-sm font-bold text-zinc-950 dark:text-[#B8F527]">${meal.proteinG}g</p>
              </div>
              <div>
                <p class="text-[10px] text-zinc-500 dark:text-zinc-400">Carbs</p>
                <p class="font-mono-num text-sm font-bold text-zinc-900 dark:text-white">${meal.carbsG}g</p>
              </div>
              <div>
                <p class="text-[10px] text-zinc-500 dark:text-zinc-400">Fat</p>
                <p class="font-mono-num text-sm font-bold text-zinc-900 dark:text-white">${meal.fatG}g</p>
              </div>
              <div>
                <p class="text-[10px] text-zinc-500 dark:text-zinc-400">Fiber</p>
                <p class="font-mono-num text-sm font-bold text-zinc-900 dark:text-white">${meal.fiberG}g</p>
              </div>
            </div>

            ${
              conflicts.length > 0
                ? `<div class="p-2.5 rounded-xl bg-amber-500/12 border border-amber-500/35 text-xs text-amber-700 dark:text-amber-300 flex items-center gap-2">
                    ${icon('alert', 'w-4 h-4 shrink-0')}
                    <span>May contain ${conflicts.map(esc).join(', ')} (listed in your allergies). Try Swap Meal.</span>
                  </div>`
                : `<p class="text-[11px] text-zinc-500 dark:text-zinc-400">
                    Allergens: ${meal.allergens?.length ? meal.allergens.map(esc).join(', ') : 'None of major 8 listed'}
                  </p>`
            }
          </div>

          <div class="space-y-2 pt-1">
            <div class="flex items-center gap-2">
              <button
                type="button"
                data-swap-meal="${slot.key}"
                class="flex-1 py-2.5 px-3 rounded-xl border border-zinc-200 dark:border-[#2B2E36] bg-zinc-50 dark:bg-[#1B1D23] hover:border-[#B8F527] text-xs font-semibold text-zinc-900 dark:text-white inline-flex items-center justify-center gap-1.5 transition-colors"
              >
                ${icon('swap', 'w-3.5 h-3.5')}
                <span>Swap</span>
              </button>
              <button
                type="button"
                data-log-planned="${slot.key}"
                class="flex-1 py-2.5 px-3 rounded-xl bg-[#B8F527] hover:bg-[#A8E51B] text-zinc-950 text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
              >
                ${icon('plus', 'w-3.5 h-3.5')}
                <span>Log</span>
              </button>
            </div>
            <button
              type="button"
              data-planned-recipe="${slot.key}"
              class="w-full py-2 px-3 rounded-xl border border-zinc-200/80 dark:border-[#2A2F3A] bg-zinc-50/70 dark:bg-[#171A21] hover:border-[#B8F527] text-[11.5px] font-semibold text-zinc-800 dark:text-zinc-200 inline-flex items-center justify-center gap-1.5 transition-colors"
            >
              ${icon('chef', 'w-3.5 h-3.5 text-[#587B07] dark:text-[#B8F527]')}
              <span>Recipe &amp; Shwapno Items</span>
            </button>
          </div>
        </div>
      </article>
    `;
  }).join('');

  return `
    <div class="space-y-8">
      <!-- Header & Primary Actions -->
      <div class="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <p class="text-xs font-semibold text-[#658C0A] dark:text-[#B8F527]">Monday – Sunday Schedule</p>
          <h1 class="font-display text-3xl sm:text-4xl font-bold text-zinc-950 dark:text-white mt-1">
            Adaptive Meal Planner
          </h1>
          <p class="text-sm text-zinc-600 dark:text-zinc-400 mt-1.5">
            Balanced around ~${formatNumber(state.nutritionTargets.targetCalories)} kcal/day${
              userAllergies.length ? ` · Filtering ${userAllergies.map(esc).join(', ')}` : ''
            }.
          </p>
        </div>

        <div class="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            data-action="generate-plan"
            class="px-4 py-2.5 rounded-full bg-[#B8F527] hover:bg-[#A8E51B] text-zinc-950 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            ${icon('refresh', 'w-3.5 h-3.5')}
            <span>Generate Plan</span>
          </button>
          <button
            type="button"
            data-action="regenerate-day"
            class="px-4 py-2.5 rounded-full border border-zinc-300 dark:border-[#2C3038] bg-white dark:bg-[#15171B] hover:border-[#B8F527] text-zinc-900 dark:text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <span>Regenerate ${activeDay}</span>
          </button>
          <button
            type="button"
            data-action="open-meal-reminders"
            class="px-4 py-2.5 rounded-full border border-zinc-300 dark:border-[#2C3038] bg-white dark:bg-[#15171B] hover:border-[#B8F527] text-zinc-900 dark:text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            ${icon('bell', 'w-3.5 h-3.5')}
            <span>Meal Reminders</span>
          </button>
        </div>
      </div>

      <!-- I'm Feeling Unwell Wellness Adaptation Panel -->
      <section class="rounded-3xl bg-white dark:bg-[#131518] border ${
        illnessMode !== 'none'
          ? 'border-amber-500/50'
          : 'border-zinc-200 dark:border-[#24272F]'
      } p-5 sm:p-6 space-y-4">
        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div class="flex items-center gap-2.5">
            <span class="w-9 h-9 rounded-2xl bg-zinc-100 dark:bg-[#1D2026] text-amber-500 flex items-center justify-center shrink-0">
              ${icon('heartPulse', 'w-5 h-5')}
            </span>
            <div>
              <h2 class="font-display text-base font-bold text-zinc-950 dark:text-white">I'm Feeling Unwell</h2>
              <p class="text-xs text-zinc-500 dark:text-zinc-400">
                Select symptoms to adapt this week's meals with gentler, hydrating recovery alternatives.
              </p>
            </div>
          </div>
          ${
            illnessMode !== 'none'
              ? `<span class="text-xs font-semibold text-amber-600 dark:text-amber-300">Wellness Adaptation Active: ${illnessInfo.label}</span>`
              : ''
          }
        </div>

        <div class="flex flex-wrap gap-2">
          ${wellnessButtons}
        </div>

        ${
          illnessMode !== 'none'
            ? `
          <div class="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 space-y-1.5">
            <p class="text-xs font-semibold text-amber-700 dark:text-amber-300">Wellness Explanation · ${illnessInfo.label}</p>
            <p class="text-xs sm:text-sm text-zinc-700 dark:text-zinc-200 leading-relaxed">${illnessInfo.guidance}</p>
          </div>
        `
            : ''
        }
      </section>

      <!-- Compact Daily Hydration Tracker -->
      <section class="rounded-2xl bg-white dark:bg-[#131518] border border-zinc-200 dark:border-[#24272F] px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div class="flex flex-wrap items-center gap-3">
          <span class="text-xs font-semibold text-zinc-900 dark:text-white">Daily Hydration</span>
          <span data-planner-hydration-count class="font-mono-num text-xs font-bold text-[#658C0A] dark:text-[#B8F527]">${glasses}/${goalGlasses} glasses</span>
          <div class="flex items-center gap-1" aria-hidden="true">
            ${Array.from({ length: goalGlasses }, (_, idx) => `<span class="w-4 h-1.5 rounded-full ${idx < glasses ? 'bg-[#B8F527]' : 'bg-zinc-200 dark:bg-[#252830]'}"></span>`).join('')}
          </div>
        </div>
        <div class="flex flex-wrap items-center gap-3">
          <button
            type="button"
            data-action="planner-add-water"
            class="px-3 py-1.5 rounded-full bg-[#B8F527] hover:bg-[#A8E51B] text-zinc-950 text-xs font-bold transition-colors whitespace-nowrap"
          >+1 Glass</button>
          <label class="flex items-center gap-2 cursor-pointer text-xs text-zinc-600 dark:text-zinc-300">
            <input type="checkbox" data-planner-hydration-interval ${hydrationIntervalEnabled ? 'checked' : ''} class="w-4 h-4 accent-[#B8F527]" />
            <span>Remind every 2 hours</span>
          </label>
        </div>
      </section>

      <!-- 7-Day Real-Time Synced Pill Bar & Day Summary -->
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div
          data-planner-day-bar
          class="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0"
          role="tablist"
          aria-label="Select day of week"
        >
          ${dayTabs}
        </div>
        <div data-planner-day-total class="text-xs font-mono-num text-zinc-600 dark:text-zinc-300 whitespace-nowrap">
          ${activeDay} Total: <strong class="text-zinc-950 dark:text-[#B8F527]">${formatNumber(dayTotals.calories)} kcal</strong>
          · ${dayTotals.proteinG}g P · ${dayTotals.carbsG}g C · ${dayTotals.fatG}g F
        </div>
      </div>

      <!-- 4 Meal Cards Grid -->
      <div class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-5">
        ${mealCards}
      </div>

      <!-- SMART RAG FOOD & RECIPE EXPLORER (90+ BANGLADESHI & KB FOODS + 5+ PRIORITY MENUS) -->
      <section id="planner-rag-explorer" class="rounded-3xl bg-white dark:bg-[#131518] border border-zinc-200 dark:border-[#24272F] p-5 sm:p-7 space-y-6">
        <div class="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div class="space-y-1.5">
            <div class="flex flex-wrap items-center gap-2">
              <span class="px-2.5 py-1 rounded-full bg-[#B8F527]/15 border border-[#B8F527]/40 text-[11px] font-bold text-[#587B07] dark:text-[#B8F527] inline-flex items-center gap-1.5">
                ${icon('sparkles', 'w-3.5 h-3.5')}
                <span>105+ Bangladeshi &amp; Daily Foods · RAG Knowledge Base</span>
              </span>
              <span class="px-2.5 py-1 rounded-full bg-rose-500/12 border border-rose-500/35 text-[11px] font-semibold text-rose-600 dark:text-rose-300">
                5+ Priority Menus · Shwapno Grocery Redirect
              </span>
            </div>
            <h2 class="font-display text-2xl sm:text-3xl font-bold text-zinc-950 dark:text-white">
              Smart Food Search &amp; Personalized Recipe Builder
            </h2>
            <p class="text-xs sm:text-sm text-zinc-600 dark:text-zinc-400 max-w-3xl">
              Search any food (e.g. <strong>Egg / Dim, Korola, Dharosh, Kochur Loti, Lal Shak, Shorshe Hilsha, Kalo Bhuna, Tok Doi, Pitha, Oats, Fuchka</strong>) to explore 5+ recipes ranked around your <strong>Allergy, Pressure, Diabetic, Asthma &amp; GYM</strong> profile.
            </p>
          </div>

          <!-- Target Meal Slot Selector for Logging & Plan Assignment -->
          <div class="flex items-center gap-2 self-start lg:self-auto">
            <label for="planner-rag-slot" class="text-xs font-semibold text-zinc-500 dark:text-zinc-400 whitespace-nowrap">
              Target Slot:
            </label>
            <select
              id="planner-rag-slot"
              class="px-3.5 py-2.5 rounded-xl bg-zinc-100 dark:bg-[#1B1F27] border border-zinc-200 dark:border-[#2E3340] text-xs font-bold text-zinc-950 dark:text-white focus:outline-none focus:border-[#B8F527]"
            >
              ${['Breakfast', 'Lunch', 'Snack', 'Dinner']
                .map(
                  (slot) =>
                    `<option value="${slot}" ${plannerRag.mealSlot === slot ? 'selected' : ''}>${slot}</option>`
                )
                .join('')}
            </select>
          </div>
        </div>

        <!-- Search Input + Category Filter Chips -->
        <div class="space-y-3">
          <div class="flex flex-col sm:flex-row gap-2.5">
            <div class="relative flex-1">
              <span class="absolute left-3.5 top-3 text-zinc-400 pointer-events-none">${icon('search', 'w-4 h-4')}</span>
              <input
                id="planner-rag-search"
                type="text"
                autocomplete="off"
                value="${esc(plannerRag.query || '')}"
                placeholder="Search 105+ foods in English, Bangla, or Banglish (e.g. egg, korola, loti, hilsha, mezbhan, pitha, daab)..."
                class="w-full pl-10 pr-4 py-2.5 rounded-2xl bg-zinc-50 dark:bg-[#191C23] border border-zinc-200 dark:border-[#2C313D] text-xs sm:text-sm text-zinc-950 dark:text-white focus:outline-none focus:border-[#B8F527]"
              />
            </div>
            ${
              plannerRag.query || plannerRag.category !== 'all'
                ? `
              <button
                type="button"
                data-action="clear-planner-rag"
                class="px-4 py-2.5 rounded-2xl border border-zinc-200 dark:border-[#2C313D] text-xs font-semibold text-zinc-600 dark:text-zinc-300 hover:border-[#B8F527] whitespace-nowrap"
              >Reset Search</button>
            `
                : ''
            }
          </div>

          <!-- Category Filter Tabs -->
          <div class="flex items-center gap-1.5 overflow-x-auto pb-1">
            ${FOOD_KB_CATEGORIES.map((cat) => {
              const active = (plannerRag.category || 'all') === cat.id;
              return `
                <button
                  type="button"
                  data-planner-rag-cat="${esc(cat.id)}"
                  class="px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 border transition-colors ${
                    active
                      ? 'bg-[#B8F527] text-zinc-950 border-[#B8F527]'
                      : 'bg-zinc-50 dark:bg-[#181B22] text-zinc-600 dark:text-zinc-300 border-zinc-200 dark:border-[#272C36] hover:border-zinc-400'
                  }"
                >${esc(cat.label)}</button>
              `;
            }).join('')}
          </div>

          <!-- Matching Food Items Picker Strip -->
          <div class="p-3.5 rounded-2xl bg-zinc-50/80 dark:bg-[#161920] border border-zinc-200/80 dark:border-[#242933] space-y-2">
            <div class="flex items-center justify-between text-[11px] text-zinc-500 dark:text-zinc-400">
              <span>Select a food item (${matchingRagFoods.length} shown) to view its 5+ tailored recipes:</span>
              <span class="font-semibold text-[#587B07] dark:text-[#B8F527]">Selected: ${esc(selectedRagFood?.shortEn || selectedRagFood?.name || '')}</span>
            </div>
            <div class="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto pr-1">
              ${
                matchingRagFoods.length > 0
                  ? matchingRagFoods
                      .map((food) => {
                        const isSelected = selectedRagFood?.id === food.id;
                        return `
                          <button
                            type="button"
                            data-planner-rag-food="${esc(food.id)}"
                            class="px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all ${
                              isSelected
                                ? 'bg-zinc-950 text-[#B8F527] border-[#B8F527] dark:bg-[#B8F527] dark:text-zinc-950 shadow-sm'
                                : 'bg-white dark:bg-[#1D212A] text-zinc-700 dark:text-zinc-200 border-zinc-200 dark:border-[#2C313E] hover:border-[#B8F527]'
                            }"
                          >${esc(food.shortEn || food.name)}</button>
                        `;
                      })
                      .join('')
                  : `<p class="text-xs text-zinc-500 py-2">No exact food match found. Try searching "egg", "shak", "hilsha", "bhorta", "pitha", or "chicken".</p>`
              }
            </div>
          </div>
        </div>

        <!-- 5-Pillar Smart Priority Filter Bar -->
        ${renderPriorityFilterBar(state.profile, {
          prefix: 'plan-rag',
          allergyDrawerOpen: Boolean(plannerRag.allergyDrawerOpen),
        })}

        <!-- Selected Food Heading + 5+ Priority-Ranked Menu Cards -->
        <div class="space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h3 class="font-display text-lg sm:text-xl font-bold text-zinc-950 dark:text-white">
              Priority-Ranked Menus for <span class="text-[#587B07] dark:text-[#B8F527]">${esc(selectedRagFood?.name || '')}</span>
            </h3>
            <span class="text-xs text-zinc-500 dark:text-zinc-400">
              Logging / Assigning to <strong>${esc(activeDay)} · ${esc(plannerRag.mealSlot || 'Lunch')}</strong>
            </span>
          </div>

          ${renderPrioritizedMenuCards(selectedRagFood, state.profile, {
            prefix: 'plan-rag',
            selectedMealSlot: plannerRag.mealSlot || 'Lunch',
            contextMode: 'planner',
            activePlannerDay: activeDay,
          })}
        </div>
      </section>
    </div>
  `;
}

export function bindPlannerViewEvents(root) {
  root.querySelectorAll('[data-planner-day]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const day = btn.getAttribute('data-planner-day');
      if (day) store.setSelectedPlannerDay(day);
    })
  );

  root.querySelectorAll('[data-illness]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-illness');
      store.setIllnessMode(id);
      const label = ILLNESS_OPTIONS.find((i) => i.id === id)?.label || 'Normal';
      showToast(
        id === 'none'
          ? 'Restored standard weekly meal plan'
          : `Adapted meal plan for ${label} recovery`
      );
    })
  );

  root.querySelector('[data-action="generate-plan"]')?.addEventListener('click', () => {
    store.generateMealPlan();
    showToast('Generated fresh Monday–Sunday meal plan');
  });

  root.querySelector('[data-action="regenerate-day"]')?.addEventListener('click', () => {
    const day = getActivePlannerDay();
    store.regenerateDay(day);
    showToast(`Regenerated ${day} meals`);
  });

  root.querySelector('[data-action="open-meal-reminders"]')?.addEventListener('click', () => {
    store.setUI({ notificationsOpen: true });
  });

  root.querySelector('[data-action="planner-add-water"]')?.addEventListener('click', () => {
    store.addWaterGlass(1);
    const { glasses, goalGlasses } = store.getState().hydration || { glasses: 0, goalGlasses: 8 };
    showToast(`Logged water intake (${glasses}/${goalGlasses} glasses)`);
  });

  root.querySelector('[data-planner-hydration-interval]')?.addEventListener('change', (e) => {
    store.updateNotificationPrefs({ hydrationIntervalEnabled: e.currentTarget.checked });
    showToast(
      e.currentTarget.checked
        ? '2-hour hydration reminders enabled'
        : '2-hour hydration reminders paused'
    );
  });

  root.querySelectorAll('[data-swap-meal]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const slot = btn.getAttribute('data-swap-meal');
      const day = getActivePlannerDay();
      const next = store.swapMeal(day, slot);
      showToast(`Swapped ${slot} to ${next.name}`);
    })
  );

  root.querySelectorAll('[data-log-planned]').forEach((btn) =>
    btn.addEventListener('click', async () => {
      const slot = btn.getAttribute('data-log-planned');
      const day = getActivePlannerDay();
      const meal = store.getState().mealPlan.days?.[day]?.[slot];
      if (!meal) return;
      const slotTitle = slot.charAt(0).toUpperCase() + slot.slice(1);
      const saved = await store.addFoodLog({
        name: meal.name,
        mealType: slotTitle,
        calories: meal.calories,
        proteinG: meal.proteinG,
        carbsG: meal.carbsG,
        fatG: meal.fatG,
        fiberG: meal.fiberG,
        portion: meal.portion,
        image: meal.image,
        allergens: meal.allergens,
        source: 'Meal Plan',
      });
      if (saved) {
        showToast(`Logged ${meal.name} to My Foods`);
      }
    })
  );

  // Open Recipe & Shwapno Items Modal from any of the 4 Daily Planned Meal Cards
  root.querySelectorAll('[data-planned-recipe]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const slot = btn.getAttribute('data-planned-recipe');
      const day = getActivePlannerDay();
      const meal = store.getState().mealPlan.days?.[day]?.[slot];
      if (!meal) return;
      const slotTitle = slot.charAt(0).toUpperCase() + slot.slice(1);
      const resolved = resolveMealForRecipeModal(meal, store.getState().profile);
      if (resolved) {
        openRecipeItemsModal(resolved, {
          initialTab: 'recipe',
          mealSlot: slotTitle,
          foodTitle: meal.name,
        });
      }
    })
  );

  // Smart RAG Food Explorer Search Input (smooth cursor preservation)
  const ragSearchInput = root.querySelector('#planner-rag-search');
  ragSearchInput?.addEventListener('input', (e) => {
    const val = e.target.value;
    const pos = e.target.selectionStart ?? val.length;
    const cur = store.getUI().plannerRag || {};
    const topHits = searchRagFoodItems(val, cur.category || 'all', 1);
    store.setUI({
      plannerRag: {
        ...cur,
        query: val,
        ...(val.trim() && topHits[0] ? { selectedFoodId: topHits[0].id } : {}),
      },
    });
    const nextEl = document.getElementById('planner-rag-search');
    if (nextEl) {
      nextEl.focus();
      try {
        nextEl.setSelectionRange(pos, pos);
      } catch {
        // ignore selection range where unsupported
      }
    }
  });

  root.querySelector('[data-action="clear-planner-rag"]')?.addEventListener('click', () => {
    const cur = store.getUI().plannerRag || {};
    store.setUI({
      plannerRag: {
        ...cur,
        query: '',
        category: 'all',
      },
    });
  });

  root.querySelectorAll('[data-planner-rag-cat]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const cat = btn.getAttribute('data-planner-rag-cat') || 'all';
      const cur = store.getUI().plannerRag || {};
      const firstInCat = searchRagFoodItems(cur.query || '', cat, 1)[0];
      store.setUI({
        plannerRag: {
          ...cur,
          category: cat,
          ...(firstInCat ? { selectedFoodId: firstInCat.id } : {}),
        },
      });
    })
  );

  root.querySelectorAll('[data-planner-rag-food]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const foodId = btn.getAttribute('data-planner-rag-food');
      if (!foodId) return;
      const cur = store.getUI().plannerRag || {};
      const foodObj = RAG_FOOD_ITEMS.find((f) => f.id === foodId);
      store.setUI({
        plannerRag: {
          ...cur,
          selectedFoodId: foodId,
          mealSlot: foodObj?.mealType || cur.mealSlot || 'Lunch',
        },
      });
    })
  );

  root.querySelector('#planner-rag-slot')?.addEventListener('change', (e) => {
    const cur = store.getUI().plannerRag || {};
    store.setUI({
      plannerRag: {
        ...cur,
        mealSlot: e.target.value,
      },
    });
  });

  // Bind Shared Priority Bar & 5+ Menu Card Actions for Meal Planner
  const curRag = store.getUI().plannerRag || {};
  const currentMatches = searchRagFoodItems(curRag.query || '', curRag.category || 'all', 30);
  const activeRagFood =
    RAG_FOOD_ITEMS.find((f) => f.id === curRag.selectedFoodId) ||
    currentMatches[0] ||
    RAG_FOOD_ITEMS[0];

  bindSmartFoodMenuEvents(root, {
    prefix: 'plan-rag',
    foodItem: activeRagFood,
    getMealSlot: () => store.getUI().plannerRag?.mealSlot || 'Lunch',
    onToggleAllergyDrawer: () => {
      const latest = store.getUI().plannerRag || {};
      store.setUI({
        plannerRag: {
          ...latest,
          allergyDrawerOpen: !latest.allergyDrawerOpen,
        },
      });
    },
    onAssignToPlanner: (menu) => {
      const day = getActivePlannerDay();
      const slotLabel = store.getUI().plannerRag?.mealSlot || menu.mealType || 'Lunch';
      store.assignCustomMealToPlan(day, slotLabel.toLowerCase(), menu);
      showToast(`Assigned ${menu.name} to ${day} ${slotLabel}`);
    },
  });
}
