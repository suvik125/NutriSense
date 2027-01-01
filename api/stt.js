// api/stt.js
// Hardened $0 Serverless Speech-to-Text endpoint for NutriSense AI Copilot.
// Primary: Groq whisper-large-v3-turbo (sub-second Bangla, Banglish & English)
// Fallback: Gemini gemini-3.5-transcribe via @google/genai v1beta Interactions API

import { GoogleGenAI } from '@google/genai';

const GROQ_STT_ENDPOINT = 'https://api.groq.com/openai/v1/audio/transcriptions';
const GROQ_STT_MODEL = 'whisper-large-v3-turbo';
const GEMINI_STT_MODEL = 'gemini-3.5-transcribe';

const MAX_RAW_AUDIO_BYTES = 3 * 1024 * 1024; // 3.0 MB raw audio cap (< 4.5 MB Vercel limit after base64)
const MAX_BASE64_CHARS = Math.ceil((MAX_RAW_AUDIO_BYTES * 4) / 3) + 1024;
const UPSTREAM_TIMEOUT_MS = 18000;

const RATE_LIMIT_WINDOW_MS = 60 * 1000;
const RATE_LIMIT_MAX_REQ = 25;
const ipRateBuckets = new Map();

const NUTRISENSE_WHISPER_PROMPT_BN =
  'ভাত, ডাল, মাছ, ইলিশ, রুই, মুরগি, গরু, ডিম, রুটি, পরোটা, খিচুড়ি, ভর্তা, শাক, সবজি, পানি, গ্লাস, ক্যালোরি, প্রোটিন, খাবার, জ্বর, সর্দি, গ্যাস্ট্রিক, ডায়াবেটিস, আজকের প্রোগ্রেস, মিল প্ল্যান, NutriSense, calorie, protein, hydration.';
const NUTRISENSE_WHISPER_PROMPT_EN =
  'NutriSense nutrition assistant: calorie, protein, carbs, fat, fiber, meal plan, hydration, water, NutriCard, rice, chicken, fish, egg, lentil, fever, cold, gastritis.';

function getWhisperPrompt(languageHint) {
  return languageHint === 'en' ? NUTRISENSE_WHISPER_PROMPT_EN : NUTRISENSE_WHISPER_PROMPT_BN;
}

const HALLUCINATION_PATTERNS = [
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

let cachedAudioAi = null;
let cachedAudioAiKey = '';

function getAudioAiClient(apiKey) {
  if (!apiKey) return null;
  if (cachedAudioAi && cachedAudioAiKey === apiKey) return cachedAudioAi;
  cachedAudioAiKey = apiKey;
  cachedAudioAi = new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
  return cachedAudioAi;
}

function redactSecrets(text, secrets = []) {
  let out = String(text || '');
  for (const s of secrets) {
    if (s && s.length > 6) {
      out = out.split(s).join('[REDACTED]');
    }
  }
  return out
    .replace(/gsk_[A-Za-z0-9_-]{12,}/g, '[REDACTED_GROQ_KEY]')
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, '[REDACTED_GEMINI_KEY]');
}

function getClientIp(req) {
  const fwd = req.headers?.['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim();
  }
  if (Array.isArray(fwd) && fwd[0]) {
    return String(fwd[0]).trim();
  }
  return req.socket?.remoteAddress || 'unknown';
}

function checkRateLimit(ip) {
  const now = Date.now();
  // Prune old buckets lazily if map grows
  if (ipRateBuckets.size > 500) {
    for (const [key, entry] of ipRateBuckets.entries()) {
      if (now - entry.windowStart > RATE_LIMIT_WINDOW_MS) {
        ipRateBuckets.delete(key);
      }
    }
  }
  const existing = ipRateBuckets.get(ip);
  if (!existing || now - existing.windowStart > RATE_LIMIT_WINDOW_MS) {
    ipRateBuckets.set(ip, { windowStart: now, count: 1 });
    return { allowed: true, remaining: RATE_LIMIT_MAX_REQ - 1 };
  }
  if (existing.count >= RATE_LIMIT_MAX_REQ) {
    return { allowed: false, remaining: 0 };
  }
  existing.count += 1;
  return { allowed: true, remaining: RATE_LIMIT_MAX_REQ - existing.count };
}

