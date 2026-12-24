// src/utils/mealDateUtils.js
// Pure date-aware formatting, validation, and grouping helpers for NutriSense meal logging.

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * Returns local calendar date as YYYY-MM-DD (never UTC-shifted, never hardcoded).
 */
export function getRealTodayISO(now = new Date()) {
  const d = now instanceof Date && !Number.isNaN(now.getTime()) ? now : new Date();
  const yr = d.getFullYear();
  const mo = String(d.getMonth() + 1).padStart(2, '0');
  const dy = String(d.getDate()).padStart(2, '0');
  return `${yr}-${mo}-${dy}`;
}

/**
 * Offsets a Date by deltaDays (negative for past, positive for future) and returns local YYYY-MM-DD.
 */
export function getShiftedDateISO(deltaDays = 0, now = new Date()) {
  const base = now instanceof Date && !Number.isNaN(now.getTime()) ? now : new Date();
  const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + Number(deltaDays || 0));
  return getRealTodayISO(d);
}

/**
 * Strictly validates that a string is a real YYYY-MM-DD calendar date.
 */
export function isValidDateISO(iso) {
  if (typeof iso !== 'string') return false;
  const m = iso.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return false;
  const yr = Number(m[1]);
  const mo = Number(m[2]);
  const dy = Number(m[3]);
  if (mo < 1 || mo > 12 || dy < 1 || dy > 31) return false;
  const check = new Date(yr, mo - 1, dy);
  return (
    check.getFullYear() === yr &&
    check.getMonth() === mo - 1 &&
    check.getDate() === dy
  );
}

/**
 * Parses a valid YYYY-MM-DD into a local midnight Date object, or null if invalid.
 */
export function parseLocalDateISO(iso) {
  if (!isValidDateISO(iso)) return null;
  const [yr, mo, dy] = iso.trim().split('-').map(Number);
  return new Date(yr, mo - 1, dy);
}

/**
 * Returns a guaranteed valid YYYY-MM-DD date string, defaulting to local today.
 */
export function normalizeLogDateISO(iso, now = new Date()) {
  return isValidDateISO(iso) ? iso.trim() : getRealTodayISO(now);
}

/**
 * Checks whether the supplied YYYY-MM-DD matches the user's current local date.
 */
export function isTodayDateISO(iso, now = new Date()) {
  return normalizeLogDateISO(iso, now) === getRealTodayISO(now);
}

/**
 * Compact button label for the unified Date button (e.g. "24 Dec", "20 Dec").
 */
export function formatShortDateLabel(iso, now = new Date()) {
  const safeISO = normalizeLogDateISO(iso, now);
  const d = parseLocalDateISO(safeISO);
  if (!d) return 'Today';
  return `${d.getDate()} ${SHORT_MONTHS[d.getMonth()]}`;
}

/**
 * Friendly full date label (e.g. "Dec 20, 2026").
 */
export function formatReadableDate(iso, now = new Date()) {
  const safeISO = normalizeLogDateISO(iso, now);
  const d = parseLocalDateISO(safeISO);
  if (!d) return safeISO;
  return `${SHORT_MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
}

/**
 * Clean group heading for My Foods -> Food Log History supporting past, present, and future dates.
 */
export function formatHistoryDateGroup(iso, now = new Date()) {
  const safeISO = normalizeLogDateISO(iso, now);
  const todayISO = getRealTodayISO(now);
  const yesterdayISO = getShiftedDateISO(-1, now);
  const tomorrowISO = getShiftedDateISO(1, now);

  if (safeISO === todayISO) return 'Today';
  if (safeISO === yesterdayISO) return 'Yesterday';
  if (safeISO === tomorrowISO) return `Tomorrow · ${formatReadableDate(safeISO, now)}`;
  if (safeISO > todayISO) return `Upcoming · ${formatReadableDate(safeISO, now)}`;
  return formatReadableDate(safeISO, now);
}

/**
 * Consistent date-aware toast confirmation when logging any meal.
 */
export function formatLoggedToast({ name, mealType = 'Lunch', dateISO, now = new Date() } = {}) {
  const safeDate = normalizeLogDateISO(dateISO, now);
  const dateLabel = formatShortDateLabel(safeDate, now);
  const slotLabel = String(mealType || 'Meal').trim();
  const mealName = String(name || 'Meal').trim();
  return `Logged ${mealName} to ${dateLabel} · ${slotLabel}`;
}
