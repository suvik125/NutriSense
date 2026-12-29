// src/utils/webglWaterEngine.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  WATER_VISUAL_MIN_FRAC,
  WATER_VISUAL_MAX_FRAC,
  HYDRATION_WATER_ANIM_STORAGE_KEY,
  loadHydrationWaterAnimPref,
  saveHydrationWaterAnimPref,
  mapFillPctToVisualHeightFrac,
  evaluateGerstnerWaveOffset,
  WaterShaderSimulation,
} from './webglWaterEngine.js';

test('loadHydrationWaterAnimPref defaults to true and persists ON/OFF cleanly', () => {
  const mem = new Map();
  const mockStorage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
  };

  assert.equal(loadHydrationWaterAnimPref(mockStorage), true);
  saveHydrationWaterAnimPref(false, mockStorage);
  assert.equal(mem.get(HYDRATION_WATER_ANIM_STORAGE_KEY), 'false');
  assert.equal(loadHydrationWaterAnimPref(mockStorage), false);

  saveHydrationWaterAnimPref(true, mockStorage);
  assert.equal(mem.get(HYDRATION_WATER_ANIM_STORAGE_KEY), 'true');
  assert.equal(loadHydrationWaterAnimPref(mockStorage), true);
});

test('mapFillPctToVisualHeightFrac maps 0%–100% cleanly onto 6%–78% visual headroom', () => {
  assert.equal(mapFillPctToVisualHeightFrac(0), WATER_VISUAL_MIN_FRAC);
  assert.equal(mapFillPctToVisualHeightFrac(100), WATER_VISUAL_MAX_FRAC);
  assert.ok(Math.abs(mapFillPctToVisualHeightFrac(50) - 0.42) < 0.001);
});

test('evaluateGerstnerWaveOffset produces asymmetric waves and responds to splash & hover packets', () => {
  const calm = evaluateGerstnerWaveOffset(0.5, 1.25);
  assert.ok(Math.abs(calm) < 0.05);

  const splashed = evaluateGerstnerWaveOffset(0.76, 1.25, [
    { xNorm: 0.78, elapsed: 0.12, strength: 0.9, speed: 0.62 },
  ]);
  assert.notEqual(splashed, calm);

  const hovered = evaluateGerstnerWaveOffset(0.42, 1.25, [], { xNorm: 0.4, strength: 0.7, dir: 1 });
  assert.notEqual(hovered, calm);
});

test('WaterShaderSimulation smoothly interpolates fill, spawns mist & aerated micro-bubbles on pour, and decays foam', () => {
  const sim = new WaterShaderSimulation({ initialFillPct: 40 });
  sim.setViewportSize(1000, 124);
  sim.setTargetFillPct(60);
  sim.triggerPour('glass');

  assert.ok(sim.mistDroplets.length >= 14 && sim.mistDroplets.length <= 20);
  assert.ok(sim.aeratedBubbles.length >= 14 && sim.aeratedBubbles.length <= 24);
  assert.ok(sim.foamBurst > 0.5);
  assert.equal(sim.splashes.length, 1);

  const initialFoam = sim.foamBurst;
  for (let i = 0; i < 120; i += 1) {
    sim.step(1 / 60);
  }
  assert.ok(Math.abs(sim.currentFillPct - 60) < 0.5);
  assert.ok(sim.foamBurst < initialFoam * 0.35, 'expected transient splash foam to decay naturally over ~2s');
  assert.equal(sim.mistDroplets.length, 0, 'expected transient mist droplets to fall back into water');
});

test('triggerPour bottle spawns stronger surge, triggerWelcomeRipple pulses gently, and disturbPointer decays calmly', () => {
  const sim = new WaterShaderSimulation({ initialFillPct: 50 });
  sim.setViewportSize(1000, 124);
  sim.triggerPour('bottle');
  assert.ok(sim.splashes.length >= 2);
  assert.ok(sim.mistDroplets.length >= 20);
  assert.ok(sim.foamBurst >= 0.85);

  sim.disturbPointer(0.35, 650);
  assert.ok(sim.hover.strength > 0.3);
  for (let i = 0; i < 90; i += 1) {
    sim.step(1 / 60);
  }
  assert.ok(sim.hover.strength < 0.05);

  const simWelcome = new WaterShaderSimulation({ initialFillPct: 65 });
  simWelcome.triggerWelcomeRipple();
  assert.equal(simWelcome.splashes.length, 1);
  assert.ok(simWelcome.foamBurst >= 0.18);
});
