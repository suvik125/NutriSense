// api/chat.js
// Vercel Serverless Proxy for Gemini RAG Copilot (SSE Streaming + JSON Fallback)

const ACTION_START = '<<<ACTIONS>>>';
const ACTION_END = '<<<END_ACTIONS>>>';
const MAX_PROMPT_CHARS = 28000;
const CONNECT_TIMEOUT_MS = 18000;
const DISCOVER_TIMEOUT_MS = 6000;
const MODEL_CACHE_TTL_MS = 10 * 60 * 1000;

let cachedDiscovered = { models: [], expiresAt: 0 };

function cleanEnv(val) {
  return String(val || '')
    .trim()
    .replace(/^['"]+|['"]+$/g, '')
    .trim();
}

function clampMaxTokens(val) {
  const n = Number(val);
  if (!Number.isFinite(n) || n <= 0) return 900;
  return Math.max(150, Math.min(2048, Math.round(n)));
}

function extractJsonPayload(rawText) {
  const cleaned = String(rawText || '')
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```$/i, '')
    .trim();

  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1));
      } catch {
        return { reply: cleaned, actions: [] };
      }
    }
    return { reply: cleaned, actions: [] };
  }
}

function parseActionBlock(rawActionSection) {
  if (!rawActionSection) return [];
  const cleaned = String(rawActionSection)
    .replace(ACTION_START, '')
    .replace(ACTION_END, '')
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```$/i, '')
    .trim();

  const start = cleaned.indexOf('[');
  const end = cleaned.lastIndexOf(']');
  if (start === -1 || end <= start) return [];

  try {
    const parsed = JSON.parse(cleaned.slice(start, end + 1));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function fetchWithTimeout(url, options, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    clearTimeout(timer);
    return res;
  } catch (err) {
    clearTimeout(timer);
    throw err;
  }
}

async function discoverFlashModels(apiKey) {
  if (cachedDiscovered.models.length > 0 && Date.now() < cachedDiscovered.expiresAt) {
    return cachedDiscovered.models;
  }

  try {
    const res = await fetchWithTimeout(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`,
      { method: 'GET' },
      DISCOVER_TIMEOUT_MS
    );
    if (!res.ok) return [];
    const data = await res.json();
    const models = Array.isArray(data?.models) ? data.models : [];

    const filtered = models
      .filter((m) => {
        const methods = m.supportedGenerationMethods || [];
        const name = String(m.name || '').toLowerCase();
        return (
          methods.includes('generateContent') &&
          name.includes('gemini') &&
          !name.includes('embedding') &&
          !name.includes('image') &&
          !name.includes('audio') &&
          !name.includes('tts') &&
          !name.includes('vision')
        );
      })
      .map((m) => String(m.name).replace(/^models\//, ''))
      .sort((a, b) => {
        const aFlash = a.includes('flash') ? 0 : 1;
        const bFlash = b.includes('flash') ? 0 : 1;
        return aFlash - bFlash;
      });

    cachedDiscovered = {
      models: filtered,
      expiresAt: Date.now() + MODEL_CACHE_TTL_MS,
    };
    return filtered;
  } catch {
    return [];
  }
}

async function tryGenerateJson(model, apiKey, prompt, maxOutputTokens) {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  try {
    const upstream = await fetchWithTimeout(
      endpoint,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.3,
            maxOutputTokens,
            responseMimeType: 'application/json',
          },
        }),
      },
      CONNECT_TIMEOUT_MS
    );

    if (!upstream.ok) {
      const errText = await upstream.text().catch(() => '');
      return { ok: false, status: upstream.status, error: errText.slice(0, 240) };
    }

    const data = await upstream.json();
    const parts = data?.candidates?.[0]?.content?.parts || [];
    const rawText = parts
      .filter((p) => !p?.thought && typeof p?.text === 'string')
      .map((p) => p.text)
      .join('');

    if (!rawText) {
      return { ok: false, status: 502, error: 'Empty candidate text from Gemini' };
    }

    const parsed = extractJsonPayload(rawText);
    if (parsed && typeof parsed.reply === 'string') {
      return {
        ok: true,
        payload: {
          reply: parsed.reply,
          actions: Array.isArray(parsed.actions) ? parsed.actions : [],
          mode: `gemini-rag-server (${model})`,
        },
      };
    }

    return { ok: false, status: 502, error: 'Invalid JSON payload from Gemini' };
  } catch (err) {
    const isAbort = err?.name === 'AbortError';
    return {
      ok: false,
      status: isAbort ? 504 : 502,
      error: isAbort ? 'Upstream timeout' : err?.message || 'Upstream fetch error',
    };
  }
}

async function openGeminiStream(model, apiKey, prompt, maxOutputTokens) {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse&key=${encodeURIComponent(apiKey)}`;

  try {
    const upstream = await fetchWithTimeout(
      endpoint,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.3,
            maxOutputTokens,
          },
        }),
      },
      CONNECT_TIMEOUT_MS
    );

    if (!upstream.ok || !upstream.body) {
      const errText = await upstream.text().catch(() => '');
      return { ok: false, status: upstream.status || 502, error: errText.slice(0, 240) };
    }

    return { ok: true, upstream, model };
  } catch (err) {
    const isAbort = err?.name === 'AbortError';
    return {
      ok: false,
      status: isAbort ? 504 : 502,
      error: isAbort ? 'Upstream stream timeout' : err?.message || 'Upstream stream error',
    };
  }
}

async function pipeGeminiSseToClient(upstream, model, req, res) {
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  if (typeof res.flushHeaders === 'function') res.flushHeaders();
