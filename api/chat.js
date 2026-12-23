// api/chat.js
// Fast Server Proxy for NutriSense Agentic RAG Copilot
// Primary: Groq Cloud (when GROQ_API_KEY is configured)
// Backup / Default: Google Gemini via @google/genai Interactions API (gemini-helium / gemini-3.5-flash-lite).

import { GoogleGenAI } from '@google/genai';

const GROQ_BASE_URL = 'https://api.groq.com/openai/v1';
const GROQ_CHAT_ENDPOINT = `${GROQ_BASE_URL}/chat/completions`;
const GROQ_MODELS_ENDPOINT = `${GROQ_BASE_URL}/models`;

// Retired Groq model IDs that return 404 model_not_found — always ignore even if set in old env vars
const RETIRED_GROQ_MODELS = new Set([
  'llama3-8b-8192',
  'llama3-70b-8192',
  'mixtral-8x7b-32768',
  'gemma-7b-it',
  'gemma2-9b-it',
  'llama-3.2-1b-preview',
  'llama-3.2-3b-preview',
  'llama-3.2-11b-vision-preview',
  'llama-3.2-90b-vision-preview',
  'llama-3.3-70b-specdec',
  'deepseek-r1-distill-llama-70b',
]);

// Fallback order matching current Groq free/developer tier active production chat models
const DEFAULT_GROQ_PRODUCTION_CANDIDATES = [
  'openai/gpt-oss-120b',
  'qwen/qwen3.8-27b',
  'openai/gpt-oss-20b',
];

// Cache discovered active models in warm serverless memory for 10 minutes
let cachedGroqModels = null;
let cachedGroqKeyPrefix = '';
let cachedGroqAt = 0;
const GROQ_CACHE_TTL_MS = 10 * 60 * 1000;

