// src/components/ragChatbot.js
// Flagship NutriSense AI Copilot UI:
// - Exact custom circular NutriSense logo emblem with seamless Neon Lime + Electric Cyan glow
// - Full-Screen ONLY ChatGPT-style Auto-Open Left History Sidebar & Collapsible Mini Icon Rail
//   (completely hidden in floating window mode for an ultra-clean compact surface)
// - Pinned & Recent (Today / Yesterday / Previous 7 Days / Older) sections with live search, pin, rename & delete
// - 1-line glassmorphic header with Export PDF dropdown
// - Center-stage AI Welcome Hub with ambient glow & 2x2 color-coded prompt cards
// - Refined conversation thread with custom circular logo avatars, Copy button & action pills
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
  emitWinterModeChange,
  getChatbotWelcomeGreeting,
  getVisibleConversationMessages,
  isChatbotWelcomeState,
  loadSavedChatbotSize,
  loadWinterModePref,
  saveChatbotSize,
  shouldIgnoreChatbotDoubleClick,
  WINTER_MODE_EVENT_NAME,
} from '../utils/chatbotLayout.js';
import {
  SNOWMAN_HINTS,
  WinterSnowmanGameController,
} from '../utils/snowmanGame.js';
import {
  filterChatSessions,
  groupChatSessionsByDate,
  splitPinnedAndRecentSessions,
} from '../utils/chatSessions.js';
import { openVoiceAgent } from './voiceAgentOverlay.js';
import { formatVoiceTimer, loadVoicePrefs } from '../utils/voiceSpeech.js';
import {
  advanceTurnId,
  createTurnAbortController,
  getActiveTurnId,
  isMicrophoneSupported,
  setInlineCaptureActive,
  startMicrophoneRecording,
  transcribeAudioBlob,
  unlockAudioPlayback,
} from '../services/voiceAudioEngine.js';

const CHAT_SIDEBAR_DESKTOP_BREAKPOINT = 768;
const CUSTOM_COPILOT_LOGO_SRC =
  '/assets/aistudio/nutrisense-copilot-logo-cropped.png';

// Dedicated 60fps canvas controller for downward winter snowfall + interactive Roll·Stack·Throw Snowman Game
// Strictly stopped & cleared (0% CPU/GPU) whenever Winter Mode is OFF or chatbot is closed.
const winterSnowmanController = new WinterSnowmanGameController();
let winterFadeOutTimer = null;
let winterHintTimer = null;
let winterInitialHintShownThisSession = false;
let activeWinterHintText = '';
let activeWinterHintExpiresAt = 0;

function getWinterToggleButtonClasses(isWinterMode) {
  const base =
    'h-8 w-8 rounded-full flex items-center justify-center transition-all duration-200 cursor-pointer shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-300/60';
  if (isWinterMode) {
    return `${base} bg-sky-100 text-sky-600 border border-sky-300/60 hover:bg-sky-200/75 dark:bg-sky-400/15 dark:text-sky-200 dark:border-sky-300/30 dark:hover:bg-sky-400/25 dark:shadow-[0_0_10px_rgba(186,230,253,0.22)]`;
  }
  return `${base} bg-transparent text-slate-400 hover:text-slate-700 hover:bg-slate-100 border border-transparent dark:text-slate-400 dark:hover:text-slate-200 dark:hover:bg-white/5`;
}

function getLiveWinterHintText() {
  if (!activeWinterHintText || Date.now() >= activeWinterHintExpiresAt) {
    activeWinterHintText = '';
    activeWinterHintExpiresAt = 0;
    return '';
  }
  return activeWinterHintText;
}

function clearWinterSnowmanHint() {
  if (winterHintTimer) {
    clearTimeout(winterHintTimer);
    winterHintTimer = null;
  }
  activeWinterHintText = '';
  activeWinterHintExpiresAt = 0;
  if (typeof document === 'undefined') return;
  const hintEl = document.getElementById('winter-snowman-hint');
  const subtitleEl = document.getElementById('ai-composer-subtitle');
  if (hintEl) {
    hintEl.classList.remove('opacity-100');
    hintEl.classList.add('opacity-0');
    hintEl.setAttribute('data-visible', 'false');
    hintEl.textContent = '';
  }
  if (subtitleEl) {
    subtitleEl.classList.remove('opacity-0');
  }
}

function showWinterSnowmanHint(message, durationMs = 2800) {
  if (typeof document === 'undefined' || !message) return;
  activeWinterHintText = message;
  activeWinterHintExpiresAt = Date.now() + durationMs;

  if (winterHintTimer) {
    clearTimeout(winterHintTimer);
    winterHintTimer = null;
  }

  const hintEl = document.getElementById('winter-snowman-hint');
  const subtitleEl = document.getElementById('ai-composer-subtitle');
  if (hintEl) {
    hintEl.textContent = message;
    hintEl.setAttribute('data-visible', 'true');
    hintEl.classList.remove('opacity-0');
    hintEl.classList.add('opacity-100');
  }
  if (subtitleEl) {
    subtitleEl.classList.add('opacity-0');
  }

  winterHintTimer = setTimeout(() => {
    winterHintTimer = null;
    activeWinterHintText = '';
    activeWinterHintExpiresAt = 0;
    const activeHint = document.getElementById('winter-snowman-hint');
    const activeSub = document.getElementById('ai-composer-subtitle');
    if (activeHint) {
      activeHint.classList.remove('opacity-100');
      activeHint.classList.add('opacity-0');
      activeHint.setAttribute('data-visible', 'false');
    }
    if (activeSub) {
      activeSub.classList.remove('opacity-0');
    }
  }, durationMs);
}

function renderWinterSnowHitboxHtml(extraOpacityClass = 'opacity-100') {
  return `
    <div id="winter-snow-hitbox" data-testid="winter-snow-hitbox" class="winter-snow-hitbox-layer ${extraOpacityClass}">
      <div
        id="winter-snow-ledge"
        data-snow-ledge="true"
        data-testid="winter-snow-ledge"
        class="winter-snow-ledge-hitbox"
        title="Drag on the snow to roll a snowball"
        aria-label="Interactive snow cap — drag horizontally to roll a snowball and stack a snowman"
      ></div>
    </div>
  `;
}

function renderWinterCornerFrostHtml(extraOpacityClass = 'opacity-100') {
  return `
    <div id="winter-corner-frost" class="winter-corner-frost pointer-events-none ${extraOpacityClass}" aria-hidden="true">
      <svg class="absolute top-0 left-0 w-16 h-8 text-sky-200/80 dark:text-sky-100/75" viewBox="0 0 64 32" fill="currentColor">
        <circle cx="11" cy="7" r="1.25" opacity="0.65" />
        <circle cx="18" cy="5.5" r="0.9" opacity="0.55" />
        <circle cx="7.5" cy="12" r="0.95" opacity="0.45" />
        <circle cx="25" cy="6.5" r="0.75" opacity="0.4" />
        <circle cx="14" cy="10.5" r="0.65" opacity="0.35" />
        <circle cx="34" cy="5.2" r="0.7" opacity="0.3" />
      </svg>
      <svg class="absolute top-0 right-0 w-16 h-8 text-sky-200/80 dark:text-sky-100/75" viewBox="0 0 64 32" fill="currentColor">
        <circle cx="53" cy="7" r="1.25" opacity="0.65" />
        <circle cx="46" cy="5.5" r="0.9" opacity="0.55" />
        <circle cx="56.5" cy="12" r="0.95" opacity="0.45" />
        <circle cx="39" cy="6.5" r="0.75" opacity="0.4" />
        <circle cx="50" cy="10.5" r="0.65" opacity="0.35" />
        <circle cx="30" cy="5.2" r="0.7" opacity="0.3" />
      </svg>
    </div>
  `;
}

function renderWinterSnowCanvasHtml(extraOpacityClass = 'opacity-100') {
  return `<canvas id="winter-snowfall-canvas" data-testid="winter-snowfall-canvas" class="winter-snowfall-canvas pointer-events-none ${extraOpacityClass}" aria-hidden="true"></canvas>`;
}

// Preserve user's unsent text across full-app re-renders (e.g. 30s reminder timer)
let chatInputDraft = '';

// Isolated inline voice dictation state (survives any background re-render cleanly)
let inlineVoiceState = 'idle'; // 'idle' | 'recording' | 'transcribing'
let inlineVoiceElapsedMs = 0;
let inlineVoiceLevels = new Array(18).fill(0.14);
let inlineVoiceRecorder = null;

function renderInlineDictationBarHtml(isFullPage) {
  const isTranscribing = inlineVoiceState === 'transcribing';
  const barsHtml = inlineVoiceLevels
    .map((lvl, idx) => {
      const pct = Math.max(16, Math.min(100, Math.round(lvl * 100)));
      return `<span data-voice-bar="${idx}" class="voice-inline-wave-bar w-[2.5px] rounded-full bg-[#B8FF2C] dark:bg-[#B8FF2C] opacity-90" style="height:${pct}%"></span>`;
    })
    .join('');

  return `
    <div
      id="assistant-voice-dictation-bar"
      data-voice-control="true"
      data-voice-inline-state="${inlineVoiceState}"
      class="relative z-10 flex-1 min-w-0 min-h-[40px] flex items-center justify-between gap-2 py-0.5"
    >
      <button
        type="button"
        id="assistant-voice-cancel-btn"
        data-voice-control="true"
        aria-label="Cancel voice recording"
        title="Cancel recording"
        class="${
          isFullPage ? 'w-8 h-8' : 'w-7 h-7'
        } rounded-full bg-zinc-200/80 dark:bg-white/[0.08] hover:bg-rose-500/20 text-zinc-700 dark:text-zinc-200 hover:text-rose-500 dark:hover:text-rose-300 flex items-center justify-center shrink-0 transition-colors cursor-pointer"
      >
        <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>
      </button>

      ${
        isTranscribing
          ? `
        <div class="flex-1 min-w-0 flex items-center justify-center gap-2 text-xs font-semibold text-zinc-700 dark:text-zinc-200">
          <span class="w-3.5 h-3.5 rounded-full border-2 border-[#B8FF2C] border-t-transparent animate-spin shrink-0"></span>
          <span class="truncate">Transcribing...</span>
        </div>
      `
          : `
        <div class="flex-1 min-w-0 flex items-center gap-2.5 px-1 overflow-hidden">
          <span class="voice-rec-dot w-2 h-2 rounded-full bg-rose-500 shrink-0"></span>
          <div id="assistant-voice-waveform" class="flex-1 min-w-0 h-6 flex items-center justify-center gap-[3px] overflow-hidden" aria-hidden="true">
            ${barsHtml}
          </div>
          <span id="assistant-voice-timer" class="text-[11px] font-mono font-semibold tabular-nums text-zinc-600 dark:text-zinc-300 shrink-0">${formatVoiceTimer(inlineVoiceElapsedMs)}</span>
        </div>
      `
      }

      <div class="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          id="assistant-voice-insert-btn"
          data-voice-control="true"
          ${isTranscribing ? 'disabled' : ''}
          aria-label="Stop and insert text"
          title="Stop & insert into input"
          class="${
            isFullPage ? 'w-8 h-8' : 'w-7 h-7'
          } rounded-full bg-zinc-200/90 dark:bg-white/[0.1] hover:bg-zinc-300 dark:hover:bg-white/[0.18] text-zinc-800 dark:text-zinc-100 flex items-center justify-center shrink-0 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <svg class="w-3 h-3" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2.5"/></svg>
        </button>
        <button
          type="button"
          id="assistant-voice-send-btn"
          data-voice-control="true"
          ${isTranscribing ? 'disabled' : ''}
          aria-label="Stop, transcribe and send"
          title="Transcribe & send now"
          class="${
            isFullPage ? 'w-9 h-9' : 'w-8 h-8'
          } rounded-full bg-[#B8FF2C] hover:bg-[#A8E51B] text-zinc-950 flex items-center justify-center shrink-0 transition-all cursor-pointer shadow-[0_0_12px_rgba(184,255,44,0.28)] disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12 7-7 7 7"/><path d="M12 19V5"/></svg>
        </button>
      </div>
    </div>
  `;
}

