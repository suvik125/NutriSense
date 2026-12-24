// src/components/mealActionStrip.js
// Reusable 3-button horizontal action strip (Recipe | Date | Purchase) + Date Picker Popover
// Used identically across Meal Plan cards, Smart Recipe Finder popup, Scanner main bar, and Scanner Personalized Menus popup.

import { icon } from './icons.js';
import { store } from '../state/store.js';
import {
  formatReadableDate,
  formatShortDateLabel,
  getRealTodayISO,
  getShiftedDateISO,
  isTodayDateISO,
  normalizeLogDateISO,
} from '../utils/mealDateUtils.js';

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Resolves the active YYYY-MM-DD logging date for a specific card/action scope,
 * defaulting to the user's real local system date.
 */
export function getSelectedMealDate(scopeKey, ui = store.getUI()) {
  const stored = scopeKey ? ui?.mealActionDates?.[scopeKey] : null;
  return normalizeLogDateISO(stored);
}

/**
 * Persists a chosen YYYY-MM-DD date for the given scopeKey and syncs any open Recipe/Purchase modal.
 */
export function setSelectedMealDate(scopeKey, dateISO) {
  if (!scopeKey) return;
  const safeISO = normalizeLogDateISO(dateISO);
  const ui = store.getUI();
  const nextDates = {
    ...(ui.mealActionDates || {}),
    [scopeKey]: safeISO,
  };
  const nextPatch = {
    mealActionDates: nextDates,
  };

  if (ui.mealDatePicker?.open && ui.mealDatePicker.scopeKey === scopeKey) {
    nextPatch.mealDatePicker = {
      ...ui.mealDatePicker,
      dateISO: safeISO,
    };
  }

  if (ui.recipeModal?.open && ui.recipeModal.dateScopeKey === scopeKey) {
    nextPatch.recipeModal = {
      ...ui.recipeModal,
      dateISO: safeISO,
    };
  }

  store.setUI(nextPatch);
}

export function openMealDatePicker({ scopeKey, title = 'Select Log Date', dateISO = '' } = {}) {
  if (!scopeKey) return;
  const current = normalizeLogDateISO(dateISO || getSelectedMealDate(scopeKey));
  store.setUI({
    mealDatePicker: {
      open: true,
      scopeKey,
      title: String(title || 'Select Log Date').trim(),
      dateISO: current,
    },
  });
}

export function closeMealDatePicker() {
  const cur = store.getUI().mealDatePicker;
  if (!cur?.open) return;
  store.setUI({
    mealDatePicker: {
      ...cur,
      open: false,
    },
  });
}

/**
 * Renders ONE consistent 3-column horizontal button row:
 *   [ Recipe ]  |  [ Date (e.g. 24 Dec) ]  |  [ Purchase ]
 */
