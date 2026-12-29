import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SNOWMAN_BALL_MAX_R,
  SNOWMAN_BALL_MIN_R,
  SNOWMAN_HINTS,
  SNOWMAN_MAX_COUNT,
  SnowmanGameEngine,
  computeResponsiveMaxSnowmen,
  createInitialSnowPile,
  samplePileHeight,
} from './snowmanGame.js';

function rollBallAt(engine, startX, endX) {
  const y = engine.ledgeY - 4;
  const down = engine.beginPointerDown(startX, y);
  assert.equal(down.mode, 'roll');
  const steps = 14;
  for (let i = 1; i <= steps; i += 1) {
    const x = startX + ((endX - startX) * i) / steps;
    engine.movePointer(x, y);
  }
  const endRes = engine.endPointer();
  // Step physics enough for any dropped ball to settle
  for (let t = 0; t < 40; t += 1) {
    engine.step(0.025);
  }
  return endRes;
}

test('createInitialSnowPile produces organic center mounds tapering smoothly at both shoulders', () => {
  const pile = createInitialSnowPile(72);
  assert.equal(pile.length, 72);
  assert.ok(pile[0] < 0.5, 'left edge tapers to near 0');
  assert.ok(pile[71] < 0.5, 'right edge tapers to near 0');
  const mid = samplePileHeight(pile, 310, 28, 592);
  assert.ok(mid >= 4.5 && mid <= 12, `center snow mound height should be cozy (got ${mid})`);
});

test('dragging horizontally along the snow ledge rolls a growing snowball capped at max radius', () => {
  const engine = new SnowmanGameEngine(620, 148);
  const startPile = samplePileHeight(engine.pile, 200, engine.ledgeLeft, engine.ledgeRight);

  const down = engine.beginPointerDown(120, engine.ledgeY - 4);
  assert.equal(down.mode, 'roll');
  assert.ok(engine.rollingBall);
  assert.equal(engine.rollingBall.r, SNOWMAN_BALL_MIN_R);

  for (let x = 128; x <= 280; x += 8) {
    engine.movePointer(x, engine.ledgeY - 4);
  }
  assert.ok(
    engine.rollingBall.r > SNOWMAN_BALL_MIN_R + 5 && engine.rollingBall.r <= SNOWMAN_BALL_MAX_R,
    `expected snowball radius to grow smoothly, got ${engine.rollingBall.r}`
  );
  assert.ok(engine.spray.length > 0, 'rolling should kick up snow spray particles');

  const afterPile = samplePileHeight(engine.pile, 200, engine.ledgeLeft, engine.ledgeRight);
  assert.ok(afterPile <= startPile, 'rolling should subtly scoop snow from the local pile');

  engine.endPointer();
  assert.equal(engine.rollingBall, null);
  assert.equal(engine.looseBalls.length, 1);

  for (let i = 0; i < 40; i += 1) engine.step(0.025);
  assert.equal(engine.looseBalls[0].settled, true);
});

test('stacking a 2nd snowball builds a Level 2 Snowman and a 3rd unlocks Level 3 Scarf', () => {
  const engine = new SnowmanGameEngine(620, 148);

  // 1st ball rolled and dropped around x=200
  rollBallAt(engine, 120, 200);
  assert.equal(engine.looseBalls.length, 1);
  assert.equal(engine.snowmen.length, 0);

  // 2nd ball rolled onto x=202 -> Level 2 Snowman
  engine.drainEvents();
  const buildRes = rollBallAt(engine, 130, 202);
  assert.equal(buildRes.action, 'build_snowman');
  assert.equal(engine.snowmen.length, 1);
  assert.equal(engine.snowmen[0].level, 2);
  assert.equal(engine.looseBalls.length, 0);
  const builtHints = engine.drainEvents().filter((e) => e.type === 'hint');
  assert.equal(builtHints[builtHints.length - 1]?.text, SNOWMAN_HINTS.BUILT);

  // 3rd ball rolled onto the Level 2 Snowman -> Level 3 Scarf Snowman
  const scarfRes = rollBallAt(engine, 280, engine.snowmen[0].x);
  assert.equal(scarfRes.action, 'upgrade_scarf');
  assert.equal(engine.snowmen.length, 1);
  assert.equal(engine.snowmen[0].level, 3);
  const scarfHints = engine.drainEvents().filter((e) => e.type === 'hint');
  assert.equal(scarfHints[scarfHints.length - 1]?.text, SNOWMAN_HINTS.SCARF);
});