function updateLiveInlineWaveformDom() {
  try {
    const waveWrap = document.getElementById('assistant-voice-waveform');
    if (waveWrap) {
      const bars = waveWrap.querySelectorAll('[data-voice-bar]');
      bars.forEach((bar, idx) => {
        const lvl = inlineVoiceLevels[idx] ?? 0.14;
        const pct = Math.max(16, Math.min(100, Math.round(lvl * 100)));
        bar.style.height = `${pct}%`;
      });
    }
    const timerEl = document.getElementById('assistant-voice-timer');
    if (timerEl) {
      timerEl.textContent = formatVoiceTimer(inlineVoiceElapsedMs);
    }
  } catch {
    // Ignore transient DOM updates
  }
}

function refreshComposerInlineVoiceUi() {
  try {
    const form = document.getElementById('assistant-form');
    if (!form) return;
    const isFullPage = Boolean(store.getUI()?.chatFullPage);
    const input = form.querySelector('#assistant-input');
    const rightCluster = form.querySelector('#assistant-composer-actions');
    const existingBar = form.querySelector('#assistant-voice-dictation-bar');

    if (inlineVoiceState === 'idle') {
      if (existingBar) existingBar.remove();
      if (input) {
        input.classList.remove('hidden');
        input.value = chatInputDraft;
        autoResizeTextarea(input);
      }
      if (rightCluster) {
        rightCluster.classList.remove('hidden');
        const hasDraftNow = Boolean(String(chatInputDraft || '').trim());
        const sendBtn = form.querySelector('#assistant-send-btn');
        const voiceBtn = form.querySelector('#assistant-voice-agent-btn');
        if (sendBtn) {
          sendBtn.classList.toggle('hidden', !hasDraftNow);
          sendBtn.classList.toggle('flex', hasDraftNow);
          sendBtn.disabled = Boolean(store.getUI()?.chatTyping) || !hasDraftNow;
        }
        if (voiceBtn) {
          voiceBtn.classList.toggle('hidden', hasDraftNow);
          voiceBtn.classList.toggle('flex', !hasDraftNow);
        }
      }
      return;
    }

    if (input) input.classList.add('hidden');
    if (rightCluster) rightCluster.classList.add('hidden');
    if (existingBar) existingBar.remove();
    form.insertAdjacentHTML('beforeend', renderInlineDictationBarHtml(isFullPage));
    bindInlineDictationBarEvents(form);
  } catch {
    // Never break composer UI
  }
}

function cancelInlineDictation() {
  try {
    advanceTurnId();
    if (inlineVoiceRecorder) {
      inlineVoiceRecorder.cancel();
      inlineVoiceRecorder = null;
    }
    inlineVoiceState = 'idle';
    inlineVoiceElapsedMs = 0;
    inlineVoiceLevels = new Array(18).fill(0.14);
    setInlineCaptureActive(false);
    refreshComposerInlineVoiceUi();
  } catch {
    inlineVoiceState = 'idle';
    setInlineCaptureActive(false);
  }
}

async function finishInlineDictation({ autoSend = false } = {}) {
  if (inlineVoiceState !== 'recording' || !inlineVoiceRecorder) return;
  const turnId = getActiveTurnId();
  const rec = inlineVoiceRecorder;
  inlineVoiceRecorder = null;
  inlineVoiceState = 'transcribing';
  refreshComposerInlineVoiceUi();

  try {
    const recorded = await rec.stop();
    if (turnId !== getActiveTurnId()) return;

    if (recorded?.cancelled || !recorded?.blob || recorded.durationMs < 300 || recorded.peakRms < 0.0025) {
      inlineVoiceState = 'idle';
      inlineVoiceElapsedMs = 0;
      setInlineCaptureActive(false);
      refreshComposerInlineVoiceUi();
      showToast('No speech detected. Please try speaking a little closer to your mic.', 'error');
      return;
    }

    const prefs = loadVoicePrefs();
    const { controller, release } = createTurnAbortController();
    let sttRes;
    try {
      sttRes = await transcribeAudioBlob(recorded.blob, {
        language: prefs.language || 'auto',
        signal: controller.signal,
      });
    } finally {
      release();
    }

    if (turnId !== getActiveTurnId()) return;

    const transcript = String(sttRes?.text || '').trim();
    inlineVoiceState = 'idle';
    inlineVoiceElapsedMs = 0;
    setInlineCaptureActive(false);

    if (!transcript) {
      refreshComposerInlineVoiceUi();
      const emptyMsg = sttRes?.filtered
        ? 'Background noise filtered — please speak a little closer to your mic.'
        : 'Could not detect clear words. Please try again.';
      showToast(emptyMsg, 'error');
      return;
    }

    const combined = chatInputDraft.trim()
      ? `${chatInputDraft.trim()} ${transcript}`
      : transcript;

    if (autoSend && !store.getUI()?.chatTyping) {
      chatInputDraft = '';
      refreshComposerInlineVoiceUi();
      store.sendChatMessage(combined);
    } else {
      chatInputDraft = combined;
      refreshComposerInlineVoiceUi();
      const inputEl = document.getElementById('assistant-input');
      if (inputEl) {
        inputEl.focus();
        try {
          inputEl.setSelectionRange(combined.length, combined.length);
        } catch {
          // ignore
        }
      }
    }
  } catch (err) {
    if (err?.name === 'AbortError' || turnId !== getActiveTurnId()) return;
    inlineVoiceState = 'idle';
    inlineVoiceElapsedMs = 0;
    setInlineCaptureActive(false);
    refreshComposerInlineVoiceUi();
    showToast(String(err?.message || 'Voice transcription failed. Please type instead.'), 'error');
  }
}

async function startInlineDictation() {
  try {
    if (store.getUI()?.chatTyping || inlineVoiceState !== 'idle') return;
    unlockAudioPlayback();
    if (!isMicrophoneSupported()) {
      showToast('Microphone dictation is not supported in this browser.', 'error');
      return;
    }
    // Blur textarea so mobile virtual keyboard stays out of the way during recording
    const inputEl = document.getElementById('assistant-input');
    inputEl?.blur?.();

    const turnId = advanceTurnId();
    inlineVoiceElapsedMs = 0;
    inlineVoiceLevels = new Array(18).fill(0.14);
    inlineVoiceState = 'recording';
    setInlineCaptureActive(true);
    refreshComposerInlineVoiceUi();

    inlineVoiceRecorder = await startMicrophoneRecording({
      vadEnabled: false,
      onLevel: (level) => {
        if (turnId !== getActiveTurnId() || inlineVoiceState !== 'recording') return;
        inlineVoiceLevels = [...inlineVoiceLevels.slice(1), Math.max(0.14, level)];
        updateLiveInlineWaveformDom();
      },
      onTick: (elapsedMs) => {
        if (turnId !== getActiveTurnId() || inlineVoiceState !== 'recording') return;
        inlineVoiceElapsedMs = elapsedMs;
      },
      onAutoStop: () => {
        if (turnId === getActiveTurnId() && inlineVoiceState === 'recording') {
          finishInlineDictation({ autoSend: false });
        }
      },
    });
  } catch (err) {
    inlineVoiceRecorder = null;
    inlineVoiceState = 'idle';
    inlineVoiceElapsedMs = 0;
    setInlineCaptureActive(false);
    refreshComposerInlineVoiceUi();
    showToast(String(err?.message || 'Could not start microphone.'), 'error');
  }
}

function bindInlineDictationBarEvents(scopeRoot) {
  if (!scopeRoot) return;
  scopeRoot.querySelector('#assistant-voice-cancel-btn')?.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    cancelInlineDictation();
  });
  scopeRoot.querySelector('#assistant-voice-insert-btn')?.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    finishInlineDictation({ autoSend: false });
  });
  scopeRoot.querySelector('#assistant-voice-send-btn')?.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    finishInlineDictation({ autoSend: true });
  });
}

// Track body scroll lock cleanly for Full-Page chatbot mode
let chatBodyScrollLocked = false;
let chatPreviousBodyOverflow = '';

// Guard global listeners once
let chatViewportResizeBound = false;
let chatPdfMenuClickBound = false;
let chatWinterSyncBound = false;
let chatSectionFocusTimer = null;

