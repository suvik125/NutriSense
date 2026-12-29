import { icon, renderFoodImage } from '../components/icons.js';
import { store } from '../state/store.js';
import { DAYS_OF_WEEK, ILLNESS_OPTIONS } from '../data/catalog.js';
import { findAllergyConflicts, formatNumber } from '../utils/nutrition.js';
import { getRealTimeTodayShort } from '../utils/dateTime.js';
import { showToast } from '../components/toast.js';
import {
  FOOD_KB_CATEGORIES,
  RAG_FOOD_ITEMS,
} from '../data/ragFoodRecipeKb.js';
import {
  fuzzySearchFoods,
  resolveBestFuzzyFood,
} from '../utils/fuzzyFoodSearch.js';
import { ALLERGY_OPTIONS } from '../data/catalog.js';
import { getActivePriorityProfile, resolveMealForRecipeModal } from '../services/foodPriorityEngine.js';
import { openPurchaseModal, openRecipeModal } from '../components/recipeItemsModal.js';
import { getSelectedMealDate, renderMealActionStrip } from '../components/mealActionStrip.js';
import { formatLoggedToast } from '../utils/mealDateUtils.js';
import {
  bindSmartFoodMenuEvents,
  renderPrioritizedMenuCards,
} from '../components/smartFoodMenuWidget.js';
import {
  emitWinterModeChange,
  loadWinterModePref,
  WINTER_MODE_EVENT_NAME,
} from '../utils/chatbotLayout.js';
import {
  WINTER_SNOW_FINDER_COUNT,
  WinterSnowfallController,
} from '../utils/winterSnowfall.js';
import {
  SNOWMAN_HINTS,
  WinterSnowmanGameController,
} from '../utils/snowmanGame.js';

const plannerSnowfallController = new WinterSnowfallController();
const plannerSnowmanController = new WinterSnowmanGameController();
let plannerWinterFadeOutTimer = null;
let plannerWinterHeightObserver = null;
let plannerWinterSyncBound = false;
let plannerSnowmanHintTimer = null;
let hasShownInitialPlannerHint = false;
let activePlannerHintText = '';
let activePlannerHintExpiresAt = 0;

function clearPlannerSnowmanHint() {
  if (plannerSnowmanHintTimer) {
    clearTimeout(plannerSnowmanHintTimer);
    plannerSnowmanHintTimer = null;
  }
  activePlannerHintText = '';
  activePlannerHintExpiresAt = 0;
  if (typeof document === 'undefined') return;
  const hintEl = document.getElementById('planner-snowman-hint');
  if (hintEl) {
    hintEl.setAttribute('data-visible', 'false');
    hintEl.classList.remove('opacity-100');
    hintEl.classList.add('opacity-0');
  }
}

function showPlannerSnowmanHint(text, durationMs = 3200) {
  if (typeof document === 'undefined' || !text) return;
  if (plannerSnowmanHintTimer) {
    clearTimeout(plannerSnowmanHintTimer);
    plannerSnowmanHintTimer = null;
  }
  activePlannerHintText = text;
  activePlannerHintExpiresAt = Date.now() + durationMs;

  const hintEl = document.getElementById('planner-snowman-hint');
  if (hintEl) {
    hintEl.textContent = text;
    hintEl.setAttribute('data-visible', 'true');
    hintEl.classList.remove('opacity-0');
    hintEl.classList.add('opacity-100');
  }

  plannerSnowmanHintTimer = setTimeout(() => {
    plannerSnowmanHintTimer = null;
    activePlannerHintText = '';
    activePlannerHintExpiresAt = 0;
    const el = document.getElementById('planner-snowman-hint');
    if (el) {
      el.setAttribute('data-visible', 'false');
      el.classList.remove('opacity-100');
      el.classList.add('opacity-0');
    }
  }, durationMs);
}

function hydrateActivePlannerHint() {
  if (!activePlannerHintText) return false;
  const remaining = activePlannerHintExpiresAt - Date.now();
  if (remaining <= 80) {
    activePlannerHintText = '';
    activePlannerHintExpiresAt = 0;
    return false;
  }
  showPlannerSnowmanHint(activePlannerHintText, remaining);
  return true;
}

export function cleanupPlannerWinterSnowfall() {
  if (plannerWinterFadeOutTimer) {
    clearTimeout(plannerWinterFadeOutTimer);
    plannerWinterFadeOutTimer = null;
  }
  if (plannerWinterHeightObserver) {
    try {
      plannerWinterHeightObserver.disconnect();
    } catch {
      // Ignore disconnect errors
    }
    plannerWinterHeightObserver = null;
  }
  clearPlannerSnowmanHint();
  plannerSnowfallController.stop();
  plannerSnowmanController.stop({ keepEngineState: false });
}

function getPlannerWinterToggleClasses(isWinterMode) {
  const base =
    'h-8 w-8 rounded-full flex items-center justify-center transition-all duration-200 cursor-pointer shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-300/60';
  if (isWinterMode) {
    return `${base} bg-sky-100 text-sky-600 border border-sky-300/60 hover:bg-sky-200/75 dark:bg-sky-400/15 dark:text-sky-200 dark:border-sky-300/35 dark:hover:bg-sky-400/25 dark:shadow-[0_0_10px_rgba(186,230,253,0.28)]`;
  }
  return `${base} bg-transparent text-slate-400 hover:text-slate-700 hover:bg-slate-100 border border-transparent dark:text-slate-400 dark:hover:text-slate-200 dark:hover:bg-white/5`;
}

function renderPlannerWinterAtmosphereHtml(extraOpacityClass = 'opacity-100') {
  return `
    <div id="planner-winter-atmosphere" class="planner-winter-atmosphere absolute inset-0 overflow-hidden rounded-[inherit] pointer-events-none z-0 ${extraOpacityClass}" aria-hidden="true">
      <div class="planner-winter-frost-wash"></div>
      <canvas id="planner-winter-snowfall-canvas" data-testid="planner-winter-snowfall-canvas" class="planner-winter-canvas pointer-events-none"></canvas>
    </div>
  `;
}

function renderPlannerSnowmanLayerHtml(extraOpacityClass = 'opacity-100') {
  return `
    <canvas
      id="planner-snowman-canvas"
      data-testid="planner-snowman-canvas"
      class="planner-snowman-canvas pointer-events-none ${extraOpacityClass}"
      aria-hidden="true"
    ></canvas>
    <div
      id="planner-snow-hitbox"
      data-testid="planner-snow-hitbox"
      class="planner-snow-hitbox-layer pointer-events-none ${extraOpacityClass}"
    >
      <div
        id="planner-snow-ledge"
        data-snow-ledge="true"
        class="planner-snow-ledge-hitbox"
        title="Drag on the snow to roll a snowball"
        aria-label="Interactive snow ledge — drag to roll a snowball"
      ></div>
    </div>
    <div
      id="planner-snowman-hint"
      data-testid="planner-snowman-hint"
      data-visible="false"
      role="status"
      aria-live="polite"
      class="planner-snowman-hint pointer-events-none opacity-0"
    ></div>
  `;
}

