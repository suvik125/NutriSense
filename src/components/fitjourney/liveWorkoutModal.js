/**
 * NutriSense FitJourney — Distraction-Free Live Workout Session Overlay
 * Mounted in a dedicated persistent portal (#fj-live-modal-root) outside #app so
 * 1-second timer ticks and in-modal controls perform surgical DOM updates with
 * zero modal/backdrop remounting, zero flicker, and zero input focus loss.
 */

import { resolveExerciseMedia } from '../../utils/fitjourneyAssets.js';
import { getExerciseMediaMap } from '../../services/fitjourneyMedia.js';
import { computeLiveTimerMetrics, escapeHtml } from '../../utils/fitjourneyEngine.js';

const PORTAL_ID = 'fj-live-modal-root';

// Module-scoped singleton lifecycle state (strictly one interval max)
let liveTimerInterval = null;
let mountedSessionId = null;
let mountedPositionMode = 'start';
let activeStoreRef = null;
let activeToastRef = null;

export function clearLiveWorkoutTimer() {
  if (liveTimerInterval !== null) {
    window.clearInterval(liveTimerInterval);
    liveTimerInterval = null;
  }
}

export function isLiveWorkoutTimerRunning() {
  return liveTimerInterval !== null;
}

function getOrCreatePortalRoot() {
  if (typeof document === 'undefined') return null;
  let root = document.getElementById(PORTAL_ID);
  if (!root) {
    root = document.createElement('div');
    root.id = PORTAL_ID;
    document.body.appendChild(root);
  }
  return root;
}

function renderQueueItemsHtml(exercises, activeIdx) {
  return exercises
    .map(
      (ex, i) => `
      <button
        type="button"
        data-fj-live-jump="${i}"
        class="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-xs text-left transition-colors ${
          i === activeIdx
            ? 'bg-[#B9F43A]/15 text-[#B9F43A] font-semibold'
            : 'hover:bg-[#1A251D] text-[#A7B0A5]'
        }"
      >
        <span class="truncate">${i + 1}. ${escapeHtml(ex.name)}</span>
        <span class="shrink-0 font-mono-num">${ex.completed ? '✓ Done' : `${ex.sets}×${ex.reps || `${ex.durationSec}s`}`}</span>
      </button>
    `
    )
    .join('');
}