function normalizeMimeType(rawMime) {
  const clean = String(rawMime || 'audio/webm')
    .split(';')[0]
    .trim()
    .toLowerCase();
  if (
    [
      'audio/webm',
      'audio/mp4',
      'audio/m4a',
      'audio/x-m4a',
      'audio/mpeg',
      'audio/mp3',
      'audio/ogg',
      'audio/wav',
      'audio/flac',
    ].includes(clean)
  ) {
    return clean === 'audio/x-m4a' ? 'audio/mp4' : clean;
  }
  return 'audio/webm';
}

function extensionForMime(mime) {
  switch (mime) {
    case 'audio/mp4':
    case 'audio/m4a':
      return 'm4a';
    case 'audio/mpeg':
    case 'audio/mp3':
      return 'mp3';
    case 'audio/ogg':
      return 'ogg';
    case 'audio/wav':
      return 'wav';
    case 'audio/flac':
      return 'flac';
    case 'audio/webm':
    default:
      return 'webm';
  }
}

function cleanTranscript(raw) {
  const trimmed = String(raw || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!trimmed) return '';
  if (HALLUCINATION_PATTERNS.some((re) => re.test(trimmed))) {
    return '';
  }
  return trimmed;
}

function mapLanguageHint(rawLang) {
  const val = String(rawLang || 'auto')
    .trim()
    .toLowerCase();
  if (val === 'bn' || val === 'bn-bd' || val === 'bangla' || val === 'bengali') {
    return 'bn';
  }
  if (val === 'en' || val === 'en-us' || val === 'english') {
    return 'en';
  }
  return '';
}

export function evaluateWhisperSegments(segments, transcriptText = '') {
  if (!Array.isArray(segments) || segments.length === 0) {
    return { filtered: false, reason: '' };
  }

  let noSpeechSum = 0;
  let noSpeechCount = 0;
  let logprobSum = 0;
  let logprobCount = 0;
  let maxCompression = 0;
  let hasBangla = /[\u0980-\u09FF]/.test(String(transcriptText || ''));

  for (const seg of segments) {
    if (!seg || typeof seg !== 'object') continue;
    if (!hasBangla && typeof seg.text === 'string' && /[\u0980-\u09FF]/.test(seg.text)) {
      hasBangla = true;
    }
    if (typeof seg.no_speech_prob === 'number' && Number.isFinite(seg.no_speech_prob)) {
      noSpeechSum += seg.no_speech_prob;
      noSpeechCount += 1;
    }
    if (typeof seg.avg_logprob === 'number' && Number.isFinite(seg.avg_logprob)) {
      logprobSum += seg.avg_logprob;
      logprobCount += 1;
    }
    if (typeof seg.compression_ratio === 'number' && Number.isFinite(seg.compression_ratio)) {
      if (seg.compression_ratio > maxCompression) {
        maxCompression = seg.compression_ratio;
      }
    }
  }

  const avgNoSpeech = noSpeechCount > 0 ? noSpeechSum / noSpeechCount : 0;
  const avgLogprob = logprobCount > 0 ? logprobSum / logprobCount : 0;

  // Bengali UTF-8 uses 3 bytes/char with repeated vowel matras, causing naturally higher
  // zlib compression_ratio and slightly lower avg_logprob on noisy desktop microphones.
  const compressionLimit = hasBangla ? 3.2 : 2.4;
  const noSpeechLogprobNoSpeechLimit = hasBangla ? 0.78 : 0.65;
  const noSpeechLogprobScoreLimit = hasBangla ? -1.45 : -1.1;
  const hardNoSpeechLimit = hasBangla ? 0.88 : 0.85;

  if (maxCompression > compressionLimit) {
    return { filtered: true, reason: 'low_confidence_noise' };
  }
  if (
    avgNoSpeech > noSpeechLogprobNoSpeechLimit &&
    logprobCount > 0 &&
    avgLogprob < noSpeechLogprobScoreLimit
  ) {
    return { filtered: true, reason: 'low_confidence_noise' };
  }
  if (avgNoSpeech > hardNoSpeechLimit) {
    return { filtered: true, reason: 'low_confidence_noise' };
  }
  return { filtered: false, reason: '' };
}

