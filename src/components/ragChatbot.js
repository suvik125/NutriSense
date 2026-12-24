// src/components/ragChatbot.js
// Competition-Ready Agentic RAG Chatbot UI with System Control chips, PDF download cards,
// RAG citations, free pointer drag-to-resize, and double-click Full-Page mode.

import { icon } from './icons.js';
import { store } from '../state/store.js';
import { ASSISTANT_QUICK_REPLIES } from '../services/ragChatbotService.js';
import { exportNutriSensePDF } from '../services/pdfExportService.js';
import { showToast } from './toast.js';
import {
  CHAT_DEFAULT_HEIGHT,
  CHAT_DEFAULT_WIDTH,
  CHAT_DESKTOP_BREAKPOINT,
  clampChatbotSize,
  computeResizedChatbotSize,
  loadSavedChatbotSize,
  saveChatbotSize,
  shouldIgnoreChatbotDoubleClick,
} from '../utils/chatbotLayout.js';

// Preserve user's unsent text across full-app re-renders (e.g. 30s reminder timer)
let chatInputDraft = '';

// Track body scroll lock cleanly for Full-Page chatbot mode
let chatBodyScrollLocked = false;
let chatPreviousBodyOverflow = '';

// Register viewport re-clamp listener once
let chatViewportResizeBound = false;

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

/**
 * Safe lightweight Markdown renderer (bold, italic, inline code, bullets, line breaks)
 */
