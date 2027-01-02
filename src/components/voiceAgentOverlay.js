// src/components/voiceAgentOverlay.js
// Flagship Full-Screen Hands-Free Voice Agent Portal mounted directly on document.body (z-[10050]).
// Features:
// - Gemini-style reactive multi-layer Bottom Aurora Light Effect + dock rim bloom driven by real-time RMS
// - Volumetric Bioluminescent Fluid Cloud Orb (layered organic plasma lobes + liquid glass core)
// - Ultra-minimal header with centered voice/language glass pill & dynamic top action chip
// - Idle welcome state with quick-tap Bangla/English voice suggestion chips
// - Borderless cinema captions with CSS vertical fade mask & clean formatCaptionText()
// - Unified frosted-glass bottom capsule with morphing Send CTA & safe-area padding
// - Subtle Web Audio micro-earcons + mobile haptic taps + smart low-confidence noise recovery

import { store } from '../state/store.js';
import { showToast } from './toast.js';
import { classifySystemActionPill } from '../utils/chatbotLayout.js';
import {
  VOICE_OPTIONS,
  classifyVoiceOverlayAction,
  formatCaptionText,
  loadVoicePrefs,
  saveVoicePrefs,
} from '../utils/voiceSpeech.js';
import {
  advanceTurnId,
  createTurnAbortController,
  getActiveTurnId,
  isMicrophoneSupported,
  playVoiceEarcon,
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

const QUICK_VOICE_CHIPS = [
  { label: '২ গ্লাস পানি লগ করো', prompt: '২ গ্লাস পানি লগ করো' },
  { label: 'আজকের মিল প্ল্যান', prompt: 'আজকের মিল প্ল্যান দেখাও' },
  { label: 'Quick health check', prompt: 'Give me a quick nutrition check for today' },
];

let overlayEl = null;
let prevBodyOverflow = '';
let orbRafId = 0;
let currentRecorder = null;
let noiseResumeTimerId = 0;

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
let statusHintText = '';
let hasConversationStarted = false;

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function triggerHaptic(ms = 10) {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(ms);
    }
  } catch {
    // Ignore unsupported haptic environments
  }
}

function clearNoiseResumeTimer() {
  if (noiseResumeTimerId) {
    clearTimeout(noiseResumeTimerId);
    noiseResumeTimerId = 0;
  }
}

export function isVoiceAgentOpen() {
  return Boolean(overlayEl && overlayEl.isConnected);
}

function getLanguagePillLabel(lang) {
  if (lang === 'bn-BD') return 'বাংলা';
  if (lang === 'en-US') return 'English';
  return 'Auto';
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
        label: voicePrefs.autoListen ? 'Listening...' : 'Listening · Tap orb to send',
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
        label: 'Muted · Type below or unmute',
        dotClass: 'bg-zinc-400',
      };
    case 'IDLE':
    default:
      return {
        label: 'Tap orb to speak',
        dotClass: 'bg-emerald-400/80',
      };
  }
}

function syncDockSendButtonVisibility() {
  if (!overlayEl || !overlayEl.isConnected) return;
  const inputEl = overlayEl.querySelector('#voice-agent-text-input');
  const sendBtn = overlayEl.querySelector('#voice-agent-send-btn');
  if (!inputEl || !sendBtn) return;
  const hasText = Boolean(String(inputEl.value || '').trim());
  sendBtn.classList.toggle('hidden', !hasText);
  sendBtn.classList.toggle('flex', hasText);
}

