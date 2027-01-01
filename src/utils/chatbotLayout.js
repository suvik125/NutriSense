// src/utils/chatbotLayout.js
// Pure sizing, clamping, pointer-drag math, interactive double-click guard, Welcome Hub state,
// action confirmation classification, and storage helpers for the NutriSense AI Copilot.

export const CHAT_DEFAULT_WIDTH = 440;
export const CHAT_DEFAULT_HEIGHT = 600;
export const CHAT_MIN_WIDTH = 340;
export const CHAT_MIN_HEIGHT = 400;
export const CHAT_HORIZONTAL_MARGIN = 32;
export const CHAT_VERTICAL_MARGIN = 96;
export const CHAT_DESKTOP_BREAKPOINT = 768;
export const CHAT_STORAGE_KEY = 'nutrisense_ai_copilot_size_v1';
export const CHAT_WINTER_MODE_STORAGE_KEY = 'nutrisense_winter_mode_v1';
export const WINTER_MODE_EVENT_NAME = 'nutrisense-winter-mode-change';

const INTERACTIVE_SELECTOR = [
  'button',
  'input',
  'textarea',
  'select',
  'option',
  'a',
  'label',
  'summary',
  '[contenteditable="true"]',
  '[data-resize-handle]',
  '[data-chat-pdf-menu]',
  '[data-copy-msg]',
  '[data-quick-reply]',
  '[data-chat-history-surface]',
  '[data-chat-history-backdrop]',
  '[data-action="toggle-winter-mode"]',
  '[data-voice-control]',
  '[role="button"]',
  '[role="menu"]',
  '[role="menuitem"]',
].join(',');

const GENERIC_PROFILE_NAMES = new Set([
  'guest',
  'user',
  'athlete preview',
  'demo user',
  'nutrisense user',
  'anonymous',
]);

export function getChatbotBounds(viewportWidth, viewportHeight) {
  const vw = Number.isFinite(viewportWidth) && viewportWidth > 0 ? viewportWidth : 1280;
  const vh = Number.isFinite(viewportHeight) && viewportHeight > 0 ? viewportHeight : 800;

  const maxWidth = Math.max(260, Math.floor(vw - CHAT_HORIZONTAL_MARGIN));
  const maxHeight = Math.max(300, Math.floor(vh - CHAT_VERTICAL_MARGIN));
  const minWidth = Math.min(CHAT_MIN_WIDTH, maxWidth);
  const minHeight = Math.min(CHAT_MIN_HEIGHT, maxHeight);

  return { minWidth, maxWidth, minHeight, maxHeight };
}

export function clampChatbotSize(size = {}, viewport = {}) {
  const { minWidth, maxWidth, minHeight, maxHeight } = getChatbotBounds(
    viewport.viewportWidth,
    viewport.viewportHeight
  );

  const rawWidth = Number(size?.width);
  const rawHeight = Number(size?.height);

  const safeWidth = Number.isFinite(rawWidth) && rawWidth > 0 ? rawWidth : CHAT_DEFAULT_WIDTH;
  const safeHeight = Number.isFinite(rawHeight) && rawHeight > 0 ? rawHeight : CHAT_DEFAULT_HEIGHT;

  return {
    width: Math.round(Math.min(maxWidth, Math.max(minWidth, safeWidth))),
    height: Math.round(Math.min(maxHeight, Math.max(minHeight, safeHeight))),
  };
}

/**
 * Computes new panel dimensions during a pointer drag from a bottom-right anchored panel.
 * - Left edge: dragging left (currentX < startX) increases width.
 * - Top edge: dragging up (currentY < startY) increases height.
 * - Top-left corner: updates both width and height simultaneously.
 */
export function computeResizedChatbotSize({
  edge,
  startX,
  startY,
  currentX,
  currentY,
  startWidth,
  startHeight,
  viewportWidth,
  viewportHeight,
}) {
  const dx = Number(startX) - Number(currentX);
  const dy = Number(startY) - Number(currentY);

  let nextWidth = Number(startWidth);
  let nextHeight = Number(startHeight);

  if (edge === 'left' || edge === 'top-left') {
    nextWidth += Number.isFinite(dx) ? dx : 0;
  }
  if (edge === 'top' || edge === 'top-left') {
    nextHeight += Number.isFinite(dy) ? dy : 0;
  }

  return clampChatbotSize(
    { width: nextWidth, height: nextHeight },
    { viewportWidth, viewportHeight }
  );
}

/**
 * Prevents double-clicking interactive controls (inputs, buttons, links, dropdowns, resize handles, etc.)
 * from accidentally toggling Full-Page mode.
 */
export function shouldIgnoreChatbotDoubleClick(target) {
  if (!target || typeof target !== 'object') return false;
  if (typeof target.closest === 'function') {
    return Boolean(target.closest(INTERACTIVE_SELECTOR));
  }
  const tag = String(target.tagName || '').toLowerCase();
  if (['button', 'input', 'textarea', 'select', 'option', 'a', 'label', 'summary'].includes(tag)) {
    return true;
  }
  if (
    target.dataset?.resizeHandle ||
    target.dataset?.chatPdfMenu ||
    target.dataset?.copyMsg ||
    target.dataset?.chatHistorySurface ||
    target.dataset?.chatHistoryBackdrop
  ) {
    return true;
  }
  return false;
}

/**
 * Determines whether the chatbot should display the center-stage AI Welcome Hub
 * (i.e., before the user has sent any message in the current conversation).
 */
