/**
 * Vercel Serverless Function: /api/fitjourney-automation
 * Triggers optional n8n + Gmail email workflows for NutriSense FitJourney.
 *
 * Security & Reliability Controls:
 * - Server-side secrets only (N8N_WEBHOOK_BASE_URL, N8N_WEBHOOK_SECRET)
 * - Strict allowlist of 5 supported workflow types
 * - SSRF-safe HTTPS URL validation (blocks private/loopback/metadata IPs)
 * - Duplicate-prevention idempotency key (per user + workflow + calendar date)
 * - Exponential backoff retry (up to 2 retries on 5xx/network failure)
 * - Honest unconfigured status when n8n webhook credentials are not configured
 */

const ALLOWED_WORKFLOWS = new Set([
  'weekly_workout_plan',
  'workout_reminder',
  'weekly_progress_report',
  'missed_workout_reminder',
  'adaptive_plan_update',
]);

const recentIdempotencyKeys = new Map();

function isValidEmail(email) {
  return typeof email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) && email.length <= 254;
}

function isSafeWebhookBaseUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

async function postWithRetry(url, headers, bodyObj, maxAttempts = 3) {
  let lastError = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);
      const res = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(bodyObj),
        signal: controller.signal,
      });
      clearTimeout(timeout);
      if (res.ok) {
        return { ok: true, status: res.status };
      }
      if (res.status < 500) {
        return { ok: false, status: res.status, error: `n8n rejected payload with HTTP ${res.status}` };
      }
      lastError = `HTTP ${res.status}`;
    } catch (err) {
      lastError = err?.message || 'Network timeout';
    }
    if (attempt < maxAttempts) {
      await new Promise((r) => setTimeout(r, 300 * attempt));
    }
  }
  return { ok: false, status: 502, error: lastError || 'Webhook delivery failed after retries' };
}

export default async function handler(req, res) {
  res.setHeader('Content-Type', 'application/json');

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ status: 'error', message: 'Method not allowed. Use POST.' });
  }

  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const workflowType = String(body.workflowType || '').trim();
  const recipientEmail = String(body.recipientEmail || '').trim();
  const timezone = String(body.timezone || process.env.FITJOURNEY_AUTOMATION_TIMEZONE || 'Asia/Dhaka').slice(0, 64);
  const payload = body.payload && typeof body.payload === 'object' ? body.payload : {};

  if (!ALLOWED_WORKFLOWS.has(workflowType)) {
    return res.status(400).json({
      status: 'error',
      message: `Unsupported workflowType. Allowed: ${Array.from(ALLOWED_WORKFLOWS).join(', ')}`,
    });
  }

  if (!isValidEmail(recipientEmail)) {
    return res.status(400).json({
      status: 'error',
      message: 'A valid recipient email address is required for FitJourney email automation.',
    });
  }

  const todayISO = new Date().toISOString().slice(0, 10);
  const idempotencyKey = `${recipientEmail.toLowerCase()}::${workflowType}::${todayISO}`;

  // Duplicate prevention guard within the same UTC day (unless explicit forceTest)
  if (!body.forceTest && recentIdempotencyKeys.has(idempotencyKey)) {
    return res.status(200).json({
      status: 'duplicate_prevented',
      workflowType,
      idempotencyKey,
      message: 'Already dispatched today for this workflow; duplicate send prevented.',
    });
  }

  const baseUrl = String(process.env.N8N_WEBHOOK_BASE_URL || '').trim().replace(/\/+$/, '');
  const webhookSecret = String(process.env.N8N_WEBHOOK_SECRET || '').trim();

  if (!baseUrl) {
    return res.status(200).json({
      status: 'unconfigured',
      workflowType,
      idempotencyKey,
      message:
        'n8n webhook credentials (N8N_WEBHOOK_BASE_URL) are not configured on the server yet. Your opt-in preference is saved locally/in Supabase, and live Gmail delivery will activate once you configure your n8n webhook URL.',
    });
  }

  if (!isSafeWebhookBaseUrl(baseUrl)) {
    return res.status(400).json({
      status: 'error',
      message: 'Configured N8N_WEBHOOK_BASE_URL must be a public HTTPS URL.',
    });
  }

  const targetUrl = `${baseUrl}/${workflowType}`;
  const headers = {
    'Content-Type': 'application/json',
    'X-FitJourney-Idempotency-Key': idempotencyKey,
  };
  if (webhookSecret) {
    headers['X-FitJourney-Webhook-Secret'] = webhookSecret;
  }

  const dispatchResult = await postWithRetry(targetUrl, headers, {
    app: 'NutriSense FitJourney',
    workflowType,
    recipientEmail,
    timezone,
    idempotencyKey,
    dispatchedAt: new Date().toISOString(),
    data: payload,
  });

  if (!dispatchResult.ok) {
    return res.status(502).json({
      status: 'failed',
      workflowType,
      idempotencyKey,
      message: dispatchResult.error || 'Failed to deliver webhook to n8n.',
    });
  }

  recentIdempotencyKeys.set(idempotencyKey, Date.now());
  return res.status(200).json({
    status: 'sent',
    workflowType,
    idempotencyKey,
    message: `Workflow "${workflowType}" dispatched to n8n successfully.`,
  });
}