async function transcribeWithGroq({ audioBuffer, mimeType, languageHint, apiKey }) {
  const ext = extensionForMime(mimeType);
  const blob = new Blob([audioBuffer], { type: mimeType });
  const form = new FormData();
  form.append('file', blob, `nutrisense-voice.${ext}`);
  form.append('model', GROQ_STT_MODEL);
  form.append('temperature', '0');
  form.append('response_format', 'verbose_json');
  form.append('prompt', getWhisperPrompt(languageHint));
  if (languageHint) {
    form.append('language', languageHint);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);

  try {
    const res = await fetch(GROQ_STT_ENDPOINT, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
      body: form,
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      return {
        ok: false,
        status: res.status,
        error: `Groq STT ${res.status}: ${errText.slice(0, 180)}`,
      };
    }

    const data = await res.json().catch(() => ({}));
    const rawText = String(data?.text || '').trim();
    const segCheck = evaluateWhisperSegments(data?.segments, rawText);
    if (segCheck.filtered) {
      return {
        ok: true,
        text: '',
        filtered: true,
        reason: segCheck.reason,
        provider: `groq:${GROQ_STT_MODEL}`,
      };
    }
    const cleaned = cleanTranscript(rawText);
    if (rawText && !cleaned) {
      return {
        ok: true,
        text: '',
        filtered: true,
        reason: 'hallucination_filtered',
        provider: `groq:${GROQ_STT_MODEL}`,
      };
    }

    return {
      ok: true,
      text: cleaned,
      filtered: false,
      provider: `groq:${GROQ_STT_MODEL}`,
    };
  } catch (err) {
    clearTimeout(timer);
    return {
      ok: false,
      status: 0,
      error: err?.name === 'AbortError' ? 'Groq STT timeout' : String(err?.message || err),
    };
  }
}

