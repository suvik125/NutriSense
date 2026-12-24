// src/utils/chatbotLayout.js
// Pure sizing, clamping, pointer-drag math, interactive double-click guard, and storage helpers
// for the floating NutriSense AI Copilot panel.

export const CHAT_DEFAULT_WIDTH = 420;
export const CHAT_DEFAULT_HEIGHT = 560;
export const CHAT_MIN_WIDTH = 340;
export const CHAT_MIN_HEIGHT = 400;
export const CHAT_HORIZONTAL_MARGIN = 32;
export const CHAT_VERTICAL_MARGIN = 96;
export const CHAT_DESKTOP_BREAKPOINT = 768;
export const CHAT_STORAGE_KEY = 'nutrisense_ai_copilot_size_v1';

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
  '[role="button"]',
].join(',');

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
 * Prevents double-clicking interactive controls (inputs, buttons, links, resize handles, etc.)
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
  if (target.dataset?.resizeHandle) return true;
  return false;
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