function cleanEnv(val) {
  return String(val || '')
    .trim()
    .replace(/^['"]+|['"]+$/g, '')
    .trim();
}

function redactSecrets(text) {
  return String(text || '')
    .replace(/gsk_[0-9A-Za-z\-_]{10,}/g, 'gsk_***')
    .replace(/AIza[0-9A-Za-z\-_]{10,}/g, 'AIza***')
    .replace(/key=[^&\s"']+/gi, 'key=REDACTED');
}

function isUsableGroqChatModel(modelObj) {
  if (!modelObj || modelObj.active === false) return false;
  const id = String(modelObj.id || '').trim();
  if (!id || RETIRED_GROQ_MODELS.has(id)) return false;
  const lower = id.toLowerCase();
  if (
    lower.includes('whisper') ||
    lower.includes('tts') ||
    lower.includes('orpheus') ||
    lower.includes('playai') ||
    lower.includes('guard') ||
    lower.includes('safeguard') ||
    lower.includes('moderation') ||
    lower.includes('embed') ||
    lower.includes('rerank') ||
    lower.includes('compound') ||
    lower.includes('allam')
  ) {
    return false;
  }
  return true;
}

function scoreGroqChatModel(id) {
  const lower = String(id || '').toLowerCase();
  if (lower === 'openai/gpt-oss-120b') return 100;
  if (lower === 'llama-3.3-70b-versatile') return 96;
  if (lower.includes('llama-4-maverick')) return 94;
  if (lower.includes('llama-4-scout')) return 92;
  if (lower.includes('kimi')) return 90;
  if (lower.includes('qwen3-32b') || lower.includes('qwen3.8')) return 88;
  if (lower === 'openai/gpt-oss-20b') return 86;
  if (lower.includes('llama-3.3') || lower.includes('70b')) return 82;
  if (lower.includes('qwen')) return 78;
  if (lower.includes('gpt-oss')) return 76;
  if (lower.includes('llama-4')) return 74;
  if (lower === 'llama-3.1-8b-instant') return 65;
  return 50;
}

async function discoverGroqChatModels(apiKey) {
  const keyPrefix = apiKey.slice(0, 12);
  if (
    cachedGroqModels &&
    cachedGroqModels.length > 0 &&
    cachedGroqKeyPrefix === keyPrefix &&
    Date.now() - cachedGroqAt < GROQ_CACHE_TTL_MS
  ) {
    return cachedGroqModels;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const res = await fetch(GROQ_MODELS_ENDPOINT, {
      method: 'GET',
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return [];
    const data = await res.json();
    const rawList = Array.isArray(data?.data) ? data.data : [];

    const ranked = rawList
      .filter(isUsableGroqChatModel)
      .map((m) => String(m.id).trim())
      .sort((a, b) => scoreGroqChatModel(b) - scoreGroqChatModel(a));

    if (ranked.length > 0) {
      cachedGroqModels = ranked;
      cachedGroqKeyPrefix = keyPrefix;
      cachedGroqAt = Date.now();
    }
    return ranked;
  } catch {
    clearTimeout(timer);
    return [];
  }
}

function stripThinkingBlocks(rawText) {
  return String(rawText || '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .trim();
}

function extractJsonPayload(rawText) {
  const cleaned = stripThinkingBlocks(rawText)
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```$/i, '')
    .trim();

  if (!cleaned) return null;

  const normalizeParsed = (obj) => {
    if (!obj || typeof obj !== 'object') return null;
    const textCandidate =
      obj.reply ?? obj.response ?? obj.answer ?? obj.message ?? obj.text ?? '';
    if (typeof textCandidate === 'string' && textCandidate.trim()) {
      return {
        reply: textCandidate.trim(),
        actions: Array.isArray(obj.actions) ? obj.actions : [],
      };
    }
    return null;
  };

  try {
    const direct = normalizeParsed(JSON.parse(cleaned));
    if (direct) return direct;
  } catch {
    // try substring extraction below
  }

  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start !== -1 && end > start) {
    try {
      const sub = normalizeParsed(JSON.parse(cleaned.slice(start, end + 1)));
      if (sub) return sub;
    } catch {
      // fall back to plain markdown text if model answered directly without JSON wrapper
    }
  }

  return { reply: cleaned, actions: [] };
}

function isReasoningGroqModel(modelId) {
  const lower = String(modelId || '').toLowerCase();
  return (
    lower.includes('gpt-oss') ||
    lower.includes('qwen3') ||
    lower.includes('qwq') ||
    lower.includes('deepseek')
  );
}

async function sendGroqChatRequest({
  model,
  apiKey,
  messages,
  maxOutputTokens,
  useJsonObjectMode = true,
}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);

  const isReasoning = isReasoningGroqModel(model);
  // Keep within 8K TPM per-model free-tier limit while leaving ample room for Bangla JSON replies
  const safeMaxTokens = isReasoning
    ? Math.max(1350, Math.min(1600, Number(maxOutputTokens) || 1200))
    : Math.max(350, Math.min(1200, Number(maxOutputTokens) || 850));

  const payload = {
    model,
    messages,
    temperature: 0.25,
    max_tokens: safeMaxTokens,
  };

  if (useJsonObjectMode) {
    payload.response_format = { type: 'json_object' };
  }
  if (String(model).toLowerCase().includes('gpt-oss')) {
    payload.reasoning_effort = 'low';
  }

  try {
    const res = await fetch(GROQ_CHAT_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      signal: controller.signal,
      body: JSON.stringify(payload),
    });
    clearTimeout(timer);
    return res;
  } catch (err) {
    clearTimeout(timer);
    throw err;
  }
}

async function tryGroqGenerate({ model, apiKey, systemPrompt, userPrompt, maxOutputTokens }) {
  const messages = [];
  if (systemPrompt) {
    messages.push({ role: 'system', content: systemPrompt });
  }
  messages.push({ role: 'user', content: userPrompt });

  let upstream;
  try {
    upstream = await sendGroqChatRequest({
      model,
      apiKey,
      messages,
      maxOutputTokens,
      useJsonObjectMode: true,
    });

    // Retry once without json_object response_format if a model rejects json_object mode (HTTP 400)
    if (upstream.status === 400) {
      upstream = await sendGroqChatRequest({
        model,
        apiKey,
        messages,
        maxOutputTokens,
        useJsonObjectMode: false,
      });
    }
  } catch (err) {
    return {
      ok: false,
      status: err?.name === 'AbortError' ? 504 : 502,
      error:
        err?.name === 'AbortError'
          ? 'Groq request timed out'
          : redactSecrets(err?.message || 'Groq network error'),
    };
  }

  if (!upstream.ok) {
    const errText = await upstream.text().catch(() => '');
    return {
      ok: false,
      status: upstream.status,
      error: redactSecrets(errText).slice(0, 240),
    };
  }

  const data = await upstream.json();
  const rawText = data?.choices?.[0]?.message?.content;
  if (!rawText) {
    return { ok: false, status: 502, error: 'Empty response from Groq' };
  }

  const parsed = extractJsonPayload(rawText);
  if (parsed && typeof parsed.reply === 'string' && parsed.reply.trim()) {
    return {
      ok: true,
      payload: {
        reply: parsed.reply.trim(),
        actions: Array.isArray(parsed.actions) ? parsed.actions : [],
        mode: `groq-rag (${model})`,
      },
    };
  }

  return { ok: false, status: 502, error: 'Invalid payload from Groq' };
}

async function tryGeminiGenerate({ ai, model, systemPrompt, userPrompt }) {
  try {
    const interaction = await ai.interactions.create({
      model,
      input: userPrompt,
      ...(systemPrompt ? { system_instruction: systemPrompt } : {}),
      response_format: {
        type: 'text',
        mime_type: 'application/json',
      },
      store: false,
    });

    const rawText = String(interaction?.output_text ?? '').trim();
    if (!rawText) {
      return { ok: false, status: 502, error: 'Empty output from Gemini' };
    }

    const parsed = extractJsonPayload(rawText);
    if (parsed && typeof parsed.reply === 'string' && parsed.reply.trim()) {
      return {
        ok: true,
        payload: {
          reply: parsed.reply.trim(),
          actions: Array.isArray(parsed.actions) ? parsed.actions : [],
          mode: `gemini-rag (${model})`,
        },
      };
    }

    return { ok: false, status: 502, error: 'Invalid JSON payload from Gemini' };
  } catch (err) {
    const status = Number(err?.status || err?.statusCode) || 502;
    return {
      ok: false,
      status,
      error: redactSecrets(err?.message || 'Gemini request failed').slice(0, 240),
    };
  }
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const groqKey = cleanEnv(process.env.GROQ_API_KEY);
  const geminiKey = cleanEnv(process.env.GEMINI_API_KEY);

  if (!groqKey && !geminiKey) {
    return res.status(500).json({
      error: 'Neither GROQ_API_KEY nor GEMINI_API_KEY is configured on the server.',
    });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
    const prompt = String(body.prompt || '').trim();
    const systemPrompt = String(body.systemPrompt || '').trim();
    const userPrompt = String(body.userPrompt || prompt).trim();
    const maxOutputTokens = Number(body.maxOutputTokens) || 800;

    if (!userPrompt) {
      return res.status(400).json({ error: 'Missing prompt' });
    }

    const failures = [];

    // 1. Primary Engine: Groq Cloud (when GROQ_API_KEY is configured)
    if (groqKey) {
      const discovered = await discoverGroqChatModels(groqKey);
      const envModel = cleanEnv(process.env.GROQ_MODEL);
      const validEnvModel =
        envModel &&
        !RETIRED_GROQ_MODELS.has(envModel) &&
        (discovered.length === 0 || discovered.includes(envModel))
          ? envModel
          : '';

      const basePool =
        discovered.length > 0 ? discovered : DEFAULT_GROQ_PRODUCTION_CANDIDATES;
      const groqCandidates = Array.from(
        new Set([validEnvModel, ...basePool].filter(Boolean))
      ).slice(0, 4);

      for (const model of groqCandidates) {
        const attempt = await tryGroqGenerate({
          model,
          apiKey: groqKey,
          systemPrompt,
          userPrompt,
          maxOutputTokens,
        });
        if (attempt.ok) {
          return res.status(200).json(attempt.payload);
        }
        failures.push(`groq/${model}:${attempt.status}`);
        if (attempt.status === 401 || attempt.status === 403) {
          break;
        }
      }
    }

    // 2. Google Gemini Interactions API Engine (gemini-helium / gemini-3.5-flash-lite)
    if (geminiKey) {
      const ai = new GoogleGenAI({
        apiKey: geminiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });
      const preferredGemini = cleanEnv(process.env.GEMINI_MODEL) || 'gemini-helium';
      const geminiCandidates = Array.from(
        new Set([preferredGemini, 'gemini-helium', 'gemini-3.5-flash-lite'].filter(Boolean))
      );

      for (const model of geminiCandidates) {
        const attempt = await tryGeminiGenerate({
          ai,
          model,
          systemPrompt,
          userPrompt,
        });
        if (attempt.ok) {
          return res.status(200).json(attempt.payload);
        }
        failures.push(`gemini/${model}:${attempt.status}`);
        if (attempt.status === 401 || attempt.status === 403) {
          break;
        }
      }
    }

    return res.status(502).json({
      error: 'No working AI model succeeded',
      failures,
    });
  } catch (err) {
    return res.status(500).json({
      error: redactSecrets(err?.message || 'Server chat proxy error'),
    });
  }
}