function formatChatMarkdown(rawText) {
  const escaped = escapeHtml(rawText || '');
  const lines = escaped.split('\n');
  const htmlParts = [];
  let inList = false;

  const formatInline = (str) =>
    str
      .replace(/\*\*(.+?)\*\*/g, '<strong class="font-semibold text-zinc-950 dark:text-white">$1</strong>')
      .replace(/_(.+?)_/g, '<em class="opacity-80">$1</em>')
      .replace(/`([^`]+)`/g, '<code class="px-1 py-0.5 rounded bg-black/10 dark:bg-white/10 font-mono text-[0.85em]">$1</code>');

  lines.forEach((line) => {
    const trimmed = line.trim();
    if (/^[-*•]\s+/.test(trimmed)) {
      if (!inList) {
        htmlParts.push('<ul class="list-disc pl-4 my-1.5 space-y-1">');
        inList = true;
      }
      htmlParts.push(`<li>${formatInline(trimmed.replace(/^[-*•]\s+/, ''))}</li>`);
    } else {
      if (inList) {
        htmlParts.push('</ul>');
        inList = false;
      }
      if (trimmed === '') {
        htmlParts.push('<div class="h-1.5"></div>');
      } else {
        htmlParts.push(`<p class="leading-relaxed">${formatInline(trimmed)}</p>`);
      }
    }
  });

  if (inList) htmlParts.push('</ul>');
  return htmlParts.join('');
}

function renderMessageExtras(msg, isFullPage = false) {
  const meta = msg?.meta;
  if (!meta || msg.role !== 'assistant') return '';

  const actionsHtml =
    Array.isArray(meta.actionsExecuted) && meta.actionsExecuted.length > 0
      ? `
        <div class="mt-2 pt-2 border-t border-zinc-200/70 dark:border-zinc-700/60 flex flex-wrap gap-1.5">
          ${meta.actionsExecuted
            .map(
              (act) => `
              <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#B8F527]/20 text-[#4d6b05] dark:text-[#B8F527] ${isFullPage ? 'text-xs' : 'text-[10px]'} font-semibold">
                <span>⚡</span>
                <span>${escapeHtml(act)}</span>
              </span>
            `
            )
            .join('')}
        </div>
      `
      : '';

  const pdfHtml = meta.pdfAction
    ? `
      <div class="mt-2.5 p-2.5 rounded-xl bg-white dark:bg-[#14161A] border border-[#B8F527]/50 flex items-center justify-between gap-2">
        <div class="min-w-0">
          <p class="${isFullPage ? 'text-xs sm:text-sm' : 'text-[11px]'} font-bold text-zinc-900 dark:text-white truncate">${escapeHtml(meta.pdfAction.title)}</p>
          <p class="${isFullPage ? 'text-xs' : 'text-[10px]'} text-zinc-500 dark:text-zinc-400">Ready to save or print (A4 PDF)</p>
        </div>
        <button
          type="button"
          data-chat-pdf="${escapeHtml(meta.pdfAction.reportType)}"
          class="px-2.5 py-1.5 rounded-lg bg-[#B8F527] hover:bg-[#A8E51B] text-zinc-950 ${isFullPage ? 'text-xs' : 'text-[10px]'} font-bold whitespace-nowrap shrink-0 transition-colors cursor-pointer"
        >Download PDF</button>
      </div>
    `
    : '';

  const sourcesHtml =
    Array.isArray(meta.sources) && meta.sources.length > 0
      ? `
        <details class="mt-2 pt-1.5 border-t border-zinc-200/60 dark:border-zinc-700/50 ${isFullPage ? 'text-xs' : 'text-[10px]'} text-zinc-500 dark:text-zinc-400">
          <summary class="cursor-pointer select-none font-medium hover:text-zinc-800 dark:hover:text-zinc-200">
            RAG Sources (${meta.sources.length} chunks · ${escapeHtml(meta.mode || 'rag')})
          </summary>
          <div class="mt-1.5 flex flex-wrap gap-1">
            ${meta.sources
              .map(
                (s) => `
                <span class="px-1.5 py-0.5 rounded bg-zinc-200/70 dark:bg-[#272B33] text-zinc-700 dark:text-zinc-300 ${isFullPage ? 'text-[11px]' : 'text-[9.5px]'}" title="${escapeHtml(s.category)}">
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

function renderAssistantPanelHtml(state, ui) {
  const isFullPage = Boolean(ui.chatFullPage);
  const bubbleTextClass = isFullPage
    ? 'text-[15px] sm:text-base px-4 py-3 sm:px-5 sm:py-3.5 max-w-[86%] sm:max-w-[78%]'
    : 'text-xs sm:text-[13px] px-3.5 py-2.5 max-w-[88%]';
  const timeTextClass = isFullPage ? 'mt-1.5 text-[11px] text-zinc-400 px-1' : 'mt-1 text-[10px] text-zinc-400 px-1';

  const chatMessages = (state.chatHistory || [])
    .map((msg) => {
      const isUser = msg.role === 'user';
      return `
        <div class="flex flex-col ${isUser ? 'items-end' : 'items-start'}">
          <div class="${bubbleTextClass} rounded-2xl ${
            isUser
              ? 'bg-[#B8F527] text-zinc-950 font-medium rounded-br-sm'
              : 'bg-zinc-100 dark:bg-[#1E2127] text-zinc-800 dark:text-zinc-200 rounded-bl-sm border border-zinc-200/70 dark:border-[#2B2F39]'
          }">
            ${isUser ? `<p class="leading-relaxed">${escapeHtml(msg.text)}</p>` : formatChatMarkdown(msg.text)}
            ${renderMessageExtras(msg, isFullPage)}
          </div>
          <span class="${timeTextClass}">${escapeHtml(msg.timeLabel || '')}</span>
        </div>
      `;
    })
    .join('');

  const typingHtml = ui.chatTyping
    ? `
      <div class="flex items-start">
        <div class="${isFullPage ? 'px-4 py-3 text-sm' : 'px-3.5 py-2.5 text-xs'} rounded-2xl bg-zinc-100 dark:bg-[#1E2127] border border-zinc-200/70 dark:border-[#2B2F39] text-zinc-500 dark:text-zinc-400 flex items-center gap-2">
          <span>Retrieving RAG context &amp; running tools</span>
          <span class="inline-flex gap-1">
            <span class="w-1.5 h-1.5 rounded-full bg-[#B8F527] animate-bounce"></span>
            <span class="w-1.5 h-1.5 rounded-full bg-[#B8F527] animate-bounce [animation-delay:120ms]"></span>
            <span class="w-1.5 h-1.5 rounded-full bg-[#B8F527] animate-bounce [animation-delay:240ms]"></span>
          </span>
        </div>
      </div>
    `
    : '';

  const panelOuterClass = isFullPage
    ? 'fixed inset-0 z-[9999] w-screen h-[100dvh] rounded-none bg-white dark:bg-[#0E1014] flex flex-col overflow-hidden touch-manipulation'
    : 'relative w-[calc(100vw-24px)] max-w-[calc(100vw-24px)] md:max-w-[calc(100vw-32px)] h-[min(74vh,560px)] max-h-[calc(100vh-96px)] rounded-3xl bg-white dark:bg-[#14161A] border border-zinc-200 dark:border-[#282B33] shadow-2xl flex flex-col overflow-hidden touch-manipulation transition-[border-radius,box-shadow] duration-150';

  const bandContainerClass = isFullPage ? 'max-w-4xl w-full mx-auto' : 'w-full';

  return `
    <div
      id="assistant-panel"
      data-chat-mode="${isFullPage ? 'fullpage' : 'floating'}"
      class="${panelOuterClass}"
      role="dialog"
      aria-modal="${isFullPage ? 'true' : 'false'}"
      aria-label="NutriSense RAG AI Copilot"
    >
      ${isFullPage ? '' : renderResizeHandles()}

      <!-- Header (Double-click anywhere on header or empty space to toggle Full-Page mode) -->
      <div
        class="shrink-0 bg-zinc-50 dark:bg-[#191C22] border-b border-zinc-200 dark:border-[#262932] ${
          isFullPage ? 'px-4 sm:px-6 py-3.5' : 'pl-4 md:pl-5 pr-3.5 py-3'
        }"
        title="${isFullPage ? 'Double-click to return to previous window size' : 'Double-click to expand to full page'}"
      >
        <div class="${bandContainerClass} flex items-start sm:items-center justify-between gap-2">
          <div class="min-w-0 flex-1">
            <div class="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
              <h3 class="font-display ${isFullPage ? 'text-base sm:text-lg' : 'text-[13.5px] sm:text-sm'} font-bold text-zinc-950 dark:text-white leading-tight max-w-full truncate">
                NutriSense AI Copilot
              </h3>
              <span class="px-1.5 py-0.5 rounded-md bg-[#B8F527]/20 text-[#4d6b05] dark:text-[#B8F527] ${isFullPage ? 'text-[10.5px]' : 'text-[9px] sm:text-[9.5px]'} font-bold uppercase tracking-wider whitespace-nowrap shrink-0">
                Groq RAG + Control
              </span>
            </div>
            <p class="${isFullPage ? 'text-xs sm:text-[13px]' : 'text-[11px]'} text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
              Ask in বাংলা, Banglish, or English · Portions, App Control &amp; PDFs
            </p>
          </div>

          <div class="flex items-center gap-1 sm:gap-1.5 shrink-0">
            <button
              type="button"
              data-action="toggle-chat-expand"
              aria-pressed="${isFullPage ? 'true' : 'false'}"
              title="${isFullPage ? 'Return to previous size (or double-click)' : 'Expand to full page (or double-click)'}"
              class="px-2 sm:px-2.5 h-8 rounded-lg bg-zinc-200/70 dark:bg-[#242830] hover:bg-zinc-200 dark:hover:bg-[#2D323D] text-[10.5px] sm:text-[11px] font-semibold text-zinc-700 dark:text-zinc-200 hover:text-zinc-950 dark:hover:text-white inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
            >
              ${icon(isFullPage ? 'minimize' : 'expand', 'w-3 h-3 shrink-0')}
              <span>${isFullPage ? 'Minimize' : 'Expand'}</span>
            </button>
            <button
              type="button"
              data-action="clear-chat"
              title="Clear chat history"
              class="px-2 sm:px-2.5 h-8 rounded-lg bg-zinc-200/70 dark:bg-[#242830] hover:bg-zinc-200 dark:hover:bg-[#2D323D] text-[10.5px] sm:text-[11px] font-semibold text-zinc-700 dark:text-zinc-200 hover:text-rose-500 transition-colors cursor-pointer whitespace-nowrap"
            >Reset</button>
            <button
              type="button"
              data-action="close-chat"
              aria-label="Close AI Copilot"
              title="Close AI Copilot"
              class="w-8 h-8 rounded-full flex items-center justify-center bg-zinc-200/70 dark:bg-[#242830] hover:bg-zinc-200 dark:hover:bg-[#2D323D] text-zinc-600 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white transition-colors cursor-pointer shrink-0"
            >${icon('x', 'w-4 h-4')}</button>
          </div>
        </div>
      </div>

      <!-- Instant PDF Export Bar -->
      <div class="shrink-0 bg-zinc-100/70 dark:bg-[#16191F] border-b border-zinc-200 dark:border-[#23262E] ${isFullPage ? 'px-4 sm:px-6 py-2.5' : 'px-3.5 py-2'}">
        <div class="${bandContainerClass} flex items-center gap-1.5 overflow-x-auto scanner-thin-scroll">
          <span class="${isFullPage ? 'text-xs' : 'text-[10px]'} font-semibold text-zinc-500 dark:text-zinc-400 shrink-0 mr-1">Export PDF:</span>
          <button
            type="button"
            data-chat-pdf="meal_plan"
            class="px-2.5 py-1 rounded-lg bg-white dark:bg-[#20242C] border border-zinc-200 dark:border-[#2E333E] hover:border-[#B8F527] ${isFullPage ? 'text-xs' : 'text-[10.5px]'} font-semibold text-zinc-800 dark:text-zinc-200 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
          >📄 Meal Plan</button>
          <button
            type="button"
            data-chat-pdf="food_logs"
            class="px-2.5 py-1 rounded-lg bg-white dark:bg-[#20242C] border border-zinc-200 dark:border-[#2E333E] hover:border-[#B8F527] ${isFullPage ? 'text-xs' : 'text-[10.5px]'} font-semibold text-zinc-800 dark:text-zinc-200 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
          >📄 Food Logs</button>
          <button
            type="button"
            data-chat-pdf="full_report"
            class="px-2.5 py-1 rounded-lg bg-[#B8F527]/15 border border-[#B8F527]/40 hover:bg-[#B8F527]/25 ${isFullPage ? 'text-xs' : 'text-[10.5px]'} font-semibold text-zinc-900 dark:text-[#B8F527] whitespace-nowrap shrink-0 transition-colors cursor-pointer"
          >📄 Full Report</button>
        </div>
      </div>

      <!-- Messages (Flexible Scroll Area that adapts smoothly to any dragged height or Full-Page mode) -->
      <div id="chat-scroll-body" class="flex-1 min-h-0 overflow-y-auto scanner-thin-scroll ${isFullPage ? 'px-4 sm:px-6 py-6' : 'p-4'}">
        <div class="${bandContainerClass} ${isFullPage ? 'space-y-4' : 'space-y-3'}">
          ${chatMessages}
          ${typingHtml}
        </div>
      </div>

      <!-- Quick Prompts -->
      <div class="shrink-0 border-t border-zinc-200 dark:border-[#23262E] bg-white/90 dark:bg-[#121419]/90 ${isFullPage ? 'px-4 sm:px-6 py-2.5' : 'px-3.5 py-2'}">
        <div class="${bandContainerClass} flex gap-1.5 overflow-x-auto scanner-thin-scroll">
          ${ASSISTANT_QUICK_REPLIES.map(
            (q) => `
            <button
              type="button"
              data-quick-reply="${escapeHtml(q)}"
              class="px-2.5 py-1.5 rounded-lg bg-zinc-100 dark:bg-[#1D2026] hover:bg-zinc-200 dark:hover:bg-[#262A32] ${isFullPage ? 'text-xs sm:text-[13px] px-3' : 'text-[11px]'} font-medium text-zinc-700 dark:text-zinc-300 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
            >${escapeHtml(q)}</button>
          `
          ).join('')}
        </div>
      </div>

      <!-- Input Form -->
      <div class="shrink-0 border-t border-zinc-200 dark:border-[#23262E] bg-white dark:bg-[#14161A] ${isFullPage ? 'px-4 sm:px-6 py-3.5 sm:py-4' : 'p-3'}">
        <form id="assistant-form" class="${bandContainerClass} flex items-center gap-2">
          <label for="assistant-input" class="sr-only">Ask NutriSense AI Copilot</label>
          <input
            id="assistant-input"
            type="text"
            value="${escapeHtml(chatInputDraft)}"
            placeholder="বাংলা, Banglish, or English — ask nutrition, portions, or commands..."
            ${ui.chatTyping ? 'disabled' : ''}
            class="flex-1 min-w-0 ${isFullPage ? 'px-4 py-3 text-sm sm:text-[15px]' : 'px-3.5 py-2 text-xs sm:text-[13px]'} rounded-xl bg-zinc-100 dark:bg-[#1C1F25] border border-zinc-200 dark:border-[#2B2E36] text-zinc-900 dark:text-white focus:outline-none focus:border-[#B8F527] disabled:opacity-60"
          />
          <button
            type="submit"
            aria-label="Send message"
            ${ui.chatTyping ? 'disabled' : ''}
            class="${isFullPage ? 'w-11 h-11' : 'w-9 h-9'} rounded-xl bg-[#B8F527] hover:bg-[#A8E51B] disabled:opacity-50 text-zinc-950 flex items-center justify-center shrink-0 transition-colors cursor-pointer"
          >${icon('send', isFullPage ? 'w-4.5 h-4.5' : 'w-4 h-4')}</button>
        </form>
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

  root.querySelectorAll('[data-chat-pdf]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const reportType = btn.getAttribute('data-chat-pdf') || 'full_report';
      const res = exportNutriSensePDF(reportType, store.getState());
      if (res.ok) {
        showToast(`Preparing PDF: ${res.title}`);
      } else {
        showToast(res.error || 'PDF export failed', 'error');
      }
    })
  );

  root.querySelectorAll('[data-quick-reply]').forEach((btn) =>
    btn.addEventListener('click', () => {
      if (store.getUI().chatTyping) return;
      store.sendChatMessage(btn.getAttribute('data-quick-reply'));
    })
  );

  const input = root.querySelector('#assistant-input');
  input?.addEventListener('input', (e) => {
    chatInputDraft = e.target.value;
  });

  root.querySelector('#assistant-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    if (store.getUI().chatTyping) return;
    const text = (input?.value || '').trim();
    if (text) {
      chatInputDraft = '';
      store.sendChatMessage(text);
    }
  });

  const scrollBody = root.querySelector('#chat-scroll-body');
  if (scrollBody) {
    scrollBody.scrollTop = scrollBody.scrollHeight;
  }
}
