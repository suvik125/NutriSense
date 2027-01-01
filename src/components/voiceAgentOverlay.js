// src/components/voiceAgentOverlay.js
// Full-Screen Hands-Free Voice Agent Portal mounted directly on document.body (z-[10050]).
// 100% isolated from #app full-DOM re-renders so active audio, Voice Orb canvas, and VAD loops
// stay buttery-smooth while NutriSense's 12 live app-control actions execute underneath.

import { store } from '../state/store.js';
import { showToast } from './toast.js';
import { classifySystemActionPill } from '../utils/chatbotLayout.js';
import {
  VOICE_OPTIONS,
  classifyVoiceOverlayAction,
  loadVoicePrefs,
  sanitizeTextForSpeech,
  saveVoicePrefs,
} from '../utils/voiceSpeech.js';
import {
  advanceTurnId,
  createTurnAbortController,
  getActiveTurnId,
  isMicrophoneSupported,
  releaseActiveMicrophone,
  setVoiceOverlayActive,
  speakAssistantReply,
  startMicrophoneRecording,
  stopAllPlayback,
  stopAllVoiceActivity,
  transcribeAudioBlob,
  unlockAudioPlayback,
} from '../services/voiceAudioEngine.js';

const OVERLAY_ID = 'nutrisense-voice-overlay';

let overlayEl = null;
let prevBodyOverflow = '';
let orbRafId = 0;
let currentRecorder = null;

// Reactive module state for the portal
let agentState = 'IDLE'; // 'IDLE' | 'LISTENING' | 'THINKING' | 'SPEAKING' | 'MUTED'
let voicePrefs = loadVoicePrefs();
let settingsOpen = false;
let orbAmplitude = 0;
let smoothAmplitude = 0;
let activeTtsProvider = '';
let lastUserCaption = '';
let lastAssistantCaption = '';
let lastExecutedActions = [];
let pendingViewCta = '';
let statusErrorText = '';

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function isVoiceAgentOpen() {
  return Boolean(overlayEl && overlayEl.isConnected);
}

function getActionChipClasses(tone) {
  switch (tone) {
    case 'emerald':
      return 'bg-emerald-500/15 border-emerald-400/35 text-emerald-200';
    case 'cyan':
      return 'bg-cyan-500/15 border-cyan-400/35 text-cyan-200';
    case 'amber':
      return 'bg-amber-500/15 border-amber-400/35 text-amber-200';
    case 'violet':
      return 'bg-violet-500/15 border-violet-400/35 text-violet-200';
    case 'lime':
    default:
      return 'bg-[#B8FF2C]/15 border-[#B8FF2C]/35 text-[#D8FF8A]';
  }
}

function getStateStatusMeta() {
  switch (agentState) {
    case 'LISTENING':
      return {
        label: voicePrefs.autoListen ? 'Listening · Speak naturally' : 'Listening · Tap orb when done',
        dotClass: 'bg-[#B8FF2C] shadow-[0_0_10px_#B8FF2C]',
      };
    case 'THINKING':
      return {
        label: 'Thinking...',
        dotClass: 'bg-cyan-400 shadow-[0_0_10px_#22D3EE]',
      };
    case 'SPEAKING':
      return {
        label: 'Speaking · Tap orb to interrupt',
        dotClass: 'bg-emerald-400 shadow-[0_0_10px_#34D399]',
      };
    case 'MUTED':
      return {
        label: 'Microphone muted · Type below or unmute',
        dotClass: 'bg-rose-400',
      };
    case 'IDLE':
    default:
      return {
        label: 'Tap orb to speak',
        dotClass: 'bg-zinc-400',
      };
  }
}

