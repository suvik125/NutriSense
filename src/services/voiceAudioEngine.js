// src/services/voiceAudioEngine.js
// Singleton browser audio engine for NutriSense Voice Dictation & Hands-Free Voice Agent.
// Manages mic capture (AEC/NS/AGC), MediaRecorder (WebM Opus / iOS MP4), real-time waveform + VAD,
// monotonic turnId + AbortController cancellation, sentence-chunked /api/tts playback with LRU cache,
// and seamless automatic fallback to window.speechSynthesis.

import {
  detectSpeechLanguage,
  findBestBrowserVoice,
  isLikelyWhisperHallucination,
  pickSupportedRecordingMimeType,
  prepareSpokenSummary,
} from '../utils/voiceSpeech.js';

const MAX_RECORDING_MS = 60 * 1000;
const MAX_UPLOAD_BYTES = 3 * 1024 * 1024;
const SILENT_WAV_DATA_URI =
  'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA=';
const TTS_CACHE_MAX_ENTRIES = 16;
const TTS_ABORT_COOLDOWN_MS = 2500;
const TTS_CLIENT_TIMEOUT_MS = 15000;
const VOICES_WAIT_TIMEOUT_MS = 1200;
const NO_BANGLA_VOICE_HINT = 'No Bangla voice on this device — retrying Neural next turn';

export const MIN_SPEECH_PEAK_RMS = 0.0025;

let activeTurnId = 0;
let inlineCaptureActive = false;
let voiceOverlayActive = false;

let sharedAudioContext = null;
let sharedAudioEl = null;
let sharedAudioUrl = '';
let activeBufferSource = null;

const activeAbortControllers = new Set();
const ttsMemoryCache = new Map(); // key -> { audioBase64, mimeType }

