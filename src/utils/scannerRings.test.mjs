import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildScannerNutritionRings,
  computeScannerRingMetrics,
  renderScannerRingGaugeHTML,
} from './scannerRings.js';

test('computeScannerRingMetrics calculates rounded percentages and clamps SVG fill ratio safely', () => {
  const normal = computeScannerRingMetrics({ value: 367, target: 2315, viewBoxSize: 120, strokeWidth: 9 });
  assert.equal(normal.displayPercent, 16);
  assert.ok(normal.clampedFillRatio > 0.15 && normal.clampedFillRatio < 0.16);
  assert.ok(Number.isFinite(normal.dashOffset));
  assert.equal(normal.hasTarget, true);

  // Over 100% preserves true rounded percentage while clamping SVG arc to 100%
  const over = computeScannerRingMetrics({ value: 280, target: 200, viewBoxSize: 100, strokeWidth: 8 });
  assert.equal(over.displayPercent, 140);
  assert.equal(over.clampedFillRatio, 1);
  assert.equal(Math.round(over.dashOffset), 0);
});

test('computeScannerRingMetrics safely handles zero, negative, or missing targets without NaN or Infinity', () => {
  for (const badTarget of [0, -100, null, undefined, Number.NaN]) {
    const res = computeScannerRingMetrics({ value: 350, target: badTarget });
    assert.equal(res.hasTarget, false);
    assert.equal(res.displayPercent, 0);
    assert.equal(res.clampedFillRatio, 0);
    assert.ok(Number.isFinite(res.dashOffset));
    assert.equal(res.dashOffset, res.circumference);
  }
});

test('buildScannerNutritionRings produces accurate dynamic values & percentages for Calories and 3 Macros', () => {
  const { caloriesRing, macroRings } = buildScannerNutritionRings({
    calories: 367,
    proteinG: 42,
    carbsG: 6,
    fatG: 19,
    targets: { targetCalories: 2315, proteinG: 162, carbsG: 255, fatG: 72 },
  });

  assert.equal(caloriesRing.displayPercent, 16);
  assert.equal(caloriesRing.label, 'Calories');
  assert.equal(caloriesRing.formattedValue, '367 kcal');
  assert.equal(caloriesRing.targetHint, 'of 2,315 kcal');

  assert.equal(macroRings.length, 3);
  assert.deepEqual(
    macroRings.map((r) => ({ id: r.id, pct: r.displayPercent, val: r.formattedValue })),
    [
      { id: 'protein', pct: 26, val: '42g' },
      { id: 'carbs', pct: 2, val: '6g' },
      { id: 'fat', pct: 26, val: '19g' },
    ]
  );

  // Verify rendered HTML puts % + metric name inside ring and exact value below ring
  const html = renderScannerRingGaugeHTML(caloriesRing);
  assert.ok(html.includes('data-ring-inside="calories"'));
  assert.ok(html.includes('16%'));
  assert.ok(html.includes('Calories'));
  assert.ok(html.includes('data-ring-below="calories"'));
  assert.ok(html.includes('367 kcal'));
});
