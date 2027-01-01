// src/utils/voiceSpeech.js
// Pure, unit-testable speech utilities for NutriSense Voice Dictation & Hands-Free Voice Agent.
// Handles Bangla/Banglish/English detection, TTS sanitization, sentence chunking,
// Whisper hallucination filtering, MediaRecorder MIME negotiation, visual action routing,
// and persisted user voice preferences.

export const VOICE_PREFS_STORAGE_KEY = 'nutrisense_voice_prefs_v1';

export const VOICE_OPTIONS = [
  { id: 'Kore', label: 'Kore', tagline: 'Warm & balanced' },
  { id: 'Puck', label: 'Puck', tagline: 'Bright & upbeat' },
  { id: 'Zephyr', label: 'Zephyr', tagline: 'Calm & airy' },
  { id: 'Charon', label: 'Charon', tagline: 'Deep & steady' },
  { id: 'Fenrir', label: 'Fenrir', tagline: 'Crisp & energetic' },
];

export const DEFAULT_VOICE_PREFS = Object.freeze({
  voice: 'Kore',
  ttsMode: 'neural', // 'neural' | 'browser'
  language: 'auto', // 'auto' | 'bn-BD' | 'en-US'
  captions: true,
  autoListen: true,
  handsFreeBargeIn: false, // Tap-to-interrupt default for echo safety on phones
  speechRate: 1.0, // 0.85 .. 1.25
});

const ALLOWED_VOICES = new Set(VOICE_OPTIONS.map((v) => v.id));
const ALLOWED_TTS_MODES = new Set(['neural', 'browser']);
const ALLOWED_LANGUAGES = new Set(['auto', 'bn-BD', 'en-US']);

const WHISPER_HALLUCINATION_RE = [
  /^thank you(?: very much)?(?:\s+for\s+watching)?[.!?\s]*$/i,
  /^thanks(?:\s+for\s+watching)?[.!?\s]*$/i,
  /^please subscribe(?:\s+to\s+my\s+channel)?[.!?\s]*$/i,
  /^subtitles?\s+by\b/i,
  /^transcribed\s+by\b/i,
  /^amara\.org/i,
  /^you[.!?\s]*$/i,
  /^bye(?:[- ]bye)?[.!?\s]*$/i,
  /^[\s.,!?;:\-–—…।]+$/,
  /^ধন্যবাদ[.।!\s]*দেখার\s+জন্য/i,
];

/**
 * Strips Markdown formatting, RAG citations ([S1], [S2]), URLs, and emojis
 * so Neural and Browser TTS sound crisp and conversational.
 */
