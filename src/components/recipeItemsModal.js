// src/components/recipeItemsModal.js
// Dedicated Glassmorphic Popups:
//   1) Recipe Popup (ONLY cooking steps, sodium/fiber, and smart health tip — NO tabs, NO grocery link)
//   2) Purchase Popup (ONLY Required Ingredients list with working online grocery purchase links — NO tabs)

import { icon, renderFoodImage } from './icons.js';
import { store } from '../state/store.js';
import { buildShwapnoPurchaseUrl } from '../data/ragFoodRecipeKb.js';
import { showToast } from './toast.js';
import {
  formatLoggedToast,
  formatReadableDate,
  formatShortDateLabel,
  getRealTodayISO,
  isTodayDateISO,
  normalizeLogDateISO,
} from '../utils/mealDateUtils.js';
import { getSelectedMealDate, setSelectedMealDate } from './mealActionStrip.js';

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function renderBadgePill(badge) {
  const toneMap = {
    lime: 'bg-[#B8F527]/15 text-[#587B07] dark:text-[#B8F527] border-[#B8F527]/40',
    teal: 'bg-teal-500/12 text-teal-700 dark:text-teal-300 border-teal-500/35',
    sky: 'bg-sky-500/12 text-sky-700 dark:text-sky-300 border-sky-500/35',
    violet: 'bg-violet-500/12 text-violet-700 dark:text-violet-300 border-violet-500/35',
    emerald: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/35',
    amber: 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/35',
    danger: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/45',
  };
  const cls = toneMap[badge?.tone] || toneMap.teal;
  return `<span class="px-2.5 py-0.5 rounded-full border text-[10.5px] font-semibold whitespace-nowrap ${cls}">${esc(badge?.label || '')}</span>`;
}

/**
 * Opens the dedicated Recipe-Only Popup.
 */
export function openRecipeModal(
  recipe,
  { mealSlot = null, foodTitle = '', dateISO = '', dateScopeKey = '' } = {}
) {
  if (!recipe) return;
  const resolvedScope = dateScopeKey || `modal:${recipe.id || recipe.name || 'dish'}`;
  const resolvedDate = normalizeLogDateISO(dateISO || getSelectedMealDate(resolvedScope));
  store.setUI({
    recipeModal: {
      open: true,
      mode: 'recipe',
      tab: 'recipe',
      mealSlot: mealSlot || recipe.mealType || 'Lunch',
      dateISO: resolvedDate,
      dateScopeKey: resolvedScope,
      recipe,
      foodTitle: foodTitle || recipe.name,
    },
  });
}

/**
 * Opens the dedicated Purchase-Only Popup.
 */
export function openPurchaseModal(
  recipe,
  { mealSlot = null, foodTitle = '', dateISO = '', dateScopeKey = '' } = {}
) {
  if (!recipe) return;
  const resolvedScope = dateScopeKey || `modal:${recipe.id || recipe.name || 'dish'}`;
  const resolvedDate = normalizeLogDateISO(dateISO || getSelectedMealDate(resolvedScope));
  store.setUI({
    recipeModal: {
      open: true,
      mode: 'purchase',
      tab: 'items',
      mealSlot: mealSlot || recipe.mealType || 'Lunch',
      dateISO: resolvedDate,
      dateScopeKey: resolvedScope,
      recipe,
      foodTitle: foodTitle || recipe.name,
    },
  });
}

/**
 * Backwards-compatible helper routing to the dedicated Recipe or Purchase popup.
 */
export function openRecipeItemsModal(
  recipe,
  { initialTab = 'recipe', mealSlot = null, foodTitle = '', dateISO = '', dateScopeKey = '' } = {}
) {
  if (initialTab === 'items' || initialTab === 'purchase') {
    openPurchaseModal(recipe, { mealSlot, foodTitle, dateISO, dateScopeKey });
  } else {
    openRecipeModal(recipe, { mealSlot, foodTitle, dateISO, dateScopeKey });
  }
}

