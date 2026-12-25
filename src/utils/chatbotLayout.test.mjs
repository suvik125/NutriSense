import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CHAT_DEFAULT_HEIGHT,
  CHAT_DEFAULT_WIDTH,
  CHAT_MIN_HEIGHT,
  CHAT_MIN_WIDTH,
  clampChatbotSize,
  classifySystemActionPill,
  computeResizedChatbotSize,
  generateComposerStardustParticles,
  getChatbotBounds,
  getChatbotWelcomeGreeting,
  getVisibleConversationMessages,
  isChatbotWelcomeState,
  loadSavedChatbotSize,
  saveChatbotSize,
  shouldIgnoreChatbotDoubleClick,
} from './chatbotLayout.js';

test('getChatbotBounds enforces desktop min/max viewport margins and handles narrow viewports safely', () => {
  const desktop = getChatbotBounds(1440, 900);
  assert.equal(desktop.minWidth, CHAT_MIN_WIDTH);
  assert.equal(desktop.minHeight, CHAT_MIN_HEIGHT);
  assert.equal(desktop.maxWidth, 1440 - 32);
  assert.equal(desktop.maxHeight, 900 - 96);

  const tiny = getChatbotBounds(320, 460);
  assert.ok(tiny.minWidth <= tiny.maxWidth);
  assert.ok(tiny.minHeight <= tiny.maxHeight);
});

test('clampChatbotSize clamps below min, above max, and falls back to defaults on invalid inputs', () => {
  const tooSmall = clampChatbotSize({ width: 120, height: 150 }, { viewportWidth: 1280, viewportHeight: 800 });
  assert.deepEqual(tooSmall, { width: CHAT_MIN_WIDTH, height: CHAT_MIN_HEIGHT });

  const tooLarge = clampChatbotSize({ width: 5000, height: 3000 }, { viewportWidth: 1280, viewportHeight: 800 });
  assert.deepEqual(tooLarge, { width: 1248, height: 704 });

  const fallback = clampChatbotSize({ width: NaN, height: null }, { viewportWidth: 1280, viewportHeight: 800 });
  assert.deepEqual(fallback, { width: CHAT_DEFAULT_WIDTH, height: CHAT_DEFAULT_HEIGHT });
});

test('computeResizedChatbotSize resizes left edge, top edge, and top-left corner accurately', () => {
  const leftExpanded = computeResizedChatbotSize({
    edge: 'left',
    startX: 900,
    startY: 300,
    currentX: 740,
    currentY: 200,
    startWidth: 420,
    startHeight: 560,
    viewportWidth: 1440,
    viewportHeight: 900,
  });
  assert.deepEqual(leftExpanded, { width: 580, height: 560 });

  const topExpanded = computeResizedChatbotSize({
    edge: 'top',
    startX: 900,
    startY: 300,
    currentX: 700,
    currentY: 180,
    startWidth: 420,
    startHeight: 560,
    viewportWidth: 1440,
    viewportHeight: 900,
  });
  assert.deepEqual(topExpanded, { width: 420, height: 680 });

  const cornerExpanded = computeResizedChatbotSize({
    edge: 'top-left',
    startX: 900,
    startY: 300,
    currentX: 750,
    currentY: 160,
    startWidth: 420,
    startHeight: 560,
    viewportWidth: 1440,
    viewportHeight: 900,
  });
  assert.deepEqual(cornerExpanded, { width: 570, height: 700 });

  const clampedMin = computeResizedChatbotSize({
    edge: 'top-left',
    startX: 900,
    startY: 300,
    currentX: 1200,
    currentY: 650,
    startWidth: 420,
    startHeight: 560,
    viewportWidth: 1440,
    viewportHeight: 900,
  });
  assert.deepEqual(clampedMin, { width: CHAT_MIN_WIDTH, height: CHAT_MIN_HEIGHT });
});

test('shouldIgnoreChatbotDoubleClick ignores interactive controls, dropdown menus, chat history surfaces, and resize handles', () => {
  const makeNode = (matches) => ({ closest: (sel) => (matches.some((m) => sel.includes(m)) ? {} : null) });

  assert.equal(shouldIgnoreChatbotDoubleClick(makeNode(['button'])), true);
  assert.equal(shouldIgnoreChatbotDoubleClick(makeNode(['textarea'])), true);
  assert.equal(shouldIgnoreChatbotDoubleClick(makeNode(['[data-resize-handle]'])), true);
  assert.equal(shouldIgnoreChatbotDoubleClick(makeNode(['[data-chat-pdf-menu]'])), true);
  assert.equal(shouldIgnoreChatbotDoubleClick(makeNode(['[data-chat-history-surface]'])), true);
  assert.equal(shouldIgnoreChatbotDoubleClick(makeNode(['[data-chat-history-backdrop]'])), true);
  assert.equal(shouldIgnoreChatbotDoubleClick(makeNode([])), false);
  assert.equal(shouldIgnoreChatbotDoubleClick({ tagName: 'DIV' }), false);
  assert.equal(shouldIgnoreChatbotDoubleClick({ tagName: 'BUTTON' }), true);
});

