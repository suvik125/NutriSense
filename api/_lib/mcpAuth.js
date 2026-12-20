// api/_lib/mcpAuth.js
// Hardened Dual MCP Authentication:
// • Personal MCP Token (Authorization: Bearer ns_mcp_... OR ?token=ns_mcp_... Magic URL) + Supabase JWT
// • Trusted Vercel Edge IP Extraction + Eviction-Proof Brute-Force Ban Map
// • Account-Scoped Rate Limiting (immune to token rotation) + Secret Redaction

import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

const FALLBACK_SUPABASE_URL = 'https://wftacwdxzwllsswaaaoa.supabase.co';
const FALLBACK_SUPABASE_PUBLIC_KEY = 'sb_publishable_RFVYaOeZbr05nRVodSB4aA_qs7Gyy7g';

// Warm-instance memory shields (eviction-proof ban map + bounded rate buckets)
const ipBuckets = new Map();
const blockedIps = new Map(); // ip -> blockedUntilMs (protected from regular bucket eviction)
const jwtBuckets = new Map();

const MAX_TRACKED_KEYS = 2000;
const MAX_BLOCKED_IPS = 4000;
const IP_DISCOVERY_LIMIT_PER_MIN = 60;
const IP_MAX_AUTH_FAILURES_PER_MIN = 15;
const IP_BAN_DURATION_MS = 60_000;
const JWT_MAX_REQ_PER_MIN = 30;
const JWT_MAX_WRITES_PER_MIN = 15;