export function renderLiveWorkoutModal({ session, gender, positionMode = 'start' }) {
  if (!session || !session.open) return '';

  const exercises = session.exercises || [];
  const metrics = computeLiveTimerMetrics(session);
  const { idx, current, isResting, radius, circumference, dashOffset } = metrics;

  if (!current) return '';

  const media = resolveExerciseMedia(current, gender, getExerciseMediaMap());
  const showingFinish = positionMode === 'finish' && media.hasSecondaryPosition && Boolean(media.secondaryUrl);
  const activePhotoUrl = showingFinish ? media.secondaryUrl : media.primaryUrl;
  const completedCount = exercises.filter((e) => e.completed).length;

  return `
    <div
      data-fj-live-backdrop
      class="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-3 sm:p-6 overflow-y-auto modal-backdrop-enter"
      role="dialog"
      aria-modal="true"
      aria-label="Live Workout Session"
    >
      <div
        data-fj-live-card
        class="w-full max-w-3xl bg-[#080D0A] text-[#F4F7F2] border border-[#B9F43A]/30 rounded-3xl overflow-hidden shadow-2xl modal-card-enter my-auto"
      >
        <!-- Header Bar -->
        <div class="px-5 py-4 bg-[#111914] border-b border-[#75D66D]/20 flex items-center justify-between gap-3">
          <div class="min-w-0">
            <p data-fj-live-header-meta class="text-[11px] font-semibold text-[#B9F43A]">
              Live Workout · ${escapeHtml(session.dayName)} · Exercise ${idx + 1} of ${exercises.length}
            </p>
            <h2 data-fj-live-title class="font-display text-lg font-bold truncate">${escapeHtml(session.title)}</h2>
          </div>
          <div class="flex items-center gap-2 shrink-0">
            <span data-fj-live-elapsed class="text-xs font-mono-num text-[#B9F43A] whitespace-nowrap">
              ${metrics.elapsedText}
            </span>
            <button
              type="button"
              data-fj-live-minimize
              class="px-3 py-1.5 rounded-xl text-xs font-semibold bg-[#1A251D] hover:bg-[#233328] text-[#F4F7F2] whitespace-nowrap"
            >
              Save &amp; Minimize
            </button>
          </div>
        </div>

        <div class="p-5 sm:p-6 grid grid-cols-1 md:grid-cols-12 gap-6 items-center">
          <!-- Left: Circular Timer Ring & Controls -->
          <div class="md:col-span-5 flex flex-col items-center text-center space-y-4">
            <p data-fj-live-phase class="text-xs font-semibold ${isResting ? 'text-[#75D66D]' : 'text-[#B9F43A]'}">
              ${metrics.phaseLabel}
            </p>

            <div class="relative w-48 h-48 sm:w-52 sm:h-52 flex items-center justify-center">
              <svg class="w-full h-full -rotate-90" viewBox="0 0 200 200">
                <circle cx="100" cy="100" r="${radius}" fill="none" stroke="#1A251D" stroke-width="12" />
                <circle
                  data-fj-live-ring
                  cx="100"
                  cy="100"
                  r="${radius}"
                  fill="none"
                  stroke="${metrics.ringStroke}"
                  stroke-width="12"
                  stroke-linecap="round"
                  stroke-dasharray="${circumference}"
                  stroke-dashoffset="${dashOffset}"
                  class="fj-ring-glow transition-all duration-300"
                />
              </svg>
              <div class="absolute inset-0 flex flex-col items-center justify-center">
                <span id="fj-live-clock" data-fj-live-clock class="font-mono-num text-4xl font-bold tracking-tight">
                  ${metrics.clockText}
                </span>
                <span data-fj-live-status class="text-xs text-[#A7B0A5] mt-1">
                  ${metrics.statusLabel}
                </span>
              </div>
            </div>

            <div class="flex flex-wrap items-center justify-center gap-2.5 w-full">
              <button
                type="button"
                data-fj-live-toggle-pause
                class="flex-1 min-w-[104px] py-2.5 px-3.5 rounded-xl text-xs font-bold bg-[#1A251D] hover:bg-[#243429] border border-[#75D66D]/25 whitespace-nowrap"
              >
                ${session.paused ? '▶ Resume' : '⏸ Pause'}
              </button>
              <button
                type="button"
                data-fj-live-rest
                class="flex-1 min-w-[104px] py-2.5 px-3.5 rounded-xl text-xs font-bold bg-[#1A251D] hover:bg-[#243429] border border-[#75D66D]/25 text-[#75D66D] whitespace-nowrap"
              >
                ${metrics.restButtonLabel}
              </button>
            </div>
          </div>

          <!-- Right: Current Exercise Real Photo, Inputs & Queue -->
          <div class="md:col-span-7 space-y-4">
            <div class="rounded-2xl bg-[#111914] border border-[#75D66D]/20 p-4 space-y-3">
              <!-- Framed Real Exercise Photo + Position Toggle -->
              <div class="fj-ex-photo-frame rounded-xl border border-[#75D66D]/25 h-36 sm:h-40 w-full">
                <img
                  data-fj-live-img
                  src="${escapeHtml(activePhotoUrl)}"
                  alt="${escapeHtml(current.name)} — ${showingFinish ? 'Finish' : 'Start'} position"
                  referrerpolicy="no-referrer"
                  data-fj-fallback-url="${escapeHtml(media.fallbackUrl)}"
                  class="w-full h-full object-cover object-center"
                />
                <div class="fj-ex-photo-vignette"></div>
                <span data-fj-live-pos-label class="absolute bottom-2 left-2.5 text-[11px] font-semibold text-[#F4F7F2] drop-shadow">
                  ${showingFinish ? 'Finish Position' : 'Start Position'}
                </span>
                <button
                  type="button"
                  data-fj-live-toggle-pos
                  class="fj-ex-pos-btn absolute bottom-2 right-2 px-2.5 py-1 rounded-lg text-[11px] font-semibold whitespace-nowrap ${media.hasSecondaryPosition ? '' : 'hidden'}"
                >
                  ${showingFinish ? 'Show Start' : 'Show Finish'}
                </button>
              </div>

              <div class="min-w-0">
                <p data-fj-live-ex-meta class="text-[11px] text-[#75D66D] font-semibold capitalize">${escapeHtml(current.category)} · ${escapeHtml(current.primaryMuscle)}</p>
                <h3 data-fj-live-ex-name class="font-display text-base font-bold truncate">${escapeHtml(current.name)}</h3>
                <p data-fj-live-ex-target class="text-xs text-[#A7B0A5] font-mono-num">
                  Target: ${current.sets} sets × ${current.reps ? `${current.reps} reps` : `${current.durationSec || 30}s`}
                </p>
              </div>

              <div class="grid grid-cols-3 gap-2">
                <div>
                  <label class="block text-[10px] text-[#A7B0A5] mb-1">Current Set</label>
                  <input
                    type="number"
                    min="1"
                    max="10"
                    data-fj-live-input="currentSet"
                    value="${current.currentSet || 1}"
                    class="w-full px-2.5 py-1.5 rounded-lg bg-[#080D0A] border border-[#243629] font-mono-num text-sm text-center"
                  />
                </div>
                <div>
                  <label data-fj-live-reps-label class="block text-[10px] text-[#A7B0A5] mb-1">${current.reps ? 'Actual Reps' : 'Actual Sec'}</label>
                  <input
                    type="number"
                    min="1"
                    max="300"
                    data-fj-live-input="actualReps"
                    value="${current.actualReps ?? current.reps ?? current.durationSec ?? 12}"
                    class="w-full px-2.5 py-1.5 rounded-lg bg-[#080D0A] border border-[#243629] font-mono-num text-sm text-center"
                  />
                </div>
                <div>
                  <label class="block text-[10px] text-[#A7B0A5] mb-1">Weight (kg)</label>
                  <input
                    type="number"
                    min="0"
                    max="400"
                    step="0.5"
                    data-fj-live-input="weightKg"
                    value="${current.weightKg ?? 0}"
                    class="w-full px-2.5 py-1.5 rounded-lg bg-[#080D0A] border border-[#243629] font-mono-num text-sm text-center"
                  />
                </div>
              </div>

              <div class="flex gap-2">
                <button
                  type="button"
                  data-fj-live-complete-ex
                  class="flex-1 py-2.5 px-4 rounded-xl text-xs fj-cta-btn whitespace-nowrap"
                >
                  ${current.completed ? '✓ Completed — Next →' : 'Complete Exercise →'}
                </button>
                <button
                  type="button"
                  data-fj-live-next
                  class="px-3.5 py-2.5 rounded-xl text-xs font-semibold bg-[#1A251D] hover:bg-[#26382B] whitespace-nowrap ${idx < exercises.length - 1 ? '' : 'hidden'}"
                >
                  Skip
                </button>
              </div>
            </div>

            <!-- Exercise Queue Preview -->
            <div data-fj-live-queue class="rounded-2xl bg-[#111914] border border-[#75D66D]/15 p-3 max-h-36 overflow-y-auto space-y-1.5">
              ${renderQueueItemsHtml(exercises, idx)}
            </div>
          </div>
        </div>

        <!-- Footer: Difficulty Feedback & Finish Workout -->
        <div class="px-5 py-4 bg-[#111914] border-t border-[#75D66D]/20 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div class="flex items-center gap-2 flex-wrap text-xs">
            <span class="text-[#A7B0A5]">Effort feedback:</span>
            ${[
              { id: 'too_easy', label: 'Too Easy' },
              { id: 'just_right', label: 'Just Right' },
              { id: 'too_hard', label: 'Too Hard' },
            ]
              .map(
                (fb) => `
              <button
                type="button"
                data-fj-live-feedback="${fb.id}"
                class="px-2.5 py-1 rounded-lg border text-xs font-medium whitespace-nowrap ${
                  (session.difficultyFeedback || 'just_right') === fb.id
                    ? 'bg-[#B9F43A] text-[#080D0A] border-[#B9F43A] font-semibold'
                    : 'bg-[#1A251D] border-[#243629] text-[#A7B0A5]'
                }"
              >${fb.label}</button>
            `
              )
              .join('')}
          </div>

          <div class="flex items-center gap-2">
            <button
              type="button"
              data-fj-live-discard
              class="px-3.5 py-2 rounded-xl text-xs font-semibold text-red-400 hover:bg-red-500/10 whitespace-nowrap"
            >
              Discard
            </button>
            <button
              type="button"
              data-fj-live-finish
              class="px-4 py-2 rounded-xl text-xs fj-cta-btn whitespace-nowrap"
            >
              End &amp; Save Workout (${completedCount}/${exercises.length})
            </button>
          </div>
        </div>
      </div>
    </div>
  `;
}

