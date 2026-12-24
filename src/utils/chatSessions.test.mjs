import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_LOCAL_CHAT_SESSIONS,
  appendLocalChatMessages,
  clearLocalChatSessions,
  deleteLocalChatSession,
  filterChatSessions,
  generateChatSessionTitle,
  groupChatSessionsByDate,
  isMissingChatSessionsSchemaError,
  loadLocalChatSessions,
  loadPinnedChatIds,
  loadSidebarOpenPref,
  removePinnedChatId,
  renameLocalChatSession,
  sanitizeSessionTitle,
  savePinnedChatIds,
  saveSidebarOpenPref,
  splitPinnedAndRecentSessions,
  togglePinnedChatId,
  upsertLocalChatSession,
} from './chatSessions.js';

function createMemStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

test('generateChatSessionTitle cleans markdown, collapses newlines, capitalizes, and truncates to ~42 chars', () => {
  assert.equal(generateChatSessionTitle(''), 'New Chat');
  assert.equal(generateChatSessionTitle('   \n\t  '), 'New Chat');
  assert.equal(
    generateChatSessionTitle('**rice** & fish lunch portion\nplease'),
    'Rice & fish lunch portion please'
  );
  const longTitle = generateChatSessionTitle(
    'How many grams of rice and fish should I eat for lunch today?'
  );
  assert.ok(longTitle.length <= 42, `Expected <= 42 chars, got ${longTitle.length}: ${longTitle}`);
  assert.ok(longTitle.endsWith('…'));
});

test('sanitizeSessionTitle strips control chars/newlines and rejects blank names', () => {
  assert.equal(sanitizeSessionTitle('   \n  '), '');
  assert.equal(sanitizeSessionTitle('  Lunch\nPlan\tIdeas  '), 'Lunch Plan Ideas');
  assert.equal(sanitizeSessionTitle('a'.repeat(120), 40).length, 40);
});

test('groupChatSessionsByDate buckets sessions into Today, Yesterday, Previous 7 Days, and Older', () => {
  const now = new Date(2026, 11, 24, 15, 0, 0); // Dec 24, 2026 3:00 PM local
  const sessions = [
    { id: 'older', title: 'Old chat', updatedAt: new Date(2026, 11, 10, 10, 0).toISOString() },
    { id: 'today1', title: 'Today morning', updatedAt: new Date(2026, 11, 24, 9, 0).toISOString() },
    { id: 'today2', title: 'Today afternoon', updatedAt: new Date(2026, 11, 24, 14, 30).toISOString() },
    { id: 'yest', title: 'Yesterday chat', updatedAt: new Date(2026, 11, 23, 18, 0).toISOString() },
    { id: 'week', title: 'Four days ago', updatedAt: new Date(2026, 11, 20, 12, 0).toISOString() },
  ];

  const grouped = groupChatSessionsByDate(sessions, now);
  assert.deepEqual(
    grouped.map((g) => g.label),
    ['Today', 'Yesterday', 'Previous 7 Days', 'Older']
  );
  assert.deepEqual(
    grouped[0].items.map((s) => s.id),
    ['today2', 'today1']
  );
  assert.equal(grouped[1].items[0].id, 'yest');
  assert.equal(grouped[2].items[0].id, 'week');
  assert.equal(grouped[3].items[0].id, 'older');
});

test('filterChatSessions performs case-insensitive live search on session titles', () => {
  const sessions = [
    { id: '1', title: 'Rice and fish lunch portion' },
    { id: '2', title: 'Sick-day recovery meals' },
    { id: '3', title: 'Weekly A4 PDF export' },
  ];
  assert.equal(filterChatSessions(sessions, '').length, 3);
  assert.deepEqual(
    filterChatSessions(sessions, 'RECOVERY').map((s) => s.id),
    ['2']
  );
  assert.deepEqual(filterChatSessions(sessions, 'pizza'), []);
});

