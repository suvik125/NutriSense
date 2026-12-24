// src/views/scannerView.js
import { icon, renderFoodImage } from '../components/icons.js';
import { store } from '../state/store.js';
import { ANALYZER_PRESETS } from '../data/catalog.js';
import {
  getAllSelectableFoodProfiles,
  resolveNutritionFromKey,
} from '../data/yoloFoodCatalog.js';
import {
  BOX_PALETTE,
  analyzeFoodWithGeminiVision,
  openCameraCaptureModal,
} from '../services/geminiVisionScanner.js';
import { findAllergyConflicts } from '../utils/nutrition.js';
import {
  MEAL_SLOT_ORDER,
  MEAL_SLOT_SHARES,
  buildVisionProfileContext,
  extractBaseWeightG,
  normalizeMealSlot,
  recommendMealPortions,
} from '../utils/portionAdvisor.js';
import { showToast } from '../components/toast.js';
import {
  RAG_FOOD_ITEMS,
  matchDetectedFoodToRagKb,
  searchRagFoodItems,
} from '../data/ragFoodRecipeKb.js';
import {
  getPrioritizedMenusForFood,
  resolveMealForRecipeModal,
} from '../services/foodPriorityEngine.js';
import { openPurchaseModal, openRecipeModal } from '../components/recipeItemsModal.js';
import { getSelectedMealDate, renderMealActionStrip } from '../components/mealActionStrip.js';
import { formatLoggedToast, formatShortDateLabel } from '../utils/mealDateUtils.js';
import {
  bindSmartFoodMenuEvents,
  renderPrioritizedMenuCards,
  renderPriorityFilterBar,
} from '../components/smartFoodMenuWidget.js';
import {
  buildScannerNutritionRings,
  renderScannerRingGaugeHTML,
} from '../utils/scannerRings.js';

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

let scannerModalBodyLocked = false;
let scannerModalGlobalListenersBound = false;

function syncScannerModalBodyLock(shouldLock) {
  if (typeof document === 'undefined' || !document.body) return;
  if (shouldLock && !scannerModalBodyLocked) {
    document.body.style.overflow = 'hidden';
    scannerModalBodyLocked = true;
  } else if (!shouldLock && scannerModalBodyLocked) {
    document.body.style.overflow = '';
    scannerModalBodyLocked = false;
  }
}

function isAnyScannerModalOpen(state = store.getState(), ui = store.getUI()) {
  if (state?.activeView !== 'scanner') return false;
  const s = ui?.scannerState;
  if (!s) return false;
  const portionOpen = Boolean(s.portionModalOpen) && !s.isScanning && !s.awaitingConfirmation;
  const menusOpen = Boolean(s.personalizedMenusModalOpen);
  return portionOpen || menusOpen;
}

function setPortionModalOpen(isOpen) {
  const current = store.getUI().scannerState;
  const nextOpen = Boolean(isOpen);
  const nextState = {
    ...current,
    portionModalOpen: nextOpen,
    ...(nextOpen ? { personalizedMenusModalOpen: false } : {}),
  };
  syncScannerModalBodyLock(nextOpen || Boolean(nextState.personalizedMenusModalOpen));
  store.setUI({ scannerState: nextState });
}

function setPersonalizedMenusModalOpen(isOpen) {
  const current = store.getUI().scannerState;
  const nextOpen = Boolean(isOpen);
  const nextState = {
    ...current,
    personalizedMenusModalOpen: nextOpen,
    ...(nextOpen ? { portionModalOpen: false } : {}),
  };
  syncScannerModalBodyLock(nextOpen || Boolean(nextState.portionModalOpen));
  store.setUI({ scannerState: nextState });
}

function ensureScannerModalGlobalListeners() {
  if (scannerModalGlobalListenersBound || typeof window === 'undefined') return;
  scannerModalGlobalListenersBound = true;

  // Capture phase ensures nested Date Picker & Recipe/Purchase modals close first on Escape
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.key !== 'Escape') return;
      if (store.getState().activeView !== 'scanner') return;
      const ui = store.getUI();
      if (ui.mealDatePicker?.open || ui.recipeModal?.open) return;

      if (ui.scannerState?.personalizedMenusModalOpen) {
        e.preventDefault();
        setPersonalizedMenusModalOpen(false);
        return;
      }
      if (ui.scannerState?.portionModalOpen) {
        e.preventDefault();
        setPortionModalOpen(false);
      }
    },
    true
  );

  store.subscribe((nextState, nextUi) => {
    syncScannerModalBodyLock(isAnyScannerModalOpen(nextState, nextUi));
  });
}

function renderPersonalizedMenusModal({
  state,
  scanner,
  baseResult,
  activeRagFood,
  ragFoodLabel,
  plateCandidates,
  safeFocusIdx,
  ragQuickResults,
}) {
  return `
    <div
      id="personalized-menus-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="personalized-menus-modal-title"
      style="backdrop-filter: blur(8px); -webkit-backdrop-filter: blur(8px);"
      class="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-2.5 sm:p-5 overflow-hidden"
    >
      <div
        data-personalized-menus-panel
        class="relative w-full max-w-6xl max-h-[90vh] rounded-3xl bg-white dark:bg-[#131518] border border-zinc-200 dark:border-[#B8FF2C]/40 shadow-[0_24px_80px_rgba(0,0,0,0.68)] flex flex-col overflow-hidden"
      >
        <!-- Sticky Modal Header -->
        <div class="shrink-0 px-4 sm:px-7 py-4 sm:py-5 border-b border-zinc-200 dark:border-[#24272F] bg-white/95 dark:bg-[#131518]/95 backdrop-blur-md space-y-3.5">
          <div class="flex flex-wrap items-center justify-between gap-2.5">
            <div class="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-action="close-personalized-menus-modal"
                aria-label="Back to Scanner"
                class="min-h-[40px] px-3.5 py-2 rounded-full bg-zinc-900 dark:bg-[#1C2127] hover:bg-zinc-800 dark:hover:bg-[#242A33] border border-zinc-700 dark:border-[#B8FF2C]/55 text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                ${icon('chevronLeft', 'w-4 h-4 text-[#B8FF2C]')}
                <span>Back to Scanner</span>
              </button>
              <span class="px-2.5 py-1 rounded-full bg-[#B8F527]/15 border border-[#B8F527]/40 text-[11px] font-bold text-[#587B07] dark:text-[#B8F527]">
                Smart RAG Recipe Priority · 5+ Menus per Food
              </span>
              <span class="hidden sm:inline-flex px-2.5 py-1 rounded-full bg-rose-500/12 border border-rose-500/35 text-[11px] font-semibold text-rose-600 dark:text-rose-300">
                Quick Grocery Links
              </span>
            </div>

            <button
              type="button"
              data-action="close-personalized-menus-modal"
              aria-label="Close personalized menus"
              title="Close (Esc)"
              class="w-10 h-10 rounded-full bg-zinc-100 dark:bg-[#1C2028] hover:bg-zinc-200 dark:hover:bg-[#262B36] border border-zinc-300 dark:border-[#B8FF2C]/55 text-zinc-900 dark:text-white flex items-center justify-center shrink-0 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8FF2C]"
            >
              ${icon('x', 'w-5 h-5')}
            </button>
          </div>

          <div class="flex flex-col lg:flex-row lg:items-end justify-between gap-3">
            <div class="space-y-1 min-w-0">
              <h2
                id="personalized-menus-modal-title"
                class="font-display text-xl sm:text-3xl font-bold text-zinc-950 dark:text-white leading-tight"
              >
                Personalized Menus for <span class="text-[#587B07] dark:text-[#B8F527]">${esc(ragFoodLabel)}</span>
              </h2>
              <p class="text-xs sm:text-sm text-zinc-600 dark:text-zinc-400 max-w-3xl">
                Ranked dynamically around your <strong>Allergy Triggers, Pressure (BP), Diabetic, Asthma, and GYM</strong> preferences. Pick any recipe to log directly, view cooking steps &amp; grocery items, or load macros into the Scanner calculator.
              </p>
            </div>

            <!-- Quick Search / Switch Any of 105+ Foods in Scanner -->
            <div class="w-full lg:w-80 shrink-0">
              <label for="scanner-rag-search" class="block text-[11px] font-semibold text-zinc-500 dark:text-zinc-400 mb-1">
                Search any of 105+ Bangladeshi foods:
              </label>
              <div class="relative">
                <span class="absolute left-3.5 top-2.5 text-zinc-400 pointer-events-none">${icon('search', 'w-4 h-4')}</span>
                <input
                  id="scanner-rag-search"
                  type="text"
                  autocomplete="off"
                  value="${esc(scanner.ragQuery || '')}"
                  placeholder="e.g. egg, korola, kochur loti, hilsha, kalo bhuna..."
                  class="w-full pl-9 pr-3.5 py-2.5 rounded-xl bg-zinc-50 dark:bg-[#1A1D24] border border-zinc-200 dark:border-[#2C313D] text-xs font-medium text-zinc-950 dark:text-white focus:outline-none focus:border-[#B8F527]"
                />
              </div>
            </div>
          </div>
        </div>

        <!-- Smooth Scrollable Content Body -->
        <div class="flex-1 min-h-0 overflow-y-auto px-4 sm:px-7 py-5 space-y-5">
          ${
            plateCandidates.length > 1
              ? `
            <!-- Multi-Item Scanned Plate Switcher -->
            <div class="flex flex-wrap items-center gap-2">
              <span class="text-xs font-semibold text-zinc-500 dark:text-zinc-400">Detected on your plate:</span>
              ${plateCandidates
                .map((it, idx) => {
                  const isSelected = !scanner.ragSelectedFoodId && safeFocusIdx === idx;
                  return `
                    <button
                      type="button"
                      data-scan-focus-item="${idx}"
                      class="px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-[#B8F527] text-zinc-950 border-[#B8F527]'
                          : 'bg-zinc-50 dark:bg-[#1B1E26] text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-[#2B303C] hover:border-[#B8F527]'
                      }"
                    >${esc(it.name)}</button>
                  `;
                })
                .join('')}
            </div>
          `
              : ''
          }

          <!-- Quick Food Chips (105+ KB Quick Switcher) -->
          <div class="flex items-center gap-2 overflow-x-auto pb-1">
            ${ragQuickResults
              .map((food) => {
                const active = activeRagFood?.id === food.id;
                return `
                  <button
                    type="button"
                    data-scan-rag-food="${esc(food.id)}"
                    class="px-3.5 py-2 rounded-full text-xs font-semibold border whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                      active
                        ? 'bg-zinc-950 text-[#B8F527] border-[#B8F527] dark:bg-[#B8F527] dark:text-zinc-950'
                        : 'bg-zinc-50 dark:bg-[#191C23] text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-[#292E3A] hover:border-[#B8F527]'
                    }"
                  >${esc(food.shortEn || food.name)}</button>
                `;
              })
              .join('')}
          </div>

          <!-- 5-Pillar Smart Priority Filter Bar -->
          ${renderPriorityFilterBar(state.profile, {
            prefix: 'scan-rag',
            allergyDrawerOpen: Boolean(scanner.allergyDrawerOpen),
          })}

          <!-- 5+ Priority-Ranked Menu Cards -->
          ${renderPrioritizedMenuCards(activeRagFood, state.profile, {
            prefix: 'scan-rag',
            selectedMealSlot: scanner.selectedMealType || baseResult.mealType || 'Lunch',
            contextMode: 'scanner',
          })}
        </div>
      </div>
    </div>
  `;
}

