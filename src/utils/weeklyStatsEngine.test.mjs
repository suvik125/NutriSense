import test from 'node:test';
import assert from 'node:assert/strict';
import {
  NUTRISENSE_PUBLIC_URL,
  buildSampleWeeklyNutriStats,
  buildShareCaption,
  computeWeeklyNutriStats,
  formatWeekDateRange,
  generateQrMatrix,
  getLastSevenDateKeys,
} from './weeklyStatsEngine.js';

test('generateQrMatrix produces a valid ISO-compliant scannable QR matrix for NutriSense URL', () => {
  const qr = generateQrMatrix(NUTRISENSE_PUBLIC_URL, 'M');
  assert.equal(qr.url, NUTRISENSE_PUBLIC_URL);
  assert.equal(qr.errorCorrectionLevel, 'M');
  assert.ok(qr.size >= 25, `Expected QR size >= 25, got ${qr.size}`);
  assert.equal(qr.modules.length, qr.size);
  assert.equal(qr.modules[0].length, qr.size);

  // Verify all 3 standard 7x7 QR finder patterns (top-left, top-right, bottom-left)
  const checkFinder = (r0, c0) => {
    for (let r = 0; r < 7; r += 1) {
      for (let c = 0; c < 7; c += 1) {
        const isBorder = r === 0 || r === 6 || c === 0 || c === 6;
        const isCenter = r >= 2 && r <= 4 && c >= 2 && c <= 4;
        const expected = isBorder || isCenter;
        assert.equal(
          qr.modules[r0 + r][c0 + c],
          expected,
          `Finder pattern mismatch at (${r0 + r}, ${c0 + c})`
        );
      }
    }
  };
  checkFinder(0, 0);
  checkFinder(0, qr.size - 7);
  checkFinder(qr.size - 7, 0);
});

test('formatWeekDateRange handles same-month and cross-year windows cleanly', () => {
  const dec28 = new Date(2026, 11, 28); // Dec 28, 2026
  assert.equal(formatWeekDateRange(dec28), 'Dec 22 – Dec 28, 2026');

  const jan2 = new Date(2027, 0, 2); // Jan 2, 2027 (6 days prior is Dec 27, 2026)
  assert.equal(formatWeekDateRange(jan2), 'Dec 27, 2026 – Jan 2, 2027');
});

test('computeWeeklyNutriStats detects Day 1 Kickoff when logs and hydration are sparse', () => {
  const now = new Date(2026, 11, 28);
  const stats = computeWeeklyNutriStats(
    {
      profile: { name: 'Riya', illnessMode: 'none', biometrics: { weightKg: 60 } },
      nutritionTargets: { targetCalories: 1900, proteinG: 110 },
      foodLogs: [],
      hydration: { dateISO: '2026-12-28', glasses: 1, goalGlasses: 10 },
      mealPlan: {
        days: {
          Mon: {
            lunch: { name: 'Rice & Rui Fish Curry', calories: 520, proteinG: 34 },
            dinner: { name: 'Bhuna Khichuri', calories: 480, proteinG: 22 },
            breakfast: { name: 'Oats & Boiled Eggs', calories: 390, proteinG: 26 },
          },
        },
      },
    },
    { now }
  );

  assert.equal(stats.isDayOneKickoff, true);
  assert.equal(stats.persona.id, 'day_1_starter');
  assert.equal(stats.persona.title, 'DAY 1 STARTER');
  assert.equal(stats.topDishes.length, 3);
  assert.ok(stats.nutriScore >= 68 && stats.nutriScore <= 100);
});

test('computeWeeklyNutriStats assigns Deshi Macro Master for balanced Bangladeshi full week', () => {
  const now = new Date(2026, 11, 28);
  const keys = getLastSevenDateKeys(now);
  const logs = [];
  keys.slice(1).forEach((dateISO, i) => {
    logs.push(
      { name: 'Oats & Boiled Eggs', calories: 450, proteinG: 28, dateISO },
      { name: 'Rice & Rui Fish Curry', calories: 820, proteinG: 48, dateISO },
      { name: i % 2 === 0 ? 'Bhuna Khichuri' : 'Masoor Dal & Roti', calories: 730, proteinG: 34, dateISO }
    );
  });

  const stats = computeWeeklyNutriStats(
    {
      isAuthenticated: true,
      profile: { name: 'Suvik Sarker', illnessMode: 'none', biometrics: { weightKg: 74 } },
      nutritionTargets: { targetCalories: 2000, proteinG: 130 },
      foodLogs: logs,
      hydration: { dateISO: keys[6], glasses: 8, goalGlasses: 10 },
    },
    { now }
  );

  assert.equal(stats.isDayOneKickoff, false);
  assert.equal(stats.persona.id, 'deshi_macro_master');
  assert.equal(stats.bento.streak.value, '6 Days');
  assert.equal(stats.topDishes[0].name, 'Rice & Rui Fish Curry');
  assert.ok(stats.nutriScore >= 85 && stats.nutriScore <= 100);
});

test('computeWeeklyNutriStats assigns Comeback Warrior when Sick-Day recovery mode is active', () => {
  const now = new Date(2026, 11, 28);
  const keys = getLastSevenDateKeys(now);
  const stats = computeWeeklyNutriStats(
    {
      profile: { name: 'Nadia', illnessMode: 'fever', biometrics: { weightKg: 58 } },
      nutritionTargets: { targetCalories: 1850, proteinG: 100 },
      foodLogs: [
        { name: 'Soft Khichuri', calories: 520, proteinG: 20, dateISO: keys[5] },
        { name: 'Chicken Soup', calories: 420, proteinG: 32, dateISO: keys[5] },
        { name: 'Soft Khichuri', calories: 520, proteinG: 20, dateISO: keys[6] },
        { name: 'Ginger Tea & Toast', calories: 280, proteinG: 10, dateISO: keys[6] },
      ],
      hydration: { dateISO: keys[6], glasses: 9, goalGlasses: 11 },
    },
    { now }
  );

  assert.equal(stats.usedRecoveryMode, true);
  assert.equal(stats.persona.id, 'comeback_warrior');
  assert.equal(stats.persona.title, 'COMEBACK WARRIOR');
});

test('buildSampleWeeklyNutriStats & buildShareCaption respect privacy mode and include public URL', () => {
  const sample = buildSampleWeeklyNutriStats(null, new Date(2026, 11, 28));
  assert.equal(sample.isSampleData, true);
  assert.equal(sample.nutriScore, 92);
  assert.equal(sample.topDishes.length, 3);

  const normalCaption = buildShareCaption(sample, { hideExactNumbers: false });
  assert.ok(normalCaption.includes(NUTRISENSE_PUBLIC_URL));
  assert.ok(normalCaption.includes('19.4 L'));

  const privateCaption = buildShareCaption(sample, { hideExactNumbers: true });
  assert.ok(privateCaption.includes(NUTRISENSE_PUBLIC_URL));
  assert.ok(!privateCaption.includes('19.4 L'));
  assert.ok(privateCaption.includes('Goal Crushed'));
});