function cleanEnv(val) {
  return String(val || '')
    .trim()
    .replace(/^['"]+|['"]+$/g, '')
    .trim();
}

export function redactMcpSecrets(input) {
  return String(input || '')
    .replace(/ns_mcp_[A-Za-z0-9_-]{6,}/g, 'ns_mcp_***')
    .replace(/([?&](?:token|key)=)[^&\s"']+/gi, '$1REDACTED')
    .replace(/(Bearer\s+)[A-Za-z0-9._~+/-]+/gi, '$1REDACTED')
    .replace(/sb_secret_[A-Za-z0-9_-]+/g, 'sb_secret_***')
    .replace(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, 'jwt_***');
}

export function hashMcpTokenSha256(rawToken) {
  return crypto.createHash('sha256').update(String(rawToken || '').trim()).digest('hex');
}

/**
 * Extracts client IP safely without trusting client-spoofed leftmost X-Forwarded-For values.
 * On Vercel, `x-vercel-forwarded-for` and `x-real-ip` are set directly by Vercel's edge proxy.
 */
export function getClientIp(req) {
  const vercelFwd = req?.headers?.['x-vercel-forwarded-for'];
  if (typeof vercelFwd === 'string' && vercelFwd.trim()) {
    const parts = vercelFwd.split(',').map((s) => s.trim()).filter(Boolean);
    if (parts.length > 0) return parts[parts.length - 1];
  }

  const realIp = req?.headers?.['x-real-ip'];
  if (typeof realIp === 'string' && realIp.trim()) {
    return realIp.trim();
  }

  const forwarded = req?.headers?.['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    // Use rightmost proxy hop rather than client-controlled leftmost hop
    const parts = forwarded.split(',').map((s) => s.trim()).filter(Boolean);
    if (parts.length > 0) return parts[parts.length - 1];
  }

  return req?.socket?.remoteAddress || 'unknown';
}

function pruneMapIfNeeded(map, maxEntries = MAX_TRACKED_KEYS) {
  if (map.size <= maxEntries) return;
  const nowMs = Date.now();
  // Evict expired entries first before touching active windows
  for (const [k, v] of map.entries()) {
    if (typeof v === 'number' && v <= nowMs) {
      map.delete(k);
    } else if (v && typeof v === 'object' && nowMs - v.windowStartMs >= 60_000) {
      map.delete(k);
    }
    if (map.size <= maxEntries) return;
  }
  const oldestKey = map.keys().next().value;
  if (oldestKey !== undefined) map.delete(oldestKey);
}

function getOrResetMinuteEntry(map, key, nowMs = Date.now()) {
  let entry = map.get(key);
  if (!entry || nowMs - entry.windowStartMs >= 60_000) {
    pruneMapIfNeeded(map, MAX_TRACKED_KEYS);
    entry = { windowStartMs: nowMs, requests: 0, writes: 0, authFailures: 0 };
    map.set(key, entry);
  }
  return entry;
}

export function checkIpMemoryShield(req, { isDiscovery = false } = {}) {
  const ip = getClientIp(req);
  const nowMs = Date.now();

  const banUntil = blockedIps.get(ip);
  if (banUntil && banUntil > nowMs) {
    const retryAfterSec = Math.max(1, Math.ceil((banUntil - nowMs) / 1000));
    return {
      allowed: false,
      retryAfterSec,
      code: 'IP_TEMP_BLOCKED',
      message: `Too many failed authentication attempts from this IP. Try again in ${retryAfterSec}s.`,
    };
  }
  if (banUntil) {
    blockedIps.delete(ip);
  }

  const bucket = getOrResetMinuteEntry(ipBuckets, ip, nowMs);
  bucket.requests += 1;

  if (isDiscovery && bucket.requests > IP_DISCOVERY_LIMIT_PER_MIN) {
    const retryAfterSec = Math.max(1, Math.ceil((60_000 - (nowMs - bucket.windowStartMs)) / 1000));
    return {
      allowed: false,
      retryAfterSec,
      code: 'IP_RATE_LIMITED',
      message: `Discovery rate limit exceeded (${IP_DISCOVERY_LIMIT_PER_MIN}/min). Retry in ${retryAfterSec}s.`,
    };
  }

  return { allowed: true, retryAfterSec: 0 };
}

function recordIpAuthFailure(req) {
  const ip = getClientIp(req);
  const nowMs = Date.now();
  const bucket = getOrResetMinuteEntry(ipBuckets, ip, nowMs);
  bucket.authFailures += 1;

  if (bucket.authFailures >= IP_MAX_AUTH_FAILURES_PER_MIN) {
    pruneMapIfNeeded(blockedIps, MAX_BLOCKED_IPS);
    blockedIps.set(ip, nowMs + IP_BAN_DURATION_MS);
  }
}

export function extractMcpToken(req) {
  const authHeader = req?.headers?.authorization || req?.headers?.Authorization;
  if (typeof authHeader === 'string' && authHeader.trim()) {
    const trimmed = authHeader.trim();
    if (/^Bearer\s+/i.test(trimmed)) {
      const val = trimmed.replace(/^Bearer\s+/i, '').trim();
      if (val) return { token: val, source: 'authorization_header' };
    } else if (trimmed.startsWith('ns_mcp_')) {
      return { token: trimmed, source: 'authorization_header' };
    }
  }

  const customHeader =
    req?.headers?.['x-mcp-token'] ||
    req?.headers?.['x-nutrisense-token'] ||
    req?.headers?.['x-api-key'];
  if (typeof customHeader === 'string' && customHeader.trim()) {
    return { token: customHeader.trim(), source: 'custom_header' };
  }

  // Query param support (?token=ns_mcp_... or ?key=ns_mcp_...) for 1-paste Magic URL connectors
  if (req?.query && typeof req.query === 'object') {
    const qTok = req.query.token || req.query.key;
    if (typeof qTok === 'string' && qTok.trim()) {
      return { token: qTok.trim(), source: 'query_url' };
    }
  }

  if (typeof req?.url === 'string' && req.url.includes('?')) {
    try {
      const parsed = new URL(req.url, 'https://nutrisense.local');
      const urlTok = parsed.searchParams.get('token') || parsed.searchParams.get('key');
      if (urlTok && urlTok.trim()) {
        return { token: urlTok.trim(), source: 'query_url' };
      }
    } catch {
      // Ignore malformed relative URL
    }
  }

  return { token: '', source: 'none' };
}

function getSupabaseConfig() {
  const url =
    cleanEnv(process.env.SUPABASE_URL) ||
    cleanEnv(process.env.VITE_SUPABASE_URL) ||
    FALLBACK_SUPABASE_URL;
  const serviceRoleKey =
    cleanEnv(process.env.SUPABASE_SERVICE_ROLE_KEY) ||
    cleanEnv(process.env.SUPABASE_SECRET_KEY);
  const publicKey =
    cleanEnv(process.env.SUPABASE_ANON_KEY) ||
    cleanEnv(process.env.VITE_SUPABASE_ANON_KEY) ||
    FALLBACK_SUPABASE_PUBLIC_KEY;

  return { url, serviceRoleKey, publicKey };
}

function createServiceSupabaseClient() {
  const { url, serviceRoleKey } = getSupabaseConfig();
  if (!url || !serviceRoleKey) return null;
  return createClient(url, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}

function createUserJwtSupabaseClient(jwt) {
  const { url, publicKey } = getSupabaseConfig();
  return createClient(url, publicKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    global: {
      headers: {
        Authorization: `Bearer ${jwt}`,
      },
    },
  });
}

/**
 * Authenticates an MCP tool call using either:
 * 1) Personal MCP Token (`ns_mcp_...`) via Header or `?token=` Magic URL -> atomic SHA-256 RPC + account quota
 * 2) Direct Supabase Auth JWT (`eyJ...`) -> verified via Supabase Auth + shared account quota + RLS client
 */
export async function authenticateMcpRequest(req, { isWrite = false } = {}) {
  const shield = checkIpMemoryShield(req, { isDiscovery: false });
  if (!shield.allowed) {
    return {
      ok: false,
      status: 429,
      code: shield.code,
      message: shield.message,
      retryAfterSec: shield.retryAfterSec,
    };
  }

  const { token, source } = extractMcpToken(req);
  if (!token) {
    return {
      ok: false,
      status: 401,
      code: 'AUTH_REQUIRED',
      message:
        'Authentication required. Open NutriSense -> Profile -> MCP & AI Connect, click "Generate Token", and paste either your Magic MCP URL (?token=ns_mcp_...) or Authorization: Bearer ns_mcp_... token.',
    };
  }

  // Path 1: Personal NutriSense MCP Token (ns_mcp_...)
  if (token.startsWith('ns_mcp_')) {
    if (token.length < 24 || token.length > 160 || !/^ns_mcp_[A-Za-z0-9_-]+$/.test(token)) {
      recordIpAuthFailure(req);
      return {
        ok: false,
        status: 401,
        code: 'INVALID_TOKEN_FORMAT',
        message: 'Malformed NutriSense MCP token.',
      };
    }

    const serviceDb = createServiceSupabaseClient();
    if (!serviceDb) {
      return {
        ok: false,
        status: 503,
        code: 'SERVER_CONFIG_MISSING',
        message:
          'Server environment variable SUPABASE_SERVICE_ROLE_KEY is not configured on Vercel yet. Add SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in Vercel Project Settings -> Environment Variables.',
      };
    }

    const tokenHash = hashMcpTokenSha256(token);
    const { data: rpcResult, error: rpcError } = await serviceDb.rpc('verify_and_consume_mcp_key', {
      p_token_hash: tokenHash,
      p_is_write: Boolean(isWrite),
      p_max_per_minute: 30,
      p_max_per_day: 500,
      p_max_writes_per_day: 120,
    });

    if (rpcError) {
      const msg = String(rpcError.message || '').toLowerCase();
      if (
        msg.includes('verify_and_consume_mcp_key') ||
        rpcError.code === '42883' ||
        rpcError.code === 'PGRST202'
      ) {
        return {
          ok: false,
          status: 503,
          code: 'MIGRATION_005_PENDING',
          message:
            'Supabase migration 005_mcp_auth_and_rate_limit.sql has not been executed yet. Run it once in Supabase Dashboard -> SQL Editor.',
        };
      }
      return {
        ok: false,
        status: 500,
        code: 'AUTH_RPC_ERROR',
        message: `Authentication verification failed: ${redactMcpSecrets(rpcError.message)}`,
      };
    }

    if (!rpcResult || rpcResult.ok !== true || !rpcResult.user_id) {
      const failCode = rpcResult?.code || 'INVALID_TOKEN';
      const isRateLimit = failCode.startsWith('RATE_LIMIT');
      if (!isRateLimit) {
        recordIpAuthFailure(req);
      }
      return {
        ok: false,
        status: isRateLimit ? 429 : failCode === 'INSUFFICIENT_SCOPE' ? 403 : 401,
        code: failCode,
        message: rpcResult?.message || 'Invalid or expired MCP token.',
        retryAfterSec: rpcResult?.retry_after_sec || 0,
      };
    }

    return {
      ok: true,
      userId: String(rpcResult.user_id),
      keyId: rpcResult.key_id,
      keyLabel: rpcResult.label || 'MCP Key',
      scopes: Array.isArray(rpcResult.scopes) ? rpcResult.scopes : ['read', 'write'],
      authMode: `mcp_key:${source}`,
      db: serviceDb,
      rateLimit: {
        remainingMinute: rpcResult.remaining_minute,
        remainingDay: rpcResult.remaining_day,
      },
    };
  }

  // Path 2: Standard Supabase Auth Session JWT (eyJ...)
  if (token.startsWith('eyJ') && token.split('.').length === 3 && token.length <= 4096) {
    const userClient = createUserJwtSupabaseClient(token);
    const { data, error } = await userClient.auth.getUser(token);
    if (error || !data?.user?.id) {
      recordIpAuthFailure(req);
      return {
        ok: false,
        status: 401,
        code: 'INVALID_JWT',
        message:
          'Supabase session JWT is invalid or expired. Generate a long-lived ns_mcp_... token in NutriSense Profile instead.',
      };
    }

    const userId = data.user.id;

    // Share persistent account-wide Supabase quota when serviceDb is available
    const serviceDb = createServiceSupabaseClient();
    if (serviceDb) {
      const { data: qRes, error: qErr } = await serviceDb.rpc('consume_mcp_user_quota', {
        p_user_id: userId,
        p_is_write: Boolean(isWrite),
        p_max_per_minute: 30,
        p_max_per_day: 500,
        p_max_writes_per_day: 120,
      });
      if (!qErr && qRes && qRes.ok === false) {
        return {
          ok: false,
          status: 429,
          code: qRes.code || 'RATE_LIMIT_MINUTE',
          message: qRes.message || 'Rate limit exceeded.',
          retryAfterSec: qRes.retry_after_sec || 30,
        };
      }
    }

    // Also enforce warm-memory guard in case migration 005 or serviceDb is not active yet
    const nowMs = Date.now();
    const bucket = getOrResetMinuteEntry(jwtBuckets, userId, nowMs);
    if (bucket.requests >= JWT_MAX_REQ_PER_MIN || (isWrite && bucket.writes >= JWT_MAX_WRITES_PER_MIN)) {
      const retryAfterSec = Math.max(1, Math.ceil((60_000 - (nowMs - bucket.windowStartMs)) / 1000));
      return {
        ok: false,
        status: 429,
        code: 'RATE_LIMIT_MINUTE',
        message: `Rate limit exceeded (${JWT_MAX_REQ_PER_MIN} requests/min).`,
        retryAfterSec,
      };
    }
    bucket.requests += 1;
    if (isWrite) bucket.writes += 1;

    return {
      ok: true,
      userId,
      keyId: null,
      keyLabel: 'Supabase Session JWT',
      scopes: ['read', 'write'],
      authMode: `supabase_jwt:${source}`,
      db: userClient,
      rateLimit: {
        remainingMinute: Math.max(0, JWT_MAX_REQ_PER_MIN - bucket.requests),
      },
    };
  }

  recordIpAuthFailure(req);
  return {
    ok: false,
    status: 401,
    code: 'UNRECOGNIZED_TOKEN',
    message:
      'Unrecognized token format. Use a NutriSense MCP token starting with "ns_mcp_..." generated from your NutriSense Profile.',
  };
}
