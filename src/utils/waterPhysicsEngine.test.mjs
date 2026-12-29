// src/utils/waterPhysicsEngine.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  WATER_COLUMN_COUNT,
  WATER_VISUAL_MIN_FRAC,
  WATER_VISUAL_MAX_FRAC,
  mapFillPctToVisualHeightFrac,
  WaterFluidSimulation,
} from './waterPhysicsEngine.js';

test('mapFillPctToVisualHeightFrac reserves ~22% top headroom at 100% and 5% waterline at 0%', () => {
  assert.equal(mapFillPctToVisualHeightFrac(0), WATER_VISUAL_MIN_FRAC);
  assert.equal(mapFillPctToVisualHeightFrac(100), WATER_VISUAL_MAX_FRAC);
  assert.ok(Math.abs(mapFillPctToVisualHeightFrac(50) - 0.415) < 0.001);
});

test('WaterFluidSimulation initializes 72 crisp spring columns and interpolates fill smoothly', () => {
  const sim = new WaterFluidSimulation({ initialFillPct: 0 });
  assert.equal(sim.columns.length, WATER_COLUMN_COUNT);
  assert.equal(WATER_COLUMN_COUNT, 72);
  assert.equal(sim.currentFillPct, 0);

  sim.setTargetFillPct(50);
  sim.step(1 / 60);
  assert.ok(sim.currentFillPct > 0 && sim.currentFillPct < 50);

  for (let i = 0; i < 120; i += 1) {
    sim.step(1 / 60);
  }
  assert.ok(Math.abs(sim.currentFillPct - 50) < 0.25);
});

test('triggerPour injects a right-side splash wave that propagates leftward, stays bounded, and spawns bubbles', () => {
  const sim = new WaterFluidSimulation({ initialFillPct: 50 });
  const initialLeftHeight = sim.columns[14].height;

  sim.triggerPour('glass');
  assert.ok(sim.bubbles.length >= 12 && sim.bubbles.length <= 16);
  assert.ok(sim.columns[Math.round(0.78 * (WATER_COLUMN_COUNT - 1))].velocity > 4);

  let maxLeftDisplacement = 0;
  let peakDisplacement = 0;
  for (let i = 0; i < 45; i += 1) {
    sim.step(1 / 60);
    maxLeftDisplacement = Math.max(
      maxLeftDisplacement,
      Math.abs(sim.columns[14].height - initialLeftHeight)
    );
    for (const col of sim.columns) {
      peakDisplacement = Math.max(peakDisplacement, Math.abs(col.height));
    }
  }
  assert.ok(maxLeftDisplacement > 0.15, `expected wave to propagate left, got ${maxLeftDisplacement}`);
  assert.ok(peakDisplacement <= 16, `expected splash amplitude <= 16px, got ${peakDisplacement}`);

  const simBottle = new WaterFluidSimulation({ initialFillPct: 50 });
  simBottle.triggerPour('bottle');
  assert.ok(simBottle.bubbles.length >= 22 && simBottle.bubbles.length <= 28);
});

test('disturbPointer injects a calm capped ripple proportional to pointer speed', () => {
  const sim = new WaterFluidSimulation({ initialFillPct: 40 });
  sim.disturbPointer(0.5, 450);
  const centerIdx = Math.round(0.5 * (WATER_COLUMN_COUNT - 1));
  assert.ok(sim.columns[centerIdx].velocity > 0.4);
  assert.ok(sim.columns[centerIdx].velocity < 4);

  const simFast = new WaterFluidSimulation({ initialFillPct: 40 });
  simFast.disturbPointer(0.5, 50000);
  assert.ok(simFast.columns[centerIdx].velocity <= 3.5);
});

test('hollow bubbles strictly pop at live getWaveY surface and never float above waterline', () => {
  const sim = new WaterFluidSimulation({ initialFillPct: 100 });
  sim.setTargetFillPct(100, { immediate: true });
  sim.setReferenceHeightPx(120);
  sim.spawnBubbles(8, { centerX: 0.5, spreadX: 0.2 });

  let sawPop = false;
  for (let i = 0; i < 240; i += 1) {
    sim.step(1 / 60);
    if (sim.pops.length > 0) sawPop = true;
    for (const b of sim.bubbles) {
      const bubbleTopY = 120 * (1 - b.yNorm) - b.radius;
      const surfaceY = sim.getWaveY(b.xNorm, 120);
      assert.ok(
        bubbleTopY >= surfaceY - 1.5,
        `bubble should never float above waterline (top=${bubbleTopY}, surface=${surfaceY})`
      );
    }
  }
  assert.equal(sawPop, true, 'expected rising bubbles to create 180ms surface pop rings');
  assert.ok(sim.bubbles.length >= 4, 'expected 100% goal state to sustain ambient oxygen bubbles');
});