function applyChatbotWinterModeState(nextWinter) {
  if (typeof document === 'undefined') return;
  if (winterFadeOutTimer) {
    clearTimeout(winterFadeOutTimer);
    winterFadeOutTimer = null;
  }

  const composerShell = document.getElementById('ai-composer-shell');
  const winterToggleBtn = document.getElementById('assistant-winter-toggle');
  const form = document.getElementById('assistant-form');

  if (winterToggleBtn) {
    winterToggleBtn.setAttribute('aria-pressed', nextWinter ? 'true' : 'false');
    winterToggleBtn.setAttribute(
      'title',
      nextWinter ? 'Winter Snow & Game: ON' : 'Winter Snow & Game: OFF'
    );
    winterToggleBtn.className = getWinterToggleButtonClasses(nextWinter);
  }

  if (!composerShell) {
    if (!nextWinter) {
      winterSnowmanController.stop({ keepEngineState: false });
      clearWinterSnowmanHint();
    }
    return;
  }

  composerShell.setAttribute('data-winter-mode', nextWinter ? 'true' : 'false');

  if (nextWinter) {
    let snowCanvas = composerShell.querySelector('#winter-snowfall-canvas');
    if (!snowCanvas) {
      composerShell.insertAdjacentHTML('afterbegin', renderWinterSnowCanvasHtml('opacity-0'));
      snowCanvas = composerShell.querySelector('#winter-snowfall-canvas');
    }
    let hitboxLayer = composerShell.querySelector('#winter-snow-hitbox');
    if (!hitboxLayer) {
      if (snowCanvas) {
        snowCanvas.insertAdjacentHTML('afterend', renderWinterSnowHitboxHtml('opacity-0'));
      } else {
        composerShell.insertAdjacentHTML('afterbegin', renderWinterSnowHitboxHtml('opacity-0'));
      }
      hitboxLayer = composerShell.querySelector('#winter-snow-hitbox');
    }
    let cornerFrost = form?.querySelector('#winter-corner-frost');
    if (!cornerFrost && form) {
      form.insertAdjacentHTML('afterbegin', renderWinterCornerFrostHtml('opacity-0'));
      cornerFrost = form.querySelector('#winter-corner-frost');
    }

    if (snowCanvas) {
      winterSnowmanController.start({
        canvas: snowCanvas,
        hitboxLayer,
        onHint: (text) => showWinterSnowmanHint(text, 2800),
      });
    }

    showWinterSnowmanHint(SNOWMAN_HINTS.INITIAL, 3200);
    winterInitialHintShownThisSession = true;

    requestAnimationFrame(() => {
      snowCanvas?.classList.remove('opacity-0');
      snowCanvas?.classList.add('opacity-100');
      hitboxLayer?.classList.remove('opacity-0');
      hitboxLayer?.classList.add('opacity-100');
      cornerFrost?.classList.remove('opacity-0');
      cornerFrost?.classList.add('opacity-100');
    });
  } else {
    winterSnowmanController.stop({ keepEngineState: false });
    clearWinterSnowmanHint();
    const snowCanvas = composerShell.querySelector('#winter-snowfall-canvas');
    const hitboxLayer = composerShell.querySelector('#winter-snow-hitbox');
    const cornerFrost = form?.querySelector('#winter-corner-frost');

    snowCanvas?.classList.remove('opacity-100');
    snowCanvas?.classList.add('opacity-0');
    hitboxLayer?.classList.remove('opacity-100');
    hitboxLayer?.classList.add('opacity-0');
    cornerFrost?.classList.remove('opacity-100');
    cornerFrost?.classList.add('opacity-0');

    winterFadeOutTimer = setTimeout(() => {
      winterFadeOutTimer = null;
      if (!loadWinterModePref()) {
        snowCanvas?.remove();
        hitboxLayer?.remove();
        cornerFrost?.remove();
      }
    }, 290);
  }
}

function pulseSidebarSectionFocus(sectionName) {
  if (chatSectionFocusTimer) {
    clearTimeout(chatSectionFocusTimer);
    chatSectionFocusTimer = null;
  }
  store.setUI({ chatSidebarSectionFocus: sectionName });
  if (sectionName) {
    chatSectionFocusTimer = setTimeout(() => {
      chatSectionFocusTimer = null;
      if (store.getUI().chatSidebarSectionFocus === sectionName) {
        store.setUI({ chatSidebarSectionFocus: null });
      }
    }, 1600);
  }
}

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

/**
 * Renders the user's exact custom NutriSense circular logo with seamless Neon Lime + Electric Cyan lighting.
 * Variants: 'hero' | 'sidebar' | 'rail' | 'header' | 'message'
 */
function renderCopilotLogo({
  variant = 'header',
  sizeClass = '',
  extraClass = '',
} = {}) {
  if (variant === 'hero') {
    const dim = sizeClass || 'w-[88px] h-[88px] sm:w-[92px] sm:h-[92px]';
    return `
      <div class="relative isolate inline-flex items-center justify-center group bg-transparent border-0 outline-none ${extraClass}">
        <div
          aria-hidden="true"
          class="pointer-events-none absolute -inset-5 -z-10 rounded-full bg-[radial-gradient(circle,rgba(184,255,44,0.34)_0%,rgba(56,189,248,0.22)_42%,transparent_72%)] dark:bg-[radial-gradient(circle,rgba(184,255,44,0.32)_0%,rgba(56,189,248,0.20)_42%,transparent_72%)] blur-2xl group-hover:scale-110 transition-transform duration-300"
        ></div>
        <span
          class="relative ${dim} rounded-full overflow-hidden bg-transparent border-0 outline-none shadow-[0_0_14px_rgba(101,140,10,0.26),0_0_26px_rgba(14,165,233,0.18)] dark:shadow-[0_0_18px_rgba(184,255,44,0.38),0_0_36px_rgba(56,189,248,0.24)] group-hover:shadow-[0_0_18px_rgba(101,140,10,0.34),0_0_32px_rgba(14,165,233,0.24)] dark:group-hover:shadow-[0_0_22px_rgba(184,255,44,0.48),0_0_42px_rgba(56,189,248,0.32)] inline-flex items-center justify-center shrink-0 transition-shadow duration-300"
        >
          <img
            src="${CUSTOM_COPILOT_LOGO_SRC}"
            alt="NutriSense AI Copilot"
            width="92"
            height="92"
            decoding="async"
            referrerpolicy="no-referrer"
            class="w-full h-full object-cover rounded-full bg-transparent border-0 outline-none [filter:contrast(1.06)_saturate(1.08)] select-none pointer-events-none"
            onerror="this.style.display='none'; this.nextElementSibling.style.display='flex';"
          />
          <span
            style="display:none;"
            class="absolute inset-0 items-center justify-center bg-transparent text-[#B8FF2C] font-display font-bold text-lg"
          >NS</span>
        </span>
      </div>
    `;
  }

  const presetSizes = {
    sidebar: 'w-8 h-8',
    rail: 'w-8 h-8',
    header: 'w-8 h-8',
    message: 'w-7 h-7',
  };
  const dim = sizeClass || presetSizes[variant] || 'w-8 h-8';
  const pxDim = variant === 'message' ? 28 : 32;
  const auraClass =
    variant === 'message'
      ? '-inset-1.5 bg-[radial-gradient(circle,rgba(184,255,44,0.30)_0%,rgba(56,189,248,0.18)_44%,transparent_72%)] blur-md'
      : '-inset-2 bg-[radial-gradient(circle,rgba(184,255,44,0.32)_0%,rgba(56,189,248,0.20)_44%,transparent_72%)] blur-lg';
  const edgeGlowClass =
    variant === 'message'
      ? 'shadow-[0_0_8px_rgba(101,140,10,0.22),0_0_16px_rgba(14,165,233,0.14)] dark:shadow-[0_0_12px_rgba(184,255,44,0.36),0_0_22px_rgba(56,189,248,0.22)]'
      : 'shadow-[0_0_10px_rgba(101,140,10,0.24),0_0_18px_rgba(14,165,233,0.16)] dark:shadow-[0_0_14px_rgba(184,255,44,0.38),0_0_26px_rgba(56,189,248,0.24)]';

  return `
    <span
      class="relative isolate ${dim} bg-transparent border-0 outline-none inline-flex items-center justify-center shrink-0 ${extraClass}"
    >
      <span
        aria-hidden="true"
        class="pointer-events-none absolute ${auraClass} -z-10 rounded-full"
      ></span>
      <span
        class="relative w-full h-full rounded-full overflow-hidden bg-transparent border-0 outline-none ${edgeGlowClass} inline-flex items-center justify-center"
      >
        <img
          src="${CUSTOM_COPILOT_LOGO_SRC}"
          alt="NutriSense AI Copilot"
          width="${pxDim}"
          height="${pxDim}"
          decoding="async"
          referrerpolicy="no-referrer"
          class="w-full h-full object-cover rounded-full bg-transparent border-0 outline-none [filter:contrast(1.06)_saturate(1.08)] select-none pointer-events-none"
          onerror="this.style.display='none'; this.nextElementSibling.style.display='flex';"
        />
        <span
          style="display:none;"
          class="absolute inset-0 items-center justify-center bg-transparent text-[#B8FF2C] font-display font-bold text-[10px]"
        >NS</span>
      </span>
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
      class="hidden md:flex items-center justify-start absolute top-4 bottom-4 left-0 w-2 z-40 cursor-ew-resize group touch-none"
    >
      <span class="w-[2.5px] h-14 rounded-full bg-transparent group-hover:bg-[#658C0A]/75 dark:group-hover:bg-[#B8FF2C]/80 transition-colors ml-[1px]"></span>
    </div>

    <div
      data-resize-handle="top"
      role="separator"
      aria-orientation="horizontal"
      aria-label="Resize chatbot height"
      title="Drag to resize height"
      class="hidden md:flex items-start justify-center absolute left-4 right-4 top-0 h-2 z-40 cursor-ns-resize group touch-none"
    >
      <span class="h-[2.5px] w-14 rounded-full bg-transparent group-hover:bg-[#658C0A]/75 dark:group-hover:bg-[#B8FF2C]/80 transition-colors mt-[1px]"></span>
    </div>

    <div
      data-resize-handle="top-left"
      role="separator"
      aria-label="Drag to resize chatbot width and height"
      title="Drag to resize · Double-click panel for full screen"
      class="hidden md:flex items-start justify-start absolute top-0 left-0 w-[18px] h-[18px] z-50 cursor-nwse-resize rounded-tl-3xl pl-[5px] pt-[5px] text-zinc-400/75 dark:text-zinc-500/80 hover:text-[#658C0A] dark:hover:text-[#B8FF2C] transition-colors group touch-none"
    >
      <svg class="w-3 h-3 pointer-events-none" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true">
        <line x1="2" y1="8.5" x2="8.5" y2="2"></line>
        <line x1="2" y1="4.8" x2="4.8" y2="2"></line>
      </svg>
    </div>
  `;
}