export function renderMealActionStrip({
  scopeKey,
  recipeAttr = '',
  purchaseAttr = '',
  dateTitle = 'Choose meal log date',
  ui = store.getUI(),
  pillShape = false,
} = {}) {
  const selectedISO = getSelectedMealDate(scopeKey, ui);
  const shortLabel = formatShortDateLabel(selectedISO);
  const isCustomDate = !isTodayDateISO(selectedISO);
  const radiusCls = pillShape ? 'rounded-full' : 'rounded-xl';

  const baseBtnCls = `min-h-[42px] px-1.5 py-2 ${radiusCls} text-[11px] font-semibold tracking-tight inline-flex items-center justify-center gap-1 transition-colors cursor-pointer whitespace-nowrap min-w-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8F527]`;

  const standardSurfaceCls =
    'border border-zinc-200 dark:border-[#2E3441] bg-zinc-50 dark:bg-[#191C23] hover:border-[#B8F527] text-zinc-900 dark:text-zinc-100';

  const dateSurfaceCls = isCustomDate
    ? 'border border-[#658C0A] dark:border-[#B8F527] bg-[#B8F527]/18 dark:bg-[#B8F527]/14 text-[#4D7C0F] dark:text-[#B8F527] font-bold shadow-[0_0_12px_rgba(184,245,39,0.16)]'
    : standardSurfaceCls;

  return `
    <div class="grid grid-cols-[minmax(0,0.92fr)_minmax(0,0.98fr)_minmax(0,1.1fr)] gap-1.5" data-meal-action-strip="${esc(scopeKey)}">
      <button
        type="button"
        ${recipeAttr}
        aria-label="Open recipe for ${esc(dateTitle)}"
        class="${baseBtnCls} ${standardSurfaceCls}"
      >
        ${icon('chef', 'w-3.5 h-3.5 shrink-0 text-[#587B07] dark:text-[#B8F527]')}
        <span>Recipe</span>
      </button>

      <button
        type="button"
        data-meal-date-trigger="${esc(scopeKey)}"
        data-meal-date-title="${esc(dateTitle)}"
        data-selected-date="${esc(selectedISO)}"
        aria-label="Choose log date (${esc(shortLabel)})"
        title="${isCustomDate ? `Logging to ${esc(formatReadableDate(selectedISO))} — click to change or reset to Today` : `Logging to Today (${esc(shortLabel)}) — click to pick another date`}"
        class="${baseBtnCls} ${dateSurfaceCls}"
      >
        ${icon('calendar', `w-3.5 h-3.5 shrink-0 ${isCustomDate ? 'text-[#587B07] dark:text-[#B8F527]' : 'text-zinc-500 dark:text-zinc-400'}`)}
        <span class="font-mono-num">${esc(shortLabel)}</span>
      </button>

      <button
        type="button"
        ${purchaseAttr}
        aria-label="Open purchase ingredients for ${esc(dateTitle)}"
        class="${baseBtnCls} ${standardSurfaceCls}"
      >
        ${icon('shoppingBag', 'w-3.5 h-3.5 shrink-0 text-rose-500 dark:text-rose-400')}
        <span>Purchase</span>
      </button>
    </div>
  `;
}

/**
 * Renders a sleek full-width pill Date button (used in Scanner Column 3 bottom action bar)
 * with live local system date, Neon Lime highlight on non-today dates, and a 1-tap Reset to Today action.
 */
export function renderStandaloneMealDateButton({
  scopeKey,
  dateTitle = 'Choose meal log date',
  ui = store.getUI(),
} = {}) {
  const selectedISO = getSelectedMealDate(scopeKey, ui);
  const shortLabel = formatShortDateLabel(selectedISO);
  const isCustomDate = !isTodayDateISO(selectedISO);

  const btnSurfaceCls = isCustomDate
    ? 'border-[#658C0A] dark:border-[#B8F527] bg-[#B8F527]/15 dark:bg-[#B8F527]/12 text-[#4D7C0F] dark:text-[#B8F527] shadow-[0_0_12px_rgba(184,245,39,0.16)]'
    : 'border-zinc-200 dark:border-[#2C3038] bg-zinc-50 dark:bg-[#191C23] hover:border-[#B8F527] text-zinc-800 dark:text-zinc-200';

  return `
    <div class="flex items-center gap-2" data-standalone-meal-date="${esc(scopeKey)}">
      <button
        type="button"
        data-meal-date-trigger="${esc(scopeKey)}"
        data-meal-date-title="${esc(dateTitle)}"
        data-selected-date="${esc(selectedISO)}"
        aria-label="Log Date: ${esc(shortLabel)} — click to change"
        title="${isCustomDate ? `Logging to ${esc(formatReadableDate(selectedISO))} — click to change` : `Logging to Today (${esc(shortLabel)}) — click to pick another date`}"
        class="flex-1 min-h-[42px] py-2 px-4 rounded-full border text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8F527] ${btnSurfaceCls}"
      >
        ${icon('calendar', `w-3.5 h-3.5 shrink-0 ${isCustomDate ? 'text-[#587B07] dark:text-[#B8F527]' : 'text-zinc-500 dark:text-zinc-400'}`)}
        <span>Log Date: <strong class="font-mono-num">${esc(shortLabel)}</strong></span>
        <span class="text-[11px] font-medium ${isCustomDate ? 'text-[#587B07] dark:text-[#B8F527]/90' : 'text-zinc-500 dark:text-zinc-400'}">· ${isCustomDate ? 'Custom' : 'Change'}</span>
      </button>

      ${
        isCustomDate
          ? `
        <button
          type="button"
          data-meal-date-reset="${esc(scopeKey)}"
          aria-label="Reset log date to Today"
          title="Reset to Today"
          class="min-h-[42px] px-3.5 py-2 rounded-full border border-zinc-200 dark:border-[#2C3038] bg-zinc-50 dark:bg-[#191C23] hover:border-[#B8F527] text-[11.5px] font-semibold text-zinc-700 dark:text-zinc-200 inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          ${icon('rotateCcw', 'w-3.5 h-3.5 text-[#587B07] dark:text-[#B8F527]')}
          <span>Reset to Today</span>
        </button>
      `
          : ''
      }
    </div>
  `;
}

