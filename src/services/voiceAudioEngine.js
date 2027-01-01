// src/services/voiceAudioEngine.js
// Singleton browser audio engine for NutriSense Voice Dictation & Hands-Free Voice Agent.
// Manages mic capture (AEC/NS/AGC), MediaRecorder (WebM Opus / iOS MP4), real-time waveform + VAD,
// monotonic turnId + AbortController cancellation, sentence-chunked /api/tts playback with LRU cache,
// and seamless automatic fallback to window.speechSynthesis.

import {
  detectSpeechLanguage,
  isLikelyWhisperHallucination,
  pickSupportedRecordingMimeType,
  sanitizeTextForSpeech,
  splitTextIntoSpeechChunks,
} from '../utils/voiceSpeech.js';

const MAX_RECORDING_MS = 60 * 1000;
const MAX_UPLOAD_BYTES = 3 * 1024 * 1024;
const SILENT_WAV_DATA_URI =
  'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA=';
const TTS_CACHE_MAX_ENTRIES = 16;

let activeTurnId = 0;
let inlineCaptureActive = false;
let voiceOverlayActive = false;

let sharedAudioContext = null;
let sharedAudioEl = null;
let sharedAudioUrl = '';

const activeAbortControllers = new Set();
const ttsMemoryCache = new Map(); // key -> { audioBase64, mimeType }

let activeRecorder = null;
let activeStream = null;
let activeMicContext = null;
let activeRafId = 0;
let activeMaxTimerId = 0;

export function isVoiceCaptureActive() {
  return Boolean(inlineCaptureActive || voiceOverlayActive || activeRecorder);
}

export function setInlineCaptureActive(active) {
  inlineCaptureActive = Boolean(active);
}

export function setVoiceOverlayActive(active) {
  voiceOverlayActive = Boolean(active);
}

export function getActiveTurnId() {
  return activeTurnId;
}

export function advanceTurnId() {
  activeTurnId += 1;
  abortAllInFlightRequests();
  return activeTurnId;
}

export function createTurnAbortController() {
  const controller = new AbortController();
  activeAbortControllers.add(controller);
  return {
    controller,
    release: () => activeAbortControllers.delete(controller),
  };
}

export function abortAllInFlightRequests() {
  for (const ctrl of activeAbortControllers) {
    try {
      ctrl.abort();
    } catch {
      // Ignore abort errors
    }
  }
  activeAbortControllers.clear();
}

export function isMicrophoneSupported() {
  return Boolean(
    typeof window !== 'undefined' &&
      navigator?.mediaDevices &&
      typeof navigator.mediaDevices.getUserMedia === 'function' &&
      typeof window.MediaRecorder !== 'undefined'
  );
}

/**
 * Unlocks AudioContext and primes a reusable <audio> element synchronously inside a user tap
 * so subsequent async /api/tts playback succeeds on iOS Safari and mobile Chrome.
 */
export function unlockAudioPlayback() {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (AudioCtx) {
      if (!sharedAudioContext) {
        sharedAudioContext = new AudioCtx();
      }
      if (sharedAudioContext.state === 'suspended') {
        sharedAudioContext.resume().catch(() => {});
      }
    }
  } catch {
    // Non-fatal
  }

  try {
    if (!sharedAudioEl) {
      sharedAudioEl = new Audio();
      sharedAudioEl.preload = 'auto';
      sharedAudioEl.playsInline = true;
    }
    if (!sharedAudioEl.src) {
      sharedAudioEl.src = SILENT_WAV_DATA_URI;
      const playPromise = sharedAudioEl.play();
      if (playPromise && typeof playPromise.then === 'function') {
        playPromise
          .then(() => {
            try {
              sharedAudioEl.pause();
              sharedAudioEl.currentTime = 0;
            } catch {
              // ignore
            }
          })
          .catch(() => {});
      }
    }
  } catch {
    // Non-fatal
  }
}

/**
 * Plays an ultra-subtle zero-asset Web Audio micro-earcon (65-75ms soft sine chime).
 * Fails silently if AudioContext is locked or unavailable.
 */