/**
 * Surgically updates ONLY the timer-related DOM nodes on every 1-second tick.
 * Never touches backdrop, modal container, exercise image, or form inputs.
 */
function patchLiveWorkoutTimerDOM(portal, session, { forcePhaseSync = false } = {}) {
  if (!portal || !session) return;
  const metrics = computeLiveTimerMetrics(session);

  const clockEl = portal.querySelector('[data-fj-live-clock]');
  if (clockEl && clockEl.textContent !== metrics.clockText) {
    clockEl.textContent = metrics.clockText;
  }

  const elapsedEl = portal.querySelector('[data-fj-live-elapsed]');
  if (elapsedEl && elapsedEl.textContent !== metrics.elapsedText) {
    elapsedEl.textContent = metrics.elapsedText;
  }

  const ringEl = portal.querySelector('[data-fj-live-ring]');
  if (ringEl) {
    ringEl.setAttribute('stroke-dashoffset', String(metrics.dashOffset));
    if (forcePhaseSync || ringEl.getAttribute('stroke') !== metrics.ringStroke) {
      ringEl.setAttribute('stroke', metrics.ringStroke);
    }
  }

  const statusEl = portal.querySelector('[data-fj-live-status]');
  if (statusEl && statusEl.textContent !== metrics.statusLabel) {
    statusEl.textContent = metrics.statusLabel;
  }

  if (forcePhaseSync) {
    const phaseEl = portal.querySelector('[data-fj-live-phase]');
    if (phaseEl) {
      phaseEl.textContent = metrics.phaseLabel;
      phaseEl.classList.toggle('text-[#75D66D]', metrics.isResting);
      phaseEl.classList.toggle('text-[#B9F43A]', !metrics.isResting);
    }

    const restBtn = portal.querySelector('[data-fj-live-rest]');
    if (restBtn) {
      restBtn.textContent = metrics.restButtonLabel;
    }
  }

  const pauseBtn = portal.querySelector('[data-fj-live-toggle-pause]');
  const expectedPauseText = session.paused ? '▶ Resume' : '⏸ Pause';
  if (pauseBtn && pauseBtn.textContent.trim() !== expectedPauseText) {
    pauseBtn.textContent = expectedPauseText;
  }
}