function renderPlannerCornerFrostHtml(extraOpacityClass = 'opacity-100') {
  return `
    <div id="planner-winter-corner-frost" class="winter-corner-frost pointer-events-none ${extraOpacityClass}" aria-hidden="true">
      <svg class="absolute top-0 left-0 w-20 h-8 text-sky-200/85 dark:text-sky-100/75" viewBox="0 0 80 32" fill="currentColor">
        <circle cx="10" cy="6.5" r="1.25" opacity="0.68" />
        <circle cx="18" cy="5.2" r="0.9" opacity="0.55" />
        <circle cx="7" cy="11.5" r="0.95" opacity="0.45" />
        <circle cx="27" cy="6.2" r="0.78" opacity="0.42" />
        <circle cx="14" cy="10.2" r="0.68" opacity="0.36" />
        <circle cx="38" cy="5.0" r="0.72" opacity="0.32" />
        <circle cx="48" cy="6.4" r="0.6" opacity="0.26" />
      </svg>
      <svg class="absolute top-0 right-0 w-20 h-8 text-sky-200/85 dark:text-sky-100/75" viewBox="0 0 80 32" fill="currentColor">
        <circle cx="70" cy="6.5" r="1.25" opacity="0.68" />
        <circle cx="62" cy="5.2" r="0.9" opacity="0.55" />
        <circle cx="73" cy="11.5" r="0.95" opacity="0.45" />
        <circle cx="53" cy="6.2" r="0.78" opacity="0.42" />
        <circle cx="66" cy="10.2" r="0.68" opacity="0.36" />
        <circle cx="42" cy="5.0" r="0.72" opacity="0.32" />
        <circle cx="32" cy="6.4" r="0.6" opacity="0.26" />
      </svg>
    </div>
  `;
}

function syncPlannerSnowfallCanvasHeight(cardEl, inputShellEl, canvasEl) {
  if (!cardEl || !inputShellEl || !canvasEl) return;
  const cardRect = cardEl.getBoundingClientRect();
  const inputRect = inputShellEl.getBoundingClientRect();
  const measuredHeight = Math.round(inputRect.top - cardRect.top + 6);
  const clampedHeight = Math.max(76, Math.min(240, measuredHeight || 112));
  if (canvasEl.style.height !== `${clampedHeight}px`) {
    canvasEl.style.height = `${clampedHeight}px`;
  }
}

function startPlannerSnowfallOnDom() {
  if (typeof document === 'undefined') return;
  const card = document.getElementById('smart-recipe-finder');
  const inputWrap = document.getElementById('planner-rag-input-wrap');
  const inputShell = document.getElementById('planner-rag-input-shell');
  const canvas = document.getElementById('planner-winter-snowfall-canvas');
  const snowmanCanvas = document.getElementById('planner-snowman-canvas');
  const snowmanHitbox = document.getElementById('planner-snow-hitbox');
  if (!card || !inputShell || !canvas) {
    cleanupPlannerWinterSnowfall();
    return;
  }

  syncPlannerSnowfallCanvasHeight(card, inputShell, canvas);
  plannerSnowfallController.start(canvas, {
    count: WINTER_SNOW_FINDER_COUNT,
    maxCrystalRadius: 6.5,
    shimmerRadius: 1.45,
    maxShimmers: 14,
    ignoreReducedMotion: true,
    onFlakeLanded: (landX) => {
      if (!inputWrap || !card) return;
      const cardRect = card.getBoundingClientRect();
      const wrapRect = inputWrap.getBoundingClientRect();
      const localX = landX - (wrapRect.left - cardRect.left);
      plannerSnowmanController.onExternalSnowflakeLanded(localX);
    },
  });

  if (snowmanCanvas && snowmanHitbox) {
    plannerSnowmanController.start({
      canvas: snowmanCanvas,
      hitboxLayer: snowmanHitbox,
      renderSnowfall: false,
      ledgeOffsetBottom: 14,
      ledgeInsetX: 12,
      responsiveMaxSnowmen: true,
      onHint: (text) => showPlannerSnowmanHint(text, 3200),
    });

    if (!hydrateActivePlannerHint() && !hasShownInitialPlannerHint) {
      hasShownInitialPlannerHint = true;
      showPlannerSnowmanHint(SNOWMAN_HINTS.INITIAL, 3800);
    }
  }

  if (plannerWinterHeightObserver) {
    try {
      plannerWinterHeightObserver.disconnect();
    } catch {
      // Ignore disconnect errors
    }
    plannerWinterHeightObserver = null;
  }

  if (typeof ResizeObserver !== 'undefined') {
    plannerWinterHeightObserver = new ResizeObserver(() => {
      syncPlannerSnowfallCanvasHeight(card, inputShell, canvas);
    });
    plannerWinterHeightObserver.observe(card);
    plannerWinterHeightObserver.observe(inputShell);
  }
}

function applyPlannerWinterModeState(nextWinter) {
  if (typeof document === 'undefined') return;
  if (plannerWinterFadeOutTimer) {
    clearTimeout(plannerWinterFadeOutTimer);
    plannerWinterFadeOutTimer = null;
  }

  const card = document.getElementById('smart-recipe-finder');
  const inputWrap = document.getElementById('planner-rag-input-wrap');
  const inputShell = document.getElementById('planner-rag-input-shell');
  const toggleBtn = document.getElementById('planner-winter-toggle');

  if (toggleBtn) {
    toggleBtn.setAttribute('aria-pressed', nextWinter ? 'true' : 'false');
    toggleBtn.setAttribute(
      'title',
      nextWinter ? 'Winter Snow & Game: ON' : 'Winter Snow & Game: OFF'
    );
    toggleBtn.className = getPlannerWinterToggleClasses(nextWinter);
  }

  if (!card) {
    if (!nextWinter) cleanupPlannerWinterSnowfall();
    return;
  }

  card.setAttribute('data-winter-mode', nextWinter ? 'true' : 'false');

  if (nextWinter) {
    let atmosphere = card.querySelector('#planner-winter-atmosphere');
    if (!atmosphere) {
      card.insertAdjacentHTML('afterbegin', renderPlannerWinterAtmosphereHtml('opacity-0'));
      atmosphere = card.querySelector('#planner-winter-atmosphere');
    }
    let snowmanCanvas = inputWrap?.querySelector('#planner-snowman-canvas');
    let snowmanHitbox = inputWrap?.querySelector('#planner-snow-hitbox');
    if ((!snowmanCanvas || !snowmanHitbox) && inputWrap) {
      inputWrap.querySelector('#planner-snowman-canvas')?.remove();
      inputWrap.querySelector('#planner-snow-hitbox')?.remove();
      inputWrap.querySelector('#planner-snowman-hint')?.remove();
      inputWrap.insertAdjacentHTML('afterbegin', renderPlannerSnowmanLayerHtml('opacity-0'));
      snowmanCanvas = inputWrap.querySelector('#planner-snowman-canvas');
      snowmanHitbox = inputWrap.querySelector('#planner-snow-hitbox');
    }
    let cornerFrost = inputShell?.querySelector('#planner-winter-corner-frost');
    if (!cornerFrost && inputShell) {
      inputShell.insertAdjacentHTML('afterbegin', renderPlannerCornerFrostHtml('opacity-0'));
      cornerFrost = inputShell.querySelector('#planner-winter-corner-frost');
    }

    startPlannerSnowfallOnDom();

    requestAnimationFrame(() => {
      atmosphere?.classList.remove('opacity-0');
      atmosphere?.classList.add('opacity-100');
      snowmanCanvas?.classList.remove('opacity-0');
      snowmanCanvas?.classList.add('opacity-100');
      snowmanHitbox?.classList.remove('opacity-0');
      snowmanHitbox?.classList.add('opacity-100');
      cornerFrost?.classList.remove('opacity-0');
      cornerFrost?.classList.add('opacity-100');
    });
  } else {
    cleanupPlannerWinterSnowfall();
    const atmosphere = card.querySelector('#planner-winter-atmosphere');
    const snowmanCanvas = inputWrap?.querySelector('#planner-snowman-canvas');
    const snowmanHitbox = inputWrap?.querySelector('#planner-snow-hitbox');
    const snowmanHint = inputWrap?.querySelector('#planner-snowman-hint');
    const cornerFrost = inputShell?.querySelector('#planner-winter-corner-frost');

    atmosphere?.classList.remove('opacity-100');
    atmosphere?.classList.add('opacity-0');
    snowmanCanvas?.classList.remove('opacity-100');
    snowmanCanvas?.classList.add('opacity-0');
    snowmanHitbox?.classList.remove('opacity-100');
    snowmanHitbox?.classList.add('opacity-0');
    snowmanHint?.classList.remove('opacity-100');
    snowmanHint?.classList.add('opacity-0');
    cornerFrost?.classList.remove('opacity-100');
    cornerFrost?.classList.add('opacity-0');

    plannerWinterFadeOutTimer = setTimeout(() => {
      plannerWinterFadeOutTimer = null;
      if (!loadWinterModePref()) {
        atmosphere?.remove();
        snowmanCanvas?.remove();
        snowmanHitbox?.remove();
        snowmanHint?.remove();
        cornerFrost?.remove();
      }
    }, 290);
  }
}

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

