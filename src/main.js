import './data/foodImagesBrowser.js';
import './data/hydrateBrowserImages.js';
import { store } from './state/store.js';
import { renderHeaderNav, bindHeaderNavEvents } from './components/headerNav.js';
import {
  renderModalsAndAssistant,
  bindModalsAndAssistantEvents,
  requestCloseLogoutModal,
} from './components/modals.js';
import { closeRecipeItemsModal } from './components/recipeItemsModal.js';
import { closeMealDatePicker } from './components/mealActionStrip.js';
import {
  closeWeeklyNutriCardModal,
  closeWeeklyShareSheetIfOpen,
} from './components/weeklyNutriCardModal.js';
import { renderHomeView, bindHomeViewEvents } from './views/homeView.js';
import { renderCalculatorView, bindCalculatorViewEvents } from './views/calculatorView.js';
import {
  renderPlannerView,
  bindPlannerViewEvents,
  cleanupPlannerWinterSnowfall,
} from './views/plannerView.js';
import { cleanupPlannerHydrationTracker } from './components/hydrationTrackerWidget.js';
import { renderScannerView, bindScannerViewEvents } from './views/scannerView.js';
import { renderMyFoodsView, bindMyFoodsViewEvents } from './views/myFoodsView.js';
import { renderProfileView, bindProfileViewEvents } from './views/profileView.js';
import { renderDocsView, bindDocsViewEvents } from './views/docsView.js';
import { renderCommunityView } from './views/communityView.js';
import { renderFitJourneyView, bindFitJourneyViewEvents } from './views/fitjourneyView.js';
import { cleanupLiveWorkoutModal } from './components/fitjourney/liveWorkoutModal.js';
import {
  renderFloatingCommunityButton,
  bindFloatingCommunityButtonEvents,
} from './components/communityButton.js';
import { supabase } from './supabaseClient.js';
import { getMsUntilNextLocalMidnight, getRealTimeGreeting } from './utils/dateTime.js';
import { isVoiceAgentOpen, closeVoiceAgent } from './components/voiceAgentOverlay.js';
import { isVoiceCaptureActive } from './services/voiceAudioEngine.js';

const appRoot = document.getElementById('app');

function syncDocumentTheme(theme) {
  const html = document.documentElement;
  if (theme === 'dark') {
    html.classList.add('dark');
  } else {
    html.classList.remove('dark');
  }
}

