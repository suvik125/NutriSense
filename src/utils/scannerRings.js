// Pure circular percentage ring math & SVG renderer for the AI Food Photo Scanner
import { formatNumber } from './nutrition.js';

/**
 * Compute safe percentage and SVG stroke metrics for a circular progress ring.
 * - Never returns NaN or Infinity even when value/target are missing, 0, or invalid.
 * - Clamps SVG fill ratio to [0, 1] while preserving true rounded percentage text (even > 100%).
 */
export function computeScannerRingMetrics({
  value = 0,
  target = 0,
  viewBoxSize = 100,
  strokeWidth = 8,
} = {}) {
  const numVal = Number(value);
  const safeValue = Number.isFinite(numVal) && numVal > 0 ? numVal : 0;

  const numTarget = Number(target);
  const hasTarget = Number.isFinite(numTarget) && numTarget > 0;
  const safeTarget = hasTarget ? numTarget : 0;

  const rawRatio = hasTarget ? safeValue / safeTarget : 0;
  const displayPercent = hasTarget ? Math.round(rawRatio * 100) : 0;
  const clampedFillRatio = Math.min(1, Math.max(0, rawRatio));

  const cx = viewBoxSize / 2;
  const cy = viewBoxSize / 2;
  const radius = Math.max(1, (viewBoxSize - strokeWidth) / 2);
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - clampedFillRatio);

  return {
    safeValue,
    safeTarget,
    hasTarget,
    displayPercent,
    clampedFillRatio,
    cx,
    cy,
    radius,
    circumference,
    dashOffset,
  };
}

/**
 * Build the 4 structured circular ring descriptors (Calories, Protein, Carbs, Fat)
 * dynamically from the scanned meal values and the user's synced daily targets.
 */
export function buildScannerNutritionRings({
  calories = 0,
  proteinG = 0,
  carbsG = 0,
  fatG = 0,
  targets = {},
} = {}) {
  const targetCalories = Number(targets?.targetCalories ?? targets?.calories ?? 0);
  const targetProtein = Number(targets?.proteinG ?? 0);
  const targetCarbs = Number(targets?.carbsG ?? 0);
  const targetFat = Number(targets?.fatG ?? 0);

  const calMetrics = computeScannerRingMetrics({
    value: calories,
    target: targetCalories,
    viewBoxSize: 120,
    strokeWidth: 9,
  });
  const proteinMetrics = computeScannerRingMetrics({
    value: proteinG,
    target: targetProtein,
    viewBoxSize: 100,
    strokeWidth: 8,
  });
  const carbsMetrics = computeScannerRingMetrics({
    value: carbsG,
    target: targetCarbs,
    viewBoxSize: 100,
    strokeWidth: 8,
  });
  const fatMetrics = computeScannerRingMetrics({
    value: fatG,
    target: targetFat,
    viewBoxSize: 100,
    strokeWidth: 8,
  });

  const caloriesRing = {
    id: 'calories',
    label: 'Calories',
    formattedValue: `${formatNumber(Math.round(calMetrics.safeValue))} kcal`,
    targetHint: calMetrics.hasTarget ? `of ${formatNumber(Math.round(calMetrics.safeTarget))} kcal` : '',
    accentHex: '#B8FF2C',
    accentLightHex: '#658C0A',
    trackClass: 'stroke-[#658C0A]/15 dark:stroke-[#B8FF2C]/15',
    viewBoxSize: 120,
    strokeWidth: 9,
    featured: true,
    ...calMetrics,
  };

  const macroRings = [
    {
      id: 'protein',
      label: 'Protein',
      formattedValue: `${Math.round(proteinMetrics.safeValue)}g`,
      targetHint: proteinMetrics.hasTarget ? `of ${Math.round(proteinMetrics.safeTarget)}g` : '',
      accentHex: '#22C55E',
      trackClass: 'stroke-emerald-500/18 dark:stroke-emerald-400/16',
      viewBoxSize: 100,
      strokeWidth: 8,
      featured: false,
      ...proteinMetrics,
    },
    {
      id: 'carbs',
      label: 'Carbs',
      formattedValue: `${Math.round(carbsMetrics.safeValue)}g`,
      targetHint: carbsMetrics.hasTarget ? `of ${Math.round(carbsMetrics.safeTarget)}g` : '',
      accentHex: '#38BDF8',
      trackClass: 'stroke-sky-500/18 dark:stroke-sky-400/16',
      viewBoxSize: 100,
      strokeWidth: 8,
      featured: false,
      ...carbsMetrics,
    },
    {
      id: 'fat',
      label: 'Fat',
      formattedValue: `${Math.round(fatMetrics.safeValue)}g`,
      targetHint: fatMetrics.hasTarget ? `of ${Math.round(fatMetrics.safeTarget)}g` : '',
      accentHex: '#F59E0B',
      trackClass: 'stroke-amber-500/18 dark:stroke-amber-400/16',
      viewBoxSize: 100,
      strokeWidth: 8,
      featured: false,
      ...fatMetrics,
    },
  ];

  return { caloriesRing, macroRings };
}

