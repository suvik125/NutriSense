/**
 * NutriSense FitJourney — Main Module Shell & Event Controller
 * Renders isolated .fj-shell workspace with Desktop 8-tab Sidebar, Mobile 5-tab + More bar,
 * Onboarding Wizard, Live Workout Session Overlay, and Exercise Detail Modal.
 */

import { store } from '../state/store.js';
import { showToast } from '../components/toast.js';
import { getFitJourneyAssets } from '../utils/fitjourneyAssets.js';
import { renderUserAvatar } from '../utils/avatar.js';
import {
  computeFitJourneyMetrics,
  computeMuscleHeatmap,
  escapeHtml,
  validateBodyMeasurement,
  validateFitnessProfile,
} from '../utils/fitjourneyEngine.js';
import { EXERCISE_LIBRARY } from '../data/fitjourneyExercises.js';
import { getLocalDateKey, getRealTimeTodayShort } from '../utils/dateTime.js';
import { getTodayISO } from '../utils/nutrition.js';
import { hydrateFitJourneyExerciseMedia } from '../services/fitjourneyMedia.js';
import { fetchExerciseLibraryMedia } from '../services/fitjourneyDb.js';
import { renderOnboardingWizard } from '../components/fitjourney/onboardingWizard.js';
import {
  clearLiveWorkoutTimer,
  syncLiveWorkoutModalHost,
} from '../components/fitjourney/liveWorkoutModal.js';
import { renderExerciseDetailModal } from '../components/fitjourney/exerciseDetailModal.js';
import {
  renderBodyStatsSection,
  renderFitnessProfileSection,
  renderHistorySection,
  renderOverviewSection,
  renderPlanSection,
  renderProgressSection,
  renderRecoverySection,
  renderWorkoutsLibrarySection,
} from '../components/fitjourney/sections.js';

const FITJOURNEY_TABS = [
  { id: 'overview', label: 'Overview', glyph: '◈' },
  { id: 'plan', label: 'My Plan', glyph: '▦' },
  { id: 'workouts', label: 'Workouts', glyph: '⚡' },
  { id: 'progress', label: 'Progress', glyph: '▲' },
  { id: 'bodystats', label: 'Body Stats', glyph: '◎' },
  { id: 'recovery', label: 'Recovery', glyph: '✦' },
  { id: 'history', label: 'History', glyph: '◷' },
  { id: 'fj_profile', label: 'Profile', glyph: '●' },
];

// Local interactive UI state inside FitJourney (non-persisted ephemeral UI controls)
const fjViewUI = {
  activeTab: 'overview',
  drawerOpen: false,
  timeframe: '1W',
  selectedPlanDay: getRealTimeTodayShort(),
  selectedPlanDate: getLocalDateKey(),
  selectedMuscle: 'quads',
  exerciseModalId: null,
  modalPositionMode: 'start',
  libraryFilter: { query: '', category: 'All', muscle: 'All' },
  onboardingMode: false,
  onboardingStep: 1,
  onboardingDraft: null,
};

let drawerEscListenerBound = false;

function setFitJourneyDrawerOpen(open, { restoreFocus = false } = {}) {
  fjViewUI.drawerOpen = Boolean(open);
  if (typeof document === 'undefined') return;
  const overlay = document.querySelector('[data-fj-drawer-overlay]');
  const trigger = document.querySelector('[data-fj-menu-trigger]');
  if (overlay) {
    overlay.classList.toggle('fj-drawer-open', fjViewUI.drawerOpen);
    overlay.setAttribute('aria-hidden', fjViewUI.drawerOpen ? 'false' : 'true');
  }
  if (trigger) {
    trigger.setAttribute('aria-expanded', fjViewUI.drawerOpen ? 'true' : 'false');
    if (!fjViewUI.drawerOpen && restoreFocus) {
      trigger.focus();
    }
  }
  if (fjViewUI.drawerOpen) {
    const closeBtn = overlay?.querySelector('[data-fj-drawer-close]');
    if (closeBtn) closeBtn.focus();
  }
}

function ensureDrawerEscListener() {
  if (drawerEscListenerBound || typeof window === 'undefined') return;
  drawerEscListenerBound = true;
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && fjViewUI.drawerOpen) {
      setFitJourneyDrawerOpen(false, { restoreFocus: true });
    }
  });
}

