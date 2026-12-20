/**
 * NutriSense Real-Time Local Day Single Source of Truth
 * Always uses the user's local device clock (Date#getDay(), getFullYear(), getMonth(), getDate()),
 * NEVER UTC / toISOString() day math, so UTC+6 (Bangladesh) midnight-to-6AM
 * always shows today's true local weekday and local YYYY-MM-DD key.
 */

export const LOCAL_WEEKDAYS = Object.freeze([
  Object.freeze({ index: 0, short: 'Sun', full: 'Sunday' }),
  Object.freeze({ index: 1, short: 'Mon', full: 'Monday' }),
  Object.freeze({ index: 2, short: 'Tue', full: 'Tuesday' }),
  Object.freeze({ index: 3, short: 'Wed', full: 'Wednesday' }),
  Object.freeze({ index: 4, short: 'Thu', full: 'Thursday' }),
  Object.freeze({ index: 5, short: 'Fri', full: 'Friday' }),
  Object.freeze({ index: 6, short: 'Sat', full: 'Saturday' }),
]);

const VALID_SHORT_DAYS = new Set(LOCAL_WEEKDAYS.map((d) => d.short));

function toSafeDate(date) {
  return date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date();
}

/**
 * Returns the local device weekday strictly via Date#getDay().
 * 0 -> Sun/Sunday ... 6 -> Sat/Saturday.
 */
export function getRealTimeDay(date = new Date()) {
  const safeDate = toSafeDate(date);
  const idx = safeDate.getDay();
  return LOCAL_WEEKDAYS[idx] || LOCAL_WEEKDAYS[1];
}

/**
 * Returns today's real-time local weekday short name ('Sun' | 'Mon' | 'Tue' | 'Wed' | 'Thu' | 'Fri' | 'Sat').
 */
export function getRealTimeTodayShort(date = new Date()) {
  return getRealTimeDay(date).short;
}

/**
 * Returns today's real-time local weekday full name ('Sunday' | ... | 'Saturday').
 */
export function getRealTimeTodayFull(date = new Date()) {
  return getRealTimeDay(date).full;
}

/**
 * Returns local calendar date key 'YYYY-MM-DD' using local getFullYear / getMonth / getDate.
 * NEVER uses toISOString() so UTC+6 midnight-to-6AM never shifts back to yesterday.
 */
export function getLocalDateKey(date = new Date()) {
  const safeDate = toSafeDate(date);
  const yr = safeDate.getFullYear();
  const mo = String(safeDate.getMonth() + 1).padStart(2, '0');
  const dy = String(safeDate.getDate()).padStart(2, '0');
  return `${yr}-${mo}-${dy}`;
}

/**
 * Maps a short weekday ('Mon'..'Sun') to its full name, defaulting to today's real-time local day.
 */
export function getFullDayNameFromShort(shortDay, fallbackDate = new Date()) {
  const match = LOCAL_WEEKDAYS.find((d) => d.short === shortDay);
  return match ? match.full : getRealTimeTodayFull(fallbackDate);
}

/**
 * Resolves the active planner day for the current local calendar date:
 * - If persistedDateKey strictly matches today's local YYYY-MM-DD AND persistedDay is valid,
 *   keeps the user's same-day preview choice (e.g., clicking 'Fri' during Wednesday's session).
 * - Otherwise (missing date key, previous day's date key, or invalid day), ALWAYS ignores
 *   any stale persisted day (like 'Sat') and resets to today's real-time weekday and date key.
 */
export function resolvePlannerDayForDate(persistedDay, persistedDateKey, now = new Date()) {
  const todayKey = getLocalDateKey(now);
  const todayShort = getRealTimeTodayShort(now);
  if (
    typeof persistedDateKey === 'string' &&
    persistedDateKey === todayKey &&
    VALID_SHORT_DAYS.has(persistedDay)
  ) {
    return {
      selectedPlannerDay: persistedDay,
      selectedPlannerDate: todayKey,
      wasStaleReset: false,
    };
  }
  return {
    selectedPlannerDay: todayShort,
    selectedPlannerDate: todayKey,
    wasStaleReset: Boolean(persistedDay && persistedDay !== todayShort),
  };
}

/**
 * Always ignores any stale persisted selected_planner_day (e.g. 'Sat' from Supabase user_profiles)
 * and resolves strictly to the current local real-time weekday short name.
 */
export function resolveRealTimePlannerDay(_persistedStaleDay, now = new Date()) {
  return getRealTimeTodayShort(now);
}

/**
 * Computes milliseconds from `now` until the next local midnight + bufferMs (default 00:00:01 local).
 */