export function playVoiceEarcon(kind = 'start', { enabled = true } = {}) {
  if (!enabled || typeof window === 'undefined') return;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    if (!sharedAudioContext) {
      sharedAudioContext = new AudioCtx();
    }
    if (sharedAudioContext.state === 'suspended') {
      sharedAudioContext.resume().catch(() => {});
    }
    if (sharedAudioContext.state !== 'running') return;

    const now = sharedAudioContext.currentTime;
    const osc = sharedAudioContext.createOscillator();
    const gain = sharedAudioContext.createGain();
    osc.type = 'sine';

    if (kind === 'start') {
      osc.frequency.setValueAtTime(520, now);
      osc.frequency.exponentialRampToValueAtTime(700, now + 0.068);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.038, now + 0.014);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.075);
      osc.connect(gain);
      gain.connect(sharedAudioContext.destination);
      osc.start(now);
      osc.stop(now + 0.08);
    } else {
      osc.frequency.setValueAtTime(440, now);
      osc.frequency.exponentialRampToValueAtTime(320, now + 0.06);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.032, now + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.068);
      osc.connect(gain);
      gain.connect(sharedAudioContext.destination);
      osc.start(now);
      osc.stop(now + 0.072);
    }
  } catch {
    // Silent fail-safe
  }
}

export function stopAllPlayback() {
  if (sharedAudioEl) {
    try {
      sharedAudioEl.onended = null;
      sharedAudioEl.onerror = null;
      sharedAudioEl.pause();
      sharedAudioEl.currentTime = 0;
      sharedAudioEl.removeAttribute('src');
      sharedAudioEl.load?.();
    } catch {
      // ignore
    }
  }
  if (sharedAudioUrl) {
    try {
      URL.revokeObjectURL(sharedAudioUrl);
    } catch {
      // ignore
    }
    sharedAudioUrl = '';
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
  }
}

export function releaseActiveMicrophone() {
  if (activeRafId) {
    cancelAnimationFrame(activeRafId);
    activeRafId = 0;
  }
  if (activeMaxTimerId) {
    clearTimeout(activeMaxTimerId);
    activeMaxTimerId = 0;
  }
  if (activeRecorder) {
    try {
      activeRecorder.ondataavailable = null;
      activeRecorder.onstop = null;
      activeRecorder.onerror = null;
      if (activeRecorder.state !== 'inactive') {
        activeRecorder.stop();
      }
    } catch {
      // ignore
    }
    activeRecorder = null;
  }
  if (activeStream) {
    try {
      activeStream.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // ignore
        }
      });
    } catch {
      // ignore
    }
    activeStream = null;
  }
  if (activeMicContext) {
    try {
      if (activeMicContext.state !== 'closed') {
        activeMicContext.close().catch(() => {});
      }
    } catch {
      // ignore
    }
    activeMicContext = null;
  }
}

export function stopAllVoiceActivity() {
  advanceTurnId();
  stopAllPlayback();
  releaseActiveMicrophone();
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = String(reader.result || '');
      const idx = result.indexOf(',');
      resolve(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to read recorded audio'));
    reader.readAsDataURL(blob);
  });
}

