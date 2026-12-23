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

/**
 * Computes responsive layout coordinates for the Smart AI Connect callout bubble
 * and its upward-pointing arrow so it NEVER clips off the viewport on any device.
 *
 * - Mobile (< breakpointPx, default 768px): full-width in-flow ('inline') block
 *   inside the Profile header card; only the upward arrow's horizontal offset is
 *   computed to point at the center of the Smart AI Connect button.
 * - Tablet & Desktop (>= breakpointPx): 'floating' overlay positioned directly
 *   below the button, clamped strictly to keep >= viewportMarginPx (16px) from
 *   both left and right viewport edges, with the arrow pointing straight at the
 *   button's center.
 */
export function computeSmartAiCalloutLayout({
  viewportWidth = 1280,
  buttonRect,
  calloutRect,
  anchorRect,
  breakpointPx = 768,
  viewportMarginPx = 16,
  arrowInsetPx = 16,
  verticalGapPx = 12,
} = {}) {
  const safeViewportW = Math.max(0, Number(viewportWidth) || 0);
  const btnLeft = Number(buttonRect?.left) || 0;
  const btnWidth = Math.max(0, Number(buttonRect?.width) || 0);
  const btnBottom = Number(buttonRect?.bottom) || 0;
  const btnCenterX = btnLeft + btnWidth / 2;

  const calloutLeft = Number(calloutRect?.left) || 0;
  const calloutWidth = Math.max(0, Number(calloutRect?.width) || 0);

  const clampArrow = (rawX, width) => {
    if (width <= arrowInsetPx * 2) {
      return Math.round((width / 2) * 10) / 10;
    }
    const clamped = Math.min(width - arrowInsetPx, Math.max(arrowInsetPx, rawX));
    return Math.round(clamped * 10) / 10;
  };

  // Mobile (< 768px): full-width in-flow callout directly below tab strip
  if (safeViewportW < breakpointPx) {
    const rawArrow = btnCenterX - calloutLeft;
    return {
      mode: 'inline',
      leftPx: null,
      topPx: null,
      arrowLeftPx: clampArrow(rawArrow, calloutWidth),
    };
  }

  // Tablet & Desktop (>= 768px): floating callout clamped to viewport margins
  const anchorLeft = Number(anchorRect?.left) || 0;
  const anchorTop = Number(anchorRect?.top) || 0;
  const maxBubbleWidth = Math.max(0, safeViewportW - viewportMarginPx * 2);
  const effectiveWidth = Math.min(calloutWidth || 320, maxBubbleWidth);

  const minViewportLeft = viewportMarginPx;
  const maxViewportLeft = Math.max(minViewportLeft, safeViewportW - viewportMarginPx - effectiveWidth);
  const desiredViewportLeft = btnCenterX - effectiveWidth / 2;
  const clampedViewportLeft = Math.min(maxViewportLeft, Math.max(minViewportLeft, desiredViewportLeft));

  const leftPx = Math.round((clampedViewportLeft - anchorLeft) * 10) / 10;
  const topPx = Math.round((btnBottom - anchorTop + verticalGapPx) * 10) / 10;
  const arrowLeftPx = clampArrow(btnCenterX - clampedViewportLeft, effectiveWidth);

  return {
    mode: 'floating',
    leftPx,
    topPx,
    arrowLeftPx,
  };
}