function renderSessionRowHtml(session, { activeId, renamingId, deletingId, isPinned }) {
  const sid = escapeHtml(session.id);
  const isActive = activeId === session.id;
  const isRenaming = renamingId === session.id;
  const isDeleting = deletingId === session.id;

  if (isRenaming) {
    return `
      <div
        data-chat-session-row="${sid}"
        class="flex items-center gap-1 px-2 py-1 rounded-xl bg-white dark:bg-white/[0.08] border border-[#658C0A] dark:border-[#B8FF2C]/60 shadow-sm min-h-[40px]"
      >
        <input
          type="text"
          data-chat-rename-input="${sid}"
          value="${escapeHtml(session.title)}"
          maxlength="80"
          aria-label="Rename chat title"
          class="flex-1 min-w-0 bg-transparent text-xs font-medium text-zinc-950 dark:text-white focus:outline-none px-1 py-1"
        />
        <button
          type="button"
          data-chat-rename-save="${sid}"
          aria-label="Save title"
          title="Save (Enter)"
          class="w-7 h-7 rounded-lg bg-[#B8FF2C] hover:bg-[#A8E51B] text-zinc-950 flex items-center justify-center shrink-0 cursor-pointer transition-colors"
        >${icon('check', 'w-3.5 h-3.5')}</button>
        <button
          type="button"
          data-chat-rename-cancel
          aria-label="Cancel rename"
          title="Cancel (Esc)"
          class="w-7 h-7 rounded-lg bg-zinc-100 dark:bg-white/[0.08] hover:bg-zinc-200 dark:hover:bg-white/[0.14] text-zinc-600 dark:text-zinc-300 flex items-center justify-center shrink-0 cursor-pointer transition-colors"
        >${icon('x', 'w-3.5 h-3.5')}</button>
      </div>
    `;
  }

  if (isDeleting) {
    return `
      <div
        data-chat-session-row="${sid}"
        class="flex items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-xl bg-rose-500/10 border border-rose-500/30 min-h-[40px]"
      >
        <span class="text-[11.5px] font-semibold text-rose-700 dark:text-rose-300 truncate">
          Delete chat?
        </span>
        <div class="flex items-center gap-1 shrink-0">
          <button
            type="button"
            data-chat-delete-confirm="${sid}"
            aria-label="Confirm delete chat"
            title="Confirm delete"
            class="w-7 h-7 rounded-lg bg-rose-600 hover:bg-rose-500 text-white flex items-center justify-center cursor-pointer transition-colors"
          >${icon('check', 'w-3.5 h-3.5')}</button>
          <button
            type="button"
            data-chat-delete-cancel
            aria-label="Cancel delete"
            title="Cancel"
            class="w-7 h-7 rounded-lg bg-white/80 dark:bg-white/[0.08] hover:bg-zinc-200 dark:hover:bg-white/[0.14] text-zinc-700 dark:text-zinc-200 flex items-center justify-center cursor-pointer transition-colors"
          >${icon('x', 'w-3.5 h-3.5')}</button>
        </div>
      </div>
    `;
  }

  const rowActiveClass = isActive
    ? 'bg-emerald-500/[0.12] dark:bg-[#B8FF2C]/[0.12] border-emerald-600/25 dark:border-[#B8FF2C]/30 text-zinc-950 dark:text-white font-semibold'
    : 'border-transparent text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200/70 dark:hover:bg-white/[0.06] hover:text-zinc-950 dark:hover:text-white';

  const actionsVisibilityClass = isActive
    ? 'opacity-100'
    : 'opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100';

  return `
    <div
      data-chat-session-row="${sid}"
      data-pinned="${isPinned ? 'true' : 'false'}"
      class="group relative flex items-center gap-0.5 rounded-xl border ${rowActiveClass} transition-colors min-h-[40px]"
    >
      <button
        type="button"
        data-chat-select-session="${sid}"
        title="${escapeHtml(session.title)}"
        aria-current="${isActive ? 'true' : 'false'}"
        class="flex-1 min-w-0 text-left px-2.5 py-2 text-[12.5px] leading-snug truncate cursor-pointer focus:outline-none"
      >
        ${escapeHtml(session.title)}
      </button>
      <div class="flex items-center gap-0.5 pr-1 shrink-0 ${actionsVisibilityClass} transition-opacity">
        <button
          type="button"
          data-chat-pin-toggle="${sid}"
          aria-label="${isPinned ? 'Unpin chat' : 'Pin chat'}"
          aria-pressed="${isPinned ? 'true' : 'false'}"
          title="${isPinned ? 'Unpin chat' : 'Pin chat'}"
          class="w-7 h-7 rounded-lg flex items-center justify-center ${
            isPinned
              ? 'text-[#587B07] dark:text-[#B8FF2C] bg-[#B8FF2C]/15 hover:bg-[#B8FF2C]/25'
              : 'text-zinc-500 dark:text-zinc-400 hover:text-[#587B07] dark:hover:text-[#B8FF2C] hover:bg-zinc-300/60 dark:hover:bg-white/[0.10]'
          } cursor-pointer transition-colors"
        >${icon('pin', 'w-3.5 h-3.5')}</button>
        <button
          type="button"
          data-chat-rename-start="${sid}"
          aria-label="Rename chat"
          title="Rename"
          class="w-7 h-7 rounded-lg flex items-center justify-center text-zinc-500 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white hover:bg-zinc-300/60 dark:hover:bg-white/[0.10] cursor-pointer transition-colors"
        >${icon('pencil', 'w-3.5 h-3.5')}</button>
        <button
          type="button"
          data-chat-delete-ask="${sid}"
          aria-label="Delete chat"
          title="Delete"
          class="w-7 h-7 rounded-lg flex items-center justify-center text-zinc-500 dark:text-zinc-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-500/12 cursor-pointer transition-colors"
        >${icon('trash', 'w-3.5 h-3.5')}</button>
      </div>
    </div>
  `;
}

function renderChatHistoryListHtml(state, ui, queryOverride = null) {
  const sessions = Array.isArray(state.chatSessions) ? state.chatSessions : [];
  const pinnedIds = Array.isArray(state.pinnedChatIds) ? state.pinnedChatIds : [];
  const activeId = state.activeChatSessionId || null;
  const query = queryOverride !== null ? queryOverride : ui.chatSearchQuery || '';
  const renamingId = ui.chatRenamingSessionId || null;
  const deletingId = ui.chatDeletingSessionId || null;
  const focusedSection = ui.chatSidebarSectionFocus || null;

  if (ui.chatSessionsLoading && sessions.length === 0) {
    return `
      <div class="px-2 py-2 space-y-2" aria-busy="true" aria-label="Loading chat history">
        <div class="h-3 w-16 rounded bg-zinc-200 dark:bg-white/[0.08] animate-pulse mx-2"></div>
        <div class="h-9 rounded-xl bg-zinc-200/80 dark:bg-white/[0.06] animate-pulse"></div>
        <div class="h-9 rounded-xl bg-zinc-200/70 dark:bg-white/[0.05] animate-pulse"></div>
        <div class="h-9 rounded-xl bg-zinc-200/60 dark:bg-white/[0.04] animate-pulse"></div>
      </div>
    `;
  }

  if (sessions.length === 0) {
    return `
      <div class="px-4 py-8 text-center">
        <div class="w-9 h-9 mx-auto rounded-xl bg-zinc-200/70 dark:bg-white/[0.06] text-zinc-500 dark:text-zinc-400 flex items-center justify-center mb-2.5">
          ${icon('message', 'w-4 h-4')}
        </div>
        <p class="text-xs font-semibold text-zinc-700 dark:text-zinc-300">No saved chats yet</p>
        <p class="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1 leading-relaxed">
          Send a message to start your first saved conversation.
        </p>
      </div>
    `;
  }

  const filtered = filterChatSessions(sessions, query);
  if (filtered.length === 0) {
    return `
      <div class="px-4 py-8 text-center">
        <p class="text-xs font-semibold text-zinc-700 dark:text-zinc-300">No matching chats</p>
        <p class="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1 truncate">
          No results for “${escapeHtml(query.trim())}”
        </p>
      </div>
    `;
  }

  const { pinned, recent } = splitPinnedAndRecentSessions(filtered, pinnedIds);
  const recentGroups = groupChatSessionsByDate(recent);
  const showPinnedSection = pinned.length > 0 || focusedSection === 'pinned';

  const pinnedSectionHtml = showPinnedSection
    ? `
      <section
        data-chat-section="pinned"
        class="pb-2.5 mb-2 border-b border-zinc-200/75 dark:border-white/[0.07] ${
          focusedSection === 'pinned'
            ? 'rounded-xl bg-emerald-500/[0.06] dark:bg-[#B8FF2C]/[0.05] p-1.5 -mx-1'
            : ''
        }"
      >
        <div class="px-2 py-1 flex items-center justify-between gap-2 text-[11px] font-semibold tracking-wide text-zinc-600 dark:text-zinc-300 select-none">
          <span class="inline-flex items-center gap-1.5">
            <span class="text-[#587B07] dark:text-[#B8FF2C]">${icon('pin', 'w-3.5 h-3.5')}</span>
            <span>Pinned</span>
          </span>
          <span class="tabular-nums text-[10.5px] text-zinc-400 dark:text-zinc-500">${pinned.length}</span>
        </div>
        ${
          pinned.length > 0
            ? `<div class="mt-0.5 space-y-0.5">
                ${pinned
                  .map((session) =>
                    renderSessionRowHtml(session, {
                      activeId,
                      renamingId,
                      deletingId,
                      isPinned: true,
                    })
                  )
                  .join('')}
              </div>`
            : `<p class="px-2 py-2 text-[11px] text-zinc-500 dark:text-zinc-400 leading-relaxed">
                Hover any chat and click the pin icon to keep your favorite plans here.
              </p>`
        }
      </section>
    `
    : '';

  const recentSectionHtml = `
    <section
      data-chat-section="recent"
      class="${
        focusedSection === 'recent'
          ? 'rounded-xl bg-zinc-200/45 dark:bg-white/[0.03] p-1.5 -mx-1'
          : ''
      }"
    >
      <div class="px-2 py-1 flex items-center justify-between gap-2 text-[11px] font-semibold tracking-wide text-zinc-600 dark:text-zinc-300 select-none">
        <span class="inline-flex items-center gap-1.5">
          <span class="text-zinc-500 dark:text-zinc-400">${icon('message', 'w-3.5 h-3.5')}</span>
          <span>Recent</span>
        </span>
        <span class="tabular-nums text-[10.5px] text-zinc-400 dark:text-zinc-500">${recent.length}</span>
      </div>
      ${
        recentGroups.length > 0
          ? recentGroups
              .map(
                (group, gIdx) => `
                <div class="${gIdx === 0 ? 'pt-1' : 'pt-2.5'}">
                  <div class="px-2.5 pb-1 text-[10.5px] font-medium text-zinc-500 dark:text-zinc-400 select-none">
                    ${escapeHtml(group.label)}
                  </div>
                  <div class="space-y-0.5">
                    ${group.items
                      .map((session) =>
                        renderSessionRowHtml(session, {
                          activeId,
                          renamingId,
                          deletingId,
                          isPinned: false,
                        })
                      )
                      .join('')}
                  </div>
                </div>
              `
              )
              .join('')
          : `<p class="px-2.5 py-2 text-[11px] text-zinc-500 dark:text-zinc-400">
              All saved conversations are pinned above.
            </p>`
      }
    </section>
  `;

  return `${pinnedSectionHtml}${recentSectionHtml}`;
}

/**
 * Rule D: Collapsed ChatGPT-Style Mini Icon Rail (~56px wide, Desktop Full-Screen ONLY)
 * Exact 5 stacked icon buttons with crisp right-aligned dark pill tooltips on hover.
 */