function syncOverlayUI() {
  if (!overlayEl || !overlayEl.isConnected) return;

  const { label, dotClass } = getStateStatusMeta();
  const statusDot = overlayEl.querySelector('#voice-agent-status-dot');
  const statusLabel = overlayEl.querySelector('#voice-agent-status-label');
  const errorLine = overlayEl.querySelector('#voice-agent-error');
  const providerPill = overlayEl.querySelector('#voice-agent-provider-pill');
  const captionsBtn = overlayEl.querySelector('#voice-agent-captions-btn');
  const captionsBox = overlayEl.querySelector('#voice-agent-captions-box');
  const actionsWrap = overlayEl.querySelector('#voice-agent-actions-wrap');
  const muteBtn = overlayEl.querySelector('#voice-agent-mute-btn');
  const orbBtn = overlayEl.querySelector('#voice-orb-btn');
  const settingsPanel = overlayEl.querySelector('#voice-agent-settings-popover');
  const settingsBtn = overlayEl.querySelector('#voice-agent-settings-btn');

  overlayEl.setAttribute('data-voice-state', agentState.toLowerCase());

  if (statusDot) {
    statusDot.className = `w-2 h-2 rounded-full transition-colors duration-200 ${dotClass}`;
  }
  if (statusLabel) {
    statusLabel.textContent = label;
  }
  if (errorLine) {
    errorLine.textContent = statusErrorText || '';
    errorLine.classList.toggle('hidden', !statusErrorText);
  }
  if (providerPill) {
    if (activeTtsProvider === 'neural') {
      providerPill.textContent = `Neural · ${voicePrefs.voice}`;
      providerPill.classList.remove('hidden');
    } else if (activeTtsProvider === 'browser-fallback') {
      providerPill.textContent = 'Browser Voice (Auto-Fallback)';
      providerPill.classList.remove('hidden');
    } else if (activeTtsProvider === 'browser') {
      providerPill.textContent = 'Fast Browser Voice';
      providerPill.classList.remove('hidden');
    } else {
      providerPill.classList.add('hidden');
    }
  }

  if (captionsBtn) {
    captionsBtn.setAttribute('aria-pressed', voicePrefs.captions ? 'true' : 'false');
    captionsBtn.classList.toggle('bg-[#B8FF2C]/15', voicePrefs.captions);
    captionsBtn.classList.toggle('text-[#B8FF2C]', voicePrefs.captions);
    captionsBtn.classList.toggle('border-[#B8FF2C]/35', voicePrefs.captions);
    captionsBtn.classList.toggle('bg-white/[0.06]', !voicePrefs.captions);
    captionsBtn.classList.toggle('text-zinc-300', !voicePrefs.captions);
    captionsBtn.classList.toggle('border-white/10', !voicePrefs.captions);
  }

  if (captionsBox) {
    const shouldShow = voicePrefs.captions && (lastUserCaption || lastAssistantCaption);
    captionsBox.classList.toggle('hidden', !shouldShow);
    if (shouldShow) {
      captionsBox.innerHTML = `
        ${
          lastUserCaption
            ? `<p class="text-xs text-zinc-400 leading-relaxed mb-1.5"><span class="font-semibold text-zinc-300">You:</span> ${escapeHtml(lastUserCaption)}</p>`
            : ''
        }
        ${
          lastAssistantCaption
            ? `<p class="text-sm text-zinc-100 leading-relaxed font-medium">${escapeHtml(lastAssistantCaption)}</p>`
            : ''
        }
      `;
    }
  }

  if (actionsWrap) {
    const hasChips = lastExecutedActions.length > 0 || Boolean(pendingViewCta);
    actionsWrap.classList.toggle('hidden', !hasChips);
    if (hasChips) {
      const chipsHtml = lastExecutedActions
        .slice(0, 3)
        .map((act) => {
          const pill = classifySystemActionPill(act);
          return `<span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-semibold ${getActionChipClasses(pill.tone)}">✓ ${escapeHtml(pill.label)}</span>`;
        })
        .join('');
      const ctaHtml = pendingViewCta
        ? `<button type="button" data-voice-view-now class="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[#B8FF2C] hover:bg-[#A8E51B] text-zinc-950 text-[11px] font-bold transition-colors cursor-pointer shadow-[0_0_16px_rgba(184,255,44,0.3)]">${escapeHtml(pendingViewCta)}</button>`
        : '';
      actionsWrap.innerHTML = `${chipsHtml}${ctaHtml}`;
      actionsWrap.querySelector('[data-voice-view-now]')?.addEventListener('click', () => {
        closeVoiceAgent();
      });
    }
  }

  if (muteBtn) {
    const isMuted = agentState === 'MUTED';
    muteBtn.setAttribute('aria-pressed', isMuted ? 'true' : 'false');
    muteBtn.setAttribute('aria-label', isMuted ? 'Unmute microphone' : 'Mute microphone');
    muteBtn.title = isMuted ? 'Unmute microphone' : 'Mute microphone';
    muteBtn.className = isMuted
      ? 'w-12 h-12 rounded-full bg-rose-500/20 border border-rose-400/50 text-rose-300 hover:bg-rose-500/30 flex items-center justify-center shrink-0 transition-all cursor-pointer'
      : 'w-12 h-12 rounded-full bg-white/[0.08] border border-white/15 text-zinc-100 hover:bg-white/[0.14] flex items-center justify-center shrink-0 transition-all cursor-pointer';
    muteBtn.innerHTML = isMuted
      ? `<svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="2" y1="2" x2="22" y2="22"/><path d="M18.89 13.23A7.12 7.12 0 0 0 19 12v-2"/><path d="M5 10v2a7 7 0 0 0 12 5"/><path d="M15 9.34V5a3 3 0 0 0-5.68-1.33"/><path d="M9 9v3a3 3 0 0 0 5.12 2.12"/><line x1="12" y1="19" x2="12" y2="22"/></svg>`
      : `<svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="22"/></svg>`;
  }

  if (orbBtn) {
    orbBtn.setAttribute(
      'aria-label',
      agentState === 'LISTENING'
        ? 'Stop listening and send'
        : agentState === 'SPEAKING'
          ? 'Interrupt speaking and listen'
          : 'Start listening'
    );
  }

  if (settingsPanel) {
    settingsPanel.classList.toggle('hidden', !settingsOpen);
    if (settingsOpen) {
      renderSettingsPopoverContents(settingsPanel);
    }
  }
  if (settingsBtn) {
    settingsBtn.setAttribute('aria-expanded', settingsOpen ? 'true' : 'false');
  }
}

