// api/tts.js
// Hardened $0 Serverless Text-to-Speech endpoint for NutriSense Voice Agent.
// Primary: Direct REST call to Gemini v1beta /interactions with gemini-3.8-flash-lite-tts
// Zero stacked SDK retries, explicit 10s AbortController timeout, immediate abort on client disconnect,
// RIFF WAV verification, and rich secret-free diagnostics on HTTP 200 browser fallback.

const GEMINI_TTS_MODEL = 'gemini-3.8-flash-lite-tts';
const GEMINI_INTERACTIONS_URL = 'https://generativelanguage.googleapis.com/v1beta/interactions';
const GEMINI_GENERATE_CONTENT_URL = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_TTS_MODEL}:generateContent`;

const MAX_TTS_CHARS = 500;
const UPSTREAM_TIMEOUT_MS = 10000;
const SECONDARY_FALLBACK_MAX_ELAPSED_MS = 8000;

const ALLOWED_VOICES = new Set(['Kore', 'Puck', 'Zephyr', 'Charon', 'Fenrir']);
const ALLOWED_LANGUAGES = new Set(['bn-BD', 'en-US']);

const RATE_LIMIT_WINDOW_MS = 60 * 1000;
const RATE_LIMIT_MAX_REQ = 25;
const ipRateBuckets = new Map();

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

function hasRiffWavHeader(base64) {
  if (typeof base64 !== 'string') return false;
  const clean = base64.trim();
  if (clean.length < 60) return false;
  try {
    const buf = Buffer.from(clean, 'base64');
    return (
      buf.length >= 44 &&
      buf[0] === 0x52 && // R
      buf[1] === 0x49 && // I
      buf[2] === 0x46 && // F
      buf[3] === 0x46 && // F
      buf[8] === 0x57 && // W
      buf[9] === 0x41 && // A
      buf[10] === 0x56 && // V
      buf[11] === 0x45 // E
    );
  } catch {
    return false;
  }
}

function extractAudioFromInteractions(parsed) {
  if (!parsed || typeof parsed !== 'object') return null;

  if (typeof parsed.output_audio?.data === 'string' && parsed.output_audio.data.trim()) {
    return {
      data: parsed.output_audio.data.trim(),
      mimeType: parsed.output_audio.mime_type || 'audio/wav',
    };
  }

  if (Array.isArray(parsed.steps)) {
    for (let i = parsed.steps.length - 1; i >= 0; i -= 1) {
      const content = parsed.steps[i]?.content;
      if (!Array.isArray(content)) continue;
      for (let j = content.length - 1; j >= 0; j -= 1) {
        const part = content[j];
        if (part?.type === 'audio' && typeof part.data === 'string' && part.data.trim()) {
          return {
            data: part.data.trim(),
            mimeType: part.mime_type || 'audio/wav',
          };
        }
      }
    }
  }

  if (Array.isArray(parsed.outputs)) {
    for (let i = parsed.outputs.length - 1; i >= 0; i -= 1) {
      const part = parsed.outputs[i];
      if (part?.type === 'audio' && typeof part.data === 'string' && part.data.trim()) {
        return {
          data: part.data.trim(),
          mimeType: part.mime_type || 'audio/wav',
        };
      }
    }
  }

  return null;
}

function extractAudioFromGenerateContent(parsed) {
  const parts = parsed?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return null;
  for (const part of parts) {
    const inline = part?.inlineData || part?.inline_data;
    if (inline && typeof inline.data === 'string' && inline.data.trim()) {
      return {
        data: inline.data.trim(),
        mimeType: inline.mimeType || inline.mime_type || 'audio/wav',
      };
    }
  }
  return null;
}

function classifyHttpReason(status) {
  if (status === 429) return 'http_429';
  if (status === 401) return 'http_401';
  if (status === 403) return 'http_403';
  return `http_${status}`;
}

function sendFallback(res, { reason, stage, startedAt, textLen, upstreamStatus = null }) {
  if (res.writableEnded) return;
  return res.status(200).json({
    ok: false,
    fallback: 'browser',
    reason,
    stage,
    elapsedMs: startedAt ? Math.max(0, Date.now() - startedAt) : 0,
    textLen,
    upstreamStatus,
  });
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Method Not Allowed. Use POST.' });
  }

  const startedAt = Date.now();
  const ip = getClientIp(req);
  if (!checkRateLimit(ip).allowed) {
    return sendFallback(res, {
      reason: 'http_429',
      stage: 'rate_limit',
      startedAt,
      textLen: 0,
      upstreamStatus: 429,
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
  const textLen = text.length;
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
    return sendFallback(res, {
      reason: 'missing_key',
      stage: 'config',
      startedAt,
      textLen,
      upstreamStatus: null,
    });
  }

  const stylePrompt =
    language === 'bn-BD'
      ? 'Warm, clear, conversational Bangladeshi nutrition coach speaking naturally'
      : 'Warm, clear, conversational nutrition coach speaking naturally and concisely';

  const controller = new AbortController();
  let didTimeout = false;
  let clientDisconnected = false;

  const timeoutId = setTimeout(() => {
    didTimeout = true;
    controller.abort();
  }, UPSTREAM_TIMEOUT_MS);

  const onClientClose = () => {
    if (!res.writableEnded) {
      clientDisconnected = true;
      controller.abort();
    }
  };
  if (typeof res.on === 'function') {
    res.on('close', onClientClose);
  }

  const restHeaders = {
    'Content-Type': 'application/json',
    'x-goog-api-key': geminiKey,
    'User-Agent': 'aistudio-build',
  };

  let stage = 'interactions';
  let upstreamStatus = null;

  try {
    // Primary: Gemini v1beta Interactions API (official documented TTS path for gemini-3.8-flash-lite-tts)
    const primaryRes = await fetch(GEMINI_INTERACTIONS_URL, {
      method: 'POST',
      headers: restHeaders,
      body: JSON.stringify({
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
      signal: controller.signal,
    });

    upstreamStatus = primaryRes.status;

    if (primaryRes.ok) {
      const parsed = await primaryRes.json().catch(() => null);
      const audio = extractAudioFromInteractions(parsed);
      if (audio?.data && hasRiffWavHeader(audio.data)) {
        if (clientDisconnected || res.writableEnded) return;
        return res.status(200).json({
          ok: true,
          audioBase64: audio.data,
          mimeType: 'audio/wav',
          provider: `gemini:${GEMINI_TTS_MODEL}`,
          stage: 'interactions',
          voice,
          language,
          durationMs: Date.now() - startedAt,
        });
      }

      // Primary succeeded HTTP 200 but returned empty or non-RIFF audio
      return sendFallback(res, {
        reason: 'empty_audio',
        stage: 'interactions_decode',
        startedAt,
        textLen,
        upstreamStatus,
      });
    }

    // Do not waste budget on a second call if quota/auth failed or elapsed >= 8000ms
    const elapsedAfterPrimary = Date.now() - startedAt;
    const isTerminalStatus =
      upstreamStatus === 401 || upstreamStatus === 403 || upstreamStatus === 429;

    if (
      isTerminalStatus ||
      didTimeout ||
      clientDisconnected ||
      elapsedAfterPrimary >= SECONDARY_FALLBACK_MAX_ELAPSED_MS
    ) {
      return sendFallback(res, {
        reason: didTimeout ? 'timeout_10s' : classifyHttpReason(upstreamStatus),
        stage: 'interactions',
        startedAt,
        textLen,
        upstreamStatus,
      });
    }

    // Fast secondary fallback: v1beta generateContent (only if primary failed quickly with non-auth/non-429 error)
    stage = 'generateContent';
    const secondaryRes = await fetch(GEMINI_GENERATE_CONTENT_URL, {
      method: 'POST',
      headers: restHeaders,
      body: JSON.stringify({
        contents: [{ parts: [{ text }] }],
        generationConfig: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: {
                voiceName: voice,
              },
            },
          },
        },
      }),
      signal: controller.signal,
    });

    upstreamStatus = secondaryRes.status;

    if (secondaryRes.ok) {
      const parsed = await secondaryRes.json().catch(() => null);
      const audio = extractAudioFromGenerateContent(parsed);
      if (audio?.data && hasRiffWavHeader(audio.data)) {
        if (clientDisconnected || res.writableEnded) return;
        return res.status(200).json({
          ok: true,
          audioBase64: audio.data,
          mimeType: 'audio/wav',
          provider: `gemini:${GEMINI_TTS_MODEL}`,
          stage: 'generateContent',
          voice,
          language,
          durationMs: Date.now() - startedAt,
        });
      }

      return sendFallback(res, {
        reason: 'empty_audio',
        stage: 'generateContent_decode',
        startedAt,
        textLen,
        upstreamStatus,
      });
    }

    return sendFallback(res, {
      reason: classifyHttpReason(upstreamStatus),
      stage,
      startedAt,
      textLen,
      upstreamStatus,
    });
  } catch (err) {
    if (clientDisconnected || res.writableEnded) {
      return;
    }
    const isAbort = didTimeout || err?.name === 'AbortError';
    return sendFallback(res, {
      reason: isAbort ? 'timeout_10s' : 'network_error',
      stage,
      startedAt,
      textLen,
      upstreamStatus,
    });
  } finally {
    clearTimeout(timeoutId);
    if (typeof res.off === 'function') {
      res.off('close', onClientClose);
    } else if (typeof res.removeListener === 'function') {
      res.removeListener('close', onClientClose);
    }
  }
}