function renderMiniIconRail() {
  const tooltipBase =
    'pointer-events-none absolute left-[calc(100%+10px)] top-1/2 -translate-y-1/2 z-50 px-2.5 py-1.5 rounded-lg bg-zinc-900 dark:bg-[#1A1F2B] text-white border border-white/[0.12] shadow-xl text-[11.5px] font-medium whitespace-nowrap opacity-0 translate-x-[-4px] group-hover:opacity-100 group-hover:translate-x-0 group-focus-visible:opacity-100 group-focus-visible:translate-x-0 transition-all duration-150 flex items-center gap-2';

  const railBtnClass =
    'group relative w-10 h-10 rounded-xl flex items-center justify-center text-zinc-600 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white hover:bg-zinc-200/80 dark:hover:bg-white/[0.09] transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#658C0A] dark:focus-visible:ring-[#B8FF2C]';

  return `
    <aside
      data-chat-history-surface="true"
      data-chat-history-mode="rail"
      aria-label="Collapsed chat history rail"
      class="hidden md:flex flex-col items-center w-[56px] shrink-0 h-full py-3 gap-2 relative z-40 overflow-visible bg-zinc-100/95 dark:bg-[#0D1017] border-r border-zinc-200/85 dark:border-white/[0.08]"
    >
      <!-- 1. Top Icon: Custom NutriSense Logo -> Smooth Hover Swap to Toggle Sidebar (PanelLeft) -->
      <button
        type="button"
        data-action="rail-expand-sidebar"
        aria-label="Toggle sidebar (Ctrl+Shift+S)"
        class="group relative w-10 h-10 rounded-xl flex items-center justify-center hover:bg-zinc-200/80 dark:hover:bg-white/[0.09] transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#658C0A] dark:focus-visible:ring-[#B8FF2C]"
      >
        <span class="transition-opacity duration-150 opacity-100 group-hover:opacity-0 group-focus-visible:opacity-0 inline-flex items-center justify-center">
          ${renderCopilotLogo({ variant: 'rail' })}
        </span>
        <span class="absolute inset-0 flex items-center justify-center text-zinc-700 dark:text-zinc-100 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity duration-150">
          ${icon('panelLeft', 'w-[18px] h-[18px]')}
        </span>
        <span role="tooltip" class="${tooltipBase}">
          <span>Toggle sidebar</span>
          <kbd class="px-1.5 py-0.5 rounded bg-white/10 text-[10px] font-mono text-zinc-300">Ctrl+Shift+S</kbd>
        </span>
      </button>

      <div class="w-6 h-px bg-zinc-200/90 dark:bg-white/[0.08] my-0.5"></div>

      <!-- 2. New Chat -->
      <button
        type="button"
        data-action="new-chat-session"
        aria-label="New chat"
        class="${railBtnClass} text-[#587B07] dark:text-[#B8FF2C]"
      >
        ${icon('squarePen', 'w-[18px] h-[18px]')}
        <span role="tooltip" class="${tooltipBase}">New chat</span>
      </button>

      <!-- 3. Search Chats -->
      <button
        type="button"
        data-action="rail-open-search"
        aria-label="Search chats"
        class="${railBtnClass}"
      >
        ${icon('search', 'w-[18px] h-[18px]')}
        <span role="tooltip" class="${tooltipBase}">Search chats</span>
      </button>

      <!-- 4. Pinned Chats -->
      <button
        type="button"
        data-action="rail-open-pinned"
        aria-label="Pinned chats"
        class="${railBtnClass}"
      >
        ${icon('pin', 'w-[18px] h-[18px]')}
        <span role="tooltip" class="${tooltipBase}">Pinned chats</span>
      </button>

      <!-- 5. Recent Chats -->
      <button
        type="button"
        data-action="rail-open-recent"
        aria-label="Recent chats"
        class="${railBtnClass}"
      >
        ${icon('message', 'w-[18px] h-[18px]')}
        <span role="tooltip" class="${tooltipBase}">Recent chats</span>
      </button>
    </aside>
  `;
}

/**
 * Rule C: Expanded ChatGPT-Style Left History Sidebar (~264px Desktop Full-Screen, or Slide-Over Drawer on Mobile < 768px)
 */
