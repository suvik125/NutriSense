// src/utils/voiceSpeech.js
// Pure, unit-testable speech & caption utilities for NutriSense Voice Dictation & Hands-Free Voice Agent.
// Handles literal \n unescaping, clean borderless caption formatting, concise TTS summarization,
// Bangla/Banglish/English detection, sentence chunking, Whisper hallucination filtering,
// MediaRecorder MIME negotiation, visual action routing, and persisted voice preferences.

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
  soundEffects: true, // Subtle Web Audio earcons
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
  /^সাবস্ক্রাইব\s+করুন/i,
  /^পরবর্তী\s+ভিডিও/i,
];

function unescapeLiteralControlSequences(raw = '') {
  return String(raw || '')
    .replace(/\\r\\n/g, '\n')
    .replace(/\\n/g, '\n')
    .replace(/\\t/g, ' ')
    .replace(/\r\n/g, '\n');
}

function normalizeMathSymbols(text, isBangla) {
  let out = String(text || '');
  out = out.replace(/≈\s*/g, isBangla ? 'প্রায় ' : 'about ');
  out = out.replace(/≤\s*/g, isBangla ? 'সর্বোচ্চ ' : 'up to ');
  out = out.replace(/≥\s*/g, isBangla ? 'কমপক্ষে ' : 'at least ');
  return out;
}

function cleanBrokenPunctuation(text) {
  return String(text || '')
    .replace(/:\s*,+/g, ':')
    .replace(/,\s*:/g, ':')
    .replace(/,\s*,+/g, ',')
    .replace(/([.!?।])\s*,+/g, '$1')
    .replace(/\s+([.,!?;:।])/g, '$1')
    .replace(/([.,!?।])\s*\./g, '$1')
    .replace(/:\s*\./g, ':');
}

/**
 * Formats an AI reply cleanly for borderless on-screen Voice Captions:
 * - Unescapes literal \n / \t sequences into real newlines
 * - Strips Markdown syntax (**bold**, ### headings, backticks, [S1] citations, URLs)
 * - Replaces ≈ / ≤ / ≥ with natural Bangla or English phrasing
 * - Fixes punctuation glitches like `:,` -> `:`
 * - Formats bullets cleanly so literal `\n-` never leaks to the screen
 */