function renderSettingsPopoverContents(panel) {
  const voiceChips = VOICE_OPTIONS.map((v) => {
    const active = voicePrefs.voice === v.id;
    return `
      <button
        type="button"
        data-voice-set-voice="${v.id}"
        class="px-2.5 py-1.5 rounded-xl text-left border transition-all cursor-pointer ${
          active
            ? 'bg-[#B8FF2C]/15 border-[#B8FF2C]/50 text-[#D8FF8A]'
            : 'bg-white/[0.04] border-white/10 text-zinc-300 hover:bg-white/[0.08]'
        }"
      >
        <div class="text-xs font-bold leading-tight">${escapeHtml(v.label)}</div>
        <div class="text-[10px] text-zinc-400 leading-tight mt-0.5">${escapeHtml(v.tagline)}</div>
      </button>
    `;
  }).join('');

  const langChoices = [
    { id: 'auto', label: 'Auto' },
    { id: 'bn-BD', label: 'বাংলা' },
    { id: 'en-US', label: 'English' },
  ]
    .map((l) => {
      const active = voicePrefs.language === l.id;
      return `
        <button
          type="button"
          data-voice-set-lang="${l.id}"
          class="flex-1 py-1.5 px-2 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
            active
              ? 'bg-[#B8FF2C] border-[#B8FF2C] text-zinc-950'
              : 'bg-white/[0.04] border-white/10 text-zinc-300 hover:bg-white/[0.08]'
          }"
        >${escapeHtml(l.label)}</button>
      `;
    })
    .join('');

  const renderToggleRow = (key, title, subtitle, checked) => `
    <button
      type="button"
      role="switch"
      aria-checked="${checked ? 'true' : 'false'}"
      data-voice-toggle="${key}"
      class="w-full flex items-center justify-between gap-3 py-2 text-left cursor-pointer group"
    >
      <div class="min-w-0">
        <div class="text-xs font-semibold text-zinc-100 group-hover:text-white">${escapeHtml(title)}</div>
        <div class="text-[10.5px] text-zinc-400 leading-snug">${escapeHtml(subtitle)}</div>
      </div>
      <span class="relative inline-flex h-5 w-9 shrink-0 rounded-full transition-colors ${
        checked ? 'bg-[#B8FF2C]' : 'bg-white/15'
      }">
        <span class="inline-block h-4 w-4 rounded-full bg-zinc-950 shadow transform transition-transform mt-0.5 ${
          checked ? 'translate-x-4' : 'translate-x-0.5'
        }"></span>
      </span>
    </button>
  `;

  panel.innerHTML = `
    <div class="space-y-3.5">
      <div>
        <div class="text-[11px] font-bold uppercase tracking-wider text-zinc-400 mb-1.5">Speech Output ($0)</div>
        <div class="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            data-voice-set-mode="neural"
            class="py-1.5 px-2.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
              voicePrefs.ttsMode === 'neural'
                ? 'bg-[#B8FF2C] border-[#B8FF2C] text-zinc-950'
                : 'bg-white/[0.04] border-white/10 text-zinc-300 hover:bg-white/[0.08]'
            }"
          >Neural (Gemini)</button>
          <button
            type="button"
            data-voice-set-mode="browser"
            class="py-1.5 px-2.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
              voicePrefs.ttsMode === 'browser'
                ? 'bg-[#B8FF2C] border-[#B8FF2C] text-zinc-950'
                : 'bg-white/[0.04] border-white/10 text-zinc-300 hover:bg-white/[0.08]'
            }"
          >Fast Browser</button>
        </div>
      </div>

      <div>
        <div class="text-[11px] font-bold uppercase tracking-wider text-zinc-400 mb-1.5">Neural Voice</div>
        <div class="grid grid-cols-2 gap-1.5">${voiceChips}</div>
      </div>

      <div>
        <div class="text-[11px] font-bold uppercase tracking-wider text-zinc-400 mb-1.5">Language Hint</div>
        <div class="flex gap-1.5">${langChoices}</div>
      </div>

      <div class="border-t border-white/10 pt-2 divide-y divide-white/[0.06]">
        ${renderToggleRow('captions', 'Live Captions', 'Show transcript & AI reply on screen', voicePrefs.captions)}
        ${renderToggleRow('autoListen', 'Auto-Listen (VAD)', 'Detect pause & reply hands-free', voicePrefs.autoListen)}
        ${renderToggleRow('handsFreeBargeIn', 'Hands-Free Barge-In', 'Resume listening right after speech', voicePrefs.handsFreeBargeIn)}
      </div>
    </div>
  `;

  panel.querySelectorAll('[data-voice-set-voice]').forEach((btn) =>
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      voicePrefs = saveVoicePrefs({ voice: btn.getAttribute('data-voice-set-voice') });
      syncOverlayUI();
    })
  );
  panel.querySelectorAll('[data-voice-set-mode]').forEach((btn) =>
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      voicePrefs = saveVoicePrefs({ ttsMode: btn.getAttribute('data-voice-set-mode') });
      syncOverlayUI();
    })
  );
  panel.querySelectorAll('[data-voice-set-lang]').forEach((btn) =>
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      voicePrefs = saveVoicePrefs({ language: btn.getAttribute('data-voice-set-lang') });
      syncOverlayUI();
    })
  );
  panel.querySelectorAll('[data-voice-toggle]').forEach((btn) =>
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const key = btn.getAttribute('data-voice-toggle');
      if (key) {
        voicePrefs = saveVoicePrefs({ [key]: !voicePrefs[key] });
        syncOverlayUI();
      }
    })
  );
}

