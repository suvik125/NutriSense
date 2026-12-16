/**
 * NutriSense Victory Day Greeting Modal
 * Reusable, Home-page-only centered poster popup with single-line seasonal toggle,
 * graceful missing-image silent fallback, body scroll lock, and 3 smooth close triggers.
 */

export const SHOW_VICTORY_DAY_POPUP = true;
export const VICTORY_DAY_STORAGE_KEY = 'nutrisense_victory_day_2026_seen';
export const VICTORY_DAY_POSTER_SRC = '/victory-day-poster.webp';

const PORTAL_ID = 'nutrisense-victory-day-modal-root';

let activePortalEl = null;
let isClosing = false;
let isPreloading = false;
let preloadToken = 0;
let posterLoadFailed = false;
let prevBodyOverflow = null;
let lastRouteContext = { activeView: 'home', pathname: '/', authModalOpen: false };

function isHomePathname(pathname) {
  const clean = String(pathname ?? '/').trim();
  return clean === '' || clean === '/' || clean === '/index.html';
}

/**
 * Pure gating helper (unit-testable via node:test).
 * Returns true ONLY when the user is on the Home page (root path '/'),
 * the seasonal toggle is ON, no auth-only screen is open, and it has not been dismissed this session.
 */
export function shouldShowVictoryDayPopup({
  enabled = SHOW_VICTORY_DAY_POPUP,
  activeView = 'home',
  pathname = '/',
  authModalOpen = false,
  seenInSession = false,
} = {}) {
  if (!enabled) return false;
  if (activeView !== 'home') return false;
  if (!isHomePathname(pathname)) return false;
  if (authModalOpen) return false;
  if (seenInSession) return false;
  return true;
}