async function transcribeWithGemini({ cleanBase64, mimeType, languageHint, apiKey }) {
  const audioAi = getAudioAiClient(apiKey);
  if (!audioAi) {
    return { ok: false, error: 'Gemini client unavailable' };
  }

  const langInstruction =
    languageHint === 'bn'
      ? 'Transcribe the spoken Bangla/Banglish audio accurately into clean text. Return ONLY the transcript, no quotes or commentary.'
      : languageHint === 'en'
        ? 'Transcribe the spoken English audio accurately into clean text. Return ONLY the transcript, no quotes or commentary.'
        : 'Transcribe the spoken audio accurately (it may be Bangla, Banglish, or English about nutrition/food). Return ONLY the transcript, no quotes or commentary.';

  try {
    const interaction = await Promise.race([
      audioAi.interactions.create({
        model: GEMINI_STT_MODEL,
        input: [
          {
            type: 'audio',
            data: cleanBase64,
            mime_type: mimeType,
          },
          {
            type: 'text',
            text: langInstruction,
          },
        ],
        store: false,
      }),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error('Gemini transcribe timeout')), UPSTREAM_TIMEOUT_MS)
      ),
    ]);

    const rawText =
      interaction?.output_text ||
      (Array.isArray(interaction?.outputs)
        ? interaction.outputs
            .map((o) => o?.text || '')
            .filter(Boolean)
            .join(' ')
        : '');

    return {
      ok: true,
      text: cleanTranscript(rawText),
      provider: `gemini:${GEMINI_STT_MODEL}`,
    };
  } catch (err) {
    return {
      ok: false,
      error: String(err?.message || err),
    };
  }
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Method Not Allowed. Use POST.' });
  }

  const ip = getClientIp(req);
  const rate = checkRateLimit(ip);
  if (!rate.allowed) {
    return res.status(429).json({
      ok: false,
      error: 'Too many voice transcription requests. Please wait a moment and try again.',
    });
  }

  const groqKey = String(process.env.GROQ_API_KEY || '').trim();
  const geminiKey = String(process.env.GEMINI_API_KEY || '').trim();
  const secretList = [groqKey, geminiKey];

  if (!groqKey && !geminiKey) {
    return res.status(503).json({
      ok: false,
      error: 'Voice transcription is not configured on this server (missing GROQ_API_KEY / GEMINI_API_KEY).',
    });
  }

  let body = req.body;
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body);
    } catch {
      return res.status(400).json({ ok: false, error: 'Invalid JSON request body.' });
    }
  }

  if (!body || typeof body !== 'object') {
    return res.status(400).json({ ok: false, error: 'Missing JSON body.' });
  }

  const rawBase64 = String(body.audioBase64 || '').trim();
  if (!rawBase64) {
    return res.status(400).json({ ok: false, error: 'Missing audioBase64 payload.' });
  }

  const cleanBase64 = rawBase64.replace(/^data:[^;]+;base64,/i, '').replace(/\s+/g, '');
  if (!cleanBase64 || cleanBase64.length > MAX_BASE64_CHARS) {
    return res.status(413).json({
      ok: false,
      error: 'Audio clip is too large (max 3 MB / ~60 seconds). Please speak a shorter clip.',
    });
  }

  let audioBuffer;
  try {
    audioBuffer = Buffer.from(cleanBase64, 'base64');
  } catch {
    return res.status(400).json({ ok: false, error: 'Malformed base64 audio payload.' });
  }

  if (!audioBuffer || audioBuffer.length < 256) {
    return res.status(200).json({ ok: true, text: '', provider: 'empty-clip', durationMs: 0 });
  }

  if (audioBuffer.length > MAX_RAW_AUDIO_BYTES) {
    return res.status(413).json({
      ok: false,
      error: 'Audio clip exceeds the 3 MB limit. Please try a shorter recording.',
    });
  }

  const mimeType = normalizeMimeType(body.mimeType);
  const languageHint = mapLanguageHint(body.language);
  const startedAt = Date.now();
  const errors = [];

  let groqFilteredFallback = null;

  if (groqKey) {
    const groqRes = await transcribeWithGroq({
      audioBuffer,
      mimeType,
      languageHint,
      apiKey: groqKey,
    });
    if (groqRes.ok) {
      const hasUsableText = !groqRes.filtered && Boolean(String(groqRes.text || '').trim());
      if (hasUsableText) {
        return res.status(200).json({
          ok: true,
          text: groqRes.text,
          filtered: false,
          provider: groqRes.provider,
          durationMs: Date.now() - startedAt,
        });
      }
      // Groq returned filtered or empty text — remember it, but allow Gemini to rescue non-silent audio clips
      groqFilteredFallback = groqRes;
    } else {
      errors.push(redactSecrets(groqRes.error, secretList));
    }
  }

  if (geminiKey && (!groqFilteredFallback || audioBuffer.length >= 1024)) {
    const geminiRes = await transcribeWithGemini({
      cleanBase64,
      mimeType,
      languageHint,
      apiKey: geminiKey,
    });
    if (geminiRes.ok) {
      const geminiText = String(geminiRes.text || '').trim();
      if (geminiText) {
        return res.status(200).json({
          ok: true,
          text: geminiText,
          filtered: false,
          provider: geminiRes.provider,
          rescuedFrom: groqFilteredFallback?.reason || (groqFilteredFallback ? 'empty_groq' : undefined),
          durationMs: Date.now() - startedAt,
        });
      }
      if (!groqFilteredFallback) {
        return res.status(200).json({
          ok: true,
          text: '',
          filtered: false,
          provider: geminiRes.provider,
          durationMs: Date.now() - startedAt,
        });
      }
    } else {
      errors.push(redactSecrets(geminiRes.error, secretList));
    }
  }

  if (groqFilteredFallback) {
    return res.status(200).json({
      ok: true,
      text: '',
      filtered: Boolean(groqFilteredFallback.filtered),
      reason: groqFilteredFallback.reason || 'empty_transcript',
      provider: groqFilteredFallback.provider,
      durationMs: Date.now() - startedAt,
    });
  }

  return res.status(502).json({
    ok: false,
    error: redactSecrets(
      errors.join(' | ') || 'Speech transcription temporarily unavailable.',
      secretList
    ),
  });
}
