import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatHistoryDateGroup,
  formatLoggedToast,
  formatReadableDate,
  formatShortDateLabel,
  getRealTodayISO,
  getShiftedDateISO,
  isTodayDateISO,
  isValidDateISO,
  normalizeLogDateISO,
} from './mealDateUtils.js';

const FIXED_NOW = new Date(2026, 11, 24, 9, 30, 0); // Dec 24, 2026 local

test('getRealTodayISO and getShiftedDateISO produce accurate local YYYY-MM-DD strings', () => {
  assert.equal(getRealTodayISO(FIXED_NOW), '2026-12-24');
  assert.equal(getShiftedDateISO(-1, FIXED_NOW), '2026-12-23');
  assert.equal(getShiftedDateISO(-4, FIXED_NOW), '2026-12-20');
  assert.equal(getShiftedDateISO(1, FIXED_NOW), '2026-12-25');
  assert.equal(getShiftedDateISO(10, FIXED_NOW), '2027-01-03');
});

test('isValidDateISO and normalizeLogDateISO reject malformed or impossible calendar dates', () => {
  assert.equal(isValidDateISO('2026-12-24'), true);
  assert.equal(isValidDateISO('2026-02-28'), true);
  assert.equal(isValidDateISO('2026-02-30'), false);
  assert.equal(isValidDateISO('2026-13-01'), false);
  assert.equal(isValidDateISO('not-a-date'), false);
  assert.equal(normalizeLogDateISO('2026-12-20', FIXED_NOW), '2026-12-20');
  assert.equal(normalizeLogDateISO('', FIXED_NOW), '2026-12-24');
  assert.equal(normalizeLogDateISO('2026-02-31', FIXED_NOW), '2026-12-24');
});

test('formatShortDateLabel and isTodayDateISO format compact labels cleanly', () => {
  assert.equal(formatShortDateLabel('2026-12-24', FIXED_NOW), '24 Dec');
  assert.equal(formatShortDateLabel('2026-12-20', FIXED_NOW), '20 Dec');
  assert.equal(formatShortDateLabel('2027-01-05', FIXED_NOW), '5 Jan');
  assert.equal(isTodayDateISO('2026-12-24', FIXED_NOW), true);
  assert.equal(isTodayDateISO('2026-12-20', FIXED_NOW), false);
});

test('formatHistoryDateGroup labels today, yesterday, past, tomorrow, and upcoming future dates', () => {
  assert.equal(formatHistoryDateGroup('2026-12-24', FIXED_NOW), 'Today');
  assert.equal(formatHistoryDateGroup('2026-12-23', FIXED_NOW), 'Yesterday');
  assert.equal(formatHistoryDateGroup('2026-12-20', FIXED_NOW), 'Dec 20, 2026');
  assert.equal(formatHistoryDateGroup('2026-12-25', FIXED_NOW), 'Tomorrow · Dec 25, 2026');
  assert.equal(formatHistoryDateGroup('2026-12-29', FIXED_NOW), 'Upcoming · Dec 29, 2026');
  assert.equal(formatReadableDate('2026-12-20', FIXED_NOW), 'Dec 20, 2026');
});

test('formatLoggedToast confirms target meal, formatted date, and meal slot', () => {
  assert.equal(
    formatLoggedToast({
      name: 'High-Protein Lal Shak',
      mealType: 'Lunch',
      dateISO: '2026-12-20',
      now: FIXED_NOW,
    }),
    'Logged High-Protein Lal Shak to 20 Dec · Lunch'
  );
});