/**
 * Lightweight, high-z-index Date Picker Dialog (z-[80]) so it never clips inside cards or scrollable modals.
 */
export function renderMealDatePickerModal(ui) {
  const picker = ui?.mealDatePicker;
  if (!picker?.open || !picker.scopeKey) return '';

  const todayISO = getRealTodayISO();
  const yesterdayISO = getShiftedDateISO(-1);
  const tomorrowISO = getShiftedDateISO(1);
  const activeISO = normalizeLogDateISO(picker.dateISO || getSelectedMealDate(picker.scopeKey, ui));
  const isCustom = activeISO !== todayISO;

  const quickPresets = [
    { label: 'Yesterday', iso: yesterdayISO },
    { label: 'Today', iso: todayISO },
    { label: 'Tomorrow', iso: tomorrowISO },
  ];

  return `
    <div
      id="meal-date-picker-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="meal-date-picker-heading"
      class="fixed inset-0 z-[80] bg-black/65 backdrop-blur-xs flex items-center justify-center p-4 modal-backdrop-enter"
    >
      <div
        id="meal-date-picker-card"
        class="w-full max-w-sm rounded-3xl bg-white dark:bg-[#14171D] border border-zinc-200 dark:border-[#2B303C] shadow-2xl p-5 space-y-4 modal-card-enter"
      >
        <div class="flex items-start justify-between gap-3">
          <div class="min-w-0">
            <h3 id="meal-date-picker-heading" class="font-display text-base font-bold text-zinc-950 dark:text-white">
              Select Meal Log Date
            </h3>
            <p class="text-xs text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
              ${esc(picker.title || 'Choose past, present, or future date')}
            </p>
          </div>
          <button
            type="button"
            data-action="close-meal-date-picker"
            aria-label="Close date picker"
            class="w-9 h-9 rounded-full shrink-0 flex items-center justify-center bg-zinc-100 dark:bg-[#1F232C] text-zinc-500 hover:text-zinc-950 dark:hover:text-white transition-colors cursor-pointer"
          >
            ${icon('x', 'w-4 h-4')}
          </button>
        </div>

        <!-- Quick Presets -->
        <div class="grid grid-cols-3 gap-2">
          ${quickPresets
            .map((p) => {
              const active = p.iso === activeISO;
              return `
                <button
                  type="button"
                  data-meal-date-preset="${esc(p.iso)}"
                  class="min-h-[40px] px-2.5 py-2 rounded-xl text-xs font-bold border transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-[#B8F527] text-zinc-950 border-[#B8F527] shadow-sm'
                      : 'bg-zinc-50 dark:bg-[#1B1F27] text-zinc-700 dark:text-zinc-200 border-zinc-200 dark:border-[#2C313E] hover:border-[#B8F527]'
                  }"
                >
                  ${esc(p.label)}
                </button>
              `;
            })
            .join('')}
        </div>

        <!-- Calendar Date Input (Past, Today, or Future) -->
        <div class="space-y-1.5">
          <label for="meal-date-picker-input" class="block text-xs font-semibold text-zinc-600 dark:text-zinc-300">
            Pick any date (past or upcoming)
          </label>
          <input
            id="meal-date-picker-input"
            type="date"
            value="${esc(activeISO)}"
            class="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-zinc-50 dark:bg-[#1B1F27] border border-zinc-200 dark:border-[#2E3442] text-sm font-mono-num font-semibold text-zinc-950 dark:text-white focus:outline-none focus:border-[#658C0A] dark:focus:border-[#B8F527] focus:ring-2 focus:ring-[#B8F527]/25"
          />
          <p class="text-xs text-zinc-500 dark:text-zinc-400">
            Selected: <strong class="text-zinc-900 dark:text-[#B8F527] font-mono-num">${esc(formatReadableDate(activeISO))}</strong>${isCustom ? ' (Custom date)' : ' (Today)'}
          </p>
        </div>

        <!-- Footer Actions: Reset to Today + Apply -->
        <div class="flex items-center justify-between gap-2.5 pt-1">
          ${
            isCustom
              ? `
            <button
              type="button"
              data-action="reset-meal-date-today"
              class="min-h-[42px] px-3.5 py-2 rounded-xl border border-zinc-200 dark:border-[#2E3442] bg-zinc-50 dark:bg-[#1B1F27] hover:border-[#B8F527] text-xs font-semibold text-zinc-800 dark:text-zinc-200 inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
            >
              ${icon('rotateCcw', 'w-3.5 h-3.5 text-[#587B07] dark:text-[#B8F527]')}
              <span>Reset to Today</span>
            </button>
          `
              : `<span class="text-[11px] text-zinc-500 dark:text-zinc-400">Using local today</span>`
          }

          <button
            type="button"
            data-action="confirm-meal-date-picker"
            class="min-h-[42px] px-5 py-2 rounded-full bg-[#B8F527] hover:bg-[#A8E51B] text-zinc-950 text-xs font-bold transition-colors cursor-pointer whitespace-nowrap"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  `;
}