function renderPortionRecommendationModal({ step2Advisor, activeMealSlot }) {
  return `
    <div
      id="portion-advisor-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="portion-modal-title"
      class="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-center justify-center p-3 sm:p-6 overflow-y-auto"
    >
      <div
        data-portion-modal-panel
        class="relative w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-3xl bg-white dark:bg-[#13161B] border border-zinc-200 dark:border-[#B8FF2C]/45 shadow-[0_24px_80px_rgba(0,0,0,0.65)] p-5 sm:p-8 space-y-6"
      >
        <!-- Highlighted Circular Close (×) Button strictly at TOP-LEFT corner -->
        <button
          type="button"
          data-action="close-portion-modal"
          aria-label="Close portion recommendation"
          title="Close (Esc)"
          style="position: absolute; top: 14px; left: 14px; z-index: 20; width: 40px; height: 40px;"
          class="rounded-full bg-zinc-950/90 hover:bg-zinc-900 border-2 border-[#B8FF2C] text-white flex items-center justify-center shadow-[0_0_16px_rgba(184,255,44,0.35)] hover:scale-105 transition-transform cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8FF2C]"
        >
          ${icon('x', 'w-5 h-5')}
        </button>

        <!-- Modal Header (padded away from top-left close button) -->
        <div class="pl-12 sm:pl-14 pr-1 pt-0.5 flex flex-wrap items-start justify-between gap-3">
          <div class="flex items-center gap-2.5 min-w-0">
            <span class="w-9 h-9 rounded-xl bg-[#B8FF2C]/15 text-[#587B07] dark:text-[#B8FF2C] flex items-center justify-center shrink-0">
              ${icon('heartPulse', 'w-5 h-5')}
            </span>
            <h2
              id="portion-modal-title"
              class="font-display text-xl sm:text-2xl font-bold text-zinc-950 dark:text-white leading-tight"
            >
              Personalized Portion Recommendation
            </h2>
          </div>
          <button
            type="button"
            data-action="portion-modal-edit-profile"
            class="text-sm font-semibold text-[#587B07] dark:text-[#B8FF2C] hover:underline underline-offset-4 cursor-pointer shrink-0 pt-1"
          >
            Edit Profile &amp; Conditions
          </button>
        </div>

        <!-- Live Interactive Meal Slot Buttons -->
        <div class="flex flex-wrap items-center gap-2">
          ${MEAL_SLOT_ORDER.map((slot) => {
            const pct = Math.round((MEAL_SLOT_SHARES[slot] || 0.25) * 100);
            const isSlotActive = activeMealSlot === slot;
            return `
              <button
                type="button"
                data-advisor-slot="${slot}"
                class="px-4 py-2 rounded-full text-sm sm:text-base font-semibold transition-colors cursor-pointer ${
                  isSlotActive
                    ? 'bg-[#B8FF2C] text-zinc-950 shadow-sm'
                    : 'bg-zinc-100 dark:bg-[#222630] text-zinc-700 dark:text-zinc-200 hover:text-zinc-950 dark:hover:text-white border border-zinc-200 dark:border-[#303644]'
                }"
              >${slot} (${pct}%)</button>
            `;
          }).join('')}
        </div>

        <!-- Clear Daily Calorie Math Line -->
        <div class="p-4 sm:p-5 rounded-2xl bg-zinc-50 dark:bg-[#191D25] border border-zinc-200 dark:border-[#2A303D]">
          <p class="text-base sm:text-lg font-medium text-zinc-800 dark:text-zinc-100 leading-relaxed">
            ${esc(step2Advisor.headlineNote)}
          </p>
        </div>

        <!-- Biometric & Goal Chips -->
        <div class="flex flex-wrap items-center gap-2">
          ${step2Advisor.profileTags
            .map(
              (tag) =>
                `<span class="px-3 py-1.5 rounded-xl bg-zinc-100 dark:bg-[#222731] border border-zinc-200/80 dark:border-[#2F3543] text-sm font-semibold text-zinc-800 dark:text-zinc-200">${esc(tag)}</span>`
            )
            .join('')}
        </div>

        <!-- Highlighted Dish Comparison Cards -->
        <div class="space-y-3.5">
          ${step2Advisor.items
            .map(
              (adv) => `
            <div class="p-4 sm:p-5 rounded-2xl border space-y-3 ${
              adv.severity === 'danger'
                ? 'bg-red-500/10 border-red-500/45 text-red-800 dark:text-red-200'
                : adv.severity === 'caution'
                  ? 'bg-amber-500/10 border-amber-500/45 text-amber-900 dark:text-amber-100'
                  : 'bg-zinc-50 dark:bg-[#161B18] border-zinc-200 dark:border-[#B8FF2C]/30 text-zinc-800 dark:text-zinc-100'
            }">
              <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <h3 class="font-display text-lg sm:text-xl font-bold text-zinc-950 dark:text-white leading-snug">
                  ${esc(adv.name)}
                </h3>
                <span class="font-mono-num text-base sm:text-lg">
                  Current ~${adv.currentWeightG}g →
                  <strong class="${adv.recommendedWeightG === 0 ? 'text-red-500' : 'text-[#587B07] dark:text-[#B8FF2C]'}">
                    ${adv.recommendedWeightG === 0 ? '0g (Avoid)' : `Better: ~${adv.recommendedWeightG}g (${adv.recommendedNutrition.calories} kcal)`}
                  </strong>
                </span>
              </div>

              ${
                adv.recommendedWeightG > 0
                  ? `<p class="text-base font-mono-num font-semibold text-zinc-700 dark:text-zinc-200">
                      Recommended macros: P ${adv.recommendedNutrition.proteinG}g · C ${adv.recommendedNutrition.carbsG}g · F ${adv.recommendedNutrition.fatG}g
                    </p>`
                  : ''
              }

              <p class="text-base leading-relaxed text-zinc-700 dark:text-zinc-200">
                ${esc(adv.primaryReason)}
              </p>

              ${
                adv.warnings.length > 0 && adv.warnings[0] !== adv.primaryReason
                  ? `<p class="text-base font-semibold leading-relaxed">⚠ ${esc(adv.warnings[0])}</p>`
                  : ''
              }

              ${
                adv.swap
                  ? `
                <div class="pt-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-t border-zinc-200/80 dark:border-[#2A313E]">
                  <span class="text-sm sm:text-base leading-snug">
                    Healthy swap: <strong>${esc(adv.swap.name)}</strong> (~${adv.swap.recommendedWeightG}g · ${adv.swap.calories} kcal) — ${esc(adv.swap.reason)}
                  </span>
                  <button
                    type="button"
                    data-step2-load-swap="${esc(adv.swap.key)}"
                    data-swap-grams="${adv.swap.recommendedWeightG}"
                    class="px-4 py-2.5 rounded-full bg-zinc-900 dark:bg-white text-white dark:text-zinc-950 text-sm font-bold shrink-0 cursor-pointer"
                  >Load Healthy Swap</button>
                </div>
              `
                  : ''
              }
            </div>
          `
            )
            .join('')}
        </div>

        ${
          step2Advisor.underTargetTip
            ? `<p class="text-sm sm:text-base text-zinc-600 dark:text-zinc-300 italic leading-relaxed">${esc(step2Advisor.underTargetTip)}</p>`
            : ''
        }

        <!-- Bottom Summary + Large Apply CTA -->
        ${
          step2Advisor.recommendedTotals.weightG > 0
            ? `
          <div class="pt-4 border-t border-zinc-200 dark:border-[#2A303C] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div class="text-base sm:text-lg text-zinc-800 dark:text-zinc-200">
              Recommended Meal Total:
              <strong class="font-mono-num text-zinc-950 dark:text-[#B8FF2C] block sm:inline mt-0.5 sm:mt-0 sm:ml-1">
                ~${step2Advisor.recommendedTotals.weightG}g · ${step2Advisor.recommendedTotals.calories} kcal
              </strong>
            </div>
            <button
              type="button"
              data-action="apply-step2-recommended"
              class="px-6 py-3.5 rounded-full bg-[#B8FF2C] hover:bg-[#A8E51B] text-zinc-950 text-base font-bold transition-colors shadow-md cursor-pointer whitespace-nowrap"
            >Use Recommended Portion (~${step2Advisor.recommendedTotals.weightG}g)</button>
          </div>
        `
            : ''
        }
      </div>
    </div>
  `;
}

function getSafeMultiplier(rawMult, fallback = 1) {
  const num = Number(rawMult);
  return Number.isFinite(num) && num >= 0 ? num : fallback;
}

function summarizeSelectedItems(items = [], fallbackName = 'Analyzed Meal') {
  const active = items.filter((item) => item.selected !== false && getSafeMultiplier(item.portionMultiplier, 1) > 0);
  const totals = active.reduce(
    (acc, item) => {
      const mult = getSafeMultiplier(item.portionMultiplier, 1);
      const baseG = extractBaseWeightG(item);
      acc.weightG += Math.round(baseG * mult);
      acc.calories += Math.round((Number(item.calories) || 0) * mult);
      acc.proteinG += Math.round((Number(item.proteinG) || 0) * mult);
      acc.carbsG += Math.round((Number(item.carbsG) || 0) * mult);
      acc.fatG += Math.round((Number(item.fatG) || 0) * mult);
      acc.fiberG += Math.round((Number(item.fiberG) || 0) * mult);
      acc.sodiumMg += Math.round((Number(item.sodiumMg) || 0) * mult);
      acc.ironMg += (Number(item.ironMg) || 0) * mult;
      (item.allergens || []).forEach((a) => acc.allergenSet.add(a));
      (item.ingredients || []).forEach((ing) => acc.ingredientSet.add(ing));
      acc.confidenceSum += Number(item.confidence) || 90;
      return acc;
    },
    {
      weightG: 0,
      calories: 0,
      proteinG: 0,
      carbsG: 0,
      fatG: 0,
      fiberG: 0,
      sodiumMg: 0,
      ironMg: 0,
      allergenSet: new Set(),
      ingredientSet: new Set(),
      confidenceSum: 0,
    }
  );

  const avgConfidence =
    active.length > 0 ? Math.round(totals.confidenceSum / active.length) : 90;

  const combinedName =
    active.length === 1
      ? active[0].name
      : active.length === 2
        ? `${active[0].name} & ${active[1].name}`
        : active.length > 2
          ? `${active[0].name}, ${active[1].name} + ${active.length - 2} more`
          : fallbackName;

  const firstMult = active[0] ? getSafeMultiplier(active[0].portionMultiplier, 1) : 1;
  const combinedPortion =
    active.length === 1
      ? firstMult !== 1
        ? `~${totals.weightG}g (${firstMult}x of ${active[0].portion})`
        : active[0].portion
      : `${active.length} items (~${totals.weightG}g total)`;

  return {
    name: combinedName,
    portion: combinedPortion,
    estimatedWeightG: totals.weightG,
    calories: totals.calories,
    proteinG: totals.proteinG,
    carbsG: totals.carbsG,
    fatG: totals.fatG,
    fiberG: totals.fiberG,
    sodiumMg: totals.sodiumMg,
    ironMg: Math.round(totals.ironMg * 10) / 10,
    confidence: avgConfidence,
    allergens: Array.from(totals.allergenSet),
    ingredients: Array.from(totals.ingredientSet).slice(0, 8),
    items: active,
  };
}

function renderBoundingBoxes(items = []) {
  const visible = (items || []).filter((item) => item.selected !== false && item.box);
  if (visible.length === 0) return '';

  return visible
    .map((item, idx) => {
      const b = item.box;
      const left = Math.round(b.x1 * 100);
      const top = Math.round(b.y1 * 100);
      const width = Math.max(10, Math.round((b.x2 - b.x1) * 100));
      const height = Math.max(10, Math.round((b.y2 - b.y1) * 100));
      const color = item.color || BOX_PALETTE[idx % BOX_PALETTE.length];
      const shortName = item.name.length > 26 ? `${item.name.slice(0, 25)}…` : item.name;

      return `
        <div
          class="absolute pointer-events-none transition-all duration-300 z-10"
          style="left:${left}%; top:${top}%; width:${width}%; height:${height}%; border: 2px solid ${color}; border-radius: 12px; box-shadow: 0 0 12px ${color}40;"
        >
          <span
            class="absolute -top-6 left-0 px-2 py-0.5 rounded-md text-[10px] font-bold whitespace-nowrap shadow"
            style="background:${color}; color:#090A0C;"
          >
            ${esc(shortName)} (${Math.round(item.confidence || 90)}%)
          </span>
        </div>
      `;
    })
    .join('');
}