/**
 * Surgically updates the exercise photograph & Start/Finish toggle without recreating <img>.
 */
function patchLiveWorkoutPhotoDOM(portal, current, gender) {
  if (!portal || !current) return;
  const media = resolveExerciseMedia(current, gender, getExerciseMediaMap());
  const showingFinish =
    mountedPositionMode === 'finish' && media.hasSecondaryPosition && Boolean(media.secondaryUrl);
  const activePhotoUrl = showingFinish ? media.secondaryUrl : media.primaryUrl;

  const imgEl = portal.querySelector('[data-fj-live-img]');
  if (imgEl) {
    imgEl.dataset.fjFallbackUrl = media.fallbackUrl;
    if (imgEl.getAttribute('src') !== activePhotoUrl) {
      imgEl.setAttribute('src', activePhotoUrl);
    }
    imgEl.setAttribute(
      'alt',
      `${current.name} — ${showingFinish ? 'Finish' : 'Start'} position`
    );
  }

  const posLabel = portal.querySelector('[data-fj-live-pos-label]');
  if (posLabel) {
    posLabel.textContent = showingFinish ? 'Finish Position' : 'Start Position';
  }

  const toggleBtn = portal.querySelector('[data-fj-live-toggle-pos]');
  if (toggleBtn) {
    toggleBtn.classList.toggle('hidden', !media.hasSecondaryPosition);
    toggleBtn.textContent = showingFinish ? 'Show Start' : 'Show Finish';
  }
}

/**
 * Updates the active exercise card, inputs, queue, and footer counters in place when
 * switching exercises (Complete Exercise, Skip, Queue Jump) without unmounting the modal.
 */