test('isMissingChatSessionsSchemaError detects Postgres/PostgREST missing table or column errors', () => {
  assert.equal(isMissingChatSessionsSchemaError({ code: '42P01', message: 'relation does not exist' }), true);
  assert.equal(isMissingChatSessionsSchemaError({ code: '42703', message: 'column session_id does not exist' }), true);
  assert.equal(isMissingChatSessionsSchemaError({ code: 'PGRST205', message: 'Could not find the table public.ai_chat_sessions' }), true);
  assert.equal(isMissingChatSessionsSchemaError({ code: '23505', message: 'duplicate key value' }), false);
  assert.equal(isMissingChatSessionsSchemaError(null), false);
});

test('localStorage session CRUD caps at 25 sessions and supports append, rename, delete, and clear', () => {
  const storage = createMemStorage();

  // Seed 28 sessions to confirm 25-session cap
  for (let i = 1; i <= 28; i += 1) {
    upsertLocalChatSession(
      {
        id: `local-${i}`,
        title: `Session ${i}`,
        createdAt: new Date(2026, 0, i).toISOString(),
        updatedAt: new Date(2026, 0, i).toISOString(),
        messages: [{ id: `u-${i}`, role: 'user', text: `Hello ${i}`, timeLabel: '10:00 AM' }],
      },
      storage
    );
  }

  const loaded = loadLocalChatSessions(storage);
  assert.equal(loaded.length, MAX_LOCAL_CHAT_SESSIONS);
  assert.equal(loaded[0].id, 'local-28');

  // Append reply
  const afterAppend = appendLocalChatMessages(
    'local-28',
    [{ id: 'a-28', role: 'assistant', text: 'Hi there!', timeLabel: '10:01 AM' }],
    storage
  );
  assert.equal(afterAppend[0].messages.length, 2);

  // Rename
  renameLocalChatSession('local-28', 'Renamed Nutrition Chat', storage);
  assert.equal(loadLocalChatSessions(storage)[0].title, 'Renamed Nutrition Chat');

  // Delete single session
  deleteLocalChatSession('local-28', storage);
  assert.equal(loadLocalChatSessions(storage).some((s) => s.id === 'local-28'), false);

  // Clear all
  clearLocalChatSessions(storage);
  assert.deepEqual(loadLocalChatSessions(storage), []);
});

test('sidebar open preference persists cleanly to storage', () => {
  const storage = createMemStorage();
  assert.equal(loadSidebarOpenPref(storage), null);
  saveSidebarOpenPref(false, storage);
  assert.equal(loadSidebarOpenPref(storage), false);
  saveSidebarOpenPref(true, storage);
  assert.equal(loadSidebarOpenPref(storage), true);
});

test('pinned chat IDs persist cleanly and splitPinnedAndRecentSessions separates pinned vs recent accurately', () => {
  const storage = createMemStorage();
  assert.deepEqual(loadPinnedChatIds(storage), []);

  const t1 = togglePinnedChatId('s2', [], storage);
  assert.equal(t1.pinned, true);
  assert.deepEqual(t1.ids, ['s2']);

  const t2 = togglePinnedChatId('s1', t1.ids, storage);
  assert.equal(t2.pinned, true);
  assert.deepEqual(loadPinnedChatIds(storage), ['s1', 's2']);

  const sessions = [
    { id: 's1', title: 'Lunch portions' },
    { id: 's2', title: 'Sick-day recovery' },
    { id: 's3', title: 'Water log' },
  ];
  const split = splitPinnedAndRecentSessions(sessions, t2.ids);
  assert.deepEqual(
    split.pinned.map((s) => s.id),
    ['s1', 's2']
  );
  assert.deepEqual(
    split.recent.map((s) => s.id),
    ['s3']
  );

  // Unpinning s1 leaves s2 pinned
  const t3 = togglePinnedChatId('s1', t2.ids, storage);
  assert.equal(t3.pinned, false);
  assert.deepEqual(loadPinnedChatIds(storage), ['s2']);

  // Remove pinned id on session delete
  const afterRemove = removePinnedChatId('s2', t3.ids, storage);
  assert.deepEqual(afterRemove, []);
  assert.deepEqual(loadPinnedChatIds(storage), []);

  // Deduplication on save
  savePinnedChatIds(['a', 'b', 'a', ''], storage);
  assert.deepEqual(loadPinnedChatIds(storage), ['a', 'b']);
});
