// Cross-Platform Share Routing, Pre-Cached Asset & App Destination Helpers
// Guarantees Windows Desktop and iframe contexts NEVER trigger the hanging Windows Share Host.

import { NUTRISENSE_PUBLIC_URL } from './weeklyStatsEngine.js';

/**
 * Pure, testable environment detector for cross-platform sharing.
 *
 * Route A (Native Mobile OS Share Sheet):
 *   ONLY enabled on genuine touch mobile/tablet OS (Android, iPhone, iPad, iPod)
 *   running at top-level (NOT inside an iframe), where navigator.share + file sharing exist.
 *
 * Route B (Custom NutriSense App Share Sheet):
 *   Used on all Desktop OSes (Windows, macOS, Linux), inside any iframe (e.g. preview frames),
 *   or whenever native file sharing is unavailable/rejected.
 */
export function detectShareEnvironment({
  userAgent = '',
  userAgentDataMobile = false,
  maxTouchPoints = 0,
  isInsideIframe = false,
  hasNavigatorShare = false,
  canShareFiles = false,
} = {}) {
  const ua = String(userAgent || '');

  const isWindows = /Windows|Win32|Win64|WOW64/i.test(ua);
  const isIPadOSDesktopUA =
    /Macintosh/i.test(ua) && Number(maxTouchPoints) > 1 && !isWindows;
  const isMobileUA = /Android|iPhone|iPad|iPod/i.test(ua) || isIPadOSDesktopUA;
  const isTouchMobile =
    !isWindows && (isMobileUA || Boolean(userAgentDataMobile));

  const isMacSafari =
    !isWindows &&
    !isTouchMobile &&
    /Macintosh/i.test(ua) &&
    /Safari/i.test(ua) &&
    !/Chrome|Chromium|CriOS|Edg|Firefox|OPR/i.test(ua);

  const shouldUseNativeFileShare = Boolean(
    isTouchMobile && !isInsideIframe && hasNavigatorShare && canShareFiles
  );

  // System Share option inside custom sheet is strictly forbidden on Windows & iframes
  const canShowSystemShareOption = Boolean(
    !isWindows &&
      !isInsideIframe &&
      hasNavigatorShare &&
      (isTouchMobile || isMacSafari)
  );

  return {
    isWindows,
    isTouchMobile,
    isMacSafari,
    isInsideIframe: Boolean(isInsideIframe),
    shouldUseNativeFileShare,
    canShowSystemShareOption,
  };
}

/**
 * Runtime browser environment inspector using window/navigator safely.
 */
export function getRuntimeShareEnvironment(pngFile = null) {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return detectShareEnvironment();
  }

  let isInsideIframe = false;
  try {
    isInsideIframe = window.self !== window.top;
  } catch {
    // Cross-origin frame access throws -> definitely inside an iframe
    isInsideIframe = true;
  }

  const hasNavigatorShare = typeof navigator.share === 'function';
  let canShareFiles = false;
  if (hasNavigatorShare && typeof navigator.canShare === 'function' && pngFile) {
    try {
      canShareFiles = Boolean(navigator.canShare({ files: [pngFile] }));
    } catch {
      canShareFiles = false;
    }
  }

  return detectShareEnvironment({
    userAgent: navigator.userAgent || '',
    userAgentDataMobile: Boolean(navigator.userAgentData?.mobile),
    maxTouchPoints: Number(navigator.maxTouchPoints || 0),
    isInsideIframe,
    hasNavigatorShare,
    canShareFiles,
  });
}

/**
 * Removes trailing duplicate public URL when an endpoint passes `url=` separately (e.g. Telegram).
 */
function stripUrlFromCaption(caption, url) {
  const raw = String(caption || '').trim();
  if (!url) return raw;
  return raw
    .replace(new RegExp(`\\s*${url.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*`, 'g'), ' ')
    .replace(/\s+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Builds outbound app share URLs & metadata for the Custom NutriSense App Share Sheet.
 */
export function buildShareAppDestinations({
  caption = '',
  url = NUTRISENSE_PUBLIC_URL,
  title = 'My Weekly NutriCard — NutriSense',
} = {}) {
  const safeUrl = String(url || NUTRISENSE_PUBLIC_URL).trim();
  const baseCaption = String(caption || '').trim();
  const captionWithUrl = baseCaption.includes(safeUrl)
    ? baseCaption
    : `${baseCaption}\n${safeUrl}`.trim();
  const captionWithoutUrl = stripUrlFromCaption(captionWithUrl, safeUrl);

  return {
    url: safeUrl,
    title,
    captionWithUrl,
    captionWithoutUrl,
    links: {
      whatsapp: `https://wa.me/?text=${encodeURIComponent(captionWithUrl)}`,
      facebook: `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(safeUrl)}`,
      instagram: 'https://www.instagram.com/',
      messenger: 'https://www.messenger.com/',
      linkedin: `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(safeUrl)}`,
      x: `https://twitter.com/intent/tweet?text=${encodeURIComponent(captionWithUrl)}`,
      telegram: `https://t.me/share/url?url=${encodeURIComponent(safeUrl)}&text=${encodeURIComponent(captionWithoutUrl)}`,
      email: `mailto:?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(captionWithUrl)}`,
    },
  };
}

/**
 * Copies a PNG Blob onto the system clipboard via ClipboardItem when supported.
 * Returns { ok: boolean, reason?: string }.
 */
export async function copyPngBlobToClipboard(
  blob,
  clipboardObj = typeof navigator !== 'undefined' ? navigator.clipboard : null,
  ClipboardItemCtor = typeof window !== 'undefined' ? window.ClipboardItem : undefined
) {
  if (!blob) return { ok: false, reason: 'missing_blob' };
  if (!clipboardObj || typeof clipboardObj.write !== 'function' || typeof ClipboardItemCtor !== 'function') {
    return { ok: false, reason: 'unsupported' };
  }

  try {
    const item = new ClipboardItemCtor({ 'image/png': blob });
    await clipboardObj.write([item]);
    return { ok: true };
  } catch (err) {
    return { ok: false, reason: err?.name || 'clipboard_denied' };
  }
}

/**
 * Produces clear persistent in-sheet banner copy for desktop app sharing.
 */
export function buildDesktopShareBannerCopy({
  appName = 'the opened app',
  clipboardCopied = false,
  downloaded = false,
} = {}) {
  if (clipboardCopied) {
    return {
      mode: 'copied',
      message: `HD Card PNG copied! Just press Ctrl + V (Cmd + V on Mac) inside ${appName} to attach your image.`,
      showSaveFallback: true,
    };
  }
  if (downloaded) {
    return {
      mode: 'downloaded',
      message: `HD Card PNG downloaded! Upload the saved PNG image in the opened ${appName} tab.`,
      showSaveFallback: false,
    };
  }
  return {
    mode: 'fallback',
    message: `Opened ${appName}. Click Save PNG below to attach your HD Weekly NutriCard.`,
    showSaveFallback: true,
  };
}

