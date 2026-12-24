
// src/components/smartFoodMenuWidget.js
// Reusable Priority Profile Bar + 5+ Ranked Menu Cards for both AI Food Scanner & Adaptive Meal Planner

import { icon, renderFoodImage } from './icons.js';
import { ALLERGY_OPTIONS } from '../data/catalog.js';
import { getActivePriorityProfile, getPrioritizedMenusForFood } from '../services/foodPriorityEngine.js';
import { openPurchaseModal, openRecipeModal, renderBadgePill } from './recipeItemsModal.js';
import { getSelectedMealDate, renderMealActionStrip } from './mealActionStrip.js';
import { formatLoggedToast } from '../utils/mealDateUtils.js';
import { store } from '../state/store.js';
import { showToast } from './toast.js';

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Renders the 5-pillar interactive health priority bar (Allergy Trigger, Pressure, Diabetic, Asthma, GYM)
 */
export function renderPriorityFilterBar(profile, { prefix = 'rag', allergyDrawerOpen = false } = {}) {
  const prefs = getActivePriorityProfile(profile);

  const conditionPills = [
    {
      cond: 'GYM / Muscle Focus',
      active: prefs.hasGym,
      label: 'GYM Priority',
      activeCls: 'bg-[#B8F527] text-zinc-950 border-[#B8F527] shadow-sm',
      dotCls: 'bg-zinc-950',
    },
    {
      cond: 'Diabetes / Blood Sugar',
      active: prefs.hasDiabetic,
      label: 'Diabetic (Low GI)',
      activeCls: 'bg-teal-500/20 text-teal-800 dark:text-teal-200 border-teal-500/60',
      dotCls: 'bg-teal-400',
    },
    {
      cond: 'Hypertension',
      active: prefs.hasPressure,
      label: 'Pressure (Low Salt)',
      activeCls: 'bg-sky-500/20 text-sky-800 dark:text-sky-200 border-sky-500/60',
      dotCls: 'bg-sky-400',
    },
    {
      cond: 'Asthma',
      active: prefs.hasAsthma,
      label: 'Asthma Safe',
      activeCls: 'bg-violet-500/20 text-violet-800 dark:text-violet-200 border-violet-500/60',
      dotCls: 'bg-violet-400',
    },
  ];

  return `
    <div class="p-3.5 sm:p-4 rounded-2xl bg-zinc-50 dark:bg-[#171A21] border border-zinc-200/90 dark:border-[#262B36] space-y-3">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex items-center gap-2">
          <span class="w-2 h-2 rounded-full bg-[#B8F527]"></span>
          <span class="text-xs font-bold text-zinc-900 dark:text-white">
            Smart Priority Filters (Synced with Health Profile)
          </span>
        </div>
        <span class="text-[11px] text-zinc-500 dark:text-zinc-400">
          ${prefs.activeCount > 0 ? `${prefs.activeCount} active priority guard${prefs.activeCount > 1 ? 's' : ''} ranking menus` : 'Tap any condition to re-rank menus live'}
        </span>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <!-- Allergy Trigger Pill -->
        <button
          type="button"
          data-${prefix}-toggle-allergy-drawer="1"
          aria-expanded="${allergyDrawerOpen}"
          class="px-3 py-1.5 rounded-full text-xs font-semibold border inline-flex items-center gap-1.5 transition-colors ${
            prefs.hasAllergies
              ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/50'
              : 'bg-white dark:bg-[#1F232C] text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-[#2E3340] hover:border-rose-400'
          }"
        >
          ${icon('alert', 'w-3.5 h-3.5')}
          <span>Allergy Trigger${prefs.hasAllergies ? `: ${esc(prefs.allergies.join(', '))}` : ' (None)'}</span>
        </button>

        ${conditionPills
          .map(
            (p) => `
          <button
            type="button"
            data-${prefix}-quick-cond="${esc(p.cond)}"
            aria-pressed="${p.active}"
            class="px-3 py-1.5 rounded-full text-xs font-semibold border inline-flex items-center gap-1.5 transition-colors ${
              p.active
                ? p.activeCls
                : 'bg-white dark:bg-[#1F232C] text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-[#2E3340] hover:border-[#B8F527]'
            }"
          >
            <span class="w-1.5 h-1.5 rounded-full ${p.active ? p.dotCls : 'bg-zinc-400'}"></span>
            <span>${esc(p.label)}</span>
          </button>
        `
          )
          .join('')}
      </div>

      ${
        allergyDrawerOpen
          ? `
        <div class="pt-2.5 border-t border-zinc-200 dark:border-[#262B36] space-y-2">
          <p class="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">
            Select Allergy Exclusions (conflicting recipes will be flagged &amp; moved to bottom):
          </p>
          <div class="flex flex-wrap gap-1.5">
            ${ALLERGY_OPTIONS.map((alg) => {
              const active = prefs.allergies.includes(alg);
              return `
                <button
                  type="button"
                  data-${prefix}-quick-allergy="${esc(alg)}"
                  aria-pressed="${active}"
                  class="px-2.5 py-1 rounded-xl text-[11px] font-semibold border transition-colors ${
                    active
                      ? 'bg-rose-500/20 text-rose-700 dark:text-rose-200 border-rose-500/60'
                      : 'bg-white dark:bg-[#1E222B] text-zinc-600 dark:text-zinc-400 border-zinc-200 dark:border-[#2C313D] hover:border-rose-400'
                  }"
                >${esc(alg)}</button>
              `;
            }).join('')}
          </div>
        </div>
      `
          : ''
      }
    </div>
  `;
}

