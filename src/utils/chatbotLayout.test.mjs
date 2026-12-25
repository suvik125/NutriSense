import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CHAT_DEFAULT_HEIGHT,
  CHAT_DEFAULT_WIDTH,
  CHAT_MIN_HEIGHT,
  CHAT_MIN_WIDTH,
  CHAT_WINTER_MODE_STORAGE_KEY,
  clampChatbotSize,
  classifySystemActionPill,
  computeResizedChatbotSize,
  emitWinterModeChange,
  getChatbotBounds,
  getChatbotWelcomeGreeting,
  getVisibleConversationMessages,
  isChatbotWelcomeState,
  loadSavedChatbotSize,
  loadWinterModePref,
  saveChatbotSize,
  saveWinterModePref,
  shouldIgnoreChatbotDoubleClick,
  WINTER_MODE_EVENT_NAME,
} from './chatbotLayout.js';
import {
  computeSnowflakeAlpha,
  createWinterSnowflakes,
  stepWinterSnowflake,
  WINTER_SNOW_FINDER_COUNT,
} from './winterSnowfall.js';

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
  assert.equal(shouldIgnoreChatbotDoubleClick(makeNode(['[data-action="toggle-winter-mode"]'])), true);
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

test('loadWinterModePref defaults to true and persists toggle changes cleanly in localStorage', () => {
  const mem = new Map();
  const mockStorage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
  };

  assert.equal(CHAT_WINTER_MODE_STORAGE_KEY, 'nutrisense_winter_mode_v1');
  assert.equal(loadWinterModePref(mockStorage), true);

  assert.equal(saveWinterModePref(false, mockStorage), true);
  assert.equal(mockStorage.getItem('nutrisense_winter_mode_v1'), 'false');
  assert.equal(loadWinterModePref(mockStorage), false);

  assert.equal(saveWinterModePref(true, mockStorage), true);
  assert.equal(mockStorage.getItem('nutrisense_winter_mode_v1'), 'true');
  assert.equal(loadWinterModePref(mockStorage), true);
});

test('createWinterSnowflakes and stepWinterSnowflake animate 3 depth layers strictly downward with landing fade', () => {
  const flakes = createWinterSnowflakes(42, 640, 130);
  assert.equal(flakes.length, 42);

  const l1 = flakes.filter((f) => f.layer === 1);
  const l2 = flakes.filter((f) => f.layer === 2);
  const l3 = flakes.filter((f) => f.layer === 3);

  assert.ok(l1.length >= 20 && l1.length <= 26, `expected ~55% layer 1, got ${l1.length}`);
  assert.ok(l2.length >= 12 && l2.length <= 18, `expected ~35% layer 2, got ${l2.length}`);
  assert.ok(l3.length >= 3 && l3.length <= 6, `expected ~10% layer 3, got ${l3.length}`);

  for (const f of l1) {
    assert.ok(f.radius >= 0.8 && f.radius <= 1.6);
    assert.ok(f.baseOpacity >= 0.25 && f.baseOpacity <= 0.55);
    assert.ok(f.vy > 0);
  }
  for (const f of l2) {
    assert.ok(f.radius >= 1.8 && f.radius <= 2.8);
    assert.ok(f.color === '#FFFFFF' || f.color === '#E0F2FE');
    assert.ok(f.vy > 0);
  }
  for (const f of l3) {
    assert.ok(f.radius >= 4 && f.radius <= 6);
    assert.ok(f.vy > 0);
  }

  // Strictly downward motion
  const sample = { ...l2[0], y: 40 };
  const beforeY = sample.y;
  stepWinterSnowflake(sample, 0.05, 640, 130, 1.2);
  assert.ok(sample.y > beforeY, 'snowflake must fall strictly downward');

  // Landing detection & opacity fade at top and snow cap contact
  const landingFlake = { ...l2[0], y: 122.5, vy: 30 };
  const landingRes = stepWinterSnowflake(landingFlake, 0.05, 640, 130, 2.0);
  assert.equal(landingRes.landed, true);

  const midAlpha = computeSnowflakeAlpha({ ...l2[0], y: 65 }, 130, 1.0);
  const topEdgeAlpha = computeSnowflakeAlpha({ ...l2[0], y: 1 }, 130, 1.0);
  const bottomEdgeAlpha = computeSnowflakeAlpha({ ...l2[0], y: 128 }, 130, 1.0);
  assert.ok(midAlpha > topEdgeAlpha, 'snowflake fades in near top');
  assert.ok(midAlpha > bottomEdgeAlpha, 'snowflake fades out when landing on snow cap');
});

test('wide Smart Recipe Finder snowfall generates 45-60 flakes with 6.5px hero crystals and shared sync event', () => {
  assert.equal(WINTER_MODE_EVENT_NAME, 'nutrisense-winter-mode-change');
  assert.ok(WINTER_SNOW_FINDER_COUNT >= 45 && WINTER_SNOW_FINDER_COUNT <= 60);

  const wideFlakes = createWinterSnowflakes(WINTER_SNOW_FINDER_COUNT, 1140, 120, {
    maxCrystalRadius: 6.5,
  });
  assert.equal(wideFlakes.length, WINTER_SNOW_FINDER_COUNT);
  const crystals = wideFlakes.filter((f) => f.layer === 3);
  assert.ok(crystals.length >= 4 && crystals.length <= 7);
  for (const c of crystals) {
    assert.ok(c.radius >= 4.0 && c.radius <= 6.5);
    assert.ok(c.vy > 0);
  }

  const mem = new Map();
  const mockStorage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
  };
  assert.equal(emitWinterModeChange(false, 'planner', mockStorage), false);
  assert.equal(loadWinterModePref(mockStorage), false);
  assert.equal(emitWinterModeChange(true, 'copilot', mockStorage), true);
  assert.equal(loadWinterModePref(mockStorage), true);
});

