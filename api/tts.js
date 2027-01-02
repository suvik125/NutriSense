// api/tts.js
// Hardened $0 Multi-Tier Serverless Text-to-Speech endpoint for NutriSense Voice Agent.
// Sequential failover waterfall within a strict 11.5s total budget, respecting client-disconnect abort
// and full secret redaction:
//   Tier 1: Gemini v1beta /interactions (gemini-3.8-flash-lite-tts, GEMINI_API_KEY, 8.5s cap)
//   Tier 2: Gemini v1beta /interactions (gemini-3.8-flash-tts, separate free-tier quota, same key)
//           + non-429 generateContent PCM->RIFF/WAVE rescue when time remains
//   Tier 3: Optional backup project key (GEMINI_API_KEY_BACKUP -> gemini-3.8-flash-lite-tts)
//   Tier 4: Optional official Azure AI Speech F0 REST API (500k chars/mo $0 Bangla/English Neural)
//   Tier 5: Fail-safe HTTP 200 browser fallback diagnostics (secrets redacted)

const GEMINI_PRIMARY_MODEL = 'gemini-3.8-flash-lite-tts';
const GEMINI_SECONDARY_MODEL = 'gemini-3.8-flash-tts';
const GEMINI_INTERACTIONS_URL = 'https://generativelanguage.googleapis.com/v1beta/interactions';
const GEMINI_GENERATE_CONTENT_URL = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_PRIMARY_MODEL}:generateContent`;

const MAX_TTS_CHARS = 500;
const TOTAL_BUDGET_MS = 12000;
const TIER1_TIMEOUT_MS = 8500;
const TIER1_TIMEOUT_WITH_AZURE_MS = 6500;
const AZURE_RESERVED_MS = 3500;
const TIER2_FAST_ERROR_MAX_ELAPSED_MS = 6000;
const SECONDARY_FALLBACK_MAX_ELAPSED_MS = 7500;
const MIN_TIER_BUDGET_MS = 1500;

const ALLOWED_VOICES = new Set(['Kore', 'Puck', 'Zephyr', 'Charon', 'Fenrir']);
const MALE_VOICES = new Set(['Puck', 'Charon', 'Fenrir']);
const ALLOWED_LANGUAGES = new Set(['bn-BD', 'en-US']);

const RATE_LIMIT_WINDOW_MS = 60 * 1000;
const RATE_LIMIT_MAX_REQ = 20;
const ipRateBuckets = new Map();

export function cleanEnv(val) {
  return String(val || '')
    .trim()
    .replace(/^['"]+|['"]+$/g, '')
    .trim();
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

export function redactSecrets(text, secrets = []) {
  let out = String(text || '');
  for (const s of secrets) {
    if (typeof s === 'string' && s.length > 6) {
      out = out.split(s).join('[REDACTED]');
    }
  }
  return out
    .replace(/gsk_[A-Za-z0-9_-]{12,}/g, '[REDACTED_GROQ_KEY]')
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, '[REDACTED_GEMINI_KEY]')
    .replace(/(Ocp-Apim-Subscription-Key\s*[:=]\s*)([^\s,;'"`]+)/gi, '$1[REDACTED_AZURE_KEY]');
}