export function renderScannerView(state, ui) {
  const scanner = ui.scannerState;
  const activePreset =
    ANALYZER_PRESETS.find((p) => p.id === scanner.selectedPresetId) || ANALYZER_PRESETS[0];

  const baseResult = scanner.result || activePreset;
  const previewSrc = scanner.customUpload?.dataUrl || activePreset.image;
  const mult = scanner.portionMultiplier || 1;
  const summary = scanner.detectionSummary;
  const detectedItems = Array.isArray(summary?.items) ? summary.items : [];
  const confirmedItems = Array.isArray(baseResult.items) ? baseResult.items : [];

  const estCalories = Math.round((baseResult.calories || 0) * mult);
  const estProtein = Math.round((baseResult.proteinG || 0) * mult);
  const estCarbs = Math.round((baseResult.carbsG || 0) * mult);
  const estFat = Math.round((baseResult.fatG || 0) * mult);
  const estFiber = Math.round((baseResult.fiberG || 0) * mult);
  const estSodium = Math.round((baseResult.sodiumMg || 380) * mult);
  const estIron = Math.round((baseResult.ironMg || 2.0) * mult * 10) / 10;

  const conflicts = findAllergyConflicts(baseResult.allergens || [], state.profile.allergies);
  const allSelectableFoods = getAllSelectableFoodProfiles();
  const step1Totals = summarizeSelectedItems(detectedItems, summary?.mealSummaryName);

  const activeMealSlot = normalizeMealSlot(
    scanner.selectedMealType || summary?.suggestedMealType || baseResult.mealType || 'Lunch'
  );

  // Compute Personalized Portion Advisor for Step 1 (multi-item scan confirmation)
  const step1ActiveForAdvisor = detectedItems.filter((it) => it.selected !== false);
  const step1Advisor = recommendMealPortions({
    items: step1ActiveForAdvisor,
    mealSlot: activeMealSlot,
    state,
  });
  const step1AdviceMap = new Map(step1Advisor.items.map((it) => [it.uid, it]));

  // Compute Personalized Portion Advisor for Step 2 (confirmed plate or preset/menu)
  const step2SourceItems =
    confirmedItems.length > 0
      ? confirmedItems.map((it, idx) => ({
          ...it,
          uid: it.uid || `confirmed-${idx}`,
          portionMultiplier: getSafeMultiplier(it.portionMultiplier, 1) * mult,
        }))
      : [
          {
            ...baseResult,
            uid: baseResult.id || 'single-scanner-meal',
            portionMultiplier: mult,
          },
        ];
  const step2Advisor = recommendMealPortions({
    items: step2SourceItems,
    mealSlot: activeMealSlot,
    state,
  });

  // Circular percentage rings computed dynamically from user's synced daily targets
  const { caloriesRing, macroRings } = buildScannerNutritionRings({
    calories: estCalories,
    proteinG: estProtein,
    carbsG: estCarbs,
    fatG: estFat,
    targets: state.nutritionTargets || {},
  });
  const detectedIngredientsText = (baseResult.ingredients || []).slice(0, 4).join(', ');
  const isPortionModalOpen =
    !scanner.isScanning && !scanner.awaitingConfirmation && Boolean(scanner.portionModalOpen);

  // Resolve active RAG Food item for 5+ Priority Menu Suggestions
  const plateCandidates =
    confirmedItems.length > 0
      ? confirmedItems
      : detectedItems.filter((it) => it.selected !== false);
  const safeFocusIdx =
    plateCandidates.length > 0
      ? Math.min(scanner.ragFocusItemIdx || 0, plateCandidates.length - 1)
      : 0;
  const focusedScannedItem = plateCandidates[safeFocusIdx] || baseResult;

  const activeRagFood = scanner.ragSelectedFoodId
    ? RAG_FOOD_ITEMS.find((f) => f.id === scanner.ragSelectedFoodId) ||
      matchDetectedFoodToRagKb(focusedScannedItem?.name, focusedScannedItem?.allergens, focusedScannedItem)
    : matchDetectedFoodToRagKb(focusedScannedItem?.name, focusedScannedItem?.allergens, focusedScannedItem);

  const ragQuickResults = scanner.ragQuery
    ? searchRagFoodItems(scanner.ragQuery, 'all', 12)
    : [
        'egg_curry',
        'korola_bhaji',
        'dharosh_bhaji',
        'kochur_loti',
        'lal_shak',
        'palong_shak',
        'shorshe_hilsha',
        'rui_fish_curry',
        'chingri_malaikari',
        'kalo_bhuna',
        'murgi_bhuna',
        'tok_doi',
      ]
        .map((id) => RAG_FOOD_ITEMS.find((f) => f.id === id))
        .filter(Boolean);

  const rankedRagMenus = activeRagFood
    ? getPrioritizedMenusForFood(activeRagFood, state.profile)
    : [];
  const ragMenuCount = rankedRagMenus.length;
  const topPriorityPick =
    rankedRagMenus.find((m) => !m.hasAllergyConflict) || rankedRagMenus[0] || null;
  const ragFoodLabel =
    activeRagFood?.shortEn || activeRagFood?.name || baseResult.name || 'Detected Food';
  const isPersonalizedMenusModalOpen = Boolean(scanner.personalizedMenusModalOpen);

  const plateBreakdownItems =
    confirmedItems.length > 0
      ? confirmedItems
      : [
          {
            ...baseResult,
            portionMultiplier: 1,
            color: BOX_PALETTE[0],
          },
        ];

  return `
    <div class="space-y-6">
      <div class="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <div class="flex flex-wrap items-center gap-2">
            <span class="px-2.5 py-1 rounded-full bg-[#B8F527]/15 border border-[#B8F527]/40 text-xs font-semibold text-[#658C0A] dark:text-[#B8F527] inline-flex items-center gap-1.5">
              ${icon('sparkles', 'w-3.5 h-3.5')}
              <span>Gemini 3.5 Flash Lite Vision</span>
            </span>
            <span class="px-2.5 py-1 rounded-full bg-sky-500/15 border border-sky-500/40 text-xs font-semibold text-sky-600 dark:text-sky-400">
              Multi-Item Plate Detection · Bangladeshi &amp; Global Foods
            </span>
          </div>
          <h1 class="font-display text-3xl sm:text-4xl font-bold text-zinc-950 dark:text-white mt-2">
            AI Food Photo Scanner
          </h1>
          <p class="text-sm text-zinc-600 dark:text-zinc-400 mt-1 max-w-3xl">
            Snap a photo directly with your camera or upload an image. Gemini 3.5 Flash Lite detects single dishes or full multi-item plates, estimates portions, and checks allergen conflicts.
          </p>
        </div>
        <span class="text-xs font-medium text-zinc-500 dark:text-zinc-400 shrink-0">Multimodal AI Vision · Verify allergens</span>
      </div>

      <!-- 3-Column Desktop Dashboard (1-col Mobile, 2-col Tablet, 3-col >= 1150px Desktop) -->
      <div id="scanner-dashboard-grid" class="scanner-3col-grid">
        <!-- COLUMN 1 (Far Left): STRICTLY FIXED NATURAL HEIGHT — Viewfinder, Controls, Presets & Compact Launcher -->
        <div
          id="scanner-col-left"
          class="self-start rounded-3xl bg-white dark:bg-[#131518] border border-zinc-200 dark:border-[#24272F] p-4 sm:p-5 flex flex-col gap-4"
        >
          <!-- Camera / Photo Viewfinder Frame (Fixed Clean Size — Never Stretches) -->
          <div
            id="scanner-dropzone"
            class="relative w-full h-[250px] sm:h-[300px] xl:h-[310px] rounded-2xl overflow-hidden bg-zinc-900 border border-zinc-800 group shrink-0"
          >
            ${renderFoodImage(previewSrc, baseResult.name || 'Food photo', 'w-full h-full object-cover')}
            <div class="absolute inset-0 bg-black/15 pointer-events-none"></div>

            <!-- Multi-Item Bounding Boxes Overlay -->
            ${!scanner.isScanning && detectedItems.length > 0 ? renderBoundingBoxes(detectedItems) : ''}

            <!-- Neon Lime Corner Brackets -->
            <div class="absolute inset-4 pointer-events-none">
              <span class="absolute top-0 left-0 w-7 h-7 border-t-[3px] border-l-[3px] border-[#B8FF2C] rounded-tl-lg"></span>
              <span class="absolute top-0 right-0 w-7 h-7 border-t-[3px] border-r-[3px] border-[#B8FF2C] rounded-tr-lg"></span>
              <span class="absolute bottom-0 left-0 w-7 h-7 border-b-[3px] border-l-[3px] border-[#B8FF2C] rounded-bl-lg"></span>
              <span class="absolute bottom-0 right-0 w-7 h-7 border-b-[3px] border-r-[3px] border-[#B8FF2C] rounded-br-lg"></span>
            </div>

            ${
              scanner.isScanning
                ? `
              <div class="absolute inset-0 bg-black/65 backdrop-blur-[2px] flex flex-col items-center justify-center gap-3 z-20 px-4">
                <div class="absolute inset-x-6 top-6 bottom-6 overflow-hidden pointer-events-none">
                  <div class="h-0.5 w-full bg-[#B8FF2C] shadow-[0_0_16px_#B8FF2C] scan-beam"></div>
                </div>
                <span class="px-4 py-2 rounded-full bg-zinc-950/90 border border-[#B8FF2C]/60 text-[#B8FF2C] text-xs font-semibold text-center">
                  Analyzing with Gemini 3.5 Flash Lite Vision...
                </span>
                <span class="text-xs text-zinc-300 text-center">Detecting all food items, portions &amp; allergens</span>
              </div>
            `
                : ''
            }
          </div>

          <!-- Camera, Upload & Analyze Action Buttons -->
          <div class="space-y-2.5">
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                data-action="open-camera"
                ${scanner.isScanning ? 'disabled' : ''}
                class="min-h-[44px] py-2.5 px-3.5 rounded-full bg-[#B8F527] hover:bg-[#A8E51B] disabled:opacity-60 text-zinc-950 text-[13px] font-bold inline-flex items-center justify-center gap-1.5 transition-colors shadow-sm cursor-pointer whitespace-nowrap"
              >
                ${icon('camera', 'w-4 h-4 shrink-0')}
                <span>Take Photo (Camera)</span>
              </button>

              <label
                for="food-file-input"
                class="cursor-pointer min-h-[44px] py-2.5 px-3.5 rounded-full border border-dashed border-zinc-300 dark:border-[#343843] bg-zinc-50 dark:bg-[#191C22] hover:border-[#B8F527] text-[13px] font-semibold text-zinc-800 dark:text-zinc-200 inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
              >
                ${icon('upload', 'w-4 h-4 shrink-0 text-[#658C0A] dark:text-[#B8F527]')}
                <span>Upload / Drop Photo</span>
                <input id="food-file-input" type="file" accept="image/*" class="sr-only" />
              </label>

              <!-- Hidden mobile native camera fallback -->
              <input id="food-camera-fallback-input" type="file" accept="image/*" capture="environment" class="sr-only" />
            </div>

            <button
              type="button"
              data-action="run-scan"
              ${scanner.isScanning ? 'disabled' : ''}
              class="w-full min-h-[44px] py-2.5 px-4 rounded-full border border-zinc-200 dark:border-[#2C3038] bg-zinc-50 dark:bg-[#191C22] hover:border-[#B8F527] disabled:opacity-60 text-zinc-900 dark:text-white text-[13px] font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              ${icon('scan', 'w-4 h-4 shrink-0 text-[#658C0A] dark:text-[#B8F527]')}
              <span>${scanner.isScanning ? 'Analyzing Photo...' : 'Analyze Current Photo with Gemini Vision'}</span>
            </button>
          </div>

          ${
            scanner.error
              ? `
            <div class="p-3.5 rounded-2xl bg-red-500/10 border border-red-500/40 text-xs text-red-600 dark:text-red-400 flex items-start gap-2" role="alert">
              ${icon('alert', 'w-4 h-4 shrink-0 mt-0.5')}
              <span>${esc(scanner.error)}</span>
            </div>
          `
              : ''
          }

          <!-- Sample Bangladeshi Meal Presets (4 Compact Thumbnail Cards) -->
          <div class="pt-3.5 border-t border-zinc-200/80 dark:border-[#24272F] space-y-2.5">
            <p class="text-[13px] font-semibold text-zinc-600 dark:text-zinc-400">Sample Bangladeshi Meal Presets</p>
            <div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
              ${ANALYZER_PRESETS.map((preset) => {
                const selected = !scanner.customUpload && scanner.selectedPresetId === preset.id;
                return `
                  <button
                    type="button"
                    data-preset="${preset.id}"
                    class="text-left rounded-xl overflow-hidden border transition-colors cursor-pointer ${
                      selected
                        ? 'border-[#B8F527] bg-[#B8F527]/10'
                        : 'border-zinc-200 dark:border-[#262932] bg-zinc-50 dark:bg-[#1A1C22] hover:border-zinc-400'
                    }"
                  >
                    <div class="h-14 overflow-hidden">
                      ${renderFoodImage(preset.image, preset.name, 'w-full h-full object-cover')}
                    </div>
                    <div class="p-1.5">
                      <p class="text-xs font-semibold text-zinc-900 dark:text-white truncate">${esc(preset.name)}</p>
                      <p class="text-[11px] font-mono-num text-zinc-500 dark:text-zinc-400">${preset.calories} kcal</p>
                    </div>
                  </button>
                `;
              }).join('')}
            </div>
          </div>

          <!-- Compact Rectangular Personalized Menus Launcher Card (Tight Natural Height — No Vertical Stretch Void) -->
          <button
            type="button"
            id="scanner-personalized-menus-launcher"
            data-action="open-personalized-menus-modal"
            aria-haspopup="dialog"
            class="w-full rounded-2xl p-4 text-left flex flex-col gap-3 border border-[#658C0A]/30 dark:border-[#B8FF2C]/35 hover:border-[#658C0A]/75 dark:hover:border-[#B8FF2C]/80 bg-gradient-to-br from-[#F7FCEB] via-white to-[#EEF9D6] dark:from-[#121A13] dark:via-[#111518] dark:to-[#172215] hover:-translate-y-0.5 hover:shadow-[0_12px_28px_rgba(184,255,44,0.14)] transition-all duration-200 cursor-pointer group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8FF2C]"
          >
            <!-- Top Badge Row -->
            <div class="flex items-center justify-between gap-2 w-full">
              <div class="flex flex-wrap items-center gap-1.5">
                <span class="px-2.5 py-0.5 rounded-full bg-[#B8FF2C]/18 border border-[#658C0A]/30 dark:border-[#B8FF2C]/40 text-xs font-bold text-[#4D6B06] dark:text-[#B8FF2C] inline-flex items-center gap-1">
                  ${icon('sparkles', 'w-3.5 h-3.5')}
                  <span>Smart Recipe Priority</span>
                </span>
                <span class="px-2.5 py-0.5 rounded-full bg-zinc-900/5 dark:bg-white/8 border border-zinc-300/70 dark:border-white/15 text-xs font-semibold text-zinc-700 dark:text-zinc-200">
                  ${ragMenuCount > 0 ? `${ragMenuCount}+` : '5+'} Health-Matched
                </span>
              </div>
              <span
                aria-hidden="true"
                class="w-7 h-7 rounded-full bg-zinc-900/5 dark:bg-[#B8FF2C]/12 border border-zinc-300/70 dark:border-[#B8FF2C]/35 text-[#4D6B06] dark:text-[#B8FF2C] group-hover:bg-[#B8FF2C] group-hover:text-zinc-950 flex items-center justify-center shrink-0 transition-colors"
              >
                ${icon('expand', 'w-3.5 h-3.5')}
              </span>
            </div>

            <!-- Dynamic Food-Synced Title & 1-Line Summary -->
            <div class="space-y-1">
              <h2 class="font-display text-lg font-bold text-zinc-950 dark:text-white leading-snug">
                Personalized Menus for <span class="text-[#567708] dark:text-[#B8FF2C]">${esc(ragFoodLabel)}</span>
              </h2>
              <p class="text-[13px] text-zinc-700 dark:text-zinc-300 leading-snug line-clamp-2">
                Health-ranked recipes for Allergy, BP, Diabetic, Asthma &amp; GYM — with steps &amp; grocery items.
              </p>
            </div>

            <!-- Compact #1 Top Priority Pick Preview -->
            ${
              topPriorityPick
                ? `
              <div class="px-3 py-2 rounded-xl bg-white/85 dark:bg-[#181F1A] border border-zinc-200/80 dark:border-[#B8FF2C]/22 flex items-center gap-2 min-w-0 w-full">
                <span class="px-1.5 py-0.5 rounded-md bg-[#B8FF2C] text-zinc-950 text-[11px] font-mono-num font-extrabold shrink-0">
                  #1
                </span>
                <p class="text-[13px] text-zinc-800 dark:text-zinc-200 truncate">
                  <span class="font-semibold text-[#567708] dark:text-[#B8FF2C]">Top Pick:</span>
                  <span class="font-semibold text-zinc-950 dark:text-white">${esc(topPriorityPick.name)}</span>
                  <span class="font-mono-num text-zinc-500 dark:text-zinc-400"> · ${topPriorityPick.calories} kcal</span>
                </p>
              </div>
            `
                : ''
            }

            <!-- Clear CTA Bar Directly Underneath -->
            <div class="w-full min-h-[44px] py-2.5 px-4 rounded-full bg-[#B8F527] group-hover:bg-[#C6FF47] text-zinc-950 text-[13px] sm:text-sm font-bold inline-flex items-center justify-center gap-2 shadow-[0_6px_18px_rgba(184,255,44,0.2)] transition-colors">
              ${icon('chef', 'w-4 h-4 shrink-0')}
              <span>View All Recipes &amp; Details →</span>
            </div>
          </button>
        </div>

        ${
          scanner.isScanning
            ? `
          <!-- SCANNING SKELETON (Spans Columns 2 & 3 on Desktop) -->
          <div class="scanner-desktop-span-2-3 rounded-3xl bg-white dark:bg-[#131518] border border-zinc-200 dark:border-[#24272F] p-6 space-y-5" aria-busy="true">
            <div class="h-6 w-52 rounded-lg skeleton-shimmer"></div>
            <div class="h-24 w-full rounded-2xl skeleton-shimmer"></div>
            <div class="grid grid-cols-3 gap-3">
              <div class="h-32 rounded-2xl skeleton-shimmer"></div>
              <div class="h-32 rounded-2xl skeleton-shimmer"></div>
              <div class="h-32 rounded-2xl skeleton-shimmer"></div>
            </div>
            <div class="space-y-2.5">
              <div class="h-16 rounded-2xl skeleton-shimmer"></div>
              <div class="h-16 rounded-2xl skeleton-shimmer"></div>
              <div class="h-16 rounded-2xl skeleton-shimmer"></div>
            </div>
          </div>
        `
            : scanner.awaitingConfirmation && summary
              ? `
          <!-- STEP 1: MULTI-ITEM GEMINI VISION CONFIRMATION (Spans Columns 2 & 3 on Desktop) -->
          <div class="scanner-desktop-span-2-3 rounded-3xl bg-white dark:bg-[#131518] border border-zinc-200 dark:border-[#24272F] p-5 sm:p-6 space-y-5">
            <div class="p-4 rounded-2xl bg-[#B8F527]/10 border border-[#B8F527]/40 space-y-1.5">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <span class="text-xs font-bold uppercase tracking-wider text-[#658C0A] dark:text-[#B8F527]">
                  Step 1 · Confirm Detected Items (${step1Totals.items.length}/${detectedItems.length})
                </span>
                <span class="text-xs font-mono-num text-zinc-500 dark:text-zinc-400">
                  ${esc(summary.cuisineType || 'Detected')} · ${esc(summary.containerLabel || 'Plate')}
                </span>
              </div>
              <h2 class="font-display text-xl font-bold text-zinc-950 dark:text-white">
                ${
                  detectedItems.length === 0
                    ? 'No food detected in this photo'
                    : detectedItems.length === 1
                      ? 'Gemini Vision identified 1 food item'
                      : `Gemini Vision detected ${detectedItems.length} items on your plate`
                }
              </h2>
              <p class="text-[13px] text-zinc-600 dark:text-zinc-300">
                ${
                  detectedItems.length === 0
                    ? 'Try taking a clearer photo of your meal, or manually add a dish from the catalog below.'
                    : 'Uncheck anything you did not eat, adjust per-item portions, or add a missed side dish before continuing.'
                }
              </p>
            </div>

            <!-- Personalized Profile & Meal-Slot Portion Advisor Banner (Step 1) -->
            <div class="p-4 rounded-2xl bg-zinc-50 dark:bg-[#171A20] border border-zinc-200 dark:border-[#262A34] space-y-2.5">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div class="flex items-center gap-1.5 text-[13px] font-bold text-zinc-900 dark:text-white">
                  ${icon('heartPulse', 'w-4 h-4 text-[#658C0A] dark:text-[#B8F527]')}
                  <span>Smart Portion Advisor (Profile + Today's Budget)</span>
                </div>
                <button
                  type="button"
                  data-nav="myfoods"
                  class="text-xs font-semibold text-[#658C0A] dark:text-[#B8F527] hover:underline"
                >Edit Profile / Conditions</button>
              </div>
              <div class="flex flex-wrap items-center gap-1.5">
                ${MEAL_SLOT_ORDER.map((slot) => {
                  const pct = Math.round((MEAL_SLOT_SHARES[slot] || 0.25) * 100);
                  const isSlotActive = activeMealSlot === slot;
                  return `
                    <button
                      type="button"
                      data-advisor-slot="${slot}"
                      class="px-3 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                        isSlotActive
                          ? 'bg-[#B8F527] text-zinc-950 shadow-sm'
                          : 'bg-zinc-200/70 dark:bg-[#22262F] text-zinc-600 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white'
                      }"
                    >${slot} (${pct}%)</button>
                  `;
                }).join('')}
              </div>
              <p class="text-[13px] text-zinc-600 dark:text-zinc-300 leading-relaxed">
                ${esc(step1Advisor.headlineNote)}
              </p>
              <div class="flex flex-wrap items-center gap-1.5">
                ${step1Advisor.profileTags
                  .map(
                    (tag) =>
                      `<span class="px-2 py-0.5 rounded-md bg-zinc-200/70 dark:bg-[#232730] text-xs font-semibold text-zinc-700 dark:text-zinc-300">${esc(tag)}</span>`
                  )
                  .join('')}
              </div>
              ${
                step1Advisor.items.length > 0
                  ? `
                <div class="pt-2 flex flex-wrap items-center justify-between gap-2 border-t border-zinc-200/80 dark:border-[#252933]">
                  <span class="text-[13px] text-zinc-600 dark:text-zinc-300">
                    Recommended Total: <strong class="font-mono-num text-zinc-950 dark:text-[#B8F527]">~${step1Advisor.recommendedTotals.weightG}g · ${step1Advisor.recommendedTotals.calories} kcal</strong>
                    <span class="font-mono-num text-zinc-500 dark:text-zinc-400">(P ${step1Advisor.recommendedTotals.proteinG}g · C ${step1Advisor.recommendedTotals.carbsG}g · F ${step1Advisor.recommendedTotals.fatG}g)</span>
                  </span>
                  <button
                    type="button"
                    data-action="apply-step1-recommended"
                    class="px-3.5 py-1.5 rounded-full bg-[#B8F527] hover:bg-[#A8E51B] text-zinc-950 text-xs font-bold transition-colors"
                  >Use All Recommended Grams</button>
                </div>
              `
                  : ''
              }
            </div>
            ${
              detectedItems.length > 0
                ? `
              <div class="space-y-2.5 max-h-[420px] overflow-y-auto scanner-thin-scroll pr-1">
                ${detectedItems
                  .map((item, idx) => {
                    const checked = item.selected !== false;
                    const itemMult = getSafeMultiplier(item.portionMultiplier, 1);
                    const baseG = extractBaseWeightG(item);
                    const currentG = Math.round(baseG * itemMult);
                    const itemKcal = Math.round((item.calories || 0) * itemMult);
                    const itemP = Math.round((item.proteinG || 0) * itemMult);
                    const itemC = Math.round((item.carbsG || 0) * itemMult);
                    const itemF = Math.round((item.fatG || 0) * itemMult);
                    const dotColor = item.color || BOX_PALETTE[idx % BOX_PALETTE.length];
                    const itemAdvice = step1AdviceMap.get(item.uid);
                    const isCustomMult = ![0.5, 1, 1.5, 2].includes(itemMult);

                    return `
                      <div class="p-3.5 rounded-2xl border transition-all space-y-2.5 ${
                        checked
                          ? 'border-[#B8F527]/50 bg-zinc-50 dark:bg-[#191C22]'
                          : 'border-zinc-200 dark:border-[#24272F] bg-zinc-50/40 dark:bg-[#14161A] opacity-55'
                      }">
                        <div class="flex items-start justify-between gap-3">
                          <label class="flex items-start gap-2.5 cursor-pointer flex-1 min-w-0">
                            <input
                              type="checkbox"
                              data-toggle-item="${esc(item.uid)}"
                              ${checked ? 'checked' : ''}
                              class="mt-1 w-4 h-4 accent-[#B8F527] shrink-0"
                            />
                            <div class="min-w-0">
                              <div class="flex flex-wrap items-center gap-1.5">
                                <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${dotColor};"></span>
                                <span class="text-sm font-bold text-zinc-950 dark:text-white leading-snug">${esc(item.name)}</span>
                                <span class="px-1.5 py-0.5 rounded-full text-[11px] font-mono-num font-semibold bg-zinc-200 dark:bg-[#262932] text-zinc-700 dark:text-[#B8F527]">
                                  ${Math.round(item.confidence || 90)}%
                                </span>
                              </div>
                              <p class="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                                Detected: ~${baseG}g (${esc(item.portion)})${itemMult !== 1 ? ` · Selected: <strong class="text-zinc-900 dark:text-white">~${currentG}g</strong>` : ''} · P ${itemP}g · C ${itemC}g · F ${itemF}g
                              </p>
                            </div>
                          </label>
                          <span class="font-mono-num text-sm font-bold text-zinc-950 dark:text-[#B8F527] shrink-0">
                            ${itemKcal} kcal
                          </span>
                        </div>
                        ${
                          checked && itemAdvice
                            ? `
                          <div class="ml-6 p-2.5 rounded-xl border text-xs space-y-1.5 ${
                            itemAdvice.severity === 'danger'
                              ? 'bg-red-500/10 border-red-500/40 text-red-700 dark:text-red-300'
                              : itemAdvice.severity === 'caution'
                                ? 'bg-amber-500/10 border-amber-500/40 text-amber-800 dark:text-amber-200'
                                : 'bg-[#B8F527]/10 border-[#B8F527]/35 text-zinc-800 dark:text-zinc-200'
                          }">
                            <div class="flex flex-wrap items-center justify-between gap-2">
                              <span>
                                ${
                                  itemAdvice.recommendedWeightG === 0
                                    ? `<strong>Recommended for you: 0g (Avoid)</strong>`
                                    : `Better for you: <strong class="font-mono-num text-zinc-950 dark:text-[#B8F527]">~${itemAdvice.recommendedWeightG}g</strong> <span class="font-mono-num opacity-85">(${itemAdvice.recommendedNutrition.calories} kcal · P ${itemAdvice.recommendedNutrition.proteinG}g · C ${itemAdvice.recommendedNutrition.carbsG}g · F ${itemAdvice.recommendedNutrition.fatG}g)</span>`
                                }
                              </span>
                              ${
                                itemAdvice.recommendedWeightG === 0
                                  ? `<button type="button" data-uncheck-risky="${esc(item.uid)}" class="px-2.5 py-1 rounded-md bg-red-500 text-white text-xs font-bold">Exclude Item</button>`
                                  : Math.abs(currentG - itemAdvice.recommendedWeightG) > 5
                                    ? `<button type="button" data-item-mult="${esc(item.uid)}" data-mult-val="${itemAdvice.recommendedMultiplier}" class="px-2.5 py-1 rounded-md bg-[#B8F527] hover:bg-[#A8E51B] text-zinc-950 text-xs font-bold">Use ${itemAdvice.recommendedWeightG}g</button>`
                                    : `<span class="px-2.5 py-0.5 rounded-md bg-[#B8F527]/25 text-[#658C0A] dark:text-[#B8F527] text-xs font-bold">Matched</span>`
                              }
                            </div>
                            <p class="opacity-90 leading-snug">${esc(itemAdvice.primaryReason)}</p>
                            ${
                              itemAdvice.warnings.length > 0 &&
                              itemAdvice.warnings[0] !== itemAdvice.primaryReason
                                ? `<p class="font-semibold leading-snug">⚠ ${esc(itemAdvice.warnings[0])}</p>`
                                : ''
                            }
                            ${
                              itemAdvice.swap
                                ? `
                              <div class="pt-1 flex flex-wrap items-center justify-between gap-2 border-t border-current/15">
                                <span>Healthy swap: <strong>${esc(itemAdvice.swap.name)}</strong> (~${itemAdvice.swap.recommendedWeightG}g · ${itemAdvice.swap.calories} kcal)</span>
                                <button
                                  type="button"
                                  data-step1-swap-uid="${esc(item.uid)}"
                                  data-swap-key="${esc(itemAdvice.swap.key)}"
                                  data-swap-grams="${itemAdvice.swap.recommendedWeightG}"
                                  class="px-2.5 py-1 rounded-md bg-zinc-900 dark:bg-white text-white dark:text-zinc-950 text-xs font-bold"
                                >Swap Item</button>
                              </div>
                            `
                                : ''
                            }
                          </div>
                        `
                            : ''
                        }

                        <div class="flex items-center justify-between gap-2 pl-6">
                          <div class="inline-flex p-0.5 rounded-lg bg-zinc-200/70 dark:bg-[#111317]">
                            ${[0.5, 1, 1.5, 2]
                              .map(
                                (m) => `
                              <button
                                type="button"
                                data-item-mult="${esc(item.uid)}"
                                data-mult-val="${m}"
                                class="px-2.5 py-1 rounded-md text-xs font-mono-num font-semibold transition-colors ${
                                  itemMult === m
                                    ? 'bg-[#B8F527] text-zinc-950'
                                    : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white'
                                }"
                              >${m}x</button>
                            `
                              )
                              .join('')}
                            ${
                              isCustomMult
                                ? `<span class="px-2 py-1 rounded-md text-xs font-mono-num font-bold bg-[#B8F527] text-zinc-950">~${currentG}g (${itemMult}x)</span>`
                                : ''
                            }
                          </div>
                          <button
                            type="button"
                            data-remove-item="${esc(item.uid)}"
                            class="text-xs text-zinc-400 hover:text-rose-500 transition-colors"
                          >Remove</button>
                        </div>
                      </div>
                    `;
                  })
                  .join('')}
              </div>
            `
                : ''
            }

            <!-- Add Missed Item from Catalog -->
            <div class="space-y-1.5 pt-1 border-t border-zinc-200 dark:border-[#24272F]">
              <label for="add-missed-food-select" class="text-[13px] font-semibold text-zinc-600 dark:text-zinc-400">
                Missed a side dish (e.g. Dal, Bhorta, Rice)? Add from Catalog:
              </label>
              <div class="flex gap-2">
                <select
                  id="add-missed-food-select"
                  class="flex-1 min-w-0 min-h-[44px] px-3 py-2 rounded-xl bg-zinc-100 dark:bg-[#1C1F25] border border-zinc-200 dark:border-[#2B2E36] text-[13px] font-semibold text-zinc-900 dark:text-white"
                >
                  ${allSelectableFoods
                    .map(
                      (item) =>
                        `<option value="${esc(item.key)}">${esc(item.name)} (~${item.calories} kcal)</option>`
                    )
                    .join('')}
                </select>
                <button
                  type="button"
                  data-action="add-missed-item"
                  class="min-h-[44px] px-4 py-2 rounded-xl bg-zinc-900 dark:bg-[#252932] hover:bg-[#B8F527] hover:text-zinc-950 text-white text-[13px] font-bold whitespace-nowrap shrink-0 transition-colors"
                >+ Add</button>
              </div>
            </div>

            <!-- Live Step-1 Total + Confirm CTA -->
            <div class="pt-1 space-y-3">
              <div class="flex items-center justify-between text-[13px] px-1">
                <span class="text-zinc-500 dark:text-zinc-400">Selected Total (${step1Totals.items.length} item${step1Totals.items.length === 1 ? '' : 's'})</span>
                <span class="font-mono-num font-bold text-zinc-950 dark:text-[#B8F527]">
                  ${step1Totals.calories} kcal · P ${step1Totals.proteinG}g · C ${step1Totals.carbsG}g · F ${step1Totals.fatG}g
                </span>
              </div>
              <button
                type="button"
                data-action="confirm-detected-food"
                ${step1Totals.items.length === 0 ? 'disabled' : ''}
                class="w-full min-h-[48px] py-3 px-6 rounded-full bg-[#B8F527] hover:bg-[#A8E51B] disabled:opacity-45 text-zinc-950 text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors shadow-md"
              >
                ${icon('check', 'w-4 h-4')}
                <span>Confirm ${step1Totals.items.length || ''} Item${step1Totals.items.length === 1 ? '' : 's'} &amp; View Breakdown</span>
              </button>
            </div>
          </div>
        `
              : `
          <!-- COLUMN 2 (Middle): Nutrition Overview — Circular Percentage Rings & Scrollable Detected Plate Items -->
          <div
            id="scanner-col-middle"
            class="self-start rounded-3xl bg-white dark:bg-[#131518] border border-zinc-200 dark:border-[#24272F] p-4 sm:p-5 flex flex-col gap-4"
          >
            <!-- Dish Header + 0.5x / 1x / 1.5x Portion Toggle -->
            <div class="space-y-2.5">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div class="flex flex-wrap items-center gap-2">
                  <p class="text-xs font-semibold text-[#5A7D08] dark:text-[#B8F527]">
                    ${summary?.modelUsed ? `Gemini Vision (${esc(summary.modelUsed)})` : 'Confirmed Meal'} · ${Math.round(baseResult.confidence || 92)}% confidence
                  </p>
                  ${
                    summary
                      ? `<button type="button" data-action="reopen-confirmation" class="text-xs underline text-zinc-500 hover:text-zinc-900 dark:hover:text-white cursor-pointer">Edit items</button>`
                      : ''
                  }
                </div>

                <!-- Overall Portion Multiplier -->
                <div class="inline-flex flex-wrap p-1 rounded-xl bg-zinc-100 dark:bg-[#1C1F25] shrink-0">
                  ${[0.5, 1, 1.5]
                    .map(
                      (m) => `
                    <button
                      type="button"
                      data-portion="${m}"
                      class="px-2.5 py-1 rounded-lg text-xs font-mono-num font-bold transition-colors cursor-pointer ${
                        mult === m
                          ? 'bg-[#B8F527] text-zinc-950'
                          : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
                      }"
                    >${m}x</button>
                  `
                    )
                    .join('')}
                  ${
                    ![0.5, 1, 1.5].includes(mult)
                      ? `<span class="px-2.5 py-1 rounded-lg text-xs font-mono-num font-bold bg-[#B8F527] text-zinc-950">${mult}x (~${Math.round(extractBaseWeightG(baseResult) * mult)}g)</span>`
                      : ''
                  }
                </div>
              </div>

              <div>
                <h2 class="font-display text-xl sm:text-2xl font-bold text-zinc-950 dark:text-white leading-snug">
                  ${esc(baseResult.name)}
                </h2>
                <p class="text-[13px] text-zinc-600 dark:text-zinc-400 mt-0.5">
                  Estimated portion: ${esc(baseResult.portion)} (${mult}x)
                </p>
              </div>
            </div>

            <!-- Featured Calories Circular Percentage Ring + Detected Ingredients -->
            <div class="p-4 rounded-2xl bg-zinc-50 dark:bg-[#111914] border border-zinc-200/80 dark:border-[#B8FF2C]/22 flex flex-col sm:flex-row items-center gap-4">
              <div class="shrink-0">
                ${renderScannerRingGaugeHTML(caloriesRing)}
              </div>
              <div class="flex-1 min-w-0 text-center sm:text-left space-y-1.5">
                <p class="text-xs font-bold uppercase tracking-wider text-[#5A7D08] dark:text-[#B8FF2C]">
                  Detected Ingredients
                </p>
                <p class="text-[13px] sm:text-sm text-zinc-800 dark:text-zinc-200 leading-relaxed">
                  ${esc(detectedIngredientsText || 'Estimated dish composition from plate analysis')}
                </p>
                <p class="text-xs text-zinc-500 dark:text-zinc-400">
                  Share of your synced daily nutrition target (${mult}x portion).
                </p>
              </div>
            </div>

            <!-- 3 Macro Circular Percentage Ring Cards (Protein, Carbs, Fat) -->
            <div class="grid grid-cols-3 gap-2">
              ${macroRings
                .map(
                  (ring) => `
                <div class="px-1.5 py-3 sm:p-3 rounded-2xl bg-zinc-50 dark:bg-[#141A16] border border-zinc-200/80 dark:border-[#243028] flex flex-col items-center justify-center min-w-0">
                  ${renderScannerRingGaugeHTML(ring)}
                </div>
              `
                )
                .join('')}
            </div>

            <!-- Detected Plate Items Table (Sticky Header + Sleek Desktop Internal Scroll) -->
            <div class="rounded-2xl border border-zinc-200 dark:border-[#262932] overflow-hidden flex flex-col">
              <div class="px-3.5 py-2.5 bg-zinc-100/90 dark:bg-[#191C22] border-b border-zinc-200 dark:border-[#262932] flex items-center justify-between gap-2 text-xs font-bold text-zinc-600 dark:text-zinc-300 shrink-0">
                <span>Detected Plate Items (${plateBreakdownItems.length})</span>
                <span>Calories &amp; Macros</span>
              </div>
              <div
                id="scanner-plate-items-scroll"
                class="divide-y divide-zinc-200 dark:divide-[#23262E] text-[13px] scanner-desktop-items-scroll scanner-thin-scroll"
              >
                ${plateBreakdownItems
                  .map((item, idx) => {
                    const im = getSafeMultiplier(item.portionMultiplier, 1) * mult;
                    const itemGrams = Math.round(extractBaseWeightG(item) * im);
                    return `
                      <div class="px-3.5 py-2.5 flex items-center justify-between gap-3">
                        <div class="flex items-center gap-2 min-w-0">
                          <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${item.color || BOX_PALETTE[idx % BOX_PALETTE.length]};"></span>
                          <span class="font-semibold text-zinc-900 dark:text-white truncate">${esc(item.name)}</span>
                          <span class="text-xs font-mono-num text-zinc-500 dark:text-zinc-400 shrink-0">~${itemGrams}g</span>
                        </div>
                        <span class="font-mono-num text-xs sm:text-[13px] text-zinc-600 dark:text-zinc-300 whitespace-nowrap shrink-0">
                          <strong class="text-zinc-950 dark:text-[#B8F527]">${Math.round((item.calories || 0) * im)} kcal</strong> · P ${Math.round((item.proteinG || 0) * im)}g
                        </span>
                      </div>
                    `;
                  })
                  .join('')}
              </div>
            </div>
          </div>

          <!-- COLUMN 3 (Far Right): Personalized Portion Recommendation (Internal Scroll + Pinned CTA) & Meal Logging Controls -->
          <div
            id="scanner-col-right"
            class="self-start scanner-tablet-full rounded-3xl bg-white dark:bg-[#131518] border border-zinc-200 dark:border-[#24272F] p-4 sm:p-5 flex flex-col gap-4"
          >
            <!-- Personalized Portion Recommendation Card (Pinned Header + Scrollable Dish List + Pinned Apply CTA) -->
            <div
              data-portion-advisor-card
              style="touch-action: manipulation;"
              title="Double-click to expand full portion details"
              class="rounded-2xl bg-zinc-50 dark:bg-[#171A20] border border-[#B8F527]/45 hover:border-[#B8FF2C]/85 transition-colors p-4 flex flex-col gap-3 cursor-pointer"
            >
              <!-- PINNED TOP: Header, Meal Slot Tabs, Calorie Math & Profile Chips -->
              <div class="space-y-2.5 shrink-0">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <div class="flex items-center gap-1.5 text-sm font-bold text-zinc-950 dark:text-white">
                    ${icon('heartPulse', 'w-4 h-4 shrink-0 text-[#658C0A] dark:text-[#B8F527]')}
                    <span>Personalized Portion Recommendation</span>
                  </div>
                  <div class="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      data-action="open-portion-modal"
                      aria-label="Expand personalized portion recommendation"
                      title="Expand portion recommendation"
                      class="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#B8FF2C]/14 border border-[#658C0A]/30 dark:border-[#B8FF2C]/35 text-xs font-semibold text-[#567708] dark:text-[#B8FF2C] hover:bg-[#B8FF2C]/25 transition-colors cursor-pointer"
                    >
                      ${icon('expand', 'w-3 h-3')}
                      <span>Double-click to expand</span>
                    </button>
                    <button
                      type="button"
                      data-nav="myfoods"
                      class="text-xs font-semibold text-[#658C0A] dark:text-[#B8F527] hover:underline cursor-pointer"
                    >Edit Profile &amp; Conditions</button>
                  </div>
                </div>

                <!-- 4 Meal Slot Tabs -->
                <div class="grid grid-cols-2 gap-1.5">
                  ${MEAL_SLOT_ORDER.map((slot) => {
                    const pct = Math.round((MEAL_SLOT_SHARES[slot] || 0.25) * 100);
                    const isSlotActive = activeMealSlot === slot;
                    return `
                      <button
                        type="button"
                        data-advisor-slot="${slot}"
                        class="px-2.5 py-1.5 rounded-full text-xs font-semibold text-center transition-colors cursor-pointer ${
                          isSlotActive
                            ? 'bg-[#B8F527] text-zinc-950 shadow-sm'
                            : 'bg-zinc-200/75 dark:bg-[#232730] text-zinc-700 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white'
                        }"
                      >${slot} (${pct}%)</button>
                    `;
                  }).join('')}
                </div>

                <!-- Daily Calorie Math Line -->
                <p class="text-[13px] text-zinc-700 dark:text-zinc-200 leading-relaxed">
                  ${esc(step2Advisor.headlineNote)}
                </p>

                <!-- Profile Chips -->
                <div class="flex flex-wrap items-center gap-1.5">
                  ${step2Advisor.profileTags
                    .map(
                      (tag) =>
                        `<span class="px-2 py-0.5 rounded-md bg-zinc-200/75 dark:bg-[#232730] text-xs font-semibold text-zinc-700 dark:text-zinc-300">${esc(tag)}</span>`
                    )
                    .join('')}
                </div>
              </div>

              <!-- SCROLLABLE MIDDLE: Detected Dish Recommendations List -->
              ${
                step2Advisor.items.length > 2
                  ? `
                <div class="flex items-center justify-between text-xs font-semibold text-zinc-500 dark:text-zinc-400 pt-0.5">
                  <span>Dish Breakdown (${step2Advisor.items.length} items)</span>
                  <span class="text-[#567708] dark:text-[#B8FF2C]">Scroll to view all</span>
                </div>
              `
                  : ''
              }
              <div
                id="scanner-portion-items-scroll"
                class="space-y-2.5 scanner-desktop-portion-scroll scanner-thin-scroll pr-1"
              >
                ${step2Advisor.items
                  .map(
                    (adv) => `
                  <div class="p-3 rounded-xl border text-[13px] space-y-1.5 ${
                    adv.severity === 'danger'
                      ? 'bg-red-500/10 border-red-500/40 text-red-700 dark:text-red-300'
                      : adv.severity === 'caution'
                        ? 'bg-amber-500/10 border-amber-500/40 text-amber-800 dark:text-amber-200'
                        : 'bg-white dark:bg-[#13151A] border-zinc-200 dark:border-[#262A34] text-zinc-800 dark:text-zinc-200'
                  }">
                    <div class="flex flex-wrap items-center justify-between gap-1.5">
                      <span class="font-bold text-zinc-950 dark:text-white leading-snug">${esc(adv.name)}</span>
                      <span class="font-mono-num text-xs">
                        Current ~${adv.currentWeightG}g →
                        <strong class="${adv.recommendedWeightG === 0 ? 'text-red-500' : 'text-[#5A7D08] dark:text-[#B8F527]'}">
                          ${adv.recommendedWeightG === 0 ? '0g (Avoid)' : `Better: ~${adv.recommendedWeightG}g (${adv.recommendedNutrition.calories} kcal)`}
                        </strong>
                      </span>
                    </div>
                    ${
                      adv.recommendedWeightG > 0
                        ? `<p class="text-xs font-mono-num text-zinc-600 dark:text-zinc-400">Recommended macros: P ${adv.recommendedNutrition.proteinG}g · C ${adv.recommendedNutrition.carbsG}g · F ${adv.recommendedNutrition.fatG}g</p>`
                        : ''
                    }
                    <p class="text-xs opacity-90 leading-snug">${esc(adv.primaryReason)}</p>
                    ${
                      adv.warnings.length > 0 && adv.warnings[0] !== adv.primaryReason
                        ? `<p class="text-xs font-semibold leading-snug">⚠ ${esc(adv.warnings[0])}</p>`
                        : ''
                    }
                    ${
                      adv.swap
                        ? `
                      <div class="pt-1.5 flex flex-wrap items-center justify-between gap-2 border-t border-zinc-200/70 dark:border-[#262A34]">
                        <span class="text-xs">
                          Healthy swap: <strong>${esc(adv.swap.name)}</strong> (~${adv.swap.recommendedWeightG}g · ${adv.swap.calories} kcal)
                        </span>
                        <button
                          type="button"
                          data-step2-load-swap="${esc(adv.swap.key)}"
                          data-swap-grams="${adv.swap.recommendedWeightG}"
                          class="px-3 py-1 rounded-full bg-zinc-900 dark:bg-white text-white dark:text-zinc-950 text-xs font-bold shrink-0 cursor-pointer"
                        >Load Healthy Swap</button>
                      </div>
                    `
                        : ''
                    }
                  </div>
                `
                  )
                  .join('')}

                ${
                  step2Advisor.underTargetTip
                    ? `<p class="text-xs text-zinc-500 dark:text-zinc-400 italic">${esc(step2Advisor.underTargetTip)}</p>`
                    : ''
                }
              </div>

              <!-- PINNED BOTTOM: Recommended Meal Total + Always-Visible Use Recommended Portion CTA -->
              ${
                step2Advisor.recommendedTotals.weightG > 0
                  ? `
                <div class="pt-3 border-t border-zinc-200 dark:border-[#252933] flex flex-col gap-2.5 shrink-0">
                  <div class="flex flex-wrap items-center justify-between gap-2 text-[13px]">
                    <span class="text-zinc-700 dark:text-zinc-300 font-medium">Recommended Meal Total:</span>
                    <strong class="font-mono-num text-sm text-zinc-950 dark:text-[#B8F527]">
                      ~${step2Advisor.recommendedTotals.weightG}g · ${step2Advisor.recommendedTotals.calories} kcal
                    </strong>
                  </div>
                  <button
                    type="button"
                    data-action="apply-step2-recommended"
                    class="w-full min-h-[44px] px-4 py-2.5 rounded-full bg-[#B8F527] hover:bg-[#A8E51B] text-zinc-950 text-[13px] sm:text-sm font-bold transition-colors shadow-sm cursor-pointer"
                  >Use Recommended Portion (~${step2Advisor.recommendedTotals.weightG}g)</button>
                </div>
              `
                  : ''
              }
            </div>

            <!-- Compact Micronutrient Facts (Dietary Fiber / Estimated Sodium / Estimated Iron) -->
            <div class="rounded-2xl border border-zinc-200 dark:border-[#262932] divide-y divide-zinc-200 dark:divide-[#23262E] text-[13px]">
              <div class="px-4 py-2.5 flex justify-between items-center">
                <span class="text-zinc-600 dark:text-zinc-400">Dietary Fiber</span>
                <span class="font-mono-num font-bold text-zinc-950 dark:text-white">${estFiber} g</span>
              </div>
              <div class="px-4 py-2.5 flex justify-between items-center">
                <span class="text-zinc-600 dark:text-zinc-400">Estimated Sodium</span>
                <span class="font-mono-num font-bold text-zinc-950 dark:text-white">${estSodium} mg</span>
              </div>
              <div class="px-4 py-2.5 flex justify-between items-center">
                <span class="text-zinc-600 dark:text-zinc-400">Estimated Iron</span>
                <span class="font-mono-num font-bold text-zinc-950 dark:text-white">${estIron} mg</span>
              </div>
            </div>

            ${
              summary?.nutritionNote
                ? `
              <div class="p-3.5 rounded-2xl bg-[#B8F527]/10 border border-[#B8F527]/30 text-[13px] text-zinc-800 dark:text-zinc-200 leading-relaxed">
                <span class="font-bold text-[#5A7D08] dark:text-[#B8F527]">AI Nutrition Note:</span>
                ${esc(summary.nutritionNote)}
              </div>
            `
                : ''
            }

            <!-- Allergy Warning / Disclaimer -->
            ${
              conflicts.length > 0
                ? `
              <div class="p-3.5 rounded-2xl bg-amber-500/12 border border-amber-500/40 flex items-start gap-2.5 text-[13px] text-amber-900 dark:text-amber-200" role="alert">
                ${icon('alert', 'w-4 h-4 shrink-0 mt-0.5 text-amber-500')}
                <div>
                  <p class="font-bold">Potential Allergy Notice: ${esc(conflicts.join(', '))}</p>
                  <p class="mt-0.5 text-xs opacity-90">Visual AI recognition cannot guarantee ingredient purity or cross-contact safety. Always verify directly.</p>
                </div>
              </div>
            `
                : `
              <p class="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                Detected allergens: <span class="font-medium text-zinc-700 dark:text-zinc-300">${baseResult.allergens?.length ? esc(baseResult.allergens.join(', ')) : 'None flagged'}</span>. Visual estimates cannot guarantee absence of trace allergens.
              </p>
            `
            }

            <!-- Bottom Logging Action Row: Row 1 (Meal Slot + Log) | Row 2 (Recipe | Date | Purchase) -->
            <div class="space-y-2.5 pt-1">
              <div class="flex items-center gap-2.5">
                <label for="scan-meal-type" class="sr-only">Meal slot</label>
                <select
                  id="scan-meal-type"
                  class="min-h-[44px] px-3.5 py-2.5 rounded-full bg-[#B8F527] hover:bg-[#A8E51B] border border-[#B8F527] text-[13px] font-bold text-zinc-950 shadow-[0_0_14px_rgba(184,245,39,0.4)] focus:outline-none focus:ring-2 focus:ring-[#B8F527] cursor-pointer transition-colors shrink-0"
                >
                  ${['Breakfast', 'Lunch', 'Snack', 'Dinner']
                    .map(
                      (slot) =>
                        `<option value="${slot}" class="bg-white dark:bg-[#131518] text-zinc-950 dark:text-white font-semibold" ${activeMealSlot === slot ? 'selected' : ''}>${slot}</option>`
                    )
                    .join('')}
                </select>
                <button
                  type="button"
                  data-action="add-scanned-log"
                  class="flex-1 min-h-[44px] py-2.5 px-4 rounded-full bg-[#B8F527] hover:bg-[#A8E51B] text-zinc-950 text-sm font-bold inline-flex items-center justify-center gap-1.5 transition-colors shadow-sm cursor-pointer whitespace-nowrap"
                >
                  ${icon('plus', 'w-4 h-4 shrink-0')}
                  <span>${confirmedItems.length > 1 ? 'Log Combined Meal' : 'Add to My Log'}</span>
                </button>
              </div>

              ${renderMealActionStrip({
                scopeKey: 'scanner:main',
                recipeAttr: 'data-action="open-scanned-recipe-modal"',
                purchaseAttr: 'data-action="open-scanned-purchase-modal"',
                dateTitle: baseResult.name,
                ui,
                pillShape: true,
              })}

              ${
                confirmedItems.length > 1
                  ? `
                <button
                  type="button"
                  data-action="add-scanned-items-separately"
                  class="w-full min-h-[42px] py-2 px-3.5 rounded-full border border-zinc-200 dark:border-[#2C3038] text-xs font-semibold text-zinc-700 dark:text-zinc-300 hover:border-[#B8F527] transition-colors cursor-pointer whitespace-nowrap"
                >
                  Log ${confirmedItems.length} Items Separately
                </button>
              `
                  : ''
              }
            </div>
          </div>
        `
        }
      </div>
    </div>
    ${isPortionModalOpen ? renderPortionRecommendationModal({ step2Advisor, activeMealSlot }) : ''}
    ${
      isPersonalizedMenusModalOpen
        ? renderPersonalizedMenusModal({
            state,
            scanner,
            baseResult,
            activeRagFood,
            ragFoodLabel,
            plateCandidates,
            safeFocusIdx,
            ragQuickResults,
          })
        : ''
    }
  `;
}

