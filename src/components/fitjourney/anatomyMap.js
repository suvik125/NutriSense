/**
 * NutriSense FitJourney — Interactive Male / Female / Neutral Anatomical Body Maps
 * Separate Front & Back anatomical geometry per gender using unified Black + Neon Green branding.
 * All 9 muscle groups are interactive & heat-mapped from authentic workout logs.
 */

import { resolveFitJourneyGenderVariant } from '../../utils/fitjourneyAssets.js';
import { MUSCLE_GROUPS } from '../../data/fitjourneyExercises.js';
import { escapeHtml } from '../../utils/fitjourneyEngine.js';

function getMuscleFill(intensity) {
  if (!intensity || intensity <= 0) return 'rgba(117, 214, 109, 0.14)';
  if (intensity < 0.38) return 'rgba(117, 214, 109, 0.44)';
  if (intensity < 0.72) return 'rgba(147, 229, 77, 0.74)';
  return '#B9F43A';
}

function getMuscleStroke(intensity, isSelected) {
  if (isSelected) return '#F4F7F2';
  if (!intensity || intensity <= 0) return 'rgba(167, 176, 165, 0.42)';
  return '#B9F43A';
}

function buildSilhouettePaths(variant, side) {
  const isFemale = variant === 'female';
  const isNeutral = variant === 'neutral';

  // Head & Neck + optional female ponytail outline
  const head = isFemale
    ? `
      <path d="M112 22 C126 16 135 28 129 40 C123 34 117 31 112 31 Z" fill="#18241C" stroke="rgba(167,176,165,0.45)" stroke-width="1.2"/>
      <ellipse cx="100" cy="31" rx="13" ry="15.5" fill="#152119" stroke="rgba(167,176,165,0.5)" stroke-width="1.4"/>
      <rect x="94" y="46" width="12" height="11" rx="4" fill="#152119"/>
    `
    : isNeutral
      ? `
        <circle cx="100" cy="31" r="14" fill="#152119" stroke="rgba(167,176,165,0.5)" stroke-width="1.4"/>
        <rect x="93" y="45" width="14" height="11" rx="4" fill="#152119"/>
      `
      : `
        <ellipse cx="100" cy="31" rx="14.5" ry="16.5" fill="#152119" stroke="rgba(167,176,165,0.5)" stroke-width="1.4"/>
        <rect x="91" y="47" width="18" height="12" rx="4" fill="#152119"/>
      `;

  // Body Contour Outline (Male broader V-taper vs Female athletic hourglass vs Neutral balanced)
  const bodyContour = isFemale
    ? `
      <path d="M72 64 C82 57 118 57 128 64 L138 96 L124 148 L119 156 L129 194 L125 276 L116 346 L104 346 L102 224 L98 224 L96 346 L84 346 L75 276 L71 194 L81 156 L76 148 L62 96 Z"
        fill="#111C15" stroke="rgba(167,176,165,0.35)" stroke-width="1.3"/>
      <path d="M72 66 L52 124 L46 182 L58 184 L68 128 L76 92" fill="#111C15" stroke="rgba(167,176,165,0.35)" stroke-width="1.2"/>
      <path d="M128 66 L148 124 L154 182 L142 184 L132 128 L124 92" fill="#111C15" stroke="rgba(167,176,165,0.35)" stroke-width="1.2"/>
    `
    : isNeutral
      ? `
        <path d="M68 62 C82 56 118 56 132 62 L138 100 L126 168 L128 272 L118 346 L104 346 L102 220 L98 220 L96 346 L82 346 L72 272 L74 168 L62 100 Z"
          fill="#111C15" stroke="rgba(167,176,165,0.35)" stroke-width="1.3"/>
        <path d="M68 65 L48 126 L42 184 L55 186 L66 130 L74 92" fill="#111C15" stroke="rgba(167,176,165,0.35)" stroke-width="1.2"/>
        <path d="M132 65 L152 126 L158 184 L145 186 L134 130 L126 92" fill="#111C15" stroke="rgba(167,176,165,0.35)" stroke-width="1.2"/>
      `
      : `
        <path d="M62 62 C78 55 122 55 138 62 L144 102 L127 166 L130 274 L120 346 L105 346 L102 216 L98 216 L95 346 L80 346 L70 274 L73 166 L56 102 Z"
          fill="#111C15" stroke="rgba(167,176,165,0.35)" stroke-width="1.3"/>
        <path d="M62 66 L42 126 L37 186 L52 188 L62 132 L72 96" fill="#111C15" stroke="rgba(167,176,165,0.35)" stroke-width="1.2"/>
        <path d="M138 66 L158 126 L163 186 L148 188 L138 132 L128 96" fill="#111C15" stroke="rgba(167,176,165,0.35)" stroke-width="1.2"/>
      `;

  // Muscle overlay regions per side & gender proportions
  const sx = isFemale ? 4 : isNeutral ? 2 : 0; // slight shoulder narrowing for female contour
  const wx = isFemale ? 4 : 0; // waist taper

  if (side === 'front') {
    return {
      base: head + bodyContour,
      regions: [
        {
          id: 'shoulders',
          label: 'Shoulders',
          shapes: `
            <ellipse cx="${65 + sx}" cy="76" rx="${11 - sx * 0.4}" ry="13" />
            <ellipse cx="${135 - sx}" cy="76" rx="${11 - sx * 0.4}" ry="13" />
          `,
        },
        {
          id: 'chest',
          label: 'Chest',
          shapes: `
            <path d="M${76 + sx} 72 Q100 68 ${124 - sx} 72 L${121 - sx} 102 Q100 108 ${79 + sx} 102 Z" />
          `,
        },
        {
          id: 'arms',
          label: 'Arms',
          shapes: `
            <path d="M${56 + sx} 94 L${44 + sx * 0.6} 164 L${55 + sx * 0.6} 166 L${66 + sx} 100 Z" />
            <path d="M${144 - sx} 94 L${156 - sx * 0.6} 164 L${145 - sx * 0.6} 166 L${134 - sx} 100 Z" />
          `,
        },
        {
          id: 'abs',
          label: 'Abs & Core',
          shapes: `
            <rect x="${84 + wx}" y="109" width="${32 - wx * 2}" height="56" rx="10" />
            <line x1="100" y1="112" x2="100" y2="162" stroke="#080D0A" stroke-width="1.4" stroke-opacity="0.5"/>
            <line x1="${87 + wx}" y1="127" x2="${113 - wx}" y2="127" stroke="#080D0A" stroke-width="1.2" stroke-opacity="0.45"/>
            <line x1="${87 + wx}" y1="144" x2="${113 - wx}" y2="144" stroke="#080D0A" stroke-width="1.2" stroke-opacity="0.45"/>
          `,
        },
        {
          id: 'quads',
          label: 'Quadriceps',
          shapes: `
            <path d="M${74 + (isFemale ? -2 : 0)} 184 Q86 178 96 190 L95 266 Q83 272 75 262 Z" />
            <path d="M${126 + (isFemale ? 2 : 0)} 184 Q114 178 104 190 L105 266 Q117 272 125 262 Z" />
          `,
        },
        {
          id: 'calves',
          label: 'Calves',
          shapes: `
            <ellipse cx="87" cy="306" rx="7.5" ry="26" />
            <ellipse cx="113" cy="306" rx="7.5" ry="26" />
          `,
        },
      ],
    };
  }

  // BACK VIEW
  return {
    base: head + bodyContour,
    regions: [
      {
        id: 'shoulders',
        label: 'Rear Shoulders',
        shapes: `
          <ellipse cx="${65 + sx}" cy="76" rx="${11 - sx * 0.4}" ry="13" />
          <ellipse cx="${135 - sx}" cy="76" rx="${11 - sx * 0.4}" ry="13" />
        `,
      },
      {
        id: 'back',
        label: 'Back & Lats',
        shapes: `
          <path d="M${74 + sx} 68 Q100 58 ${126 - sx} 68 L${121 - sx} 138 Q100 148 ${79 + sx} 138 Z" />
          <line x1="100" y1="68" x2="100" y2="140" stroke="#080D0A" stroke-width="1.6" stroke-opacity="0.55"/>
        `,
      },
      {
        id: 'arms',
        label: 'Triceps & Forearms',
        shapes: `
          <path d="M${56 + sx} 94 L${44 + sx * 0.6} 164 L${55 + sx * 0.6} 166 L${66 + sx} 100 Z" />
          <path d="M${144 - sx} 94 L${156 - sx * 0.6} 164 L${145 - sx * 0.6} 166 L${134 - sx} 100 Z" />
        `,
      },
      {
        id: 'glutes',
        label: 'Glutes',
        shapes: `
          <ellipse cx="${88 - (isFemale ? 2 : 0)}" cy="176" rx="${isFemale ? 15 : 13.5}" ry="${isFemale ? 20 : 18}" />
          <ellipse cx="${112 + (isFemale ? 2 : 0)}" cy="176" rx="${isFemale ? 15 : 13.5}" ry="${isFemale ? 20 : 18}" />
        `,
      },
      {
        id: 'hamstrings',
        label: 'Hamstrings',
        shapes: `
          <path d="M76 200 Q86 196 96 202 L94 266 Q84 270 76 262 Z" />
          <path d="M124 200 Q114 196 104 202 L106 266 Q116 270 124 262 Z" />
        `,
      },
      {
        id: 'calves',
        label: 'Calves',
        shapes: `
          <ellipse cx="87" cy="304" rx="8.5" ry="27" />
          <ellipse cx="113" cy="304" rx="8.5" ry="27" />
        `,
      },
    ],
  };
}