export function escapeXml(text) {
  return String(text || '')
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function isValidAzureRegion(region) {
  return /^[a-z0-9-]{2,32}$/.test(String(region || '').trim().toLowerCase());
}

export function selectAzureVoice(text, language = 'en-US', voice = 'Kore') {
  const isBangla =
    /[\u0980-\u09FF]/.test(String(text || '')) ||
    String(language || '')
      .trim()
      .toLowerCase()
      .startsWith('bn');
  const isMale = MALE_VOICES.has(String(voice || '').trim());

  if (isBangla) {
    return {
      xmlLang: 'bn-BD',
      voiceName: isMale ? 'bn-BD-PradeepNeural' : 'bn-BD-NabanitaNeural',
    };
  }
  return {
    xmlLang: 'en-US',
    voiceName: isMale ? 'en-US-GuyNeural' : 'en-US-JennyNeural',
  };
}

export function buildAzureSsml({ text, language, voice }) {
  const { xmlLang, voiceName } = selectAzureVoice(text, language, voice);
  const safeText = escapeXml(text);
  return (
    `<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='${xmlLang}'>` +
    `<voice xml:lang='${xmlLang}' name='${voiceName}'>${safeText}</voice>` +
    `</speak>`
  );
}

export function hasValidMp3Header(buf) {
  if (!buf || typeof buf.length !== 'number' || buf.length < 128) return false;
  const isId3 = buf[0] === 0x49 && buf[1] === 0x44 && buf[2] === 0x33; // 'ID3'
  const isMpegFrameSync = buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0;
  return isId3 || isMpegFrameSync;
}

export function hasRiffWavHeader(base64) {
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

export function parsePcmSampleRate(mimeType = '') {
  const match = String(mimeType || '').match(/rate\s*=\s*(\d{4,6})/i);
  const parsed = match ? Number(match[1]) : 24000;
  if (!Number.isFinite(parsed) || parsed < 8000 || parsed > 96000) {
    return 24000;
  }
  return Math.round(parsed);
}

/**
 * Wraps raw signed 16-bit little-endian mono PCM base64 (e.g. Gemini generateContent audio/L16)
 * with a valid 44-byte RIFF/WAVE header. If the payload already has a RIFF/WAVE header, returns it as-is.
 */
export function ensureWavBase64(base64, mimeType = '') {
  if (typeof base64 !== 'string') return null;
  const clean = base64.replace(/\s+/g, '').trim();
  if (clean.length < 44) return null;

  if (hasRiffWavHeader(clean)) {
    return { data: clean, mimeType: 'audio/wav', wrapped: false };
  }

  const lowerMime = String(mimeType || '').trim().toLowerCase();
  const isPcmLike =
    !lowerMime ||
    lowerMime.startsWith('audio/l16') ||
    lowerMime.startsWith('audio/pcm') ||
    lowerMime.includes('codec=pcm');

  if (!isPcmLike) {
    return null;
  }

  try {
    const pcmBuf = Buffer.from(clean, 'base64');
    if (pcmBuf.length < 32) return null;

    const sampleRate = parsePcmSampleRate(mimeType);
    const numChannels = 1;
    const bitsPerSample = 16;
    const blockAlign = (numChannels * bitsPerSample) / 8;
    const byteRate = sampleRate * blockAlign;
    const dataSize = pcmBuf.length;

    const header = Buffer.alloc(44);
    header.write('RIFF', 0, 4, 'ascii');
    header.writeUInt32LE(36 + dataSize, 4);
    header.write('WAVE', 8, 4, 'ascii');
    header.write('fmt ', 12, 4, 'ascii');
    header.writeUInt32LE(16, 16); // PCM fmt chunk size
    header.writeUInt16LE(1, 20); // AudioFormat = 1 (PCM)
    header.writeUInt16LE(numChannels, 22);
    header.writeUInt32LE(sampleRate, 24);
    header.writeUInt32LE(byteRate, 28);
    header.writeUInt16LE(blockAlign, 32);
    header.writeUInt16LE(bitsPerSample, 34);
    header.write('data', 36, 4, 'ascii');
    header.writeUInt32LE(dataSize, 40);

    const wavBase64 = Buffer.concat([header, pcmBuf]).toString('base64');
    if (!hasRiffWavHeader(wavBase64)) return null;

    return {
      data: wavBase64,
      mimeType: 'audio/wav',
      wrapped: true,
      sampleRate,
    };
  } catch {
    return null;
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

function createTierAbortController(clientSignal, timeoutMs) {
  const controller = new AbortController();
  let timedOut = false;

  const onClientAbort = () => {
    try {
      controller.abort();
    } catch {
      // ignore
    }
  };

  if (clientSignal?.aborted) {
    controller.abort();
  } else if (clientSignal) {
    clientSignal.addEventListener('abort', onClientAbort, { once: true });
  }

  const timer = setTimeout(() => {
    timedOut = true;
    try {
      controller.abort();
    } catch {
      // ignore
    }
  }, Math.max(100, timeoutMs));

  return {
    signal: controller.signal,
    didTimeout: () => timedOut,
    cleanup: () => {
      clearTimeout(timer);
      if (clientSignal) {
        clientSignal.removeEventListener('abort', onClientAbort);
      }
    },
  };
}

async function callGeminiInteractionsTts({
  apiKey,
  model,
  text,
  stylePrompt,
  language,
  voice,
  clientSignal,
  timeoutMs,
}) {
  const tierAbort = createTierAbortController(clientSignal, timeoutMs);
  try {
    const upstream = await fetch(GEMINI_INTERACTIONS_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
        'User-Agent': 'aistudio-build',
      },
      body: JSON.stringify({
        model,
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
      signal: tierAbort.signal,
    });

    const status = upstream.status;
    if (upstream.ok) {
      const parsed = await upstream.json().catch(() => null);
      const audio = extractAudioFromInteractions(parsed);
      const wav = audio?.data ? ensureWavBase64(audio.data, audio.mimeType) : null;
      if (wav?.data) {
        return { ok: true, audioBase64: wav.data, mimeType: 'audio/wav', status };
      }
      return { ok: false, status, reason: 'empty_audio', timedOut: false };
    }

    return {
      ok: false,
      status,
      reason: classifyHttpReason(status),
      timedOut: false,
    };
  } catch (err) {
    const timedOut = tierAbort.didTimeout();
    if (clientSignal?.aborted && !timedOut) {
      return { ok: false, aborted: true, status: null, reason: 'client_aborted', timedOut: false };
    }
    const isAbort = timedOut || err?.name === 'AbortError';
    return {
      ok: false,
      status: null,
      reason: isAbort ? 'timeout' : 'network_error',
      timedOut: isAbort,
    };
  } finally {
    tierAbort.cleanup();
  }
}

async function callGeminiGenerateContentTts({ apiKey, text, voice, clientSignal, timeoutMs }) {
  const tierAbort = createTierAbortController(clientSignal, timeoutMs);
  try {
    const upstream = await fetch(GEMINI_GENERATE_CONTENT_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
        'User-Agent': 'aistudio-build',
      },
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
      signal: tierAbort.signal,
    });

    const status = upstream.status;
    if (upstream.ok) {
      const parsed = await upstream.json().catch(() => null);
      const audio = extractAudioFromGenerateContent(parsed);
      const wav = audio?.data ? ensureWavBase64(audio.data, audio.mimeType) : null;
      if (wav?.data) {
        return { ok: true, audioBase64: wav.data, mimeType: 'audio/wav', status };
      }
      return { ok: false, status, reason: 'empty_audio', timedOut: false };
    }

    return {
      ok: false,
      status,
      reason: classifyHttpReason(status),
      timedOut: false,
    };
  } catch (err) {
    const timedOut = tierAbort.didTimeout();
    if (clientSignal?.aborted && !timedOut) {
      return { ok: false, aborted: true, status: null, reason: 'client_aborted', timedOut: false };
    }
    const isAbort = timedOut || err?.name === 'AbortError';
    return {
      ok: false,
      status: null,
      reason: isAbort ? 'timeout' : 'network_error',
      timedOut: isAbort,
    };
  } finally {
    tierAbort.cleanup();
  }
}

async function callAzureSpeechTts({ apiKey, region, text, language, voice, clientSignal, timeoutMs }) {
  const tierAbort = createTierAbortController(clientSignal, timeoutMs);
  const { xmlLang, voiceName } = selectAzureVoice(text, language, voice);
  const ssml = buildAzureSsml({ text, language, voice });
  const endpoint = `https://${region}.tts.speech.microsoft.com/cognitiveservices/v1`;

  try {
    const upstream = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Ocp-Apim-Subscription-Key': apiKey,
        'Content-Type': 'application/ssml+xml',
        'X-Microsoft-OutputFormat': 'audio-24khz-48kbitrate-mono-mp3',
        'User-Agent': 'NutriSenseVoice',
      },
      body: ssml,
      signal: tierAbort.signal,
    });

    const status = upstream.status;
    if (upstream.ok) {
      const contentType = String(upstream.headers?.get?.('content-type') || '')
        .trim()
        .toLowerCase();
      if (!contentType.startsWith('audio/')) {
        return { ok: false, status, reason: 'invalid_content_type', timedOut: false };
      }
      const arrayBuf = await upstream.arrayBuffer();
      const buf = Buffer.from(arrayBuf);
      if (hasValidMp3Header(buf)) {
        return {
          ok: true,
          audioBase64: buf.toString('base64'),
          mimeType: 'audio/mpeg',
          voiceName,
          xmlLang,
          status,
        };
      }
      return { ok: false, status, reason: 'invalid_audio', timedOut: false };
    }

    return {
      ok: false,
      status,
      reason: classifyHttpReason(status),
      timedOut: false,
    };
  } catch (err) {
    const timedOut = tierAbort.didTimeout();
    if (clientSignal?.aborted && !timedOut) {
      return { ok: false, aborted: true, status: null, reason: 'client_aborted', timedOut: false };
    }
    const isAbort = timedOut || err?.name === 'AbortError';
    return {
      ok: false,
      status: null,
      reason: isAbort ? 'timeout' : 'network_error',
      timedOut: isAbort,
    };
  } finally {
    tierAbort.cleanup();
  }
}

