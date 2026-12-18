import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getFullDayNameFromShort,
  getLocalDateKey,
  getMsUntilNextLocalMidnight,
  getRealTimeDay,
  getRealTimeGreeting,
  getRealTimeTodayFull,
  getRealTimeTodayShort,
  hasLocalDateChanged,
  hasRealTimeDayChanged,
  resolvePlannerDayForDate,
  resolveRealTimePlannerDay,
} from './dateTime.js';
import { validatePersonalProfile } from './profileValidation.js';

test('getRealTimeDay, getRealTimeTodayShort, getRealTimeTodayFull & getLocalDateKey use local clock without UTC drift', () => {
  // Construct local Dates right after midnight (00:05) — in UTC+6 (Bangladesh), toISOString() would show yesterday!
  const expected = [
    { date: new Date(2026, 11, 13, 0, 5, 0), index: 0, short: 'Sun', full: 'Sunday', key: '2026-12-13' },
    { date: new Date(2026, 11, 14, 0, 5, 0), index: 1, short: 'Mon', full: 'Monday', key: '2026-12-14' },
    { date: new Date(2026, 11, 15, 0, 5, 0), index: 2, short: 'Tue', full: 'Tuesday', key: '2026-12-15' },
    { date: new Date(2026, 11, 16, 0, 5, 0), index: 3, short: 'Wed', full: 'Wednesday', key: '2026-12-16' },
    { date: new Date(2026, 11, 17, 0, 5, 0), index: 4, short: 'Thu', full: 'Thursday', key: '2026-12-17' },
    { date: new Date(2026, 11, 18, 0, 5, 0), index: 5, short: 'Fri', full: 'Friday', key: '2026-12-18' },
    { date: new Date(2026, 11, 19, 0, 5, 0), index: 6, short: 'Sat', full: 'Saturday', key: '2026-12-19' },
  ];

  for (const item of expected) {
    const actual = getRealTimeDay(item.date);
    assert.equal(actual.index, item.index);
    assert.equal(actual.short, item.short);
    assert.equal(actual.full, item.full);
    assert.equal(getRealTimeTodayShort(item.date), item.short);
    assert.equal(getRealTimeTodayFull(item.date), item.full);
    assert.equal(getLocalDateKey(item.date), item.key);
  }
});

test('getLocalDateKey pads single-digit months and days cleanly', () => {
  assert.equal(getLocalDateKey(new Date(2026, 0, 5, 0, 15, 0)), '2026-01-05');
  assert.equal(getLocalDateKey(new Date(2026, 8, 9, 23, 59, 59)), '2026-09-09');
});

test('resolvePlannerDayForDate rejects stale previous-day or missing-date Sat override and forces real-time today', () => {
  const wednesdayMorning = new Date(2026, 11, 16, 0, 10, 0); // Wed, 2026-12-16

  // Stale Sat with missing date key -> forced to Wed
  const missingDate = resolvePlannerDayForDate('Sat', '', wednesdayMorning);
  assert.equal(missingDate.selectedPlannerDay, 'Wed');
  assert.equal(missingDate.selectedPlannerDate, '2026-12-16');
  assert.equal(missingDate.wasStaleReset, true);

  // Stale Sat from yesterday -> forced to Wed
  const yesterdayDate = resolvePlannerDayForDate('Sat', '2026-12-15', wednesdayMorning);
  assert.equal(yesterdayDate.selectedPlannerDay, 'Wed');
  assert.equal(yesterdayDate.selectedPlannerDate, '2026-12-16');
  assert.equal(yesterdayDate.wasStaleReset, true);

  // Invalid weekday even on today's date -> forced to Wed
  const invalidDay = resolvePlannerDayForDate('Funday', '2026-12-16', wednesdayMorning);
  assert.equal(invalidDay.selectedPlannerDay, 'Wed');
  assert.equal(invalidDay.selectedPlannerDate, '2026-12-16');
});

test('resolvePlannerDayForDate preserves same-day manual preview of other days (Mon-Sun) and auto-resets next day', () => {
  const wednesdayAfternoon = new Date(2026, 11, 16, 14, 30, 0); // Wed, 2026-12-16
  const thursdayAfterMidnight = new Date(2026, 11, 17, 0, 0, 2); // Thu, 2026-12-17

  // User clicks Fri on Wednesday -> stays Fri on same day
  const sameDayPreview = resolvePlannerDayForDate('Fri', '2026-12-16', wednesdayAfternoon);
  assert.equal(sameDayPreview.selectedPlannerDay, 'Fri');
  assert.equal(sameDayPreview.selectedPlannerDate, '2026-12-16');
  assert.equal(sameDayPreview.wasStaleReset, false);

  // Next calendar day (Thursday 00:00:02) -> Fri from 2026-12-16 auto-resets to Thu
  const nextDayReset = resolvePlannerDayForDate('Fri', '2026-12-16', thursdayAfterMidnight);
  assert.equal(nextDayReset.selectedPlannerDay, 'Thu');
  assert.equal(nextDayReset.selectedPlannerDate, '2026-12-17');
  assert.equal(nextDayReset.wasStaleReset, true);
});

