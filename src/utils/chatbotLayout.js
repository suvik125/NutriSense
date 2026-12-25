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
 * Generates deterministic, well-distributed Cosmic Stardust particles for the
 * AI Copilot composer fountain (25–35 delicate dots & 4-pointed micro-sparkles).
 */
export function generateComposerStardustParticles(count = 32) {
  const safeCount = Math.max(12, Math.min(48, Math.round(Number(count) || 32)));
  const tones = ['white', 'lime', 'cyan'];
  const particles = [];

  for (let i = 0; i < safeCount; i += 1) {
    // Low-discrepancy golden-ratio sequence for organic yet even horizontal spread
    const fracA = ((i + 0.5) * 0.61803398875) % 1;
    const fracB = ((i + 1) * 0.38196601125 + 0.17) % 1;
    const fracC = ((i + 3) * 0.75487766625) % 1;
    const fracD = ((i + 7) * 0.56984029099) % 1;

    // Evenly distribute across width [2% .. 98%] with gentle jitter
    const baseLeft = ((i + 0.5) / safeCount) * 96 + 2;
    const jitter = (fracA - 0.5) * (72 / safeCount);
    const leftPct = Math.max(2, Math.min(98, Number((baseLeft + jitter).toFixed(2))));

    const isSparkle = i % 4 === 1 || i % 7 === 0;
    const sizePx = isSparkle
      ? Number((2.4 + fracB * 1.1).toFixed(2)) // 2.4px – 3.5px 4-point micro-sparkle
      : Number((1.1 + fracB * 2.1).toFixed(2)); // 1.1px – 3.2px glowing stardust dot

    const durationSec = Number((1.8 + fracC * 1.4).toFixed(2)); // 1.8s – 3.2s
    const delaySec = Number((-fracD * durationSec).toFixed(2)); // negative stagger so fountain is live immediately
    const driftX = Number(((fracA - 0.5) * 24).toFixed(1)); // -12px .. +12px
    const opacity = Number((0.35 + fracB * 0.5).toFixed(2)); // 0.35 .. 0.85
    const tone = tones[(i + Math.floor(fracC * 3)) % tones.length];

    particles.push({
      id: i,
      leftPct,
      sizePx,
      durationSec,
      delaySec,
      driftX,
      opacity,
      tone,
      shape: isSparkle ? 'sparkle' : 'dot',
    });
  }

  return particles;
}

