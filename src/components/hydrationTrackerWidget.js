// src/components/hydrationTrackerWidget.js
// World-class Personalized Liquid Wave Hydration Tracker for NutriSense Meal Plan.
// Features dual-layer GPU-accelerated SVG sine waves, tactile pour/slosh impulse,
// 100% goal rising micro-bubbles, interactive segmented glass pacing, expandable
// "Why This Goal?" math drawer, live 2-hour sip countdown, and document.hidden pause.

import { icon } from './icons.js';
import { store } from '../state/store.js';
import { showToast } from './toast.js';
import {
  GLASS_SIZE_ML,
  calculatePersonalizedHydrationTarget,
  formatNextReminderCountdown,
} from '../utils/hydrationEngine.js';

let breakdownExpanded = false;
let lastRenderedPct = null;
let lastRenderedGlasses = null;
let countdownTimerId = null;
let visibilityListener = null;

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getWavePhaseDelays() {
  const sec = typeof performance !== 'undefined' ? performance.now() / 1000 : 0;
  return {
    backDelay: `${-(sec % 7).toFixed(2)}s`,
    frontDelay: `${-(sec % 4.5).toFixed(2)}s`,
  };
}

const CELEBRATION_BUBBLES = [
  { left: 7, size: 5, dur: 4.1, delay: 0.2 },
  { left: 16, size: 7, dur: 4.8, delay: 1.4 },
  { left: 26, size: 4.5, dur: 3.6, delay: 0.8 },
  { left: 37, size: 6.5, dur: 5.0, delay: 2.1 },
  { left: 48, size: 5, dur: 3.9, delay: 0.5 },
  { left: 58, size: 7.5, dur: 5.2, delay: 1.7 },
  { left: 68, size: 4.5, dur: 3.7, delay: 2.5 },
  { left: 77, size: 6, dur: 4.5, delay: 1.0 },
  { left: 86, size: 5, dur: 4.0, delay: 1.9 },
  { left: 93, size: 6.5, dur: 4.9, delay: 0.4 },
];

export function cleanupPlannerHydrationTracker() {
  if (countdownTimerId) {
    clearInterval(countdownTimerId);
    countdownTimerId = null;
  }
  if (visibilityListener && typeof document !== 'undefined') {
    document.removeEventListener('visibilitychange', visibilityListener);
    visibilityListener = null;
  }
}