function renderApp() {
  if (!appRoot) return;
  const state = store.getState();
  const ui = store.getUI();

  syncDocumentTheme(state.theme);

  let viewHtml = '';
  switch (state.activeView) {
    case 'calculator':
      viewHtml = renderCalculatorView(state, ui);
      break;
    case 'planner':
      viewHtml = renderPlannerView(state, ui);
      break;
    case 'scanner':
      viewHtml = renderScannerView(state, ui);
      break;
    case 'myfoods':
      viewHtml = renderMyFoodsView(state, ui);
      break;
    case 'profile':
      viewHtml = renderProfileView(state, ui);
      break;
    case 'docs':
      viewHtml = renderDocsView(state, ui);
      break;
    case 'community':
      viewHtml = renderCommunityView(state, ui);
      break;
    case 'fitjourney':
      viewHtml = renderFitJourneyView(state, ui);
      break;
    case 'home':
    default:
      viewHtml = renderHomeView(state, ui);
      break;
  }

  const mainContainerClass =
    state.activeView === 'scanner'
      ? 'flex-1 w-full max-w-[1480px] mx-auto px-4 lg:px-6 pt-5 sm:pt-7 pb-8'
      : 'flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 pt-6 sm:pt-8 pb-8';

  appRoot.innerHTML = `
    <div class="min-h-screen flex flex-col bg-zinc-50 text-zinc-900 dark:bg-[#090A0C] dark:text-zinc-100 pb-24 lg:pb-10 transition-colors duration-150">
      ${renderHeaderNav(state)}

      <main id="main-content" class="${mainContainerClass}">
        ${viewHtml}
      </main>

      <footer class="print:hidden w-full max-w-7xl mx-auto px-4 sm:px-6 pt-6 pb-8 border-t border-zinc-200 dark:border-[#1E2127] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs text-zinc-500 dark:text-zinc-400">
        <p>NutriSense · Smart Nutrition &amp; Fitness Platform</p>
        <p>Nutrition values are approximate. Wellness adaptations are informational and not medical advice.</p>
      </footer>

      ${renderFloatingCommunityButton()}

      ${renderModalsAndAssistant(state, ui)}
    </div>
  `;

  bindHeaderNavEvents(appRoot);
  bindFloatingCommunityButtonEvents(appRoot);
  bindModalsAndAssistantEvents(appRoot);

  if (state.activeView !== 'fitjourney') {
    cleanupLiveWorkoutModal({ pauseIfOpen: true, store });
  }
  if (state.activeView !== 'planner') {
    cleanupPlannerWinterSnowfall();
    cleanupPlannerHydrationTracker();
  }

  switch (state.activeView) {
    case 'calculator':
      bindCalculatorViewEvents(appRoot, renderApp);
      break;
    case 'planner':
      bindPlannerViewEvents(appRoot);
      break;
    case 'scanner':
      bindScannerViewEvents(appRoot);
      break;
    case 'myfoods':
      bindMyFoodsViewEvents(appRoot);
      break;
    case 'profile':
      bindProfileViewEvents(appRoot, renderApp);
      break;
    case 'docs':
      bindDocsViewEvents(appRoot, renderApp);
      break;
    case 'community':
      break;
    case 'fitjourney':
      bindFitJourneyViewEvents(appRoot, renderApp);
      break;
    case 'home':
    default:
      bindHomeViewEvents(appRoot);
      break;
  }
}

// Support ?autostart=1, ?view=..., /login, and /myfoods paths
const params = new URLSearchParams(window.location.search);
const pathname = window.location.pathname;

if (params.get('autostart') === '1') {
  store.demoSignIn();
  store.setState({ activeView: 'myfoods' });
} else if (pathname === '/login') {
  const prefillEmail = params.get('email') || '';
  const fromSignup = params.get('signup') === 'success';
  store.setState({ activeView: 'home' });
  store.setUI({
    authModalOpen: true,
    authModalTab: 'login',
    authPrefillEmail: prefillEmail,
    authSuccessMessage: fromSignup
      ? 'Your account has been created. Please check your email and verify your address before logging in.'
      : '',
  });
} else if (pathname === '/docs') {
  store.setState({ activeView: 'docs' });
} else if (pathname === '/community') {
  store.setState({ activeView: 'community' });
} else if (pathname === '/fitjourney') {
  store.setState({ activeView: 'fitjourney' });
} else if (pathname === '/profile') {
  if (store.getState().isDemoMode) {
    store.setState({ activeView: 'profile' });
  } else {
    store.setState({ activeView: 'home' });
  }
} else {
  const requestedView =
    params.get('view') ||
    (pathname === '/myfoods' ? 'myfoods' : pathname === '/profile' ? 'profile' : null);
  if (requestedView && ['home', 'calculator', 'planner', 'scanner', 'myfoods', 'fitjourney', 'profile', 'docs', 'community'].includes(requestedView)) {
    if (requestedView === 'myfoods' || requestedView === 'profile') {
      store.setView(requestedView);
    } else {
      store.setState({ activeView: requestedView });
    }
  }
}

async function initSupabaseSessionGuard() {
  try {
    const { data } = await supabase.auth.getSession();
    const session = data?.session || null;
    await store.syncFromSupabaseSession(session);

    const isProfilePath = window.location.pathname === '/profile';
    if ((store.getState().activeView === 'myfoods' || store.getState().activeView === 'profile' || isProfilePath)) {
      if (!session && !store.getState().isDemoMode) {
        window.history.pushState(null, '', '/login');
        store.setState({ isAuthenticated: false, authUserId: null, activeView: 'home' });
        store.setUI({ authModalOpen: true, authModalTab: 'login' });
      } else if (isProfilePath && (session || store.getState().isDemoMode)) {
        store.setState({ activeView: 'profile' });
      }
    }
  } catch {
    // Keep existing local state if network check fails
  }

  supabase.auth.onAuthStateChange((_event, session) => {
    store.syncFromSupabaseSession(session);
  });
}