export function isChatbotWelcomeState(chatHistory = []) {
  if (!Array.isArray(chatHistory) || chatHistory.length === 0) return true;
  return !chatHistory.some((msg) => msg && msg.role === 'user');
}

/**
 * Filters out the synthetic initial welcome message once a real conversation starts,
 * so the conversation thread begins cleanly with the user's first message.
 */
export function getVisibleConversationMessages(chatHistory = []) {
  if (!Array.isArray(chatHistory)) return [];
  if (isChatbotWelcomeState(chatHistory)) return [];
  return chatHistory.filter((msg, idx) => {
    if (!msg) return false;
    if (msg.id === 'chat-welcome') return false;
    if (
      idx === 0 &&
      msg.role === 'assistant' &&
      !msg.meta &&
      /NutriSense AI Copilot|exact gram portions/i.test(String(msg.text || ''))
    ) {
      return false;
    }
    return true;
  });
}

/**
 * Builds the personalized Welcome Hub greeting safely from the synced user profile.
 */
export function getChatbotWelcomeGreeting(profile = {}) {
  const rawName = String(profile?.name || '').trim();
  if (!rawName || GENERIC_PROFILE_NAMES.has(rawName.toLowerCase())) {
    return 'How can I help your nutrition today?';
  }
  const firstName = rawName.split(/\s+/)[0].replace(/[^A-Za-z0-9\u0980-\u09FF'-]/g, '');
  if (!firstName || firstName.length < 2) {
    return 'How can I help your nutrition today?';
  }
  const titledFirstName = firstName.replace(
    /(^|[-'])([A-Za-z])([A-Za-z]*)/g,
    (_, sep, head, tail) => `${sep}${head.toUpperCase()}${tail.toLowerCase()}`
  );
  return `Hi ${titledFirstName}, how can I help your nutrition today?`;
}

/**
 * Classifies executed System Control actions into semantic color tones for status pills.
 */
export function classifySystemActionPill(actionText = '') {
  const text = String(actionText || '').trim();
  const lower = text.toLowerCase();
  if (/\b(pdf|report|export|download)\b/i.test(lower)) {
    return { tone: 'violet', label: text || 'PDF Export Ready' };
  }
  if (/\b(recover\w*|illness|unwell|fever|cold|stomach|sick|jor)\b/i.test(lower)) {
    return { tone: 'amber', label: text || 'Recovery Mode Activated' };
  }
  if (/\b(water|hydrat\w*|glass\w*|pani)\b/i.test(lower)) {
    return { tone: 'emerald', label: text || 'Hydration Updated' };
  }
  if (/\b(log\w*|meal\w*|food\w*|kcal|calori\w*|khai\w*)\b/i.test(lower)) {
    return { tone: 'cyan', label: text || 'Meal Logged' };
  }
  return { tone: 'lime', label: text || 'Action Applied' };
}

export function loadSavedChatbotSize(storage) {
  try {
    const storeRef = storage || (typeof window !== 'undefined' ? window.localStorage : null);
    if (!storeRef) return null;
    const raw = storeRef.getItem(CHAT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const width = Number(parsed?.width);
    const height = Number(parsed?.height);
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
      return null;
    }
    return { width: Math.round(width), height: Math.round(height) };
  } catch {
    return null;
  }
}

export function saveChatbotSize(size, storage) {
  try {
    const storeRef = storage || (typeof window !== 'undefined' ? window.localStorage : null);
    if (!storeRef) return false;
    const width = Math.round(Number(size?.width));
    const height = Math.round(Number(size?.height));
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
      return false;
    }
    storeRef.setItem(CHAT_STORAGE_KEY, JSON.stringify({ width, height }));
    return true;
  } catch {
    return false;
  }
}

/**
 * Loads the persisted Winter Snowfall composer mode preference.
 * Defaults cleanly to true (ON) when not yet stored.
 */
export function loadWinterModePref(storage) {
  try {
    const storeRef = storage || (typeof window !== 'undefined' ? window.localStorage : null);
    if (!storeRef) return true;
    const raw = storeRef.getItem(CHAT_WINTER_MODE_STORAGE_KEY);
    if (raw === null || raw === undefined || raw === '') return true;
    const normalized = String(raw).trim().toLowerCase();
    if (normalized === 'false' || normalized === '0' || normalized === 'off') {
      return false;
    }
    return true;
  } catch {
    return true;
  }
}

/**
 * Persists the Winter Snowfall composer mode preference immediately.
 */
export function saveWinterModePref(enabled, storage) {
  try {
    const storeRef = storage || (typeof window !== 'undefined' ? window.localStorage : null);
    if (!storeRef) return false;
    storeRef.setItem(CHAT_WINTER_MODE_STORAGE_KEY, enabled ? 'true' : 'false');
    return true;
  } catch {
    return false;
  }
}

/**
 * Persists the Winter Snowfall preference and broadcasts a lightweight window event
 * so AI Copilot and Smart Recipe Finder stay synchronized immediately without reload.
 */
export function emitWinterModeChange(enabled, source = '', storage) {
  const next = Boolean(enabled);
  saveWinterModePref(next, storage);
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    try {
      window.dispatchEvent(
        new CustomEvent(WINTER_MODE_EVENT_NAME, {
          detail: { enabled: next, source: String(source || '') },
        })
      );
    } catch {
      // Ignore synthetic environment dispatch errors
    }
  }
  return next;
}