function base64ToBlob(base64, mimeType = 'audio/wav') {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

/**
 * Starts microphone recording with live amplitude sampling and optional Hands-Free VAD auto-stop.
 * Returns a controller with { stop(): Promise<{ blob, mimeType, durationMs, peakRms }>, cancel(): void }.
 */
export async function startMicrophoneRecording({
  vadEnabled = false,
  vadSilenceMs = 1350,
  minSpeechMs = 450,
  maxDurationMs = MAX_RECORDING_MS,
  onLevel,
  onTick,
  onAutoStop,
} = {}) {
  if (!isMicrophoneSupported()) {
    throw new Error('Microphone recording is not supported in this browser.');
  }

  // Ensure any stale mic session is cleaned up first
  releaseActiveMicrophone();

  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });
  } catch (err) {
    const name = String(err?.name || '');
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
      throw new Error('Microphone permission was denied. Please allow mic access in your browser.');
    }
    if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
      throw new Error('No microphone was found on this device.');
    }
    throw new Error('Could not access microphone. Please check your device settings.');
  }

  activeStream = stream;

  const mimeType = pickSupportedRecordingMimeType((m) =>
    typeof MediaRecorder.isTypeSupported === 'function' ? MediaRecorder.isTypeSupported(m) : false
  );

  const recorderOptions = { audioBitsPerSecond: 28000 };
  if (mimeType) {
    recorderOptions.mimeType = mimeType;
  }

  let recorder;
  try {
    recorder = new MediaRecorder(stream, recorderOptions);
  } catch {
    recorder = new MediaRecorder(stream);
  }
  activeRecorder = recorder;

  const chunks = [];
  const startedAt = Date.now();
  let stopped = false;
  let cancelled = false;
  let peakRms = 0;

  // Setup AnalyserNode for live waveform & optional adaptive VAD
  let analyser = null;
  let timeDomainData = null;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (AudioCtx) {
      activeMicContext = new AudioCtx();
      if (activeMicContext.state === 'suspended') {
        activeMicContext.resume().catch(() => {});
      }
      const source = activeMicContext.createMediaStreamSource(stream);
      analyser = activeMicContext.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.72;
      source.connect(analyser);
      timeDomainData = new Uint8Array(analyser.fftSize);
    }
  } catch {
    analyser = null;
  }

  let noiseFloor = 0.012;
  let noiseSamples = 0;
  let speechDetectedAt = 0;
  let lastSpeechAt = 0;
  let autoStopFired = false;

  const sampleLoop = () => {
    if (stopped || cancelled) return;
    const now = Date.now();
    const elapsedMs = now - startedAt;

    let rms = 0;
    if (analyser && timeDomainData) {
      analyser.getByteTimeDomainData(timeDomainData);
      let sumSq = 0;
      for (let i = 0; i < timeDomainData.length; i += 1) {
        const centered = (timeDomainData[i] - 128) / 128;
        sumSq += centered * centered;
      }
      rms = Math.sqrt(sumSq / timeDomainData.length);
      if (rms > peakRms) peakRms = rms;
    }

    const normalizedLevel = Math.min(1, rms * 6.5);
    try {
      onLevel?.(normalizedLevel, rms);
      onTick?.(elapsedMs);
    } catch {
      // ignore UI callback errors
    }

    if (vadEnabled && !autoStopFired) {
      if (elapsedMs < 350) {
        noiseSamples += 1;
        noiseFloor = noiseFloor + (rms - noiseFloor) / noiseSamples;
      } else {
        const threshold = Math.max(0.022, Math.min(0.09, noiseFloor * 2.4 + 0.01));
        if (rms >= threshold) {
          if (!speechDetectedAt) speechDetectedAt = now;
          lastSpeechAt = now;
        } else if (
          speechDetectedAt &&
          lastSpeechAt &&
          lastSpeechAt - speechDetectedAt >= minSpeechMs &&
          now - lastSpeechAt >= vadSilenceMs
        ) {
          autoStopFired = true;
          try {
            onAutoStop?.('silence');
          } catch {
            // ignore
          }
          return;
        }
      }
    }

    activeRafId = requestAnimationFrame(sampleLoop);
  };

  let stopResolve = null;
  const stopPromise = new Promise((resolve) => {
    stopResolve = resolve;
  });

  recorder.ondataavailable = (event) => {
    if (event.data && event.data.size > 0) {
      chunks.push(event.data);
    }
  };

  recorder.onstop = () => {
    const durationMs = Date.now() - startedAt;
    const finalMime = recorder.mimeType || mimeType || 'audio/webm';
    const blob = cancelled ? null : new Blob(chunks, { type: finalMime });
    releaseActiveMicrophone();
    stopResolve?.({
      blob,
      mimeType: finalMime,
      durationMs,
      peakRms,
      cancelled,
    });
  };

  recorder.onerror = () => {
    cancelled = true;
    releaseActiveMicrophone();
    stopResolve?.({
      blob: null,
      mimeType: mimeType || 'audio/webm',
      durationMs: Date.now() - startedAt,
      peakRms,
      cancelled: true,
    });
  };

  recorder.start(250);
  activeRafId = requestAnimationFrame(sampleLoop);

  activeMaxTimerId = setTimeout(() => {
    if (!stopped && !cancelled) {
      if (typeof onAutoStop === 'function') {
        onAutoStop('max_duration');
      } else {
        stop();
      }
    }
  }, Math.min(MAX_RECORDING_MS, Number(maxDurationMs) || MAX_RECORDING_MS));

  const stop = () => {
    if (stopped) return stopPromise;
    stopped = true;
    if (activeRafId) {
      cancelAnimationFrame(activeRafId);
      activeRafId = 0;
    }
    if (activeMaxTimerId) {
      clearTimeout(activeMaxTimerId);
      activeMaxTimerId = 0;
    }
    try {
      if (recorder.state !== 'inactive') {
        recorder.stop();
      } else {
        releaseActiveMicrophone();
        stopResolve?.({
          blob: null,
          mimeType: mimeType || 'audio/webm',
          durationMs: Date.now() - startedAt,
          peakRms,
          cancelled: true,
        });
      }
    } catch {
      releaseActiveMicrophone();
      stopResolve?.({
        blob: null,
        mimeType: mimeType || 'audio/webm',
        durationMs: Date.now() - startedAt,
        peakRms,
        cancelled: true,
      });
    }
    return stopPromise;
  };

  const cancel = () => {
    cancelled = true;
    stopped = true;
    if (activeRafId) {
      cancelAnimationFrame(activeRafId);
      activeRafId = 0;
    }
    if (activeMaxTimerId) {
      clearTimeout(activeMaxTimerId);
      activeMaxTimerId = 0;
    }
    releaseActiveMicrophone();
    stopResolve?.({
      blob: null,
      mimeType: mimeType || 'audio/webm',
      durationMs: Date.now() - startedAt,
      peakRms,
      cancelled: true,
    });
  };

  return { stop, cancel };
}