function renderSingleBodySvg({ variant, side, heatmap, selectedMuscle, interactive = true, compact = false }) {
  const { base, regions } = buildSilhouettePaths(variant, side);
  const regionMarkup = regions
    .map((reg) => {
      const stat = heatmap?.[reg.id] || { intensity: 0, levelLabel: 'Untrained', sessionsCount: 0 };
      const isSelected = interactive && selectedMuscle === reg.id;
      const fill = getMuscleFill(stat.intensity);
      const stroke = getMuscleStroke(stat.intensity, isSelected);
      return `
        <g
          ${interactive ? `data-fj-muscle="${reg.id}" role="button" tabindex="0" aria-label="${reg.label}: ${stat.levelLabel} (${stat.sessionsCount} sessions)"` : ''}
          class="${interactive ? 'fj-muscle-region' : ''} ${isSelected ? 'fj-muscle-region-selected' : ''}"
          fill="${fill}"
          stroke="${stroke}"
          stroke-width="${isSelected ? '2.2' : '1.2'}"
        >
          ${reg.shapes}
        </g>
      `;
    })
    .join('');

  return `
    <svg
      viewBox="0 0 200 364"
      class="${compact ? 'w-24 h-44' : 'w-full max-w-[190px] h-auto mx-auto'}"
      role="img"
      aria-label="${variant} anatomical ${side} body map"
    >
      ${base}
      ${regionMarkup}
    </svg>
  `;
}