window.addEventListener('popstate', () => {
  if (window.location.pathname === '/login') {
    const loginParams = new URLSearchParams(window.location.search);
    store.setUI({
      authModalOpen: true,
      authModalTab: 'login',
      authPrefillEmail: loginParams.get('email') || '',
      authSuccessMessage:
        loginParams.get('signup') === 'success'
          ? 'Your account has been created. Please check your email and verify your address before logging in.'
          : '',
    });
  } else if (window.location.pathname === '/myfoods') {
    store.setView('myfoods');
  } else if (window.location.pathname === '/profile') {
    store.setView('profile');
  } else if (window.location.pathname === '/docs') {
    store.setState({ activeView: 'docs' });
  } else if (window.location.pathname === '/community') {
    store.setState({ activeView: 'community' });
  } else if (window.location.pathname === '/fitjourney') {
    store.setState({ activeView: 'fitjourney' });
  } else {
    store.setUI({ authModalOpen: false, authPrefillEmail: '', authSuccessMessage: '' });
    if (
      store.getState().activeView === 'docs' ||
      store.getState().activeView === 'profile' ||
      store.getState().activeView === 'community' ||
      store.getState().activeView === 'fitjourney'
    ) {
      store.setState({ activeView: 'home' });
    }
  }
});

// Keyboard accessibility: Ctrl+Shift+S / Cmd+Shift+S toggles Full-Screen Copilot sidebar; Escape closes open dialogs
window.addEventListener('keydown', (e) => {
  if (
    e.shiftKey &&
    (e.ctrlKey || e.metaKey) &&
    !e.altKey &&
    String(e.key || '').toLowerCase() === 's'
  ) {
    const ui = store.getUI();
    if (ui.chatOpen && ui.chatFullPage) {
      e.preventDefault();
      if (window.innerWidth >= 768) {
        store.setChatSidebarOpen(!ui.chatSidebarOpen);
      } else {
        store.setChatDrawerOpen(!ui.chatDrawerOpen);
      }
      return;
    }
  }

  if (e.key === 'Escape') {
    try {
      if (isVoiceAgentOpen()) {
        closeVoiceAgent();
        return;
      }
    } catch {
      // Fail-safe: never block Escape for other modals
    }
    const ui = store.getUI();
    if (ui.weeklyCardModalOpen) {
      if (closeWeeklyShareSheetIfOpen()) return;
      closeWeeklyNutriCardModal();
      return;
    }
    if (ui.mealDatePicker?.open) {
      closeMealDatePicker();
      return;
    }
    if (ui.recipeModal?.open) {
      closeRecipeItemsModal();
      return;
    }
    if (ui.plannerRag?.modalOpen) {
      document.body.style.overflow = '';
      store.setUI({
        plannerRag: {
          ...ui.plannerRag,
          modalOpen: false,
          modalAllergyDrawerOpen: false,
        },
      });
      return;
    }
    if (ui.logoutConfirmOpen) {
      requestCloseLogoutModal();
      return;
    }
    if (ui.profileSetupModalOpen) {
      store.dismissProfileSetupModal();
    }
    if (ui.chatOpen) {
      if (ui.chatRenamingSessionId || ui.chatDeletingSessionId || ui.chatConfirmClearAll) {
        store.setUI({
          chatRenamingSessionId: null,
          chatDeletingSessionId: null,
          chatConfirmClearAll: false,
        });
        return;
      }
      if (ui.chatDrawerOpen) {
        store.setChatDrawerOpen(false);
        return;
      }
      const pdfDropdown = document.getElementById('chat-pdf-dropdown');
      if (pdfDropdown && !pdfDropdown.classList.contains('hidden')) {
        pdfDropdown.classList.add('hidden');
        document
          .querySelector('[data-action="toggle-chat-pdf-menu"]')
          ?.setAttribute('aria-expanded', 'false');
        return;
      }
    }
    if (ui.chatOpen && ui.chatFullPage) {
      document.body.style.overflow = '';
      store.setUI({
        chatFullPage: false,
        chatExpanded: false,
        chatDrawerOpen: false,
      });
      return;
    }
    if (ui.authModalOpen || ui.notificationsOpen || ui.chatOpen) {
      if (ui.chatOpen) {
        document.body.style.overflow = '';
      }
      store.setUI({
        authModalOpen: false,
        authPrefillEmail: '',
        authSuccessMessage: '',
        notificationsOpen: false,
        chatOpen: false,
        chatFullPage: false,
        chatDrawerOpen: false,
      });
      if (window.location.pathname === '/login') {
        window.history.replaceState(null, '', '/');
      }
      return;
    }
    if (ui.plannerRag?.filtersExpanded || ui.plannerRag?.dropdownOpen) {
      const dd = document.getElementById('planner-rag-dropdown');
      const drawer = document.getElementById('planner-rag-filters-drawer');
      if (dd) {
        dd.classList.add('hidden');
        document.getElementById('planner-rag-search')?.setAttribute('aria-expanded', 'false');
      }
      if (drawer) {
        drawer.setAttribute('data-expanded', 'false');
        drawer.setAttribute('aria-hidden', 'true');
        drawer.classList.remove('grid-rows-[1fr]', 'opacity-100');
        drawer.classList.add('grid-rows-[0fr]', 'opacity-0', 'pointer-events-none');
      }
      ui.plannerRag.dropdownOpen = false;
      ui.plannerRag.filtersExpanded = false;
      ui.plannerRag.allergyDrawerOpen = false;
    }
  }
});