test('getMsUntilNextLocalMidnight schedules rollover at local 00:00:01', () => {
  const tenSecBeforeMidnight = new Date(2026, 11, 15, 23, 59, 50, 0);
  assert.equal(getMsUntilNextLocalMidnight(tenSecBeforeMidnight, 1000), 11000);

  const atMidnight = new Date(2026, 11, 16, 0, 0, 0, 0);
  assert.equal(getMsUntilNextLocalMidnight(atMidnight, 1000), 24 * 60 * 60 * 1000 + 1000);

  const oneMsBeforeMidnight = new Date(2026, 11, 15, 23, 59, 59, 999);
  assert.equal(getMsUntilNextLocalMidnight(oneMsBeforeMidnight, 1000), 1001);
});

test('hasLocalDateChanged and hasRealTimeDayChanged detect local midnight rollover cleanly', () => {
  const wednesdayMorning = new Date(2026, 11, 16, 0, 0, 2);

  const dateRolled = hasLocalDateChanged('2026-12-15', wednesdayMorning);
  assert.equal(dateRolled.changed, true);
  assert.equal(dateRolled.todayKey, '2026-12-16');
  assert.equal(dateRolled.nextDay.short, 'Wed');

  const dateSame = hasLocalDateChanged('2026-12-16', wednesdayMorning);
  assert.equal(dateSame.changed, false);
  assert.equal(dateSame.todayKey, '2026-12-16');

  const rolled = hasRealTimeDayChanged('Tue', wednesdayMorning);
  assert.equal(rolled.changed, true);
  assert.equal(rolled.nextDay.short, 'Wed');
  assert.equal(rolled.nextDay.full, 'Wednesday');
});

test('resolveRealTimePlannerDay always ignores stale persisted Supabase days like Sat', () => {
  const wednesday = new Date(2026, 11, 16, 2, 30, 0);
  assert.equal(resolveRealTimePlannerDay('Sat', wednesday), 'Wed');
  assert.equal(resolveRealTimePlannerDay('Mon', wednesday), 'Wed');
  assert.equal(resolveRealTimePlannerDay('', wednesday), 'Wed');
  assert.equal(resolveRealTimePlannerDay(null, wednesday), 'Wed');

  assert.equal(getFullDayNameFromShort('Wed', wednesday), 'Wednesday');
  assert.equal(getFullDayNameFromShort('invalid', wednesday), 'Wednesday');
});

test('validatePersonalProfile succeeds without a manual selectedPlannerDay field', () => {
  const res = validatePersonalProfile({
    name: 'Suvik Sarker',
    theme: 'dark',
    illnessMode: 'none',
  });
  assert.equal(res.valid, true);
  assert.equal(res.sanitized.selectedPlannerDay, getRealTimeTodayShort());
});

test('getRealTimeGreeting maps all local 24-hour boundary hours accurately', () => {
  const cases = [
    { hour: 0, minute: 0, expected: 'Good night' },
    { hour: 4, minute: 59, expected: 'Good night' },
    { hour: 5, minute: 0, expected: 'Good morning' },
    { hour: 11, minute: 59, expected: 'Good morning' },
    { hour: 12, minute: 0, expected: 'Good afternoon' },
    { hour: 15, minute: 5, expected: 'Good afternoon' },
    { hour: 16, minute: 59, expected: 'Good afternoon' },
    { hour: 17, minute: 0, expected: 'Good evening' },
    { hour: 20, minute: 59, expected: 'Good evening' },
    { hour: 21, minute: 0, expected: 'Good night' },
    { hour: 23, minute: 59, expected: 'Good night' },
  ];

  for (const c of cases) {
    const localDate = new Date(2026, 11, 18, c.hour, c.minute, 0);
    assert.equal(
      getRealTimeGreeting(localDate),
      c.expected,
      `Expected ${c.expected} at local ${c.hour}:${String(c.minute).padStart(2, '0')}`
    );
  }
});