export function renderHydrationTrackerWidget(state) {
  const hydration = state.hydration || { glasses: 0, goalGlasses: 8, lastReminderAt: Date.now() };
  const profile = state.profile || {};
  const plan = calculatePersonalizedHydrationTarget(profile, profile.illnessMode);

  const glasses = Math.max(0, Number(hydration.glasses) || 0);
  const targetGlasses = plan.targetGlasses;
  const targetMl = plan.targetMl;
  const currentMl = glasses * GLASS_SIZE_ML;
  const pct = Math.min(100, Math.round((currentMl / Math.max(1, targetMl)) * 100));
  const isGoalReached = pct >= 100;

  const hydrationIntervalEnabled = Boolean(state.notificationPrefs?.hydrationIntervalEnabled);
  const countdownText = formatNextReminderCountdown(hydration, state.notificationPrefs);

  // Smooth cross-render liquid transition: start at previous height if already mounted once
  const startPct = lastRenderedPct !== null ? lastRenderedPct : pct;
  const deltaGlasses = lastRenderedGlasses !== null ? glasses - lastRenderedGlasses : 0;
  const popDeltaMl = deltaGlasses > 0 ? deltaGlasses * GLASS_SIZE_ML : 0;

  const { backDelay, frontDelay } = getWavePhaseDelays();
  const isDocHidden = typeof document !== 'undefined' && document.hidden;

  const cardGlowClass = isGoalReached
    ? 'border-cyan-400/60 dark:border-cyan-400/50 shadow-[0_0_28px_rgba(34,211,238,0.22)]'
    : 'border-zinc-200/90 dark:border-[#242B35] shadow-sm';

  const segmentsHtml = Array.from({ length: targetGlasses }, (_, idx) => {
    const glassNum = idx + 1;
    const filled = idx < glasses;
    const mlMark = glassNum * GLASS_SIZE_ML;
    return `
      <button
        type="button"
        data-hydration-glass="${glassNum}"
        title="Glass ${glassNum} of ${targetGlasses} · ${mlMark.toLocaleString()} ml"
        aria-label="Set daily hydration to ${glassNum} of ${targetGlasses} glasses (${mlMark} ml)"
        class="hydration-segment flex-1 h-2.5 rounded-full transition-all duration-200 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 ${
          filled
            ? isGoalReached
              ? 'bg-gradient-to-r from-cyan-400 to-[#B8FF2C] shadow-[0_0_8px_rgba(56,189,248,0.45)]'
              : 'bg-gradient-to-r from-sky-500 to-cyan-400 dark:from-sky-400 dark:to-[#B8FF2C]'
            : 'bg-zinc-200/90 dark:bg-white/10 hover:bg-sky-300/60 dark:hover:bg-sky-400/30'
        }"
      ></button>
    `;
  }).join('');

  const breakdownItemsHtml = plan.breakdown
    .map((item) => {
      const sign = item.ml > 0 && item !== plan.breakdown[0] ? '+' : '';
      const mlText = `${sign}${item.ml.toLocaleString()} ml`;
      const isBoost = item.label.includes('Recovery');
      return `
        <div class="flex items-center justify-between gap-3 py-1.5 px-2.5 rounded-xl bg-zinc-50/90 dark:bg-white/[0.04] border ${
          isBoost
            ? 'border-amber-400/40 dark:border-amber-400/30'
            : 'border-zinc-200/70 dark:border-white/[0.07]'
        }">
          <div class="min-w-0">
            <p class="text-xs font-semibold text-zinc-800 dark:text-zinc-100 truncate">${esc(item.label)}</p>
            <p class="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">${esc(item.reason)}</p>
          </div>
          <span class="font-mono-num tabular-nums text-xs font-bold whitespace-nowrap shrink-0 ${
            isBoost
              ? 'text-amber-600 dark:text-amber-300'
              : item.ml > 0
                ? 'text-sky-700 dark:text-cyan-300'
                : 'text-zinc-500 dark:text-zinc-400'
          }">${esc(mlText)}</span>
        </div>
      `;
    })
    .join('');

  const bubblesHtml = isGoalReached
    ? `
      <div class="hydration-bubbles-layer pointer-events-none" aria-hidden="true">
        ${CELEBRATION_BUBBLES.map(
          (b) =>
            `<span class="hydration-bubble" style="left:${b.left}%;width:${b.size}px;height:${b.size}px;animation-duration:${b.dur}s;animation-delay:${b.delay}s;"></span>`
        ).join('')}
      </div>
    `
    : '';

  return `
    <section
      id="planner-hydration-card"
      data-testid="planner-hydration-card"
      data-hydration-pct="${pct}"
      data-goal-reached="${isGoalReached ? 'true' : 'false'}"
      data-paused="${isDocHidden ? 'true' : 'false'}"
      class="hydration-wave-card relative overflow-hidden rounded-2xl bg-white dark:bg-[#0E1319] border ${cardGlowClass} transition-all duration-500"
    >
      <!-- Upper Interactive Hydration Bar with Multi-Layer GPU SVG Liquid Fill -->
      <div class="relative overflow-hidden">
        <!-- Multi-Layer GPU SVG Liquid Fill Background (strictly pointer-events: none; z-0) -->
        <div class="hydration-liquid-backdrop absolute inset-0 pointer-events-none z-0 overflow-hidden" aria-hidden="true">
          <div
            id="planner-hydration-fill"
            data-target-pct="${pct}"
            data-slosh="${popDeltaMl > 0 ? 'true' : 'false'}"
            class="hydration-liquid-fill ${pct === 0 ? 'hydration-liquid-empty' : ''}"
            style="height: ${startPct === 0 ? '6px' : `${startPct}%`};"
          >
            <!-- Back Ocean-Cyan Sine Wave (slower 7s drift) -->
            <div class="hydration-wave-track hydration-wave-back" style="animation-delay: ${backDelay};">
              <svg viewBox="0 0 1200 28" preserveAspectRatio="none" class="w-full h-full">
                <path
                  class="hydration-wave-back-fill"
                  d="M0,15 Q150,2 300,15 T600,15 T900,15 T1200,15 L1200,28 L0,28 Z"
                />
              </svg>
            </div>

            <!-- Front Luminous Sky-Aqua Sine Wave (counter-drift 4.5s + bright foam crest) -->
            <div class="hydration-wave-track hydration-wave-front" style="animation-delay: ${frontDelay};">
              <svg viewBox="0 0 1200 28" preserveAspectRatio="none" class="w-full h-full">
                <defs>
                  <linearGradient id="hydration-front-wave-grad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stop-color="#38BDF8" stop-opacity="0.38" />
                    <stop offset="100%" stop-color="#06B6D4" stop-opacity="0.18" />
                  </linearGradient>
                </defs>
                <path
                  fill="url(#hydration-front-wave-grad)"
                  d="M0,14 Q150,25 300,14 T600,14 T900,14 T1200,14 L1200,28 L0,28 Z"
                />
                <path
                  class="hydration-wave-crest"
                  fill="none"
                  stroke-width="1.5"
                  d="M0,14 Q150,25 300,14 T600,14 T900,14 T1200,14"
                />
              </svg>
            </div>

            <!-- Solid-to-Soft Vertical Aqua Liquid Body below the wave crests -->
            <div class="hydration-liquid-body"></div>

            <!-- Rising translucent micro-bubbles active only at 100% daily goal -->
            ${bubblesHtml}
          </div>
        </div>

        <!-- Foreground Interactive Content (always crisp & legible on z-10) -->
        <div class="relative z-10 px-4 sm:px-5 py-3.5 sm:py-4 space-y-3">
          <div class="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <!-- Left Cluster: Droplet + Aligned Stats & Personalized Breakdown Toggle -->
            <div class="flex items-start gap-2.5 sm:gap-3 min-w-0">
              <span
                class="hydration-droplet-badge mt-0.5 w-8 h-8 rounded-xl flex items-center justify-center shrink-0 transition-transform duration-300 ${
                  isGoalReached
                    ? 'bg-cyan-500/20 text-cyan-600 dark:text-cyan-300 border border-cyan-400/40'
                    : 'bg-sky-500/12 text-sky-600 dark:text-sky-300 border border-sky-400/25'
                }"
              >
                ${icon('droplet', 'w-4 h-4')}
              </span>

              <div class="min-w-0 space-y-1.5">
                <div class="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                  <h3 class="text-sm font-bold text-zinc-950 dark:text-white tracking-tight">
                    Daily Hydration
                  </h3>

                  <span
                    data-planner-hydration-count
                    class="font-mono-num tabular-nums text-xs sm:text-sm font-extrabold text-[#587B07] dark:text-[#B8FF2C]"
                  >${glasses}/${targetGlasses} glasses</span>

                  <span
                    data-planner-hydration-ml
                    class="font-mono-num tabular-nums text-xs font-medium text-zinc-600 dark:text-zinc-300"
                  >(${currentMl.toLocaleString()} / ${targetMl.toLocaleString()} ml · ${pct}%)</span>

                  ${
                    isGoalReached
                      ? `<span
                          data-testid="hydration-goal-badge"
                          class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-500/15 text-emerald-700 dark:text-cyan-200 border border-emerald-500/30 dark:border-cyan-400/40 whitespace-nowrap"
                        >${icon('check', 'w-3 h-3')}<span>Goal Reached · Well Hydrated</span></span>`
                      : ''
                  }
                </div>

                <div class="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    id="planner-hydration-why-btn"
                    data-action="toggle-hydration-breakdown"
                    aria-expanded="${breakdownExpanded ? 'true' : 'false'}"
                    aria-controls="planner-hydration-breakdown"
                    class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-white/80 dark:bg-[#151B24]/85 text-sky-700 dark:text-sky-300 border border-sky-300/60 dark:border-sky-400/25 hover:border-sky-400 dark:hover:border-sky-300/50 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <span>Personalized · Why ${plan.targetLiters}L?</span>
                    ${icon('info', 'w-3.5 h-3.5 shrink-0')}
                    <span class="transition-transform duration-200 ${breakdownExpanded ? 'rotate-180' : ''}">
                      ${icon('chevronDown', 'w-3 h-3')}
                    </span>
                  </button>

                  ${
                    plan.symptomBadgeText
                      ? `<span
                          data-testid="hydration-symptom-boost"
                          class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 whitespace-nowrap"
                        >${esc(plan.symptomBadgeText)}</span>`
                      : ''
                  }

                  ${
                    plan.isFluidRestricted
                      ? `<span class="text-[11px] font-semibold text-amber-700 dark:text-amber-300">Conservative fluid guardrail</span>`
                      : ''
                  }

                  ${
                    plan.missingKeyMetrics
                      ? `<button
                          type="button"
                          data-action="hydration-update-profile"
                          class="text-[11px] font-semibold text-sky-700 dark:text-cyan-300 underline underline-offset-2 hover:text-sky-900 dark:hover:text-cyan-200 cursor-pointer whitespace-nowrap"
                        >Complete Profile</button>`
                      : ''
                  }
                </div>
              </div>
            </div>

            <!-- Right Action Cluster: Undo -, +1 Glass, +Bottle (500ml), 2h Reminder + Countdown -->
            <div class="relative flex flex-wrap items-center gap-2 shrink-0">
            ${
              popDeltaMl > 0
                ? `<span
                    data-testid="hydration-micro-pop"
                    class="hydration-micro-pop pointer-events-none font-mono-num tabular-nums text-xs font-extrabold text-sky-600 dark:text-[#B8FF2C]"
                    aria-hidden="true"
                  >+${popDeltaMl}ml</span>`
                : ''
            }

            <button
              type="button"
              data-action="planner-remove-water"
              aria-label="Remove 1 glass"
              title="Undo 1 glass (-250 ml)"
              ${glasses <= 0 ? 'disabled' : ''}
              class="w-9 h-9 rounded-full flex items-center justify-center border transition-all duration-150 ${
                glasses <= 0
                  ? 'border-zinc-200 dark:border-white/10 text-zinc-300 dark:text-zinc-600 cursor-not-allowed bg-white/40 dark:bg-white/[0.02]'
                  : 'border-zinc-300/90 dark:border-white/15 bg-white/85 dark:bg-[#171D26]/90 text-zinc-700 dark:text-zinc-200 hover:border-sky-400 hover:text-sky-600 dark:hover:text-cyan-300 active:scale-95 cursor-pointer'
              }"
            >
              ${icon('minus', 'w-4 h-4')}
            </button>

            <button
              type="button"
              data-action="planner-add-water"
              class="min-h-[38px] px-3.5 py-1.5 rounded-full bg-[#B8FF2C] hover:bg-[#A8E51B] active:scale-95 text-zinc-950 text-xs font-extrabold inline-flex items-center gap-1.5 shadow-sm transition-all duration-150 cursor-pointer whitespace-nowrap"
            >
              ${icon('plus', 'w-3.5 h-3.5')}
              <span>+1 Glass</span>
            </button>

            <button
              type="button"
              data-action="planner-add-bottle"
              title="Add 1 bottle (500 ml / 2 glasses)"
              class="min-h-[38px] px-3 py-1.5 rounded-full bg-white/85 dark:bg-[#161D28]/90 hover:bg-sky-50 dark:hover:bg-sky-500/15 active:scale-95 text-zinc-800 dark:text-sky-100 border border-zinc-300/80 dark:border-sky-400/25 text-xs font-bold inline-flex items-center gap-1.5 backdrop-blur-sm transition-all duration-150 cursor-pointer whitespace-nowrap"
            >
              ${icon('bottle', 'w-3.5 h-3.5 text-sky-600 dark:text-cyan-300')}
              <span>+Bottle (500ml)</span>
            </button>

            <div class="flex flex-wrap items-center gap-2 pl-0.5 sm:pl-1.5">
              <label class="inline-flex items-center gap-2 cursor-pointer text-xs font-medium text-zinc-700 dark:text-zinc-200 whitespace-nowrap select-none">
                <input
                  type="checkbox"
                  data-planner-hydration-interval
                  ${hydrationIntervalEnabled ? 'checked' : ''}
                  class="w-4 h-4 accent-[#B8FF2C] cursor-pointer"
                />
                <span>Remind every 2 hours</span>
              </label>
              ${
                hydrationIntervalEnabled && countdownText
                  ? `<span
                      id="planner-hydration-countdown"
                      data-testid="hydration-countdown"
                      class="font-mono-num tabular-nums text-[11px] font-semibold text-sky-700 dark:text-cyan-300 whitespace-nowrap"
                    >· ${esc(countdownText)}</span>`
                  : ''
              }
            </div>
          </div>
        </div>

        <!-- Adaptive Interactive Segmented Glass Track (scales cleanly from 6 to 18 glasses) -->
        <div
          class="flex items-center gap-1 sm:gap-1.5 pt-0.5"
          role="group"
          aria-label="Daily water glass progress (${glasses} of ${targetGlasses} glasses)"
        >
          ${segmentsHtml}
        </div>
        </div>
      </div>

      <!-- Expandable "Why This Goal?" Transparency Drawer (Collapsed by default) -->
      <div
        id="planner-hydration-breakdown"
        data-testid="planner-hydration-breakdown"
        data-expanded="${breakdownExpanded ? 'true' : 'false'}"
        aria-hidden="${breakdownExpanded ? 'false' : 'true'}"
        class="relative z-10 grid transition-[grid-template-rows,opacity] duration-300 ease-out ${
          breakdownExpanded
            ? 'grid-rows-[1fr] opacity-100'
            : 'grid-rows-[0fr] opacity-0 pointer-events-none'
        }"
      >
        <div class="overflow-hidden">
          <div class="px-4 sm:px-5 py-3.5 bg-white/88 dark:bg-[#0B0F15]/88 backdrop-blur-md border-t border-zinc-200/80 dark:border-white/10 space-y-3">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <p class="text-xs font-bold text-zinc-900 dark:text-white">
                How your ${plan.targetLiters}L (${targetMl.toLocaleString()} ml · ${targetGlasses} glasses) goal is calculated
              </p>
              <button
                type="button"
                data-action="hydration-update-profile"
                class="inline-flex items-center gap-1 text-xs font-bold text-[#587B07] dark:text-[#B8FF2C] hover:underline cursor-pointer whitespace-nowrap"
              >
                <span>${plan.missingKeyMetrics ? 'Complete Profile →' : 'Update Profile →'}</span>
              </button>
            </div>

            <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              ${breakdownItemsHtml}
            </div>

            <div class="space-y-1.5 text-xs leading-relaxed">
              ${
                plan.medicalSafetyNote
                  ? `<p
                      data-testid="hydration-medical-note"
                      class="px-3 py-2 rounded-xl bg-amber-500/15 border border-amber-500/35 text-amber-800 dark:text-amber-200 font-semibold"
                    >${esc(plan.medicalSafetyNote)}</p>`
                  : ''
              }

              ${
                plan.agePacingTip
                  ? `<p class="text-zinc-700 dark:text-zinc-200"><strong class="text-sky-700 dark:text-cyan-300">Age Pacing Tip:</strong> ${esc(plan.agePacingTip)}</p>`
                  : ''
              }

              <p class="text-zinc-600 dark:text-zinc-300">
                <strong class="text-zinc-800 dark:text-zinc-100">Smart Hydration Tip:</strong> ${esc(plan.allergyTip)}
              </p>
            </div>
          </div>
        </div>
      </div>
    </section>
  `;
}