export function sanitizeTextForSpeech(rawText = '') {
  let text = String(rawText || '');
  if (!text.trim()) return '';

  // Remove code blocks and inline code ticks
  text = text.replace(/```[\s\S]*?```/g, ' ');
  text = text.replace(/`([^`]+)`/g, '$1');

  // Remove RAG citations like [S1], [S2, S3], [1]
  text = text.replace(/\[S\d+(?:\s*,\s*S?\d+)*\]/gi, '');

  // Convert markdown links [label](url) -> label, then strip bare URLs
  text = text.replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, '$1');
  text = text.replace(/https?:\/\/\S+/g, '');

  // Remove Markdown headings, blockquotes, emphasis markers, and table pipes
  text = text.replace(/^\s{0,3}#{1,6}\s+/gm, '');
  text = text.replace(/^\s*>\s?/gm, '');
  text = text.replace(/^\s*[-*•]\s+/gm, '');
  text = text.replace(/\*\*([^*]+)\*\*/g, '$1');
  text = text.replace(/__([^_]+)__/g, '$1');
  text = text.replace(/\*([^*\n]+)\*/g, '$1');
  text = text.replace(/(^|\s)_([^_\n]+)_(?=\s|[.,!?।]|$)/g, '$1$2');
  text = text.replace(/[|]/g, ', ');

  // Replace middle-dot separators with natural spoken pauses
  text = text.replace(/\s*·\s*/g, ', ');

  // Strip emojis & dingbats while preserving Latin, Bangla (\u0980-\u09FF), numbers & punctuation
  text = text.replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '');

  // Expand common nutrition abbreviations when paired with numbers
  const isBangla = /[\u0980-\u09FF]/.test(text);
  if (!isBangla) {
    text = text.replace(/(\d+(?:\.\d+)?)\s*kcal\b/gi, '$1 calories');
    text = text.replace(/(\d+(?:\.\d+)?)\s*g\b/g, '$1 grams');
    text = text.replace(/(\d+(?:\.\d+)?)\s*mg\b/gi, '$1 milligrams');
    text = text.replace(/(\d+(?:\.\d+)?)\s*ml\b/gi, '$1 milliliters');
  }

  // Collapse newlines into sentence pauses and normalize whitespace
  text = text.replace(/\n{2,}/g, '. ');
  text = text.replace(/\n/g, ', ');
  text = text.replace(/\s+([.,!?।])/g, '$1');
  text = text.replace(/([.,!?।])\s*\./g, '$1');
  text = text.replace(/\s+/g, ' ').trim();

  return text;
}

/**
 * Detects whether text should be synthesized in Bangla (bn-BD) or English (en-US).
 * Explicit user preference ('bn-BD' or 'en-US') is respected unless the text clearly uses Bengali script.
 */
export function detectSpeechLanguage(text = '', preferredLang = 'auto') {
  const str = String(text || '');
  const banglaMatches = str.match(/[\u0980-\u09FF]/g);
  const banglaCount = banglaMatches ? banglaMatches.length : 0;

  // If the text actually contains Bengali script, always synthesize in bn-BD so pronunciation works
  if (banglaCount >= 3) {
    return 'bn-BD';
  }
  if (preferredLang === 'bn-BD' || preferredLang === 'en-US') {
    return preferredLang;
  }
  return 'en-US';
}

/**
 * Splits spoken text into natural sentence chunks (supporting English . ? ! and Bangla ।)
 * bounded by maxChars so Time-to-First-Audio stays fast and under API limits.
 */
export function splitTextIntoSpeechChunks(text = '', maxChars = 220) {
  const cleaned = String(text || '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];
  const cap = Math.max(60, Math.min(480, Number(maxChars) || 220));

  if (cleaned.length <= cap) {
    return [cleaned];
  }

  // Split on English & Bangla sentence terminators while keeping punctuation attached
  const rawSentences = cleaned
    .split(/(?<=[.!?।])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const chunks = [];
  let current = '';

  const pushLongSentence = (sentence) => {
    const words = sentence.split(/\s+/);
    let buf = '';
    for (const word of words) {
      if (!buf) {
        buf = word;
      } else if (buf.length + 1 + word.length <= cap) {
        buf = `${buf} ${word}`;
      } else {
        chunks.push(buf);
        buf = word;
      }
    }
    if (buf) chunks.push(buf);
  };

  for (const sentence of rawSentences) {
    if (sentence.length > cap) {
      if (current) {
        chunks.push(current);
        current = '';
      }
      pushLongSentence(sentence);
      continue;
    }

    if (!current) {
      current = sentence;
    } else if (current.length + 1 + sentence.length <= cap) {
      current = `${current} ${sentence}`;
    } else {
      chunks.push(current);
      current = sentence;
    }
  }

  if (current) {
    chunks.push(current);
  }

  return chunks;
}

/**
 * Filters known Whisper silence hallucinations and empty punctuation-only artifacts.
 */
export function isLikelyWhisperHallucination(transcript = '') {
  const trimmed = String(transcript || '').replace(/\s+/g, ' ').trim();
  if (!trimmed) return true;
  if (trimmed.length <= 1) return true;
  return WHISPER_HALLUCINATION_RE.some((re) => re.test(trimmed));
}

/**
 * Selects the best cross-browser MediaRecorder MIME type (Chrome/Edge/Firefox WebM Opus, iOS Safari MP4/AAC).
 */
export function pickSupportedRecordingMimeType(isTypeSupportedFn) {
  if (typeof isTypeSupportedFn !== 'function') {
    return 'audio/webm';
  }
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4;codecs=mp4a.40.2',
    'audio/mp4',
    'audio/ogg;codecs=opus',
  ];
  for (const candidate of candidates) {
    try {
      if (isTypeSupportedFn(candidate)) {
        return candidate;
      }
    } catch {
      // ignore probe errors
    }
  }
  return '';
}

/**
 * Classifies executed NutriSense app-control action labels so Voice Agent can gracefully
 * handle visual modals / PDF print views / page navigation without trapping them behind the overlay.
 */
export function classifyVoiceOverlayAction(executedActions = [], pdfAction = null) {
  const list = Array.isArray(executedActions) ? executedActions.map((a) => String(a || '')) : [];
  if (pdfAction || list.some((a) => /\b(pdf|report|export|weekly nutricard|nutricard)\b/i.test(a))) {
    const isNutriCard = list.some((a) => /nutricard/i.test(a));
    return {
      behavior: 'auto_close_after_speech',
      ctaLabel: isNutriCard ? 'Open NutriCard ↗' : 'View PDF ↗',
    };
  }
  if (
    list.some((a) =>
      /\b(navigated to|opened .*notifications|switched to|illness|recovery|regenerated|swapped)\b/i.test(a)
    )
  ) {
    return {
      behavior: 'show_view_cta',
      ctaLabel: 'View now ↗',
    };
  }
  return {
    behavior: 'stay_open',
    ctaLabel: '',
  };
}

/**
 * Formats elapsed recording seconds as M:SS.
 */
export function formatVoiceTimer(elapsedMs = 0) {
  const totalSec = Math.max(0, Math.floor(Number(elapsedMs || 0) / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

/**
 * Loads persisted voice preferences safely from localStorage.
 */
export function loadVoicePrefs(storage) {
  try {
    const ref = storage || (typeof window !== 'undefined' ? window.localStorage : null);
    if (!ref) return { ...DEFAULT_VOICE_PREFS };
    const raw = ref.getItem(VOICE_PREFS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_VOICE_PREFS };
    const parsed = JSON.parse(raw);
    const rate = Number(parsed?.speechRate);
    return {
      voice: ALLOWED_VOICES.has(parsed?.voice) ? parsed.voice : DEFAULT_VOICE_PREFS.voice,
      ttsMode: ALLOWED_TTS_MODES.has(parsed?.ttsMode) ? parsed.ttsMode : DEFAULT_VOICE_PREFS.ttsMode,
      language: ALLOWED_LANGUAGES.has(parsed?.language)
        ? parsed.language
        : DEFAULT_VOICE_PREFS.language,
      captions:
        typeof parsed?.captions === 'boolean' ? parsed.captions : DEFAULT_VOICE_PREFS.captions,
      autoListen:
        typeof parsed?.autoListen === 'boolean'
          ? parsed.autoListen
          : DEFAULT_VOICE_PREFS.autoListen,
      handsFreeBargeIn:
        typeof parsed?.handsFreeBargeIn === 'boolean'
          ? parsed.handsFreeBargeIn
          : DEFAULT_VOICE_PREFS.handsFreeBargeIn,
      speechRate:
        Number.isFinite(rate) && rate >= 0.8 && rate <= 1.3
          ? Math.round(rate * 100) / 100
          : DEFAULT_VOICE_PREFS.speechRate,
    };
  } catch {
    return { ...DEFAULT_VOICE_PREFS };
  }
}

/**
 * Persists partial or full voice preferences safely to localStorage.
 */
export function saveVoicePrefs(patch = {}, storage) {
  const current = loadVoicePrefs(storage);
  const merged = { ...current, ...(patch || {}) };
  const sanitized = {
    voice: ALLOWED_VOICES.has(merged.voice) ? merged.voice : DEFAULT_VOICE_PREFS.voice,
    ttsMode: ALLOWED_TTS_MODES.has(merged.ttsMode) ? merged.ttsMode : DEFAULT_VOICE_PREFS.ttsMode,
    language: ALLOWED_LANGUAGES.has(merged.language)
      ? merged.language
      : DEFAULT_VOICE_PREFS.language,
    captions: Boolean(merged.captions),
    autoListen: Boolean(merged.autoListen),
    handsFreeBargeIn: Boolean(merged.handsFreeBargeIn),
    speechRate:
      Number.isFinite(Number(merged.speechRate)) &&
      Number(merged.speechRate) >= 0.8 &&
      Number(merged.speechRate) <= 1.3
        ? Math.round(Number(merged.speechRate) * 100) / 100
        : DEFAULT_VOICE_PREFS.speechRate,
  };
  try {
    const ref = storage || (typeof window !== 'undefined' ? window.localStorage : null);
    if (ref) {
      ref.setItem(VOICE_PREFS_STORAGE_KEY, JSON.stringify(sanitized));
    }
  } catch {
    // Ignore storage quota errors
  }
  return sanitized;
}