export function closeRecipeItemsModal() {
  const current = store.getUI().recipeModal;
  if (!current?.open) return;
  store.setUI({
    recipeModal: {
      ...current,
      open: false,
    },
  });
}

export function renderRecipeItemsModal(_state, ui) {
  const modal = ui?.recipeModal;
  if (!modal?.open || !modal.recipe) return '';

  const recipe = modal.recipe;
  const isPurchaseMode = modal.mode === 'purchase' || modal.tab === 'items';
  const steps =
    Array.isArray(recipe.recipeSteps) && recipe.recipeSteps.length > 0
      ? recipe.recipeSteps
      : ['Prepare fresh ingredients, cook lightly with moderate spices & oil, and serve warm.'];
  const items = Array.isArray(recipe.items) ? recipe.items : [];
  const badgesHtml = (recipe.badges || []).map(renderBadgePill).join('');

  const scopeKey = modal.dateScopeKey || `modal:${recipe.id || recipe.name || 'dish'}`;
  const activeDateISO = normalizeLogDateISO(modal.dateISO || getSelectedMealDate(scopeKey, ui));
  const dateShort = formatShortDateLabel(activeDateISO);
  const isCustomDate = !isTodayDateISO(activeDateISO);

  return `
    <div
      id="recipe-items-backdrop"
      data-modal-mode="${isPurchaseMode ? 'purchase' : 'recipe'}"
      class="fixed inset-0 z-[70] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 modal-backdrop-enter"
      role="dialog"
      aria-modal="true"
      aria-labelledby="recipe-modal-title"
    >
      <div
        id="recipe-items-card"
        class="w-full sm:max-w-xl max-h-[92vh] rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#13151A] border border-zinc-200 dark:border-[#272B35] shadow-2xl overflow-hidden flex flex-col modal-card-enter"
      >
        <!-- Shared Clean Visual Header -->
        <div class="relative px-5 pt-5 pb-4 border-b border-zinc-200 dark:border-[#232730] bg-gradient-to-br from-zinc-50 via-white to-[#B8F527]/10 dark:from-[#171A21] dark:via-[#13151A] dark:to-[#1B2314]">
          <div class="flex items-start justify-between gap-3">
            <div class="flex items-center gap-3.5 min-w-0">
              <div class="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl overflow-hidden border border-zinc-200 dark:border-[#2C313D] shrink-0">
                ${renderFoodImage(recipe.image, recipe.name, 'w-full h-full object-cover')}
              </div>
              <div class="min-w-0">
                <div class="flex flex-wrap items-center gap-1.5 mb-1">
                  ${
                    recipe.rank
                      ? `<span class="px-2 py-0.5 rounded-full bg-[#B8F527] text-zinc-950 text-[10px] font-bold">#${recipe.rank} Priority · ${recipe.matchPercent || 92}%</span>`
                      : ''
                  }
                  <span class="text-[11px] font-mono-num text-zinc-500 dark:text-zinc-400">${recipe.prepMins || 15} min prep</span>
                </div>
                <h2 id="recipe-modal-title" class="font-display text-lg sm:text-xl font-bold text-zinc-950 dark:text-white leading-snug">
                  ${esc(recipe.name)}
                </h2>
                <p class="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 truncate">${esc(recipe.portion || '1 serving')}</p>
              </div>
            </div>

            <button
              type="button"
              data-action="close-recipe-modal"
              aria-label="Close ${isPurchaseMode ? 'purchase ingredients' : 'recipe'} dialog"
              class="w-9 h-9 rounded-full shrink-0 flex items-center justify-center bg-zinc-100 dark:bg-[#1F232C] text-zinc-500 hover:text-zinc-950 dark:hover:text-white transition-colors cursor-pointer"
            >
              ${icon('x', 'w-4 h-4')}
            </button>
          </div>

          <!-- Health Badges & Macro Summary -->
          <div class="mt-3.5 flex flex-wrap items-center justify-between gap-2">
            <div class="flex flex-wrap items-center gap-1.5">
              ${badgesHtml}
            </div>
            <div class="text-xs font-mono-num text-zinc-700 dark:text-zinc-300 bg-zinc-100/90 dark:bg-[#1B1F27] px-2.5 py-1 rounded-xl border border-zinc-200/80 dark:border-[#2A2F3B]">
              <strong class="text-zinc-950 dark:text-[#B8F527]">${recipe.calories || 0} kcal</strong>
              · P ${recipe.proteinG || 0}g · C ${recipe.carbsG || 0}g · F ${recipe.fatG || 0}g
            </div>
          </div>
        </div>

        <!-- Dedicated Body (Recipe ONLY or Purchase ONLY — No Tab Switcher) -->
        <div class="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          ${
            !isPurchaseMode
              ? `
            <!-- DEDICATED RECIPE POPUP BODY -->
            <div class="space-y-3" data-recipe-only-body>
              <div class="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-500 dark:text-zinc-400">
                <span class="font-bold text-zinc-900 dark:text-white inline-flex items-center gap-1.5">
                  ${icon('chef', 'w-4 h-4 text-[#587B07] dark:text-[#B8F527]')}
                  <span>Quick Cooking Guide</span>
                </span>
                <span class="font-mono-num">Sodium ~${recipe.sodiumMg || 260}mg · Fiber ${recipe.fiberG || 2}g</span>
              </div>

              <ol class="space-y-2.5">
                ${steps
                  .map(
                    (step, idx) => `
                  <li class="p-3.5 rounded-2xl bg-zinc-50 dark:bg-[#191C23] border border-zinc-200/80 dark:border-[#262B35] flex items-start gap-3">
                    <span class="w-6 h-6 rounded-full bg-[#B8F527]/20 border border-[#B8F527]/50 text-[#587B07] dark:text-[#B8F527] font-mono-num text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                      ${idx + 1}
                    </span>
                    <p class="text-xs sm:text-sm text-zinc-700 dark:text-zinc-200 leading-relaxed">${esc(step)}</p>
                  </li>
                `
                  )
                  .join('')}
              </ol>

              ${
                recipe.healthTip
                  ? `
                <div class="p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 flex items-start gap-2.5 text-xs text-emerald-900 dark:text-emerald-200">
                  ${icon('shield', 'w-4 h-4 shrink-0 mt-0.5 text-emerald-500')}
                  <div>
                    <p class="font-bold">Smart Health &amp; Cooking Tip</p>
                    <p class="mt-0.5 opacity-90 leading-relaxed">${esc(recipe.healthTip)}</p>
                  </div>
                </div>
              `
                  : ''
              }

              ${
                recipe.hasAllergyConflict
                  ? `
                <div class="p-3.5 rounded-2xl bg-rose-500/12 border border-rose-500/40 flex items-start gap-2.5 text-xs text-rose-700 dark:text-rose-200" role="alert">
                  ${icon('alert', 'w-4 h-4 shrink-0 mt-0.5 text-rose-500')}
                  <div>
                    <p class="font-bold">Allergy Warning: ${esc((recipe.allergyConflicts || []).join(', '))}</p>
                    <p class="mt-0.5">This recipe conflicts with your saved allergies. Consider picking the #1 Allergy-Safe option instead.</p>
                  </div>
                </div>
              `
                  : ''
              }
            </div>
          `
              : `
            <!-- DEDICATED PURCHASE POPUP BODY -->
            <div class="space-y-3" data-purchase-only-body>
              <div class="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span class="font-bold text-zinc-900 dark:text-white inline-flex items-center gap-1.5">
                  ${icon('shoppingBag', 'w-4 h-4 text-rose-500 dark:text-rose-400')}
                  <span>Required Ingredients (${items.length})</span>
                </span>
                <span class="text-[11px] text-zinc-500 dark:text-zinc-400">Quick online grocery purchase links</span>
              </div>

              ${
                items.length > 0
                  ? `
                <div class="divide-y divide-zinc-200 dark:divide-[#252A34] rounded-2xl border border-zinc-200 dark:border-[#262B35] bg-zinc-50/70 dark:bg-[#181B22] overflow-hidden">
                  ${items
                    .map((it, idx) => {
                      const cleanUrl = it.purchaseUrl || buildShwapnoPurchaseUrl(it.query || it.name);
                      return `
                        <div class="px-3.5 py-3 flex items-center justify-between gap-3 hover:bg-zinc-100/80 dark:hover:bg-[#1E222B] transition-colors">
                          <div class="flex items-center gap-3 min-w-0">
                            <span class="w-6 h-6 rounded-lg bg-zinc-200/80 dark:bg-[#252A35] text-zinc-700 dark:text-zinc-300 font-mono-num text-[11px] font-bold flex items-center justify-center shrink-0">
                              ${idx + 1}
                            </span>
                            <div class="min-w-0">
                              <p class="text-xs sm:text-sm font-semibold text-zinc-950 dark:text-white truncate">${esc(it.name)}</p>
                              <p class="text-[11px] text-zinc-500 dark:text-zinc-400">Qty: ${esc(it.qty || 'As needed')}</p>
                            </div>
                          </div>

                          <a
                            href="${esc(cleanUrl)}"
                            target="_blank"
                            rel="noopener noreferrer"
                            class="min-h-[38px] px-3.5 py-2 rounded-xl bg-[#E11D48] hover:bg-[#BE123C] text-white text-xs font-bold inline-flex items-center gap-1.5 shrink-0 shadow-sm transition-colors whitespace-nowrap"
                            title="Purchase ${esc(it.name)} online"
                          >
                            ${icon('shoppingBag', 'w-3.5 h-3.5')}
                            <span>Purchase</span>
                            ${icon('externalLink', 'w-3 h-3 opacity-85')}
                          </a>
                        </div>
                      `;
                    })
                    .join('')}
                </div>
              `
                  : `
                <div class="p-4 rounded-2xl border border-dashed border-zinc-300 dark:border-[#2B303C] text-center text-xs text-zinc-500 dark:text-zinc-400">
                  No separate grocery ingredients listed for this serving.
                </div>
              `
              }
            </div>
          `
          }
        </div>

        <!-- Sticky Footer: Meal Slot + Synced Date Picker + Add to My Log -->
        <div class="px-5 py-3.5 border-t border-zinc-200 dark:border-[#232730] bg-zinc-50 dark:bg-[#161920] flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
          <div class="flex flex-wrap items-center gap-2">
            <label for="recipe-modal-slot" class="sr-only">Meal Slot</label>
            <select
              id="recipe-modal-slot"
              aria-label="Meal Slot"
              class="min-h-[40px] px-3 py-2 rounded-xl bg-white dark:bg-[#1F232C] border border-zinc-200 dark:border-[#2E3340] text-xs font-semibold text-zinc-950 dark:text-white focus:outline-none focus:border-[#B8F527] cursor-pointer"
            >
              ${['Breakfast', 'Lunch', 'Snack', 'Dinner']
                .map(
                  (slot) =>
                    `<option value="${slot}" ${modal.mealSlot === slot ? 'selected' : ''}>${slot}</option>`
                )
                .join('')}
            </select>

            <button
              type="button"
              data-meal-date-trigger="${esc(scopeKey)}"
              data-meal-date-title="${esc(recipe.name)}"
              data-selected-date="${esc(activeDateISO)}"
              aria-label="Choose log date (${esc(dateShort)})"
              title="Logging to ${esc(formatReadableDate(activeDateISO))}"
              class="min-h-[40px] px-3 py-2 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                isCustomDate
                  ? 'border-[#658C0A] dark:border-[#B8F527] bg-[#B8F527]/15 text-[#4D7C0F] dark:text-[#B8F527] font-bold'
                  : 'border-zinc-200 dark:border-[#2E3441] bg-white dark:bg-[#1F232C] text-zinc-800 dark:text-zinc-200 hover:border-[#B8F527]'
              }"
            >
              ${icon('calendar', 'w-3.5 h-3.5 shrink-0')}
              <span class="font-mono-num">${esc(dateShort)}</span>
            </button>

            ${
              isCustomDate
                ? `
              <button
                type="button"
                data-action="reset-recipe-modal-date"
                class="min-h-[36px] px-2.5 py-1.5 rounded-lg text-[11px] font-semibold text-zinc-600 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-[#B8F527] transition-colors cursor-pointer whitespace-nowrap"
              >
                Reset to Today
              </button>
            `
                : ''
            }
          </div>

          <button
            type="button"
            data-action="log-recipe-modal"
            class="min-h-[42px] py-2.5 px-5 rounded-full bg-[#B8F527] hover:bg-[#A8E51B] text-zinc-950 text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 shadow-sm transition-colors cursor-pointer whitespace-nowrap"
          >
            ${icon('plus', 'w-4 h-4')}
            <span>Add to My Log (${recipe.calories || 0} kcal)</span>
          </button>
        </div>
      </div>
    </div>
  `;
}

export function bindRecipeItemsModalEvents(root) {
  const modal = store.getUI()?.recipeModal;
  if (!modal?.open) return;

  root.querySelector('[data-action="close-recipe-modal"]')?.addEventListener('click', () => {
    closeRecipeItemsModal();
  });

  root.querySelector('#recipe-items-backdrop')?.addEventListener('click', (e) => {
    if (e.target.id === 'recipe-items-backdrop') {
      closeRecipeItemsModal();
    }
  });

  root.querySelector('#recipe-modal-slot')?.addEventListener('change', (e) => {
    const cur = store.getUI().recipeModal;
    if (!cur) return;
    store.setUI({
      recipeModal: {
        ...cur,
        mealSlot: e.target.value,
      },
    });
  });

  root.querySelector('[data-action="reset-recipe-modal-date"]')?.addEventListener('click', () => {
    const cur = store.getUI().recipeModal;
    if (!cur) return;
    const scopeKey = cur.dateScopeKey || `modal:${cur.recipe?.id || cur.recipe?.name || 'dish'}`;
    setSelectedMealDate(scopeKey, getRealTodayISO());
  });

  root.querySelector('[data-action="log-recipe-modal"]')?.addEventListener('click', async () => {
    const cur = store.getUI().recipeModal;
    const recipe = cur?.recipe;
    if (!recipe) return;

    if (!store.getState().isAuthenticated) {
      store.demoSignIn();
    }

    const mealType = cur.mealSlot || recipe.mealType || 'Lunch';
    const scopeKey = cur.dateScopeKey || `modal:${recipe.id || recipe.name || 'dish'}`;
    const targetDateISO = normalizeLogDateISO(cur.dateISO || getSelectedMealDate(scopeKey));

    const saved = await store.addFoodLog({
      name: recipe.name,
      mealType,
      dateISO: targetDateISO,
      calories: recipe.calories,
      proteinG: recipe.proteinG,
      carbsG: recipe.carbsG,
      fatG: recipe.fatG,
      fiberG: recipe.fiberG || 0,
      portion: recipe.portion || '1 serving',
      image: recipe.image,
      confidence: 96,
      allergens: recipe.allergens || [],
      source: 'Smart Recipe RAG',
    });

    if (saved) {
      closeRecipeItemsModal();
      showToast(
        formatLoggedToast({
          name: recipe.name,
          mealType,
          dateISO: targetDateISO,
        })
      );
    }
  });
}