test('holding and releasing a snowman throws a snowball causing Direct hit! on Level 3 and Knockout! on Level 2', () => {
  const engine = new SnowmanGameEngine(620, 148);

  // Build Snowman A (Level 2) on the left around x=160
  rollBallAt(engine, 90, 160);
  rollBallAt(engine, 100, 162);
  assert.equal(engine.snowmen.length, 1);

  // Build Snowman B (Level 3 Scarf) on the right around x=420
  rollBallAt(engine, 350, 420);
  rollBallAt(engine, 360, 422);
  rollBallAt(engine, 490, 420);
  assert.equal(engine.snowmen.length, 2);

  const thrower = engine.snowmen[0];
  const rival = engine.snowmen[1];
  assert.equal(thrower.level, 2);
  assert.equal(rival.level, 3);

  // Throw #1: Snowman A throws at Level 3 Scarf Snowman B -> Direct hit! (downgrades to Level 2)
  engine.drainEvents();
  const down1 = engine.beginPointerDown(thrower.x, engine.ledgeY - 18, thrower.id);
  assert.equal(down1.mode, 'throw');
  for (let i = 0; i < 12; i += 1) engine.step(0.03);
  assert.ok(thrower.chargeRatio > 0.3, 'holding should charge snowman throw');

  const release1 = engine.endPointer();
  assert.equal(release1.action, 'throw');
  assert.equal(release1.targetId, rival.id);
  assert.equal(engine.thrownBalls.length, 1);

  // Advance flight until collision
  for (let i = 0; i < 60; i += 1) engine.step(0.02);
  assert.equal(engine.thrownBalls.length, 0);
  assert.equal(engine.snowmen.length, 2, 'Level 3 rival survives first hit');
  assert.equal(rival.level, 2, 'Level 3 rival downgrades to Level 2');
  const hitHints = engine.drainEvents().filter((e) => e.type === 'hint');
  assert.equal(hitHints[hitHints.length - 1]?.text, SNOWMAN_HINTS.DIRECT_HIT);

  // Throw #2: Snowman A throws again at now-Level-2 rival -> Knockout! + snow burst + pile deposit
  const pileBeforeKo = samplePileHeight(engine.pile, rival.x, engine.ledgeLeft, engine.ledgeRight);
  engine.spray = [];
  engine.beginPointerDown(thrower.x, engine.ledgeY - 18, thrower.id);
  for (let i = 0; i < 12; i += 1) engine.step(0.03);
  engine.endPointer();

  let sawBigBurst = false;
  for (let i = 0; i < 60; i += 1) {
    engine.step(0.02);
    if (engine.spray.length >= 30) sawBigBurst = true;
  }

  assert.equal(engine.snowmen.length, 1, 'Level 2 rival removed on knockout');
  assert.ok(sawBigBurst, 'Knockout should spawn a dramatic ~38-particle snow burst');
  const pileAfterKo = samplePileHeight(engine.pile, rival.x, engine.ledgeLeft, engine.ledgeRight);
  assert.ok(pileAfterKo > pileBeforeKo, 'Knockout should deposit fallen snow onto the snow ledge');
  const koHints = engine.drainEvents().filter((e) => e.type === 'hint');
  assert.equal(koHints[koHints.length - 1]?.text, SNOWMAN_HINTS.KNOCKOUT);
});

test('caps total snowmen cleanly at SNOWMAN_MAX_COUNT and reset clears all state', () => {
  const engine = new SnowmanGameEngine(680, 148);
  const spots = [90, 195, 300, 405, 510, 590];
  for (const sx of spots) {
    rollBallAt(engine, Math.max(40, sx - 55), sx);
    rollBallAt(engine, Math.max(40, sx - 45), sx + 2);
  }
  assert.equal(engine.snowmen.length, SNOWMAN_MAX_COUNT);

  engine.reset();
  assert.equal(engine.snowmen.length, 0);
  assert.equal(engine.looseBalls.length, 0);
  assert.equal(engine.thrownBalls.length, 0);
  assert.equal(engine.spray.length, 0);
});

test('computeResponsiveMaxSnowmen scales cleanly across desktop (6-7) and mobile (3-4) widths', () => {
  assert.equal(computeResponsiveMaxSnowmen(960), 7);
  assert.equal(computeResponsiveMaxSnowmen(820), 7);
  assert.equal(computeResponsiveMaxSnowmen(720), 6);
  assert.equal(computeResponsiveMaxSnowmen(600), 6);
  assert.equal(computeResponsiveMaxSnowmen(420), 4);
  assert.equal(computeResponsiveMaxSnowmen(320), 3);
});

test('responsiveMaxSnowmen allows 7 snowmen on wide desktop search bar and 3-4 on mobile', () => {
  const wideEngine = new SnowmanGameEngine(920, 108, {
    responsiveMaxSnowmen: true,
    ledgeOffsetBottom: 14,
    ledgeInsetX: 12,
  });
  assert.equal(wideEngine.maxSnowmen, 7);
  const wideSpots = [80, 195, 310, 425, 540, 655, 770, 860];
  for (const sx of wideSpots) {
    rollBallAt(wideEngine, Math.max(24, sx - 50), sx);
    rollBallAt(wideEngine, Math.max(24, sx - 42), sx + 2);
  }
  assert.equal(wideEngine.snowmen.length, 7);

  const mobileEngine = new SnowmanGameEngine(340, 108, {
    responsiveMaxSnowmen: true,
    ledgeOffsetBottom: 14,
    ledgeInsetX: 12,
  });
  assert.equal(mobileEngine.maxSnowmen, 3);
  const mobileSpots = [55, 130, 210, 290];
  for (const sx of mobileSpots) {
    rollBallAt(mobileEngine, Math.max(20, sx - 32), sx);
    rollBallAt(mobileEngine, Math.max(20, sx - 28), sx + 2);
  }
  assert.equal(mobileEngine.snowmen.length, 3);

  // External snowfall replenishes snow pile within ledge bounds
  const beforePile = samplePileHeight(mobileEngine.pile, 170, mobileEngine.ledgeLeft, mobileEngine.ledgeRight);
  for (let i = 0; i < 6; i += 1) {
    mobileEngine.onSnowflakeLanded(170);
  }
  const afterPile = samplePileHeight(mobileEngine.pile, 170, mobileEngine.ledgeLeft, mobileEngine.ledgeRight);
  assert.ok(afterPile > beforePile, 'external snowflake landings should replenish the snow cap');
});

