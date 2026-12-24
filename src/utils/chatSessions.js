// src/utils/chatSessions.js
// Pure helpers for multi-session AI Copilot history:
// - Auto-title generation & rename sanitization
// - Date-grouped sidebar bucketing (Today, Yesterday, Previous 7 Days, Older)
// - Live search filtering
// - Supabase pre-migration / missing-schema detection
// - LocalStorage fallback persistence (capped at 25 sessions)

export const CHAT_SESSIONS_STORAGE_KEY = 'nutrisense_ai_chat_sessions_v1';
export const CHAT_SIDEBAR_PREF_KEY = 'nutrisense_ai_chat_sidebar_open_v1';
export const PINNED_CHAT_IDS_STORAGE_KEY = 'nutrisense_pinned_chat_ids_v1';
export const MAX_LOCAL_CHAT_SESSIONS = 25;
export const MAX_CLOUD_CHAT_SESSIONS = 30;

/**
 * Generates a clean, concise session title (max ~42 chars) from a user's first message.
 */
export function generateChatSessionTitle(rawText, maxLen = 42) {
  const cleaned = String(rawText || '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[*_`~#>]+/g, '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^["""'‘’\-–—\s]+|["""'‘’\s]+$/g, '');

  if (!cleaned) return 'New Chat';

  const titled = /^[a-z]/.test(cleaned)
    ? cleaned.charAt(0).toUpperCase() + cleaned.slice(1)
    : cleaned;

  if (titled.length <= maxLen) return titled;

  const slice = titled.slice(0, maxLen - 1);
  const lastSpace = slice.lastIndexOf(' ');
  const cut = lastSpace >= Math.floor(maxLen * 0.55) ? slice.slice(0, lastSpace) : slice;
  return `${cut.replace(/[,:;.\-–—\s]+$/, '')}…`;
}

/**
 * Sanitizes a user-edited session title. Returns '' if empty/whitespace-only.
 */
export function sanitizeSessionTitle(rawTitle, maxLen = 80) {
  const cleaned = String(rawTitle || '')
    .replace(/[\r\n\t\u0000-\u001F\u007F]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';
  return cleaned.length > maxLen ? cleaned.slice(0, maxLen).trim() : cleaned;
}

/**
 * Filters sessions by search query (case-insensitive substring match on title).
 */
export function filterChatSessions(sessions = [], query = '') {
  if (!Array.isArray(sessions)) return [];
  const q = String(query || '').trim().toLowerCase();
  if (!q) return sessions;
  return sessions.filter((s) => String(s?.title || '').toLowerCase().includes(q));
}

function getLocalDayStartMs(dateObj) {
  return new Date(dateObj.getFullYear(), dateObj.getMonth(), dateObj.getDate()).getTime();
}

/**
 * Groups chat sessions chronologically into:
 * Today, Yesterday, Previous 7 Days, Older.
 */
export function groupChatSessionsByDate(sessions = [], now = new Date()) {
  if (!Array.isArray(sessions) || sessions.length === 0) return [];

  const todayStart = getLocalDayStartMs(now);
  const DAY_MS = 86_400_000;

  const sorted = [...sessions].sort((a, b) => {
    const aMs = new Date(a?.updatedAt || a?.createdAt || 0).getTime() || 0;
    const bMs = new Date(b?.updatedAt || b?.createdAt || 0).getTime() || 0;
    return bMs - aMs;
  });

  const buckets = {
    Today: [],
    Yesterday: [],
    'Previous 7 Days': [],
    Older: [],
  };

  sorted.forEach((session) => {
    const rawTs = session?.updatedAt || session?.createdAt;
    const parsed = rawTs ? new Date(rawTs) : null;
    if (!parsed || Number.isNaN(parsed.getTime())) {
      buckets.Older.push(session);
      return;
    }

    const sessionDayStart = getLocalDayStartMs(parsed);
    const diffDays = Math.round((todayStart - sessionDayStart) / DAY_MS);

    if (diffDays <= 0) {
      buckets.Today.push(session);
    } else if (diffDays === 1) {
      buckets.Yesterday.push(session);
    } else if (diffDays <= 7) {
      buckets['Previous 7 Days'].push(session);
    } else {
      buckets.Older.push(session);
    }
  });

  return Object.entries(buckets)
    .filter(([, items]) => items.length > 0)
    .map(([label, items]) => ({ label, items }));
}

/**
 * Detects Supabase/Postgres schema errors when add_ai_chat_sessions.sql hasn't been executed yet.
 */
export function isMissingChatSessionsSchemaError(error) {
  if (!error) return false;
  const code = String(error.code || '').toUpperCase();
  const msg = String(error.message || '').toLowerCase();
  if (code === '42P01' || code === '42703' || code === 'PGRST204' || code === 'PGRST205') {
    return true;
  }
  return (
    (msg.includes('ai_chat_sessions') || msg.includes('session_id')) &&
    (msg.includes('does not exist') ||
      msg.includes('could not find') ||
      msg.includes('schema cache') ||
      msg.includes('column'))
  );
}

function resolveStorage(storage) {
  if (storage) return storage;
  return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
}

function normalizeLocalSession(raw) {
  if (!raw || typeof raw !== 'object' || !raw.id) return null;
  const nowIso = new Date().toISOString();
  const messages = Array.isArray(raw.messages)
    ? raw.messages
        .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.text === 'string')
        .map((m) => ({
          id: String(m.id || `msg-${Date.now()}`),
          role: m.role === 'user' ? 'user' : 'assistant',
          text: m.text,
          timeLabel: String(m.timeLabel || 'Now'),
          ...(m.meta ? { meta: m.meta } : {}),
        }))
    : [];

  return {
    id: String(raw.id),
    title: sanitizeSessionTitle(raw.title, 80) || 'New Chat',
    createdAt: raw.createdAt || nowIso,
    updatedAt: raw.updatedAt || raw.createdAt || nowIso,
    messages,
  };
}

export function loadLocalChatSessions(storage) {
  try {
    const storeRef = resolveStorage(storage);
    if (!storeRef) return [];
    const raw = storeRef.getItem(CHAT_SESSIONS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map(normalizeLocalSession)
      .filter(Boolean)
      .sort((a, b) => (new Date(b.updatedAt).getTime() || 0) - (new Date(a.updatedAt).getTime() || 0))
      .slice(0, MAX_LOCAL_CHAT_SESSIONS);
  } catch {
    return [];
  }
}

export function saveLocalChatSessions(sessions = [], storage) {
  try {
    const storeRef = resolveStorage(storage);
    if (!storeRef) return false;
    const normalized = (Array.isArray(sessions) ? sessions : [])
      .map(normalizeLocalSession)
      .filter(Boolean)
      .sort((a, b) => (new Date(b.updatedAt).getTime() || 0) - (new Date(a.updatedAt).getTime() || 0))
      .slice(0, MAX_LOCAL_CHAT_SESSIONS);
    storeRef.setItem(CHAT_SESSIONS_STORAGE_KEY, JSON.stringify(normalized));
    return true;
  } catch {
    return false;
  }
}

export function upsertLocalChatSession(session, storage) {
  const normalized = normalizeLocalSession(session);
  if (!normalized) return [];
  const existing = loadLocalChatSessions(storage).filter((s) => s.id !== normalized.id);
  const next = [normalized, ...existing].slice(0, MAX_LOCAL_CHAT_SESSIONS);
  saveLocalChatSessions(next, storage);
  return next;
}

export function appendLocalChatMessages(sessionId, newMessages = [], storage) {
  if (!sessionId || !Array.isArray(newMessages) || newMessages.length === 0) {
    return loadLocalChatSessions(storage);
  }
  const nowIso = new Date().toISOString();
  const sessions = loadLocalChatSessions(storage);
  const idx = sessions.findIndex((s) => s.id === sessionId);
  if (idx === -1) return sessions;

  const target = sessions[idx];
  const existingIds = new Set(target.messages.map((m) => m.id));
  const mergedMessages = [...target.messages];
  newMessages.forEach((m) => {
    if (!m || !m.text) return;
    if (m.id && existingIds.has(m.id)) {
      const pos = mergedMessages.findIndex((item) => item.id === m.id);
      if (pos !== -1) mergedMessages[pos] = m;
    } else {
      mergedMessages.push(m);
    }
  });

  const updated = {
    ...target,
    updatedAt: nowIso,
    messages: mergedMessages,
  };
  const next = [updated, ...sessions.filter((s) => s.id !== sessionId)].slice(
    0,
    MAX_LOCAL_CHAT_SESSIONS
  );
  saveLocalChatSessions(next, storage);
  return next;
}

export function renameLocalChatSession(sessionId, newTitle, storage) {
  const cleanTitle = sanitizeSessionTitle(newTitle, 80);
  if (!sessionId || !cleanTitle) return loadLocalChatSessions(storage);
  const sessions = loadLocalChatSessions(storage).map((s) =>
    s.id === sessionId ? { ...s, title: cleanTitle } : s
  );
  saveLocalChatSessions(sessions, storage);
  return sessions;
}

export function deleteLocalChatSession(sessionId, storage) {
  const next = loadLocalChatSessions(storage).filter((s) => s.id !== sessionId);
  saveLocalChatSessions(next, storage);
  return next;
}

export function clearLocalChatSessions(storage) {
  try {
    const storeRef = resolveStorage(storage);
    if (!storeRef) return false;
    storeRef.removeItem(CHAT_SESSIONS_STORAGE_KEY);
    return true;
  } catch {
    return false;
  }
}

export function loadSidebarOpenPref(storage) {
  try {
    const storeRef = resolveStorage(storage);
    if (!storeRef) return null;
    const raw = storeRef.getItem(CHAT_SIDEBAR_PREF_KEY);
    if (raw === 'true') return true;
    if (raw === 'false') return false;
    return null;
  } catch {
    return null;
  }
}

export function saveSidebarOpenPref(isOpen, storage) {
  try {
    const storeRef = resolveStorage(storage);
    if (!storeRef) return false;
    storeRef.setItem(CHAT_SIDEBAR_PREF_KEY, isOpen ? 'true' : 'false');
    return true;
  } catch {
    return false;
  }
}

export function loadPinnedChatIds(storage) {
  try {
    const storeRef = resolveStorage(storage);
    if (!storeRef) return [];
    const raw = storeRef.getItem(PINNED_CHAT_IDS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set();
    const clean = [];
    parsed.forEach((id) => {
      const str = String(id || '').trim();
      if (str && !seen.has(str)) {
        seen.add(str);
        clean.push(str);
      }
    });
    return clean;
  } catch {
    return [];
  }
}

export function savePinnedChatIds(ids = [], storage) {
  try {
    const storeRef = resolveStorage(storage);
    if (!storeRef) return false;
    const seen = new Set();
    const clean = [];
    (Array.isArray(ids) ? ids : []).forEach((id) => {
      const str = String(id || '').trim();
      if (str && !seen.has(str)) {
        seen.add(str);
        clean.push(str);
      }
    });
    storeRef.setItem(PINNED_CHAT_IDS_STORAGE_KEY, JSON.stringify(clean));
    return true;
  } catch {
    return false;
  }
}

export function togglePinnedChatId(sessionId, currentIds = [], storage) {
  const sid = String(sessionId || '').trim();
  const base = Array.isArray(currentIds) ? currentIds.map((id) => String(id || '').trim()).filter(Boolean) : [];
  if (!sid) return { ids: base, pinned: false };

  const exists = base.includes(sid);
  const nextIds = exists ? base.filter((id) => id !== sid) : [sid, ...base];
  savePinnedChatIds(nextIds, storage);
  return { ids: nextIds, pinned: !exists };
}

export function removePinnedChatId(sessionId, currentIds = [], storage) {
  const sid = String(sessionId || '').trim();
  const base = Array.isArray(currentIds) ? currentIds : [];
  const nextIds = base.filter((id) => id !== sid);
  savePinnedChatIds(nextIds, storage);
  return nextIds;
}

export function splitPinnedAndRecentSessions(sessions = [], pinnedIds = []) {
  if (!Array.isArray(sessions) || sessions.length === 0) {
    return { pinned: [], recent: [] };
  }
  const pinnedSet = new Set(Array.isArray(pinnedIds) ? pinnedIds : []);
  const pinnedMap = new Map();
  const recent = [];

  sessions.forEach((session) => {
    if (!session?.id) return;
    if (pinnedSet.has(session.id)) {
      pinnedMap.set(session.id, session);
    } else {
      recent.push(session);
    }
  });

  // Preserve pin order (most recently pinned first), falling back to recency
  const pinned = [];
  (Array.isArray(pinnedIds) ? pinnedIds : []).forEach((id) => {
    const match = pinnedMap.get(id);
    if (match) pinned.push(match);
  });

  return { pinned, recent };
}