function ensureOnboardingDraft(fj) {
  if (!fjViewUI.onboardingDraft) {
    fjViewUI.onboardingDraft = {
      experienceLevel: fj.fitnessProfile?.experienceLevel || 'beginner',
      preferredDays: [...(fj.fitnessProfile?.preferredDays || ['Mon', 'Wed', 'Fri', 'Sat'])],
      availableMinutes: fj.fitnessProfile?.availableMinutes || 30,
      equipment: fj.fitnessProfile?.equipment || 'no_equipment',
      limitations: [...(fj.fitnessProfile?.limitations || [])],
      readiness: { ...(fj.fitnessProfile?.readiness || {}) },
      targetWeightKg: fj.fitnessProfile?.targetWeightKg ?? null,
    };
  }
  return fjViewUI.onboardingDraft;
}

export function renderFitJourneyView(state) {
  const fj = state.fitjourney;
  const bio = state.profile.biometrics;
  const assets = getFitJourneyAssets(bio.gender);
  const todayISO = getLocalDateKey();
  if (fjViewUI.selectedPlanDate !== todayISO) {
    fjViewUI.selectedPlanDay = getRealTimeTodayShort();
    fjViewUI.selectedPlanDate = todayISO;
  }

  const metrics = computeFitJourneyMetrics({
    workoutLogs: fj.workoutLogs || [],
    activityCalorieLogs: fj.activityCalorieLogs || [],
    plan: fj.activeProgram,
    bodyMeasurements: fj.bodyMeasurements || [],
    timeframe: fjViewUI.timeframe,
    referenceDateISO: todayISO,
  });

  const heatmap = computeMuscleHeatmap(fj.workoutLogs || [], EXERCISE_LIBRARY, todayISO);

  const showOnboarding = !fj.onboardingCompleted || fjViewUI.onboardingMode;
  const draft = showOnboarding ? ensureOnboardingDraft(fj) : null;

  let mainPanelHtml = '';
  if (showOnboarding) {
    mainPanelHtml = `
      <div class="space-y-4">
        <div class="fj-hero-banner rounded-3xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <p class="text-xs font-semibold uppercase tracking-wider text-[#B9F43A]">NutriSense FitJourney</p>
            <h1 class="font-display text-2xl font-extrabold text-[#F4F7F2] mt-0.5">Plan. Move. Track. Grow.</h1>
            <p class="text-xs text-[#A7B0A5] mt-1">
              Answer 4 quick steps so FitJourney can generate a safe, realistic 7-day workout plan synced with your NutriSense profile.
            </p>
          </div>
          ${
            !fj.onboardingCompleted
              ? `<button type="button" data-fj-quick-setup class="px-4 py-2.5 rounded-xl text-xs font-semibold bg-[#1A251D] hover:bg-[#25362A] text-[#B9F43A] border border-[#B9F43A]/35 shrink-0">Quick Start with Defaults</button>`
              : `<button type="button" data-fj-cancel-onboarding class="px-4 py-2.5 rounded-xl text-xs font-semibold bg-[#1A251D] text-[#F4F7F2] shrink-0">Cancel</button>`
          }
        </div>
        ${renderOnboardingWizard({ state, draft, step: fjViewUI.onboardingStep })}
      </div>
    `;
  } else {
    switch (fjViewUI.activeTab) {
      case 'plan':
        mainPanelHtml = renderPlanSection({ state, fj, selectedDay: fjViewUI.selectedPlanDay });
        break;
      case 'workouts':
        mainPanelHtml = renderWorkoutsLibrarySection({ state, filter: fjViewUI.libraryFilter });
        break;
      case 'progress':
        mainPanelHtml = renderProgressSection({ state, fj, metrics, timeframe: fjViewUI.timeframe });
        break;
      case 'bodystats':
        mainPanelHtml = renderBodyStatsSection({
          state,
          fj,
          heatmap,
          selectedMuscle: fjViewUI.selectedMuscle,
        });
        break;
      case 'recovery':
        mainPanelHtml = renderRecoverySection({ fj });
        break;
      case 'history':
        mainPanelHtml = renderHistorySection({ fj, metrics });
        break;
      case 'fj_profile':
        mainPanelHtml = renderFitnessProfileSection({ state, fj });
        break;
      case 'overview':
      default:
        mainPanelHtml = renderOverviewSection({
          state,
          fj,
          metrics,
          heatmap,
          timeframe: fjViewUI.timeframe,
        });
        break;
    }
  }

  const liveSession = fj.activeLiveSession;
  const hasMinimizedLive = Boolean(liveSession && !liveSession.open);
  const goalLabels = {
    lose: 'Fat Loss',
    maintain: 'Maintain Weight',
    recomp: 'Recomposition',
    gain: 'Lean Muscle Gain',
  };

  const activeTabMeta = showOnboarding
    ? { id: 'setup', label: 'Setup', glyph: '✦' }
    : FITJOURNEY_TABS.find((t) => t.id === fjViewUI.activeTab) || FITJOURNEY_TABS[0];
  const currentGoalLabel = goalLabels[bio.goal] || 'Balanced Fitness';
  const drawerOpenClass = fjViewUI.drawerOpen ? 'fj-drawer-open' : '';

  return `
    <div class="fj-shell p-3 sm:p-5 lg:p-6">
      ${
        !state.isAuthenticated
          ? `
            <div class="mb-4 p-3.5 rounded-2xl fj-surface-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
              <p class="text-[var(--fj-muted)]">
                <strong class="text-[var(--fj-text)]">Local Preview Active:</strong> Sign in or use Demo Mode to sync FitJourney workouts, body stats, and preferences to your account.
              </p>
              <div class="flex items-center gap-2 shrink-0">
                <button type="button" data-action="demo-signin-fj" class="px-3 py-1.5 rounded-lg font-semibold fj-card hover:border-[#B9F43A]">
                  Demo Sign-in
                </button>
                <button type="button" data-action="open-auth" class="px-3 py-1.5 rounded-lg fj-cta-btn">
                  Sign In
                </button>
              </div>
            </div>
          `
          : ''
      }

      ${
        hasMinimizedLive
          ? `
            <div class="mb-4 p-3.5 rounded-2xl bg-[#B9F43A]/15 border border-[#B9F43A] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
              <div>
                <p class="font-bold text-[#658C0A] dark:text-[#B9F43A]">Unfinished Live Workout Saved</p>
                <p class="text-[var(--fj-muted)]">${escapeHtml(liveSession.title)} (${liveSession.dayName}) is paused and ready to resume.</p>
              </div>
              <div class="flex items-center gap-2 shrink-0">
                <button type="button" data-fj-resume-live class="px-3.5 py-1.5 rounded-xl fj-cta-btn">Resume Session</button>
                <button type="button" data-fj-live-discard class="px-3 py-1.5 rounded-xl fj-surface-2 text-red-500">Discard</button>
              </div>
            </div>
          `
          : ''
      }

      <!-- Prominent FitJourney Header Bar with Highlighted ☰ Menu Trigger -->
      <div class="fj-topbar rounded-2xl px-3.5 py-2.5 sm:px-4 sm:py-3 mb-5 flex items-center justify-between gap-3 flex-wrap">
        <div class="flex items-center gap-3 min-w-0">
          <button
            type="button"
            data-fj-menu-trigger
            aria-controls="fj-nav-drawer"
            aria-expanded="${fjViewUI.drawerOpen ? 'true' : 'false'}"
            aria-label="Open FitJourney navigation menu"
            class="fj-menu-trigger inline-flex items-center gap-2.5 px-4 py-2.5 min-h-[44px] rounded-xl text-[15px] sm:text-base font-bold tracking-tight whitespace-nowrap shrink-0 cursor-pointer"
          >
            <svg
              class="w-5 h-5 shrink-0 fj-menu-trigger-icon"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2.35"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <line x1="3.5" y1="6.5" x2="20.5" y2="6.5" />
              <line x1="3.5" y1="12" x2="20.5" y2="12" />
              <line x1="3.5" y1="17.5" x2="20.5" y2="17.5" />
            </svg>
            <span>Menu</span>
          </button>

          <div
            data-fj-active-section-pill
            class="fj-active-tab-pill inline-flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs sm:text-sm font-semibold min-w-0"
          >
            <span class="text-[#658C0A] dark:text-[#B9F43A] text-xs shrink-0" aria-hidden="true">${activeTabMeta.glyph}</span>
            <span class="truncate">${escapeHtml(activeTabMeta.label)}</span>
          </div>
        </div>

        <div class="hidden sm:flex items-center gap-2.5 shrink-0 text-xs">
          <div class="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl fj-surface-2 border border-[var(--fj-border)]">
            <span class="text-[var(--fj-muted)]">Goal:</span>
            <span class="font-bold text-[#658C0A] dark:text-[#B9F43A] whitespace-nowrap">${escapeHtml(currentGoalLabel)}</span>
          </div>
          <div class="hidden md:inline-flex items-center gap-2 px-2.5 py-1 rounded-xl fj-surface-2 border border-[var(--fj-border)]">
            ${renderUserAvatar(state.profile, {
              sizeClass: 'w-6 h-6',
              roundedClass: 'rounded-full',
              textClass: 'text-[9px] font-bold',
              bgClass: 'bg-[#1A251D] text-[#B9F43A]',
              borderClass: 'border border-[#B9F43A]/40',
              fallbackImageUrl: assets.avatarImage,
              alt: state.profile.name || assets.genderLabel,
              dataAttr: 'data-fj-topbar-avatar',
            })}
            <span class="font-medium text-[var(--fj-muted)] whitespace-nowrap">${assets.genderLabel}</span>
          </div>
        </div>
      </div>

      <!-- Full-Width Main Workspace -->
      <div class="w-full min-w-0">
        ${mainPanelHtml}
      </div>

      <!-- Collapsible Glassmorphic Slide-Over Navigation Drawer (sits below z-40 navbar & above content) -->
      <div
        data-fj-drawer-overlay
        aria-hidden="${fjViewUI.drawerOpen ? 'false' : 'true'}"
        class="fj-drawer-overlay fixed inset-0 z-[39] ${drawerOpenClass}"
      >
        <div
          data-fj-drawer-backdrop
          class="fj-drawer-backdrop fixed inset-0"
        ></div>

        <aside
          id="fj-nav-drawer"
          role="dialog"
          aria-modal="true"
          aria-label="FitJourney navigation menu"
          class="fj-drawer-panel fixed left-3 sm:left-4 top-[76px] bottom-[84px] lg:bottom-4 w-[min(316px,calc(100vw-24px))] rounded-3xl p-4 sm:p-5 flex flex-col justify-between overflow-y-auto"
        >
          <div class="space-y-4">
            <div class="flex items-start justify-between gap-3 pb-3 border-b border-[var(--fj-border)]">
              <div class="min-w-0">
                <p class="font-display text-base font-extrabold tracking-tight">
                  NutriSense <span class="text-[#658C0A] dark:text-[#B9F43A]">FitJourney</span>
                </p>
                <p class="text-[11px] text-[var(--fj-muted)] mt-0.5">Plan. Move. Track. Grow.</p>
              </div>
              <button
                type="button"
                data-fj-drawer-close
                aria-label="Close FitJourney menu"
                class="w-9 h-9 rounded-xl flex items-center justify-center fj-surface-2 hover:border-[#B9F43A] border border-[var(--fj-border)] text-base font-bold leading-none shrink-0 transition-colors cursor-pointer"
              >
                &times;
              </button>
            </div>

            <nav class="space-y-1" aria-label="FitJourney internal navigation">
              ${FITJOURNEY_TABS.map((tab) => {
                const act = !showOnboarding && fjViewUI.activeTab === tab.id;
                return `
                  <button
                    type="button"
                    data-fj-tab="${tab.id}"
                    aria-current="${act ? 'page' : 'false'}"
                    class="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm text-left cursor-pointer ${
                      act ? 'fj-sidebar-item-active' : 'fj-sidebar-item'
                    }"
                  >
                    <span class="text-xs opacity-85 w-4 text-center shrink-0" aria-hidden="true">${tab.glyph}</span>
                    <span class="truncate">${tab.label}</span>
                  </button>
                `;
              }).join('')}
            </nav>
          </div>

          <div class="space-y-3 pt-4 mt-4 border-t border-[var(--fj-border)]">
            <div class="flex items-center gap-3 p-2.5 rounded-xl fj-surface-2">
              ${renderUserAvatar(state.profile, {
                sizeClass: 'w-10 h-10',
                roundedClass: 'rounded-full',
                textClass: 'text-xs font-bold',
                bgClass: 'bg-[#1A251D] text-[#B9F43A]',
                borderClass: 'border border-[#B9F43A]/40',
                fallbackImageUrl: assets.avatarImage,
                alt: state.profile.name || assets.genderLabel,
                dataAttr: 'data-fj-drawer-avatar',
              })}
              <div class="min-w-0">
                <p class="text-xs font-bold truncate">${escapeHtml(state.profile.name)}</p>
                <p class="text-[10px] text-[#658C0A] dark:text-[#75D66D] truncate">${assets.genderLabel}</p>
              </div>
            </div>
            <div class="p-3 rounded-xl fj-surface-2 space-y-1.5">
              <p class="text-[10px] uppercase tracking-wider text-[var(--fj-muted)]">Your Health Goal</p>
              <p class="text-sm font-bold text-[#658C0A] dark:text-[#B9F43A]">${escapeHtml(currentGoalLabel)}</p>
              <button
                type="button"
                data-nav="profile"
                data-fj-drawer-nav-close
                class="text-[11px] font-semibold underline underline-offset-4 text-[var(--fj-muted)] hover:text-[var(--fj-text)] cursor-pointer"
              >
                Change Goal →
              </button>
            </div>
            <p class="text-[10px] text-center text-[var(--fj-muted)] pt-0.5">
              Eat Smart. Move Better. Live Healthy.
            </p>
          </div>
        </aside>
      </div>

      ${renderExerciseDetailModal({
        exerciseId: fjViewUI.exerciseModalId,
        gender: bio.gender,
        positionMode: fjViewUI.modalPositionMode,
      })}
    </div>
  `;
}