function renderCompactPriorityFiltersRow(
  profile,
  { prefix = 'plan-rag', allergyDrawerOpen = false, compactInModal = false } = {}
) {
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
    <div class="${compactInModal ? 'space-y-2' : 'pt-2.5 border-t border-zinc-200/80 dark:border-[#232732] space-y-2.5'}">
      <div class="flex items-center gap-2 overflow-x-auto pb-0.5 scanner-thin-scroll">
        <span class="inline-flex items-center gap-1.5 text-xs font-bold text-zinc-600 dark:text-zinc-300 whitespace-nowrap shrink-0">
          <span class="w-2 h-2 rounded-full bg-[#B8F527]"></span>
          <span>Smart Priority Filters:</span>
        </span>

        <button
          type="button"
          data-${prefix}-toggle-allergy-drawer="1"
          aria-expanded="${allergyDrawerOpen}"
          class="min-h-[36px] sm:min-h-[34px] px-3 py-1.5 rounded-full text-xs font-semibold border inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
            prefs.hasAllergies
              ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/50'
              : 'bg-zinc-50 dark:bg-[#1B1E26] text-zinc-700 dark:text-zinc-200 border-zinc-200 dark:border-[#2D323F] hover:border-rose-400'
          }"
        >
          ${icon('alert', 'w-3.5 h-3.5')}
          <span>Allergy Trigger${prefs.hasAllergies ? `: ${esc(prefs.allergies.join(', '))}` : ''}</span>
        </button>

        ${conditionPills
          .map(
            (p) => `
          <button
            type="button"
            data-${prefix}-quick-cond="${esc(p.cond)}"
            aria-pressed="${p.active}"
            class="min-h-[36px] sm:min-h-[34px] px-3 py-1.5 rounded-full text-xs font-semibold border inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              p.active
                ? p.activeCls
                : 'bg-zinc-50 dark:bg-[#1B1E26] text-zinc-700 dark:text-zinc-200 border-zinc-200 dark:border-[#2D323F] hover:border-[#B8F527]'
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
        <div class="p-3 rounded-2xl bg-zinc-50 dark:bg-[#171A22] border border-zinc-200 dark:border-[#282D3A] space-y-2">
          <p class="text-xs font-semibold text-zinc-600 dark:text-zinc-300">
            Select Allergy Exclusions (conflicting recipes are flagged &amp; moved to bottom):
          </p>
          <div class="flex flex-wrap gap-1.5">
            ${ALLERGY_OPTIONS.map((alg) => {
              const active = prefs.allergies.includes(alg);
              return `
                <button
                  type="button"
                  data-${prefix}-quick-allergy="${esc(alg)}"
                  aria-pressed="${active}"
                  class="min-h-[34px] px-3 py-1 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                    active
                      ? 'bg-rose-500/20 text-rose-700 dark:text-rose-200 border-rose-500/60'
                      : 'bg-white dark:bg-[#1E222B] text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-[#2C313D] hover:border-rose-400'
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

function renderAutocompleteSuggestionsHTML(suggestions, { query = '', activeIdx = 0, category = 'all' } = {}) {
  const trimmed = String(query || '').trim();
  const catLabel =
    FOOD_KB_CATEGORIES.find((c) => c.id === category)?.label || 'All Foods';

  if (!suggestions.length) {
    return `
      <div class="p-4 text-center space-y-1">
        <p class="text-sm font-semibold text-zinc-800 dark:text-zinc-200">
          No matching food found for "${esc(trimmed)}"
        </p>
        <p class="text-xs text-zinc-500 dark:text-zinc-400">
          Try searching egg, korola, hilsha, rui, chicken, shak, dal, bhorta, pitha, or oats.
        </p>
      </div>
    `;
  }

  const headerText = trimmed
    ? `Top matches across 105+ foods`
    : category !== 'all'
      ? `Popular dishes in ${catLabel}`
      : `Popular Bangladeshi & daily dishes`;

  return `
    <div class="sticky top-0 z-10 px-3.5 py-2 border-b border-slate-200 dark:border-white/10 flex items-center justify-between gap-2 text-xs text-zinc-500 dark:text-zinc-400 bg-slate-50 dark:bg-[#141923]">
      <span class="font-semibold">${esc(headerText)}</span>
      <span class="hidden sm:inline text-[11px]">↑↓ navigate · Enter to open recipes</span>
    </div>
    <ul role="listbox" aria-label="Food suggestions" class="divide-y divide-zinc-100 dark:divide-[#20242E]">
      ${suggestions
        .map((hit, idx) => {
          const isHighlighted = idx === activeIdx;
          const food = hit.food;
          return `
            <li role="option" aria-selected="${isHighlighted}">
              <button
                type="button"
                data-rag-suggestion-id="${esc(food.id)}"
                data-rag-suggestion-idx="${idx}"
                data-rag-suggestion-dym="${hit.didYouMean ? '1' : '0'}"
                class="w-full min-h-[52px] px-3.5 py-2.5 text-left flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                  isHighlighted
                    ? 'bg-[#B8F527]/15 dark:bg-[#B8F527]/14'
                    : 'hover:bg-zinc-50 dark:hover:bg-[#1A1E27]'
                }"
              >
                <div class="flex items-center gap-3 min-w-0">
                  <div class="w-10 h-10 rounded-xl overflow-hidden border border-zinc-200 dark:border-[#2A2F3B] shrink-0 bg-zinc-100 dark:bg-[#1E222B]">
                    ${renderFoodImage(food.image, hit.englishName, 'w-full h-full object-cover')}
                  </div>
                  <div class="min-w-0">
                    <div class="flex flex-wrap items-center gap-1.5">
                      <span class="text-sm font-bold text-zinc-950 dark:text-white truncate">
                        ${esc(hit.englishName)}
                      </span>
                      ${
                        hit.didYouMean && trimmed
                          ? `<span class="px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/40 text-[11px] font-semibold text-amber-700 dark:text-amber-300 whitespace-nowrap">Did you mean?</span>`
                          : ''
                      }
                    </div>
                    <div class="flex flex-wrap items-center gap-1.5 text-xs text-zinc-500 dark:text-zinc-400">
                      ${hit.banglaName ? `<span class="font-medium text-zinc-700 dark:text-zinc-300">${esc(hit.banglaName)}</span><span>·</span>` : ''}
                      <span class="font-mono-num">${food.calories || 0} kcal · P ${food.proteinG || 0}g</span>
                    </div>
                  </div>
                </div>

                <div class="flex items-center gap-2 shrink-0">
                  <span class="hidden sm:inline-flex px-2.5 py-1 rounded-full bg-zinc-100 dark:bg-[#20242E] border border-zinc-200 dark:border-[#2E3340] text-[11px] font-semibold text-zinc-600 dark:text-zinc-300">
                    ${esc(food.category)}
                  </span>
                  <span class="text-xs font-bold text-[#587B07] dark:text-[#B8F527]">→</span>
                </div>
              </button>
            </li>
          `;
        })
        .join('')}
    </ul>
  `;
}

function renderPlannerRecipesModal({ state, plannerRag, selectedRagFood, activeDay }) {
  const slotLabel = plannerRag.mealSlot || 'Lunch';
  const didYouMeanQuery = String(plannerRag.didYouMeanQuery || '').trim();

  return `
    <div
      id="planner-recipes-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="planner-recipes-modal-title"
      style="backdrop-filter: blur(8px); -webkit-backdrop-filter: blur(8px);"
      class="fixed inset-0 z-[55] bg-black/75 flex items-center justify-center p-2.5 sm:p-5 overflow-hidden modal-backdrop-enter"
    >
      <div
        data-planner-recipes-panel
        class="relative w-full max-w-6xl max-h-[90vh] rounded-3xl bg-white dark:bg-[#131518] border border-zinc-200 dark:border-[#B8F527]/40 shadow-[0_24px_80px_rgba(0,0,0,0.72)] flex flex-col overflow-hidden modal-card-enter"
      >
        <!-- Sticky Modal Header -->
        <div class="shrink-0 px-4 sm:px-7 py-4 sm:py-5 border-b border-zinc-200 dark:border-[#24272F] bg-white/95 dark:bg-[#131518]/95 backdrop-blur-md space-y-3.5">
          <div class="flex items-start justify-between gap-3">
            <div class="min-w-0 space-y-1.5">
              <div class="flex flex-wrap items-center gap-2">
                <span class="px-2.5 py-1 rounded-full bg-[#B8F527]/15 border border-[#B8F527]/40 text-xs font-bold text-[#587B07] dark:text-[#B8F527] inline-flex items-center gap-1.5">
                  ${icon('sparkles', 'w-3.5 h-3.5')}
                  <span>Logging / Assigning to ${esc(activeDay)} · ${esc(slotLabel)}</span>
                </span>
                ${
                  didYouMeanQuery
                    ? `<span class="px-2.5 py-1 rounded-full bg-amber-500/15 border border-amber-500/40 text-xs font-semibold text-amber-700 dark:text-amber-300">
                        Showing closest match for "${esc(didYouMeanQuery)}"
                      </span>`
                    : ''
                }
              </div>
              <h2
                id="planner-recipes-modal-title"
                class="font-display text-xl sm:text-2xl lg:text-3xl font-bold text-zinc-950 dark:text-white leading-tight"
              >
                Priority-Ranked Menus for <span class="text-[#587B07] dark:text-[#B8F527]">${esc(selectedRagFood?.name || '')}</span>
              </h2>
            </div>

            <button
              type="button"
              data-action="close-planner-recipes-modal"
              aria-label="Close priority-ranked menus"
              title="Close (Esc)"
              class="min-w-[44px] min-h-[44px] px-3.5 rounded-full bg-zinc-100 dark:bg-[#1E222B] hover:bg-zinc-200 dark:hover:bg-[#282D3A] border border-zinc-300 dark:border-[#B8F527]/45 text-zinc-900 dark:text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 shrink-0 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8F527]"
            >
              ${icon('x', 'w-4 h-4')}
              <span class="hidden sm:inline">Close</span>
            </button>
          </div>

          <!-- Quick Controls Inside Modal Header: Target Slot + Live Priority Filters -->
          <div class="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pt-1">
            <div class="flex-1 min-w-0">
              ${renderCompactPriorityFiltersRow(state.profile, {
                prefix: 'plan-rag-modal',
                allergyDrawerOpen: Boolean(plannerRag.modalAllergyDrawerOpen),
                compactInModal: true,
              })}
            </div>

            <div class="flex items-center gap-2 shrink-0 self-start lg:self-center">
              <label for="planner-modal-slot" class="text-xs font-semibold text-zinc-600 dark:text-zinc-400 whitespace-nowrap">
                Target Slot:
              </label>
              <select
                id="planner-modal-slot"
                class="min-h-[40px] px-3.5 py-2 rounded-xl bg-zinc-100 dark:bg-[#1B1F27] border border-zinc-200 dark:border-[#2E3340] text-sm font-bold text-zinc-950 dark:text-white focus:outline-none focus:border-[#B8F527] cursor-pointer"
              >
                ${['Breakfast', 'Lunch', 'Snack', 'Dinner']
                  .map(
                    (slot) =>
                      `<option value="${slot}" ${slotLabel === slot ? 'selected' : ''}>${slot}</option>`
                  )
                  .join('')}
              </select>
            </div>
          </div>
        </div>

        <!-- Scrollable Modal Body with Ranked Recipe Cards -->
        <div class="flex-1 overflow-y-auto px-4 sm:px-7 py-5 scanner-thin-scroll">
          ${renderPrioritizedMenuCards(selectedRagFood, state.profile, {
            prefix: 'plan-rag-modal',
            selectedMealSlot: slotLabel,
            contextMode: 'planner',
            activePlannerDay: activeDay,
          })}
        </div>
      </div>
    </div>
  `;
}

let plannerDropdownClickBound = false;
let plannerBodyScrollLocked = false;
let plannerPreviousBodyOverflow = '';

function syncPlannerModalBodyLock(shouldLock) {
  if (typeof document === 'undefined') return;
  if (shouldLock && !plannerBodyScrollLocked) {
    plannerPreviousBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    plannerBodyScrollLocked = true;
  } else if (!shouldLock && plannerBodyScrollLocked) {
    document.body.style.overflow = plannerPreviousBodyOverflow;
    plannerBodyScrollLocked = false;
  }
}

export function renderPlannerView(state, ui = store.getUI()) {
  const realTodayShort = getRealTimeTodayShort();
  const activeDay = getActivePlannerDay(state);
  const plannerRag = ui?.plannerRag || {
    query: '',
    category: 'all',
    selectedFoodId: 'egg_curry',
    mealSlot: 'Lunch',
    filtersExpanded: false,
    allergyDrawerOpen: false,
    modalAllergyDrawerOpen: false,
    modalOpen: false,
    dropdownOpen: false,
    didYouMeanQuery: '',
  };
  const filtersExpanded = Boolean(plannerRag.filtersExpanded);
  const selectedRagFood =
    RAG_FOOD_ITEMS.find((f) => f.id === plannerRag.selectedFoodId) || RAG_FOOD_ITEMS[0];
  const initialSuggestions = fuzzySearchFoods(RAG_FOOD_ITEMS, {
    query: plannerRag.query || '',
    category: plannerRag.category || 'all',
    limit: 8,
  });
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
                <p class="text-[10px] font-medium text-zinc-500 dark:text-zinc-400">Protein</p>
                <p data-macro-val="protein" class="font-mono-num text-sm sm:text-[15px] font-bold text-[#15803D] dark:text-[#4ADE80]">${meal.proteinG}g</p>
              </div>
              <div>
                <p class="text-[10px] font-medium text-zinc-500 dark:text-zinc-400">Carbs</p>
                <p data-macro-val="carbs" class="font-mono-num text-sm sm:text-[15px] font-bold text-[#0284C7] dark:text-[#38BDF8]">${meal.carbsG}g</p>
              </div>
              <div>
                <p class="text-[10px] font-medium text-zinc-500 dark:text-zinc-400">Fat</p>
                <p data-macro-val="fat" class="font-mono-num text-sm sm:text-[15px] font-bold text-[#D97706] dark:text-[#FBBF24]">${meal.fatG}g</p>
              </div>
              <div>
                <p class="text-[10px] font-medium text-zinc-500 dark:text-zinc-400">Fiber</p>
                <p data-macro-val="fiber" class="font-mono-num text-sm sm:text-[15px] font-bold text-[#7E22CE] dark:text-[#C084FC]">${meal.fiberG}g</p>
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
                class="flex-1 min-h-[42px] py-2.5 px-3 rounded-xl border border-zinc-200 dark:border-[#2B2E36] bg-zinc-50 dark:bg-[#1B1D23] hover:border-[#B8F527] text-xs font-semibold text-zinc-900 dark:text-white inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
              >
                ${icon('swap', 'w-3.5 h-3.5')}
                <span>Swap</span>
              </button>
              <button
                type="button"
                data-log-planned="${slot.key}"
                class="flex-1 min-h-[42px] py-2.5 px-3 rounded-xl bg-[#B8F527] hover:bg-[#A8E51B] text-zinc-950 text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
              >
                ${icon('plus', 'w-3.5 h-3.5')}
                <span>Log</span>
              </button>
            </div>
            ${renderMealActionStrip({
              scopeKey: `planner:${activeDay}:${slot.key}`,
              recipeAttr: `data-planned-recipe="${slot.key}"`,
              purchaseAttr: `data-planned-purchase="${slot.key}"`,
              dateTitle: meal.name,
              ui,
            })}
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

      <!-- Smart Recipe Finder (Directly Below Adaptive Meal Planner Header, Click-to-Expand Filters + Winter Snowfall) -->
      ${(() => {
        const isWinterMode = loadWinterModePref();
        return `
      <section
        id="smart-recipe-finder"
        data-winter-mode="${isWinterMode ? 'true' : 'false'}"
        class="planner-winter-card relative overflow-visible z-30 rounded-3xl bg-white dark:bg-[#131518] border p-4 sm:p-5"
      >
        ${isWinterMode ? renderPlannerWinterAtmosphereHtml() : ''}

        <!-- Part 1: Always-Visible Compact Header & Search Bar -->
        <div class="space-y-3.5">
          <!-- Row 1: Short Title + 1-Line Subtitle + Target Slot Selector -->
          <div class="relative z-20 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div class="min-w-0">
              <div class="flex items-center gap-2">
                <span class="w-7 h-7 rounded-xl bg-[#B8F527]/15 border border-[#B8F527]/40 text-[#587B07] dark:text-[#B8F527] inline-flex items-center justify-center shrink-0">
                  ${icon('sparkles', 'w-4 h-4')}
                </span>
                <h2 class="font-display text-lg sm:text-xl font-bold text-zinc-950 dark:text-white leading-tight">
                  Smart Recipe Finder
                </h2>
              </div>
              <p class="text-sm text-zinc-600 dark:text-zinc-400 mt-1">
                Search 105+ dishes in English, Bangla, or Banglish to get health-matched recipes
              </p>
            </div>

            <div class="flex items-center gap-2 shrink-0 self-start sm:self-center">
              <span class="px-2.5 py-1 rounded-full bg-zinc-100/90 dark:bg-[#1C2029]/90 border border-zinc-200 dark:border-[#2C313E] text-xs font-bold text-[#587B07] dark:text-[#B8F527] whitespace-nowrap">
                ${esc(activeDay)} · ${esc(plannerRag.mealSlot || 'Lunch')}
              </span>
              <label for="planner-rag-slot" class="sr-only">Target Slot</label>
              <select
                id="planner-rag-slot"
                aria-label="Target meal slot"
                class="min-h-[44px] px-3.5 py-2 rounded-xl bg-zinc-100/95 dark:bg-[#1B1F27]/95 border border-zinc-200 dark:border-[#2E3340] text-sm font-bold text-zinc-950 dark:text-white focus:outline-none focus:border-[#B8F527] cursor-pointer"
              >
                ${['Breakfast', 'Lunch', 'Snack', 'Dinner']
                  .map(
                    (slot) =>
                      `<option value="${slot}" ${(plannerRag.mealSlot || 'Lunch') === slot ? 'selected' : ''}>${slot}</option>`
                  )
                  .join('')}
              </select>
            </div>
          </div>

          <!-- Row 2: Google-Style Fuzzy Autocomplete Search Bar + Winter Snow Cap + Neon Lime Search Button -->
          <div id="planner-rag-search-wrap" class="relative z-40 pt-1">
            <form id="planner-rag-search-form" class="flex flex-col sm:flex-row items-stretch gap-2.5" autocomplete="off">
              <div id="planner-rag-input-wrap" class="relative flex-1 min-w-0">
                ${isWinterMode ? renderPlannerSnowmanLayerHtml() : ''}
                <div
                  id="planner-rag-input-shell"
                  class="planner-winter-input-pill flex items-center min-h-[46px] w-full"
                >
                  ${isWinterMode ? renderPlannerCornerFrostHtml() : ''}
                  <span class="relative z-10 pl-3.5 text-zinc-400 pointer-events-none shrink-0">
                    ${icon('search', 'w-4 h-4')}
                  </span>
                  <input
                    id="planner-rag-search"
                    type="text"
                    role="combobox"
                    aria-autocomplete="list"
                    aria-expanded="${Boolean(plannerRag.dropdownOpen)}"
                    aria-controls="planner-rag-dropdown"
                    autocomplete="off"
                    value="${esc(plannerRag.query || '')}"
                    placeholder="Type any food (e.g., egg, korola, hilsha, rui, shak, oats)..."
                    class="relative z-10 flex-1 min-w-0 bg-transparent border-0 pl-2.5 pr-2 py-2.5 text-sm text-zinc-950 dark:text-white placeholder:text-zinc-500 dark:placeholder:text-zinc-400 focus:outline-none"
                  />
                  <div class="relative z-10 flex items-center gap-1 pr-2 shrink-0">
                    <button
                      type="button"
                      id="planner-rag-clear-btn"
                      aria-label="Clear search query"
                      class="${plannerRag.query ? 'flex' : 'hidden'} w-8 h-8 rounded-full items-center justify-center text-zinc-500 hover:text-zinc-950 dark:hover:text-white hover:bg-zinc-200/70 dark:hover:bg-[#262B37] transition-colors cursor-pointer shrink-0"
                    >
                      ${icon('x', 'w-4 h-4')}
                    </button>
                    <button
                      type="button"
                      id="planner-winter-toggle"
                      data-action="toggle-planner-winter-mode"
                      aria-label="Toggle winter snowfall and snowman game"
                      aria-pressed="${isWinterMode ? 'true' : 'false'}"
                      title="${isWinterMode ? 'Winter Snow & Game: ON' : 'Winter Snow & Game: OFF'}"
                      class="${getPlannerWinterToggleClasses(isWinterMode)}"
                    >
                      ${icon('snowflake', 'w-4 h-4')}
                    </button>
                  </div>
                </div>
              </div>

              <button
                type="submit"
                id="planner-rag-search-btn"
                class="planner-winter-search-btn min-h-[46px] px-6 py-2.5 rounded-2xl bg-[#B8FF2C] hover:bg-[#A8E51B] text-zinc-950 text-sm font-extrabold inline-flex items-center justify-center gap-2 shadow-sm transition-all duration-200 cursor-pointer shrink-0"
              >
                ${icon('search', 'w-4 h-4')}
                <span>Search</span>
              </button>
            </form>

            <!-- Floating Google-Style Fuzzy Autocomplete Dropdown (Outside overflow-hidden Atmosphere & Above Filters/Lower Sections) -->
            <div
              id="planner-rag-dropdown"
              class="${plannerRag.dropdownOpen ? '' : 'hidden'} absolute left-0 right-0 top-full mt-2 z-50 rounded-2xl bg-white dark:bg-[#0F131A] border border-slate-200 dark:border-white/12 shadow-2xl dark:shadow-[0_20px_50px_rgba(0,0,0,0.85)] max-h-[360px] overflow-y-auto scanner-thin-scroll"
            >
              ${renderAutocompleteSuggestionsHTML(initialSuggestions, {
                query: plannerRag.query || '',
                activeIdx: 0,
                category: plannerRag.category || 'all',
              })}
            </div>
          </div>
        </div>`;
      })()}

        <!-- Part 2: Click-to-Expand Lower Panel (Categories + Smart Priority Filters) -->
        <div
          id="planner-rag-filters-drawer"
          data-expanded="${filtersExpanded ? 'true' : 'false'}"
          aria-hidden="${filtersExpanded ? 'false' : 'true'}"
          class="relative z-10 grid transition-[grid-template-rows,opacity] duration-[220ms] ease-out ${
            filtersExpanded
              ? 'grid-rows-[1fr] opacity-100'
              : 'grid-rows-[0fr] opacity-0 pointer-events-none'
          }"
        >
          <div class="overflow-hidden">
            <div class="pt-3.5 mt-3.5 border-t border-zinc-200/80 dark:border-[#242832] space-y-2.5">
              <div class="flex items-center justify-between gap-2">
                <p class="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">
                  Browse categories &amp; health priority filters
                </p>
                <button
                  type="button"
                  id="planner-rag-collapse-filters"
                  class="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold text-zinc-500 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-[#1D212B] transition-colors cursor-pointer whitespace-nowrap"
                >
                  <span>Hide Filters</span>
                  ${icon('chevronUp', 'w-3.5 h-3.5')}
                </button>
              </div>

              <div
                class="flex items-center gap-1.5 overflow-x-auto pb-1 scanner-thin-scroll"
                aria-label="Food categories"
              >
                ${FOOD_KB_CATEGORIES.map((cat) => {
                  const active = (plannerRag.category || 'all') === cat.id;
                  return `
                    <button
                      type="button"
                      data-planner-rag-cat="${esc(cat.id)}"
                      aria-pressed="${active}"
                      class="min-h-[36px] px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 border transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#B8F527] text-zinc-950 border-[#B8F527] font-bold shadow-sm'
                          : 'bg-zinc-50 dark:bg-[#181B22] text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-[#272C36] hover:border-[#B8F527]'
                      }"
                    >${esc(cat.label)}</button>
                  `;
                }).join('')}
              </div>

              ${renderCompactPriorityFiltersRow(state.profile, {
                prefix: 'plan-rag',
                allergyDrawerOpen: Boolean(plannerRag.allergyDrawerOpen),
              })}
            </div>
          </div>
        </div>
      </section>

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

      <!-- 4 Meal Cards Grid (Page Ends Cleanly Right After These 4 Cards) -->
      <div class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-5">
        ${mealCards}
      </div>

      ${
        plannerRag.modalOpen
          ? renderPlannerRecipesModal({
              state,
              plannerRag,
              selectedRagFood,
              activeDay,
            })
          : ''
      }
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
      const scopeKey = `planner:${day}:${slot}`;
      const targetDateISO = getSelectedMealDate(scopeKey);
      const saved = await store.addFoodLog({
        name: meal.name,
        mealType: slotTitle,
        dateISO: targetDateISO,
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
        showToast(
          formatLoggedToast({
            name: meal.name,
            mealType: slotTitle,
            dateISO: targetDateISO,
          })
        );
      }
    })
  );

  // Open Dedicated Recipe Popup from any of the 4 Daily Planned Meal Cards
  root.querySelectorAll('[data-planned-recipe]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const slot = btn.getAttribute('data-planned-recipe');
      const day = getActivePlannerDay();
      const meal = store.getState().mealPlan.days?.[day]?.[slot];
      if (!meal) return;
      const slotTitle = slot.charAt(0).toUpperCase() + slot.slice(1);
      const scopeKey = `planner:${day}:${slot}`;
      const resolved = resolveMealForRecipeModal(meal, store.getState().profile);
      if (resolved) {
        openRecipeModal(resolved, {
          mealSlot: slotTitle,
          foodTitle: meal.name,
          dateISO: getSelectedMealDate(scopeKey),
          dateScopeKey: scopeKey,
        });
      }
    })
  );

  // Open Dedicated Purchase Popup from any of the 4 Daily Planned Meal Cards
  root.querySelectorAll('[data-planned-purchase]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const slot = btn.getAttribute('data-planned-purchase');
      const day = getActivePlannerDay();
      const meal = store.getState().mealPlan.days?.[day]?.[slot];
      if (!meal) return;
      const slotTitle = slot.charAt(0).toUpperCase() + slot.slice(1);
      const scopeKey = `planner:${day}:${slot}`;
      const resolved = resolveMealForRecipeModal(meal, store.getState().profile);
      if (resolved) {
        openPurchaseModal(resolved, {
          mealSlot: slotTitle,
          foodTitle: meal.name,
          dateISO: getSelectedMealDate(scopeKey),
          dateScopeKey: scopeKey,
        });
      }
    })
  );

  // Sync body scroll lock cleanly with modal open state
  const currentPlannerRag = store.getUI().plannerRag || {};
  syncPlannerModalBodyLock(Boolean(currentPlannerRag.modalOpen));

  // Sync Smart Recipe Finder Winter Snowfall lifecycle strictly (0% CPU/GPU when OFF or away)
  if (loadWinterModePref()) {
    startPlannerSnowfallOnDom();
  } else {
    cleanupPlannerWinterSnowfall();
  }

  // Listen once for cross-surface winter toggle events from AI Copilot
  if (!plannerWinterSyncBound && typeof window !== 'undefined') {
    plannerWinterSyncBound = true;
    window.addEventListener(WINTER_MODE_EVENT_NAME, (e) => {
      if (e?.detail?.source === 'planner') return;
      const enabled =
        typeof e?.detail?.enabled === 'boolean' ? e.detail.enabled : loadWinterModePref();
      applyPlannerWinterModeState(enabled);
    });
  }

  const plannerWinterToggleBtn = root.querySelector('#planner-winter-toggle');
  plannerWinterToggleBtn?.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    const nextWinter = !loadWinterModePref();
    emitWinterModeChange(nextWinter, 'planner');
    applyPlannerWinterModeState(nextWinter);
  });

  const searchForm = root.querySelector('#planner-rag-search-form');
  const searchInput = root.querySelector('#planner-rag-search');
  const clearBtn = root.querySelector('#planner-rag-clear-btn');
  const dropdown = root.querySelector('#planner-rag-dropdown');
  const filtersDrawer = root.querySelector('#planner-rag-filters-drawer');
  const collapseFiltersBtn = root.querySelector('#planner-rag-collapse-filters');

  let activeSuggestions = fuzzySearchFoods(RAG_FOOD_ITEMS, {
    query: searchInput?.value || currentPlannerRag.query || '',
    category: currentPlannerRag.category || 'all',
    limit: 8,
  });
  let activeHighlightIdx = 0;

  const setFiltersDrawerExpanded = (expanded) => {
    const drawerEl = filtersDrawer || document.getElementById('planner-rag-filters-drawer');
    if (drawerEl) {
      drawerEl.setAttribute('data-expanded', expanded ? 'true' : 'false');
      drawerEl.setAttribute('aria-hidden', expanded ? 'false' : 'true');
      drawerEl.classList.toggle('grid-rows-[1fr]', expanded);
      drawerEl.classList.toggle('opacity-100', expanded);
      drawerEl.classList.toggle('grid-rows-[0fr]', !expanded);
      drawerEl.classList.toggle('opacity-0', !expanded);
      drawerEl.classList.toggle('pointer-events-none', !expanded);
    }
    if (store.getUI().plannerRag) {
      store.getUI().plannerRag.filtersExpanded = expanded;
      if (!expanded) {
        store.getUI().plannerRag.allergyDrawerOpen = false;
      }
    }
  };

  const openRecipesModalForFood = (food, { didYouMeanQuery = '' } = {}) => {
    if (!food) {
      showToast('No matching food found — try egg, korola, hilsha, rui, shak, or oats.');
      return;
    }
    const latest = store.getUI().plannerRag || {};
    syncPlannerModalBodyLock(true);
    store.setUI({
      plannerRag: {
        ...latest,
        query: searchInput ? searchInput.value : latest.query || '',
        selectedFoodId: food.id,
        dropdownOpen: false,
        modalOpen: true,
        didYouMeanQuery: didYouMeanQuery || '',
      },
    });
  };

  const closeRecipesModal = () => {
    const latest = store.getUI().plannerRag || {};
    syncPlannerModalBodyLock(false);
    store.setUI({
      plannerRag: {
        ...latest,
        modalOpen: false,
        modalAllergyDrawerOpen: false,
      },
    });
  };

  const hideDropdown = () => {
    if (!dropdown) return;
    dropdown.classList.add('hidden');
    searchInput?.setAttribute('aria-expanded', 'false');
    if (store.getUI().plannerRag) {
      store.getUI().plannerRag.dropdownOpen = false;
    }
  };

  const collapseSmartRecipeFinder = () => {
    hideDropdown();
    setFiltersDrawerExpanded(false);
  };

  const bindDropdownItemClicks = () => {
    dropdown?.querySelectorAll('[data-rag-suggestion-id]').forEach((btn) => {
      btn.addEventListener('mousedown', (e) => {
        // Prevent input blur before click registers
        e.preventDefault();
      });
      btn.addEventListener('click', () => {
        const foodId = btn.getAttribute('data-rag-suggestion-id');
        const isDym = btn.getAttribute('data-rag-suggestion-dym') === '1';
        const food = RAG_FOOD_ITEMS.find((f) => f.id === foodId);
        if (!food) return;
        const typedQuery = String(searchInput?.value || '').trim();
        if (searchInput) {
          searchInput.value = food.shortEn || food.name;
        }
        openRecipesModalForFood(food, {
          didYouMeanQuery: isDym && typedQuery ? typedQuery : '',
        });
      });
    });
  };

  const refreshDropdown = ({ show = true, resetHighlight = true } = {}) => {
    if (!dropdown) return;
    const curQuery = searchInput ? searchInput.value : store.getUI().plannerRag?.query || '';
    const curCat = store.getUI().plannerRag?.category || 'all';
    if (store.getUI().plannerRag) {
      store.getUI().plannerRag.query = curQuery;
    }

    if (clearBtn) {
      clearBtn.classList.toggle('hidden', !curQuery.trim());
      clearBtn.classList.toggle('flex', Boolean(curQuery.trim()));
    }

    let hits = fuzzySearchFoods(RAG_FOOD_ITEMS, {
      query: curQuery,
      category: curCat,
      limit: 8,
    });
    if (hits.length === 0 && curQuery.trim() && curCat !== 'all') {
      hits = fuzzySearchFoods(RAG_FOOD_ITEMS, {
        query: curQuery,
        category: 'all',
        limit: 8,
      });
    }
    activeSuggestions = hits;
    if (resetHighlight) {
      activeHighlightIdx = 0;
    } else if (activeSuggestions.length > 0) {
      activeHighlightIdx =
        ((activeHighlightIdx % activeSuggestions.length) + activeSuggestions.length) %
        activeSuggestions.length;
    }

    dropdown.innerHTML = renderAutocompleteSuggestionsHTML(activeSuggestions, {
      query: curQuery,
      activeIdx: activeHighlightIdx,
      category: curCat,
    });
    bindDropdownItemClicks();

    if (show) {
      clearPlannerSnowmanHint();
      dropdown.classList.remove('hidden');
      searchInput?.setAttribute('aria-expanded', 'true');
      if (store.getUI().plannerRag) {
        store.getUI().plannerRag.dropdownOpen = true;
      }
    } else {
      hideDropdown();
    }
  };

  if (currentPlannerRag.dropdownOpen && dropdown) {
    bindDropdownItemClicks();
  }

  searchInput?.addEventListener('focus', () => {
    setFiltersDrawerExpanded(true);
    const hasQuery = Boolean(String(searchInput.value || '').trim());
    refreshDropdown({ show: hasQuery, resetHighlight: true });
  });

  searchInput?.addEventListener('click', () => {
    setFiltersDrawerExpanded(true);
    const hasQuery = Boolean(String(searchInput.value || '').trim());
    refreshDropdown({ show: hasQuery, resetHighlight: false });
  });

  searchInput?.addEventListener('input', () => {
    setFiltersDrawerExpanded(true);
    const hasQuery = Boolean(String(searchInput.value || '').trim());
    refreshDropdown({ show: hasQuery, resetHighlight: true });
  });

  collapseFiltersBtn?.addEventListener('click', () => {
    collapseSmartRecipeFinder();
    if (document.activeElement === searchInput) {
      searchInput?.blur();
    }
  });

  searchInput?.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setFiltersDrawerExpanded(true);
      if (dropdown?.classList.contains('hidden')) {
        refreshDropdown({ show: true, resetHighlight: true });
      } else if (activeSuggestions.length > 0) {
        activeHighlightIdx = (activeHighlightIdx + 1) % activeSuggestions.length;
        refreshDropdown({ show: true, resetHighlight: false });
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (activeSuggestions.length > 0) {
        activeHighlightIdx =
          (activeHighlightIdx - 1 + activeSuggestions.length) % activeSuggestions.length;
        refreshDropdown({ show: true, resetHighlight: false });
      }
    } else if (e.key === 'Escape') {
      const isDropdownVisible = dropdown && !dropdown.classList.contains('hidden');
      const isDrawerOpen = Boolean(store.getUI().plannerRag?.filtersExpanded);
      if (isDropdownVisible || isDrawerOpen) {
        e.preventDefault();
        e.stopPropagation();
        collapseSmartRecipeFinder();
        searchInput?.blur();
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const rawQuery = String(searchInput.value || '').trim();
      const isDropdownVisible = dropdown && !dropdown.classList.contains('hidden');
      if (isDropdownVisible && activeSuggestions[activeHighlightIdx]) {
        const picked = activeSuggestions[activeHighlightIdx];
        openRecipesModalForFood(picked.food, {
          didYouMeanQuery: picked.didYouMean && rawQuery ? rawQuery : '',
        });
        return;
      }
      const best = resolveBestFuzzyFood(RAG_FOOD_ITEMS, {
        query: rawQuery,
        category: store.getUI().plannerRag?.category || 'all',
        fallbackFoodId: store.getUI().plannerRag?.selectedFoodId,
      });
      openRecipesModalForFood(best.food, {
        didYouMeanQuery: best.didYouMean ? best.originalQuery : '',
      });
    }
  });

  searchForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    const rawQuery = String(searchInput?.value || '').trim();
    const best = resolveBestFuzzyFood(RAG_FOOD_ITEMS, {
      query: rawQuery,
      category: store.getUI().plannerRag?.category || 'all',
      fallbackFoodId: store.getUI().plannerRag?.selectedFoodId,
    });
    openRecipesModalForFood(best.food, {
      didYouMeanQuery: best.didYouMean ? best.originalQuery : '',
    });
  });

  clearBtn?.addEventListener('click', () => {
    if (searchInput) {
      searchInput.value = '';
      searchInput.focus();
    }
    setFiltersDrawerExpanded(true);
    refreshDropdown({ show: false, resetHighlight: true });
  });

  // Clicking outside #smart-recipe-finder collapses both the autocomplete dropdown and expandable filter drawer
  if (!plannerDropdownClickBound && typeof document !== 'undefined') {
    plannerDropdownClickBound = true;
    document.addEventListener('click', (e) => {
      const wrap = document.getElementById('smart-recipe-finder');
      if (!wrap) return;
      const path = typeof e.composedPath === 'function' ? e.composedPath() : [];
      const clickedInside =
        wrap.contains(e.target) ||
        path.some((node) => node && node.id === 'smart-recipe-finder');
      if (clickedInside) return;
      const dd = document.getElementById('planner-rag-dropdown');
      const drawer = document.getElementById('planner-rag-filters-drawer');
      if (dd && !dd.classList.contains('hidden')) {
        dd.classList.add('hidden');
        document.getElementById('planner-rag-search')?.setAttribute('aria-expanded', 'false');
        if (store.getUI().plannerRag) {
          store.getUI().plannerRag.dropdownOpen = false;
        }
      }
      if (drawer && drawer.getAttribute('data-expanded') === 'true') {
        drawer.setAttribute('data-expanded', 'false');
        drawer.setAttribute('aria-hidden', 'true');
        drawer.classList.remove('grid-rows-[1fr]', 'opacity-100');
        drawer.classList.add('grid-rows-[0fr]', 'opacity-0', 'pointer-events-none');
        if (store.getUI().plannerRag) {
          store.getUI().plannerRag.filtersExpanded = false;
          store.getUI().plannerRag.allergyDrawerOpen = false;
        }
      }
    });
  }

  // Category chips keep the expandable filter drawer open and update active category filter
  root.querySelectorAll('[data-planner-rag-cat]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const cat = btn.getAttribute('data-planner-rag-cat') || 'all';
      const cur = store.getUI().plannerRag || {};
      const currentQuery = searchInput ? searchInput.value : cur.query || '';
      const hasQuery = Boolean(String(currentQuery || '').trim());
      store.setUI({
        plannerRag: {
          ...cur,
          query: currentQuery,
          category: cat,
          filtersExpanded: true,
          dropdownOpen: hasQuery,
        },
      });
    })
  );

  // Target Slot selector (synced between compact bar and modal header)
  const handleSlotChange = (nextSlot) => {
    const cur = store.getUI().plannerRag || {};
    store.setUI({
      plannerRag: {
        ...cur,
        mealSlot: nextSlot,
      },
    });
  };

  root.querySelector('#planner-rag-slot')?.addEventListener('change', (e) => {
    handleSlotChange(e.target.value);
  });

  root.querySelector('#planner-modal-slot')?.addEventListener('change', (e) => {
    handleSlotChange(e.target.value);
  });

  // Close Priority-Ranked Menus Modal (Close X button or clicking blurred backdrop)
  root.querySelectorAll('[data-action="close-planner-recipes-modal"]').forEach((btn) =>
    btn.addEventListener('click', () => {
      closeRecipesModal();
    })
  );

  const recipesModal = root.querySelector('#planner-recipes-modal');
  recipesModal?.addEventListener('click', (e) => {
    if (e.target === recipesModal) {
      closeRecipesModal();
    }
  });

  const activeRagFood =
    RAG_FOOD_ITEMS.find((f) => f.id === store.getUI().plannerRag?.selectedFoodId) ||
    RAG_FOOD_ITEMS[0];

  // Bind Smart Priority Filter bar inside the compact Smart Recipe Finder widget
  bindSmartFoodMenuEvents(root, {
    prefix: 'plan-rag',
    foodItem: activeRagFood,
    getMealSlot: () => store.getUI().plannerRag?.mealSlot || 'Lunch',
    onToggleAllergyDrawer: () => {
      const latest = store.getUI().plannerRag || {};
      store.setUI({
        plannerRag: {
          ...latest,
          filtersExpanded: true,
          allergyDrawerOpen: !latest.allergyDrawerOpen,
        },
      });
    },
  });

  // Bind Priority Filters + Recipe Cards inside the Priority-Ranked Menus Popup Modal
  if (store.getUI().plannerRag?.modalOpen) {
    bindSmartFoodMenuEvents(root, {
      prefix: 'plan-rag-modal',
      foodItem: activeRagFood,
      getMealSlot: () => store.getUI().plannerRag?.mealSlot || 'Lunch',
      onToggleAllergyDrawer: () => {
        const latest = store.getUI().plannerRag || {};
        store.setUI({
          plannerRag: {
            ...latest,
            modalAllergyDrawerOpen: !latest.modalAllergyDrawerOpen,
          },
        });
      },
      onAssignToPlanner: (menu) => {
        const day = getActivePlannerDay();
        const slotLabel = store.getUI().plannerRag?.mealSlot || menu.mealType || 'Lunch';
        store.assignCustomMealToPlan(day, slotLabel.toLowerCase(), menu);
        closeRecipesModal();
        showToast(`Assigned ${menu.name} to ${day} ${slotLabel}`);
      },
    });
  }
}