// Strict max concurrency = 1 for /api/tts + cooldown timestamp after aborting an in-flight call
let activeTtsFetchController = null;
let lastTtsAbortedAt = 0;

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
  if (activeTtsFetchController) {
    lastTtsAbortedAt = Date.now();
    try {
      activeTtsFetchController.abort();
    } catch {
      // Ignore abort errors
    }
    activeTtsFetchController = null;
  }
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
  if (activeBufferSource) {
    try {
      activeBufferSource.onended = null;
      activeBufferSource.stop();
      activeBufferSource.disconnect();
    } catch {
      // ignore
    }
    activeBufferSource = null;
  }
  if (sharedAudioEl) {
    try {
      sharedAudioEl.onended = null;
      sharedAudioEl.onerror = null;
      sharedAudioEl.pause();
      sharedAudioEl.currentTime = 0;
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

function base64ToUint8Array(base64) {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function base64ToBlob(base64, mimeType = 'audio/wav') {
  return new Blob([base64ToUint8Array(base64)], { type: mimeType });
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

  const recorderOptions = { audioBitsPerSecond: 48000 };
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
      if (elapsedMs < 650) {
        noiseSamples += 1;
        noiseFloor = noiseFloor + (rms - noiseFloor) / noiseSamples;
      } else {
        const threshold = Math.max(0.016, Math.min(0.055, noiseFloor * 2.2 + 0.008));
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

function waitWithAbortSignal(ms, signal) {
  if (ms <= 0) return Promise.resolve(true);
  if (signal?.aborted) return Promise.resolve(false);
  return new Promise((resolve) => {
    let settled = false;
    const done = (ok) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        signal?.removeEventListener?.('abort', onAbort);
      } catch {
        // ignore
      }
      resolve(ok);
    };
    const onAbort = () => done(false);
    const timer = setTimeout(() => done(true), ms);
    try {
      signal?.addEventListener?.('abort', onAbort, { once: true });
    } catch {
      // ignore
    }
  });
}

async function fetchNeuralTtsSingle({ text, language, voice, signal, turnId }) {
  const cacheKey = text.length <= 220 ? `${voice}|${language}|${text}` : '';
  if (cacheKey) {
    const cached = getCachedTtsChunk(cacheKey);
    if (cached) {
      return { ok: true, ...cached, cached: true };
    }
  }

  // Enforce strict max concurrency = 1 for /api/tts
  if (activeTtsFetchController) {
    lastTtsAbortedAt = Date.now();
    try {
      activeTtsFetchController.abort();
    } catch {
      // ignore
    }
    activeTtsFetchController = null;
  }

  // Brief 2.5s cooldown after aborting an in-flight /api/tts request to avoid overlapping upstream hangs
  if (lastTtsAbortedAt > 0) {
    const elapsedSinceAbort = Date.now() - lastTtsAbortedAt;
    if (elapsedSinceAbort < TTS_ABORT_COOLDOWN_MS) {
      const waited = await waitWithAbortSignal(TTS_ABORT_COOLDOWN_MS - elapsedSinceAbort, signal);
      if (!waited || turnId !== activeTurnId) {
        return { ok: false, aborted: true };
      }
    }
  }

  if (signal?.aborted || turnId !== activeTurnId) {
    return { ok: false, aborted: true };
  }

  const ttsController = new AbortController();
  activeTtsFetchController = ttsController;
  let didClientTimeout = false;

  const clientTimeoutId = setTimeout(() => {
    didClientTimeout = true;
    try {
      ttsController.abort();
    } catch {
      // ignore
    }
  }, TTS_CLIENT_TIMEOUT_MS);

  const onParentAbort = () => {
    if (activeTtsFetchController === ttsController) {
      lastTtsAbortedAt = Date.now();
    }
    try {
      ttsController.abort();
    } catch {
      // ignore
    }
  };
  try {
    signal?.addEventListener?.('abort', onParentAbort, { once: true });
  } catch {
    // ignore
  }

  try {
    const res = await fetch('/api/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, language, voice }),
      signal: ttsController.signal,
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
      stage: data?.stage,
      elapsedMs: data?.elapsedMs,
      upstreamStatus: data?.upstreamStatus,
    };
  } catch (err) {
    if (didClientTimeout && !signal?.aborted && turnId === activeTurnId) {
      lastTtsAbortedAt = Date.now();
      return { ok: false, fallback: 'browser', reason: 'timeout' };
    }
    if (err?.name === 'AbortError' || ttsController.signal.aborted || signal?.aborted) {
      lastTtsAbortedAt = Date.now();
      return { ok: false, aborted: true };
    }
    return { ok: false, fallback: 'browser', reason: 'network_error' };
  } finally {
    clearTimeout(clientTimeoutId);
    if (activeTtsFetchController === ttsController) {
      activeTtsFetchController = null;
    }
    try {
      signal?.removeEventListener?.('abort', onParentAbort);
    } catch {
      // ignore
    }
  }
}

async function playWavViaWebAudio({ audioBase64, speechRate = 1.0, turnId, onAmplitude }) {
  if (turnId !== activeTurnId) return { cancelled: true };
  if (typeof window === 'undefined') return { ok: false, error: 'webaudio_unavailable' };
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return { ok: false, error: 'webaudio_unavailable' };

  try {
    if (!sharedAudioContext || sharedAudioContext.state === 'closed') {
      sharedAudioContext = new AudioCtx();
    }
    if (sharedAudioContext.state === 'suspended') {
      await sharedAudioContext.resume();
    }
    if (turnId !== activeTurnId) return { cancelled: true };
    if (sharedAudioContext.state !== 'running') {
      return { ok: false, error: 'autoplay_blocked' };
    }

    const bytes = base64ToUint8Array(audioBase64);
    const arrayBuffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    const decoded = await sharedAudioContext.decodeAudioData(arrayBuffer);
    if (turnId !== activeTurnId) return { cancelled: true };

    return await new Promise((resolve) => {
      const source = sharedAudioContext.createBufferSource();
      source.buffer = decoded;
      source.playbackRate.value = Math.max(0.8, Math.min(1.3, Number(speechRate) || 1.0));
      source.connect(sharedAudioContext.destination);
      activeBufferSource = source;

      let pulseTimer = 0;
      let settled = false;
      const finish = (outcome) => {
        if (settled) return;
        settled = true;
        if (pulseTimer) {
          clearInterval(pulseTimer);
          pulseTimer = 0;
        }
        if (activeBufferSource === source) {
          activeBufferSource = null;
        }
        try {
          source.onended = null;
          source.disconnect();
        } catch {
          // ignore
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
        if (turnId !== activeTurnId || activeBufferSource !== source) {
          finish({ cancelled: true });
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

      source.onended = () => finish({ ok: true, via: 'webaudio' });
      try {
        source.start(0);
      } catch {
        finish({ ok: false, error: 'autoplay_blocked' });
      }
    });
  } catch {
    return { ok: false, error: 'autoplay_blocked' };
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
    let settled = false;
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

    const cleanupAudioEl = () => {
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
    };

    const finish = (outcome) => {
      if (settled) return;
      settled = true;
      cleanupAudioEl();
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
      playAttempt.catch(async () => {
        if (settled) return;
        cleanupAudioEl();
        if (turnId !== activeTurnId) {
          settled = true;
          resolve({ cancelled: true });
          return;
        }
        // Desktop Chrome/Safari fallback: decode & play neural WAV via unlocked AudioContext
        const webAudioRes = await playWavViaWebAudio({
          audioBase64,
          speechRate,
          turnId,
          onAmplitude,
        });
        settled = true;
        resolve(webAudioRes);
      });
    }
  });
}

function waitForBrowserVoices(timeoutMs = VOICES_WAIT_TIMEOUT_MS) {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      resolve([]);
      return;
    }
    const synth = window.speechSynthesis;
    const initial = synth.getVoices?.() || [];
    if (initial.length > 0) {
      resolve(initial);
      return;
    }

    let settled = false;
    let timer = 0;
    const finish = () => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      try {
        synth.removeEventListener?.('voiceschanged', onVoicesChanged);
      } catch {
        // ignore
      }
      resolve(synth.getVoices?.() || []);
    };
    const onVoicesChanged = () => {
      const loaded = synth.getVoices?.() || [];
      if (loaded.length > 0) {
        finish();
      }
    };

    try {
      synth.addEventListener?.('voiceschanged', onVoicesChanged);
    } catch {
      // ignore
    }
    timer = setTimeout(finish, timeoutMs);
  });
}

async function speakWithBrowserSynthesis({ text, language, speechRate = 1.0, turnId, onAmplitude }) {
  if (turnId !== activeTurnId) {
    return { cancelled: true };
  }
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return { ok: false, error: 'speech_synthesis_unavailable' };
  }

  const voices = await waitForBrowserVoices(VOICES_WAIT_TIMEOUT_MS);
  if (turnId !== activeTurnId) {
    return { cancelled: true };
  }

  const chosenVoice = findBestBrowserVoice(voices, language, text);
  const needsBangla =
    String(language || '')
      .trim()
      .toLowerCase()
      .startsWith('bn') || /[\u0980-\u09FF]/.test(String(text || ''));

  // Never let macOS/Chrome English voices spell out Bangla Unicode character names
  if (needsBangla && !chosenVoice) {
    return {
      ok: true,
      skipped: true,
      reason: 'no_bangla_browser_voice',
      statusHint: NO_BANGLA_VOICE_HINT,
    };
  }

  return new Promise((resolve) => {
    if (turnId !== activeTurnId) {
      resolve({ cancelled: true });
      return;
    }

    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }

    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = chosenVoice?.lang || language || 'en-US';
    utterance.rate = Math.max(0.8, Math.min(1.3, Number(speechRate) || 1.0));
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
 * Speaks a concise NutriSense reply (disclaimer-stripped, <= 220 chars / first 2 sentences)
 * via a single serialized /api/tts request (max concurrency = 1, zero parallel prefetching).
 * Falls back cleanly to browser speechSynthesis for the current turn only (never mutating saved prefs),
 * and skips Bangla browser synthesis when no Bangla voice exists on the device.
 */
export async function speakAssistantReply(rawText, { turnId, prefs = {}, onProvider, onAmplitude } = {}) {
  const spokenText = prepareSpokenSummary(rawText, {
    maxChars: 220,
    maxSentences: 2,
  });
  if (!spokenText || turnId !== activeTurnId) {
    return { ok: true, provider: 'none' };
  }

  const language = detectSpeechLanguage(spokenText, prefs.language || 'auto');
  const voice = prefs.voice || 'Kore';
  const speechRate = Number(prefs.speechRate) || 1.0;

  let useBrowserFallback = prefs.ttsMode === 'browser';
  let activeProvider = useBrowserFallback ? 'browser' : 'neural';
  onProvider?.(activeProvider);

  const { controller, release } = createTurnAbortController();

  let fallbackReason = '';

  try {
    if (!useBrowserFallback) {
      const ttsRes = await fetchNeuralTtsSingle({
        text: spokenText,
        language,
        voice,
        signal: controller.signal,
        turnId,
      });

      if (turnId !== activeTurnId || ttsRes?.aborted) {
        return { ok: false, cancelled: true };
      }

      let playFailureReason = '';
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
          return { ok: true, provider: 'neural' };
        }
        playFailureReason = playRes?.error || 'playback_failed';
      }

      // Temporary fallback for this turn ONLY (never overwrites saved Neural preference)
      fallbackReason = playFailureReason || ttsRes?.reason || 'fallback';
      useBrowserFallback = true;
      activeProvider = 'browser-fallback';
      onProvider?.(activeProvider, fallbackReason);
    }

    if (turnId !== activeTurnId) {
      return { ok: false, cancelled: true };
    }

    const synthRes = await speakWithBrowserSynthesis({
      text: spokenText,
      language,
      speechRate,
      turnId,
      onAmplitude,
    });
    if (turnId !== activeTurnId || synthRes?.cancelled) {
      return { ok: false, cancelled: true };
    }

    if (synthRes?.reason === 'no_bangla_browser_voice') {
      activeProvider = 'caption-only';
      onProvider?.(activeProvider, 'no_bangla_browser_voice', fallbackReason);
      return {
        ok: true,
        provider: activeProvider,
        reason: 'no_bangla_browser_voice',
        fallbackReason,
        statusHint: NO_BANGLA_VOICE_HINT,
      };
    }

    return { ok: true, provider: activeProvider, fallbackReason };
  } finally {
    release();
    try {
      onAmplitude?.(0);
    } catch {
      // ignore
    }
  }
}