export function bindFitJourneyViewEvents(root, rerender) {
  ensureDrawerEscListener();
  syncLiveWorkoutModalHost({ state: store.getState(), store, showToastFn: showToast });

  // Non-blocking background hydration of free-exercise-db + Supabase exercise_library media
  hydrateFitJourneyExerciseMedia({
    fetchSupabaseRows: fetchExerciseLibraryMedia,
    onReady: () => {
      if (store.getState().activeView === 'fitjourney') {
        rerender();
      }
    },
  });

  // Highlighted ☰ Menu trigger & collapsible drawer controls (zero layout shift / zero re-render)
  root.querySelector('[data-fj-menu-trigger]')?.addEventListener('click', () => {
    setFitJourneyDrawerOpen(!fjViewUI.drawerOpen);
  });

  root.querySelector('[data-fj-drawer-close]')?.addEventListener('click', () => {
    setFitJourneyDrawerOpen(false, { restoreFocus: true });
  });

  root.querySelector('[data-fj-drawer-backdrop]')?.addEventListener('click', () => {
    setFitJourneyDrawerOpen(false, { restoreFocus: true });
  });

  root.querySelector('[data-fj-drawer-nav-close]')?.addEventListener('click', () => {
    fjViewUI.drawerOpen = false;
  });

  // Internal tab navigation (switches tab & automatically closes drawer)
  root.querySelectorAll('[data-fj-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      fjViewUI.activeTab = btn.getAttribute('data-fj-tab') || 'overview';
      fjViewUI.drawerOpen = false;
      fjViewUI.onboardingMode = false;
      rerender();
    });
  });

  // Demo sign-in directly within FitJourney without leaving view
  root.querySelector('[data-action="demo-signin-fj"]')?.addEventListener('click', () => {
    store.demoSignIn();
    showToast('Demo Mode active — FitJourney sync enabled');
  });

  // Quick setup with defaults
  root.querySelector('[data-fj-quick-setup]')?.addEventListener('click', () => {
    const fj = store.getState().fitjourney;
    const draft = ensureOnboardingDraft(fj);
    store.completeFitJourneyOnboarding(draft);
    fjViewUI.onboardingMode = false;
    fjViewUI.onboardingDraft = null;
    fjViewUI.activeTab = 'overview';
    showToast('Your personalized 7-day FitJourney plan is ready!');
  });

  root.querySelector('[data-fj-rerun-onboarding]')?.addEventListener('click', () => {
    fjViewUI.onboardingDraft = null;
    ensureOnboardingDraft(store.getState().fitjourney);
    fjViewUI.onboardingStep = 1;
    fjViewUI.onboardingMode = true;
    rerender();
  });

  root.querySelector('[data-fj-cancel-onboarding]')?.addEventListener('click', () => {
    fjViewUI.onboardingMode = false;
    fjViewUI.onboardingDraft = null;
    rerender();
  });

  // Onboarding wizard controls
  const targetWeightInput = root.querySelector('#fj-ob-target-weight');
  if (targetWeightInput) {
    targetWeightInput.addEventListener('input', (e) => {
      const draft = ensureOnboardingDraft(store.getState().fitjourney);
      const val = e.target.value.trim();
      draft.targetWeightKg = val === '' ? null : Number(val);
    });
  }

  root.querySelectorAll('[data-fj-ob-exp]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const draft = ensureOnboardingDraft(store.getState().fitjourney);
      draft.experienceLevel = btn.getAttribute('data-fj-ob-exp');
      rerender();
    });
  });

  root.querySelectorAll('[data-fj-ob-day]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const draft = ensureOnboardingDraft(store.getState().fitjourney);
      const day = btn.getAttribute('data-fj-ob-day');
      const set = new Set(draft.preferredDays || []);
      if (set.has(day)) {
        if (set.size > 1) set.delete(day);
      } else if (set.size < 6) {
        set.add(day);
      } else {
        showToast('Keep at least 1 rest day per week for safe recovery.', 'error');
      }
      draft.preferredDays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].filter((d) => set.has(d));
      rerender();
    });
  });

  root.querySelectorAll('[data-fj-ob-mins]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const draft = ensureOnboardingDraft(store.getState().fitjourney);
      draft.availableMinutes = Number(btn.getAttribute('data-fj-ob-mins')) || 30;
      rerender();
    });
  });

  root.querySelectorAll('[data-fj-ob-equip]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const draft = ensureOnboardingDraft(store.getState().fitjourney);
      draft.equipment = btn.getAttribute('data-fj-ob-equip');
      rerender();
    });
  });

  root.querySelectorAll('[data-fj-ob-lim]').forEach((cb) => {
    cb.addEventListener('change', () => {
      const draft = ensureOnboardingDraft(store.getState().fitjourney);
      const id = cb.getAttribute('data-fj-ob-lim');
      const set = new Set(draft.limitations || []);
      if (cb.checked) set.add(id);
      else set.delete(id);
      draft.limitations = Array.from(set);
      rerender();
    });
  });

  root.querySelectorAll('[data-fj-ob-readiness]').forEach((cb) => {
    cb.addEventListener('change', () => {
      const draft = ensureOnboardingDraft(store.getState().fitjourney);
      const key = cb.getAttribute('data-fj-ob-readiness');
      draft.readiness = { ...(draft.readiness || {}), [key]: cb.checked };
      rerender();
    });
  });

  root.querySelector('[data-fj-ob-prev]')?.addEventListener('click', () => {
    fjViewUI.onboardingStep = Math.max(1, fjViewUI.onboardingStep - 1);
    rerender();
  });

  root.querySelector('[data-fj-ob-next]')?.addEventListener('click', () => {
    fjViewUI.onboardingStep = Math.min(4, fjViewUI.onboardingStep + 1);
    rerender();
  });

  root.querySelector('[data-fj-ob-finish]')?.addEventListener('click', () => {
    const draft = ensureOnboardingDraft(store.getState().fitjourney);
    const check = validateFitnessProfile(draft);
    if (!check.valid) {
      showToast(check.errors[0], 'error');
      return;
    }
    store.completeFitJourneyOnboarding(draft);
    fjViewUI.onboardingMode = false;
    fjViewUI.onboardingDraft = null;
    fjViewUI.activeTab = 'overview';
    showToast('Personalized FitJourney workout plan generated!');
  });

  // Timeframe switcher
  root.querySelectorAll('[data-fj-timeframe]').forEach((btn) => {
    btn.addEventListener('click', () => {
      fjViewUI.timeframe = btn.getAttribute('data-fj-timeframe') || '1W';
      rerender();
    });
  });

  // Plan day switcher
  root.querySelectorAll('[data-fj-plan-day]').forEach((btn) => {
    btn.addEventListener('click', () => {
      fjViewUI.selectedPlanDay =
        btn.getAttribute('data-fj-plan-day') || getRealTimeTodayShort();
      fjViewUI.selectedPlanDate = getLocalDateKey();
      rerender();
    });
  });

  // Checklist checkbox toggle
  root.querySelectorAll('[data-fj-check-ex]').forEach((cb) => {
    cb.addEventListener('change', () => {
      const exKey = cb.getAttribute('data-fj-check-ex');
      const dateISO = cb.getAttribute('data-fj-check-date') || getTodayISO();
      store.toggleFitJourneyChecklistExercise(dateISO, exKey, cb.checked);
    });
  });

  // Quick complete day
  root.querySelectorAll('[data-fj-quick-complete-day]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const dayName = btn.getAttribute('data-fj-quick-complete-day');
      store.logFitJourneyDayCompleted(dayName);
      showToast(`${dayName} workout logged to your progress & muscle heatmap!`);
    });
  });

  // Swap exercise in plan
  root.querySelectorAll('[data-fj-swap-ex]').forEach((sel) => {
    sel.addEventListener('change', () => {
      const newExId = sel.value;
      if (!newExId) return;
      const [dayName, planExerciseId] = (sel.getAttribute('data-fj-swap-ex') || '').split('::');
      store.swapFitJourneyPlanExercise(dayName, planExerciseId, newExId);
      showToast('Exercise swapped safely in your weekly plan');
    });
  });

  // Regenerate & Adaptive proposal
  root.querySelector('[data-fj-regenerate-plan]')?.addEventListener('click', () => {
    store.regenerateFitJourneyPlan();
    showToast('Weekly workout plan refreshed');
  });

  root.querySelector('[data-fj-generate-proposal]')?.addEventListener('click', () => {
    const proposal = store.createFitJourneyAdaptiveProposal();
    if (proposal) {
      showToast(`Adaptive review ready: ${proposal.title}`);
    }
  });

  root.querySelectorAll('[data-fj-approve-proposal]').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.resolveFitJourneyProposal(btn.getAttribute('data-fj-approve-proposal'), true);
      showToast('Adaptive workout proposal applied to your plan!');
    });
  });

  root.querySelectorAll('[data-fj-dismiss-proposal]').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.resolveFitJourneyProposal(btn.getAttribute('data-fj-dismiss-proposal'), false);
      showToast('Proposal dismissed — current plan preserved');
    });
  });

  // Exercise library filters
  const libSearch = root.querySelector('#fj-lib-search');
  if (libSearch) {
    libSearch.addEventListener('input', (e) => {
      fjViewUI.libraryFilter.query = e.target.value;
      rerender();
      const restored = document.getElementById('fj-lib-search');
      if (restored) {
        restored.focus();
        restored.setSelectionRange(restored.value.length, restored.value.length);
      }
    });
  }

  root.querySelectorAll('[data-fj-lib-cat]').forEach((btn) => {
    btn.addEventListener('click', () => {
      fjViewUI.libraryFilter.category = btn.getAttribute('data-fj-lib-cat') || 'All';
      rerender();
    });
  });

  root.querySelector('#fj-lib-muscle')?.addEventListener('change', (e) => {
    fjViewUI.libraryFilter.muscle = e.target.value;
    rerender();
  });

  root.querySelectorAll('[data-fj-quick-log-ex]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const exId = btn.getAttribute('data-fj-quick-log-ex');
      store.quickLogSingleExercise(exId);
      showToast('Exercise logged to your FitJourney activity & muscle map');
    });
  });

  // Workouts Library card Start / Finish position tap toggle
  root.querySelectorAll('[data-fj-toggle-card-pos]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const frame = btn.closest('.fj-ex-card-media');
      if (!frame) return;
      const isFinish = frame.getAttribute('data-fj-pos') === 'finish';
      frame.setAttribute('data-fj-pos', isFinish ? 'start' : 'finish');
      btn.textContent = isFinish ? 'Finish View' : 'Start View';
    });
  });

  // Exercise Detail Modal open/close & Start/Finish position toggle
  root.querySelectorAll('[data-fj-open-ex]').forEach((btn) => {
    btn.addEventListener('click', () => {
      fjViewUI.exerciseModalId = btn.getAttribute('data-fj-open-ex');
      fjViewUI.modalPositionMode = 'start';
      rerender();
    });
  });

  root.querySelectorAll('[data-fj-modal-pos]').forEach((btn) => {
    btn.addEventListener('click', () => {
      fjViewUI.modalPositionMode = btn.getAttribute('data-fj-modal-pos') || 'start';
      rerender();
    });
  });

  root.querySelector('[data-fj-close-ex-modal]')?.addEventListener('click', () => {
    fjViewUI.exerciseModalId = null;
    fjViewUI.modalPositionMode = 'start';
    rerender();
  });

  root.querySelector('[data-fj-close-ex-modal-backdrop]')?.addEventListener('click', (e) => {
    if (e.target === e.currentTarget) {
      fjViewUI.exerciseModalId = null;
      fjViewUI.modalPositionMode = 'start';
      rerender();
    }
  });

  // Interactive Anatomy Body Map muscle selection (click + keyboard Enter/Space)
  root.querySelectorAll('[data-fj-muscle]').forEach((el) => {
    const selectMuscle = () => {
      const mId = el.getAttribute('data-fj-muscle');
      if (mId) {
        fjViewUI.selectedMuscle = mId;
        rerender();
      }
    };
    el.addEventListener('click', selectMuscle);
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        selectMuscle();
      }
    });
  });

  // Live Workout Session entry & minimized banner controls
  // (Active overlay controls & 1-second timer run inside persistent #fj-live-modal-root)
  root.querySelectorAll('[data-fj-start-live]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const dayName = btn.getAttribute('data-fj-start-live');
      store.startFitJourneyLiveSession(dayName);
    });
  });

  root.querySelector('[data-fj-resume-live]')?.addEventListener('click', () => {
    store.updateFitJourneyLiveSession({ open: true, paused: false });
  });

  root.querySelectorAll('[data-fj-live-discard]').forEach((btn) => {
    btn.addEventListener('click', () => {
      clearLiveWorkoutTimer();
      store.discardFitJourneyLiveSession();
      showToast('Live session discarded');
    });
  });

  // Activity calorie form
  root.querySelector('#fj-activity-cal-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const activityName = String(fd.get('activityName') || '').trim();
    const calories = Number(fd.get('calories'));
    const durationMinutes = Number(fd.get('durationMinutes'));
    const source = String(fd.get('source') || 'manual');
    if (!activityName || !Number.isFinite(calories) || calories <= 0) {
      showToast('Enter a valid activity name and calorie value.', 'error');
      return;
    }
    store.addFitJourneyActivityCalorieLog({ activityName, calories, durationMinutes, source });
    showToast('Activity calorie burn logged separately from food intake');
  });

  // Body measurement form
  root.querySelector('#fj-measurement-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const parseOpt = (k) => {
      const v = String(fd.get(k) || '').trim();
      return v === '' ? null : Number(v);
    };
    const payload = {
      weightKg: Number(fd.get('weightKg')),
      targetWeightKg: parseOpt('targetWeightKg'),
      waistCm: parseOpt('waistCm'),
      chestCm: parseOpt('chestCm'),
      armCm: parseOpt('armCm'),
      hipCm: parseOpt('hipCm'),
      bodyFatPct: parseOpt('bodyFatPct'),
    };
    const check = validateBodyMeasurement(payload);
    if (!check.valid) {
      showToast(check.errors[0], 'error');
      return;
    }
    store.addFitJourneyBodyMeasurement(payload);
    showToast('Body measurements saved!');
  });

  // Recovery check-in form
  root.querySelector('#fj-recovery-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const painReported = fd.get('painReported') === 'on';
    store.addFitJourneyRecoveryLog({
      sorenessLevel: Number(fd.get('sorenessLevel')) || 2,
      fatigueLevel: Number(fd.get('fatigueLevel')) || 2,
      painReported,
      notes: String(fd.get('notes') || '').trim(),
    });
    showToast(
      painReported
        ? 'Recovery logged — please prioritize rest and consult a healthcare professional for pain.'
        : 'Recovery check-in saved!'
    );
  });

  // Email automation preferences form
  root.querySelector('#fj-email-prefs-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    store.updateFitJourneyEmailPreferences({
      recipientEmail: String(fd.get('recipientEmail') || '').trim(),
      timezone: String(fd.get('timezone') || 'Asia/Dhaka'),
      reminderTime: String(fd.get('reminderTime') || '07:30'),
      weeklyWorkoutPlan: fd.get('weeklyWorkoutPlan') === 'on',
      workoutReminder: fd.get('workoutReminder') === 'on',
      weeklyProgressReport: fd.get('weeklyProgressReport') === 'on',
      missedWorkoutReminder: fd.get('missedWorkoutReminder') === 'on',
      adaptivePlanUpdate: fd.get('adaptivePlanUpdate') === 'on',
    });
    showToast('FitJourney email automation preferences saved');
  });

  // Test n8n workflow dispatch
  root.querySelectorAll('[data-fj-test-workflow]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const wf = btn.getAttribute('data-fj-test-workflow');
      btn.disabled = true;
      btn.textContent = 'Sending...';
      try {
        const res = await store.dispatchFitJourneyEmailWorkflow(wf);
        showToast(res.message || 'Dispatch processed', res.status === 'failed' ? 'error' : 'info');
      } finally {
        btn.disabled = false;
        btn.textContent = 'Test Dispatch';
      }
    });
  });
}