/**
 * Transcribes a recorded audio Blob via hardened server endpoint POST /api/stt.
 */
export async function transcribeAudioBlob(blob, { language = 'auto', signal } = {}) {
  if (!blob || blob.size < 256) {
    return { ok: true, text: '', provider: 'too-short' };
  }
  if (blob.size > MAX_UPLOAD_BYTES) {
    throw new Error('Recording exceeded 3 MB limit. Please record a shorter message.');
  }

  const audioBase64 = await blobToBase64(blob);
  const res = await fetch('/api/stt', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      audioBase64,
      mimeType: blob.type || 'audio/webm',
      language,
    }),
    signal,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok || data?.ok === false) {
    throw new Error(data?.error || 'Could not transcribe audio. Please try again.');
  }

  const rawText = String(data?.text || '').trim();
  const isHallucination = rawText ? isLikelyWhisperHallucination(rawText) : false;
  const cleanText = isHallucination ? '' : rawText;
  const filtered = Boolean(data?.filtered || isHallucination);

  return {
    ok: true,
    text: cleanText,
    filtered,
    reason: data?.reason || (isHallucination ? 'hallucination_filtered' : undefined),
    provider: data?.provider || 'server-stt',
    durationMs: data?.durationMs || 0,
  };
}

function getCachedTtsChunk(key) {
  const hit = ttsMemoryCache.get(key);
  if (!hit) return null;
  // Refresh LRU recency
  ttsMemoryCache.delete(key);
  ttsMemoryCache.set(key, hit);
  return hit;
}

function setCachedTtsChunk(key, value) {
  if (ttsMemoryCache.has(key)) {
    ttsMemoryCache.delete(key);
  }
  ttsMemoryCache.set(key, value);
  while (ttsMemoryCache.size > TTS_CACHE_MAX_ENTRIES) {
    const oldest = ttsMemoryCache.keys().next().value;
    ttsMemoryCache.delete(oldest);
  }
}

async function fetchNeuralTtsChunk({ text, language, voice, signal }) {
  const cacheKey = text.length <= 120 ? `${voice}|${language}|${text}` : '';
  if (cacheKey) {
    const cached = getCachedTtsChunk(cacheKey);
    if (cached) {
      return { ok: true, ...cached, cached: true };
    }
  }

  try {
    const res = await fetch('/api/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, language, voice }),
      signal,
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data?.ok && data?.audioBase64) {
      const payload = {
        audioBase64: data.audioBase64,
        mimeType: data.mimeType || 'audio/wav',
      };
      if (cacheKey) {
        setCachedTtsChunk(cacheKey, payload);
      }
      return { ok: true, ...payload };
    }
    return {
      ok: false,
      fallback: 'browser',
      reason: data?.reason || 'tts_unavailable',
    };
  } catch (err) {
    if (err?.name === 'AbortError') {
      return { ok: false, aborted: true };
    }
    return { ok: false, fallback: 'browser', reason: 'network_error' };
  }
}

