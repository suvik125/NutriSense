// api/chat.js
// Fast Vercel Serverless Proxy for NutriSense Agentic RAG Copilot
// Primary: Groq Cloud (llama-3.3-70b-versatile -> llama-3.1-8b-instant) for sub-second Bangla/Banglish/English replies
// Backup: Google Gemini Flash chain if GROQ_API_KEY is unset or rate-limited.

const GROQ_CHAT_ENDPOINT = 'https://api.groq.com/openai/v1/chat/completions';
const GEMINI_MODELS_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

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

function extractJsonPayload(rawText) {
  const cleaned = String(rawText || '')
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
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

async function tryGroqGenerate({ model, apiKey, systemPrompt, userPrompt, maxOutputTokens }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);

  const messages = [];
  if (systemPrompt) {
    messages.push({ role: 'system', content: systemPrompt });
  }
  messages.push({ role: 'user', content: userPrompt });

  let upstream;
  try {
    upstream = await fetch(GROQ_CHAT_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      signal: controller.signal,
      body: JSON.stringify({
        model,
        messages,
        temperature: 0.25,
        max_tokens: Math.max(250, Math.min(1400, Number(maxOutputTokens) || 800)),
        response_format: { type: 'json_object' },
      }),
    });
    clearTimeout(timer);
  } catch (err) {
    clearTimeout(timer);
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

  return { ok: false, status: 502, error: 'Invalid JSON payload from Groq' };
}

async function discoverFlashModels(apiKey) {
  try {
    const res = await fetch(`${GEMINI_MODELS_BASE}?key=${encodeURIComponent(apiKey)}`);
    if (!res.ok) return [];
    const data = await res.json();
    const models = Array.isArray(data?.models) ? data.models : [];

    return models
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
  } catch {
    return [];
  }
}

async function tryGeminiGenerate({ model, apiKey, fullPrompt, maxOutputTokens }) {
  const endpoint = `${GEMINI_MODELS_BASE}/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30000);
  let upstream;
  try {
    upstream = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: fullPrompt }] }],
        generationConfig: {
          temperature: 0.3,
          maxOutputTokens: Math.max(250, Math.min(1400, Number(maxOutputTokens) || 800)),
          responseMimeType: 'application/json',
        },
      }),
    });
    clearTimeout(timer);
  } catch (err) {
    clearTimeout(timer);
    return {
      ok: false,
      status: err?.name === 'AbortError' ? 504 : 502,
      error:
        err?.name === 'AbortError'
          ? 'Gemini request timed out'
          : redactSecrets(err?.message || 'Fetch error'),
    };
  }

  if (!upstream.ok) {
    const errText = await upstream.text().catch(() => '');
    return { ok: false, status: upstream.status, error: redactSecrets(errText).slice(0, 240) };
  }

  const data = await upstream.json();
  const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!rawText) {
    return { ok: false, status: 502, error: 'Empty candidate text from Gemini' };
  }

  const parsed = extractJsonPayload(rawText);
  if (parsed && typeof parsed.reply === 'string' && parsed.reply.trim()) {
    return {
      ok: true,
      payload: {
        reply: parsed.reply.trim(),
        actions: Array.isArray(parsed.actions) ? parsed.actions : [],
        mode: `gemini-rag-backup (${model})`,
      },
    };
  }

  return { ok: false, status: 502, error: 'Invalid JSON payload from Gemini' };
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

    // 1. Primary Engine: Groq Cloud (sub-second latency, strong Bangla/Banglish comprehension)
    if (groqKey) {
      const preferredGroq = cleanEnv(process.env.GROQ_MODEL) || 'llama-3.3-70b-versatile';
      const groqCandidates = Array.from(
        new Set([preferredGroq, 'llama-3.3-70b-versatile', 'llama-3.1-8b-instant'])
      );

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

    // 2. Automatic Backup Engine: Google Gemini Flash
    if (geminiKey) {
      const combinedPrompt = systemPrompt ? `${systemPrompt}\n\n${userPrompt}` : userPrompt;
      const preferredGemini = cleanEnv(process.env.GEMINI_MODEL) || 'gemini-2.5-flash';
      const geminiCandidates = Array.from(
        new Set([
          preferredGemini,
          'gemini-2.5-flash',
          'gemini-2.5-flash-lite',
          'gemini-flash-latest',
        ])
      );

      let geminiAuthRejected = false;
      for (const model of geminiCandidates) {
        const attempt = await tryGeminiGenerate({
          model,
          apiKey: geminiKey,
          fullPrompt: combinedPrompt,
          maxOutputTokens,
        });
        if (attempt.ok) {
          return res.status(200).json(attempt.payload);
        }
        failures.push(`gemini/${model}:${attempt.status}`);
        if (attempt.status === 401 || attempt.status === 403) {
          geminiAuthRejected = true;
          break;
        }
      }

      if (!geminiAuthRejected) {
        const discovered = await discoverFlashModels(geminiKey);
        for (const model of discovered.slice(0, 2)) {
          if (geminiCandidates.includes(model)) continue;
          const attempt = await tryGeminiGenerate({
            model,
            apiKey: geminiKey,
            fullPrompt: combinedPrompt,
            maxOutputTokens,
          });
          if (attempt.ok) {
            return res.status(200).json(attempt.payload);
          }
          failures.push(`gemini/${model}:${attempt.status}`);
        }
      }
    }

    return res.status(502).json({
      error: 'No working AI model succeeded',
      failures,
    });
  } catch (err) {
    return res.status(500).json({
      error: redactSecrets(err?.message || 'Serverless chat proxy error'),
    });
  }
}