test('isChatbotWelcomeState and getVisibleConversationMessages transition cleanly on first user message', () => {
  const initialOnly = [{ id: 'chat-welcome', role: 'assistant', text: 'Welcome' }];
  assert.equal(isChatbotWelcomeState([]), true);
  assert.equal(isChatbotWelcomeState(initialOnly), true);
  assert.deepEqual(getVisibleConversationMessages(initialOnly), []);

  const activeThread = [
    { id: 'chat-welcome', role: 'assistant', text: 'Welcome' },
    { id: 'u1', role: 'user', text: 'How many grams of rice?' },
    { id: 'a1', role: 'assistant', text: 'Aim for 180g cooked rice.' },
  ];
  assert.equal(isChatbotWelcomeState(activeThread), false);
  assert.equal(getVisibleConversationMessages(activeThread).length, 2);
  assert.equal(getVisibleConversationMessages(activeThread)[0].id, 'u1');
});

test('getChatbotWelcomeGreeting personalizes with Title Case first name and falls back cleanly for placeholders', () => {
  assert.equal(
    getChatbotWelcomeGreeting({ name: 'Ronggon Sarker' }),
    'Hi Ronggon, how can I help your nutrition today?'
  );
  assert.equal(
    getChatbotWelcomeGreeting({ name: 'suvik' }),
    'Hi Suvik, how can I help your nutrition today?'
  );
  assert.equal(
    getChatbotWelcomeGreeting({ name: 'SUVIK sarker' }),
    'Hi Suvik, how can I help your nutrition today?'
  );
  assert.equal(
    getChatbotWelcomeGreeting({ name: 'jean-luc picard' }),
    'Hi Jean-Luc, how can I help your nutrition today?'
  );
  assert.equal(
    getChatbotWelcomeGreeting({ name: 'Athlete Preview' }),
    'How can I help your nutrition today?'
  );
  assert.equal(
    getChatbotWelcomeGreeting({ name: '' }),
    'How can I help your nutrition today?'
  );
});

test('classifySystemActionPill maps hydration, meal log, recovery, and PDF actions to semantic tones', () => {
  assert.equal(classifySystemActionPill('Logged +2 glasses of water').tone, 'emerald');
  assert.equal(classifySystemActionPill('Added 180g rice to Lunch log').tone, 'cyan');
  assert.equal(classifySystemActionPill('Activated Fever recovery mode').tone, 'amber');
  assert.equal(classifySystemActionPill('Prepared A4 PDF Meal Plan').tone, 'violet');
  assert.equal(classifySystemActionPill('Updated daily targets').tone, 'lime');
});

test('saveChatbotSize and loadSavedChatbotSize round-trip valid sizes and safely handle corrupt data', () => {
  const mem = new Map();
  const mockStorage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
  };

  assert.equal(loadSavedChatbotSize(mockStorage), null);
  assert.equal(saveChatbotSize({ width: 612.4, height: 640.6 }, mockStorage), true);
  assert.deepEqual(loadSavedChatbotSize(mockStorage), { width: 612, height: 641 });

  mockStorage.setItem('nutrisense_ai_copilot_size_v1', '{bad json');
  assert.equal(loadSavedChatbotSize(mockStorage), null);
});

test('generateComposerStardustParticles produces 32 bounded, staggered stardust dots and micro-sparkles', () => {
  const particles = generateComposerStardustParticles(32);
  assert.equal(particles.length, 32);

  const shapes = new Set();
  const tones = new Set();
  for (const p of particles) {
    assert.ok(p.leftPct >= 2 && p.leftPct <= 98, `leftPct out of bounds: ${p.leftPct}`);
    assert.ok(p.sizePx >= 1 && p.sizePx <= 3.5, `sizePx out of bounds: ${p.sizePx}`);
    assert.ok(p.durationSec >= 1.8 && p.durationSec <= 3.2, `duration out of bounds: ${p.durationSec}`);
    assert.ok(p.driftX >= -12 && p.driftX <= 12, `driftX out of bounds: ${p.driftX}`);
    assert.ok(p.opacity >= 0.2 && p.opacity <= 0.85, `opacity out of bounds: ${p.opacity}`);
    assert.ok(p.delaySec <= 0, `delaySec should be <= 0 for immediate fountain: ${p.delaySec}`);
    shapes.add(p.shape);
    tones.add(p.tone);
  }

  assert.equal(shapes.has('dot'), true);
  assert.equal(shapes.has('sparkle'), true);
  assert.equal(tones.has('lime'), true);
  assert.equal(tones.has('cyan'), true);
  assert.equal(tones.has('white'), true);
});

