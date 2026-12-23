/**
 * Pure state helpers for the Profile "Smart AI Connect" connection status prompt.
 * Connection status is determined strictly by active (non-revoked, non-expired) keys.
 */

export const SMART_AI_CALLOUT_DISMISSED_KEY = 'nutrisense_smart_ai_callout_dismissed_v1';

/**
 * Counts strictly active (non-revoked and non-expired) MCP connection keys.
 * @param {Array<{ is_revoked?: boolean, expires_at?: string | null }>} keys
 * @param {number} [nowMs]
 * @returns {number}
 */
export function countActiveMcpKeys(keys, nowMs = Date.now()) {
  if (!Array.isArray(keys) || keys.length === 0) return 0;
  let count = 0;
  for (const key of keys) {
    if (!key || key.is_revoked) continue;
    if (key.expires_at) {
      const expMs = new Date(key.expires_at).getTime();
      if (!Number.isNaN(expMs) && expMs <= nowMs) {
        continue;
      }
    }
    count += 1;
  }
  return count;
}

/**
 * Computes the visual prompt state for the Profile "Smart AI Connect" tab button
 * and its upward-pointing callout bubble.
 */
export function getSmartAiConnectPromptState({
  keys = [],
  activeTab = 'all',
  calloutDismissed = false,
  isLoading = false,
  isLoaded = false,
  isDemoMode = false,
  nowMs = Date.now(),
} = {}) {
  const activeKeysCount = countActiveMcpKeys(keys, nowMs);
  const statusKnown = isDemoMode || (isLoaded && !isLoading);
  const isUnconnected = statusKnown && activeKeysCount === 0;
  const showCallout = isUnconnected && activeTab !== 'mcp' && !calloutDismissed;

  return {
    activeKeysCount,
    isConnected: activeKeysCount >= 1,
    isUnconnected,
    showCallout,
  };
}