export function getMsUntilNextLocalMidnight(now = new Date(), bufferMs = 1000) {
  const safeNow = toSafeDate(now);
  const nextMidnight = new Date(
    safeNow.getFullYear(),
    safeNow.getMonth(),
    safeNow.getDate() + 1,
    0,
    0,
    0,
    0
  );
  const safeBuffer = Number.isFinite(Number(bufferMs)) ? Math.max(0, Number(bufferMs)) : 1000;
  return Math.max(1000, nextMidnight.getTime() - safeNow.getTime() + safeBuffer);
}

/**
 * Detects whether a tracked weekday short name differs from the real-time local weekday.
 */
export function hasRealTimeDayChanged(currentDayShort, now = new Date()) {
  const nextDay = getRealTimeDay(now);
  return {
    changed: currentDayShort !== nextDay.short,
    nextDay,
  };
}

/**
 * Detects whether the local calendar date key (YYYY-MM-DD) has rolled over since lastKnownLocalDate.
 */
export function hasLocalDateChanged(lastKnownLocalDate, now = new Date()) {
  const todayKey = getLocalDateKey(now);
  const nextDay = getRealTimeDay(now);
  return {
    changed: !lastKnownLocalDate || lastKnownLocalDate !== todayKey,
    todayKey,
    nextDay,
  };
}

/**
 * Returns a live, timezone-aware greeting strictly from the user's local device clock (Date#getHours()).
 * NEVER uses getUTCHours() or hardcoded greetings.
 * - 05:00 – 11:59 -> 'Good morning'
 * - 12:00 – 16:59 -> 'Good afternoon'
 * - 17:00 – 20:59 -> 'Good evening'
 * - 21:00 – 04:59 -> 'Good night'
 */
export function getRealTimeGreeting(date = new Date()) {
  const safeDate = toSafeDate(date);
  const hour = safeDate.getHours();
  if (hour >= 5 && hour < 12) return 'Good morning';
  if (hour >= 12 && hour < 17) return 'Good afternoon';
  if (hour >= 17 && hour < 21) return 'Good evening';
  return 'Good night';
}

export const DEFAULT_APP_TIMEZONE = 'Asia/Dhaka';

function sanitizeTimeZone(timeZone = DEFAULT_APP_TIMEZONE) {
  const candidate = String(timeZone || DEFAULT_APP_TIMEZONE).trim() || DEFAULT_APP_TIMEZONE;
  try {
    Intl.DateTimeFormat('en-US', { timeZone: candidate });
    return candidate;
  } catch {
    return DEFAULT_APP_TIMEZONE;
  }
}

/**
 * Timezone-explicit YYYY-MM-DD formatter for Vercel Serverless (UTC host -> Asia/Dhaka user calendar).
 */
export function getDateISOInTimeZone(date = new Date(), timeZone = DEFAULT_APP_TIMEZONE) {
  const safeDate = toSafeDate(date);
  const tz = sanitizeTimeZone(timeZone);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(safeDate);
  const yr = parts.find((p) => p.type === 'year')?.value || '2026';
  const mo = parts.find((p) => p.type === 'month')?.value || '01';
  const dy = parts.find((p) => p.type === 'day')?.value || '01';
  return `${yr}-${mo}-${dy}`;
}

/**
 * Returns YYYY-MM-DD offset by `daysAgo` (e.g. 6 for 7-day inclusive window) in the target IANA timezone.
 */
export function getOffsetDateISOInTimeZone(
  daysAgo = 0,
  timeZone = DEFAULT_APP_TIMEZONE,
  baseDate = new Date()
) {
  const todayISO = getDateISOInTimeZone(baseDate, timeZone);
  const [y, m, d] = todayISO.split('-').map(Number);
  const utcAnchor = new Date(Date.UTC(y, m - 1, d - (Number(daysAgo) || 0), 12, 0, 0));
  return utcAnchor.toISOString().slice(0, 10);
}

/**
 * Returns short weekday ('Mon'..'Sun') in the target IANA timezone.
 */
export function getWeekdayShortInTimeZone(date = new Date(), timeZone = DEFAULT_APP_TIMEZONE) {
  const safeDate = toSafeDate(date);
  const tz = sanitizeTimeZone(timeZone);
  const raw = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    weekday: 'short',
  }).format(safeDate);
  return VALID_SHORT_DAYS.has(raw) ? raw : 'Mon';
}

/**
 * Returns formatted local time label (e.g. "01:15 PM") in the target IANA timezone.
 */
export function getTimeLabelInTimeZone(date = new Date(), timeZone = DEFAULT_APP_TIMEZONE) {
  const safeDate = toSafeDate(date);
  const tz = sanitizeTimeZone(timeZone);
  return new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(safeDate);
}