function playWavBase64({ audioBase64, mimeType, speechRate = 1.0, turnId, onAmplitude }) {
  return new Promise((resolve) => {
    if (turnId !== activeTurnId) {
      resolve({ cancelled: true });
      return;
    }

    stopAllPlayback();

    const blob = base64ToBlob(audioBase64, mimeType || 'audio/wav');
    const objectUrl = URL.createObjectURL(blob);
    sharedAudioUrl = objectUrl;

    if (!sharedAudioEl) {
      sharedAudioEl = new Audio();
      sharedAudioEl.playsInline = true;
    }

    sharedAudioEl.src = objectUrl;
    sharedAudioEl.playbackRate = Math.max(0.8, Math.min(1.3, Number(speechRate) || 1.0));

    let pulseTimer = 0;
    const stopPulse = () => {
      if (pulseTimer) {
        clearInterval(pulseTimer);
        pulseTimer = 0;
      }
      try {
        onAmplitude?.(0);
      } catch {
        // ignore
      }
    };

    const finish = (outcome) => {
      stopPulse();
      if (sharedAudioEl) {
        sharedAudioEl.onended = null;
        sharedAudioEl.onerror = null;
      }
      if (sharedAudioUrl === objectUrl) {
        try {
          URL.revokeObjectURL(objectUrl);
        } catch {
          // ignore
        }
        sharedAudioUrl = '';
      }
      resolve(outcome);
    };

    sharedAudioEl.onended = () => finish({ ok: true });
    sharedAudioEl.onerror = () => finish({ ok: false, error: 'audio_decode_error' });

    // Smooth organic speech pulse for Voice Orb while neural audio plays
    let phase = 0;
    pulseTimer = setInterval(() => {
      if (turnId !== activeTurnId || !sharedAudioEl || sharedAudioEl.paused) {
        stopPulse();
        return;
      }
      phase += 0.38;
      const level = 0.28 + Math.abs(Math.sin(phase) * 0.42 + Math.cos(phase * 1.7) * 0.22);
      try {
        onAmplitude?.(Math.min(1, level));
      } catch {
        // ignore
      }
    }, 55);

    const playAttempt = sharedAudioEl.play();
    if (playAttempt && typeof playAttempt.catch === 'function') {
      playAttempt.catch(() => {
        finish({ ok: false, error: 'autoplay_blocked' });
      });
    }
  });
}

function selectBestBrowserVoice(language) {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  const voices = window.speechSynthesis.getVoices?.() || [];
  if (voices.length === 0) return null;

  const targetPrefix = language === 'bn-BD' ? 'bn' : 'en';
  const exact = voices.find((v) => String(v.lang || '').toLowerCase() === language.toLowerCase());
  if (exact) return exact;

  const langMatch = voices.find((v) =>
    String(v.lang || '')
      .toLowerCase()
      .startsWith(targetPrefix)
  );
  if (langMatch) return langMatch;

  return voices.find((v) => v.default) || voices[0] || null;
}

function speakChunkWithBrowserSynthesis({ text, language, speechRate = 1.0, turnId, onAmplitude }) {
  return new Promise((resolve) => {
    if (turnId !== activeTurnId) {
      resolve({ cancelled: true });
      return;
    }
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      resolve({ ok: false, error: 'speech_synthesis_unavailable' });
      return;
    }

    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }

    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = language || 'en-US';
    utterance.rate = Math.max(0.8, Math.min(1.3, Number(speechRate) || 1.0));
    const chosenVoice = selectBestBrowserVoice(language);
    if (chosenVoice) {
      utterance.voice = chosenVoice;
    }

    let pulseTimer = 0;
    let settled = false;
    const finish = (outcome) => {
      if (settled) return;
      settled = true;
      if (pulseTimer) {
        clearInterval(pulseTimer);
        pulseTimer = 0;
      }
      try {
        onAmplitude?.(0);
      } catch {
        // ignore
      }
      resolve(outcome);
    };

    let phase = 0;
    pulseTimer = setInterval(() => {
      if (turnId !== activeTurnId) {
        finish({ cancelled: true });
        return;
      }
      phase += 0.4;
      const level = 0.25 + Math.abs(Math.sin(phase) * 0.4 + Math.sin(phase * 2.1) * 0.2);
      try {
        onAmplitude?.(Math.min(1, level));
      } catch {
        // ignore
      }
    }, 60);

    // Safety ceiling so speechSynthesis never hangs indefinitely on flaky mobile engines
    const safetyTimer = setTimeout(() => {
      finish({ ok: true, timedOut: true });
    }, Math.max(12000, text.length * 140));

    utterance.onend = () => {
      clearTimeout(safetyTimer);
      finish({ ok: true });
    };
    utterance.onerror = () => {
      clearTimeout(safetyTimer);
      finish({ ok: false, error: 'browser_tts_error' });
    };

    try {
      window.speechSynthesis.speak(utterance);
    } catch {
      clearTimeout(safetyTimer);
      finish({ ok: false, error: 'browser_tts_throw' });
    }
  });
}