/**
 * Binds ALL [data-meal-date-trigger] buttons globally across every view/modal + the Date Picker Dialog itself.
 */
export function bindMealDatePickerEvents(root) {
  root.querySelectorAll('[data-meal-date-trigger]').forEach((btn) =>
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const scopeKey = btn.getAttribute('data-meal-date-trigger');
      const title = btn.getAttribute('data-meal-date-title') || 'Select Meal Log Date';
      const selected = btn.getAttribute('data-selected-date') || getSelectedMealDate(scopeKey);
      openMealDatePicker({ scopeKey, title, dateISO: selected });
    })
  );

  root.querySelectorAll('[data-meal-date-reset]').forEach((btn) =>
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const scopeKey = btn.getAttribute('data-meal-date-reset');
      if (!scopeKey) return;
      setSelectedMealDate(scopeKey, getRealTodayISO());
    })
  );

  const picker = store.getUI()?.mealDatePicker;
  if (!picker?.open) return;

  root.querySelector('[data-action="close-meal-date-picker"]')?.addEventListener('click', () => {
    closeMealDatePicker();
  });

  root.querySelector('[data-action="confirm-meal-date-picker"]')?.addEventListener('click', () => {
    const input = root.querySelector('#meal-date-picker-input');
    if (input?.value) {
      setSelectedMealDate(picker.scopeKey, input.value);
    }
    closeMealDatePicker();
  });

  root.querySelector('#meal-date-picker-backdrop')?.addEventListener('click', (e) => {
    if (e.target.id === 'meal-date-picker-backdrop') {
      closeMealDatePicker();
    }
  });

  root.querySelectorAll('[data-meal-date-preset]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const iso = btn.getAttribute('data-meal-date-preset');
      if (!iso) return;
      setSelectedMealDate(picker.scopeKey, iso);
      closeMealDatePicker();
    })
  );

  root.querySelector('[data-action="reset-meal-date-today"]')?.addEventListener('click', () => {
    setSelectedMealDate(picker.scopeKey, getRealTodayISO());
    closeMealDatePicker();
  });

  root.querySelector('#meal-date-picker-input')?.addEventListener('change', (e) => {
    const val = e.target.value;
    if (val) {
      setSelectedMealDate(picker.scopeKey, val);
    }
  });
}
