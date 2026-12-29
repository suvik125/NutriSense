// src/components/hydrationTrackerWidget.js
// Photorealistic GPU-Accelerated WebGL (GLSL Fragment Shader) Daily Hydration Tracker
// with interactive Neon Aqua-Cyan Droplet ON/OFF Toggle (0% GPU/CPU when OFF),
// 5-octave Gerstner/FBM choppy waves, 3D receding water surface ribbon,
// backlit emerald-teal subsurface scattering, Voronoi underwater caustics, lacy FBM foam,
// gravity-arced mist spray + aerated micro-bubbles, architectural smoked-glass finish,
// expandable "Why This Goal?" breakdown drawer, and live 2-hour sip countdown.

import { icon } from './icons.js';
import { store } from '../state/store.js';
import { showToast } from './toast.js';
import {
  GLASS_SIZE_ML,
  calculatePersonalizedHydrationTarget,
  formatNextReminderCountdown,
} from '../utils/hydrationEngine.js';
import {
  WebGLWaterController,
  loadHydrationWaterAnimPref,
  saveHydrationWaterAnimPref,
  playWaterDropletSound,
} from '../utils/webglWaterEngine.js';

const waterController = new WebGLWaterController();

let isWaterAnimEnabled = loadHydrationWaterAnimPref();
let justToggledWaterOn = false;
let toggleFadeTimer = null;
let breakdownExpanded = false;
let lastRenderedGlasses = null;
let pendingSplashKind = null;
let countdownTimerId = null;

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function cleanupPlannerHydrationTracker() {
  if (toggleFadeTimer) {
    clearTimeout(toggleFadeTimer);
    toggleFadeTimer = null;
  }
  waterController.detach();
  if (countdownTimerId) {
    clearInterval(countdownTimerId);
    countdownTimerId = null;
  }
}

