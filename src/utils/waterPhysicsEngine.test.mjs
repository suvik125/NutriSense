// src/utils/waterPhysicsEngine.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  WATER_COLUMN_COUNT,
  WaterFluidSimulation,
} from './waterPhysicsEngine.js';

test('WaterFluidSimulation initializes 64 spring columns and interpolates fill smoothly', () => {
  const sim = new WaterFluidSimulation({ initialFillPct: 0 });
  assert.equal(sim.columns.length, WATER_COLUMN_COUNT);
  assert.equal(sim.currentFillPct, 0);

  sim.setTargetFillPct(50);
  // First step should move smoothly toward 50 rather than snapping instantly
  sim.step(1 / 60);
  assert.ok(sim.currentFillPct > 0 && sim.currentFillPct < 50);

  // After ~120 frames (2 seconds), it settles right at 50%
  for (let i = 0; i < 120; i += 1) {
    sim.step(1 / 60);
  }
  assert.ok(Math.abs(sim.currentFillPct - 50) < 0.25);
});

test('triggerPour injects a right-side splash wave that propagates leftward and spawns bubbles', () => {
  const sim = new WaterFluidSimulation({ initialFillPct: 50 });
  const initialLeftHeight = sim.columns[12].height;

  sim.triggerPour('glass');
  assert.ok(sim.bubbles.length >= 12 && sim.bubbles.length <= 16);
  assert.ok(sim.columns[Math.round(0.78 * 63)].velocity > 4);

  // Advance simulation so the wave travels leftward across the container
  let maxLeftDisplacement = 0;
  for (let i = 0; i < 45; i += 1) {
    sim.step(1 / 60);
    maxLeftDisplacement = Math.max(
      maxLeftDisplacement,
      Math.abs(sim.columns[12].height - initialLeftHeight)
    );
  }
  assert.ok(maxLeftDisplacement > 0.15, `expected wave to propagate left, got ${maxLeftDisplacement}`);

  // Bottle pour spawns 22–28 fizzy bubbles
  const simBottle = new WaterFluidSimulation({ initialFillPct: 50 });
  simBottle.triggerPour('bottle');
  assert.ok(simBottle.bubbles.length >= 22 && simBottle.bubbles.length <= 28);
});

test('disturbPointer injects a calm capped ripple proportional to pointer speed', () => {
  const sim = new WaterFluidSimulation({ initialFillPct: 40 });
  sim.disturbPointer(0.5, 450);
  const centerIdx = Math.round(0.5 * 63);
  assert.ok(sim.columns[centerIdx].velocity > 0.5);
  assert.ok(sim.columns[centerIdx].velocity < 5);

  // Extreme pointer speed stays smoothly capped
  const simFast = new WaterFluidSimulation({ initialFillPct: 40 });
  simFast.disturbPointer(0.5, 50000);
  assert.ok(simFast.columns[centerIdx].velocity <= 3.5);
});

test('bubbles rise and pop softly at the moving surface, and 100% goal sustains ambient oxygen bubbles', () => {
  const sim = new WaterFluidSimulation({ initialFillPct: 100 });
  sim.setTargetFillPct(100, { immediate: true });
  sim.spawnBubbles(8, { centerX: 0.5, spreadX: 0.2 });

  let sawPop = false;
  for (let i = 0; i < 240; i += 1) {
    sim.step(1 / 60);
    if (sim.pops.length > 0) sawPop = true;
  }
  assert.equal(sawPop, true, 'expected rising bubbles to create pop rings at the surface');
  assert.ok(sim.bubbles.length >= 4, 'expected 100% goal state to maintain ambient oxygen bubbles');
});