export function formatCaptionText(rawText = '') {
  let text = unescapeLiteralControlSequences(rawText);
  if (!text.trim()) return '';

  // Remove code blocks and inline code ticks
  text = text.replace(/```[\s\S]*?```/g, ' ');
  text = text.replace(/`([^`]+)`/g, '$1');

  // Remove RAG citations like [S1], [S2, S3]
  text = text.replace(/\[S\d+(?:\s*,\s*S?\d+)*\]/gi, '');

  // Convert markdown links [label](url) -> label and strip bare URLs
  text = text.replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, '$1');
  text = text.replace(/https?:\/\/\S+/g, '');

  // Strip headings, blockquotes, emphasis markers, and table pipes
  text = text.replace(/^\s{0,3}#{1,6}\s+/gm, '');
  text = text.replace(/^\s*>\s?/gm, '');
  text = text.replace(/\*\*([^*]+)\*\*/g, '$1');
  text = text.replace(/__([^_]+)__/g, '$1');
  text = text.replace(/\*([^*\n]+)\*/g, '$1');
  text = text.replace(/(^|\s)_([^_\n]+)_(?=\s|[.,!?।]|$)/g, '$1$2');
  text = text.replace(/[|]/g, ', ');

  // Normalize math symbols according to script
  const isBangla = /[\u0980-\u09FF]/.test(text);
  text = normalizeMathSymbols(text, isBangla);

  // Strip emojis & dingbats while keeping Bangla, Latin, digits & clean punctuation
  text = text.replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '');

  // Process line-by-line so bullets render cleanly without raw `- ` or `\n-` artifacts
  const lines = text
    .split('\n')
    .map((line) => {
      let l = line.replace(/\s*·\s*/g, ' · ').trim();
      if (!l) return '';
      if (/^[-*•]\s+/.test(l)) {
        l = `• ${l.replace(/^[-*•]\s+/, '').trim()}`;
      }
      l = cleanBrokenPunctuation(l).replace(/[ \t]{2,}/g, ' ').trim();
      return l;
    })
    .filter(Boolean);

  return lines.join('\n').trim();
}

/**
 * Keeps spoken TTS concise (2-4 natural spoken sentences, under maxWords) so long profile
 * or fast-path summaries stay crisp in Voice Mode while full text remains scrollable in captions.
 */
export function summarizeForVoicePlayback(text = '', { maxWords = 70, maxSentences = 4 } = {}) {
  const cleaned = String(text || '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return '';

  const words = cleaned.split(/\s+/);
  if (words.length <= maxWords) {
    return cleaned;
  }

  const sentences = cleaned
    .split(/(?<=[.!?।])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const selected = [];
  let wordCount = 0;

  for (const sentence of sentences) {
    const sWords = sentence.split(/\s+/).length;
    if (selected.length >= maxSentences) break;
    if (selected.length > 0 && wordCount + sWords > maxWords) break;
    selected.push(sentence);
    wordCount += sWords;
    if (wordCount >= maxWords) break;
  }

  if (selected.length > 0) {
    const joined = selected.join(' ').trim();
    if (joined.split(/\s+/).length <= maxWords + 8) {
      return joined;
    }
  }

  // Fallback word-level trim ending cleanly without cutting a word in half
  const trimmedWords = words.slice(0, maxWords).join(' ').replace(/[,;:\-]+$/, '').trim();
  const isBangla = /[\u0980-\u09FF]/.test(trimmedWords);
  return /[.!?।]$/.test(trimmedWords)
    ? trimmedWords
    : `${trimmedWords}${isBangla ? '।' : '.'}`;
}

/**
 * Strips Markdown formatting, literal \n escapes, RAG citations ([S1], [S2]), URLs, and emojis,
 * expands nutrition abbreviations & symbols, and caps spoken length cleanly for Neural/Browser TTS.
 */
export function sanitizeTextForSpeech(rawText = '', options = {}) {
  let text = unescapeLiteralControlSequences(rawText);
  if (!text.trim()) return '';

  // Remove code blocks and inline code ticks
  text = text.replace(/```[\s\S]*?```/g, ' ');
  text = text.replace(/`([^`]+)`/g, '$1');

  // Remove RAG citations like [S1], [S2, S3]
  text = text.replace(/\[S\d+(?:\s*,\s*S?\d+)*\]/gi, '');

  // Convert markdown links [label](url) -> label, then strip bare URLs
  text = text.replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, '$1');
  text = text.replace(/https?:\/\/\S+/g, '');

  // Remove Markdown headings, blockquotes, list markers, emphasis, and table pipes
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

  // Normalize math symbols and expand English nutrition units
  const isBangla = /[\u0980-\u09FF]/.test(text);
  text = normalizeMathSymbols(text, isBangla);
  if (!isBangla) {
    text = text.replace(/(\d+(?:\.\d+)?)\s*kcal\b/gi, '$1 calories');
    text = text.replace(/(\d+(?:\.\d+)?)\s*g\b/g, '$1 grams');
    text = text.replace(/(\d+(?:\.\d+)?)\s*mg\b/gi, '$1 milligrams');
    text = text.replace(/(\d+(?:\.\d+)?)\s*ml\b/gi, '$1 milliliters');
  }

  // Collapse newlines into natural spoken pauses without creating `:,` glitches
  text = text.replace(/:\s*\n+/g, ': ');
  text = text.replace(/\n{2,}/g, isBangla ? '। ' : '. ');
  text = text.replace(/\n/g, ', ');
  text = cleanBrokenPunctuation(text);
  text = text.replace(/\s+/g, ' ').trim();

  if (options?.concise) {
    return summarizeForVoicePlayback(text, {
      maxWords: options.maxWords || 70,
      maxSentences: options.maxSentences || 4,
    });
  }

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
      soundEffects:
        typeof parsed?.soundEffects === 'boolean'
          ? parsed.soundEffects
          : DEFAULT_VOICE_PREFS.soundEffects,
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
    soundEffects: Boolean(merged.soundEffects),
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