function hasSeenInSession() {
  if (typeof sessionStorage === 'undefined') return false;
  try {
    return sessionStorage.getItem(VICTORY_DAY_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function markSeenInSession() {
  if (typeof sessionStorage === 'undefined') return;
  try {
    sessionStorage.setItem(VICTORY_DAY_STORAGE_KEY, '1');
  } catch {
    // Ignore storage restriction errors in private browsing
  }
}

function lockBodyScroll() {
  if (typeof document === 'undefined' || !document.body) return;
  if (prevBodyOverflow === null) {
    prevBodyOverflow = document.body.style.overflow;
  }
  document.body.style.overflow = 'hidden';
}

function restoreBodyScroll() {
  if (typeof document === 'undefined' || !document.body) return;
  if (prevBodyOverflow !== null) {
    document.body.style.overflow = prevBodyOverflow;
    prevBodyOverflow = null;
  }
}

function removePortalImmediate() {
  if (activePortalEl && activePortalEl.parentNode) {
    activePortalEl.parentNode.removeChild(activePortalEl);
  }
  if (typeof document !== 'undefined') {
    const stale = document.getElementById(PORTAL_ID);
    if (stale && stale.parentNode) {
      stale.parentNode.removeChild(stale);
    }
  }
  activePortalEl = null;
  isClosing = false;
  restoreBodyScroll();
}

export function isVictoryDayPopupOpen() {
  return Boolean(activePortalEl && activePortalEl.isConnected && !isClosing);
}

export function closeVictoryDayPopup({ markSeen = true, immediate = false } = {}) {
  preloadToken += 1;
  isPreloading = false;
  if (markSeen) {
    markSeenInSession();
  }

  if (!activePortalEl) {
    restoreBodyScroll();
    return;
  }

  if (immediate || isClosing) {
    removePortalImmediate();
    return;
  }

  isClosing = true;
  const backdrop = activePortalEl.querySelector('[data-vd-backdrop]');
  if (backdrop) {
    backdrop.classList.add('vd-closing');
  }

  window.setTimeout(() => {
    removePortalImmediate();
  }, 165);
}

function mountVictoryDayModal() {
  if (typeof document === 'undefined' || !document.body) return;
  if (activePortalEl && activePortalEl.isConnected) return;

  removePortalImmediate();

  const portal = document.createElement('div');
  portal.id = PORTAL_ID;
  portal.innerHTML = `
    <div
      data-vd-backdrop
      class="vd-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Victory Day of Bangladesh — 16th December Greeting"
    >
      <div data-vd-card class="vd-card">
        <button
          type="button"
          data-vd-close
          aria-label="Close Victory Day greeting"
          title="Close"
          class="vd-close-btn"
        >
          <svg
            viewBox="0 0 24 24"
            width="20"
            height="20"
            fill="none"
            stroke="currentColor"
            stroke-width="2.75"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="M18 6 6 18" />
            <path d="m6 6 12 12" />
          </svg>
        </button>

        <img
          src="${VICTORY_DAY_POSTER_SRC}"
          alt="Victory Day of Bangladesh — 16th December greetings from the NutriSense team"
          class="vd-poster-img"
          decoding="async"
        />
      </div>
    </div>
  `;

  document.body.appendChild(portal);
  activePortalEl = portal;
  isClosing = false;
  lockBodyScroll();

  const backdropEl = portal.querySelector('[data-vd-backdrop]');
  const closeBtn = portal.querySelector('[data-vd-close]');
  const imgEl = portal.querySelector('img');

  // Graceful silent fallback if the poster asset fails to load
  imgEl?.addEventListener('error', () => {
    posterLoadFailed = true;
    closeVictoryDayPopup({ markSeen: false, immediate: true });
  });

  // 1) Close via highlighted top-right X button
  closeBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    closeVictoryDayPopup({ markSeen: true });
  });

  // 2) Close via clicking outside the poster on the dark blurred backdrop
  backdropEl?.addEventListener('click', (e) => {
    if (e.target === backdropEl) {
      closeVictoryDayPopup({ markSeen: true });
    }
  });
}

/**
 * Synchronizes the Victory Day popup with the active NutriSense route/view.
 * Must be called on render; guarantees strict Home-only visibility and instant cleanup on navigation away.
 */
export function syncVictoryDayPopup({
  activeView = 'home',
  pathname = typeof window !== 'undefined' ? window.location.pathname : '/',
  authModalOpen = false,
} = {}) {
  lastRouteContext = { activeView, pathname, authModalOpen };

  const onHomeRoute = activeView === 'home' && isHomePathname(pathname) && !authModalOpen;
  if (!onHomeRoute) {
    // Always close and restore body scroll immediately if user leaves Home or lands on another route
    if (activePortalEl || preloadToken > 0) {
      closeVictoryDayPopup({ markSeen: false, immediate: true });
    }
    return;
  }

  if (posterLoadFailed) return;
  if ((activePortalEl && activePortalEl.isConnected) || isPreloading) return;

  const eligible = shouldShowVictoryDayPopup({
    enabled: SHOW_VICTORY_DAY_POPUP,
    activeView,
    pathname,
    authModalOpen,
    seenInSession: hasSeenInSession(),
  });

  if (!eligible) return;

  if (typeof Image === 'undefined') {
    mountVictoryDayModal();
    return;
  }

  // Preload image silently first so a missing file never flashes an empty or broken image box
  isPreloading = true;
  const token = ++preloadToken;
  const probe = new Image();
  probe.onload = () => {
    if (token !== preloadToken) return;
    isPreloading = false;
    const stillEligible = shouldShowVictoryDayPopup({
      enabled: SHOW_VICTORY_DAY_POPUP,
      activeView: lastRouteContext.activeView,
      pathname: lastRouteContext.pathname,
      authModalOpen: lastRouteContext.authModalOpen,
      seenInSession: hasSeenInSession(),
    });
    if (!stillEligible) return;
    mountVictoryDayModal();
  };
  probe.onerror = () => {
    if (token !== preloadToken) return;
    isPreloading = false;
    posterLoadFailed = true;
    removePortalImmediate();
  };
  probe.src = VICTORY_DAY_POSTER_SRC;
}