function syncOverlayUI() {
  if (!overlayEl || !overlayEl.isConnected) return;

  const { label, dotClass } = getStateStatusMeta();
  const statusDot = overlayEl.querySelector('#voice-agent-status-dot');
  const statusLabel = overlayEl.querySelector('#voice-agent-status-label');
  const hintLine = overlayEl.querySelector('#voice-agent-hint');
  const headerPillLabel = overlayEl.querySelector('#voice-header-pill-label');
  const headerFallbackDot = overlayEl.querySelector('#voice-header-fallback-dot');
  const captionsBtn = overlayEl.querySelector('#voice-agent-captions-btn');
  const captionsBox = overlayEl.querySelector('#voice-agent-captions-box');
  const welcomeWrap = overlayEl.querySelector('#voice-agent-welcome');
  const actionsWrap = overlayEl.querySelector('#voice-agent-actions-wrap');
  const muteBtn = overlayEl.querySelector('#voice-agent-mute-btn');
  const orbBtn = overlayEl.querySelector('#voice-orb-btn');
  const settingsPanel = overlayEl.querySelector('#voice-agent-settings-popover');
  const settingsBtn = overlayEl.querySelector('#voice-agent-settings-btn');
  const headerPillBtn = overlayEl.querySelector('#voice-header-pill-btn');

  const showCaptions = Boolean(voicePrefs.captions && (lastUserCaption || lastAssistantCaption));

  overlayEl.setAttribute('data-voice-state', agentState.toLowerCase());
  overlayEl.setAttribute('data-has-captions', showCaptions ? 'true' : 'false');

  if (headerPillLabel) {
    const modePrefix = voicePrefs.ttsMode === 'browser' ? 'Browser' : voicePrefs.voice;
    headerPillLabel.textContent = `${modePrefix} · ${getLanguagePillLabel(voicePrefs.language)}`;
  }
  if (headerFallbackDot) {
    const isActiveVoice = agentState === 'LISTENING' || agentState === 'SPEAKING';
    headerFallbackDot.className = isActiveVoice
      ? 'w-1.5 h-1.5 rounded-full bg-[#B8FF2C] shadow-[0_0_8px_#B8FF2C]'
      : 'w-1.5 h-1.5 rounded-full bg-emerald-400/70';
  }

  if (statusDot) {
    statusDot.className = `w-1.5 h-1.5 rounded-full transition-colors duration-200 ${dotClass}`;
  }
  if (statusLabel) {
    statusLabel.textContent = label;
  }
  if (hintLine) {
    hintLine.textContent = statusHintText || '';
    hintLine.classList.toggle('hidden', !statusHintText);
  }

  if (captionsBtn) {
    captionsBtn.setAttribute('aria-pressed', voicePrefs.captions ? 'true' : 'false');
    captionsBtn.className = voicePrefs.captions
      ? 'w-9 h-9 rounded-full bg-[#B8FF2C]/15 border border-[#B8FF2C]/40 text-[#D8FF8A] flex items-center justify-center transition-colors cursor-pointer text-[11px] font-bold tracking-tight'
      : 'w-9 h-9 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-zinc-400 hover:text-zinc-200 flex items-center justify-center transition-colors cursor-pointer text-[11px] font-bold tracking-tight';
  }

  // Idle Welcome & Quick Suggestion Chips (gracefully fade away once conversation starts)
  if (welcomeWrap) {
    const showWelcome = !hasConversationStarted && !lastUserCaption && !lastAssistantCaption;
    welcomeWrap.classList.toggle('hidden', !showWelcome);
  }

  // Borderless Cinema Captions
  if (captionsBox) {
    captionsBox.classList.toggle('hidden', !showCaptions);
    if (showCaptions) {
      const formattedLines = lastAssistantCaption
        ? lastAssistantCaption
            .split('\n')
            .filter(Boolean)
            .map(
              (line) =>
                `<p class="text-[15px] sm:text-base text-zinc-50/95 leading-relaxed font-medium tracking-[-0.01em]">${escapeHtml(line)}</p>`
            )
            .join('')
        : '';

      captionsBox.innerHTML = `
        <div class="space-y-2 py-3 text-center">
          ${
            lastUserCaption
              ? `<p class="text-xs sm:text-[13px] text-zinc-400/90 leading-snug">${escapeHtml(lastUserCaption)}</p>`
              : ''
          }
          ${
            formattedLines
              ? `<div class="space-y-1.5">${formattedLines}</div>`
              : ''
          }
        </div>
      `;
      // Smooth auto-scroll to latest line
      try {
        captionsBox.scrollTo({ top: captionsBox.scrollHeight, behavior: 'smooth' });
      } catch {
        captionsBox.scrollTop = captionsBox.scrollHeight;
      }
    }
  }

  // Dynamic Top Action Pill (below header)
  if (actionsWrap) {
    const hasChips = lastExecutedActions.length > 0 || Boolean(pendingViewCta);
    actionsWrap.classList.toggle('hidden', !hasChips);
    if (hasChips) {
      const chipsHtml = lastExecutedActions
        .slice(0, 2)
        .map((act) => {
          const pill = classifySystemActionPill(act);
          return `<span class="voice-action-toast-pill inline-flex items-center gap-1.5 px-3 py-1 rounded-full border backdrop-blur-md text-[11px] font-semibold ${getActionChipClasses(pill.tone)}">✓ ${escapeHtml(pill.label)}</span>`;
        })
        .join('');
      const ctaHtml = pendingViewCta
        ? `<button type="button" data-voice-view-now class="voice-action-toast-pill inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[#B8FF2C] hover:bg-[#A8E51B] text-zinc-950 text-[11px] font-bold transition-colors cursor-pointer shadow-[0_0_16px_rgba(184,255,44,0.3)]">${escapeHtml(pendingViewCta)}</button>`
        : '';
      actionsWrap.innerHTML = `${chipsHtml}${ctaHtml}`;
      actionsWrap.querySelector('[data-voice-view-now]')?.addEventListener('click', () => {
        triggerHaptic(10);
        closeVoiceAgent();
      });
    }
  }

  // Unified Bottom Glass Dock Mute Button
  if (muteBtn) {
    const isMuted = agentState === 'MUTED';
    muteBtn.setAttribute('aria-pressed', isMuted ? 'true' : 'false');
    muteBtn.setAttribute('aria-label', isMuted ? 'Unmute microphone' : 'Mute microphone');
    muteBtn.title = isMuted ? 'Unmute microphone' : 'Mute microphone';
    muteBtn.className = isMuted
      ? 'w-10 h-10 rounded-full bg-rose-500/20 border border-rose-400/40 text-rose-300 hover:bg-rose-500/30 flex items-center justify-center shrink-0 transition-all cursor-pointer'
      : 'w-10 h-10 rounded-full bg-white/[0.08] hover:bg-white/[0.14] border border-white/10 text-zinc-100 flex items-center justify-center shrink-0 transition-all cursor-pointer';
    muteBtn.innerHTML = isMuted
      ? `<svg class="w-[18px] h-[18px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="2" y1="2" x2="22" y2="22"/><path d="M18.89 13.23A7.12 7.12 0 0 0 19 12v-2"/><path d="M5 10v2a7 7 0 0 0 12 5"/><path d="M15 9.34V5a3 3 0 0 0-5.68-1.33"/><path d="M9 9v3a3 3 0 0 0 5.12 2.12"/><line x1="12" y1="19" x2="12" y2="22"/></svg>`
      : `<svg class="w-[18px] h-[18px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="22"/></svg>`;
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
  if (headerPillBtn) {
    headerPillBtn.setAttribute('aria-expanded', settingsOpen ? 'true' : 'false');
  }

  syncDockSendButtonVisibility();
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
        ${renderToggleRow('captions', 'Live Captions', 'Show borderless transcript & AI reply', voicePrefs.captions)}
        ${renderToggleRow('autoListen', 'Auto-Listen (VAD)', 'Detect pause & reply hands-free', voicePrefs.autoListen)}
        ${renderToggleRow('handsFreeBargeIn', 'Continuous Loop', 'Resume listening right after speech', voicePrefs.handsFreeBargeIn)}
        ${renderToggleRow('soundEffects', 'Subtle Earcons', 'Soft chimes on listen & send', voicePrefs.soundEffects)}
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

/**
 * Volumetric Bioluminescent Fluid Cloud Orb + Real-Time Aurora CSS Level Driver.
 * Replaces flat radial sphere & wireframe rings with overlapping fluid plasma lobes + inner liquid refraction.
 */
function startOrbAndAuroraLoop() {
  if (orbRafId) cancelAnimationFrame(orbRafId);
  let t = 0;
  let lastDrawAt = 0;

  const draw = (nowMs = 0) => {
    if (!overlayEl || !overlayEl.isConnected) {
      orbRafId = 0;
      return;
    }

    // Smooth ~30fps cadence for silky visuals and low mobile battery usage
    const minFrameGap = 32;
    if (nowMs && nowMs - lastDrawAt < minFrameGap) {
      orbRafId = requestAnimationFrame(draw);
      return;
    }
    lastDrawAt = nowMs;

    // Smooth exponential lerp for real-time reactive level
    const targetLevel =
      agentState === 'MUTED'
        ? 0.04
        : agentState === 'IDLE'
          ? 0.14 + Math.sin(t * 0.9) * 0.06
          : agentState === 'THINKING'
            ? 0.42 + Math.sin(t * 1.6) * 0.16
            : Math.max(0.12, orbAmplitude);

    smoothAmplitude += (targetLevel - smoothAmplitude) * 0.22;

    // Drive Gemini-style Bottom Aurora Light Effect & Dock Rim Bloom in real time
    overlayEl.style.setProperty('--voice-level', Math.max(0, Math.min(1, smoothAmplitude)).toFixed(3));

    const canvas = overlayEl.querySelector('#voice-orb-canvas');
    if (canvas) {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const cssSize = 236;
      if (canvas.width !== cssSize * dpr || canvas.height !== cssSize * dpr) {
        canvas.width = cssSize * dpr;
        canvas.height = cssSize * dpr;
      }
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, cssSize, cssSize);

        const speed =
          agentState === 'THINKING'
            ? 0.065
            : agentState === 'SPEAKING'
              ? 0.045
              : agentState === 'LISTENING'
                ? 0.036
                : 0.02;
        t += speed;

        const cx = cssSize / 2;
        const cy = cssSize / 2;
        const energy = smoothAmplitude;
        const radius = 58 + Math.sin(t * 0.9) * 2.5 + energy * 22;

        // Palette definitions per state (NutriSense Emerald, Aqua, Neon Lime, Ice White)
        const isMuted = agentState === 'MUTED';
        const isThinking = agentState === 'THINKING';

        // 1. Deep soft ambient bioluminescent cloud backdrop
        const ambientGrad = ctx.createRadialGradient(cx, cy, radius * 0.18, cx, cy, radius * 1.82);
        if (isMuted) {
          ambientGrad.addColorStop(0, 'rgba(71, 107, 98, 0.28)');
          ambientGrad.addColorStop(0.55, 'rgba(16, 48, 42, 0.14)');
          ambientGrad.addColorStop(1, 'rgba(3, 5, 6, 0)');
        } else if (isThinking) {
          ambientGrad.addColorStop(0, 'rgba(34, 211, 238, 0.34)');
          ambientGrad.addColorStop(0.48, 'rgba(16, 185, 129, 0.2)');
          ambientGrad.addColorStop(1, 'rgba(3, 5, 6, 0)');
        } else {
          ambientGrad.addColorStop(0, `rgba(184, 255, 44, ${0.24 + energy * 0.24})`);
          ambientGrad.addColorStop(0.45, `rgba(16, 185, 129, ${0.2 + energy * 0.18})`);
          ambientGrad.addColorStop(0.76, `rgba(34, 211, 238, ${0.09 + energy * 0.08})`);
          ambientGrad.addColorStop(1, 'rgba(3, 5, 6, 0)');
        }
        ctx.fillStyle = ambientGrad;
        ctx.beginPath();
        ctx.arc(cx, cy, radius * 1.82, 0, Math.PI * 2);
        ctx.fill();

        // 2. Organic fluid membrane clipping path (subtle liquid silhouette, zero hard edges)
        ctx.save();
        ctx.beginPath();
        const pts = 72;
        for (let i = 0; i <= pts; i += 1) {
          const angle = (i / pts) * Math.PI * 2;
          const wobble =
            Math.sin(angle * 3 + t * 1.35) * (2.6 + energy * 6.5) +
            Math.cos(angle * 5 - t * 1.1) * (1.4 + energy * 3.8);
          const r = radius + wobble;
          const x = cx + Math.cos(angle) * r;
          const y = cy + Math.sin(angle) * r;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.closePath();

        // Dark translucent obsidian-emerald liquid glass interior
        const baseFill = ctx.createRadialGradient(cx, cy, radius * 0.1, cx, cy, radius * 1.12);
        if (isMuted) {
          baseFill.addColorStop(0, 'rgba(34, 52, 49, 0.72)');
          baseFill.addColorStop(1, 'rgba(9, 15, 17, 0.88)');
        } else {
          baseFill.addColorStop(0, 'rgba(13, 40, 34, 0.85)');
          baseFill.addColorStop(0.65, 'rgba(8, 25, 28, 0.92)');
          baseFill.addColorStop(1, 'rgba(4, 10, 13, 0.96)');
        }
        ctx.fillStyle = baseFill;
        ctx.fill();
        ctx.clip();

        // 3. Layered counter-rotating volumetric plasma lobes (additive screen blend)
        ctx.globalCompositeOperation = 'screen';
        const lobes = isMuted
          ? [
              { angle: t * 0.5, dist: 0.28, size: 0.84, color: 'rgba(110, 165, 150, 0.34)' },
              { angle: -t * 0.4 + 2.1, dist: 0.24, size: 0.78, color: 'rgba(72, 128, 138, 0.28)' },
            ]
          : [
              {
                angle: t * 1.05,
                dist: 0.28 + energy * 0.12,
                size: 0.92,
                color: isThinking ? 'rgba(34, 211, 238, 0.88)' : 'rgba(16, 185, 129, 0.88)',
              },
              {
                angle: -t * 0.85 + 2.0,
                dist: 0.3 + energy * 0.1,
                size: 0.86,
                color: 'rgba(34, 211, 238, 0.78)',
              },
              {
                angle: t * 1.35 + 4.1,
                dist: 0.24 + energy * 0.14,
                size: 0.8,
                color: `rgba(184, 255, 44, ${0.65 + energy * 0.32})`,
              },
              {
                angle: -t * 1.2 + 5.2,
                dist: 0.18 + energy * 0.08,
                size: 0.68,
                color: 'rgba(232, 255, 245, 0.55)',
              },
            ];

        for (const lobe of lobes) {
          const lx = cx + Math.cos(lobe.angle) * radius * lobe.dist;
          const ly = cy + Math.sin(lobe.angle) * radius * lobe.dist;
          const lr = radius * lobe.size;
          const grad = ctx.createRadialGradient(lx, ly, 0, lx, ly, lr);
          grad.addColorStop(0, lobe.color);
          grad.addColorStop(0.58, lobe.color.replace(/[\d.]+\)$/, '0.24)'));
          grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(lx, ly, lr, 0, Math.PI * 2);
          ctx.fill();
        }

        // 4. Soft liquid-glass inner refraction shimmer (feathered, zero crisp vector stroke)
        const rimGrad = ctx.createRadialGradient(
          cx - radius * 0.28,
          cy - radius * 0.3,
          radius * 0.06,
          cx - radius * 0.16,
          cy - radius * 0.18,
          radius * 0.82
        );
        rimGrad.addColorStop(0, isMuted ? 'rgba(232, 255, 245, 0.18)' : 'rgba(232, 255, 245, 0.42)');
        rimGrad.addColorStop(0.48, 'rgba(184, 255, 44, 0.12)');
        rimGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = rimGrad;
        ctx.fillRect(0, 0, cssSize, cssSize);

        ctx.restore();

        // 5. Soft feathered bioluminescent edge mist (no hard wireframe contour)
        const featherGrad = ctx.createRadialGradient(cx, cy, radius * 0.72, cx, cy, radius * 1.18);
        featherGrad.addColorStop(0, 'rgba(0, 0, 0, 0)');
        featherGrad.addColorStop(
          0.55,
          isMuted ? 'rgba(110, 165, 150, 0.08)' : `rgba(52, 211, 153, ${0.14 + energy * 0.16})`
        );
        featherGrad.addColorStop(1, 'rgba(3, 5, 6, 0)');
        ctx.fillStyle = featherGrad;
        ctx.beginPath();
        ctx.arc(cx, cy, radius * 1.18, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    orbRafId = requestAnimationFrame(draw);
  };

  orbRafId = requestAnimationFrame(draw);
}

function scheduleGentleListenRecovery(turnId) {
  clearNoiseResumeTimer();
  if (!voicePrefs.autoListen || !isMicrophoneSupported()) return;
  noiseResumeTimerId = setTimeout(() => {
    noiseResumeTimerId = 0;
    if (!isVoiceAgentOpen() || turnId !== getActiveTurnId() || agentState !== 'IDLE') return;
    startListeningTurn({ silentEarcon: true });
  }, 1500);
}

async function runVoiceTurnWithTranscript(transcript, turnId) {
  if (!isVoiceAgentOpen() || turnId !== getActiveTurnId()) return;

  const trimmed = String(transcript || '').trim();
  if (!trimmed) {
    agentState = 'IDLE';
    orbAmplitude = 0;
    statusHintText = "Didn't catch that — try speaking closer";
    syncOverlayUI();
    scheduleGentleListenRecovery(turnId);
    return;
  }

  clearNoiseResumeTimer();
  hasConversationStarted = true;
  activeTtsProvider = '';
  statusHintText = '';
  lastUserCaption = trimmed;
  lastAssistantCaption = '';
  lastExecutedActions = [];
  pendingViewCta = '';
  agentState = 'THINKING';
  orbAmplitude = 0.35;
  syncOverlayUI();

  let result;
  try {
    result = await store.sendChatMessage(trimmed, {
      voiceMode: true,
      preferredLanguage: voicePrefs.language,
    });
  } catch {
    result = null;
  }

  if (!isVoiceAgentOpen() || turnId !== getActiveTurnId()) return;

  if (!result || !result.text) {
    agentState = 'IDLE';
    orbAmplitude = 0;
    statusHintText = 'NutriSense is busy right now — tap the orb to retry.';
    syncOverlayUI();
    return;
  }

  const replyText = String(result.text || '').trim();
  const executedActions = Array.isArray(result.meta?.actionsExecuted)
    ? result.meta.actionsExecuted
    : [];
  const pdfAction = result.meta?.pdfAction || null;
  const actionRouting = classifyVoiceOverlayAction(executedActions, pdfAction);

  // Use dedicated formatCaptionText so literal \n-, **, [S1], :,, ≈ are cleanly formatted on screen
  lastAssistantCaption = formatCaptionText(replyText) || replyText;
  lastExecutedActions = executedActions;
  pendingViewCta =
    actionRouting.behavior === 'show_view_cta' || actionRouting.behavior === 'auto_close_after_speech'
      ? actionRouting.ctaLabel
      : '';

  const buildFallbackHint = (reason, upstreamReason = '') => {
    const primary = String(upstreamReason || reason || '').trim();
    const isTimeout = primary === 'timeout' || primary === 'timeout_10s';
    if (reason === 'no_bangla_browser_voice') {
      if (primary === 'autoplay_blocked') {
        return 'Tap orb to allow audio playback';
      }
      if (primary === 'http_429') {
        return 'Neural voice quota reached & no Bangla voice on this device — tap orb when ready';
      }
      if (isTimeout) {
        return 'Neural voice timed out & no Bangla voice on this device — tap orb when ready';
      }
      return 'No Bangla voice on this device — retrying Neural next turn · tap orb to continue';
    }
    if (primary === 'autoplay_blocked') {
      return 'Tap orb to allow audio playback';
    }
    if (primary === 'http_429') {
      return 'Neural voice quota reached — using browser voice this turn';
    }
    if (isTimeout) {
      return 'Neural timed out — using browser voice this turn';
    }
    return '';
  };

  agentState = 'SPEAKING';
  syncOverlayUI();

  const speakRes = await speakAssistantReply(replyText, {
    turnId,
    prefs: voicePrefs,
    onProvider: (provider, reason, upstreamReason) => {
      if (turnId !== getActiveTurnId()) return;
      activeTtsProvider = provider;
      const hint = buildFallbackHint(reason, upstreamReason);
      if (hint) {
        statusHintText = hint;
      }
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

  // If Bangla browser TTS was skipped, keep Bangla caption & specific hint cleanly visible in IDLE
  if (speakRes?.reason === 'no_bangla_browser_voice') {
    statusHintText =
      buildFallbackHint('no_bangla_browser_voice', speakRes.fallbackReason) ||
      speakRes.statusHint ||
      'No Bangla voice on this device — retrying Neural next turn · tap orb to continue';
    agentState = 'IDLE';
    syncOverlayUI();
    return;
  }

  // Hands-Free continuous listening loop if enabled & mic available
  if (voicePrefs.autoListen && voicePrefs.handsFreeBargeIn && isMicrophoneSupported()) {
    await startListeningTurn({ silentEarcon: true });
  } else {
    agentState = 'IDLE';
    syncOverlayUI();
  }
}

async function finalizeListeningTurn(turnId) {
  if (!currentRecorder || turnId !== getActiveTurnId()) return;

  clearNoiseResumeTimer();
  const rec = currentRecorder;
  currentRecorder = null;
  agentState = 'THINKING';
  orbAmplitude = 0.25;
  playVoiceEarcon('send', { enabled: voicePrefs.soundEffects });
  syncOverlayUI();

  const recorded = await rec.stop();
  if (!isVoiceAgentOpen() || turnId !== getActiveTurnId()) return;

  if (recorded?.cancelled || !recorded?.blob || recorded.durationMs < 320 || recorded.peakRms < 0.0025) {
    agentState = 'IDLE';
    orbAmplitude = 0;
    statusHintText = "Didn't catch that — try speaking closer";
    syncOverlayUI();
    scheduleGentleListenRecovery(turnId);
    return;
  }

  const { controller, release } = createTurnAbortController();
  try {
    const sttRes = await transcribeAudioBlob(recorded.blob, {
      language: voicePrefs.language,
      signal: controller.signal,
    });
    if (!isVoiceAgentOpen() || turnId !== getActiveTurnId()) return;

    // Smart noise/hallucination filter recovery — never creates a junk chat turn
    if (sttRes?.filtered || !String(sttRes?.text || '').trim()) {
      agentState = 'IDLE';
      orbAmplitude = 0;
      statusHintText = "Didn't catch that — try speaking closer";
      syncOverlayUI();
      scheduleGentleListenRecovery(turnId);
      return;
    }

    await runVoiceTurnWithTranscript(sttRes.text, turnId);
  } catch (err) {
    if (err?.name === 'AbortError' || turnId !== getActiveTurnId()) return;
    agentState = 'IDLE';
    orbAmplitude = 0;
    statusHintText = String(err?.message || 'Could not transcribe audio. Please try again.');
    syncOverlayUI();
  } finally {
    release();
  }
}

async function startListeningTurn({ silentEarcon = false } = {}) {
  if (!isVoiceAgentOpen()) return;

  clearNoiseResumeTimer();
  unlockAudioPlayback();
  const turnId = advanceTurnId();
  stopAllPlayback();
  releaseActiveMicrophone();
  currentRecorder = null;
  statusHintText = '';

  if (!isMicrophoneSupported()) {
    agentState = 'MUTED';
    statusHintText = 'Microphone unavailable here — type below anytime.';
    syncOverlayUI();
    return;
  }

  agentState = 'LISTENING';
  orbAmplitude = 0.14;
  if (!silentEarcon) {
    playVoiceEarcon('start', { enabled: voicePrefs.soundEffects });
  }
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
    statusHintText = String(err?.message || 'Microphone access failed.');
    syncOverlayUI();
  }
}

function handleOrbClick() {
  triggerHaptic(10);
  unlockAudioPlayback();
  if (agentState === 'LISTENING') {
    finalizeListeningTurn(getActiveTurnId());
    return;
  }
  if (agentState === 'SPEAKING' || agentState === 'THINKING') {
    playVoiceEarcon('interrupt', { enabled: voicePrefs.soundEffects });
    startListeningTurn({ silentEarcon: true });
    return;
  }
  startListeningTurn();
}

function handleMuteToggle() {
  triggerHaptic(10);
  if (agentState === 'MUTED') {
    startListeningTurn();
    return;
  }
  clearNoiseResumeTimer();
  advanceTurnId();
  stopAllPlayback();
  if (currentRecorder) {
    currentRecorder.cancel();
    currentRecorder = null;
  }
  releaseActiveMicrophone();
  agentState = 'MUTED';
  orbAmplitude = 0;
  statusHintText = '';
  syncOverlayUI();
}

export function closeVoiceAgent() {
  clearNoiseResumeTimer();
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
  statusHintText = '';
  hasConversationStarted = false;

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
    statusHintText = '';
    activeTtsProvider = '';
    hasConversationStarted = false;
    agentState = 'IDLE';

    prevBodyOverflow = document.body.style.overflow || '';
    document.body.style.overflow = 'hidden';
    setVoiceOverlayActive(true);

    const quickChipsHtml = QUICK_VOICE_CHIPS.map(
      (chip) => `
        <button
          type="button"
          data-voice-quick-prompt="${escapeHtml(chip.prompt)}"
          class="px-3.5 py-1.5 rounded-full bg-white/[0.05] hover:bg-white/[0.11] border border-white/[0.1] text-xs font-medium text-zinc-200/90 hover:text-white transition-all cursor-pointer backdrop-blur-md active:scale-95"
        >${escapeHtml(chip.label)}</button>
      `
    ).join('');

    const el = document.createElement('div');
    el.id = OVERLAY_ID;
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-label', 'NutriSense Hands-Free Voice Agent');
    el.setAttribute('data-voice-control', 'true');
    el.setAttribute('data-voice-state', 'idle');
    el.setAttribute('data-has-captions', 'false');
    el.className =
      'voice-agent-overlay fixed inset-0 z-[10050] flex flex-col justify-between text-white overflow-hidden select-none';

    el.innerHTML = `
      <!-- Gemini-Style Multi-Layer Reactive Bottom Aurora Horizon Glow -->
      <div id="voice-aurora-layer" class="voice-aurora-layer" aria-hidden="true">
        <div class="voice-aurora-horizon"></div>
        <div class="voice-aurora-ribbon"></div>
        <div class="voice-aurora-edge-bloom"></div>
      </div>

      <!-- Ultra-Minimal Flagship Header -->
      <header class="relative z-20 flex items-center justify-between gap-2 px-4 sm:px-6 pt-4 pb-2 shrink-0">
        <!-- Minimal Brand Mark -->
        <div class="flex items-center gap-2 shrink-0">
          <div class="w-9 h-9 rounded-full bg-white/[0.05] border border-white/[0.1] flex items-center justify-center backdrop-blur-md">
            <span class="w-2.5 h-2.5 rounded-full bg-gradient-to-tr from-emerald-400 via-[#B8FF2C] to-cyan-300 shadow-[0_0_12px_rgba(184,255,44,0.65)]"></span>
          </div>
        </div>

        <!-- Centered Glass Voice & Language Pill -->
        <button
          type="button"
          id="voice-header-pill-btn"
          aria-label="Open voice and language settings"
          aria-expanded="false"
          class="flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white/[0.06] hover:bg-white/[0.11] border border-white/[0.1] backdrop-blur-xl text-xs font-semibold text-zinc-100 transition-colors cursor-pointer"
        >
          <span id="voice-header-fallback-dot" class="w-1.5 h-1.5 rounded-full bg-emerald-400/70"></span>
          <span id="voice-header-pill-label">${escapeHtml(voicePrefs.voice)} · ${escapeHtml(getLanguagePillLabel(voicePrefs.language))}</span>
          <svg class="w-3.5 h-3.5 text-zinc-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>
        </button>

        <!-- Right Circular Glass Controls (CC + Settings) -->
        <div class="relative flex items-center gap-2 shrink-0">
          <button
            type="button"
            id="voice-agent-captions-btn"
            aria-label="Toggle live captions"
            aria-pressed="${voicePrefs.captions ? 'true' : 'false'}"
            title="Toggle Live Captions"
            class="w-9 h-9 rounded-full bg-[#B8FF2C]/15 border border-[#B8FF2C]/40 text-[#D8FF8A] flex items-center justify-center transition-colors cursor-pointer text-[11px] font-bold tracking-tight"
          >CC</button>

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
            class="hidden absolute right-0 top-12 w-[280px] sm:w-[300px] max-h-[70dvh] overflow-y-auto rounded-2xl bg-[#0D1218]/95 backdrop-blur-2xl border border-white/15 p-4 shadow-2xl z-30"
          ></div>
        </div>
      </header>

      <!-- Dynamic Top Action Pill (Floats cleanly under header when live app-control actions run) -->
      <div class="relative z-20 px-4 min-h-[28px] flex items-center justify-center shrink-0">
        <div
          id="voice-agent-actions-wrap"
          class="hidden flex flex-wrap items-center justify-center gap-1.5 max-w-lg"
        ></div>
      </div>

      <!-- Center Stage: Fluid Cloud Orb + Idle Welcome / Borderless Cinema Captions -->
      <main class="relative z-10 flex-1 flex flex-col items-center justify-center px-5 min-h-0 overflow-hidden">
        <div class="voice-orb-stage flex flex-col items-center shrink-0">
          <button
            type="button"
            id="voice-orb-btn"
            data-testid="voice-orb-btn"
            aria-label="Start listening"
            class="relative w-[224px] h-[224px] sm:w-[236px] sm:h-[236px] rounded-full flex items-center justify-center focus:outline-none focus-visible:ring-2 focus-visible:ring-[#B8FF2C]/70 transition-transform active:scale-95 cursor-pointer"
          >
            <canvas id="voice-orb-canvas" class="w-[224px] h-[224px] sm:w-[236px] sm:h-[236px] pointer-events-none"></canvas>
          </button>

          <div class="mt-1 flex items-center gap-2 px-3 py-1 rounded-full bg-white/[0.04] border border-white/[0.08] backdrop-blur-md">
            <span id="voice-agent-status-dot" class="w-1.5 h-1.5 rounded-full bg-emerald-400"></span>
            <span id="voice-agent-status-label" class="text-xs font-medium text-zinc-200">Tap orb to speak</span>
          </div>

          <p id="voice-agent-hint" class="hidden mt-2 text-xs text-amber-300/90 text-center max-w-xs px-2"></p>
        </div>

        <!-- Idle Welcome State + Quick Suggestion Chips -->
        <div id="voice-agent-welcome" class="mt-5 flex flex-col items-center text-center max-w-sm px-2 transition-opacity duration-300">
          <h2 class="text-xl sm:text-2xl font-semibold tracking-tight text-white/95">Ready when you are</h2>
          <p class="mt-1 text-xs sm:text-sm text-zinc-400">বলো, কীভাবে সাহায্য করব?</p>
          <div class="mt-4 flex flex-wrap items-center justify-center gap-2">
            ${quickChipsHtml}
          </div>
        </div>

        <!-- Borderless Cinema Captions (soft top/bottom CSS fade mask, zero heavy card border) -->
        <div
          id="voice-agent-captions-box"
          class="hidden voice-captions-mask mt-2 w-full max-w-md max-h-[28dvh] overflow-y-auto px-3 select-text scanner-thin-scroll"
        ></div>
      </main>

      <!-- Unified Frosted-Glass Bottom Capsule (Gemini Style, safe-area aware) -->
      <footer class="relative z-20 shrink-0 px-4 sm:px-6 pt-2 pb-[max(16px,env(safe-area-inset-bottom))]">
        <div class="voice-dock-wrapper max-w-md mx-auto">
          <div class="voice-dock-rim-glow" aria-hidden="true"></div>
          <form
            id="voice-agent-text-form"
            class="voice-dock-shell relative z-10 flex items-center gap-2 rounded-full p-1.5"
          >
            <button
              type="button"
              id="voice-agent-mute-btn"
              aria-label="Mute microphone"
              aria-pressed="false"
              class="w-10 h-10 rounded-full bg-white/[0.08] border border-white/10 text-zinc-100 flex items-center justify-center shrink-0 transition-all cursor-pointer"
            ></button>

            <label for="voice-agent-text-input" class="sr-only">Ask NutriSense by typing</label>
            <input
              id="voice-agent-text-input"
              type="text"
              autocomplete="off"
              placeholder="Ask NutriSense..."
              class="flex-1 min-w-0 bg-transparent border-0 px-1.5 text-sm text-white placeholder:text-zinc-400/85 focus:outline-none select-text"
            />

            <button
              type="submit"
              id="voice-agent-send-btn"
              aria-label="Send voice prompt"
              class="hidden w-9 h-9 rounded-full bg-[#B8FF2C] hover:bg-[#A8E51B] text-zinc-950 items-center justify-center shrink-0 transition-all cursor-pointer shadow-[0_0_16px_rgba(184,255,44,0.4)]"
            >
              <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12 7-7 7 7"/><path d="M12 19V5"/></svg>
            </button>

            <button
              type="button"
              id="voice-agent-close-btn"
              aria-label="Close Voice Agent"
              title="Close Voice Agent (Esc)"
              class="w-10 h-10 rounded-full bg-white/[0.07] hover:bg-white/[0.15] border border-white/10 text-zinc-200 hover:text-white flex items-center justify-center shrink-0 transition-colors cursor-pointer"
            >
              <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>
            </button>
          </form>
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
      triggerHaptic(10);
      closeVoiceAgent();
    });

    el.querySelector('#voice-agent-captions-btn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      voicePrefs = saveVoicePrefs({ captions: !voicePrefs.captions });
      syncOverlayUI();
    });

    const toggleSettings = (e) => {
      e.stopPropagation();
      settingsOpen = !settingsOpen;
      syncOverlayUI();
    };
    el.querySelector('#voice-agent-settings-btn')?.addEventListener('click', toggleSettings);
    el.querySelector('#voice-header-pill-btn')?.addEventListener('click', toggleSettings);

    // Quick-tap voice suggestion chips
    el.querySelectorAll('[data-voice-quick-prompt]').forEach((chipBtn) => {
      chipBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        triggerHaptic(10);
        unlockAudioPlayback();
        const prompt = chipBtn.getAttribute('data-voice-quick-prompt');
        if (!prompt) return;
        settingsOpen = false;
        clearNoiseResumeTimer();
        if (currentRecorder) {
          currentRecorder.cancel();
          currentRecorder = null;
        }
        releaseActiveMicrophone();
        stopAllPlayback();
        playVoiceEarcon('send', { enabled: voicePrefs.soundEffects });
        const turnId = advanceTurnId();
        runVoiceTurnWithTranscript(prompt, turnId);
      });
    });

    // Close popover when clicking anywhere else on overlay
    el.addEventListener('click', (e) => {
      if (!settingsOpen) return;
      const popover = el.querySelector('#voice-agent-settings-popover');
      const btn = el.querySelector('#voice-agent-settings-btn');
      const pillBtn = el.querySelector('#voice-header-pill-btn');
      if (
        popover &&
        !popover.contains(e.target) &&
        btn &&
        !btn.contains(e.target) &&
        pillBtn &&
        !pillBtn.contains(e.target)
      ) {
        settingsOpen = false;
        syncOverlayUI();
      }
    });

    // Morphing Send button inside unified glass capsule
    const textInputEl = el.querySelector('#voice-agent-text-input');
    textInputEl?.addEventListener('input', () => {
      syncDockSendButtonVisibility();
    });

    // Fallback text form works seamlessly even when mic is muted/unavailable
    el.querySelector('#voice-agent-text-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      triggerHaptic(10);
      unlockAudioPlayback();
      const text = String(textInputEl?.value || '').trim();
      if (!text) return;
      if (textInputEl) textInputEl.value = '';
      syncDockSendButtonVisibility();
      settingsOpen = false;
      clearNoiseResumeTimer();

      if (currentRecorder) {
        currentRecorder.cancel();
        currentRecorder = null;
      }
      releaseActiveMicrophone();
      stopAllPlayback();
      playVoiceEarcon('send', { enabled: voicePrefs.soundEffects });
      const turnId = advanceTurnId();
      runVoiceTurnWithTranscript(text, turnId);
    });

    syncOverlayUI();
    startOrbAndAuroraLoop();

    if (autoStartListening && isMicrophoneSupported()) {
      startListeningTurn();
    } else if (!isMicrophoneSupported()) {
      agentState = 'MUTED';
      statusHintText = 'Microphone unavailable here — type below anytime.';
      syncOverlayUI();
    }
  } catch (err) {
    closeVoiceAgent();
    showToast(String(err?.message || 'Could not open Voice Agent'), 'error');
  }
}