async function triggerGeminiVisionScan(customDataUrl = null, fileName = '') {
  const current = store.getUI().scannerState;
  const activePreset =
    ANALYZER_PRESETS.find((p) => p.id === current.selectedPresetId) || ANALYZER_PRESETS[0];

  const nextCustomUpload = customDataUrl
    ? { dataUrl: customDataUrl, fileName }
    : current.customUpload;

  const targetImageSrc = nextCustomUpload?.dataUrl || activePreset.image;
  const appState = store.getState();
  const userAllergies = appState?.profile?.allergies || [];
  const profileContext = buildVisionProfileContext(
    appState,
    current.selectedMealType || activePreset.mealType || 'Lunch'
  );

  store.setUI({
    scannerState: {
      ...current,
      isScanning: true,
      awaitingConfirmation: true,
      isConfirmed: false,
      error: '',
      customUpload: nextCustomUpload,
    },
  });

  try {
    const visionSummary = await analyzeFoodWithGeminiVision(targetImageSrc, {
      userAllergies,
      profileContext,
    });

    const latest = store.getUI().scannerState;
    const combined = summarizeSelectedItems(visionSummary.items, visionSummary.mealSummaryName);

    store.setUI({
      scannerState: {
        ...latest,
        isScanning: false,
        awaitingConfirmation: true,
        isConfirmed: false,
        error: '',
        portionMultiplier: 1,
        ragSelectedFoodId: null,
        ragFocusItemIdx: 0,
        detectionSummary: visionSummary,
        customUpload: nextCustomUpload
          ? { ...nextCustomUpload, dataUrl: visionSummary.compressedDataUrl || nextCustomUpload.dataUrl }
          : null,
        result: {
          ...combined,
          mealType: visionSummary.suggestedMealType || 'Lunch',
          image: visionSummary.compressedDataUrl || targetImageSrc,
        },
        selectedMealType: visionSummary.suggestedMealType || 'Lunch',
      },
    });

    if (visionSummary.items.length > 0) {
      showToast(
        `Detected ${visionSummary.items.length} item${visionSummary.items.length === 1 ? '' : 's'} with Gemini Vision`
      );
    } else {
      showToast('No food items detected in this photo', 'warning');
    }
  } catch (err) {
    console.error('Gemini Vision scan error:', err);
    const msg = err?.message || 'Unable to analyze photo right now.';
    showToast(msg, 'error');
    const latest = store.getUI().scannerState;
    store.setUI({
      scannerState: {
        ...latest,
        isScanning: false,
        awaitingConfirmation: false,
        isConfirmed: true,
        error: msg,
      },
    });
  }
}

