// api/tts.js
// Hardened $0 Serverless Text-to-Speech endpoint for NutriSense Voice Agent.
// Primary: Gemini gemini-3.8-flash-lite-tts via @google/genai v1beta Interactions API
// Fail-safe: ALWAYS returns HTTP 200 { ok: false, fallback: 'browser', reason } on quota/upstream error
// so the client seamlessly falls back to window.speechSynthesis with zero uncaught errors.

import { GoogleGenAI } from '@google/genai';

const GEMINI_TTS_MODEL = 'gemini-3.8-flash-lite-tts';
const MAX_TTS_CHARS = 500;
const UPSTREAM_TIMEOUT_MS = 16000;

const ALLOWED_VOICES = new Set(['Kore', 'Puck', 'Zephyr', 'Charon', 'Fenrir']);
const ALLOWED_LANGUAGES = new Set(['bn-BD', 'en-US']);

const RATE_LIMIT_WINDOW_MS = 60 * 1000;
const RATE_LIMIT_MAX_REQ = 25;
const ipRateBuckets = new Map();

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
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, '[REDACTED_GEMINI_KEY]')
    .replace(/gsk_[A-Za-z0-9_-]{12,}/g, '[REDACTED_GROQ_KEY]');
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
    return { allowed: true };
  }
  if (existing.count >= RATE_LIMIT_MAX_REQ) {
    return { allowed: false };
  }
  existing.count += 1;
  return { allowed: true };
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Method Not Allowed. Use POST.' });
  }

  const ip = getClientIp(req);
  if (!checkRateLimit(ip).allowed) {
    return res.status(200).json({
      ok: false,
      fallback: 'browser',
      reason: 'rate_limited',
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

  const rawText = String(body.text || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!rawText) {
    return res.status(400).json({ ok: false, error: 'Missing text to synthesize.' });
  }

  const text = rawText.length > MAX_TTS_CHARS ? rawText.slice(0, MAX_TTS_CHARS).trim() : rawText;
  const requestedVoice = String(body.voice || 'Kore').trim();
  const voice = ALLOWED_VOICES.has(requestedVoice) ? requestedVoice : 'Kore';

  const hasBanglaScript = /[\u0980-\u09FF]/.test(text);
  const requestedLang = String(body.language || '').trim();
  const language = ALLOWED_LANGUAGES.has(requestedLang)
    ? requestedLang
    : hasBanglaScript
      ? 'bn-BD'
      : 'en-US';

  const geminiKey = String(process.env.GEMINI_API_KEY || '').trim();
  if (!geminiKey) {
    return res.status(200).json({
      ok: false,
      fallback: 'browser',
      reason: 'missing_gemini_key',
    });
  }

  const audioAi = getAudioAiClient(geminiKey);
  if (!audioAi) {
    return res.status(200).json({
      ok: false,
      fallback: 'browser',
      reason: 'client_unavailable',
    });
  }

  const stylePrompt =
    language === 'bn-BD'
      ? 'Warm, clear, conversational Bangladeshi nutrition coach speaking naturally'
      : 'Warm, clear, conversational nutrition coach speaking naturally and concisely';

  const startedAt = Date.now();

  try {
    const interaction = await Promise.race([
      audioAi.interactions.create({
        model: GEMINI_TTS_MODEL,
        input: [
          {
            type: 'text',
            text,
            annotations: [
              {
                type: 'speech_metadata',
                style: stylePrompt,
              },
            ],
          },
        ],
        response_format: { type: 'audio' },
        generation_config: {
          speech_config: [
            {
              language,
              voice,
            },
          ],
        },
        store: false,
      }),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error('Gemini TTS timeout')), UPSTREAM_TIMEOUT_MS)
      ),
    ]);

    const audio = interaction?.output_audio;
    const audioBase64 = typeof audio?.data === 'string' ? audio.data.trim() : '';

    if (!audioBase64) {
      return res.status(200).json({
        ok: false,
        fallback: 'browser',
        reason: 'empty_audio_output',
      });
    }

    return res.status(200).json({
      ok: true,
      audioBase64,
      mimeType: audio?.mime_type || 'audio/wav',
      provider: `gemini:${GEMINI_TTS_MODEL}`,
      voice,
      language,
      durationMs: Date.now() - startedAt,
    });
  } catch (err) {
    const safeReason = redactSecrets(String(err?.message || err), [geminiKey]).slice(0, 140);
    const isQuota = /429|quota|resource_exhausted|rate/i.test(safeReason);
    return res.status(200).json({
      ok: false,
      fallback: 'browser',
      reason: isQuota ? 'quota_exceeded' : safeReason || 'upstream_tts_error',
    });
  }
}