export function renderAnatomyPreviewSvg(gender, heatmap) {
  const variant = resolveFitJourneyGenderVariant(gender);
  return renderSingleBodySvg({
    variant,
    side: 'front',
    heatmap,
    selectedMuscle: null,
    interactive: false,
    compact: true,
  });
}

export function renderInteractiveAnatomyPanel({ gender, heatmap, selectedMuscle = 'quads' }) {
  const variant = resolveFitJourneyGenderVariant(gender);
  const variantTitle =
    variant === 'male'
      ? 'Male Anatomical Map'
      : variant === 'female'
        ? 'Female Anatomical Map'
        : 'Neutral Anatomical Map';

  const activeMuscle = heatmap?.[selectedMuscle] || heatmap?.quads || {
    id: 'quads',
    label: 'Quadriceps',
    levelLabel: 'Untrained',
    sessionsCount: 0,
    totalSets: 0,
    lastTrainedDate: null,
    recentExercises: [],
  };

  return `
    <div class="fj-card p-5 space-y-5">
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <p class="text-xs font-semibold uppercase tracking-wider text-[#658C0A] dark:text-[#B9F43A]">
            Interactive Muscle Heatmap · ${variantTitle}
          </p>
          <h3 class="font-display text-lg font-bold mt-0.5">Front &amp; Back Muscle Engagement (Last 14 Days)</h3>
          <p class="text-xs text-[var(--fj-muted)] mt-1">
            Click any muscle group on either silhouette to inspect your real logged exercises and set volume.
          </p>
        </div>
        <!-- Color + Text Accessibility Legend -->
        <div class="flex flex-wrap items-center gap-2 text-[11px] font-medium">
          <span class="inline-flex items-center gap-1.5 px-2 py-1 rounded-md fj-surface-2">
            <span class="w-2.5 h-2.5 rounded-full" style="background: rgba(117, 214, 109, 0.18); border: 1px solid rgba(167,176,165,0.5);"></span>
            Untrained
          </span>
          <span class="inline-flex items-center gap-1.5 px-2 py-1 rounded-md fj-surface-2">
            <span class="w-2.5 h-2.5 rounded-full" style="background: rgba(117, 214, 109, 0.5);"></span>
            Light
          </span>
          <span class="inline-flex items-center gap-1.5 px-2 py-1 rounded-md fj-surface-2">
            <span class="w-2.5 h-2.5 rounded-full" style="background: rgba(147, 229, 77, 0.8);"></span>
            Moderate
          </span>
          <span class="inline-flex items-center gap-1.5 px-2 py-1 rounded-md fj-surface-2">
            <span class="w-2.5 h-2.5 rounded-full bg-[#B9F43A]"></span>
            High Focus
          </span>
        </div>
      </div>

      <div class="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <!-- Front + Back Interactive SVGs -->
        <div class="lg:col-span-7 grid grid-cols-2 gap-4">
          <div class="fj-surface-2 rounded-2xl p-4 text-center">
            <p class="text-xs font-semibold uppercase tracking-wider text-[var(--fj-muted)] mb-2">Front View</p>
            ${renderSingleBodySvg({ variant, side: 'front', heatmap, selectedMuscle, interactive: true })}
          </div>
          <div class="fj-surface-2 rounded-2xl p-4 text-center">
            <p class="text-xs font-semibold uppercase tracking-wider text-[var(--fj-muted)] mb-2">Back View</p>
            ${renderSingleBodySvg({ variant, side: 'back', heatmap, selectedMuscle, interactive: true })}
          </div>
        </div>

        <!-- Selected Muscle Inspector & Quick Selector -->
        <div class="lg:col-span-5 space-y-4">
          <div class="flex flex-wrap gap-1.5" role="group" aria-label="Muscle group quick select">
            ${MUSCLE_GROUPS.map((m) => {
              const isAct = m.id === activeMuscle.id;
              const stat = heatmap?.[m.id];
              return `
                <button
                  type="button"
                  data-fj-muscle="${m.id}"
                  class="px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors ${
                    isAct
                      ? 'bg-[#B9F43A] text-[#080D0A] border-[#B9F43A] font-semibold'
                      : 'fj-surface-2 text-[var(--fj-muted)] hover:text-[var(--fj-text)]'
                  }"
                >
                  ${m.label}${stat?.sessionsCount ? ` (${stat.sessionsCount})` : ''}
                </button>
              `;
            }).join('')}
          </div>

          <div class="fj-surface-2 rounded-2xl p-4 space-y-3">
            <div class="flex items-center justify-between gap-2">
              <div>
                <p class="text-xs text-[var(--fj-muted)]">Selected Muscle Group</p>
                <h4 class="font-display text-lg font-bold">${escapeHtml(activeMuscle.label)}</h4>
              </div>
              <span class="px-2.5 py-1 rounded-full text-xs font-semibold ${
                activeMuscle.intensity > 0
                  ? 'bg-[#B9F43A]/20 text-[#658C0A] dark:text-[#B9F43A] border border-[#B9F43A]/40'
                  : 'bg-zinc-500/15 text-[var(--fj-muted)]'
              }">
                ${escapeHtml(activeMuscle.levelLabel)}
              </span>
            </div>

            <div class="grid grid-cols-3 gap-2 text-center">
              <div class="rounded-xl bg-black/5 dark:bg-black/30 p-2.5">
                <p class="text-[11px] text-[var(--fj-muted)]">Sessions</p>
                <p class="font-mono-num text-base font-bold mt-0.5">${activeMuscle.sessionsCount}</p>
              </div>
              <div class="rounded-xl bg-black/5 dark:bg-black/30 p-2.5">
                <p class="text-[11px] text-[var(--fj-muted)]">Direct Sets</p>
                <p class="font-mono-num text-base font-bold mt-0.5">${activeMuscle.totalSets}</p>
              </div>
              <div class="rounded-xl bg-black/5 dark:bg-black/30 p-2.5">
                <p class="text-[11px] text-[var(--fj-muted)]">Last Trained</p>
                <p class="font-mono-num text-xs font-semibold mt-1">${activeMuscle.lastTrainedDate || '—'}</p>
              </div>
            </div>

            <div>
              <p class="text-xs font-semibold text-[var(--fj-muted)] uppercase tracking-wider mb-2">Recent Exercises</p>
              ${
                activeMuscle.recentExercises.length > 0
                  ? `
                    <ul class="space-y-1.5">
                      ${activeMuscle.recentExercises
                        .map(
                          (item) => `
                        <li class="flex items-center justify-between gap-2 text-xs py-1.5 px-2.5 rounded-lg bg-black/5 dark:bg-black/25">
                          <span class="font-medium truncate">${escapeHtml(item.name)}</span>
                          <span class="font-mono-num text-[11px] text-[var(--fj-muted)] shrink-0">
                            ${item.sets}×${item.reps ? `${item.reps}r` : `${item.durationSec || 30}s`} · ${item.role}
                          </span>
                        </li>
                      `
                        )
                        .join('')}
                    </ul>
                  `
                  : `
                    <p class="text-xs text-[var(--fj-muted)] py-3 text-center rounded-lg bg-black/5 dark:bg-black/20">
                      No logged sessions targeting ${escapeHtml(activeMuscle.label)} in the past 14 days. Complete a workout to illuminate this muscle group.
                    </p>
                  `
              }
            </div>
          </div>
        </div>
      </div>
    </div>
  `;
}