function patchLiveWorkoutExerciseDOM(portal, session, gender) {
  if (!portal || !session) return;
  const exercises = session.exercises || [];
  const metrics = computeLiveTimerMetrics(session);
  const { idx, current } = metrics;
  if (!current) return;

  const headerMeta = portal.querySelector('[data-fj-live-header-meta]');
  if (headerMeta) {
    headerMeta.textContent = `Live Workout · ${session.dayName} · Exercise ${idx + 1} of ${exercises.length}`;
  }

  patchLiveWorkoutPhotoDOM(portal, current, gender);

  const exMeta = portal.querySelector('[data-fj-live-ex-meta]');
  if (exMeta) {
    exMeta.textContent = `${current.category} · ${current.primaryMuscle}`;
  }

  const exName = portal.querySelector('[data-fj-live-ex-name]');
  if (exName) {
    exName.textContent = current.name;
  }

  const exTarget = portal.querySelector('[data-fj-live-ex-target]');
  if (exTarget) {
    exTarget.textContent = `Target: ${current.sets} sets × ${
      current.reps ? `${current.reps} reps` : `${current.durationSec || 30}s`
    }`;
  }

  const repsLabel = portal.querySelector('[data-fj-live-reps-label]');
  if (repsLabel) {
    repsLabel.textContent = current.reps ? 'Actual Reps' : 'Actual Sec';
  }

  const setInput = portal.querySelector('[data-fj-live-input="currentSet"]');
  if (setInput) setInput.value = String(current.currentSet || 1);

  const repsInput = portal.querySelector('[data-fj-live-input="actualReps"]');
  if (repsInput) repsInput.value = String(current.actualReps ?? current.reps ?? current.durationSec ?? 12);

  const weightInput = portal.querySelector('[data-fj-live-input="weightKg"]');
  if (weightInput) weightInput.value = String(current.weightKg ?? 0);

  const completeBtn = portal.querySelector('[data-fj-live-complete-ex]');
  if (completeBtn) {
    completeBtn.textContent = current.completed ? '✓ Completed — Next →' : 'Complete Exercise →';
  }

  const nextBtn = portal.querySelector('[data-fj-live-next]');
  if (nextBtn) {
    nextBtn.classList.toggle('hidden', idx >= exercises.length - 1);
  }

  const queueEl = portal.querySelector('[data-fj-live-queue]');
  if (queueEl) {
    queueEl.innerHTML = renderQueueItemsHtml(exercises, idx);
    bindQueueJumpButtons(portal);
  }

  const completedCount = exercises.filter((e) => e.completed).length;
  const finishBtn = portal.querySelector('[data-fj-live-finish]');
  if (finishBtn) {
    finishBtn.textContent = `End & Save Workout (${completedCount}/${exercises.length})`;
  }

  patchLiveWorkoutTimerDOM(portal, session, { forcePhaseSync: true });
}

function patchFeedbackButtonsDOM(portal, feedbackId) {
  if (!portal) return;
  const selected = feedbackId || 'just_right';
  portal.querySelectorAll('[data-fj-live-feedback]').forEach((btn) => {
    const active = btn.getAttribute('data-fj-live-feedback') === selected;
    btn.className = `px-2.5 py-1 rounded-lg border text-xs font-medium whitespace-nowrap ${
      active
        ? 'bg-[#B9F43A] text-[#080D0A] border-[#B9F43A] font-semibold'
        : 'bg-[#1A251D] border-[#243629] text-[#A7B0A5]'
    }`;
  });
}

function syncSingleTimerInterval(portal) {
  clearLiveWorkoutTimer();
  const store = activeStoreRef;
  if (!store || !portal) return;
  const state = store.getState();
  const session = state.fitjourney?.activeLiveSession;
  if (state.activeView !== 'fitjourney' || !session || !session.open || session.paused) {
    return;
  }

  liveTimerInterval = window.setInterval(() => {
    const latestState = store.getState();
    const cur = latestState.fitjourney?.activeLiveSession;
    if (latestState.activeView !== 'fitjourney' || !cur || !cur.open || cur.paused) {
      clearLiveWorkoutTimer();
      return;
    }
    const step = store.tickFitJourneyLiveSession();
    if (step?.changed) {
      patchLiveWorkoutTimerDOM(portal, step.session, { forcePhaseSync: step.phaseChanged });
    }
  }, 1000);
}

function bindQueueJumpButtons(portal) {
  portal.querySelectorAll('[data-fj-live-jump]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const store = activeStoreRef;
      if (!store) return;
      mountedPositionMode = 'start';
      const updated = store.jumpFitJourneyLiveExercise(
        Number(btn.getAttribute('data-fj-live-jump')),
        { silent: true }
      );
      if (updated) {
        patchLiveWorkoutExerciseDOM(portal, updated, store.getState().profile?.biometrics?.gender);
      }
    });
  });
}