/**
 * Render a single circular progress ring with:
 * - INSIDE ring: bold percentage above clean metric name (Calories / Protein / Carbs / Fat)
 * - BELOW ring: bold exact amount + subtle daily target hint
 */
export function renderScannerRingGaugeHTML(ring) {
  const isFeatured = Boolean(ring.featured);
  const sizeClasses = isFeatured
    ? 'w-[114px] h-[114px] sm:w-[120px] sm:h-[120px]'
    : 'w-[78px] h-[78px] sm:w-[90px] sm:h-[90px] lg:w-[82px] lg:h-[82px] 2xl:w-[94px] 2xl:h-[94px]';
  const pctTextClasses = isFeatured
    ? 'text-2xl sm:text-[26px]'
    : 'text-base sm:text-lg 2xl:text-xl';
  const labelTextClasses = isFeatured
    ? 'text-xs mt-1'
    : 'text-[10.5px] sm:text-xs mt-0.5';
  const amountClasses = isFeatured
    ? 'text-xl sm:text-2xl font-display font-bold tabular-nums text-zinc-950 dark:text-[#B8FF2C]'
    : 'text-base sm:text-lg font-mono-num font-bold tabular-nums text-zinc-950 dark:text-white';

  // Ensure a tiny visible dot isn't rendered at exact 0%
  const strokeOpacity = ring.clampedFillRatio > 0 ? '1' : '0';

  return `
    <div
      class="flex flex-col items-center text-center"
      data-scanner-ring="${ring.id}"
      data-ring-percent="${ring.displayPercent}"
    >
      <div class="relative inline-flex items-center justify-center ${sizeClasses} shrink-0">
        <svg
          viewBox="0 0 ${ring.viewBoxSize} ${ring.viewBoxSize}"
          class="w-full h-full -rotate-90 overflow-visible"
          role="img"
          aria-label="${ring.label}: ${ring.displayPercent}% of daily target (${ring.formattedValue})"
        >
          <circle
            cx="${ring.cx}"
            cy="${ring.cy}"
            r="${ring.radius}"
            fill="none"
            stroke-width="${ring.strokeWidth}"
            class="${ring.trackClass}"
          />
          <circle
            cx="${ring.cx}"
            cy="${ring.cy}"
            r="${ring.radius}"
            fill="none"
            stroke="${ring.accentHex}"
            stroke-width="${ring.strokeWidth}"
            stroke-linecap="round"
            stroke-dasharray="${ring.circumference.toFixed(2)}"
            stroke-dashoffset="${ring.dashOffset.toFixed(2)}"
            stroke-opacity="${strokeOpacity}"
            style="transition: stroke-dashoffset 520ms cubic-bezier(0.22, 1, 0.36, 1), stroke-opacity 200ms ease;"
          />
        </svg>
        <div
          data-ring-inside="${ring.id}"
          class="absolute inset-0 flex flex-col items-center justify-center px-1.5 pointer-events-none select-none"
        >
          <span class="font-display font-bold tabular-nums leading-none text-zinc-950 dark:text-white ${pctTextClasses}">
            ${ring.displayPercent}%
          </span>
          <span class="font-semibold leading-tight text-zinc-600 dark:text-zinc-300 ${labelTextClasses}">
            ${ring.label}
          </span>
        </div>
      </div>

      <div data-ring-below="${ring.id}" class="mt-2 sm:mt-2.5 flex flex-col items-center leading-tight">
        <span class="${amountClasses}">${ring.formattedValue}</span>
        ${
          ring.targetHint
            ? `<span class="mt-0.5 text-[10.5px] sm:text-[11px] font-medium tabular-nums text-zinc-500 dark:text-zinc-400">
                ${isFeatured ? `approx. · ${ring.targetHint}` : ring.targetHint}
              </span>`
            : isFeatured
              ? `<span class="mt-0.5 text-[11px] font-medium text-zinc-500 dark:text-zinc-400">approx.</span>`
              : ''
        }
      </div>
    </div>
  `;
}