store.subscribe(renderApp);
renderApp();
initSupabaseSessionGuard();

if (typeof window !== 'undefined') {
  let lastRenderedGreeting = getRealTimeGreeting();
  const syncRealTimeGreeting = () => {
    const nextGreeting = getRealTimeGreeting();
    if (nextGreeting === lastRenderedGreeting) return false;
    lastRenderedGreeting = nextGreeting;
    document.querySelectorAll('[data-realtime-greeting]').forEach((el) => {
      el.textContent = nextGreeting;
    });
    return true;
  };

  store.syncRealTimeDay();
  syncRealTimeGreeting();
  store.checkScheduledReminders();

  let midnightTimerId = null;
  const scheduleNextLocalMidnightRollover = () => {
    if (midnightTimerId !== null) {
      window.clearTimeout(midnightTimerId);
    }
    const delayMs = getMsUntilNextLocalMidnight(new Date(), 1000);
    midnightTimerId = window.setTimeout(() => {
      store.syncRealTimeDay();
      syncRealTimeGreeting();
      scheduleNextLocalMidnightRollover();
    }, delayMs);
  };
  scheduleNextLocalMidnightRollover();

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      try {
        if (isVoiceCaptureActive()) return;
      } catch {
        // ignore
      }
      store.syncRealTimeDay();
      syncRealTimeGreeting();
      scheduleNextLocalMidnightRollover();
      store.refreshWorkspaceSilentlyOnFocus(15000);
    }
  });

  window.addEventListener('focus', () => {
    try {
      if (isVoiceCaptureActive()) return;
    } catch {
      // ignore
    }
    store.syncRealTimeDay();
    syncRealTimeGreeting();
    store.refreshWorkspaceSilentlyOnFocus(15000);
  });

  // Lightweight 60-second drift check for real-time local day & greeting rollover
  window.setInterval(() => {
    try {
      if (isVoiceCaptureActive()) return;
    } catch {
      // ignore
    }
    store.syncRealTimeDay();
    syncRealTimeGreeting();
  }, 60000);

  window.setInterval(() => {
    try {
      if (isVoiceCaptureActive()) return;
    } catch {
      // ignore
    }
    store.checkScheduledReminders();
  }, 30000);
}
