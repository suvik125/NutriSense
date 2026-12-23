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