export function bindHydrationTrackerEvents(root) {
  cleanupPlannerHydrationTracker();

  const card = root.querySelector('#planner-hydration-card');
  const fillEl = root.querySelector('#planner-hydration-fill');
  if (!card) return;

  const state = store.getState();
  const hydration = state.hydration || { glasses: 0, goalGlasses: 8 };
  const plan = calculatePersonalizedHydrationTarget(state.profile, state.profile?.illnessMode);
  const glasses = Math.max(0, Number(hydration.glasses) || 0);
  const pct = Math.min(100, Math.round(((glasses * GLASS_SIZE_ML) / Math.max(1, plan.targetMl)) * 100));

  // Animate liquid height smoothly from previous level & trigger slosh on intake increase
  if (fillEl) {
    const targetHeightStr = pct === 0 ? '6px' : `${pct}%`;
    const shouldSlosh = fillEl.getAttribute('data-slosh') === 'true';

    if (lastRenderedPct !== null && lastRenderedPct !== pct) {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          fillEl.style.height = targetHeightStr;
          if (shouldSlosh) {
            fillEl.classList.add('hydration-slosh-active');
            setTimeout(() => fillEl.classList.remove('hydration-slosh-active'), 480);
          }
        });
      });
    } else {
      fillEl.style.height = targetHeightStr;
      if (shouldSlosh) {
        fillEl.classList.add('hydration-slosh-active');
        setTimeout(() => fillEl.classList.remove('hydration-slosh-active'), 480);
      }
    }
  }

  lastRenderedPct = pct;
  lastRenderedGlasses = glasses;

  // Pause CSS wave & bubble animations when document.hidden === true (0% wasted battery)
  if (typeof document !== 'undefined') {
    visibilityListener = () => {
      const liveCard = document.getElementById('planner-hydration-card');
      if (liveCard) {
        liveCard.setAttribute('data-paused', document.hidden ? 'true' : 'false');
      }
    };
    document.addEventListener('visibilitychange', visibilityListener);
  }

  // Live countdown ticker when 2-hour reminder is ON (updates DOM span without full re-render)
  if (state.notificationPrefs?.hydrationIntervalEnabled) {
    countdownTimerId = setInterval(() => {
      const countdownEl = document.getElementById('planner-hydration-countdown');
      if (!countdownEl) return;
      const latestState = store.getState();
      const text = formatNextReminderCountdown(latestState.hydration, latestState.notificationPrefs);
      countdownEl.textContent = text ? `· ${text}` : '';
    }, 30_000);
  }

  // Expand / Collapse "Why This Goal?" breakdown drawer
  const whyBtn = card.querySelector('[data-action="toggle-hydration-breakdown"]');
  const drawer = card.querySelector('#planner-hydration-breakdown');
  whyBtn?.addEventListener('click', () => {
    breakdownExpanded = !breakdownExpanded;
    whyBtn.setAttribute('aria-expanded', breakdownExpanded ? 'true' : 'false');
    const chevron = whyBtn.querySelector('span:last-child');
    chevron?.classList.toggle('rotate-180', breakdownExpanded);
    if (drawer) {
      drawer.setAttribute('data-expanded', breakdownExpanded ? 'true' : 'false');
      drawer.setAttribute('aria-hidden', breakdownExpanded ? 'false' : 'true');
      drawer.classList.toggle('grid-rows-[1fr]', breakdownExpanded);
      drawer.classList.toggle('opacity-100', breakdownExpanded);
      drawer.classList.toggle('grid-rows-[0fr]', !breakdownExpanded);
      drawer.classList.toggle('opacity-0', !breakdownExpanded);
      drawer.classList.toggle('pointer-events-none', !breakdownExpanded);
    }
  });

  // +1 Glass (250 ml)
  card.querySelector('[data-action="planner-add-water"]')?.addEventListener('click', () => {
    store.addWaterGlass(1);
    const { glasses: g, goalGlasses: goal } = store.getState().hydration || { glasses: 0, goalGlasses: 8 };
    showToast(`Logged +1 glass (${g}/${goal} glasses · ${(g * GLASS_SIZE_ML).toLocaleString()} ml)`);
  });

  // +Bottle (500 ml / +2 glasses)
  card.querySelector('[data-action="planner-add-bottle"]')?.addEventListener('click', () => {
    store.addWaterGlass(2);
    const { glasses: g, goalGlasses: goal } = store.getState().hydration || { glasses: 0, goalGlasses: 8 };
    showToast(`Logged +500ml bottle (${g}/${goal} glasses · ${(g * GLASS_SIZE_ML).toLocaleString()} ml)`);
  });

  // Undo -1 Glass
  card.querySelector('[data-action="planner-remove-water"]')?.addEventListener('click', () => {
    const cur = Number(store.getState().hydration?.glasses) || 0;
    if (cur <= 0) return;
    store.addWaterGlass(-1);
    const { glasses: g, goalGlasses: goal } = store.getState().hydration || { glasses: 0, goalGlasses: 8 };
    showToast(`Adjusted hydration to ${g}/${goal} glasses`);
  });

  // Interactive glass segment click (tap any segment to set exact glass count)
  card.querySelectorAll('[data-hydration-glass]').forEach((seg) => {
    seg.addEventListener('click', () => {
      const targetGlass = Number(seg.getAttribute('data-hydration-glass'));
      if (!Number.isFinite(targetGlass)) return;
      const cur = Number(store.getState().hydration?.glasses) || 0;
      const nextCount = cur === targetGlass ? targetGlass - 1 : targetGlass;
      store.setWaterGlasses(nextCount);
    });
  });

  // Remind every 2 hours checkbox (exact existing notification pref sync)
  card.querySelector('[data-planner-hydration-interval]')?.addEventListener('change', (e) => {
    const checked = Boolean(e.currentTarget.checked);
    store.updateNotificationPrefs({ hydrationIntervalEnabled: checked });
    showToast(
      checked ? '2-hour hydration reminders enabled' : '2-hour hydration reminders paused'
    );
  });

  // Update / Complete Profile shortcut
  card.querySelectorAll('[data-action="hydration-update-profile"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const st = store.getState();
      if (st.isAuthenticated || st.isDemoMode) {
        store.setView('profile');
      } else {
        store.setView('calculator');
      }
    });
  });
}
