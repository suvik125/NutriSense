// src/components/ragChatbot.js
// Flagship NutriSense AI Copilot UI:
// - 1-line glassmorphic header with live status & Export PDF dropdown
// - Center-stage AI Welcome Hub with ambient glow & 2x2 color-coded prompt cards
// - Refined conversation thread with AI avatar, Copy button & action confirmation pills
// - Elevated Floating-Pill multi-line composer
// - Free pointer drag-to-resize (left, top, top-left) & double-click Full-Page mode

import { icon } from './icons.js';
import { store } from '../state/store.js';
import { exportNutriSensePDF } from '../services/pdfExportService.js';
import { showToast } from './toast.js';
import {
  CHAT_DEFAULT_HEIGHT,
  CHAT_DEFAULT_WIDTH,
  CHAT_DESKTOP_BREAKPOINT,
  clampChatbotSize,
  classifySystemActionPill,
  computeResizedChatbotSize,
  getChatbotWelcomeGreeting,
  getVisibleConversationMessages,
  isChatbotWelcomeState,
  loadSavedChatbotSize,
  saveChatbotSize,
  shouldIgnoreChatbotDoubleClick,
} from '../utils/chatbotLayout.js';

// Preserve user's unsent text across full-app re-renders (e.g. 30s reminder timer)
let chatInputDraft = '';

// Track body scroll lock cleanly for Full-Page chatbot mode
let chatBodyScrollLocked = false;
let chatPreviousBodyOverflow = '';

// Guard global listeners once
let chatViewportResizeBound = false;
let chatPdfMenuClickBound = false;

const WELCOME_PROMPT_CARDS = [
  {
    id: 'portion',
    emoji: '🍛',
    category: 'Portion & Diet',
    prompt: 'How many grams of rice and fish should I eat for lunch today?',
    badgeClass:
      'bg-emerald-500/12 text-emerald-700 dark:text-[#4ADE80] border-emerald-500/25',
    hoverClass:
      'hover:border-emerald-500/45 dark:hover:border-emerald-400/45 hover:shadow-[0_10px_28px_rgba(34,197,94,0.12)]',
  },
  {
    id: 'calories',
    emoji: '💧',
    category: 'Log & Daily Calories',
    prompt: 'Log 2 glasses of water and check my remaining calories for today.',
    badgeClass:
      'bg-sky-500/12 text-sky-700 dark:text-[#38BDF8] border-sky-500/25',
    hoverClass:
      'hover:border-sky-500/45 dark:hover:border-sky-400/45 hover:shadow-[0_10px_28px_rgba(56,189,248,0.12)]',
  },
  {
    id: 'recovery',
    emoji: '🩺',
    category: 'Sick-Day Recovery',
    prompt: "I'm feeling unwell today—turn on Recovery Mode and suggest gentle meals.",
    badgeClass:
      'bg-amber-500/12 text-amber-700 dark:text-[#FBBF24] border-amber-500/25',
    hoverClass:
      'hover:border-amber-500/45 dark:hover:border-amber-400/45 hover:shadow-[0_10px_28px_rgba(245,158,11,0.12)]',
  },
  {
    id: 'pdf',
    emoji: '📄',
    category: 'Instant PDF Report',
    prompt: 'Generate my weekly meal plan and food log summary as an A4 PDF.',
    badgeClass:
      'bg-purple-500/12 text-purple-700 dark:text-[#C084FC] border-purple-500/25',
    hoverClass:
      'hover:border-purple-500/45 dark:hover:border-purple-400/45 hover:shadow-[0_10px_28px_rgba(192,132,252,0.12)]',
  },
];

const EXPORT_PDF_ITEMS = [
  {
    reportType: 'meal_plan',
    title: 'Meal Plan PDF',
    desc: 'Weekly adaptive menu & macros',
    accent: 'text-emerald-600 dark:text-[#4ADE80] bg-emerald-500/12 border-emerald-500/25',
  },
  {
    reportType: 'food_logs',
    title: 'Food Logs PDF',
    desc: 'Logged meals & calorie history',
    accent: 'text-sky-600 dark:text-[#38BDF8] bg-sky-500/12 border-sky-500/25',
  },
  {
    reportType: 'full_report',
    title: 'Full Report PDF',
    desc: 'Complete A4 nutrition & profile summary',
    accent: 'text-[#4F7006] dark:text-[#B8FF2C] bg-[#B8FF2C]/15 border-[#B8FF2C]/35',
  },
];

const ACTION_TONE_CLASSES = {
  emerald:
    'bg-emerald-500/12 border-emerald-500/30 text-emerald-700 dark:text-[#4ADE80]',
  cyan: 'bg-sky-500/12 border-sky-500/30 text-sky-700 dark:text-[#38BDF8]',
  amber: 'bg-amber-500/12 border-amber-500/30 text-amber-700 dark:text-[#FBBF24]',
  violet: 'bg-purple-500/12 border-purple-500/30 text-purple-700 dark:text-[#C084FC]',
  lime: 'bg-[#B8FF2C]/15 border-[#658C0A]/30 dark:border-[#B8FF2C]/35 text-[#4F7006] dark:text-[#B8FF2C]',
};

function syncChatbotBodyLock(shouldLock) {
  if (typeof document === 'undefined') return;
  if (shouldLock && !chatBodyScrollLocked) {
    chatPreviousBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    chatBodyScrollLocked = true;
  } else if (!shouldLock && chatBodyScrollLocked) {
    document.body.style.overflow = chatPreviousBodyOverflow;
    chatBodyScrollLocked = false;
  }
}

function getEffectiveFloatingSize(ui) {
  const saved = ui?.chatSize || loadSavedChatbotSize() || {
    width: CHAT_DEFAULT_WIDTH,
    height: CHAT_DEFAULT_HEIGHT,
  };
  const viewportWidth = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const viewportHeight = typeof window !== 'undefined' ? window.innerHeight : 800;
  return clampChatbotSize(saved, { viewportWidth, viewportHeight });
}