function sendFallback(res, { reason, stage, startedAt, textLen, upstreamStatus = null, secrets = [] }) {
  if (res.writableEnded) return;
  return res.status(200).json({
    ok: false,
    fallback: 'browser',
    reason: redactSecrets(reason, secrets),
    stage: redactSecrets(stage, secrets),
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

  const geminiKey = cleanEnv(process.env.GEMINI_API_KEY);
  const geminiBackupKey = cleanEnv(process.env.GEMINI_API_KEY_BACKUP);
  const azureKey = cleanEnv(process.env.AZURE_SPEECH_KEY);
  const azureRegionRaw = cleanEnv(process.env.AZURE_SPEECH_REGION).toLowerCase();
  const azureRegion = isValidAzureRegion(azureRegionRaw) ? azureRegionRaw : '';
  const hasAzure = Boolean(azureKey && azureRegion);
  const preferAzure = hasAzure && cleanEnv(process.env.TTS_PREFER_AZURE) === '1';
  const allSecrets = [geminiKey, geminiBackupKey, azureKey].filter(Boolean);

  if (!geminiKey && !geminiBackupKey && !hasAzure) {
    return sendFallback(res, {
      reason: 'missing_key',
      stage: 'config',
      startedAt,
      textLen,
      upstreamStatus: null,
      secrets: allSecrets,
    });
  }

  const stylePrompt =
    language === 'bn-BD'
      ? 'Warm, clear, conversational Bangladeshi nutrition coach speaking naturally'
      : 'Warm, clear, conversational nutrition coach speaking naturally and concisely';

  const clientAbortController = new AbortController();
  let clientDisconnected = false;

  const onClientClose = () => {
    if (!res.writableEnded) {
      clientDisconnected = true;
      try {
        clientAbortController.abort();
      } catch {
        // ignore
      }
    }
  };
  if (typeof res.on === 'function') {
    res.on('close', onClientClose);
  }

  const remainingBudgetMs = () => TOTAL_BUDGET_MS - (Date.now() - startedAt);
  const geminiBudgetRemainingMs = () =>
    Math.max(0, remainingBudgetMs() - (hasAzure ? AZURE_RESERVED_MS : 0));

  let lastStage = preferAzure ? 'azure_tier4' : 'interactions_tier1';
  let lastReason = 'tts_unavailable';
  let lastUpstreamStatus = null;
  let sawQuota429 = false;
  let tier1Status = null;
  let tier1Elapsed = 0;

  try {
    // Tier 1 (Primary): gemini-3.8-flash-lite-tts via v1beta/interactions
    // (skipped when server-only TTS_PREFER_AZURE=1 is active for Preview/local Azure verification)
    if (!preferAzure && geminiKey && geminiBudgetRemainingMs() >= MIN_TIER_BUDGET_MS) {
      lastStage = 'interactions_tier1';
      const tier1Timeout = Math.min(
        hasAzure ? TIER1_TIMEOUT_WITH_AZURE_MS : TIER1_TIMEOUT_MS,
        geminiBudgetRemainingMs()
      );
      const tier1 = await callGeminiInteractionsTts({
        apiKey: geminiKey,
        model: GEMINI_PRIMARY_MODEL,
        text,
        stylePrompt,
        language,
        voice,
        clientSignal: clientAbortController.signal,
        timeoutMs: tier1Timeout,
      });

      if (clientDisconnected || res.writableEnded || tier1.aborted) return;

      if (tier1.ok) {
        return res.status(200).json({
          ok: true,
          audioBase64: tier1.audioBase64,
          mimeType: 'audio/wav',
          provider: `gemini:${GEMINI_PRIMARY_MODEL}`,
          stage: 'interactions_tier1',
          voice,
          language,
          durationMs: Date.now() - startedAt,
        });
      }

      tier1Status = tier1.status;
      tier1Elapsed = Date.now() - startedAt;
      lastReason = tier1.reason;
      lastUpstreamStatus = tier1.status;
      if (tier1.status === 429) {
        sawQuota429 = true;
      }

      // Tier 2 (Separate Per-Model Free Quota — Same Key): gemini-3.8-flash-tts
      const isAuthFailure = tier1Status === 401 || tier1Status === 403;
      const shouldTryTier2 =
        !isAuthFailure &&
        !tier1.timedOut &&
        geminiBudgetRemainingMs() >= MIN_TIER_BUDGET_MS &&
        (tier1Status === 429 || tier1Elapsed < TIER2_FAST_ERROR_MAX_ELAPSED_MS);

      if (shouldTryTier2) {
        lastStage = 'interactions_tier2';
        const tier2 = await callGeminiInteractionsTts({
          apiKey: geminiKey,
          model: GEMINI_SECONDARY_MODEL,
          text,
          stylePrompt,
          language,
          voice,
          clientSignal: clientAbortController.signal,
          timeoutMs: Math.min(6000, geminiBudgetRemainingMs()),
        });

        if (clientDisconnected || res.writableEnded || tier2.aborted) return;

        if (tier2.ok) {
          return res.status(200).json({
            ok: true,
            audioBase64: tier2.audioBase64,
            mimeType: 'audio/wav',
            provider: `gemini:${GEMINI_SECONDARY_MODEL}`,
            stage: 'interactions_tier2',
            voice,
            language,
            durationMs: Date.now() - startedAt,
          });
        }

        lastReason = tier2.reason;
        lastUpstreamStatus = tier2.status;
        if (tier2.status === 429) {
          sawQuota429 = true;
        }
      }

      // Non-429 schema/format fallback: v1beta generateContent with PCM->RIFF/WAVE wrapping
      const elapsedAfterGeminiInteractions = Date.now() - startedAt;
      const shouldTryGenerateContent =
        !sawQuota429 &&
        !isAuthFailure &&
        !tier1.timedOut &&
        geminiBudgetRemainingMs() >= MIN_TIER_BUDGET_MS &&
        elapsedAfterGeminiInteractions < SECONDARY_FALLBACK_MAX_ELAPSED_MS;

      if (shouldTryGenerateContent) {
        lastStage = 'generateContent';
        const gcRes = await callGeminiGenerateContentTts({
          apiKey: geminiKey,
          text,
          voice,
          clientSignal: clientAbortController.signal,
          timeoutMs: geminiBudgetRemainingMs(),
        });

        if (clientDisconnected || res.writableEnded || gcRes.aborted) return;

        if (gcRes.ok) {
          return res.status(200).json({
            ok: true,
            audioBase64: gcRes.audioBase64,
            mimeType: 'audio/wav',
            provider: `gemini:${GEMINI_PRIMARY_MODEL}`,
            stage: 'generateContent',
            voice,
            language,
            durationMs: Date.now() - startedAt,
          });
        }

        lastReason = gcRes.reason;
        lastUpstreamStatus = gcRes.status;
        if (gcRes.status === 429) {
          sawQuota429 = true;
        }
      }
    }

    // Tier 3 (Optional Backup Project Key): retry gemini-3.8-flash-lite-tts once on 429 (or if primary key unset)
    const shouldTryTier3Backup =
      !preferAzure &&
      Boolean(geminiBackupKey) &&
      geminiBackupKey !== geminiKey &&
      (sawQuota429 || !geminiKey) &&
      !clientDisconnected &&
      geminiBudgetRemainingMs() >= MIN_TIER_BUDGET_MS;

    if (shouldTryTier3Backup) {
      lastStage = 'interactions_tier3_backup';
      const tier3 = await callGeminiInteractionsTts({
        apiKey: geminiBackupKey,
        model: GEMINI_PRIMARY_MODEL,
        text,
        stylePrompt,
        language,
        voice,
        clientSignal: clientAbortController.signal,
        timeoutMs: Math.min(6000, geminiBudgetRemainingMs()),
      });

      if (clientDisconnected || res.writableEnded || tier3.aborted) return;

      if (tier3.ok) {
        return res.status(200).json({
          ok: true,
          audioBase64: tier3.audioBase64,
          mimeType: 'audio/wav',
          provider: `gemini:${GEMINI_PRIMARY_MODEL}:backup`,
          stage: 'interactions_tier3_backup',
          voice,
          language,
          durationMs: Date.now() - startedAt,
        });
      }

      lastReason = tier3.reason;
      lastUpstreamStatus = tier3.status;
    }

    // Tier 4 (Optional Official Azure AI Speech Free Tier F0 — 500k Chars/Month $0 Bangla/English Neural)
    if (hasAzure && !clientDisconnected && remainingBudgetMs() >= MIN_TIER_BUDGET_MS) {
      lastStage = 'azure_tier4';
      const tier4 = await callAzureSpeechTts({
        apiKey: azureKey,
        region: azureRegion,
        text,
        language,
        voice,
        clientSignal: clientAbortController.signal,
        timeoutMs: remainingBudgetMs(),
      });

      if (clientDisconnected || res.writableEnded || tier4.aborted) return;

      if (tier4.ok) {
        return res.status(200).json({
          ok: true,
          audioBase64: tier4.audioBase64,
          mimeType: tier4.mimeType,
          provider: 'azure:speech-f0',
          stage: 'azure_tier4',
          voice: tier4.voiceName,
          language: tier4.xmlLang,
          durationMs: Date.now() - startedAt,
        });
      }

      lastReason = tier4.reason;
      lastUpstreamStatus = tier4.status;
    }

    // Tier 5 (Final Graceful Browser Fallback)
    return sendFallback(res, {
      reason: lastReason,
      stage: lastStage,
      startedAt,
      textLen,
      upstreamStatus: lastUpstreamStatus,
      secrets: allSecrets,
    });
  } catch (err) {
    if (clientDisconnected || res.writableEnded) {
      return;
    }
    return sendFallback(res, {
      reason: err?.name === 'AbortError' ? 'timeout' : 'network_error',
      stage: lastStage,
      startedAt,
      textLen,
      upstreamStatus: lastUpstreamStatus,
      secrets: allSecrets,
    });
  } finally {
    if (typeof res.off === 'function') {
      res.off('close', onClientClose);
    } else if (typeof res.removeListener === 'function') {
      res.removeListener('close', onClientClose);
    }
  }
}
