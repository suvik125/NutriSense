import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SHOW_VICTORY_DAY_POPUP,
  VICTORY_DAY_POSTER_SRC,
  VICTORY_DAY_STORAGE_KEY,
  shouldShowVictoryDayPopup,
} from '../components/victoryDayModal.js';

test('Victory Day popup config exports expected defaults and toggle', () => {
  assert.equal(typeof SHOW_VICTORY_DAY_POPUP, 'boolean');
  assert.equal(SHOW_VICTORY_DAY_POPUP, true);
  assert.equal(VICTORY_DAY_STORAGE_KEY, 'nutrisense_victory_day_2026_seen');
  assert.equal(VICTORY_DAY_POSTER_SRC, '/victory-day-poster.webp');
});

test('shouldShowVictoryDayPopup returns true ONLY on Home root path when enabled and unseen', () => {
  assert.equal(
    shouldShowVictoryDayPopup({
      enabled: true,
      activeView: 'home',
      pathname: '/',
      authModalOpen: false,
      seenInSession: false,
    }),
    true
  );

  // Disabled via SHOW_VICTORY_DAY_POPUP toggle
  assert.equal(
    shouldShowVictoryDayPopup({
      enabled: false,
      activeView: 'home',
      pathname: '/',
      authModalOpen: false,
      seenInSession: false,
    }),
    false
  );

  // Already dismissed this session
  assert.equal(
    shouldShowVictoryDayPopup({
      enabled: true,
      activeView: 'home',
      pathname: '/',
      authModalOpen: false,
      seenInSession: true,
    }),
    false
  );

  // Auth modal open (e.g. /login screen)
  assert.equal(
    shouldShowVictoryDayPopup({
      enabled: true,
      activeView: 'home',
      pathname: '/',
      authModalOpen: true,
      seenInSession: false,
    }),
    false
  );
});

test('shouldShowVictoryDayPopup strictly blocks every non-Home page and route', () => {
  const blockedViews = [
    'calculator',
    'planner',
    'scanner',
    'myfoods',
    'fitjourney',
    'profile',
    'docs',
    'community',
  ];
  for (const activeView of blockedViews) {
    assert.equal(
      shouldShowVictoryDayPopup({
        enabled: true,
        activeView,
        pathname: '/',
        authModalOpen: false,
        seenInSession: false,
      }),
      false,
      `Expected popup blocked for view "${activeView}"`
    );
  }

  const blockedPaths = ['/login', '/docs', '/community', '/fitjourney', '/profile', '/myfoods'];
  for (const pathname of blockedPaths) {
    assert.equal(
      shouldShowVictoryDayPopup({
        enabled: true,
        activeView: 'home',
        pathname,
        authModalOpen: false,
        seenInSession: false,
      }),
      false,
      `Expected popup blocked for pathname "${pathname}"`
    );
  }
});