export function renderHydrationTrackerWidget(state) {
  isWaterAnimEnabled = loadHydrationWaterAnimPref();
  const waterOn = isWaterAnimEnabled;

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

  const deltaGlasses = lastRenderedGlasses !== null ? glasses - lastRenderedGlasses : 0;
  const popDeltaMl = deltaGlasses > 0 ? deltaGlasses * GLASS_SIZE_ML : 0;
  const isDocHidden = typeof document !== 'undefined' && document.hidden;

  // Match NutriSense's sleek standard Obsidian card (identical to "I'm Feeling Unwell") when OFF;
  // use architectural smoked-glass vessel styling when ON.
  const cardSurfaceClass = waterOn
    ? isGoalReached
      ? 'bg-white dark:bg-[#080C10] border-teal-500/35 dark:border-teal-300/25 shadow-[0_0_24px_rgba(20,184,166,0.12),inset_0_1px_0_rgba(255,255,255,0.75)] dark:shadow-[0_0_26px_rgba(20,184,166,0.12),inset_0_1px_0_rgba(255,255,255,0.09),inset_0_-24px_36px_rgba(0,0,0,0.45)]'
      : 'bg-white dark:bg-[#080C10] border-zinc-200/90 dark:border-white/10 shadow-[0_6px_24px_rgba(15,23,42,0.05),inset_0_1px_0_rgba(255,255,255,0.75)] dark:shadow-[0_14px_36px_rgba(0,0,0,0.5),inset_0_1px_0_rgba(255,255,255,0.09),inset_0_-24px_36px_rgba(0,0,0,0.45)]'
    : 'bg-white dark:bg-[#131518] border-zinc-200 dark:border-[#24272F] shadow-none';

  // Interactive Top-Left Circular Water Droplet Toggle Button styling (Luminous Neon Aqua ON vs Muted Glass OFF)
  const dropletButtonClass = waterOn
    ? 'bg-sky-500/15 border-sky-400/70 text-sky-600 shadow-[0_0_12px_rgba(14,165,233,0.35)] hover:border-sky-500 hover:shadow-[0_0_16px_rgba(14,165,233,0.48)] dark:bg-cyan-500/15 dark:border-cyan-400/70 dark:text-cyan-300 dark:shadow-[0_0_14px_rgba(34,211,238,0.45),inset_0_0_10px_rgba(34,211,238,0.22)] dark:hover:border-cyan-300 dark:hover:shadow-[0_0_18px_rgba(34,211,238,0.6)] hover:scale-105'
    : 'bg-slate-100 border-slate-300 text-slate-400 shadow-none hover:text-slate-600 hover:border-slate-400 dark:bg-white/[0.04] dark:border-white/15 dark:text-slate-500 dark:shadow-none dark:hover:text-slate-300 dark:hover:border-white/25';

  const dropletIconClass = waterOn
    ? 'w-4 h-4 drop-shadow-[0_0_5px_rgba(14,165,233,0.55)] dark:drop-shadow-[0_0_6px_rgba(56,189,248,0.85)]'
    : 'w-4 h-4';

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
        class="flex-1 h-2 rounded-full transition-all duration-200 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-300 ${
          filled
            ? 'bg-gradient-to-r from-teal-400 to-cyan-300 shadow-[0_0_8px_rgba(45,212,191,0.42)]'
            : 'bg-zinc-900/14 dark:bg-white/12 hover:bg-teal-400/40 dark:hover:bg-teal-300/30'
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
                ? 'text-teal-700 dark:text-teal-300'
                : 'text-zinc-500 dark:text-zinc-400'
          }">${esc(mlText)}</span>
        </div>
      `;
    })
    .join('');

  const waterLayersHtml = waterOn
    ? `
        <div
          id="planner-hydration-water-layer"
          class="pointer-events-none absolute inset-0 transition-opacity duration-300 ${justToggledWaterOn ? 'opacity-0' : 'opacity-100'}"
          aria-hidden="true"
        >
          <!-- Photorealistic GPU WebGL GLSL Water Canvas (strictly pointer-events: none; z-0) -->
          <canvas
            id="planner-hydration-webgl"
            data-testid="planner-hydration-webgl"
            class="absolute inset-0 w-full h-full pointer-events-none z-0 block"
            aria-hidden="true"
          ></canvas>

          <!-- Transient Splash Mist & Aerated Micro-Bubble 2D Overlay (pointer-events: none; z-[1]) -->
          <canvas
            id="planner-hydration-spray"
            data-testid="planner-hydration-spray"
            class="absolute inset-0 w-full h-full pointer-events-none z-[1] block"
            aria-hidden="true"
          ></canvas>

          <!-- Smoked-Glass Architectural Inner Vignette & Subtle Diagonal Glass Sheen -->
          <div
            class="pointer-events-none absolute inset-0 z-[2] bg-gradient-to-br from-white/[0.04] via-transparent to-transparent shadow-[inset_0_1px_0_rgba(255,255,255,0.65)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.09),inset_0_-24px_36px_rgba(0,0,0,0.45)]"
            aria-hidden="true"
          ></div>
        </div>
      `
    : '';

  return `
    <section
      id="planner-hydration-card"
      data-testid="planner-hydration-card"
      data-hydration-pct="${pct}"
      data-goal-reached="${isGoalReached ? 'true' : 'false'}"
      data-water-anim="${waterOn ? 'on' : 'off'}"
      data-paused="${!waterOn || isDocHidden ? 'true' : 'false'}"
      data-renderer="${waterOn ? 'pending' : 'off'}"
      data-wave-energy="0.00"
      data-active-particles="0"
      data-visual-fill-pct="${waterOn ? '0' : '0'}"
      class="relative overflow-hidden rounded-2xl border ${cardSurfaceClass} transition-all duration-300"
    >
      <!-- Upper Vessel Container (WebGL Water when ON, Clean Obsidian Card when OFF) -->
      <div
        id="planner-hydration-vessel"
        class="relative overflow-hidden min-h-[118px] flex flex-col justify-center"
      >
        ${waterLayersHtml}

        <!-- Foreground Interactive Content (always razor-sharp & unobstructed on z-10) -->
        <div class="relative z-10 px-4 sm:px-5 py-4 space-y-3.5">
          <div class="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <!-- Left Cluster: Interactive Neon Droplet Toggle + High-Contrast Stats & Frosted Pills -->
            <div class="flex items-start gap-2.5 sm:gap-3 min-w-0">
              <button
                type="button"
                id="planner-hydration-anim-toggle"
                data-action="toggle-hydration-water-anim"
                data-testid="hydration-water-anim-toggle"
                aria-pressed="${waterOn ? 'true' : 'false'}"
                aria-label="Toggle water animation"
                title="${waterOn ? 'Water Animation: ON (Click to turn off)' : 'Water Animation: OFF (Click to turn on)'}"
                class="mt-0.5 w-9 h-9 rounded-full border flex items-center justify-center shrink-0 cursor-pointer transition-all duration-300 active:scale-90 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 ${dropletButtonClass}"
              >
                ${icon('droplet', dropletIconClass)}
              </button>

              <div class="min-w-0 space-y-1.5">
                <div class="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                  <h3 class="text-sm font-bold text-zinc-950 dark:text-white tracking-tight ${waterOn ? 'dark:drop-shadow-[0_1px_3px_rgba(0,0,0,0.75)]' : ''}">
                    Daily Hydration
                  </h3>

                  <span
                    data-planner-hydration-count
                    class="font-mono-num tabular-nums text-xs sm:text-sm font-extrabold text-[#4E6E06] dark:text-[#B8FF2C] ${waterOn ? 'dark:drop-shadow-[0_1px_3px_rgba(0,0,0,0.75)]' : ''}"
                  >${glasses}/${targetGlasses} glasses</span>

                  <span
                    data-planner-hydration-ml
                    class="font-mono-num tabular-nums text-xs font-semibold text-zinc-700 dark:text-slate-100 ${waterOn ? 'dark:drop-shadow-[0_1px_3px_rgba(0,0,0,0.75)]' : ''}"
                  >(${currentMl.toLocaleString()} / ${targetMl.toLocaleString()} ml · ${pct}%)</span>

                  ${
                    isGoalReached
                      ? `<span
                          data-testid="hydration-goal-badge"
                          class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-white/88 dark:bg-[#060C12]/70 text-teal-800 dark:text-teal-200 border border-teal-500/35 dark:border-white/12 backdrop-blur-md whitespace-nowrap"
                        >${icon('check', 'w-3 h-3 text-teal-600 dark:text-teal-300')}<span>Goal Reached · Well Hydrated</span></span>`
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
                    class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-white/88 dark:bg-[#060C12]/70 backdrop-blur-md text-teal-900 dark:text-slate-100 border border-teal-500/30 dark:border-white/12 hover:border-teal-500/60 dark:hover:border-teal-300/40 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <span>Personalized · Why ${plan.targetLiters}L?</span>
                    ${icon('info', 'w-3.5 h-3.5 shrink-0 text-teal-700 dark:text-teal-300')}
                    <span class="transition-transform duration-200 ${breakdownExpanded ? 'rotate-180' : ''}">
                      ${icon('chevronDown', 'w-3 h-3')}
                    </span>
                  </button>

                  ${
                    plan.symptomBadgeText
                      ? `<span
                          data-testid="hydration-symptom-boost"
                          class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50/92 dark:bg-[#060C12]/75 backdrop-blur-md text-amber-800 dark:text-amber-300 border border-amber-500/40 whitespace-nowrap"
                        >${esc(plan.symptomBadgeText)}</span>`
                      : ''
                  }

                  ${
                    plan.isFluidRestricted
                      ? `<span class="text-[11px] font-semibold text-amber-800 dark:text-amber-300 ${waterOn ? 'dark:drop-shadow-[0_1px_3px_rgba(0,0,0,0.75)]' : ''}">Conservative fluid guardrail</span>`
                      : ''
                  }

                  ${
                    plan.missingKeyMetrics
                      ? `<button
                          type="button"
                          data-action="hydration-update-profile"
                          class="text-[11px] font-semibold text-teal-800 dark:text-teal-300 underline underline-offset-2 hover:text-teal-950 dark:hover:text-teal-200 cursor-pointer whitespace-nowrap"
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
                      class="hydration-micro-pop pointer-events-none font-mono-num tabular-nums text-xs font-extrabold text-teal-800 dark:text-[#B8FF2C] dark:drop-shadow-[0_1px_3px_rgba(0,0,0,0.8)]"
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
                class="w-9 h-9 rounded-full flex items-center justify-center border backdrop-blur-md transition-all duration-150 ${
                  glasses <= 0
                    ? 'border-zinc-200/80 dark:border-white/10 text-zinc-400 dark:text-zinc-600 cursor-not-allowed bg-white/55 dark:bg-[#060C12]/45'
                    : 'border-zinc-300/90 dark:border-white/15 bg-white/88 dark:bg-[#060C12]/72 text-zinc-800 dark:text-slate-100 hover:border-teal-400 hover:text-teal-700 dark:hover:text-teal-300 active:scale-95 cursor-pointer'
                }"
              >
                ${icon('minus', 'w-4 h-4')}
              </button>

              <button
                type="button"
                data-action="planner-add-water"
                class="min-h-[38px] px-3.5 py-1.5 rounded-full bg-[#B8FF2C] hover:bg-[#A8E51B] active:scale-95 text-zinc-950 text-xs font-extrabold inline-flex items-center gap-1.5 shadow-[0_4px_14px_rgba(0,0,0,0.22)] dark:shadow-[0_6px_18px_rgba(0,0,0,0.55)] transition-all duration-150 cursor-pointer whitespace-nowrap"
              >
                ${icon('plus', 'w-3.5 h-3.5')}
                <span>+1 Glass</span>
              </button>

              <button
                type="button"
                data-action="planner-add-bottle"
                title="Add 1 bottle (500 ml / 2 glasses)"
                class="min-h-[38px] px-3 py-1.5 rounded-full bg-white/88 dark:bg-[#060C12]/72 hover:bg-teal-50 dark:hover:bg-[#0B1722]/85 active:scale-95 text-zinc-800 dark:text-slate-100 border border-zinc-300/85 dark:border-white/15 text-xs font-bold inline-flex items-center gap-1.5 backdrop-blur-md transition-all duration-150 cursor-pointer whitespace-nowrap"
              >
                ${icon('bottle', 'w-3.5 h-3.5 text-teal-600 dark:text-teal-300')}
                <span>+Bottle (500ml)</span>
              </button>

              <div class="flex flex-wrap items-center gap-2 pl-0.5 sm:pl-1.5">
                <label class="inline-flex items-center gap-2 cursor-pointer text-xs font-medium text-zinc-800 dark:text-slate-100 ${waterOn ? 'dark:drop-shadow-[0_1px_3px_rgba(0,0,0,0.75)]' : ''} whitespace-nowrap select-none">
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
                        class="font-mono-num tabular-nums text-[11px] font-semibold text-teal-800 dark:text-teal-200 ${waterOn ? 'dark:drop-shadow-[0_1px_3px_rgba(0,0,0,0.75)]' : ''} whitespace-nowrap"
                      >· ${esc(countdownText)}</span>`
                    : ''
                }
              </div>
            </div>
          </div>

          <!-- Adaptive Interactive Segmented Glass Track inside Frosted Dark-Glass Container -->
          <div
            class="px-2 py-1 rounded-full ${
              waterOn
                ? 'bg-white/70 dark:bg-[#060C12]/70 backdrop-blur-md border border-zinc-900/10 dark:border-white/12'
                : 'bg-zinc-100 dark:bg-[#1A1D24] border border-zinc-200/80 dark:border-[#2A2E37]'
            } flex items-center gap-1 sm:gap-1.5"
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
          <div class="px-4 sm:px-5 py-3.5 bg-zinc-50/95 dark:bg-[#0E1116]/95 border-t border-zinc-200/80 dark:border-white/10 space-y-3">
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
                  ? `<p class="text-zinc-700 dark:text-zinc-200"><strong class="text-teal-700 dark:text-teal-300">Age Pacing Tip:</strong> ${esc(plan.agePacingTip)}</p>`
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

function rerenderHydrationCardInPlace(cardEl) {
  const parent = cardEl?.parentElement;
  if (!parent) return;
  const latestState = store.getState();
  cardEl.outerHTML = renderHydrationTrackerWidget(latestState);
  bindHydrationTrackerEvents(parent);
}

export function bindHydrationTrackerEvents(root) {
  if (countdownTimerId) {
    clearInterval(countdownTimerId);
    countdownTimerId = null;
  }
  if (toggleFadeTimer) {
    clearTimeout(toggleFadeTimer);
    toggleFadeTimer = null;
  }

  const card = root.querySelector('#planner-hydration-card');
  const vessel = root.querySelector('#planner-hydration-vessel');
  const webglCanvas = root.querySelector('#planner-hydration-webgl');
  const sprayCanvas = root.querySelector('#planner-hydration-spray');
  const waterLayer = root.querySelector('#planner-hydration-water-layer');
  if (!card) return;

  const state = store.getState();
  const hydration = state.hydration || { glasses: 0, goalGlasses: 8 };
  const plan = calculatePersonalizedHydrationTarget(state.profile, state.profile?.illnessMode);
  const glasses = Math.max(0, Number(hydration.glasses) || 0);
  const pct = Math.min(
    100,
    Math.round(((glasses * GLASS_SIZE_ML) / Math.max(1, plan.targetMl)) * 100)
  );
  const isDark = state.theme === 'dark';

  // Keep simulation target synced cleanly even when water animation is OFF
  if (isWaterAnimEnabled && webglCanvas) {
    if (justToggledWaterOn) {
      justToggledWaterOn = false;
      waterController.sim.setTargetFillPct(pct, { immediate: true });
      waterController.sim.triggerWelcomeRipple();
      waterController.attach(webglCanvas, sprayCanvas, card, { targetFillPct: pct, isDark });
      if (waterLayer) {
        requestAnimationFrame(() => {
          waterLayer.classList.remove('opacity-0');
          waterLayer.classList.add('opacity-100');
        });
      }
    } else {
      // Detect external updates (e.g. NutriSense AI Copilot logging water) and trigger realistic splash
      if (pendingSplashKind) {
        pendingSplashKind = null;
      } else if (lastRenderedGlasses !== null && glasses !== lastRenderedGlasses) {
        const diff = glasses - lastRenderedGlasses;
        if (diff >= 2) {
          waterController.sim.triggerPour('bottle');
        } else if (diff > 0) {
          waterController.sim.triggerPour('glass');
        } else {
          waterController.sim.triggerPour('undo');
        }
      }
      waterController.attach(webglCanvas, sprayCanvas, card, { targetFillPct: pct, isDark });
    }
  } else {
    // True 0% GPU/CPU cleanup when OFF
    pendingSplashKind = null;
    waterController.detach();
    waterController.sim.setTargetFillPct(pct, { immediate: true });
  }
  lastRenderedGlasses = glasses;

  // Interactive Neon Water Droplet Toggle Button (ON <-> OFF)
  const animToggleBtn = card.querySelector('[data-action="toggle-hydration-water-anim"]');
  animToggleBtn?.addEventListener('click', () => {
    if (toggleFadeTimer) {
      clearTimeout(toggleFadeTimer);
      toggleFadeTimer = null;
    }

    const nextEnabled = !isWaterAnimEnabled;
    isWaterAnimEnabled = nextEnabled;
    saveHydrationWaterAnimPref(nextEnabled);

    if (!nextEnabled) {
      // Smoothly fade out WebGL water layer, then cleanly unmount & release GPU/CPU resources
      showToast('Water effect OFF — Battery saver');
      if (waterLayer) {
        waterLayer.classList.remove('opacity-100');
        waterLayer.classList.add('opacity-0');
        animToggleBtn.setAttribute('aria-pressed', 'false');
        toggleFadeTimer = setTimeout(() => {
          toggleFadeTimer = null;
          waterController.detach();
          const liveCard = document.getElementById('planner-hydration-card');
          if (liveCard) rerenderHydrationCardInPlace(liveCard);
        }, 210);
      } else {
        waterController.detach();
        rerenderHydrationCardInPlace(card);
      }
    } else {
      // Smoothly re-initialize WebGL water at exact current hydration level with welcoming settle ripple
      justToggledWaterOn = true;
      showToast('Water effect ON');
      rerenderHydrationCardInPlace(card);
    }
  });

  // Passive interactive cursor glide disturbance on the vessel (only active when WebGL water is ON)
  if (isWaterAnimEnabled && vessel) {
    let lastX = null;
    let lastTime = 0;
    vessel.addEventListener(
      'pointermove',
      (e) => {
        if (!isWaterAnimEnabled) return;
        const rect = vessel.getBoundingClientRect();
        if (rect.width <= 0) return;
        const xNorm = (e.clientX - rect.left) / rect.width;
        const now = performance.now();
        if (lastX !== null && now - lastTime > 8) {
          const dtSec = Math.max(0.012, (now - lastTime) / 1000);
          const speedPxPerSec = (e.clientX - lastX) / dtSec;
          waterController.sim.disturbPointer(xNorm, speedPxPerSec);
        }
        lastX = e.clientX;
        lastTime = now;
      },
      { passive: true }
    );
    vessel.addEventListener(
      'pointerleave',
      () => {
        lastX = null;
      },
      { passive: true }
    );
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
    if (isWaterAnimEnabled) {
      pendingSplashKind = 'glass';
      waterController.sim.triggerPour('glass');
      playWaterDropletSound('glass');
    }
    store.addWaterGlass(1);
    const { glasses: g, goalGlasses: goal } = store.getState().hydration || {
      glasses: 0,
      goalGlasses: 8,
    };
    showToast(`Logged +1 glass (${g}/${goal} glasses · ${(g * GLASS_SIZE_ML).toLocaleString()} ml)`);
  });

  // +Bottle (500 ml / +2 glasses)
  card.querySelector('[data-action="planner-add-bottle"]')?.addEventListener('click', () => {
    if (isWaterAnimEnabled) {
      pendingSplashKind = 'bottle';
      waterController.sim.triggerPour('bottle');
      playWaterDropletSound('bottle');
    }
    store.addWaterGlass(2);
    const { glasses: g, goalGlasses: goal } = store.getState().hydration || {
      glasses: 0,
      goalGlasses: 8,
    };
    showToast(
      `Logged +500ml bottle (${g}/${goal} glasses · ${(g * GLASS_SIZE_ML).toLocaleString()} ml)`
    );
  });

  // Undo -1 Glass
  card.querySelector('[data-action="planner-remove-water"]')?.addEventListener('click', () => {
    const cur = Number(store.getState().hydration?.glasses) || 0;
    if (cur <= 0) return;
    if (isWaterAnimEnabled) {
      pendingSplashKind = 'undo';
      waterController.sim.triggerPour('undo');
    }
    store.addWaterGlass(-1);
    const { glasses: g, goalGlasses: goal } = store.getState().hydration || {
      glasses: 0,
      goalGlasses: 8,
    };
    showToast(`Adjusted hydration to ${g}/${goal} glasses`);
  });

  // Interactive glass segment click (tap any segment to set exact glass count)
  card.querySelectorAll('[data-hydration-glass]').forEach((seg) => {
    seg.addEventListener('click', () => {
      const targetGlass = Number(seg.getAttribute('data-hydration-glass'));
      if (!Number.isFinite(targetGlass)) return;
      const cur = Number(store.getState().hydration?.glasses) || 0;
      const nextCount = cur === targetGlass ? targetGlass - 1 : targetGlass;
      const diff = nextCount - cur;
      if (isWaterAnimEnabled) {
        if (diff >= 2) {
          pendingSplashKind = 'bottle';
          waterController.sim.triggerPour('bottle');
          playWaterDropletSound('bottle');
        } else if (diff > 0) {
          pendingSplashKind = 'glass';
          waterController.sim.triggerPour('glass');
          playWaterDropletSound('glass');
        } else if (diff < 0) {
          pendingSplashKind = 'undo';
          waterController.sim.triggerPour('undo');
        }
      }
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