function startOrbCanvasLoop() {
  if (orbRafId) cancelAnimationFrame(orbRafId);
  let t = 0;
  let lastDrawAt = 0;

  const draw = (nowMs = 0) => {
    if (!overlayEl || !overlayEl.isConnected) {
      orbRafId = 0;
      return;
    }
    const minFrameGap = 33;
    if (nowMs && nowMs - lastDrawAt < minFrameGap) {
      orbRafId = requestAnimationFrame(draw);
      return;
    }
    lastDrawAt = nowMs;

    const canvas = overlayEl.querySelector('#voice-orb-canvas');
    if (canvas) {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const cssSize = 220;
      if (canvas.width !== cssSize * dpr || canvas.height !== cssSize * dpr) {
        canvas.width = cssSize * dpr;
        canvas.height = cssSize * dpr;
      }
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, cssSize, cssSize);

        t += agentState === 'THINKING' ? 0.055 : agentState === 'SPEAKING' ? 0.042 : 0.025;
        smoothAmplitude += (orbAmplitude - smoothAmplitude) * 0.18;

        const cx = cssSize / 2;
        const cy = cssSize / 2;
        const breath = Math.sin(t) * 3.2;
        const baseRadius = 56 + breath + smoothAmplitude * 24;

        // Color palette adapts subtly per state while staying true to NutriSense lime/emerald/cyan
        let primaryRgb = '184, 255, 44';
        let secondaryRgb = '16, 185, 129';
        if (agentState === 'THINKING') {
          primaryRgb = '34, 211, 238';
          secondaryRgb = '184, 255, 44';
        } else if (agentState === 'SPEAKING') {
          primaryRgb = '52, 211, 153';
          secondaryRgb = '184, 255, 44';
        } else if (agentState === 'MUTED') {
          primaryRgb = '113, 148, 128';
          secondaryRgb = '39, 64, 54';
        }

        // Outer ambient halo
        const halo = ctx.createRadialGradient(cx, cy, baseRadius * 0.35, cx, cy, baseRadius * 1.75);
        halo.addColorStop(0, `rgba(${primaryRgb}, ${0.34 + smoothAmplitude * 0.25})`);
        halo.addColorStop(0.55, `rgba(${secondaryRgb}, ${0.14 + smoothAmplitude * 0.1})`);
        halo.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(cx, cy, baseRadius * 1.75, 0, Math.PI * 2);
        ctx.fill();

        // Organic fluid wave rings
        const ringCount = agentState === 'MUTED' ? 1 : 3;
        for (let r = 0; r < ringCount; r += 1) {
          ctx.beginPath();
          const ringBase = baseRadius * (0.86 + r * 0.14);
          const steps = 64;
          for (let i = 0; i <= steps; i += 1) {
            const angle = (i / steps) * Math.PI * 2;
            const wave =
              Math.sin(angle * (3 + r) + t * (1.4 + r * 0.5)) * (3 + smoothAmplitude * 11) +
              Math.cos(angle * 5 - t * 1.1) * (1.8 + smoothAmplitude * 5);
            const rad = ringBase + wave;
            const x = cx + Math.cos(angle) * rad;
            const y = cy + Math.sin(angle) * rad;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.closePath();
          ctx.strokeStyle = `rgba(${r % 2 === 0 ? primaryRgb : secondaryRgb}, ${0.35 - r * 0.08 + smoothAmplitude * 0.25})`;
          ctx.lineWidth = r === 0 ? 2.2 : 1.4;
          ctx.stroke();
        }

        // Core luminous sphere
        const coreGrad = ctx.createRadialGradient(
          cx - baseRadius * 0.24,
          cy - baseRadius * 0.26,
          baseRadius * 0.08,
          cx,
          cy,
          baseRadius
        );
        coreGrad.addColorStop(0, `rgba(255, 255, 255, ${agentState === 'MUTED' ? 0.25 : 0.88})`);
        coreGrad.addColorStop(0.32, `rgba(${primaryRgb}, ${agentState === 'MUTED' ? 0.35 : 0.85})`);
        coreGrad.addColorStop(0.8, `rgba(${secondaryRgb}, ${agentState === 'MUTED' ? 0.25 : 0.72})`);
        coreGrad.addColorStop(1, `rgba(${secondaryRgb}, 0.15)`);

        ctx.fillStyle = coreGrad;
        ctx.beginPath();
        ctx.arc(cx, cy, baseRadius * 0.88, 0, Math.PI * 2);
        ctx.fill();

        // Thinking orbital spark
        if (agentState === 'THINKING') {
          const ox = cx + Math.cos(t * 2.4) * (baseRadius + 10);
          const oy = cy + Math.sin(t * 2.4) * (baseRadius + 10);
          ctx.fillStyle = '#B8FF2C';
          ctx.beginPath();
          ctx.arc(ox, oy, 4, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    orbRafId = requestAnimationFrame(draw);
  };

  orbRafId = requestAnimationFrame(draw);
}

async function runVoiceTurnWithTranscript(transcript, turnId) {
  if (!isVoiceAgentOpen() || turnId !== getActiveTurnId()) return;

  const trimmed = String(transcript || '').trim();
  if (!trimmed) {
    agentState = 'IDLE';
    orbAmplitude = 0;
    statusErrorText = 'Didn’t catch that — tap the orb to speak again.';
    syncOverlayUI();
    return;
  }

  statusErrorText = '';
  lastUserCaption = trimmed;
  lastAssistantCaption = '';
  lastExecutedActions = [];
  pendingViewCta = '';
  agentState = 'THINKING';
  orbAmplitude = 0.22;
  syncOverlayUI();

  let result;
  try {
    result = await store.sendChatMessage(trimmed, { voiceMode: true });
  } catch {
    result = null;
  }

  if (!isVoiceAgentOpen() || turnId !== getActiveTurnId()) return;

  if (!result || !result.text) {
    agentState = 'IDLE';
    orbAmplitude = 0;
    statusErrorText = 'NutriSense is busy right now. Please tap the orb to retry.';
    syncOverlayUI();
    return;
  }

  const replyText = String(result.text || '').trim();
  const executedActions = Array.isArray(result.meta?.actionsExecuted)
    ? result.meta.actionsExecuted
    : [];
  const pdfAction = result.meta?.pdfAction || null;
  const actionRouting = classifyVoiceOverlayAction(executedActions, pdfAction);

  lastAssistantCaption = sanitizeTextForSpeech(replyText) || replyText;
  lastExecutedActions = executedActions;
  pendingViewCta =
    actionRouting.behavior === 'show_view_cta' || actionRouting.behavior === 'auto_close_after_speech'
      ? actionRouting.ctaLabel
      : '';

  agentState = 'SPEAKING';
  syncOverlayUI();

  await speakAssistantReply(replyText, {
    turnId,
    prefs: voicePrefs,
    onProvider: (provider) => {
      if (turnId !== getActiveTurnId()) return;
      activeTtsProvider = provider;
      syncOverlayUI();
    },
    onAmplitude: (level) => {
      if (turnId !== getActiveTurnId()) return;
      orbAmplitude = level;
    },
  });

  if (!isVoiceAgentOpen() || turnId !== getActiveTurnId()) return;

  orbAmplitude = 0;

  // Auto-close smoothly after confirmation speech for visual modals / PDF print views
  if (actionRouting.behavior === 'auto_close_after_speech') {
    closeVoiceAgent();
    return;
  }

  // Hands-Free Auto-Listen continuation if enabled & mic not muted
  if (voicePrefs.autoListen && voicePrefs.handsFreeBargeIn && isMicrophoneSupported()) {
    await startListeningTurn();
  } else {
    agentState = 'IDLE';
    syncOverlayUI();
  }
}

async function finalizeListeningTurn(turnId) {
  if (!currentRecorder || turnId !== getActiveTurnId()) return;

  const rec = currentRecorder;
  currentRecorder = null;
  agentState = 'THINKING';
  orbAmplitude = 0.18;
  syncOverlayUI();

  const recorded = await rec.stop();
  if (!isVoiceAgentOpen() || turnId !== getActiveTurnId()) return;

  if (recorded?.cancelled || !recorded?.blob || recorded.durationMs < 320 || recorded.peakRms < 0.004) {
    agentState = 'IDLE';
    orbAmplitude = 0;
    statusErrorText = 'No speech detected — tap the orb and speak clearly.';
    syncOverlayUI();
    return;
  }

  const { controller, release } = createTurnAbortController();
  try {
    const sttRes = await transcribeAudioBlob(recorded.blob, {
      language: voicePrefs.language,
      signal: controller.signal,
    });
    if (!isVoiceAgentOpen() || turnId !== getActiveTurnId()) return;
    await runVoiceTurnWithTranscript(sttRes?.text || '', turnId);
  } catch (err) {
    if (err?.name === 'AbortError' || turnId !== getActiveTurnId()) return;
    agentState = 'IDLE';
    orbAmplitude = 0;
    statusErrorText = String(err?.message || 'Could not transcribe audio. Please try again.');
    syncOverlayUI();
  } finally {
    release();
  }
}

async function startListeningTurn() {
  if (!isVoiceAgentOpen()) return;

  unlockAudioPlayback();
  const turnId = advanceTurnId();
  stopAllPlayback();
  releaseActiveMicrophone();
  currentRecorder = null;
  statusErrorText = '';

  if (!isMicrophoneSupported()) {
    agentState = 'MUTED';
    statusErrorText = 'Microphone is unavailable here. You can still type below.';
    syncOverlayUI();
    return;
  }

  agentState = 'LISTENING';
  orbAmplitude = 0.08;
  syncOverlayUI();

  try {
    currentRecorder = await startMicrophoneRecording({
      vadEnabled: voicePrefs.autoListen,
      onLevel: (level) => {
        if (turnId === getActiveTurnId() && agentState === 'LISTENING') {
          orbAmplitude = level;
        }
      },
      onAutoStop: () => {
        if (turnId === getActiveTurnId() && agentState === 'LISTENING') {
          finalizeListeningTurn(turnId);
        }
      },
    });
  } catch (err) {
    if (turnId !== getActiveTurnId()) return;
    agentState = 'MUTED';
    orbAmplitude = 0;
    statusErrorText = String(err?.message || 'Microphone access failed.');
    syncOverlayUI();
  }
}

function handleOrbClick() {
  unlockAudioPlayback();
  if (agentState === 'LISTENING') {
    finalizeListeningTurn(getActiveTurnId());
    return;
  }
  if (agentState === 'SPEAKING' || agentState === 'THINKING') {
    // Immediate barge-in: abort current turn and start listening cleanly
    startListeningTurn();
    return;
  }
  // IDLE or MUTED -> begin listening
  startListeningTurn();
}

function handleMuteToggle() {
  if (agentState === 'MUTED') {
    startListeningTurn();
    return;
  }
  advanceTurnId();
  stopAllPlayback();
  if (currentRecorder) {
    currentRecorder.cancel();
    currentRecorder = null;
  }
  releaseActiveMicrophone();
  agentState = 'MUTED';
  orbAmplitude = 0;
  statusErrorText = '';
  syncOverlayUI();
}

export function closeVoiceAgent() {
  if (currentRecorder) {
    currentRecorder.cancel();
    currentRecorder = null;
  }
  stopAllVoiceActivity();
  setVoiceOverlayActive(false);

  if (orbRafId) {
    cancelAnimationFrame(orbRafId);
    orbRafId = 0;
  }

  if (overlayEl) {
    overlayEl.remove();
    overlayEl = null;
  }

  settingsOpen = false;
  agentState = 'IDLE';
  orbAmplitude = 0;
  smoothAmplitude = 0;
  activeTtsProvider = '';
  statusErrorText = '';

  // Restore document body overflow without breaking Full-Page chatbot lock
  const ui = store.getUI?.();
  if (ui?.chatOpen && ui?.chatFullPage) {
    document.body.style.overflow = 'hidden';
  } else {
    document.body.style.overflow = prevBodyOverflow || '';
  }
}

export function openVoiceAgent({ autoStartListening = true } = {}) {
  try {
    unlockAudioPlayback();

    if (isVoiceAgentOpen()) {
      return;
    }

    voicePrefs = loadVoicePrefs();
    settingsOpen = false;
    lastUserCaption = '';
    lastAssistantCaption = '';
    lastExecutedActions = [];
    pendingViewCta = '';
    statusErrorText = '';
    activeTtsProvider = '';
    agentState = 'IDLE';

    prevBodyOverflow = document.body.style.overflow || '';
    document.body.style.overflow = 'hidden';
    setVoiceOverlayActive(true);

    const el = document.createElement('div');
    el.id = OVERLAY_ID;
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-label', 'NutriSense Hands-Free Voice Agent');
    el.setAttribute('data-voice-control', 'true');
    el.className =
      'voice-agent-overlay fixed inset-0 z-[10050] flex flex-col justify-between bg-[#07090D] text-white overflow-hidden select-none';

    el.innerHTML = `
      <!-- Top Bar -->
      <header class="relative z-20 flex items-center justify-between gap-3 px-4 sm:px-6 pt-4 pb-2 shrink-0">
        <div class="flex items-center gap-2.5 min-w-0">
          <div class="w-8 h-8 rounded-full bg-[#B8FF2C]/15 border border-[#B8FF2C]/40 flex items-center justify-center shrink-0">
            <span class="w-2.5 h-2.5 rounded-full bg-[#B8FF2C] shadow-[0_0_10px_#B8FF2C]"></span>
          </div>
          <div class="min-w-0">
            <div class="text-sm font-bold tracking-tight text-white truncate">NutriSense Voice</div>
            <div class="flex items-center gap-1.5">
              <span class="text-[11px] text-zinc-400">বাংলা · Banglish · English</span>
              <span id="voice-agent-provider-pill" class="hidden px-1.5 py-0.5 rounded-full bg-white/[0.08] border border-white/10 text-[10px] font-semibold text-zinc-300"></span>
            </div>
          </div>
        </div>

        <div class="relative flex items-center gap-2 shrink-0">
          <button
            type="button"
            id="voice-agent-captions-btn"
            aria-label="Toggle live captions"
            aria-pressed="${voicePrefs.captions ? 'true' : 'false'}"
            title="Toggle Live Captions"
            class="h-9 px-3 rounded-full border text-xs font-semibold transition-colors cursor-pointer flex items-center gap-1.5"
          >
            <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="14" x="3" y="5" rx="2"/><path d="M7 15h4M15 15h2M7 11h2M13 11h4"/></svg>
            <span class="hidden sm:inline">Captions</span>
          </button>

          <button
            type="button"
            id="voice-agent-settings-btn"
            aria-label="Voice settings"
            aria-expanded="false"
            title="Voice settings"
            class="w-9 h-9 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-zinc-200 flex items-center justify-center transition-colors cursor-pointer"
          >
            <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/></svg>
          </button>

          <div
            id="voice-agent-settings-popover"
            class="hidden absolute right-0 top-12 w-[280px] sm:w-[300px] max-h-[70dvh] overflow-y-auto rounded-2xl bg-[#11151D]/95 backdrop-blur-xl border border-white/15 p-4 shadow-2xl z-30"
          ></div>
        </div>
      </header>

      <!-- Center Stage: Voice Orb + Status + Actions + Captions -->
      <main class="relative z-10 flex-1 flex flex-col items-center justify-center px-5 py-2 min-h-0 overflow-hidden">
        <button
          type="button"
          id="voice-orb-btn"
          data-testid="voice-orb-btn"
          aria-label="Start listening"
          class="relative w-[220px] h-[220px] rounded-full flex items-center justify-center focus:outline-none focus-visible:ring-2 focus-visible:ring-[#B8FF2C]/70 transition-transform active:scale-95 cursor-pointer"
        >
          <canvas id="voice-orb-canvas" class="w-[220px] h-[220px] pointer-events-none"></canvas>
        </button>

        <div class="mt-3 flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white/[0.05] border border-white/10">
          <span id="voice-agent-status-dot" class="w-2 h-2 rounded-full bg-zinc-400"></span>
          <span id="voice-agent-status-label" class="text-xs sm:text-sm font-semibold text-zinc-200">Tap orb to speak</span>
        </div>

        <p id="voice-agent-error" class="hidden mt-2 text-xs text-amber-300 text-center max-w-sm px-3"></p>

        <div
          id="voice-agent-actions-wrap"
          class="hidden mt-3 flex flex-wrap items-center justify-center gap-1.5 max-w-lg"
        ></div>

        <div
          id="voice-agent-captions-box"
          class="hidden mt-4 w-full max-w-lg max-h-[24dvh] overflow-y-auto rounded-2xl bg-white/[0.04] border border-white/10 px-4 py-3 text-left select-text scanner-thin-scroll"
        ></div>
      </main>

      <!-- Bottom Controls: Compact Text Fallback + Mute + Close -->
      <footer class="relative z-20 shrink-0 px-4 sm:px-6 pb-5 pt-2">
        <div class="max-w-xl mx-auto flex items-center gap-2.5">
          <form
            id="voice-agent-text-form"
            class="flex-1 min-w-0 flex items-center gap-1.5 rounded-full bg-white/[0.07] border border-white/12 pl-4 pr-1.5 py-1.5 focus-within:border-[#B8FF2C]/60 transition-colors"
          >
            <label for="voice-agent-text-input" class="sr-only">Ask NutriSense by typing</label>
            <input
              id="voice-agent-text-input"
              type="text"
              autocomplete="off"
              placeholder="Ask NutriSense..."
              class="flex-1 min-w-0 bg-transparent border-0 text-sm text-white placeholder:text-zinc-400 focus:outline-none select-text"
            />
            <button
              type="submit"
              aria-label="Send voice prompt"
              class="w-8 h-8 rounded-full bg-[#B8FF2C] hover:bg-[#A8E51B] text-zinc-950 flex items-center justify-center shrink-0 transition-colors cursor-pointer"
            >
              <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12 7-7 7 7"/><path d="M12 19V5"/></svg>
            </button>
          </form>

          <button
            type="button"
            id="voice-agent-mute-btn"
            aria-label="Mute microphone"
            aria-pressed="false"
            class="w-12 h-12 rounded-full bg-white/[0.08] border border-white/15 text-zinc-100 hover:bg-white/[0.14] flex items-center justify-center shrink-0 transition-all cursor-pointer"
          ></button>

          <button
            type="button"
            id="voice-agent-close-btn"
            aria-label="Close Voice Agent"
            title="Close Voice Agent (Esc)"
            class="w-12 h-12 rounded-full bg-rose-500/85 hover:bg-rose-500 text-white flex items-center justify-center shrink-0 transition-colors cursor-pointer shadow-lg"
          >
            <svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>
          </button>
        </div>
      </footer>
    `;

    document.body.appendChild(el);
    overlayEl = el;

    // Event bindings inside portal
    el.querySelector('#voice-orb-btn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      settingsOpen = false;
      handleOrbClick();
    });

    el.querySelector('#voice-agent-mute-btn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      handleMuteToggle();
    });

    el.querySelector('#voice-agent-close-btn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      closeVoiceAgent();
    });

    el.querySelector('#voice-agent-captions-btn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      voicePrefs = saveVoicePrefs({ captions: !voicePrefs.captions });
      syncOverlayUI();
    });

    el.querySelector('#voice-agent-settings-btn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      settingsOpen = !settingsOpen;
      syncOverlayUI();
    });

    // Close popover when clicking anywhere else on overlay
    el.addEventListener('click', (e) => {
      if (!settingsOpen) return;
      const popover = el.querySelector('#voice-agent-settings-popover');
      const btn = el.querySelector('#voice-agent-settings-btn');
      if (popover && !popover.contains(e.target) && btn && !btn.contains(e.target)) {
        settingsOpen = false;
        syncOverlayUI();
      }
    });

    // Fallback text form works even when mic is muted or unavailable
    el.querySelector('#voice-agent-text-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      unlockAudioPlayback();
      const inputEl = el.querySelector('#voice-agent-text-input');
      const text = String(inputEl?.value || '').trim();
      if (!text) return;
      if (inputEl) inputEl.value = '';
      settingsOpen = false;

      if (currentRecorder) {
        currentRecorder.cancel();
        currentRecorder = null;
      }
      releaseActiveMicrophone();
      stopAllPlayback();
      const turnId = advanceTurnId();
      runVoiceTurnWithTranscript(text, turnId);
    });

    syncOverlayUI();
    startOrbCanvasLoop();

    if (autoStartListening && isMicrophoneSupported()) {
      startListeningTurn();
    } else if (!isMicrophoneSupported()) {
      agentState = 'MUTED';
      statusErrorText = 'Microphone is unavailable in this browser. You can still type below.';
      syncOverlayUI();
    }
  } catch (err) {
    closeVoiceAgent();
    showToast(String(err?.message || 'Could not open Voice Agent'), 'error');
  }
}