function bindLiveWorkoutModalEvents(portal) {
  // Remove initial open animation classes once finished so they can never replay
  const backdrop = portal.querySelector('[data-fj-live-backdrop]');
  const card = portal.querySelector('[data-fj-live-card]');
  backdrop?.addEventListener(
    'animationend',
    () => backdrop.classList.remove('modal-backdrop-enter'),
    { once: true }
  );
  card?.addEventListener(
    'animationend',
    () => card.classList.remove('modal-card-enter'),
    { once: true }
  );

  // Safe image error fallback handler (no inline event attribute needed)
  const imgEl = portal.querySelector('[data-fj-live-img]');
  imgEl?.addEventListener('error', () => {
    const fb = imgEl.dataset.fjFallbackUrl;
    if (fb && imgEl.getAttribute('src') !== fb) {
      imgEl.setAttribute('src', fb);
    }
  });

  // Start / Finish position photo toggle (in-place src swap, zero remount)
  portal.querySelector('[data-fj-live-toggle-pos]')?.addEventListener('click', () => {
    const store = activeStoreRef;
    if (!store) return;
    const state = store.getState();
    const session = state.fitjourney?.activeLiveSession;
    if (!session) return;
    const metrics = computeLiveTimerMetrics(session);
    mountedPositionMode = mountedPositionMode === 'finish' ? 'start' : 'finish';
    patchLiveWorkoutPhotoDOM(portal, metrics.current, state.profile?.biometrics?.gender);
  });

  // Save & Minimize: stop timer, persist, unmount portal, update underlying banner
  portal.querySelector('[data-fj-live-minimize]')?.addEventListener('click', () => {
    const store = activeStoreRef;
    clearLiveWorkoutTimer();
    if (store) {
      store.updateFitJourneyLiveSession({ open: false, paused: true });
    }
    if (activeToastRef) {
      activeToastRef('Live workout paused & saved — resume anytime');
    }
  });

  // Pause / Resume: silent state update + persist + start/stop single timer
  portal.querySelector('[data-fj-live-toggle-pause]')?.addEventListener('click', () => {
    const store = activeStoreRef;
    if (!store) return;
    const cur = store.getState().fitjourney?.activeLiveSession;
    if (!cur) return;
    const updated = store.updateFitJourneyLiveSessionSilent(
      { paused: !cur.paused },
      { persist: true }
    );
    if (updated) {
      patchLiveWorkoutTimerDOM(portal, updated);
      syncSingleTimerInterval(portal);
    }
  });

  // Rest / Skip Rest: silent state update + persist + surgical phase/ring update
  portal.querySelector('[data-fj-live-rest]')?.addEventListener('click', () => {
    const store = activeStoreRef;
    if (!store) return;
    const updated = store.toggleFitJourneyLiveRestMode({ silent: true });
    if (updated) {
      patchLiveWorkoutTimerDOM(portal, updated, { forcePhaseSync: true });
    }
  });

  // User Inputs: silent updates on input & change so typing NEVER loses focus
  portal.querySelectorAll('[data-fj-live-input]').forEach((inp) => {
    const handleFieldUpdate = () => {
      const store = activeStoreRef;
      if (!store) return;
      const raw = inp.value.trim();
      if (raw === '') return;
      const parsed = Number(raw);
      if (!Number.isFinite(parsed)) return;
      const field = inp.getAttribute('data-fj-live-input');
      const updated = store.updateFitJourneyLiveExerciseField(field, parsed, { silent: true });
      if (updated && field === 'currentSet') {
        patchLiveWorkoutTimerDOM(portal, updated);
      }
    };
    inp.addEventListener('input', handleFieldUpdate);
    inp.addEventListener('change', handleFieldUpdate);
  });

  // Complete Exercise -> advance silently & patch exercise panel in place
  portal.querySelector('[data-fj-live-complete-ex]')?.addEventListener('click', () => {
    const store = activeStoreRef;
    if (!store) return;
    mountedPositionMode = 'start';
    const updated = store.completeCurrentFitJourneyLiveExercise({ silent: true });
    if (updated) {
      patchLiveWorkoutExerciseDOM(portal, updated, store.getState().profile?.biometrics?.gender);
    }
  });

  // Skip -> advance silently & patch exercise panel in place
  portal.querySelector('[data-fj-live-next]')?.addEventListener('click', () => {
    const store = activeStoreRef;
    if (!store) return;
    mountedPositionMode = 'start';
    const updated = store.advanceFitJourneyLiveExercise({ silent: true });
    if (updated) {
      patchLiveWorkoutExerciseDOM(portal, updated, store.getState().profile?.biometrics?.gender);
    }
  });

  // Queue jump buttons
  bindQueueJumpButtons(portal);

  // Effort feedback buttons -> silent update + persist + in-place button styling
  portal.querySelectorAll('[data-fj-live-feedback]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const store = activeStoreRef;
      if (!store) return;
      const fb = btn.getAttribute('data-fj-live-feedback');
      const updated = store.updateFitJourneyLiveSessionSilent(
        { difficultyFeedback: fb },
        { persist: true }
      );
      if (updated) {
        patchFeedbackButtonsDOM(portal, updated.difficultyFeedback);
      }
    });
  });

  // Discard -> clear timer, clear session, unmount portal
  portal.querySelector('[data-fj-live-discard]')?.addEventListener('click', () => {
    const store = activeStoreRef;
    clearLiveWorkoutTimer();
    if (store) {
      store.discardFitJourneyLiveSession();
    }
    if (activeToastRef) {
      activeToastRef('Live session discarded');
    }
  });

  // End & Save Workout -> clear timer, log workout, clear session, unmount portal
  portal.querySelector('[data-fj-live-finish]')?.addEventListener('click', () => {
    const store = activeStoreRef;
    clearLiveWorkoutTimer();
    if (store) {
      store.finishFitJourneyLiveSession();
    }
    if (activeToastRef) {
      activeToastRef('Workout saved! Progress metrics & muscle map updated.');
    }
  });
}