/**
 * Renders the 5+ Priority-Ranked Menu Cards for a given RAG food item
 */
export function renderPrioritizedMenuCards(
  foodItem,
  profile,
  {
    prefix = 'rag',
    selectedMealSlot = 'Lunch',
    contextMode = 'planner', // 'scanner' | 'planner'
    activePlannerDay = 'Mon',
  } = {}
) {
  if (!foodItem) return '';
  const rankedMenus = getPrioritizedMenusForFood(foodItem, profile);

  const cardsHtml = rankedMenus
    .map((menu) => {
      const isTopSafe = menu.rank === 1 && !menu.hasAllergyConflict;
      const cardBorder = menu.hasAllergyConflict
        ? 'border-rose-500/40 bg-rose-500/[0.03] dark:bg-[#1B1417]'
        : isTopSafe
          ? 'border-[#B8F527]/70 bg-[#B8F527]/[0.05] dark:bg-[#171E14] shadow-[0_0_20px_rgba(184,245,39,0.08)]'
          : 'border-zinc-200 dark:border-[#252932] bg-white dark:bg-[#14171D] hover:border-zinc-300 dark:hover:border-[#353B48]';

      return `
        <article class="rounded-2xl border p-4 flex flex-col justify-between gap-3.5 transition-all ${cardBorder}">
          <div class="space-y-3">
            <!-- Top Row: Rank + Thumbnail + Name -->
            <div class="flex items-start gap-3">
              <div class="relative w-14 h-14 rounded-xl overflow-hidden border border-zinc-200 dark:border-[#2A2E39] shrink-0">
                ${renderFoodImage(menu.image, menu.name, 'w-full h-full object-cover')}
                <span class="absolute top-1 left-1 px-1.5 py-0.5 rounded-md text-[9.5px] font-mono-num font-extrabold ${
                  menu.hasAllergyConflict
                    ? 'bg-rose-600 text-white'
                    : isTopSafe
                      ? 'bg-[#B8F527] text-zinc-950'
                      : 'bg-zinc-900/85 text-white'
                }">#${menu.rank}</span>
              </div>

              <div class="min-w-0 flex-1">
                <div class="flex flex-wrap items-center justify-between gap-1">
                  <span class="text-[10.5px] font-bold uppercase tracking-wide ${
                    menu.hasAllergyConflict
                      ? 'text-rose-600 dark:text-rose-400'
                      : isTopSafe
                        ? 'text-[#587B07] dark:text-[#B8F527]'
                        : 'text-zinc-500 dark:text-zinc-400'
                  }">
                    ${menu.hasAllergyConflict ? 'Allergy Conflict' : isTopSafe ? 'Top Priority Pick' : esc(menu.styleLabel || 'Recommended')}
                  </span>
                  <span class="text-[10.5px] font-mono-num font-semibold text-zinc-500 dark:text-zinc-400">
                    ${menu.matchPercent}% match · ${menu.prepMins || 15}m
                  </span>
                </div>
                <h4 class="font-display text-sm sm:text-base font-bold text-zinc-950 dark:text-white leading-snug mt-0.5">
                  ${esc(menu.name)}
                </h4>
                <p class="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5 truncate">${esc(menu.portion)}</p>
              </div>
            </div>

            <!-- Priority & Health Badges -->
            <div class="flex flex-wrap gap-1.5">
              ${(menu.badges || []).map(renderBadgePill).join('')}
            </div>

            <!-- Compact Macro Strip -->
            <div class="grid grid-cols-5 gap-1.5 text-center py-2 px-1.5 rounded-xl bg-zinc-50 dark:bg-[#1B1F27] border border-zinc-200/60 dark:border-[#262B35]">
              <div>
                <p class="text-[9.5px] text-zinc-500 dark:text-zinc-400">Kcal</p>
                <p class="font-mono-num text-xs font-bold text-zinc-950 dark:text-[#B8F527]">${menu.calories}</p>
              </div>
              <div>
                <p class="text-[9.5px] text-zinc-500 dark:text-zinc-400">Protein</p>
                <p class="font-mono-num text-xs font-bold text-zinc-900 dark:text-white">${menu.proteinG}g</p>
              </div>
              <div>
                <p class="text-[9.5px] text-zinc-500 dark:text-zinc-400">Carbs</p>
                <p class="font-mono-num text-xs font-bold text-zinc-900 dark:text-white">${menu.carbsG}g</p>
              </div>
              <div>
                <p class="text-[9.5px] text-zinc-500 dark:text-zinc-400">Fat</p>
                <p class="font-mono-num text-xs font-bold text-zinc-900 dark:text-white">${menu.fatG}g</p>
              </div>
              <div>
                <p class="text-[9.5px] text-zinc-500 dark:text-zinc-400">Sodium</p>
                <p class="font-mono-num text-xs font-bold text-zinc-900 dark:text-white">${menu.sodiumMg}mg</p>
              </div>
            </div>

            ${
              menu.warnings?.length
                ? `<p class="text-[11px] text-rose-600 dark:text-amber-300 leading-snug flex items-start gap-1.5">
                    ${icon('alert', 'w-3.5 h-3.5 shrink-0 mt-0.5')}
                    <span>${esc(menu.warnings[0])}</span>
                  </p>`
                : menu.sensitivityNote
                  ? `<p class="text-[11px] text-amber-700 dark:text-amber-300/90 leading-snug">${esc(menu.sensitivityNote)}</p>`
                  : ''
            }
          </div>

          <!-- Action Buttons: Row 1 (+ Add to My Log) | Row 2 (Recipe | Date | Purchase) | Row 3 (Secondary) -->
          <div class="space-y-2 pt-1">
            <button
              type="button"
              data-${prefix}-log-menu="${esc(menu.id)}"
              class="w-full min-h-[42px] py-2.5 px-3.5 rounded-xl bg-[#B8F527] hover:bg-[#A8E51B] text-zinc-950 text-xs sm:text-[13px] font-bold inline-flex items-center justify-center gap-1.5 transition-colors shadow-sm cursor-pointer whitespace-nowrap"
            >
              ${icon('plus', 'w-4 h-4 shrink-0')}
              <span>Add to My Log</span>
            </button>

            ${renderMealActionStrip({
              scopeKey: `${prefix}:${menu.id}`,
              recipeAttr: `data-${prefix}-open-recipe="${esc(menu.id)}"`,
              purchaseAttr: `data-${prefix}-open-purchase="${esc(menu.id)}"`,
              dateTitle: menu.name,
            })}

            ${
              contextMode === 'scanner'
                ? `
              <button
                type="button"
                data-${prefix}-use-in-scanner="${esc(menu.id)}"
                class="w-full min-h-[38px] py-2 px-3 rounded-lg text-[11.5px] font-semibold text-zinc-500 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-[#B8F527] hover:bg-zinc-100 dark:hover:bg-[#1D212A] transition-colors cursor-pointer"
              >
                Load macros into Scanner portion calculator
              </button>
            `
                : `
              <button
                type="button"
                data-${prefix}-assign-plan="${esc(menu.id)}"
                class="w-full min-h-[38px] py-2 px-3 rounded-lg text-[11.5px] font-semibold text-zinc-500 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-[#B8F527] hover:bg-zinc-100 dark:hover:bg-[#1D212A] transition-colors cursor-pointer"
              >
                Assign to ${esc(activePlannerDay)} ${esc(selectedMealSlot)} Plan
              </button>
            `
            }
          </div>
        </article>
      `;
    })
    .join('');

  return `
    <div class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
      ${cardsHtml}
    </div>
  `;
}