export function bindScannerViewEvents(root) {
  ensureScannerModalGlobalListeners();

  // Sync body scroll lock cleanly with current modal open state
  syncScannerModalBodyLock(isAnyScannerModalOpen());

  // Open Personalized Menus Full-View Modal from Left-Column Launcher Card
  root
    .querySelector('[data-action="open-personalized-menus-modal"]')
    ?.addEventListener('click', () => {
      setPersonalizedMenusModalOpen(true);
    });

  // Close Personalized Menus Modal (Close X / Back to Scanner button or blurred backdrop click)
  root.querySelectorAll('[data-action="close-personalized-menus-modal"]').forEach((btn) =>
    btn.addEventListener('click', () => {
      setPersonalizedMenusModalOpen(false);
    })
  );

  const menusModal = root.querySelector('#personalized-menus-modal');
  menusModal?.addEventListener('click', (e) => {
    if (e.target === menusModal) {
      setPersonalizedMenusModalOpen(false);
    }
  });

  // Double-click on Personalized Portion Recommendation card opens enlarged modal
  const advisorCard = root.querySelector('[data-portion-advisor-card]');
  advisorCard?.addEventListener('dblclick', (e) => {
    if (e.target.closest('button, a, select, input, textarea, label, [role="button"]')) {
      return;
    }
    setPortionModalOpen(true);
  });

  // Explicit expand cue button (supports touch devices & single-click)
  root.querySelector('[data-action="open-portion-modal"]')?.addEventListener('click', (e) => {
    e.stopPropagation();
    setPortionModalOpen(true);
  });

  // Close Portion Recommendation Modal (top-left X button or clicking blurred backdrop)
  root.querySelectorAll('[data-action="close-portion-modal"]').forEach((btn) =>
    btn.addEventListener('click', () => {
      setPortionModalOpen(false);
    })
  );

  const portionModal = root.querySelector('#portion-advisor-modal');
  portionModal?.addEventListener('click', (e) => {
    if (e.target === portionModal) {
      setPortionModalOpen(false);
    }
  });

  root.querySelector('[data-action="portion-modal-edit-profile"]')?.addEventListener('click', () => {
    setPortionModalOpen(false);
    store.setView('myfoods');
  });

  const handleFile = (file) => {
    if (!file || !file.type.startsWith('image/')) {
      showToast('Please select a valid image file', 'warning');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      triggerGeminiVisionScan(reader.result, file.name);
    };
    reader.readAsDataURL(file);
  };

  // Live Camera Button (Take Photo)
  root.querySelector('[data-action="open-camera"]')?.addEventListener('click', () => {
    openCameraCaptureModal({
      onCapture: (dataUrl, fileName) => {
        triggerGeminiVisionScan(dataUrl, fileName);
      },
      onFallbackFileCamera: () => {
        const fallbackInput = root.querySelector('#food-camera-fallback-input');
        if (fallbackInput) {
          fallbackInput.click();
        } else {
          showToast('Camera is unavailable on this browser. Please upload a photo.', 'warning');
        }
      },
      onError: (message) => {
        showToast(message || 'Could not access camera.', 'error');
      },
    });
  });

  // Upload Photo & Mobile Camera Fallback Input
  root.querySelector('#food-file-input')?.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (file) handleFile(file);
  });

  root.querySelector('#food-camera-fallback-input')?.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (file) handleFile(file);
  });

  // Drag & Drop
  const dropzone = root.querySelector('#scanner-dropzone');
  if (dropzone) {
    dropzone.addEventListener('dragover', (e) => {
      e.preventDefault();
      dropzone.classList.add('ring-2', 'ring-[#B8F527]');
    });
    dropzone.addEventListener('dragleave', () => {
      dropzone.classList.remove('ring-2', 'ring-[#B8F527]');
    });
    dropzone.addEventListener('drop', (e) => {
      e.preventDefault();
      dropzone.classList.remove('ring-2', 'ring-[#B8F527]');
      const file = e.dataTransfer?.files?.[0];
      if (file) handleFile(file);
    });
  }

  // Preset Buttons
  root.querySelectorAll('[data-preset]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-preset');
      const preset = ANALYZER_PRESETS.find((p) => p.id === id) || ANALYZER_PRESETS[0];
      store.setUI({
        scannerState: {
          ...store.getUI().scannerState,
          selectedPresetId: id,
          customUpload: null,
          portionMultiplier: 1,
          selectedMealType: preset.mealType,
          result: preset,
          awaitingConfirmation: false,
          isConfirmed: true,
          detectionSummary: null,
          ragSelectedFoodId: null,
          ragFocusItemIdx: 0,
          error: '',
        },
      });
    })
  );

  // Analyze Current Photo Button
  root.querySelector('[data-action="run-scan"]')?.addEventListener('click', () => {
    triggerGeminiVisionScan();
  });

  // Advisor Meal Slot Pills (works in both Step 1 and Step 2)
  root.querySelectorAll('[data-advisor-slot]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const slot = normalizeMealSlot(btn.getAttribute('data-advisor-slot'));
      store.setUI({
        scannerState: {
          ...store.getUI().scannerState,
          selectedMealType: slot,
        },
      });
    })
  );

  // Step 1: Exclude an allergy-conflicting item in 1 click
  root.querySelectorAll('[data-uncheck-risky]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const uid = btn.getAttribute('data-uncheck-risky');
      const current = store.getUI().scannerState;
      const summary = current.detectionSummary;
      if (!summary) return;
      const nextItems = (summary.items || []).map((item) =>
        item.uid === uid ? { ...item, selected: false } : item
      );
      store.setUI({
        scannerState: {
          ...current,
          detectionSummary: { ...summary, items: nextItems },
        },
      });
      showToast('Excluded risky item from your meal');
    })
  );

  // Step 1: Swap risky item with recommended healthy alternative
  root.querySelectorAll('[data-step1-swap-uid]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const uid = btn.getAttribute('data-step1-swap-uid');
      const swapKey = btn.getAttribute('data-swap-key');
      const swapGrams = Number(btn.getAttribute('data-swap-grams')) || 180;
      const current = store.getUI().scannerState;
      const summary = current.detectionSummary;
      if (!summary || !swapKey) return;

      const swapProfile = resolveNutritionFromKey(swapKey, 96);
      const baseG = extractBaseWeightG(swapProfile);
      const mult = Math.round((swapGrams / Math.max(1, baseG)) * 100) / 100;

      const nextItems = (summary.items || []).map((item, idx) =>
        item.uid === uid
          ? {
              uid: `swapped-item-${Date.now()}-${idx}`,
              name: swapProfile.name,
              portion: swapProfile.portion,
              estimatedWeightG: baseG,
              calories: swapProfile.calories,
              proteinG: swapProfile.proteinG,
              carbsG: swapProfile.carbsG,
              fatG: swapProfile.fatG,
              fiberG: swapProfile.fiberG || 0,
              sodiumMg: swapProfile.sodiumMg || 260,
              ironMg: swapProfile.ironMg || 1.8,
              confidence: 98,
              allergens: swapProfile.allergens || [],
              ingredients: swapProfile.ingredients || [],
              color: item.color || BOX_PALETTE[idx % BOX_PALETTE.length],
              box: null,
              selected: true,
              portionMultiplier: mult,
            }
          : item
      );

      store.setUI({
        scannerState: {
          ...current,
          detectionSummary: { ...summary, items: nextItems },
        },
      });
      showToast(`Swapped to ${swapProfile.name} (~${swapGrams}g)`);
    })
  );

  // Step 1: Apply all recommended grams across selected plate items
  root.querySelector('[data-action="apply-step1-recommended"]')?.addEventListener('click', () => {
    const current = store.getUI().scannerState;
    const summary = current.detectionSummary;
    if (!summary) return;

    const mealSlot = normalizeMealSlot(
      current.selectedMealType || summary.suggestedMealType || 'Lunch'
    );
    const activeItems = (summary.items || []).filter((it) => it.selected !== false);
    const advice = recommendMealPortions({
      items: activeItems,
      mealSlot,
      state: store.getState(),
    });
    const recMap = new Map(advice.items.map((it) => [it.uid, it]));

    const nextItems = (summary.items || []).map((item) => {
      if (item.selected === false) return item;
      const rec = recMap.get(item.uid);
      if (!rec) return item;
      if (rec.recommendedWeightG <= 0) {
        return { ...item, selected: false };
      }
      return {
        ...item,
        portionMultiplier: rec.recommendedMultiplier,
      };
    });

    store.setUI({
      scannerState: {
        ...current,
        selectedMealType: mealSlot,
        detectionSummary: { ...summary, items: nextItems },
      },
    });
    showToast(
      `Applied recommended portions (~${advice.recommendedTotals.weightG}g · ${advice.recommendedTotals.calories} kcal)`
    );
  });

  // Step 1: Toggle Detected Item
  root.querySelectorAll('[data-toggle-item]').forEach((cb) =>
    cb.addEventListener('change', (e) => {
      const uid = cb.getAttribute('data-toggle-item');
      const current = store.getUI().scannerState;
      const summary = current.detectionSummary;
      if (!summary) return;
      const nextItems = (summary.items || []).map((item) =>
        item.uid === uid ? { ...item, selected: e.target.checked } : item
      );
      store.setUI({
        scannerState: {
          ...current,
          detectionSummary: { ...summary, items: nextItems },
        },
      });
    })
  );

  // Step 1: Per-Item Portion Multiplier
  root.querySelectorAll('[data-item-mult]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const uid = btn.getAttribute('data-item-mult');
      const val = getSafeMultiplier(btn.getAttribute('data-mult-val'), 1);
      const current = store.getUI().scannerState;
      const summary = current.detectionSummary;
      if (!summary) return;
      const nextItems = (summary.items || []).map((item) =>
        item.uid === uid ? { ...item, portionMultiplier: val } : item
      );
      store.setUI({
        scannerState: {
          ...current,
          detectionSummary: { ...summary, items: nextItems },
        },
      });
    })
  );

  // Step 1: Remove Item
  root.querySelectorAll('[data-remove-item]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const uid = btn.getAttribute('data-remove-item');
      const current = store.getUI().scannerState;
      const summary = current.detectionSummary;
      if (!summary) return;
      const nextItems = (summary.items || []).filter((item) => item.uid !== uid);
      store.setUI({
        scannerState: {
          ...current,
          detectionSummary: { ...summary, items: nextItems },
        },
      });
    })
  );

  // Step 1: Add Missed Item from Catalog
  root.querySelector('[data-action="add-missed-item"]')?.addEventListener('click', () => {
    const select = root.querySelector('#add-missed-food-select');
    const key = select?.value;
    if (!key) return;
    const current = store.getUI().scannerState;
    const summary = current.detectionSummary || {
      isFood: true,
      mealSummaryName: 'Custom Meal',
      suggestedMealType: 'Lunch',
      cuisineType: 'Bangladeshi',
      containerLabel: 'Plate',
      items: [],
    };
    const profile = resolveNutritionFromKey(key, 100);
    const nextIdx = (summary.items || []).length;
    const addedItem = {
      uid: `manual-item-${Date.now()}-${nextIdx}`,
      name: profile.name,
      portion: profile.portion,
      estimatedWeightG: 200,
      calories: profile.calories,
      proteinG: profile.proteinG,
      carbsG: profile.carbsG,
      fatG: profile.fatG,
      fiberG: profile.fiberG || 0,
      sodiumMg: profile.sodiumMg || 300,
      ironMg: profile.ironMg || 1.5,
      confidence: 100,
      allergens: profile.allergens || [],
      ingredients: profile.ingredients || [],
      color: BOX_PALETTE[nextIdx % BOX_PALETTE.length],
      box: null,
      selected: true,
      portionMultiplier: 1,
    };

    store.setUI({
      scannerState: {
        ...current,
        detectionSummary: {
          ...summary,
          isFood: true,
          items: [...(summary.items || []), addedItem],
        },
      },
    });
    showToast(`Added ${profile.name}`);
  });

  // Step 1 -> Step 2: Confirm Selected Items
  root.querySelector('[data-action="confirm-detected-food"]')?.addEventListener('click', () => {
    const current = store.getUI().scannerState;
    const summary = current.detectionSummary;
    const activePreset =
      ANALYZER_PRESETS.find((p) => p.id === current.selectedPresetId) || ANALYZER_PRESETS[0];

    const combined = summarizeSelectedItems(summary?.items || [], summary?.mealSummaryName);
    if (combined.items.length === 0) {
      showToast('Please select at least one food item', 'warning');
      return;
    }

    store.setUI({
      scannerState: {
        ...current,
        awaitingConfirmation: false,
        isConfirmed: true,
        portionMultiplier: 1,
        result: {
          ...combined,
          mealType: summary?.suggestedMealType || current.selectedMealType || 'Lunch',
          image: current.customUpload?.dataUrl || activePreset.image,
        },
        selectedMealType: summary?.suggestedMealType || current.selectedMealType || 'Lunch',
      },
    });

    showToast(`Confirmed: ${combined.name}`);
  });

  // Reopen Step 1 Editing
  root.querySelector('[data-action="reopen-confirmation"]')?.addEventListener('click', () => {
    const current = store.getUI().scannerState;
    store.setUI({
      scannerState: {
        ...current,
        awaitingConfirmation: true,
        isConfirmed: false,
      },
    });
  });

  // Step 2: Apply Recommended Portion (works for both inline card and enlarged modal)
  root.querySelectorAll('[data-action="apply-step2-recommended"]').forEach((applyBtn) =>
    applyBtn.addEventListener('click', () => {
      const current = store.getUI().scannerState;
      const activePreset =
        ANALYZER_PRESETS.find((p) => p.id === current.selectedPresetId) || ANALYZER_PRESETS[0];
      const base = current.result || activePreset;
      const mult = current.portionMultiplier || 1;
      const confirmed = Array.isArray(base.items) ? base.items : [];
      const mealSlot = normalizeMealSlot(current.selectedMealType || base.mealType || 'Lunch');

      if (confirmed.length > 0) {
        const sourceItems = confirmed.map((it, idx) => ({
          ...it,
          uid: it.uid || `confirmed-${idx}`,
          portionMultiplier: getSafeMultiplier(it.portionMultiplier, 1) * mult,
        }));
        const advice = recommendMealPortions({
          items: sourceItems,
          mealSlot,
          state: store.getState(),
        });
        const recMap = new Map(advice.items.map((it) => [it.uid, it]));

        const updatedConfirmed = sourceItems
          .map((item) => {
            const rec = recMap.get(item.uid);
            if (!rec || rec.recommendedWeightG <= 0) return null;
            return {
              ...item,
              selected: true,
              portionMultiplier: rec.recommendedMultiplier,
            };
          })
          .filter(Boolean);

        if (updatedConfirmed.length === 0) {
          showToast('All items conflict with your allergies — try a Healthy Swap instead', 'warning');
          return;
        }

        const nextSummary = current.detectionSummary
          ? {
              ...current.detectionSummary,
              items: (current.detectionSummary.items || []).map((item) => {
                const rec = recMap.get(item.uid);
                if (!rec) return item;
                if (rec.recommendedWeightG <= 0) return { ...item, selected: false };
                return { ...item, portionMultiplier: rec.recommendedMultiplier };
              }),
            }
          : null;

        const combined = summarizeSelectedItems(updatedConfirmed, base.name);
        syncScannerModalBodyLock(false);
        store.setUI({
          scannerState: {
            ...current,
            portionModalOpen: false,
            selectedMealType: mealSlot,
            portionMultiplier: 1,
            detectionSummary: nextSummary,
            result: {
              ...base,
              ...combined,
              mealType: mealSlot,
            },
          },
        });
        showToast(
          `Applied recommended portion (~${advice.recommendedTotals.weightG}g · ${advice.recommendedTotals.calories} kcal)`
        );
        return;
      }

      // Single preset / menu item
      const singleAdvice = recommendMealPortions({
        items: [{ ...base, uid: base.id || 'single-scanner-meal', portionMultiplier: mult }],
        mealSlot,
        state: store.getState(),
      });
      const rec = singleAdvice.items[0];
      if (!rec || rec.recommendedWeightG <= 0) {
        showToast('This dish conflicts with your allergies — click Load Healthy Swap', 'warning');
        return;
      }

      syncScannerModalBodyLock(false);
      store.setUI({
        scannerState: {
          ...current,
          portionModalOpen: false,
          selectedMealType: mealSlot,
          portionMultiplier: rec.recommendedMultiplier,
        },
      });
      showToast(
        `Applied recommended portion (~${rec.recommendedWeightG}g · ${rec.recommendedNutrition.calories} kcal)`
      );
    })
  );

  // Step 2: Load a Healthy Swap directly into Scanner at its recommended gram portion
  root.querySelectorAll('[data-step2-load-swap]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const swapKey = btn.getAttribute('data-step2-load-swap');
      const swapGrams = Number(btn.getAttribute('data-swap-grams')) || 180;
      if (!swapKey) return;
      const current = store.getUI().scannerState;
      const swapProfile = resolveNutritionFromKey(swapKey, 97);
      const baseG = extractBaseWeightG(swapProfile);
      const recMult = Math.round((swapGrams / Math.max(1, baseG)) * 100) / 100;
      const mealSlot = normalizeMealSlot(current.selectedMealType || swapProfile.mealType || 'Lunch');

      syncScannerModalBodyLock(false);
      store.setUI({
        scannerState: {
          ...current,
          portionModalOpen: false,
          awaitingConfirmation: false,
          isConfirmed: true,
          customUpload: null,
          detectionSummary: null,
          selectedMealType: mealSlot,
          portionMultiplier: recMult,
          result: {
            name: swapProfile.name,
            portion: swapProfile.portion,
            estimatedWeightG: baseG,
            calories: swapProfile.calories,
            proteinG: swapProfile.proteinG,
            carbsG: swapProfile.carbsG,
            fatG: swapProfile.fatG,
            fiberG: swapProfile.fiberG || 0,
            sodiumMg: swapProfile.sodiumMg || 260,
            ironMg: swapProfile.ironMg || 1.8,
            confidence: 97,
            image: swapProfile.image,
            allergens: swapProfile.allergens || [],
            ingredients: swapProfile.ingredients || [],
            items: [],
          },
        },
      });
      showToast(`Loaded healthy swap: ${swapProfile.name} (~${swapGrams}g)`);
    })
  );

  // Step 2: Overall Portion Multiplier
  root.querySelectorAll('[data-portion]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const mult = Number(btn.getAttribute('data-portion')) || 1;
      store.setUI({
        scannerState: {
          ...store.getUI().scannerState,
          portionMultiplier: mult,
        },
      });
    })
  );

  // Meal Slot Selector
  root.querySelector('#scan-meal-type')?.addEventListener('change', (e) => {
    store.setUI({
      scannerState: {
        ...store.getUI().scannerState,
        selectedMealType: e.target.value,
      },
    });
  });

  // Log Combined Meal
  root.querySelector('[data-action="add-scanned-log"]')?.addEventListener('click', async () => {
    const scanner = store.getUI().scannerState;
    const preset =
      ANALYZER_PRESETS.find((p) => p.id === scanner.selectedPresetId) || ANALYZER_PRESETS[0];
    const base = scanner.result || preset;
    const mult = scanner.portionMultiplier || 1;

    if (!store.getState().isAuthenticated) {
      store.demoSignIn();
    }

    const baseGrams = extractBaseWeightG(base);
    const finalGrams = Math.round(baseGrams * mult);
    const portionLabel =
      mult !== 1
        ? `~${finalGrams}g (${mult}x · ${base.portion})`
        : base.portion;

    const mealType = scanner.selectedMealType || base.mealType || 'Lunch';
    const targetDateISO = getSelectedMealDate('scanner:main');

    const saved = await store.addFoodLog({
      name: base.name,
      mealType,
      dateISO: targetDateISO,
      calories: Math.round((base.calories || 0) * mult),
      proteinG: Math.round((base.proteinG || 0) * mult),
      carbsG: Math.round((base.carbsG || 0) * mult),
      fatG: Math.round((base.fatG || 0) * mult),
      fiberG: Math.round((base.fiberG || 0) * mult),
      portion: portionLabel,
      image: scanner.customUpload?.dataUrl || base.image,
      confidence: base.confidence || 92,
      allergens: base.allergens || [],
      source: 'Gemini Vision',
    });

    if (!saved) return;
    showToast(
      formatLoggedToast({
        name: base.name,
        mealType,
        dateISO: targetDateISO,
      })
    );
    store.setView('myfoods');
  });

  // Log Multiple Items Separately (Date-Aware)
  root
    .querySelector('[data-action="add-scanned-items-separately"]')
    ?.addEventListener('click', async () => {
      const scanner = store.getUI().scannerState;
      const base = scanner.result;
      const items = Array.isArray(base?.items) ? base.items : [];
      if (items.length === 0) return;

      const mult = scanner.portionMultiplier || 1;
      const mealType = scanner.selectedMealType || base.mealType || 'Lunch';
      const targetDateISO = getSelectedMealDate('scanner:main');
      const image = scanner.customUpload?.dataUrl || base.image;

      if (!store.getState().isAuthenticated) {
        store.demoSignIn();
      }

      let loggedCount = 0;
      for (const item of items) {
        const totalMult = getSafeMultiplier(item.portionMultiplier, 1) * mult;
        if (totalMult <= 0) continue;
        const itemGrams = Math.round(extractBaseWeightG(item) * totalMult);
        const saved = await store.addFoodLog({
          name: item.name,
          mealType,
          dateISO: targetDateISO,
          calories: Math.round((item.calories || 0) * totalMult),
          proteinG: Math.round((item.proteinG || 0) * totalMult),
          carbsG: Math.round((item.carbsG || 0) * totalMult),
          fatG: Math.round((item.fatG || 0) * totalMult),
          fiberG: Math.round((item.fiberG || 0) * totalMult),
          portion: `~${itemGrams}g (${item.portion})`,
          image,
          confidence: item.confidence || 90,
          allergens: item.allergens || [],
          source: 'Gemini Vision',
        });
        if (saved) loggedCount += 1;
      }

      if (loggedCount > 0) {
        showToast(
          `Logged ${loggedCount} items to ${formatShortDateLabel(targetDateISO)} · ${mealType}`
        );
        store.setView('myfoods');
      }
    });

  // Open Dedicated Recipe Popup for currently displayed Scanner result
  root.querySelector('[data-action="open-scanned-recipe-modal"]')?.addEventListener('click', () => {
    const scanner = store.getUI().scannerState;
    const preset =
      ANALYZER_PRESETS.find((p) => p.id === scanner.selectedPresetId) || ANALYZER_PRESETS[0];
    const base = scanner.result || preset;
    const resolved = resolveMealForRecipeModal(base, store.getState().profile);
    if (resolved) {
      openRecipeModal(resolved, {
        mealSlot: scanner.selectedMealType || base.mealType || 'Lunch',
        foodTitle: base.name,
        dateISO: getSelectedMealDate('scanner:main'),
        dateScopeKey: 'scanner:main',
      });
    }
  });

  // Open Dedicated Purchase Popup for currently displayed Scanner result
  root.querySelector('[data-action="open-scanned-purchase-modal"]')?.addEventListener('click', () => {
    const scanner = store.getUI().scannerState;
    const preset =
      ANALYZER_PRESETS.find((p) => p.id === scanner.selectedPresetId) || ANALYZER_PRESETS[0];
    const base = scanner.result || preset;
    const resolved = resolveMealForRecipeModal(base, store.getState().profile);
    if (resolved) {
      openPurchaseModal(resolved, {
        mealSlot: scanner.selectedMealType || base.mealType || 'Lunch',
        foodTitle: base.name,
        dateISO: getSelectedMealDate('scanner:main'),
        dateScopeKey: 'scanner:main',
      });
    }
  });

  // Scanner RAG Quick Search Input (preserves cursor & focus smoothly)
  const scanRagSearch = root.querySelector('#scanner-rag-search');
  scanRagSearch?.addEventListener('input', (e) => {
    const val = e.target.value;
    const pos = e.target.selectionStart ?? val.length;
    const matches = val.trim() ? searchRagFoodItems(val, 'all', 1) : [];
    const cur = store.getUI().scannerState;
    store.setUI({
      scannerState: {
        ...cur,
        ragQuery: val,
        ...(matches[0] ? { ragSelectedFoodId: matches[0].id } : {}),
      },
    });
    const nextInput = document.getElementById('scanner-rag-search');
    if (nextInput) {
      nextInput.focus();
      try {
        nextInput.setSelectionRange(pos, pos);
      } catch {
        // ignore selection range on search inputs where unsupported
      }
    }
  });

  // Switch between multiple detected items on scanned plate
  root.querySelectorAll('[data-scan-focus-item]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const idx = Number(btn.getAttribute('data-scan-focus-item')) || 0;
      const cur = store.getUI().scannerState;
      store.setUI({
        scannerState: {
          ...cur,
          ragFocusItemIdx: idx,
          ragSelectedFoodId: null,
        },
      });
    })
  );

  // Switch via Quick Food Chips in Scanner
  root.querySelectorAll('[data-scan-rag-food]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const foodId = btn.getAttribute('data-scan-rag-food');
      if (!foodId) return;
      const cur = store.getUI().scannerState;
      store.setUI({
        scannerState: {
          ...cur,
          ragSelectedFoodId: foodId,
        },
      });
    })
  );

  // Bind Shared Priority Bar & 5+ Menu Card Actions for Scanner
  const curScanner = store.getUI().scannerState;
  const activePreset =
    ANALYZER_PRESETS.find((p) => p.id === curScanner.selectedPresetId) || ANALYZER_PRESETS[0];
  const curBase = curScanner.result || activePreset;
  const curConfirmed = Array.isArray(curBase.items) ? curBase.items : [];
  const curDetected = Array.isArray(curScanner.detectionSummary?.items)
    ? curScanner.detectionSummary.items.filter((it) => it.selected !== false)
    : [];
  const plateCandidates = curConfirmed.length > 0 ? curConfirmed : curDetected;
  const focusIdx =
    plateCandidates.length > 0
      ? Math.min(curScanner.ragFocusItemIdx || 0, plateCandidates.length - 1)
      : 0;
  const focusItem = plateCandidates[focusIdx] || curBase;
  const boundRagFood = curScanner.ragSelectedFoodId
    ? RAG_FOOD_ITEMS.find((f) => f.id === curScanner.ragSelectedFoodId) ||
      matchDetectedFoodToRagKb(focusItem?.name, focusItem?.allergens, focusItem)
    : matchDetectedFoodToRagKb(focusItem?.name, focusItem?.allergens, focusItem);

  bindSmartFoodMenuEvents(root, {
    prefix: 'scan-rag',
    foodItem: boundRagFood,
    getMealSlot: () => store.getUI().scannerState?.selectedMealType || curBase.mealType || 'Lunch',
    onToggleAllergyDrawer: () => {
      const latest = store.getUI().scannerState;
      store.setUI({
        scannerState: {
          ...latest,
          allergyDrawerOpen: !latest.allergyDrawerOpen,
        },
      });
    },
    onUseInScanner: (menu) => {
      const latest = store.getUI().scannerState;
      syncScannerModalBodyLock(false);
      store.setUI({
        scannerState: {
          ...latest,
          personalizedMenusModalOpen: false,
          portionModalOpen: false,
          awaitingConfirmation: false,
          isConfirmed: true,
          portionMultiplier: 1,
          selectedMealType: menu.mealType || latest.selectedMealType || 'Lunch',
          result: {
            name: menu.name,
            portion: menu.portion,
            calories: menu.calories,
            proteinG: menu.proteinG,
            carbsG: menu.carbsG,
            fatG: menu.fatG,
            fiberG: menu.fiberG || 0,
            sodiumMg: menu.sodiumMg || 280,
            ironMg: menu.ironMg || 2.0,
            confidence: 97,
            image: latest.customUpload?.dataUrl || menu.image,
            allergens: menu.allergens || [],
            ingredients: (menu.items || []).map((it) => it.name),
            recipeSteps: menu.recipeSteps,
            healthTip: menu.healthTip,
            items: [],
          },
        },
      });
      showToast(`Loaded ${menu.name} into Scanner`);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
  });
}