/**
 * Unmounts the persistent Live Workout modal portal and clears any running interval.
 * Optionally pauses & persists an open session when navigating away from /fitjourney.
 */
export function cleanupLiveWorkoutModal({ pauseIfOpen = false, store = null } = {}) {
  clearLiveWorkoutTimer();
  const storeToUse = store || activeStoreRef;
  if (pauseIfOpen && storeToUse) {
    const cur = storeToUse.getState().fitjourney?.activeLiveSession;
    if (cur && cur.open) {
      storeToUse.updateFitJourneyLiveSessionSilent(
        { open: false, paused: true },
        { persist: true }
      );
    }
  }
  mountedSessionId = null;
  mountedPositionMode = 'start';
  if (typeof document !== 'undefined') {
    const portal = document.getElementById(PORTAL_ID);
    if (portal && portal.innerHTML !== '') {
      portal.innerHTML = '';
    }
  }
}

/**
 * Synchronizes the dedicated Live Workout modal portal with app state.
 * - Mounts once on initial open (never re-mounting on background #app renders or timer ticks).
 * - Cleans up immediately when closed or when navigating away from /fitjourney.
 */
export function syncLiveWorkoutModalHost({ state, store, showToastFn = null } = {}) {
  if (store) activeStoreRef = store;
  if (showToastFn) activeToastRef = showToastFn;

  const isOnFitJourney = state?.activeView === 'fitjourney';
  const session = state?.fitjourney?.activeLiveSession;

  if (!isOnFitJourney) {
    cleanupLiveWorkoutModal({ pauseIfOpen: true, store: activeStoreRef });
    return;
  }

  if (!session || !session.open) {
    cleanupLiveWorkoutModal({ pauseIfOpen: false, store: activeStoreRef });
    return;
  }

  const portal = getOrCreatePortalRoot();
  if (!portal) return;

  const gender = state.profile?.biometrics?.gender;

  // Already mounted for this exact live session: keep backdrop, card, img & inputs intact!
  if (mountedSessionId === session.id && portal.querySelector('[data-fj-live-backdrop]')) {
    const metrics = computeLiveTimerMetrics(session);
    patchLiveWorkoutTimerDOM(portal, session);
    patchLiveWorkoutPhotoDOM(portal, metrics.current, gender);
    syncSingleTimerInterval(portal);
    return;
  }

  // Initial mount for a newly opened or resumed session
  mountedSessionId = session.id;
  mountedPositionMode = 'start';
  portal.innerHTML = renderLiveWorkoutModal({
    session,
    gender,
    positionMode: mountedPositionMode,
  });
  bindLiveWorkoutModalEvents(portal);
  syncSingleTimerInterval(portal);
}