/**
 * Binds all events for Priority Filter Bar + Ranked Menu Cards
 */
export function bindSmartFoodMenuEvents(
  root,
  {
    prefix = 'rag',
    foodItem,
    getMealSlot,
    onToggleAllergyDrawer,
    onUseInScanner,
    onAssignToPlanner,
  } = {}
) {
  // Toggle quick Allergy Drawer
  root.querySelector(`[data-${prefix}-toggle-allergy-drawer]`)?.addEventListener('click', () => {
    onToggleAllergyDrawer?.();
  });

  // Toggle Health Condition (Pressure, Diabetic, Asthma, GYM) synced directly with Profile & Supabase
  root.querySelectorAll(`[data-${prefix}-quick-cond]`).forEach((btn) =>
    btn.addEventListener('click', async () => {
      const cond = btn.getAttribute(`data-${prefix}-quick-cond`);
      if (!cond) return;
      const state = store.getState();
      const current = Array.isArray(state.profile?.healthConditions) ? state.profile.healthConditions : [];
      const exists = current.includes(cond);
      const nextConditions = exists ? current.filter((c) => c !== cond) : [...current, cond];

      await store.saveProfileAndTargets({
        healthConditions: nextConditions,
      });
      showToast(
        exists
          ? `Removed ${cond} priority filter`
          : `Activated ${cond} — menus re-ranked by priority`
      );
    })
  );

  // Toggle Allergy Exclusion synced directly with Profile & Supabase
  root.querySelectorAll(`[data-${prefix}-quick-allergy]`).forEach((btn) =>
    btn.addEventListener('click', async () => {
      const alg = btn.getAttribute(`data-${prefix}-quick-allergy`);
      if (!alg) return;
      const state = store.getState();
      const current = Array.isArray(state.profile?.allergies) ? state.profile.allergies : [];
      const exists = current.includes(alg);
      const nextAllergies = exists ? current.filter((a) => a !== alg) : [...current, alg];

      await store.saveProfileAndTargets({
        allergies: nextAllergies,
      });
      showToast(
        exists
          ? `Removed ${alg} allergy guard`
          : `Allergy guard active for ${alg} — unsafe recipes demoted`
      );
    })
  );

  if (!foodItem) return;
  const rankedMenus = getPrioritizedMenusForFood(foodItem, store.getState().profile);
  const findMenu = (id) => rankedMenus.find((m) => m.id === id);

  // Add to My Log (Date-Aware)
  root.querySelectorAll(`[data-${prefix}-log-menu]`).forEach((btn) =>
    btn.addEventListener('click', async () => {
      const id = btn.getAttribute(`data-${prefix}-log-menu`);
      const menu = findMenu(id);
      if (!menu) return;

      const slot = getMealSlot?.() || menu.mealType || 'Lunch';
      const scopeKey = `${prefix}:${menu.id}`;
      const targetDateISO = getSelectedMealDate(scopeKey);
      if (!store.getState().isAuthenticated) {
        store.demoSignIn();
      }

      const saved = await store.addFoodLog({
        name: menu.name,
        mealType: slot,
        dateISO: targetDateISO,
        calories: menu.calories,
        proteinG: menu.proteinG,
        carbsG: menu.carbsG,
        fatG: menu.fatG,
        fiberG: menu.fiberG || 0,
        portion: menu.portion,
        image: menu.image,
        confidence: 96,
        allergens: menu.allergens || [],
        source: prefix === 'scan-rag' ? 'Photo Scan + RAG' : 'Meal Planner RAG',
      });

      if (saved) {
        showToast(
          formatLoggedToast({
            name: menu.name,
            mealType: slot,
            dateISO: targetDateISO,
          })
        );
      }
    })
  );

  // Open Dedicated Recipe Popup
  root.querySelectorAll(`[data-${prefix}-open-recipe]`).forEach((btn) =>
    btn.addEventListener('click', () => {
      const id = btn.getAttribute(`data-${prefix}-open-recipe`);
      const menu = findMenu(id);
      if (!menu) return;
      const slot = getMealSlot?.() || menu.mealType || 'Lunch';
      const scopeKey = `${prefix}:${menu.id}`;
      openRecipeModal(menu, {
        mealSlot: slot,
        foodTitle: foodItem.name,
        dateISO: getSelectedMealDate(scopeKey),
        dateScopeKey: scopeKey,
      });
    })
  );

  // Open Dedicated Purchase Popup
  root.querySelectorAll(`[data-${prefix}-open-purchase]`).forEach((btn) =>
    btn.addEventListener('click', () => {
      const id = btn.getAttribute(`data-${prefix}-open-purchase`);
      const menu = findMenu(id);
      if (!menu) return;
      const slot = getMealSlot?.() || menu.mealType || 'Lunch';
      const scopeKey = `${prefix}:${menu.id}`;
      openPurchaseModal(menu, {
        mealSlot: slot,
        foodTitle: foodItem.name,
        dateISO: getSelectedMealDate(scopeKey),
        dateScopeKey: scopeKey,
      });
    })
  );

  // Load into Scanner Breakdown
  root.querySelectorAll(`[data-${prefix}-use-in-scanner]`).forEach((btn) =>
    btn.addEventListener('click', () => {
      const id = btn.getAttribute(`data-${prefix}-use-in-scanner`);
      const menu = findMenu(id);
      if (!menu) return;
      onUseInScanner?.(menu);
    })
  );

  // Assign into Active Day's Meal Plan
  root.querySelectorAll(`[data-${prefix}-assign-plan]`).forEach((btn) =>
    btn.addEventListener('click', () => {
      const id = btn.getAttribute(`data-${prefix}-assign-plan`);
      const menu = findMenu(id);
      if (!menu) return;
      onAssignToPlanner?.(menu);
    })
  );
}