function applyFloatingPanelDimensions(panel, ui) {
  if (!panel || typeof window === 'undefined') return;
  const isFullPage = Boolean(ui?.chatFullPage);
  if (isFullPage || window.innerWidth < CHAT_DESKTOP_BREAKPOINT) {
    panel.style.width = '';
    panel.style.height = '';
    return;
  }
  const clamped = getEffectiveFloatingSize(ui);
  panel.style.width = `${clamped.width}px`;
  panel.style.height = `${clamped.height}px`;
  panel.setAttribute('data-chat-width', String(clamped.width));
  panel.setAttribute('data-chat-height', String(clamped.height));
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function autoResizeTextarea(textarea) {
  if (!textarea) return;
  textarea.style.height = 'auto';
  const nextHeight = Math.min(112, Math.max(24, textarea.scrollHeight));
  textarea.style.height = `${nextHeight}px`;
}

async function copyTextToClipboard(text) {
  const plain = String(text || '').trim();
  if (!plain) return false;
  try {
    if (navigator?.clipboard?.writeText) {
      await navigator.clipboard.writeText(plain);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const el = document.createElement('textarea');
    el.value = plain;
    el.setAttribute('readonly', '');
    el.className = 'fixed -top-full opacity-0 pointer-events-none';
    document.body.appendChild(el);
    el.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(el);
    return Boolean(ok);
  } catch {
    return false;
  }
}

/**
 * Safe lightweight Markdown renderer (bold, italic, inline code, bullets, line breaks, tabular numbers)
 */
function formatChatMarkdown(rawText) {
  const escaped = escapeHtml(rawText || '');
  const lines = escaped.split('\n');
  const htmlParts = [];
  let inList = false;

  const formatInline = (str) =>
    str
      .replace(
        /\*\*(.+?)\*\*/g,
        '<strong class="font-semibold text-zinc-950 dark:text-white">$1</strong>'
      )
      .replace(/_(.+?)_/g, '<em class="opacity-85">$1</em>')
      .replace(
        /`([^`]+)`/g,
        '<code class="px-1.5 py-0.5 rounded-md bg-zinc-200/75 dark:bg-white/10 font-mono text-[0.88em] tabular-nums">$1</code>'
      )
      .replace(
        /\b(\d+(?:[.,]\d+)?\s?(?:kcal|g|mg|ml|glasses|glass))\b/gi,
        '<span class="font-mono tabular-nums font-semibold text-zinc-950 dark:text-zinc-100">$1</span>'
      );

  lines.forEach((line) => {
    const trimmed = line.trim();
    if (/^[-*•]\s+/.test(trimmed)) {
      if (!inList) {
        htmlParts.push('<ul class="list-disc pl-5 my-2 space-y-1.5">');
        inList = true;
      }
      htmlParts.push(`<li>${formatInline(trimmed.replace(/^[-*•]\s+/, ''))}</li>`);
    } else {
      if (inList) {
        htmlParts.push('</ul>');
        inList = false;
      }
      if (trimmed === '') {
        htmlParts.push('<div class="h-2"></div>');
      } else {
        htmlParts.push(`<p class="leading-[1.65]">${formatInline(trimmed)}</p>`);
      }
    }
  });

  if (inList) htmlParts.push('</ul>');
  return htmlParts.join('');
}

function renderAiAvatar(sizeClass = 'w-8 h-8 rounded-xl', iconClass = 'w-4 h-4') {
  return `
    <span
      aria-hidden="true"
      class="${sizeClass} bg-gradient-to-br from-emerald-500/20 via-[#B8FF2C]/25 to-sky-400/15 border border-[#658C0A]/30 dark:border-[#B8FF2C]/35 shadow-[0_0_18px_rgba(184,255,44,0.18)] text-[#4F7006] dark:text-[#B8FF2C] inline-flex items-center justify-center shrink-0"
    >
      ${icon('sparkles', iconClass)}
    </span>
  `;
}

function renderMessageExtras(msg, isFullPage = false) {
  const meta = msg?.meta;
  if (!meta || msg.role !== 'assistant') return '';

  const actionsHtml =
    Array.isArray(meta.actionsExecuted) && meta.actionsExecuted.length > 0
      ? `
        <div class="mt-3 pt-2.5 border-t border-zinc-200/70 dark:border-white/[0.08] flex flex-wrap gap-1.5">
          ${meta.actionsExecuted
            .map((act) => {
              const pill = classifySystemActionPill(act);
              const toneClass = ACTION_TONE_CLASSES[pill.tone] || ACTION_TONE_CLASSES.lime;
              return `
                <span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border ${toneClass} ${
                  isFullPage ? 'text-xs' : 'text-[11px]'
                } font-semibold">
                  <span aria-hidden="true">✓</span>
                  <span>${escapeHtml(pill.label)}</span>
                </span>
              `;
            })
            .join('')}
        </div>
      `
      : '';

  const pdfHtml = meta.pdfAction
    ? `
      <div class="mt-3 p-3 rounded-xl bg-zinc-50 dark:bg-white/[0.04] border border-[#658C0A]/30 dark:border-[#B8FF2C]/35 flex items-center justify-between gap-3">
        <div class="flex items-center gap-2.5 min-w-0">
          <span class="w-8 h-8 rounded-lg bg-[#B8FF2C]/15 text-[#4F7006] dark:text-[#B8FF2C] flex items-center justify-center shrink-0">
            ${icon('fileText', 'w-4 h-4')}
          </span>
          <div class="min-w-0">
            <p class="${isFullPage ? 'text-xs sm:text-sm' : 'text-xs'} font-bold text-zinc-900 dark:text-white truncate">${escapeHtml(meta.pdfAction.title)}</p>
            <p class="${isFullPage ? 'text-xs' : 'text-[10.5px]'} text-zinc-500 dark:text-zinc-400">Ready to save or print (A4 PDF)</p>
          </div>
        </div>
        <button
          type="button"
          data-chat-pdf="${escapeHtml(meta.pdfAction.reportType)}"
          class="px-3 py-1.5 rounded-lg bg-[#B8FF2C] hover:bg-[#A8E51B] text-zinc-950 ${isFullPage ? 'text-xs' : 'text-[11px]'} font-bold whitespace-nowrap shrink-0 transition-colors cursor-pointer"
        >Download PDF</button>
      </div>
    `
    : '';

  const sourcesHtml =
    Array.isArray(meta.sources) && meta.sources.length > 0
      ? `
        <details class="mt-2.5 pt-2 border-t border-zinc-200/60 dark:border-white/[0.07] ${isFullPage ? 'text-xs' : 'text-[11px]'} text-zinc-500 dark:text-zinc-400">
          <summary class="cursor-pointer select-none font-medium hover:text-zinc-800 dark:hover:text-zinc-200">
            Sources (${meta.sources.length} knowledge references)
          </summary>
          <div class="mt-2 flex flex-wrap gap-1.5">
            ${meta.sources
              .map(
                (s) => `
                <span class="px-2 py-0.5 rounded-md bg-zinc-100 dark:bg-white/[0.06] text-zinc-700 dark:text-zinc-300 text-[10.5px]" title="${escapeHtml(s.category)}">
                  [${escapeHtml(s.ref)}] ${escapeHtml(s.title)}
                </span>
              `
              )
              .join('')}
          </div>
        </details>
      `
      : '';

  return `${actionsHtml}${pdfHtml}${sourcesHtml}`;
}

function renderResizeHandles() {
  return `
    <!-- Desktop & Tablet Drag-to-Resize Handles (Hidden on Mobile < 768px & in Full-Page mode) -->
    <div
      data-resize-handle="left"
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize chatbot width"
      title="Drag to resize width"
      class="hidden md:flex items-center justify-start absolute top-4 bottom-4 left-0 w-2 z-30 cursor-ew-resize group touch-none"
    >
      <span class="w-[2.5px] h-14 rounded-full bg-transparent group-hover:bg-[#658C0A]/75 dark:group-hover:bg-[#B8FF2C]/80 transition-colors ml-[1px]"></span>
    </div>

    <div
      data-resize-handle="top"
      role="separator"
      aria-orientation="horizontal"
      aria-label="Resize chatbot height"
      title="Drag to resize height"
      class="hidden md:flex items-start justify-center absolute left-4 right-4 top-0 h-2 z-30 cursor-ns-resize group touch-none"
    >
      <span class="h-[2.5px] w-14 rounded-full bg-transparent group-hover:bg-[#658C0A]/75 dark:group-hover:bg-[#B8FF2C]/80 transition-colors mt-[1px]"></span>
    </div>

    <div
      data-resize-handle="top-left"
      role="separator"
      aria-label="Drag to resize chatbot width and height"
      title="Drag to resize · Double-click panel for full screen"
      class="hidden md:flex items-start justify-start absolute top-0 left-0 w-[18px] h-[18px] z-40 cursor-nwse-resize rounded-tl-3xl pl-[5px] pt-[5px] text-zinc-400/75 dark:text-zinc-500/80 hover:text-[#658C0A] dark:hover:text-[#B8FF2C] transition-colors group touch-none"
    >
      <svg class="w-3 h-3 pointer-events-none" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true">
        <line x1="2" y1="8.5" x2="8.5" y2="2"></line>
        <line x1="2" y1="4.8" x2="4.8" y2="2"></line>
      </svg>
    </div>
  `;
}

function renderWelcomeHub(state, isFullPage) {
  const greeting = getChatbotWelcomeGreeting(state?.profile);
  const gridClass = isFullPage
    ? 'grid grid-cols-1 sm:grid-cols-2 gap-3 w-full mt-7 sm:mt-9'
    : 'grid grid-cols-1 @[480px]:grid-cols-2 gap-2.5 w-full mt-5';

  return `
    <div id="chat-welcome-hub" class="relative min-h-full flex flex-col items-center justify-center ${
      isFullPage ? 'max-w-3xl w-full mx-auto px-4 sm:px-6 py-8 sm:py-12' : 'px-4 py-5'
    }">
      <!-- Subtle Ambient Radial Glows -->
      <div aria-hidden="true" class="pointer-events-none absolute inset-0 overflow-hidden">
        <div class="absolute top-6 left-1/2 -translate-x-1/2 w-72 h-72 sm:w-96 sm:h-72 rounded-full bg-[#B8FF2C]/[0.14] dark:bg-[#B8FF2C]/[0.07] blur-3xl"></div>
        <div class="absolute bottom-4 right-1/4 w-60 h-60 sm:w-80 sm:h-64 rounded-full bg-[#38BDF8]/[0.11] dark:bg-[#38BDF8]/[0.06] blur-3xl"></div>
      </div>

      <div class="relative z-10 w-full flex flex-col items-center">
        <!-- Hero Emblem -->
        ${renderAiAvatar(
          isFullPage ? 'w-14 h-14 rounded-2xl mb-5' : 'w-11 h-11 rounded-2xl mb-3.5',
          isFullPage ? 'w-7 h-7' : 'w-5 h-5'
        )}

        <!-- Personalized Greeting -->
        <h2 class="font-display font-bold text-center text-zinc-950 dark:text-white text-balance tracking-tight ${
          isFullPage ? 'text-2xl sm:text-3xl max-w-xl' : 'text-lg @[500px]:text-2xl max-w-md'
        }">
          ${escapeHtml(greeting)}
        </h2>

        <p class="text-center text-zinc-600 dark:text-zinc-400 leading-relaxed mt-2 ${
          isFullPage ? 'text-sm sm:text-[15px] max-w-xl' : 'text-xs @[500px]:text-sm max-w-md'
        }">
          Ask in <span class="font-medium text-zinc-800 dark:text-zinc-200">বাংলা</span>, Banglish, or English for exact gram portions, meal &amp; water logging, recovery mode, or A4 PDF reports.
        </p>

        <!-- 2x2 Color-Coded Interactive Prompt Cards (Zero Horizontal Scrollbar) -->
        <div class="${gridClass}">
          ${WELCOME_PROMPT_CARDS.map(
            (card) => `
            <button
              type="button"
              data-quick-reply="${escapeHtml(card.prompt)}"
              class="text-left rounded-2xl ${
                isFullPage ? 'p-4' : 'p-3 @[500px]:p-3.5'
              } bg-white/85 dark:bg-white/[0.035] border border-zinc-200/85 dark:border-white/[0.08] ${
                card.hoverClass
              } transition-all duration-150 hover:-translate-y-0.5 cursor-pointer group flex flex-col justify-between gap-2 min-h-[44px]"
            >
              <div class="flex items-center justify-between gap-2">
                <span class="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-[11px] font-bold ${card.badgeClass}">
                  <span aria-hidden="true">${card.emoji}</span>
                  <span>${escapeHtml(card.category)}</span>
                </span>
                <span class="text-zinc-400 dark:text-zinc-500 group-hover:text-zinc-900 dark:group-hover:text-white transition-colors text-xs" aria-hidden="true">→</span>
              </div>
              <p class="${
                isFullPage ? 'text-[13.5px] sm:text-sm' : 'text-xs @[500px]:text-[13px]'
              } text-zinc-700 dark:text-zinc-300 group-hover:text-zinc-950 dark:group-hover:text-white leading-snug transition-colors">
                “${escapeHtml(card.prompt)}”
              </p>
            </button>
          `
          ).join('')}
        </div>
      </div>
    </div>
  `;
}

function renderConversationThread(messages, ui, isFullPage) {
  const threadWrapClass = isFullPage
    ? 'max-w-3xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-5'
    : 'w-full p-4 space-y-4';

  const bodyTextClass = isFullPage
    ? 'text-[14.5px] sm:text-[15.5px] leading-[1.65]'
    : 'text-[13.5px] leading-[1.6]';

  const rowsHtml = messages
    .map((msg, idx) => {
      const isUser = msg.role === 'user';
      if (isUser) {
        return `
          <div class="flex flex-col items-end">
            <div class="max-w-[85%] sm:max-w-[78%] ${
              isFullPage ? 'px-4 py-3 sm:px-5 sm:py-3.5' : 'px-3.5 py-2.5'
            } rounded-2xl rounded-br-sm bg-emerald-500/[0.11] dark:bg-[#B8FF2C]/[0.11] border border-emerald-600/25 dark:border-[#B8FF2C]/[0.28] text-zinc-900 dark:text-zinc-100 ${bodyTextClass}">
              <p class="whitespace-pre-wrap break-words">${escapeHtml(msg.text)}</p>
            </div>
            <span class="mt-1.5 text-[10.5px] text-zinc-400 dark:text-zinc-500 tabular-nums px-1">
              ${escapeHtml(msg.timeLabel || '')}
            </span>
          </div>
        `;
      }

      return `
        <div class="flex items-start gap-2.5 sm:gap-3">
          ${renderAiAvatar(
            isFullPage ? 'w-8 h-8 rounded-xl mt-0.5' : 'w-7 h-7 rounded-xl mt-0.5',
            isFullPage ? 'w-4 h-4' : 'w-3.5 h-3.5'
          )}
          <div class="min-w-0 flex-1 flex flex-col items-start">
            <div class="w-full max-w-[94%] sm:max-w-[90%] ${
              isFullPage ? 'px-4 py-3.5 sm:px-5 sm:py-4' : 'px-3.5 py-3'
            } rounded-2xl rounded-tl-sm bg-white dark:bg-white/[0.035] border border-zinc-200/85 dark:border-white/[0.08] shadow-sm dark:shadow-none text-zinc-800 dark:text-zinc-200 ${bodyTextClass}">
              ${formatChatMarkdown(msg.text)}
              ${renderMessageExtras(msg, isFullPage)}
            </div>
            <div class="mt-1.5 px-1 flex items-center gap-3 text-[11px] text-zinc-400 dark:text-zinc-500">
              <span class="tabular-nums">${escapeHtml(msg.timeLabel || '')}</span>
              <button
                type="button"
                data-copy-msg="${idx}"
                aria-label="Copy AI response"
                class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md hover:bg-zinc-200/70 dark:hover:bg-white/[0.08] text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white transition-colors cursor-pointer"
              >
                ${icon('copy', 'w-3 h-3')}
                <span data-copy-label>Copy</span>
              </button>
            </div>
          </div>
        </div>
      `;
    })
    .join('');

  const typingHtml = ui.chatTyping
    ? `
      <div class="flex items-start gap-2.5 sm:gap-3">
        ${renderAiAvatar(
          isFullPage ? 'w-8 h-8 rounded-xl mt-0.5' : 'w-7 h-7 rounded-xl mt-0.5',
          isFullPage ? 'w-4 h-4' : 'w-3.5 h-3.5'
        )}
        <div class="px-4 py-3 rounded-2xl rounded-tl-sm bg-white dark:bg-white/[0.035] border border-zinc-200/85 dark:border-white/[0.08] text-zinc-500 dark:text-zinc-400 text-xs sm:text-sm inline-flex items-center gap-2.5 shadow-sm dark:shadow-none">
          <span class="inline-flex gap-1">
            <span class="w-1.5 h-1.5 rounded-full bg-[#658C0A] dark:bg-[#B8FF2C] animate-bounce"></span>
            <span class="w-1.5 h-1.5 rounded-full bg-[#658C0A] dark:bg-[#B8FF2C] animate-bounce [animation-delay:120ms]"></span>
            <span class="w-1.5 h-1.5 rounded-full bg-[#658C0A] dark:bg-[#B8FF2C] animate-bounce [animation-delay:240ms]"></span>
          </span>
          <span class="font-medium">Thinking...</span>
        </div>
      </div>
    `
    : '';

  return `
    <div class="${threadWrapClass}">
      ${rowsHtml}
      ${typingHtml}
    </div>
  `;
}

function renderAssistantPanelHtml(state, ui) {
  const isFullPage = Boolean(ui.chatFullPage);
  const showWelcome = isChatbotWelcomeState(state.chatHistory);
  const visibleMessages = getVisibleConversationMessages(state.chatHistory);

  const panelOuterClass = isFullPage
    ? '@container fixed inset-0 z-[9999] w-screen h-[100dvh] rounded-none bg-zinc-50 dark:bg-[#0B0D12] flex flex-col overflow-hidden touch-manipulation'
    : '@container relative w-[calc(100vw-24px)] max-w-[calc(100vw-24px)] md:max-w-[calc(100vw-32px)] h-[min(78vh,600px)] max-h-[calc(100vh-96px)] rounded-3xl bg-zinc-50 dark:bg-[#0E1117] border border-zinc-200/90 dark:border-white/[0.10] shadow-[0_24px_70px_rgba(15,23,42,0.22)] dark:shadow-[0_28px_80px_rgba(0,0,0,0.72)] flex flex-col overflow-hidden touch-manipulation transition-[border-radius,box-shadow] duration-150';

  const headerInnerClass = isFullPage ? 'max-w-5xl w-full mx-auto' : 'w-full';
  const composerInnerClass = isFullPage ? 'max-w-3xl w-full mx-auto' : 'w-full';
  const hasDraft = Boolean(String(chatInputDraft || '').trim());

  return `
    <div
      id="assistant-panel"
      data-chat-mode="${isFullPage ? 'fullpage' : 'floating'}"
      class="${panelOuterClass}"
      role="dialog"
      aria-modal="${isFullPage ? 'true' : 'false'}"
      aria-label="NutriSense AI Copilot"
    >
      ${isFullPage ? '' : renderResizeHandles()}

      <!-- Sleek 1-Line Glassmorphic Header + Export PDF Dropdown -->
      <div
        class="relative z-30 shrink-0 backdrop-blur-md bg-white/85 dark:bg-[#12151D]/85 border-b border-slate-900/[0.08] dark:border-white/[0.08] ${
          isFullPage ? 'px-4 sm:px-6 py-3' : 'pl-3.5 md:pl-5 pr-3 py-2.5'
        }"
        title="${isFullPage ? 'Double-click to return to previous window size' : 'Double-click to expand to full page'}"
      >
        <div class="${headerInnerClass} flex items-center justify-between gap-2">
          <!-- Left Side: Glowing Emblem + Bold Title + Fast AI Live Status Pill -->
          <div class="flex items-center gap-2 sm:gap-2.5 min-w-0 flex-1 overflow-hidden">
            ${renderAiAvatar('hidden @[400px]:inline-flex w-8 h-8 rounded-xl', 'w-4 h-4')}
            <div class="min-w-0 flex-1 overflow-hidden">
              <div class="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
                <h3 class="font-display ${
                  isFullPage ? 'text-[14.5px] sm:text-base' : 'text-[13.5px] sm:text-[14.5px]'
                } font-bold text-zinc-950 dark:text-white leading-tight truncate max-w-full">
                  NutriSense AI Copilot
                </h3>
                <span class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/25 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300 whitespace-nowrap shrink-0">
                  <span class="w-1.5 h-1.5 rounded-full bg-emerald-500 dark:bg-[#4ADE80] animate-pulse" aria-hidden="true"></span>
                  <span class="hidden @[420px]:inline">Fast AI · Live Sync</span>
                  <span class="@[420px]:hidden">Live AI</span>
                </span>
              </div>
            </div>
          </div>

          <!-- Right Side: Export PDF Dropdown + Expand/Minimize + Reset + Close -->
          <div class="flex items-center gap-1 sm:gap-1.5 shrink-0">
            <!-- Export PDF Dropdown -->
            <div class="relative" data-chat-pdf-menu>
              <button
                type="button"
                data-action="toggle-chat-pdf-menu"
                aria-haspopup="menu"
                aria-expanded="false"
                aria-controls="chat-pdf-dropdown"
                title="Export nutrition reports as A4 PDF"
                class="min-h-[34px] sm:min-h-[36px] px-2 @[460px]:px-2.5 rounded-xl bg-zinc-100 dark:bg-white/[0.06] hover:bg-zinc-200/80 dark:hover:bg-white/[0.11] border border-zinc-200/80 dark:border-white/[0.08] text-[11px] font-semibold text-zinc-800 dark:text-zinc-200 inline-flex items-center gap-1 sm:gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
              >
                ${icon('fileText', 'w-3.5 h-3.5 text-[#587B07] dark:text-[#B8FF2C] shrink-0')}
                <span class="hidden @[500px]:inline">Export PDF</span>
                <span class="@[500px]:hidden">PDF</span>
                ${icon('chevronDown', 'w-3 h-3 opacity-70 shrink-0')}
              </button>

              <div
                id="chat-pdf-dropdown"
                role="menu"
                aria-label="Export PDF options"
                class="hidden absolute right-0 top-[calc(100%+8px)] w-64 z-50 rounded-2xl bg-white dark:bg-[#171B24] border border-zinc-200 dark:border-white/[0.12] shadow-[0_18px_48px_rgba(15,23,42,0.18)] dark:shadow-[0_20px_56px_rgba(0,0,0,0.78)] p-1.5 space-y-1"
              >
                <div class="px-2.5 pt-1.5 pb-1 text-[10.5px] font-semibold text-zinc-500 dark:text-zinc-400">
                  Export A4 PDF Report
                </div>
                ${EXPORT_PDF_ITEMS.map(
                  (item) => `
                  <button
                    type="button"
                    role="menuitem"
                    data-chat-pdf="${item.reportType}"
                    class="w-full text-left px-2.5 py-2 rounded-xl hover:bg-zinc-100 dark:hover:bg-white/[0.07] transition-colors flex items-start gap-2.5 cursor-pointer group"
                  >
                    <span class="w-7 h-7 rounded-lg border ${item.accent} flex items-center justify-center shrink-0 mt-0.5">
                      ${icon('fileText', 'w-3.5 h-3.5')}
                    </span>
                    <span class="min-w-0 flex-1">
                      <span class="block text-xs font-bold text-zinc-900 dark:text-white leading-tight">${escapeHtml(item.title)}</span>
                      <span class="block text-[11px] text-zinc-500 dark:text-zinc-400 leading-snug mt-0.5">${escapeHtml(item.desc)}</span>
                    </span>
                  </button>
                `
                ).join('')}
              </div>
            </div>

            <!-- Expand / Minimize Full-Page Toggle -->
            <button
              type="button"
              data-action="toggle-chat-expand"
              aria-pressed="${isFullPage ? 'true' : 'false'}"
              aria-label="${isFullPage ? 'Return to previous window size' : 'Expand to full page'}"
              title="${isFullPage ? 'Return to previous size (or double-click)' : 'Expand to full page (or double-click)'}"
              class="min-h-[34px] sm:min-h-[36px] px-2 @[480px]:px-2.5 rounded-xl bg-zinc-100 dark:bg-white/[0.06] hover:bg-zinc-200/80 dark:hover:bg-white/[0.11] border border-zinc-200/80 dark:border-white/[0.08] text-[11px] font-semibold text-zinc-700 dark:text-zinc-200 hover:text-zinc-950 dark:hover:text-white inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
            >
              ${icon(isFullPage ? 'minimize' : 'expand', 'w-3.5 h-3.5 shrink-0')}
              <span class="hidden @[480px]:inline">${isFullPage ? 'Minimize' : 'Expand'}</span>
            </button>

            <!-- Reset Conversation -->
            <button
              type="button"
              data-action="clear-chat"
              aria-label="Reset conversation"
              title="Reset conversation"
              class="min-h-[34px] sm:min-h-[36px] px-2 @[540px]:px-2.5 rounded-xl bg-zinc-100 dark:bg-white/[0.06] hover:bg-rose-500/10 border border-zinc-200/80 dark:border-white/[0.08] hover:border-rose-500/30 text-[11px] font-semibold text-zinc-700 dark:text-zinc-200 hover:text-rose-600 dark:hover:text-rose-400 inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
            >
              ${icon('rotateCcw', 'w-3.5 h-3.5 shrink-0')}
              <span class="hidden @[540px]:inline">Reset</span>
            </button>

            <!-- Close Copilot -->
            <button
              type="button"
              data-action="close-chat"
              aria-label="Close AI Copilot"
              title="Close AI Copilot"
              class="w-[34px] h-[34px] sm:w-9 sm:h-9 rounded-xl flex items-center justify-center bg-zinc-100 dark:bg-white/[0.06] hover:bg-zinc-200/80 dark:hover:bg-white/[0.12] border border-zinc-200/80 dark:border-white/[0.08] text-zinc-600 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white transition-colors cursor-pointer shrink-0"
            >${icon('x', 'w-4 h-4')}</button>
          </div>
        </div>
      </div>

      <!-- Main Scroll Canvas: Center-Stage Welcome Hub OR Refined Conversation Thread -->
      <div id="chat-scroll-body" class="relative flex-1 min-h-0 overflow-y-auto scanner-thin-scroll">
        ${
          showWelcome
            ? renderWelcomeHub(state, isFullPage)
            : renderConversationThread(visibleMessages, ui, isFullPage)
        }
      </div>

      <!-- Flagship Elevated "Floating Pill" Message Composer -->
      <div class="shrink-0 ${isFullPage ? 'px-4 sm:px-6 pb-4 sm:pb-5 pt-2' : 'px-3.5 pb-3 pt-2'} bg-gradient-to-t from-zinc-50 via-zinc-50/95 to-transparent dark:from-[#0B0D12] dark:via-[#0B0D12]/95 dark:to-transparent">
        <div class="${composerInnerClass}">
          <form
            id="assistant-form"
            class="rounded-2xl bg-white dark:bg-[#151922]/95 border border-zinc-200/90 dark:border-white/[0.11] shadow-[0_8px_28px_rgba(15,23,42,0.08)] dark:shadow-[0_12px_36px_rgba(0,0,0,0.48)] focus-within:border-[#658C0A] dark:focus-within:border-[#B8FF2C]/65 focus-within:ring-2 focus-within:ring-[#658C0A]/20 dark:focus-within:ring-[#B8FF2C]/20 transition-all duration-150 flex items-end gap-2 ${
              isFullPage ? 'p-2.5 pl-4' : 'p-2 pl-3.5'
            }"
          >
            <label for="assistant-input" class="sr-only">Ask NutriSense AI Copilot</label>
            <textarea
              id="assistant-input"
              rows="1"
              placeholder="Ask in বাংলা, Banglish, or English — portions, logs, or nutrition..."
              ${ui.chatTyping ? 'disabled' : ''}
              class="flex-1 min-w-0 min-h-[40px] bg-transparent border-0 py-2 ${
                isFullPage ? 'text-sm sm:text-[15px]' : 'text-xs sm:text-[13.5px]'
              } leading-snug text-zinc-900 dark:text-white placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none resize-none max-h-[112px] overflow-y-auto scanner-thin-scroll disabled:opacity-60"
            >${escapeHtml(chatInputDraft)}</textarea>
            <button
              type="submit"
              id="assistant-send-btn"
              aria-label="Send message"
              title="Send message (Enter)"
              ${ui.chatTyping || !hasDraft ? 'disabled' : ''}
              class="${
                isFullPage ? 'w-10 h-10' : 'w-9 h-9'
              } rounded-xl bg-[#B8FF2C] hover:bg-[#A8E51B] disabled:bg-zinc-200 dark:disabled:bg-white/[0.08] disabled:text-zinc-400 dark:disabled:text-zinc-500 text-zinc-950 flex items-center justify-center shrink-0 transition-all duration-150 cursor-pointer disabled:cursor-not-allowed shadow-sm disabled:shadow-none"
            >${icon('send', 'w-4 h-4')}</button>
          </form>

          <p class="${
            isFullPage ? 'block mt-2.5' : 'hidden @[400px]:block mt-2'
          } text-center text-[11px] text-zinc-400 dark:text-zinc-500 leading-tight">
            NutriSense AI syncs live with your profile, meals &amp; hydration · Press Enter to send
          </p>
        </div>
      </div>
    </div>
  `;
}

export function renderRagChatbot(state, ui) {
  const isOpen = Boolean(ui.chatOpen);
  const isFullPage = Boolean(ui.chatFullPage);

  return `
    ${isOpen && isFullPage ? renderAssistantPanelHtml(state, ui) : ''}

    <div class="fixed bottom-[76px] md:bottom-6 right-3 sm:right-4 md:right-6 z-40 flex flex-col items-end gap-3">
      ${isOpen && !isFullPage ? renderAssistantPanelHtml(state, ui) : ''}

      <button
        type="button"
        data-action="toggle-chat"
        aria-label="${isOpen ? 'Minimize AI Copilot' : 'Open AI Copilot'}"
        class="h-11 px-3.5 sm:px-4 rounded-full bg-[#B8F527] hover:bg-[#A8E51B] text-zinc-950 font-semibold text-xs shadow-xl ring-4 ring-zinc-50 dark:ring-[#090A0C] flex items-center gap-2 transition-transform active:scale-95 cursor-pointer"
      >
        ${icon('message', 'w-4 h-4')}
        <span class="hidden sm:inline">NutriSense AI Copilot</span>
      </button>
    </div>
  `;
}

export function bindRagChatbotEvents(root) {
  const ui = store.getUI();
  const isOpen = Boolean(ui.chatOpen);
  const isFullPage = Boolean(ui.chatFullPage);

  // Sync background scroll lock cleanly with Full-Page state
  syncChatbotBodyLock(isOpen && isFullPage);

  const panel = root.querySelector('#assistant-panel');

  // Apply persisted/clamped floating dimensions on desktop & tablet
  if (panel && isOpen && !isFullPage) {
    applyFloatingPanelDimensions(panel, ui);
  }

  // Keep floating panel clamped inside viewport if the browser window resizes
  if (!chatViewportResizeBound && typeof window !== 'undefined') {
    chatViewportResizeBound = true;
    window.addEventListener('resize', () => {
      const activePanel = document.getElementById('assistant-panel');
      const currentUI = store.getUI();
      if (!activePanel || !currentUI.chatOpen || currentUI.chatFullPage) return;
      applyFloatingPanelDimensions(activePanel, currentUI);
    });
  }

  // Close Export PDF dropdown cleanly when clicking outside it
  if (!chatPdfMenuClickBound && typeof document !== 'undefined') {
    chatPdfMenuClickBound = true;
    document.addEventListener('click', (e) => {
      const dd = document.getElementById('chat-pdf-dropdown');
      if (!dd || dd.classList.contains('hidden')) return;
      const menuWrap = dd.closest('[data-chat-pdf-menu]');
      if (menuWrap && !menuWrap.contains(e.target)) {
        dd.classList.add('hidden');
        menuWrap
          .querySelector('[data-action="toggle-chat-pdf-menu"]')
          ?.setAttribute('aria-expanded', 'false');
      }
    });
  }

  const toggleFullPageMode = () => {
    const latest = store.getUI();
    const nextFullPage = !latest.chatFullPage;
    syncChatbotBodyLock(Boolean(latest.chatOpen) && nextFullPage);
    store.setUI({
      chatFullPage: nextFullPage,
      chatExpanded: nextFullPage,
    });
  };

  root.querySelector('[data-action="toggle-chat"]')?.addEventListener('click', () => {
    const latest = store.getUI();
    const nextOpen = !latest.chatOpen;
    if (!nextOpen) {
      syncChatbotBodyLock(false);
    }
    store.setUI({
      chatOpen: nextOpen,
      chatFullPage: nextOpen ? Boolean(latest.chatFullPage) : false,
    });
  });

  root.querySelector('[data-action="close-chat"]')?.addEventListener('click', () => {
    syncChatbotBodyLock(false);
    store.setUI({
      chatOpen: false,
      chatFullPage: false,
      chatExpanded: false,
    });
  });

  root.querySelector('[data-action="toggle-chat-expand"]')?.addEventListener('click', () => {
    toggleFullPageMode();
  });

  // Export PDF Dropdown Toggle
  const pdfToggleBtn = root.querySelector('[data-action="toggle-chat-pdf-menu"]');
  const pdfDropdown = root.querySelector('#chat-pdf-dropdown');
  pdfToggleBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!pdfDropdown) return;
    const willOpen = pdfDropdown.classList.contains('hidden');
    pdfDropdown.classList.toggle('hidden', !willOpen);
    pdfToggleBtn.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
  });

  // Double-click anywhere on the chatbot panel (guarded against interactive controls) toggles Full-Page mode
  if (panel) {
    panel.addEventListener('dblclick', (e) => {
      if (shouldIgnoreChatbotDoubleClick(e.target)) return;
      e.preventDefault();
      window.getSelection?.()?.removeAllRanges?.();
      toggleFullPageMode();
    });

    // Touch double-tap fallback for mobile devices that suppress dblclick
    let lastTapTime = 0;
    let lastTapX = 0;
    let lastTapY = 0;
    panel.addEventListener(
      'touchend',
      (e) => {
        if (e.changedTouches.length !== 1) return;
        if (shouldIgnoreChatbotDoubleClick(e.target)) return;
        const touch = e.changedTouches[0];
        const now = Date.now();
        const dist = Math.hypot(touch.clientX - lastTapX, touch.clientY - lastTapY);
        if (now - lastTapTime > 40 && now - lastTapTime < 300 && dist < 32) {
          lastTapTime = 0;
          e.preventDefault();
          toggleFullPageMode();
        } else {
          lastTapTime = now;
          lastTapX = touch.clientX;
          lastTapY = touch.clientY;
        }
      },
      { passive: false }
    );
  }

  // Smooth Pointer Drag-to-Resize (Left Edge, Top Edge, Top-Left Corner) in Floating mode
  if (panel && isOpen && !isFullPage) {
    panel.querySelectorAll('[data-resize-handle]').forEach((handle) => {
      handle.addEventListener('pointerdown', (e) => {
        if (window.innerWidth < CHAT_DESKTOP_BREAKPOINT) return;
        if (e.button !== 0 && e.pointerType === 'mouse') return;

        e.preventDefault();
        e.stopPropagation();

        const edge = handle.getAttribute('data-resize-handle');
        const rect = panel.getBoundingClientRect();
        const startX = e.clientX;
        const startY = e.clientY;
        const startWidth = rect.width;
        const startHeight = rect.height;

        let latestSize = {
          width: Math.round(startWidth),
          height: Math.round(startHeight),
        };

        const cursorMap = {
          left: 'ew-resize',
          top: 'ns-resize',
          'top-left': 'nwse-resize',
        };

        const prevUserSelect = document.body.style.userSelect;
        const prevCursor = document.documentElement.style.cursor;

        document.body.style.userSelect = 'none';
        document.documentElement.style.cursor = cursorMap[edge] || 'nwse-resize';
        panel.classList.add('transition-none');
        panel.setAttribute('data-resizing', 'true');

        try {
          handle.setPointerCapture?.(e.pointerId);
        } catch {
          // Ignore pointer capture errors on synthetic events
        }

        const onPointerMove = (moveEvent) => {
          latestSize = computeResizedChatbotSize({
            edge,
            startX,
            startY,
            currentX: moveEvent.clientX,
            currentY: moveEvent.clientY,
            startWidth,
            startHeight,
            viewportWidth: window.innerWidth,
            viewportHeight: window.innerHeight,
          });
          panel.style.width = `${latestSize.width}px`;
          panel.style.height = `${latestSize.height}px`;
          panel.setAttribute('data-chat-width', String(latestSize.width));
          panel.setAttribute('data-chat-height', String(latestSize.height));
        };

        const finishResize = (endEvent) => {
          window.removeEventListener('pointermove', onPointerMove);
          window.removeEventListener('pointerup', finishResize);
          window.removeEventListener('pointercancel', finishResize);

          try {
            if (endEvent?.pointerId != null) {
              handle.releasePointerCapture?.(endEvent.pointerId);
            }
          } catch {
            // Ignore release errors
          }

          document.body.style.userSelect = prevUserSelect;
          document.documentElement.style.cursor = prevCursor;
          panel.classList.remove('transition-none');
          panel.removeAttribute('data-resizing');

          // Persist exact preferred dimensions in UI state & localStorage
          store.getUI().chatSize = latestSize;
          saveChatbotSize(latestSize);
        };

        window.addEventListener('pointermove', onPointerMove);
        window.addEventListener('pointerup', finishResize);
        window.addEventListener('pointercancel', finishResize);
      });
    });
  }

  root.querySelector('[data-action="clear-chat"]')?.addEventListener('click', () => {
    chatInputDraft = '';
    store.clearChatHistory();
    showToast('Chat conversation reset');
  });

  // Export PDF triggers (both inside Header Dropdown and inside AI message cards)
  root.querySelectorAll('[data-chat-pdf]').forEach((btn) =>
    btn.addEventListener('click', () => {
      if (pdfDropdown) {
        pdfDropdown.classList.add('hidden');
        pdfToggleBtn?.setAttribute('aria-expanded', 'false');
      }
      const reportType = btn.getAttribute('data-chat-pdf') || 'full_report';
      const res = exportNutriSensePDF(reportType, store.getState());
      if (res.ok) {
        showToast(`Preparing PDF: ${res.title}`);
      } else {
        showToast(res.error || 'PDF export failed', 'error');
      }
    })
  );

  // Welcome Hub 2x2 Prompt Cards
  root.querySelectorAll('[data-quick-reply]').forEach((btn) =>
    btn.addEventListener('click', () => {
      if (store.getUI().chatTyping) return;
      const prompt = btn.getAttribute('data-quick-reply');
      if (prompt) {
        store.sendChatMessage(prompt);
      }
    })
  );

  // Discreet Copy Button under each AI response
  const visibleMessages = getVisibleConversationMessages(store.getState().chatHistory);
  root.querySelectorAll('[data-copy-msg]').forEach((btn) =>
    btn.addEventListener('click', async () => {
      const idx = Number(btn.getAttribute('data-copy-msg'));
      const msg = visibleMessages[idx];
      if (!msg?.text) return;
      const ok = await copyTextToClipboard(msg.text);
      if (ok) {
        const label = btn.querySelector('[data-copy-label]');
        if (label) {
          label.textContent = '✓ Copied';
          setTimeout(() => {
            if (label.isConnected) label.textContent = 'Copy';
          }, 1800);
        }
        showToast('Response copied to clipboard');
      }
    })
  );

  // Multi-line Auto-Expanding Floating Pill Composer
  const input = root.querySelector('#assistant-input');
  const sendBtn = root.querySelector('#assistant-send-btn');
  const form = root.querySelector('#assistant-form');

  const syncSendButtonState = () => {
    if (!sendBtn || !input) return;
    const isDisabled = Boolean(store.getUI().chatTyping) || !String(input.value || '').trim();
    sendBtn.disabled = isDisabled;
  };

  if (input) {
    autoResizeTextarea(input);
    syncSendButtonState();

    input.addEventListener('input', (e) => {
      chatInputDraft = e.target.value;
      autoResizeTextarea(input);
      syncSendButtonState();
    });

    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        if (store.getUI().chatTyping) return;
        const text = String(input.value || '').trim();
        if (text) {
          chatInputDraft = '';
          store.sendChatMessage(text);
        }
      }
    });
  }

  form?.addEventListener('submit', (e) => {
    e.preventDefault();
    if (store.getUI().chatTyping) return;
    const text = String(input?.value || '').trim();
    if (text) {
      chatInputDraft = '';
      store.sendChatMessage(text);
    }
  });

  const scrollBody = root.querySelector('#chat-scroll-body');
  if (scrollBody && !isChatbotWelcomeState(store.getState().chatHistory)) {
    scrollBody.scrollTop = scrollBody.scrollHeight;
  }
}