function renderChatHistorySidebar(state, ui, { mode = 'sidebar' } = {}) {
  const sessions = Array.isArray(state.chatSessions) ? state.chatSessions : [];
  const isCloud = state.chatStorageMode === 'cloud';
  const searchQuery = String(ui.chatSearchQuery || '');
  const isDrawer = mode === 'drawer';

  return `
    <aside
      data-chat-history-surface="true"
      data-chat-history-mode="${mode}"
      aria-label="Chat history"
      class="h-full flex flex-col overflow-hidden ${
        isDrawer
          ? 'w-[min(280px,85%)] bg-white/95 dark:bg-[#11151E]/95 backdrop-blur-xl border-r border-zinc-200/90 dark:border-white/[0.10] shadow-[16px_0_48px_rgba(15,23,42,0.22)] dark:shadow-[20px_0_56px_rgba(0,0,0,0.72)]'
          : 'w-[264px] shrink-0 bg-zinc-100/95 dark:bg-[#0D1017] border-r border-zinc-200/85 dark:border-white/[0.08]'
      }"
    >
      <!-- Top Row: Custom NutriSense Logo on Left + Toggle Sidebar Button on Right -->
      <div class="shrink-0 px-3 pt-3 pb-2.5 flex items-center justify-between gap-2">
        <div class="flex items-center gap-2.5 min-w-0">
          ${renderCopilotLogo({ variant: 'sidebar' })}
          <div class="min-w-0">
            <span class="block font-display text-[13px] font-bold tracking-tight text-zinc-950 dark:text-white leading-tight truncate">
              NutriSense AI
            </span>
            <span class="block text-[10.5px] text-zinc-500 dark:text-zinc-400 leading-tight truncate">
              Chat History
            </span>
          </div>
        </div>

        <button
          type="button"
          data-action="${isDrawer ? 'close-chat-drawer' : 'toggle-chat-sidebar'}"
          aria-label="${isDrawer ? 'Close chat history' : 'Toggle sidebar (Ctrl+Shift+S)'}"
          title="${isDrawer ? 'Close chat history' : 'Toggle sidebar (Ctrl+Shift+S)'}"
          class="w-9 h-9 rounded-xl flex items-center justify-center bg-zinc-200/70 dark:bg-white/[0.06] hover:bg-zinc-200 dark:hover:bg-white/[0.12] border border-zinc-300/70 dark:border-white/[0.08] text-zinc-700 dark:text-zinc-200 hover:text-zinc-950 dark:hover:text-white transition-colors cursor-pointer shrink-0"
        >${icon('panelLeft', 'w-4 h-4')}</button>
      </div>

      <!-- Primary Controls: New Chat + Inline Search Chats -->
      <div class="shrink-0 px-3 pb-2.5 space-y-2">
        <button
          type="button"
          data-action="new-chat-session"
          class="w-full min-h-[40px] px-3 rounded-xl bg-white dark:bg-white/[0.05] hover:bg-emerald-500/[0.08] dark:hover:bg-[#B8FF2C]/[0.10] border border-zinc-200/90 dark:border-white/[0.10] hover:border-emerald-600/35 dark:hover:border-[#B8FF2C]/40 text-zinc-900 dark:text-white text-xs font-semibold inline-flex items-center gap-2.5 shadow-xs dark:shadow-none transition-colors cursor-pointer"
        >
          <span class="text-[#587B07] dark:text-[#B8FF2C] inline-flex items-center justify-center shrink-0">
            ${icon('squarePen', 'w-4 h-4')}
          </span>
          <span>New chat</span>
        </button>

        <div class="relative flex items-center">
          <span class="pointer-events-none absolute left-2.5 text-zinc-400 dark:text-zinc-500">
            ${icon('search', 'w-3.5 h-3.5')}
          </span>
          <input
            type="text"
            data-chat-history-search="true"
            value="${escapeHtml(searchQuery)}"
            placeholder="Search chats..."
            aria-label="Search chats"
            class="w-full h-9 pl-8 pr-8 rounded-xl bg-white dark:bg-white/[0.05] border border-zinc-200/90 dark:border-white/[0.09] focus:border-[#658C0A] dark:focus:border-[#B8FF2C]/60 focus:outline-none text-xs text-zinc-900 dark:text-white placeholder:text-zinc-400 dark:placeholder:text-zinc-500"
          />
          <button
            type="button"
            data-action="clear-chat-search"
            aria-label="Clear search"
            class="${
              searchQuery ? 'flex' : 'hidden'
            } absolute right-1.5 w-6 h-6 rounded-md items-center justify-center text-zinc-400 hover:text-zinc-900 dark:hover:text-white cursor-pointer"
          >${icon('x', 'w-3.5 h-3.5')}</button>
        </div>
      </div>

      <!-- Scrollable Structured History (Pinned + Recent Grouped by Date) -->
      <div
        data-chat-history-list="true"
        class="flex-1 min-h-0 overflow-y-auto px-2.5 pb-3 scanner-thin-scroll"
      >
        ${renderChatHistoryListHtml(state, ui)}
      </div>

      <!-- Sidebar Footer: Clear All History + Cloud/Local Sync Indicator -->
      <div class="shrink-0 px-3 py-2.5 border-t border-zinc-200/80 dark:border-white/[0.08] space-y-2 bg-zinc-100/60 dark:bg-black/20">
        ${
          sessions.length > 0
            ? ui.chatConfirmClearAll
              ? `
                <div class="p-2 rounded-xl bg-rose-500/10 border border-rose-500/30 space-y-1.5">
                  <p class="text-[11px] font-semibold text-rose-700 dark:text-rose-300 leading-snug">
                    Delete all ${sessions.length} saved chat${sessions.length === 1 ? '' : 's'}?
                  </p>
                  <div class="flex items-center gap-1.5">
                    <button
                      type="button"
                      data-action="chat-clear-all-confirm"
                      class="flex-1 min-h-[30px] px-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-semibold cursor-pointer transition-colors"
                    >Delete all</button>
                    <button
                      type="button"
                      data-action="chat-clear-all-cancel"
                      class="min-h-[30px] px-2.5 rounded-lg bg-white dark:bg-white/[0.08] hover:bg-zinc-200 dark:hover:bg-white/[0.14] text-zinc-700 dark:text-zinc-200 text-[11px] font-medium cursor-pointer transition-colors"
                    >Cancel</button>
                  </div>
                </div>
              `
              : `
                <button
                  type="button"
                  data-action="chat-clear-all-ask"
                  class="w-full min-h-[34px] px-2.5 rounded-xl hover:bg-rose-500/10 text-zinc-600 dark:text-zinc-400 hover:text-rose-600 dark:hover:text-rose-400 text-[11.5px] font-medium inline-flex items-center gap-2 transition-colors cursor-pointer"
                >
                  ${icon('trash', 'w-3.5 h-3.5 shrink-0')}
                  <span>Clear all history</span>
                </button>
              `
            : ''
        }

        <div class="px-2 flex items-center justify-between gap-2 text-[11px] text-zinc-500 dark:text-zinc-400">
          <span class="inline-flex items-center gap-1.5 min-w-0 truncate">
            ${icon(isCloud ? 'cloud' : 'hardDrive', `w-3.5 h-3.5 shrink-0 ${isCloud ? 'text-emerald-600 dark:text-[#4ADE80]' : 'text-zinc-400 dark:text-zinc-500'}`)}
            <span class="truncate">${isCloud ? 'Synced to Cloud' : 'Saved Locally'}</span>
          </span>
          <span class="tabular-nums text-[10.5px] text-zinc-400 dark:text-zinc-500 shrink-0">
            ${sessions.length} ${sessions.length === 1 ? 'chat' : 'chats'}
          </span>
        </div>
      </div>
    </aside>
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
        <div class="absolute top-6 left-1/2 -translate-x-1/2 w-72 h-72 sm:w-96 sm:h-72 rounded-full bg-[#B8FF2C]/[0.13] dark:bg-[#B8FF2C]/[0.07] blur-3xl"></div>
        <div class="absolute bottom-4 right-1/4 w-60 h-60 sm:w-80 sm:h-64 rounded-full bg-[#38BDF8]/[0.11] dark:bg-[#38BDF8]/[0.06] blur-3xl"></div>
      </div>

      <div class="relative z-10 w-full flex flex-col items-center">
        <!-- Hero Centerpiece: Exact Custom Circular NutriSense Logo -->
        ${renderCopilotLogo({
          variant: 'hero',
          sizeClass: isFullPage
            ? 'w-[88px] h-[88px] sm:w-[92px] sm:h-[92px]'
            : 'w-[84px] h-[84px]',
          extraClass: isFullPage ? 'mb-5' : 'mb-4',
        })}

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

function renderSessionLoadingSkeleton(isFullPage) {
  const wrapClass = isFullPage
    ? 'max-w-3xl w-full mx-auto px-4 sm:px-6 py-8 space-y-5'
    : 'w-full p-4 space-y-4';
  return `
    <div class="${wrapClass}" aria-busy="true" aria-label="Loading conversation">
      <div class="flex justify-end">
        <div class="w-2/3 h-12 rounded-2xl bg-zinc-200/80 dark:bg-white/[0.07] animate-pulse"></div>
      </div>
      <div class="flex items-start gap-3">
        <div class="w-8 h-8 rounded-full bg-zinc-200/80 dark:bg-white/[0.07] animate-pulse shrink-0"></div>
        <div class="flex-1 space-y-2">
          <div class="w-4/5 h-20 rounded-2xl bg-zinc-200/70 dark:bg-white/[0.06] animate-pulse"></div>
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
          ${renderCopilotLogo({
            variant: 'message',
            sizeClass: 'w-7 h-7 mt-0.5',
          })}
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
        ${renderCopilotLogo({
          variant: 'message',
          sizeClass: 'w-7 h-7 mt-0.5',
        })}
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
  const sidebarOpen = Boolean(ui.chatSidebarOpen);
  const drawerOpen = Boolean(ui.chatDrawerOpen);
  const showWelcome = !ui.chatMessagesLoading && isChatbotWelcomeState(state.chatHistory);
  const visibleMessages = getVisibleConversationMessages(state.chatHistory);

  const panelOuterClass = isFullPage
    ? '@container fixed inset-0 z-[9999] w-screen h-[100dvh] rounded-none bg-zinc-50 dark:bg-[#0B0D12] flex flex-row overflow-hidden touch-manipulation'
    : '@container relative w-[calc(100vw-24px)] max-w-[calc(100vw-24px)] md:max-w-[calc(100vw-32px)] h-[min(78vh,600px)] max-h-[calc(100vh-96px)] rounded-3xl bg-zinc-50 dark:bg-[#0E1117] border border-zinc-200/90 dark:border-white/[0.10] shadow-[0_24px_70px_rgba(15,23,42,0.22)] dark:shadow-[0_28px_80px_rgba(0,0,0,0.72)] flex flex-col overflow-hidden touch-manipulation transition-[border-radius,box-shadow] duration-150';

  const composerInnerClass = isFullPage ? 'max-w-3xl w-full mx-auto' : 'w-full';
  const hasDraft = Boolean(String(chatInputDraft || '').trim());

  // Rule A: History Sidebar, Mini Icon Rail, and Slide-Over Drawer exist STRICTLY in 100% Full-Screen mode
  const desktopHistoryRailOrSidebarHtml = isFullPage
    ? sidebarOpen
      ? `<div class="hidden md:flex h-full shrink-0 relative z-20">${renderChatHistorySidebar(state, ui, { mode: 'sidebar' })}</div>`
      : renderMiniIconRail()
    : '';

  const mobileFullPageDrawerHtml =
    isFullPage && drawerOpen
      ? `
        <div
          data-chat-history-backdrop="true"
          class="md:hidden absolute inset-0 z-50 flex bg-zinc-950/40 dark:bg-black/60 backdrop-blur-[2px]"
        >
          ${renderChatHistorySidebar(state, ui, { mode: 'drawer' })}
          <div
            data-action="close-chat-drawer"
            data-chat-history-backdrop="true"
            aria-hidden="true"
            class="flex-1 h-full cursor-pointer"
          ></div>
        </div>
      `
      : '';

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

      ${desktopHistoryRailOrSidebarHtml}
      ${mobileFullPageDrawerHtml}

      <!-- Main Workspace Column -->
      <div class="relative flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden">
        <!-- Sleek 1-Line Full-Width Glassmorphic Header + Export PDF Dropdown -->
        <div
          class="relative z-30 shrink-0 backdrop-blur-md bg-white/85 dark:bg-[#12151D]/85 border-b border-slate-900/[0.08] dark:border-white/[0.08] ${
            isFullPage ? 'px-4 sm:px-6 py-2.5 sm:py-3' : 'pl-3.5 md:pl-4 pr-3 py-2.5'
          }"
          title="${isFullPage ? 'Double-click to return to previous window size' : 'Double-click to expand to full page'}"
        >
          <div class="w-full flex items-center justify-between gap-2.5">
            <!-- Left Side (Flush-Left): Mobile-only Full-Screen Drawer Toggle + Title + Fast AI Live Status -->
            <div class="flex items-center justify-start gap-2.5 min-w-0 flex-1">
              ${
                isFullPage
                  ? `
                    <!-- Mobile-Only (< 768px) Full-Screen History Drawer Toggle (Desktop uses Sidebar / Mini Rail directly) -->
                    <button
                      type="button"
                      data-action="toggle-mobile-history-drawer"
                      aria-label="Open chat history"
                      aria-expanded="${drawerOpen ? 'true' : 'false'}"
                      title="Chat history"
                      class="md:hidden w-8 h-8 rounded-xl flex items-center justify-center bg-zinc-100 dark:bg-white/[0.06] hover:bg-zinc-200/80 dark:hover:bg-white/[0.12] border border-zinc-200/80 dark:border-white/[0.08] text-zinc-700 dark:text-zinc-200 transition-colors cursor-pointer shrink-0"
                    >${icon('panelLeft', 'w-4 h-4')}</button>
                  `
                  : ''
              }

              <div class="min-w-0 flex-1 overflow-hidden">
                <div class="flex items-center gap-2 min-w-0">
                  <h3 class="font-display ${
                    isFullPage ? 'text-[15px] sm:text-base' : 'text-[13.5px] sm:text-[14.5px]'
                  } font-bold text-zinc-950 dark:text-white leading-tight truncate">
                    NutriSense AI Copilot
                  </h3>
                  <span class="hidden @[400px]:inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/25 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300 whitespace-nowrap shrink-0">
                    <span class="w-1.5 h-1.5 rounded-full bg-emerald-500 dark:bg-[#4ADE80] animate-pulse" aria-hidden="true"></span>
                    <span class="hidden @[470px]:inline">Fast AI · Live Sync</span>
                    <span class="@[470px]:hidden">Live AI</span>
                  </span>
                </div>
              </div>
            </div>

            <!-- Right Side (Flush-Right): Glass-Tinted Accent Pills (Export PDF, Minimize/Expand, Reset, Close) -->
            <div class="flex items-center justify-end gap-1.5 sm:gap-2 shrink-0">
              <!-- 1. Export PDF Dropdown (NutriSense Neon Lime Accent) -->
              <div class="relative" data-chat-pdf-menu>
                <button
                  type="button"
                  data-action="toggle-chat-pdf-menu"
                  aria-haspopup="menu"
                  aria-expanded="false"
                  aria-controls="chat-pdf-dropdown"
                  title="Export nutrition reports as A4 PDF"
                  class="h-8 sm:h-9 px-2.5 @[500px]:px-3 rounded-xl bg-lime-500/15 hover:bg-lime-500/25 border border-lime-600/35 hover:border-lime-600/55 text-lime-800 dark:bg-[#B8FF2C]/12 dark:hover:bg-[#B8FF2C]/20 dark:border-[#B8FF2C]/35 dark:hover:border-[#B8FF2C]/60 dark:text-[#D9FF7A] dark:hover:shadow-[0_0_12px_rgba(184,255,44,0.22)] text-[11px] font-semibold inline-flex items-center gap-1.5 transition-all duration-150 cursor-pointer whitespace-nowrap"
                >
                  ${icon('fileText', 'w-3.5 h-3.5 text-lime-700 dark:text-[#B8FF2C] shrink-0')}
                  <span class="hidden @[500px]:inline">Export PDF</span>
                  <span class="hidden @[360px]:inline @[500px]:hidden">PDF</span>
                  ${icon('chevronDown', 'w-3 h-3 opacity-75 shrink-0')}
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

              <!-- 2. Expand / Minimize Full-Page Toggle (Electric Sky Cyan Accent) -->
              <button
                type="button"
                data-action="toggle-chat-expand"
                aria-pressed="${isFullPage ? 'true' : 'false'}"
                aria-label="${isFullPage ? 'Return to previous window size' : 'Expand to full page'}"
                title="${isFullPage ? 'Return to previous size (or double-click)' : 'Expand to full page (or double-click)'}"
                class="h-8 sm:h-9 px-2.5 @[480px]:px-3 rounded-xl bg-sky-500/12 hover:bg-sky-500/20 border border-sky-600/30 hover:border-sky-600/50 text-sky-700 dark:bg-[#38BDF8]/10 dark:hover:bg-[#38BDF8]/20 dark:border-[#38BDF8]/30 dark:hover:border-[#38BDF8]/55 dark:text-[#7DD3FC] dark:hover:shadow-[0_0_12px_rgba(56,189,248,0.20)] text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 transition-all duration-150 cursor-pointer whitespace-nowrap"
              >
                ${icon(isFullPage ? 'minimize' : 'expand', 'w-3.5 h-3.5 text-sky-600 dark:text-[#38BDF8] shrink-0')}
                <span class="hidden @[480px]:inline">${isFullPage ? 'Minimize' : 'Expand'}</span>
              </button>

              <!-- 3. Reset Conversation (Warm Amber Accent) -->
              <button
                type="button"
                data-action="clear-chat"
                aria-label="Start fresh chat"
                title="Start fresh chat (keeps saved history)"
                class="h-8 sm:h-9 px-2.5 @[550px]:px-3 rounded-xl bg-amber-500/12 hover:bg-amber-500/20 border border-amber-600/30 hover:border-amber-600/50 text-amber-800 dark:bg-[#FBBF24]/10 dark:hover:bg-[#FBBF24]/20 dark:border-[#FBBF24]/30 dark:hover:border-[#FBBF24]/55 dark:text-[#FDE68A] dark:hover:shadow-[0_0_12px_rgba(251,191,36,0.20)] text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 transition-all duration-150 cursor-pointer whitespace-nowrap"
              >
                ${icon('rotateCcw', 'w-3.5 h-3.5 text-amber-700 dark:text-[#FBBF24] shrink-0')}
                <span class="hidden @[550px]:inline">Reset</span>
              </button>

              <!-- 4. Close Copilot (Soft Rose / Coral Red Accent) -->
              <button
                type="button"
                data-action="close-chat"
                aria-label="Close AI Copilot"
                title="Close AI Copilot"
                class="group w-8 h-8 sm:w-9 sm:h-9 rounded-xl flex items-center justify-center bg-rose-500/12 hover:bg-rose-500/20 border border-rose-600/30 hover:border-rose-600/50 text-rose-700 dark:bg-[#F43F5E]/10 dark:hover:bg-[#F43F5E]/22 dark:border-[#F43F5E]/30 dark:hover:border-[#F43F5E]/60 dark:text-[#FDA4AF] dark:hover:text-white dark:hover:shadow-[0_0_12px_rgba(244,63,94,0.25)] transition-all duration-150 cursor-pointer shrink-0"
              >${icon('x', 'w-4 h-4 text-rose-600 dark:text-[#FB7185] dark:group-hover:text-white')}</button>
            </div>
          </div>
        </div>

        <!-- Main Scroll Canvas: Loading Skeleton OR Center-Stage Welcome Hub OR Conversation Thread -->
        <div id="chat-scroll-body" class="relative flex-1 min-h-0 overflow-y-auto scanner-thin-scroll">
          ${
            ui.chatMessagesLoading
              ? renderSessionLoadingSkeleton(isFullPage)
              : showWelcome
                ? renderWelcomeHub(state, isFullPage)
                : renderConversationThread(visibleMessages, ui, isFullPage)
          }
        </div>

        <!-- Cozy Winter Snowfall + Interactive Roll·Stack·Throw Snowman Game Composer (single persisted Snowflake toggle) -->
        ${(() => {
          const isWinterMode = loadWinterModePref();
          return `
        <div class="shrink-0 ${isFullPage ? 'px-4 sm:px-6 pb-4 sm:pb-5 pt-4' : 'px-3.5 pb-3 pt-3.5'} bg-gradient-to-t from-zinc-50 via-zinc-50/95 to-transparent dark:from-[#0B0D12] dark:via-[#0B0D12]/95 dark:to-transparent overflow-visible">
          <div class="${composerInnerClass}">
            <div id="ai-composer-shell" class="ai-composer-shell" data-winter-mode="${isWinterMode ? 'true' : 'false'}">
              ${isWinterMode ? renderWinterSnowCanvasHtml() : ''}
              ${isWinterMode ? renderWinterSnowHitboxHtml() : ''}

              <form
                id="assistant-form"
                class="ai-composer-form flex items-end gap-2 ${
                  isFullPage ? 'p-2 pl-4.5 pr-2.5' : 'p-1.5 pl-4 pr-2'
                }"
              >
                ${isWinterMode ? renderWinterCornerFrostHtml() : ''}
                <label for="assistant-input" class="sr-only">Ask NutriSense AI Copilot</label>
                <textarea
                  id="assistant-input"
                  rows="1"
                  placeholder="Ask in বাংলা, Banglish, or English — portions, logs, or nutrition..."
                  ${ui.chatTyping ? 'disabled' : ''}
                  class="${
                    inlineVoiceState !== 'idle' ? 'hidden ' : ''
                  }relative z-10 flex-1 min-w-0 min-h-[40px] bg-transparent border-0 py-2 ${
                    isFullPage ? 'text-sm sm:text-[15px]' : 'text-xs sm:text-[13.5px]'
                  } leading-snug text-zinc-900 dark:text-white placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none resize-none max-h-[112px] overflow-y-auto scanner-thin-scroll disabled:opacity-60"
                >${escapeHtml(chatInputDraft)}</textarea>
                <div
                  id="assistant-composer-actions"
                  class="${
                    inlineVoiceState !== 'idle' ? 'hidden ' : 'flex '
                  }relative z-10 items-center gap-1.5 shrink-0 pb-0.5"
                >
                  <button
                    type="button"
                    id="assistant-winter-toggle"
                    data-action="toggle-winter-mode"
                    aria-label="Toggle winter snowfall and snowman game"
                    aria-pressed="${isWinterMode ? 'true' : 'false'}"
                    title="${isWinterMode ? 'Winter Snow & Game: ON' : 'Winter Snow & Game: OFF'}"
                    class="${getWinterToggleButtonClasses(isWinterMode)}"
                  >${icon('snowflake', 'w-4 h-4')}</button>
                  <button
                    type="button"
                    id="assistant-mic-btn"
                    data-voice-control="true"
                    ${ui.chatTyping ? 'disabled' : ''}
                    aria-label="Dictate message with microphone"
                    title="Voice dictation (বাংলা / Banglish / English)"
                    class="h-8 w-8 rounded-full flex items-center justify-center shrink-0 text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-200/70 dark:hover:bg-white/[0.08] transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="22"/></svg>
                  </button>
                  <button
                    type="button"
                    id="assistant-voice-agent-btn"
                    data-voice-control="true"
                    ${ui.chatTyping ? 'disabled' : ''}
                    aria-label="Open Hands-Free Voice Agent"
                    title="Hands-Free Voice Mode"
                    class="${
                      hasDraft ? 'hidden' : 'flex'
                    } ${
                      isFullPage ? 'w-9 h-9' : 'w-8 h-8'
                    } rounded-full bg-[#B8FF2C] hover:bg-[#A8E51B] disabled:bg-zinc-200 dark:disabled:bg-white/[0.08] disabled:text-zinc-400 text-zinc-950 items-center justify-center shrink-0 transition-all duration-150 cursor-pointer disabled:cursor-not-allowed shadow-[0_0_12px_rgba(184,255,44,0.28)] disabled:shadow-none"
                  >
                    <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d="M4 10v4"/><path d="M8 6v12"/><path d="M12 3v18"/><path d="M16 7v10"/><path d="M20 10v4"/></svg>
                  </button>
                  <button
                    type="submit"
                    id="assistant-send-btn"
                    aria-label="Send message"
                    title="Send message (Enter)"
                    ${ui.chatTyping || !hasDraft ? 'disabled' : ''}
                    class="${
                      hasDraft ? 'flex' : 'hidden'
                    } ${
                      isFullPage ? 'w-9 h-9' : 'w-8 h-8'
                    } rounded-full bg-[#B8FF2C] hover:bg-[#A8E51B] disabled:bg-zinc-200 dark:disabled:bg-white/[0.08] disabled:text-zinc-400 dark:disabled:text-zinc-500 text-zinc-950 items-center justify-center shrink-0 transition-all duration-150 cursor-pointer disabled:cursor-not-allowed shadow-[0_0_12px_rgba(184,255,44,0.28)] disabled:shadow-none"
                  >${icon('send', 'w-4 h-4')}</button>
                </div>
                ${inlineVoiceState !== 'idle' ? renderInlineDictationBarHtml(isFullPage) : ''}
              </form>
            </div>

            ${(() => {
              const liveHint = isWinterMode ? getLiveWinterHintText() : '';
              return `
            <div class="relative ${isFullPage ? 'mt-2.5' : 'mt-2'} min-h-[18px] flex items-center justify-center">
              <p
                id="ai-composer-subtitle"
                class="${
                  isFullPage ? 'block' : 'hidden @[360px]:block'
                } text-center text-[11px] text-zinc-400 dark:text-zinc-500 leading-tight transition-opacity duration-200 ${
                  liveHint ? 'opacity-0' : ''
                }"
              >
                NutriSense AI syncs live with your profile, meals &amp; hydration · Press Enter to send
              </p>
              <div
                id="winter-snowman-hint"
                data-testid="winter-snowman-hint"
                data-visible="${liveHint ? 'true' : 'false'}"
                aria-live="polite"
                class="winter-snowman-hint pointer-events-none ${liveHint ? 'opacity-100' : 'opacity-0'}"
              >${escapeHtml(liveHint)}</div>
            </div>`;
            })()}
          </div>
        </div>`;
        })()}
      </div>
    </div>
  `;
}

function bindChatHistoryListEvents(listContainer) {
  if (!listContainer) return;

  listContainer.querySelectorAll('[data-chat-select-session]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const sessionId = btn.getAttribute('data-chat-select-session');
      if (sessionId) {
        chatInputDraft = '';
        store.selectChatSession(sessionId);
      }
    })
  );

  listContainer.querySelectorAll('[data-chat-pin-toggle]').forEach((btn) =>
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const sessionId = btn.getAttribute('data-chat-pin-toggle');
      if (sessionId) {
        store.togglePinChatSession(sessionId);
      }
    })
  );

  listContainer.querySelectorAll('[data-chat-rename-start]').forEach((btn) =>
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const sessionId = btn.getAttribute('data-chat-rename-start');
      if (!sessionId) return;
      store.setUI({
        chatRenamingSessionId: sessionId,
        chatDeletingSessionId: null,
        chatConfirmClearAll: false,
      });
    })
  );

  listContainer.querySelectorAll('[data-chat-rename-input]').forEach((inputEl) => {
    const sessionId = inputEl.getAttribute('data-chat-rename-input');
    inputEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        store.renameChatSession(sessionId, inputEl.value);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        store.setUI({ chatRenamingSessionId: null });
      }
    });
  });

  listContainer.querySelectorAll('[data-chat-rename-save]').forEach((btn) =>
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const sessionId = btn.getAttribute('data-chat-rename-save');
      const row = btn.closest('[data-chat-session-row]');
      const inputEl = row?.querySelector('[data-chat-rename-input]');
      store.renameChatSession(sessionId, inputEl?.value || '');
    })
  );

  listContainer.querySelectorAll('[data-chat-rename-cancel]').forEach((btn) =>
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      store.setUI({ chatRenamingSessionId: null });
    })
  );

  listContainer.querySelectorAll('[data-chat-delete-ask]').forEach((btn) =>
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const sessionId = btn.getAttribute('data-chat-delete-ask');
      if (!sessionId) return;
      store.setUI({
        chatDeletingSessionId: sessionId,
        chatRenamingSessionId: null,
        chatConfirmClearAll: false,
      });
    })
  );

  listContainer.querySelectorAll('[data-chat-delete-confirm]').forEach((btn) =>
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const sessionId = btn.getAttribute('data-chat-delete-confirm');
      if (sessionId) {
        store.deleteChatSession(sessionId);
      }
    })
  );

  listContainer.querySelectorAll('[data-chat-delete-cancel]').forEach((btn) =>
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      store.setUI({ chatDeletingSessionId: null });
    })
  );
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

  // Manage Winter Snowfall + Snowman Game canvas lifecycle strictly (0% CPU/GPU whenever closed or Winter Mode OFF)
  if (winterFadeOutTimer) {
    clearTimeout(winterFadeOutTimer);
    winterFadeOutTimer = null;
  }
  const activeWinterMode = loadWinterModePref();
  const initialSnowCanvas =
    isOpen && activeWinterMode ? root.querySelector('#winter-snowfall-canvas') : null;
  const initialHitboxLayer =
    isOpen && activeWinterMode ? root.querySelector('#winter-snow-hitbox') : null;
  if (initialSnowCanvas) {
    winterSnowmanController.start({
      canvas: initialSnowCanvas,
      hitboxLayer: initialHitboxLayer,
      onHint: (text) => showWinterSnowmanHint(text, 2800),
    });
    if (!winterInitialHintShownThisSession) {
      winterInitialHintShownThisSession = true;
      showWinterSnowmanHint(SNOWMAN_HINTS.INITIAL, 3200);
    }
  } else {
    winterSnowmanController.stop({ keepEngineState: false });
    clearWinterSnowmanHint();
  }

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

  // Sync AI Copilot winter toggle whenever Smart Recipe Finder toggles winter mode
  if (!chatWinterSyncBound && typeof window !== 'undefined') {
    chatWinterSyncBound = true;
    window.addEventListener(WINTER_MODE_EVENT_NAME, (e) => {
      if (e?.detail?.source === 'copilot') return;
      const enabled =
        typeof e?.detail?.enabled === 'boolean' ? e.detail.enabled : loadWinterModePref();
      applyChatbotWinterModeState(enabled);
    });
  }

  // Rule B: Entering 100% Full-Screen automatically opens the full Left History Sidebar on desktop (>= 768px)
  const toggleFullPageMode = () => {
    const latest = store.getUI();
    const nextFullPage = !latest.chatFullPage;
    syncChatbotBodyLock(Boolean(latest.chatOpen) && nextFullPage);
    if (nextFullPage) {
      store.loadChatSessions();
      store.setUI({
        chatFullPage: true,
        chatExpanded: true,
        chatSidebarOpen: true,
        chatDrawerOpen: false,
        chatSidebarSectionFocus: null,
      });
    } else {
      store.setUI({
        chatFullPage: false,
        chatExpanded: false,
        chatDrawerOpen: false,
        chatSidebarSectionFocus: null,
        chatRenamingSessionId: null,
        chatDeletingSessionId: null,
        chatConfirmClearAll: false,
      });
    }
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
      chatDrawerOpen: false,
    });
    if (nextOpen) {
      store.loadChatSessions();
    }
  });

  root.querySelector('[data-action="close-chat"]')?.addEventListener('click', () => {
    syncChatbotBodyLock(false);
    store.setUI({
      chatOpen: false,
      chatFullPage: false,
      chatExpanded: false,
      chatDrawerOpen: false,
      chatSidebarSectionFocus: null,
      chatRenamingSessionId: null,
      chatDeletingSessionId: null,
      chatConfirmClearAll: false,
    });
  });

  root.querySelector('[data-action="toggle-chat-expand"]')?.addEventListener('click', () => {
    toggleFullPageMode();
  });

  // Mobile-only (< 768px) Full-Screen Slide-Over Drawer Toggle
  root.querySelector('[data-action="toggle-mobile-history-drawer"]')?.addEventListener('click', () => {
    store.loadChatSessions();
    store.setChatDrawerOpen(!store.getUI().chatDrawerOpen);
  });

  // Expanded Sidebar Collapse Toggle -> collapses into ChatGPT-style Mini Icon Rail
  root.querySelectorAll('[data-action="toggle-chat-sidebar"]').forEach((btn) =>
    btn.addEventListener('click', () => {
      pulseSidebarSectionFocus(null);
      store.setChatSidebarOpen(!store.getUI().chatSidebarOpen);
    })
  );

  // Mini Icon Rail Actions (Rule D)
  root.querySelector('[data-action="rail-expand-sidebar"]')?.addEventListener('click', () => {
    store.loadChatSessions();
    pulseSidebarSectionFocus(null);
    store.setChatSidebarOpen(true);
  });

  root.querySelector('[data-action="rail-open-search"]')?.addEventListener('click', () => {
    store.loadChatSessions();
    pulseSidebarSectionFocus(null);
    store.setChatSidebarOpen(true);
    requestAnimationFrame(() => {
      const searchEl = document.querySelector(
        '[data-chat-history-mode="sidebar"] [data-chat-history-search]'
      );
      searchEl?.focus();
    });
  });

  root.querySelector('[data-action="rail-open-pinned"]')?.addEventListener('click', () => {
    store.loadChatSessions();
    pulseSidebarSectionFocus('pinned');
    store.setChatSidebarOpen(true);
    requestAnimationFrame(() => {
      const listEl = document.querySelector(
        '[data-chat-history-mode="sidebar"] [data-chat-history-list]'
      );
      const section = listEl?.querySelector('[data-chat-section="pinned"]');
      if (listEl && section) {
        const targetTop = Math.max(0, section.offsetTop - listEl.offsetTop - 8);
        listEl.scrollTo({ top: targetTop, behavior: 'smooth' });
      }
    });
  });

  root.querySelector('[data-action="rail-open-recent"]')?.addEventListener('click', () => {
    store.loadChatSessions();
    pulseSidebarSectionFocus('recent');
    store.setChatSidebarOpen(true);
    requestAnimationFrame(() => {
      const listEl = document.querySelector(
        '[data-chat-history-mode="sidebar"] [data-chat-history-list]'
      );
      const section = listEl?.querySelector('[data-chat-section="recent"]');
      if (listEl && section) {
        const targetTop = Math.max(0, section.offsetTop - listEl.offsetTop - 8);
        listEl.scrollTo({ top: targetTop, behavior: 'smooth' });
      }
    });
  });

  root.querySelectorAll('[data-action="close-chat-drawer"]').forEach((el) =>
    el.addEventListener('click', () => {
      store.setChatDrawerOpen(false);
    })
  );

  root.querySelectorAll('[data-action="new-chat-session"]').forEach((btn) =>
    btn.addEventListener('click', () => {
      chatInputDraft = '';
      store.startNewChatSession();
    })
  );

  // Inline Live Search Filtering inside Expanded Sidebar & Mobile Drawer (preserves focus & cursor)
  root.querySelectorAll('[data-chat-history-search]').forEach((searchInput) => {
    const surface = searchInput.closest('[data-chat-history-surface]');
    const clearBtn = surface?.querySelector('[data-action="clear-chat-search"]');

    const applyLiveFilter = (rawVal) => {
      const val = String(rawVal || '');
      store.getUI().chatSearchQuery = val;
      if (clearBtn) {
        clearBtn.classList.toggle('hidden', !val);
        clearBtn.classList.toggle('flex', Boolean(val));
      }
      const listEl = surface?.querySelector('[data-chat-history-list]');
      if (listEl) {
        listEl.innerHTML = renderChatHistoryListHtml(store.getState(), store.getUI(), val);
        bindChatHistoryListEvents(listEl);
      }
    };

    searchInput.addEventListener('input', (e) => {
      applyLiveFilter(e.target.value);
    });

    searchInput.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        searchInput.value = '';
        applyLiveFilter('');
        searchInput.blur();
      }
    });

    clearBtn?.addEventListener('click', () => {
      searchInput.value = '';
      applyLiveFilter('');
      searchInput.focus();
    });
  });

  // Bind session list actions (Select, Pin/Unpin, Rename, Delete)
  root.querySelectorAll('[data-chat-history-list]').forEach((listEl) => {
    bindChatHistoryListEvents(listEl);
  });

  // Auto-focus inline rename input when active
  if (ui.chatRenamingSessionId) {
    const renameInput = root.querySelector(
      `[data-chat-rename-input="${CSS.escape ? CSS.escape(ui.chatRenamingSessionId) : ui.chatRenamingSessionId}"]`
    );
    if (renameInput) {
      requestAnimationFrame(() => {
        if (renameInput.isConnected) {
          renameInput.focus();
          renameInput.select();
        }
      });
    }
  }

  // Clear All History (Inline Confirmation)
  root.querySelectorAll('[data-action="chat-clear-all-ask"]').forEach((btn) =>
    btn.addEventListener('click', () => {
      store.setUI({
        chatConfirmClearAll: true,
        chatDeletingSessionId: null,
        chatRenamingSessionId: null,
      });
    })
  );

  root.querySelectorAll('[data-action="chat-clear-all-cancel"]').forEach((btn) =>
    btn.addEventListener('click', () => {
      store.setUI({ chatConfirmClearAll: false });
    })
  );

  root.querySelectorAll('[data-action="chat-clear-all-confirm"]').forEach((btn) =>
    btn.addEventListener('click', () => {
      chatInputDraft = '';
      store.clearAllChatSessions();
    })
  );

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

  // Double-click anywhere on the chatbot panel (guarded against interactive controls, sidebar & mini rail) toggles Full-Page mode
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
    showToast('Started a fresh chat');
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

  // Multi-line Auto-Expanding Floating Pill Composer + Winter Snowfall Toggle
  const winterToggleBtn = root.querySelector('[data-action="toggle-winter-mode"]');
  const input = root.querySelector('#assistant-input');
  const sendBtn = root.querySelector('#assistant-send-btn');
  const form = root.querySelector('#assistant-form');

  winterToggleBtn?.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    const nextWinter = !loadWinterModePref();
    emitWinterModeChange(nextWinter, 'copilot');
    applyChatbotWinterModeState(nextWinter);
  });

  const syncSendButtonState = () => {
    if (!sendBtn || !input) return;
    const hasText = Boolean(String(input.value || '').trim());
    const isTyping = Boolean(store.getUI().chatTyping);
    sendBtn.disabled = isTyping || !hasText;
    sendBtn.classList.toggle('hidden', !hasText);
    sendBtn.classList.toggle('flex', hasText);
    const voiceAgentBtn = root.querySelector('#assistant-voice-agent-btn');
    if (voiceAgentBtn) {
      voiceAgentBtn.classList.toggle('hidden', hasText);
      voiceAgentBtn.classList.toggle('flex', !hasText);
      voiceAgentBtn.disabled = isTyping;
    }
  };

  // Fail-safe Voice Dictation & Hands-Free Voice Agent button listeners
  try {
    root.querySelector('#assistant-mic-btn')?.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      startInlineDictation();
    });
    root.querySelector('#assistant-voice-agent-btn')?.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (inlineVoiceState !== 'idle') {
        cancelInlineDictation();
      }
      openVoiceAgent();
    });
    if (inlineVoiceState !== 'idle') {
      bindInlineDictationBarEvents(root);
    }
  } catch {
    // Fail-safe: never disrupt normal chatbot binding
  }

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