/**
 * Speaks a NutriSense reply using sentence-chunked pipelining.
 * Uses Gemini Neural TTS (/api/tts) by default and automatically falls back to browser speechSynthesis
 * if quota is hit, network fails, or the user selects Fast Browser mode.
 */
export async function speakAssistantReply(rawText, { turnId, prefs = {}, onProvider, onAmplitude } = {}) {
  const sanitized = sanitizeTextForSpeech(rawText, {
    concise: true,
    maxWords: 70,
    maxSentences: 4,
  });
  if (!sanitized || turnId !== activeTurnId) {
    return { ok: true, provider: 'none' };
  }

  const language = detectSpeechLanguage(sanitized, prefs.language || 'auto');
  const voice = prefs.voice || 'Kore';
  const speechRate = Number(prefs.speechRate) || 1.0;
  const chunks = splitTextIntoSpeechChunks(sanitized, 210);
  if (chunks.length === 0) {
    return { ok: true, provider: 'none' };
  }

  let useBrowserFallback = prefs.ttsMode === 'browser';
  let activeProvider = useBrowserFallback ? 'browser' : 'neural';
  onProvider?.(activeProvider);

  const { controller, release } = createTurnAbortController();

  try {
    let prefetchedPromise = null;

    for (let i = 0; i < chunks.length; i += 1) {
      if (turnId !== activeTurnId) {
        return { ok: false, cancelled: true };
      }

      const chunk = chunks[i];

      if (!useBrowserFallback) {
        const currentFetch =
          prefetchedPromise ||
          fetchNeuralTtsChunk({
            text: chunk,
            language,
            voice,
            signal: controller.signal,
          });
        prefetchedPromise = null;

        // Pipeline pre-fetch of next sentence while awaiting/playing current sentence
        if (i + 1 < chunks.length) {
          prefetchedPromise = fetchNeuralTtsChunk({
            text: chunks[i + 1],
            language,
            voice,
            signal: controller.signal,
          });
        }

        const ttsRes = await currentFetch;
        if (turnId !== activeTurnId || ttsRes?.aborted) {
          return { ok: false, cancelled: true };
        }

        if (ttsRes?.ok && ttsRes.audioBase64) {
          const playRes = await playWavBase64({
            audioBase64: ttsRes.audioBase64,
            mimeType: ttsRes.mimeType,
            speechRate,
            turnId,
            onAmplitude,
          });
          if (turnId !== activeTurnId || playRes?.cancelled) {
            return { ok: false, cancelled: true };
          }
          if (playRes?.ok) {
            continue;
          }
        }

        // Seamless automatic fallback to browser TTS for this & remaining chunks
        useBrowserFallback = true;
        prefetchedPromise = null;
        activeProvider = 'browser-fallback';
        onProvider?.(activeProvider, ttsRes?.reason || 'fallback');
      }

      if (turnId !== activeTurnId) {
        return { ok: false, cancelled: true };
      }

      const synthRes = await speakChunkWithBrowserSynthesis({
        text: chunk,
        language,
        speechRate,
        turnId,
        onAmplitude,
      });
      if (turnId !== activeTurnId || synthRes?.cancelled) {
        return { ok: false, cancelled: true };
      }
    }

    return { ok: true, provider: activeProvider };
  } finally {
    release();
    try {
      onAmplitude?.(0);
    } catch {
      // ignore
    }
  }
}
