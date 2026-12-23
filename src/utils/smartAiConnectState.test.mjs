import test from 'node:test';
import assert from 'node:assert/strict';
import {
  countActiveMcpKeys,
  getSmartAiConnectPromptState,
} from './smartAiConnectState.js';

const NOW = new Date('2026-12-23T12:00:00Z').getTime();

test('countActiveMcpKeys counts only non-revoked, non-expired keys', () => {
  assert.equal(countActiveMcpKeys([], NOW), 0);
  assert.equal(countActiveMcpKeys(null, NOW), 0);

  const keys = [
    { id: '1', is_revoked: false, expires_at: null }, // active (never expires)
    { id: '2', is_revoked: false, expires_at: '2027-01-15T00:00:00Z' }, // active (future)
    { id: '3', is_revoked: true, expires_at: null }, // revoked -> excluded
    { id: '4', is_revoked: false, expires_at: '2026-12-20T00:00:00Z' }, // expired -> excluded
  ];
  assert.equal(countActiveMcpKeys(keys, NOW), 2);
});

test('State A (Unconnected): shows red prompt + callout on non-mcp tabs when activeKeysCount === 0', () => {
  const revokedOnly = [{ id: 'r1', is_revoked: true, expires_at: null }];

  const stateAll = getSmartAiConnectPromptState({
    keys: revokedOnly,
    activeTab: 'all',
    calloutDismissed: false,
    isLoading: false,
    isLoaded: true,
    isDemoMode: false,
    nowMs: NOW,
  });
  assert.equal(stateAll.activeKeysCount, 0);
  assert.equal(stateAll.isUnconnected, true);
  assert.equal(stateAll.isConnected, false);
  assert.equal(stateAll.showCallout, true);

  // Callout automatically hides when actively viewing the Smart AI Connect tab
  const stateOnMcpTab = getSmartAiConnectPromptState({
    keys: revokedOnly,
    activeTab: 'mcp',
    calloutDismissed: false,
    isLoading: false,
    isLoaded: true,
    isDemoMode: false,
    nowMs: NOW,
  });
  assert.equal(stateOnMcpTab.isUnconnected, true);
  assert.equal(stateOnMcpTab.showCallout, false);

  // Dismissed for session hides callout while keeping red button state
  const stateDismissed = getSmartAiConnectPromptState({
    keys: [],
    activeTab: 'personal',
    calloutDismissed: true,
    isLoading: false,
    isLoaded: true,
    isDemoMode: false,
    nowMs: NOW,
  });
  assert.equal(stateDismissed.isUnconnected, true);
  assert.equal(stateDismissed.showCallout, false);
});

test('State B (Connected): removes red highlight and callout immediately when activeKeysCount >= 1', () => {
  const activeKey = [{ id: 'a1', is_revoked: false, expires_at: null }];
  const connected = getSmartAiConnectPromptState({
    keys: activeKey,
    activeTab: 'all',
    calloutDismissed: false,
    isLoading: false,
    isLoaded: true,
    isDemoMode: false,
    nowMs: NOW,
  });
  assert.equal(connected.activeKeysCount, 1);
  assert.equal(connected.isConnected, true);
  assert.equal(connected.isUnconnected, false);
  assert.equal(connected.showCallout, false);
});

test('Avoids flashing unconnected state while initial authenticated keys fetch is still loading', () => {
  const loadingState = getSmartAiConnectPromptState({
    keys: [],
    activeTab: 'all',
    calloutDismissed: false,
    isLoading: true,
    isLoaded: false,
    isDemoMode: false,
    nowMs: NOW,
  });
  assert.equal(loadingState.isUnconnected, false);
  assert.equal(loadingState.showCallout, false);

  // Demo mode has no cloud fetch and immediately knows activeKeysCount === 0
  const demoState = getSmartAiConnectPromptState({
    keys: [],
    activeTab: 'all',
    calloutDismissed: false,
    isLoading: false,
    isLoaded: false,
    isDemoMode: true,
    nowMs: NOW,
  });
  assert.equal(demoState.isUnconnected, true);
  assert.equal(demoState.showCallout, true);
});

test('computeSmartAiCalloutLayout uses full-width inline mode on mobile (<768px) with centered arrow', async () => {
  const { computeSmartAiCalloutLayout } = await import('./smartAiConnectState.js');

  // 320px small mobile where Smart AI Connect wraps to row 2 on the left
  const layout320 = computeSmartAiCalloutLayout({
    viewportWidth: 320,
    buttonRect: { left: 36, width: 148, bottom: 260 },
    calloutRect: { left: 36, width: 248 },
    anchorRect: { left: 16, top: 80 },
  });
  assert.equal(layout320.mode, 'inline');
  assert.equal(layout320.leftPx, null);
  assert.equal(layout320.topPx, null);
  // Button center = 36 + 74 = 110; relative to calloutLeft (36) = 74px
  assert.equal(layout320.arrowLeftPx, 74);

  // Edge case: button center near far left edge -> arrow safely clamped >= 16px
  const layoutClamped = computeSmartAiCalloutLayout({
    viewportWidth: 360,
    buttonRect: { left: 20, width: 10, bottom: 240 },
    calloutRect: { left: 36, width: 288 },
    anchorRect: { left: 16, top: 80 },
  });
  assert.equal(layoutClamped.mode, 'inline');
  assert.equal(layoutClamped.arrowLeftPx, 16);
});

test('computeSmartAiCalloutLayout clamps floating desktop/tablet callout within 16px viewport margins', async () => {
  const { computeSmartAiCalloutLayout } = await import('./smartAiConnectState.js');

  // 768px tablet where Smart AI Connect wrapped to the far left
  const tabletLeft = computeSmartAiCalloutLayout({
    viewportWidth: 768,
    buttonRect: { left: 40, width: 156, bottom: 210 },
    calloutRect: { left: 0, width: 320 },
    anchorRect: { left: 24, top: 96 },
  });
  assert.equal(tabletLeft.mode, 'floating');
  // Clamped viewport left = 16px -> relative to anchorLeft (24) = -8px
  assert.equal(tabletLeft.leftPx, -8);
  assert.equal(tabletLeft.topPx, 126); // 210 - 96 + 12
  // Button center = 40 + 78 = 118; relative to clamped viewport left (16) = 102px
  assert.equal(tabletLeft.arrowLeftPx, 102);

  // 1280px desktop where Smart AI Connect sits near the right edge
  const desktopRight = computeSmartAiCalloutLayout({
    viewportWidth: 1280,
    buttonRect: { left: 1080, width: 156, bottom: 180 },
    calloutRect: { left: 0, width: 320 },
    anchorRect: { left: 24, top: 88 },
  });
  assert.equal(desktopRight.mode, 'floating');
  // Max viewport left = 1280 - 16 - 320 = 944 -> relative to anchorLeft (24) = 920
  assert.equal(desktopRight.leftPx, 920);
  assert.equal(desktopRight.topPx, 104); // 180 - 88 + 12
  // Button center = 1080 + 78 = 1158; relative to clamped left (944) = 214px
  assert.equal(desktopRight.arrowLeftPx, 214);
});

