/**
 * NutriSense FitJourney — Modular Sub-Section Renderers
 * Cleanly separates Overview, My Plan, Workouts Library, Progress, Body Stats,
 * Recovery, History, and Fitness Profile + n8n Automation sections.
 */

import {
  EQUIPMENT_OPTIONS,
  EXERCISE_LIBRARY,
  MUSCLE_GROUPS,
  getExerciseById,
} from '../../data/fitjourneyExercises.js';
import {
  FIT_DAYS,
  computeBmi,
  escapeHtml,
} from '../../utils/fitjourneyEngine.js';
import { getFitJourneyAssets, resolveExerciseMedia } from '../../utils/fitjourneyAssets.js';
import { getExerciseMediaMap } from '../../services/fitjourneyMedia.js';
import {
  renderAnatomyPreviewSvg,
  renderInteractiveAnatomyPanel,
} from './anatomyMap.js';
import { getTodayISO, summarizeDailyLogs } from '../../utils/nutrition.js';
import { getLocalDateKey, getRealTimeTodayShort } from '../../utils/dateTime.js';
import { renderUserAvatar } from '../../utils/avatar.js';

function renderMiniSparkline(values = []) {
  const pts = values.length > 1 ? values : [0, 0, 0, 0, 0];
  const max = Math.max(10, ...pts);
  const w = 84;
  const h = 28;
  const step = w / Math.max(1, pts.length - 1);
  const coords = pts.map((v, i) => `${(i * step).toFixed(1)},${(h - 3 - (v / max) * (h - 6)).toFixed(1)}`).join(' ');
  return `
    <svg viewBox="0 0 ${w} ${h}" class="w-16 lg:w-20 h-7 shrink-0" aria-hidden="true">
      <polyline fill="none" stroke="#B9F43A" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" points="${coords}" />
    </svg>
  `;
}

function renderProgressChartSvg(series = []) {
  if (!series.length || series.every((s) => s.value === 0 && s.minutes === 0)) {
    return `
      <div class="h-48 rounded-2xl fj-surface-2 flex flex-col items-center justify-center text-center p-5">
        <p class="text-sm font-semibold">No workout sessions logged in this range yet</p>
        <p class="text-xs text-[var(--fj-muted)] mt-1 max-w-xs">
          Complete today's workout or log a session to plot your real adherence and active-minute curve.
        </p>
      </div>
    `;
  }

  const w = 560;
  const h = 205;
  const padL = 36;
  const padR = 18;
  const padT = 18;
  const padB = 28;
  const innerW = w - padL - padR;
  const innerH = h - padT - padB;
  const step = innerW / Math.max(1, series.length - 1);

  const coords = series.map((pt, i) => {
    const x = padL + i * step;
    const y = padT + innerH - (Math.min(100, Math.max(0, pt.value)) / 100) * innerH;
    return { x, y, ...pt };
  });

  const linePoints = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
  const areaPoints = `${coords[0].x.toFixed(1)},${(padT + innerH).toFixed(1)} ${linePoints} ${coords[coords.length - 1].x.toFixed(1)},${(padT + innerH).toFixed(1)}`;

  return `
    <svg viewBox="0 0 ${w} ${h}" class="w-full h-52" role="img" aria-label="Fitness progress chart">
      <defs>
        <linearGradient id="fj-chart-fill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#B9F43A" stop-opacity="0.34"/>
          <stop offset="100%" stop-color="#B9F43A" stop-opacity="0.02"/>
        </linearGradient>
      </defs>
      ${[0, 25, 50, 75, 100]
        .map((pct) => {
          const y = padT + innerH - (pct / 100) * innerH;
          return `
            <line x1="${padL}" y1="${y}" x2="${w - padR}" y2="${y}" stroke="currentColor" stroke-opacity="0.1" stroke-dasharray="3 4"/>
            <text x="${padL - 6}" y="${y + 3}" text-anchor="end" font-size="9" fill="currentColor" fill-opacity="0.55" class="font-mono-num">${pct}%</text>
          `;
        })
        .join('')}
      <polygon points="${areaPoints}" fill="url(#fj-chart-fill)"/>
      <polyline points="${linePoints}" fill="none" stroke="#B9F43A" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>
      ${coords
        .map(
          (c) => `
          <circle cx="${c.x}" cy="${c.y}" r="4.2" fill="#080D0A" stroke="#B9F43A" stroke-width="2.2">
            <title>${escapeHtml(c.label)}: ${c.value}% (${c.minutes} min · ${c.calories} est. kcal)</title>
          </circle>
          <text x="${c.x}" y="${h - 8}" text-anchor="middle" font-size="9.5" fill="currentColor" fill-opacity="0.65">${escapeHtml(c.label)}</text>
        `
        )
        .join('')}
    </svg>
  `;
}

export function renderOverviewSection({ state, fj, metrics, heatmap, timeframe }) {
  const bio = state.profile.biometrics;
  const assets = getFitJourneyAssets(bio.gender);
  const todayISO = getLocalDateKey();
  const todayShort = getRealTimeTodayShort();
  const todayPlan =
    fj.activeProgram?.days?.find((d) => d.dayName === todayShort) ||
    fj.activeProgram?.days?.[0] ||
    null;

  const todayCheckedMap = fj.dailyChecklists?.[todayISO] || {};
  const todayExercises = todayPlan?.exercises || [];
  const checkedCount = todayExercises.filter((e) => todayCheckedMap[e.planExerciseId]).length;

  const nutritionToday = summarizeDailyLogs(state.foodLogs, todayISO);
  const bmiData = computeBmi(
    metrics.latestMeasurement?.weightKg ?? bio.weightKg,
    bio.heightCm
  );

  const completionPct = Math.max(0, Math.min(100, Math.round(metrics.completionRate || 0)));
  const heroRingRadius = 46;
  const heroRingCirc = 2 * Math.PI * heroRingRadius;
  const heroRingOffset = heroRingCirc * (1 - completionPct / 100);
  const progressStatusLabel =
    completionPct >= 100
      ? 'Weekly Goal Complete'
      : metrics.currentStreak > 0
        ? `${metrics.currentStreak}-day streak`
        : metrics.totalWorkouts > 0
          ? `${metrics.totalWorkouts} session${metrics.totalWorkouts === 1 ? '' : 's'} logged`
          : 'Ready for Day 1';

  const hoursPart = Math.floor(metrics.thisWeekActiveMinutes / 60);
  const minsPart = metrics.thisWeekActiveMinutes % 60;

  const sparkValues = metrics.chartSeries.map((c) => c.minutes || c.value || 0);
  const pendingProposal = (fj.planProposals || []).find((p) => p.status === 'pending');

  return `
    <div class="space-y-5">
      <!-- Hero Banner matching FitJourney dark green + neon aesthetic -->
      <section class="fj-hero-banner rounded-3xl p-5 sm:p-6 overflow-hidden relative">
        <div class="grid grid-cols-1 md:grid-cols-12 gap-5 items-center">
          <div class="md:col-span-7 space-y-2.5 z-10 min-w-0">
            <div class="inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-[#B9F43A]/15 border border-[#B9F43A]/35 text-[#B9F43A] text-[11px] font-semibold">
              <span>${assets.genderLabel}</span>
              <span aria-hidden="true">·</span>
              <span>${escapeHtml(fj.activeProgram?.name || 'Personalized Program')}</span>
            </div>
            <h1 class="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-[#F4F7F2]">
              NutriSense <span class="text-[#B9F43A]">FitJourney</span>
            </h1>
            <p class="text-sm font-medium text-[#A7B0A5]">Plan. Move. Track. Grow.</p>
            <p class="text-xs italic text-[#75D66D]">"Small Steps... Big Changes!"</p>
            <div class="pt-1 flex flex-wrap items-center gap-2.5">
              ${
                todayPlan && !todayPlan.isRestDay
                  ? `<button type="button" data-fj-start-live="${todayPlan.dayName}" class="px-4 py-2.5 rounded-xl text-xs fj-cta-btn">Start Today's Workout →</button>`
                  : `<button type="button" data-fj-tab="plan" class="px-4 py-2.5 rounded-xl text-xs fj-cta-btn">View Weekly Plan →</button>`
              }
              <button type="button" data-fj-tab="bodystats" class="px-3.5 py-2.5 rounded-xl text-xs font-semibold bg-[#1A251D] hover:bg-[#233328] text-[#F4F7F2] border border-[#75D66D]/25">
                Interactive Body Map
              </button>
            </div>
          </div>

          <!-- Highlighted Your Progress Glassmorphic Widget -->
          <div class="md:col-span-5 z-10 min-w-0">
            <div
              class="fj-hero-progress-glass rounded-2xl p-4 sm:p-5 flex items-center justify-between gap-4"
              aria-label="Your Progress summary"
            >
              <div class="min-w-0 space-y-1.5">
                <h2 class="font-display text-base sm:text-lg font-extrabold tracking-tight text-[#F4F7F2]">
                  Your Progress
                </h2>
                <p class="text-sm font-semibold text-[#B9F43A]">
                  ${escapeHtml(progressStatusLabel)}
                </p>
                <p class="text-xs text-[#A7B0A5] font-mono-num whitespace-nowrap">
                  ${metrics.workoutsCompletedThisWeek}/${metrics.plannedWorkoutsThisWeek || 0} wk
                  <span aria-hidden="true">·</span>
                  ${metrics.totalWorkouts} total
                </p>
              </div>

              <div class="relative w-24 h-24 sm:w-28 sm:h-28 shrink-0 flex items-center justify-center">
                <div
                  class="absolute inset-2 rounded-full pointer-events-none fj-hero-ring-halo"
                  aria-hidden="true"
                ></div>
                <svg
                  class="w-full h-full -rotate-90"
                  viewBox="0 0 120 120"
                  role="img"
                  aria-label="Weekly completion ${completionPct} percent"
                >
                  <circle
                    cx="60"
                    cy="60"
                    r="${heroRingRadius}"
                    fill="none"
                    stroke="#B9F43A"
                    stroke-opacity="0.28"
                    stroke-width="9"
                    class="fj-ring-glow"
                  />
                  <circle
                    cx="60"
                    cy="60"
                    r="${heroRingRadius}"
                    fill="none"
                    stroke="#B9F43A"
                    stroke-opacity="${completionPct > 0 ? '1' : '0'}"
                    stroke-width="9"
                    stroke-linecap="round"
                    stroke-dasharray="${heroRingCirc.toFixed(2)}"
                    stroke-dashoffset="${heroRingOffset.toFixed(2)}"
                    class="fj-hero-ring-glow transition-all duration-300"
                  />
                </svg>
                <div class="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none">
                  <span class="font-mono-num text-xl sm:text-2xl font-extrabold leading-none text-[#F4F7F2] tracking-tight">
                    ${completionPct}%
                  </span>
                  <span class="text-[10px] font-medium text-[#A7B0A5] mt-1">
                    Weekly
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      ${
        pendingProposal
          ? `
            <div class="fj-card-glow p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <p class="text-xs font-bold text-[#658C0A] dark:text-[#B9F43A]">Adaptive Weekly Proposal Ready</p>
                <p class="text-sm font-semibold mt-0.5">${escapeHtml(pendingProposal.title)}</p>
                <p class="text-xs text-[var(--fj-muted)] mt-0.5">${escapeHtml(pendingProposal.rationale)}</p>
              </div>
              <button type="button" data-fj-tab="plan" class="px-3.5 py-2 rounded-xl text-xs fj-cta-btn shrink-0">
                Review Proposal
              </button>
            </div>
          `
          : ''
      }

      <!-- 3 Balanced KPI Stat Cards -->
      <section class="grid grid-cols-1 sm:grid-cols-3 gap-4" aria-label="FitJourney weekly KPIs">
        <!-- KPI 1 -->
        <div class="fj-card p-4 flex flex-col justify-between gap-3 min-w-0">
          <div class="flex items-center justify-between gap-2">
            <p class="text-xs font-semibold text-[var(--fj-muted)] truncate">This Week · Workouts</p>
            <span class="text-xs font-mono-num font-bold text-[#658C0A] dark:text-[#B9F43A] shrink-0">${completionPct}%</span>
          </div>
          <div>
            <p class="font-mono-num text-2xl font-bold">
              ${metrics.workoutsCompletedThisWeek} <span class="text-base font-normal text-[var(--fj-muted)]">/ ${metrics.plannedWorkoutsThisWeek || 0}</span>
            </p>
            <div class="mt-2 h-2 rounded-full bg-zinc-200 dark:bg-[#1A251D] overflow-hidden">
              <div class="h-full rounded-full bg-[#B9F43A] transition-all" style="width: ${completionPct}%"></div>
            </div>
          </div>
        </div>

        <!-- KPI 2 -->
        <div class="fj-card p-4 flex flex-col justify-between gap-2 min-w-0">
          <p class="text-xs font-semibold text-[var(--fj-muted)]">Total Workout Time</p>
          <div class="flex items-end justify-between gap-2">
            <div class="min-w-0">
              <p class="font-mono-num text-2xl font-bold whitespace-nowrap">${metrics.thisWeekActiveMinutes} <span class="text-sm font-normal text-[var(--fj-muted)]">min</span></p>
              <p class="text-[11px] font-mono-num text-[var(--fj-muted)] mt-0.5 whitespace-nowrap">≈ ${hoursPart}h ${minsPart}m wk</p>
            </div>
            ${renderMiniSparkline(sparkValues)}
          </div>
        </div>

        <!-- KPI 3 -->
        <div class="fj-card p-4 flex flex-col justify-between gap-2 min-w-0">
          <div class="flex items-center justify-between gap-1">
            <p class="text-xs font-semibold text-[var(--fj-muted)] truncate">Calories Burned (Est.)</p>
            <span class="text-[10px] font-mono-num text-[var(--fj-muted)] shrink-0">MET</span>
          </div>
          <div class="flex items-end justify-between gap-2">
            <div class="min-w-0">
              <p class="font-mono-num text-2xl font-bold whitespace-nowrap">${metrics.thisWeekCaloriesBurned} <span class="text-sm font-normal text-[var(--fj-muted)]">kcal</span></p>
              <p class="text-[11px] text-[var(--fj-muted)] mt-0.5 whitespace-nowrap">Total: <span class="font-mono-num">${metrics.estimatedCaloriesBurned}</span> est.</p>
            </div>
            ${renderMiniSparkline(metrics.chartSeries.map((c) => c.calories || 0))}
          </div>
        </div>
      </section>

      <!-- Main 2-Column Row: Today's Weekly Workout Plan + Fitness Progress Chart -->
      <section class="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <!-- Left: Weekly Workout Plan Card -->
        <div class="lg:col-span-7 fj-card p-5 space-y-4">
          <div class="flex items-center justify-between gap-2">
            <h2 class="font-display text-lg font-bold">Your Weekly Workout Plan</h2>
            <button type="button" data-fj-tab="plan" class="text-xs font-semibold text-[#658C0A] dark:text-[#B9F43A] hover:underline">
              View Full Plan →
            </button>
          </div>

          ${
            todayPlan
              ? `
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <div class="flex items-center gap-2">
                    <span class="px-2.5 py-1 rounded-lg bg-[#B9F43A] text-[#080D0A] text-xs font-bold">
                      Day ${todayPlan.dayNumber} · ${todayPlan.dayName}
                    </span>
                    <span class="text-xs text-[var(--fj-muted)] font-mono-num">
                      ${todayPlan.estimatedMinutes} min · ${todayExercises.length} Exercises
                    </span>
                  </div>
                  <span class="text-xs font-mono-num font-semibold text-[#658C0A] dark:text-[#75D66D]">
                    ${checkedCount} / ${todayExercises.length} Completed
                  </span>
                </div>

                <div>
                  <h3 class="font-display text-xl font-bold">${escapeHtml(todayPlan.title)}</h3>
                  <p class="text-xs text-[var(--fj-muted)] mt-0.5">
                    Estimated burn: <span class="font-mono-num">${todayPlan.estimatedCalories} kcal</span> (MET formula) · Focus: ${escapeHtml(todayPlan.focus)}
                  </p>
                </div>

                ${
                  todayExercises.length > 0
                    ? `
                      <div class="space-y-2">
                        ${todayExercises
                          .map((ex) => {
                            const checked = Boolean(todayCheckedMap[ex.planExerciseId]);
                            const exMedia = resolveExerciseMedia(ex, bio.gender, getExerciseMediaMap());
                            return `
                              <div class="flex items-center justify-between gap-3 p-2.5 rounded-xl fj-surface-2">
                                <label class="flex items-center gap-3 min-w-0 cursor-pointer flex-1">
                                  <input
                                    type="checkbox"
                                    data-fj-check-ex="${ex.planExerciseId}"
                                    data-fj-check-date="${todayISO}"
                                    ${checked ? 'checked' : ''}
                                    class="w-4 h-4 accent-[#B9F43A] rounded shrink-0"
                                  />
                                  <div class="fj-ex-photo-frame w-12 h-9 rounded-lg border border-[#75D66D]/25 shrink-0 hidden sm:block">
                                    <img
                                      src="${escapeHtml(exMedia.primaryUrl)}"
                                      alt=""
                                      loading="lazy"
                                      referrerpolicy="no-referrer"
                                      onerror="this.onerror=null;this.src='${escapeHtml(exMedia.fallbackUrl)}';"
                                      class="w-full h-full object-cover object-center"
                                    />
                                    <div class="fj-ex-photo-vignette"></div>
                                  </div>
                                  <div class="min-w-0">
                                    <p class="text-sm font-semibold truncate ${checked ? 'line-through opacity-60' : ''}">
                                      ${escapeHtml(ex.name)}
                                    </p>
                                    <p class="text-[11px] font-mono-num text-[var(--fj-muted)]">
                                      ${ex.sets} Sets × ${ex.reps ? `${ex.reps} Reps` : `${ex.durationSec}s`} · Rest: ${ex.restSec}s
                                    </p>
                                  </div>
                                </label>
                                <button
                                  type="button"
                                  data-fj-open-ex="${ex.exerciseId}"
                                  class="px-2.5 py-1 rounded-lg text-[11px] font-semibold fj-card hover:border-[#B9F43A] shrink-0"
                                >
                                  Details
                                </button>
                              </div>
                            `;
                          })
                          .join('')}
                      </div>

                      <div class="flex flex-wrap items-center gap-2.5 pt-1">
                        <button
                          type="button"
                          data-fj-start-live="${todayPlan.dayName}"
                          class="px-4 py-2.5 rounded-xl text-xs fj-cta-btn"
                        >
                          Launch Live Session
                        </button>
                        <button
                          type="button"
                          data-fj-quick-complete-day="${todayPlan.dayName}"
                          class="px-4 py-2.5 rounded-xl text-xs font-semibold fj-surface-2 hover:border-[#B9F43A]"
                        >
                          Log Today's Workout Complete
                        </button>
                      </div>
                    `
                    : `
                      <div class="rounded-2xl fj-surface-2 p-5 text-center space-y-2">
                        <p class="text-sm font-bold">Scheduled Rest &amp; Muscle Recovery Day</p>
                        <p class="text-xs text-[var(--fj-muted)]">
                          Rest days help repair muscle fibers and prevent burnout. You can still log a gentle recovery stretch if you feel energized.
                        </p>
                        <button type="button" data-fj-tab="recovery" class="px-3.5 py-2 rounded-xl text-xs font-semibold fj-card hover:border-[#B9F43A]">
                          Open Mobility &amp; Recovery →
                        </button>
                      </div>
                    `
                }
              `
              : `<p class="text-xs text-[var(--fj-muted)]">Complete setup to generate your weekly plan.</p>`
          }
        </div>

        <!-- Right: Fitness Progress Chart Card -->
        <div class="lg:col-span-5 fj-card p-5 flex flex-col justify-between gap-4">
          <div class="flex items-center justify-between gap-2">
            <h2 class="font-display text-lg font-bold">Fitness Progress</h2>
            <div class="inline-flex items-center gap-1 p-1 rounded-xl fj-surface-2" role="group" aria-label="Progress timeframe">
              ${['1W', '1M', '3M', '1Y']
                .map(
                  (tf) => `
                <button
                  type="button"
                  data-fj-timeframe="${tf}"
                  class="px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors ${
                    timeframe === tf
                      ? 'bg-[#B9F43A] text-[#080D0A]'
                      : 'text-[var(--fj-muted)] hover:text-[var(--fj-text)]'
                  }"
                >${tf}</button>
              `
                )
                .join('')}
            </div>
          </div>

          ${renderProgressChartSvg(metrics.chartSeries)}

          <div class="grid grid-cols-3 gap-2 text-center pt-1 border-t border-[var(--fj-border)]">
            <div>
              <p class="text-[11px] text-[var(--fj-muted)]">All-Time</p>
              <p class="font-mono-num text-sm font-bold">${metrics.totalWorkouts} sessions</p>
            </div>
            <div>
              <p class="text-[11px] text-[var(--fj-muted)]">Active Time</p>
              <p class="font-mono-num text-sm font-bold">${metrics.totalActiveMinutes} min</p>
            </div>
            <div>
              <p class="text-[11px] text-[var(--fj-muted)]">PRs Logged</p>
              <p class="font-mono-num text-sm font-bold">${metrics.personalRecords.length}</p>
            </div>
          </div>
        </div>
      </section>

      <!-- Bottom 3-Column Row: Body Measurements, Workout Calendar, Recent Activity -->
      <section class="grid grid-cols-1 md:grid-cols-3 gap-5">
        <!-- Body Measurements Card -->
        <div class="fj-card p-5 space-y-3">
          <div class="flex items-center justify-between">
            <h3 class="font-display text-base font-bold">Body Measurements</h3>
            <button type="button" data-fj-tab="bodystats" class="text-xs font-semibold text-[#658C0A] dark:text-[#B9F43A] hover:underline">
              Update →
            </button>
          </div>
          <div class="flex items-center gap-4">
            <div class="shrink-0">
              ${renderAnatomyPreviewSvg(bio.gender, heatmap)}
            </div>
            <div class="space-y-2.5 flex-1 min-w-0 text-xs">
              <div>
                <p class="text-[var(--fj-muted)]">Weight</p>
                <p class="font-mono-num text-base font-bold">
                  ${metrics.latestMeasurement?.weightKg ?? bio.weightKg} kg
                  ${
                    metrics.weightDeltaKg !== null
                      ? `<span class="text-[11px] font-semibold text-[#658C0A] dark:text-[#75D66D] ml-1">${metrics.weightDeltaKg > 0 ? '+' : ''}${metrics.weightDeltaKg} kg</span>`
                      : ''
                  }
                </p>
              </div>
              <div>
                <p class="text-[var(--fj-muted)]">Body Fat</p>
                <p class="font-mono-num text-sm font-bold">
                  ${metrics.latestMeasurement?.bodyFatPct != null ? `${metrics.latestMeasurement.bodyFatPct}%` : 'Not measured'}
                </p>
              </div>
              <div>
                <p class="text-[var(--fj-muted)]">BMI</p>
                <p class="font-mono-num text-sm font-bold">
                  ${bmiData ? `${bmiData.bmi} <span class="text-[#658C0A] dark:text-[#75D66D] font-sans font-semibold">${bmiData.category}</span>` : '—'}
                </p>
              </div>
            </div>
          </div>
        </div>

        <!-- Workout Calendar Card -->
        <div class="fj-card p-5 space-y-4">
          <div class="flex items-center justify-between">
            <h3 class="font-display text-base font-bold">Workout Calendar</h3>
            <button type="button" data-fj-tab="history" class="text-xs font-semibold text-[#658C0A] dark:text-[#B9F43A] hover:underline">
              View Calendar →
            </button>
          </div>
          <div class="grid grid-cols-7 gap-1.5 text-center">
            ${metrics.weeklyCalendar
              .map((d) => {
                const badgeCls =
                  d.status === 'completed'
                    ? 'bg-[#B9F43A] text-[#080D0A] font-bold'
                    : d.isToday
                      ? 'border-2 border-[#B9F43A] text-[var(--fj-text)] font-bold'
                      : d.status === 'missed'
                        ? 'bg-amber-500/15 text-amber-600 dark:text-amber-300 border border-amber-500/30'
                        : 'fj-surface-2 text-[var(--fj-muted)]';
                return `
                  <div class="flex flex-col items-center gap-1">
                    <span class="text-[10px] text-[var(--fj-muted)]">${d.dayName}</span>
                    <span class="w-8 h-8 rounded-full flex items-center justify-center font-mono-num text-xs ${badgeCls}" title="${escapeHtml(d.title)} (${d.status})">
                      ${d.dayNumber}
                    </span>
                  </div>
                `;
              })
              .join('')}
          </div>
          <div class="rounded-xl p-3 fj-surface-2 text-xs">
            ${
              metrics.workoutsCompletedThisWeek > 0
                ? `<p class="font-semibold text-[#658C0A] dark:text-[#B9F43A]">✓ ${metrics.workoutsCompletedThisWeek} workout${metrics.workoutsCompletedThisWeek > 1 ? 's' : ''} completed this week</p>
                   <p class="text-[var(--fj-muted)] mt-0.5">Great consistency—keep honoring both training and recovery days.</p>`
                : `<p class="font-semibold">Fresh week ahead</p>
                   <p class="text-[var(--fj-muted)] mt-0.5">Start with today's structured session or a gentle warm-up whenever ready.</p>`
            }
          </div>
        </div>

        <!-- Recent Activity Card -->
        <div class="fj-card p-5 space-y-3">
          <div class="flex items-center justify-between">
            <h3 class="font-display text-base font-bold">Recent Activity</h3>
            <button type="button" data-fj-tab="history" class="text-xs font-semibold text-[#658C0A] dark:text-[#B9F43A] hover:underline">
              View All →
            </button>
          </div>
          ${
            fj.workoutLogs.length > 0
              ? `
                <ul class="space-y-2">
                  ${fj.workoutLogs
                    .slice(0, 3)
                    .map(
                      (log) => `
                    <li class="flex items-center justify-between gap-2 p-2.5 rounded-xl fj-surface-2 text-xs">
                      <div class="min-w-0">
                        <p class="font-semibold truncate">${escapeHtml(log.title)}</p>
                        <p class="text-[11px] font-mono-num text-[var(--fj-muted)]">
                          ${log.durationMinutes} min · ~${log.estimatedCalories} est. kcal
                        </p>
                      </div>
                      <span class="font-mono-num text-[11px] text-[#658C0A] dark:text-[#75D66D] shrink-0">${escapeHtml(log.dateISO)}</span>
                    </li>
                  `
                    )
                    .join('')}
                </ul>
              `
              : `
                <div class="rounded-xl fj-surface-2 p-4 text-center text-xs text-[var(--fj-muted)]">
                  No workouts logged yet. Completed workouts and recovery check-ins will appear here automatically.
                </div>
              `
          }
        </div>
      </section>

      <!-- NutriSense Nutrition Integration Card (Strictly Separated Intake vs Estimated Burn) -->
      <section class="fj-card p-5">
        <div class="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div class="space-y-1">
            <p class="text-xs font-semibold uppercase tracking-wider text-[#658C0A] dark:text-[#B9F43A]">
              NutriSense Nutrition &amp; Fitness Sync
            </p>
            <h3 class="font-display text-base font-bold">Food Intake vs. Exercise Activity (Tracked Separately)</h3>
            <p class="text-xs text-[var(--fj-muted)] max-w-2xl">
              Estimated exercise burn is displayed separately for awareness and never automatically inflates your NutriSense daily food calorie target.
            </p>
          </div>
          <div class="grid grid-cols-2 sm:grid-cols-3 gap-3 shrink-0">
            <div class="fj-surface-2 rounded-xl px-3.5 py-2.5">
              <p class="text-[10px] uppercase text-[var(--fj-muted)]">Today's Intake</p>
              <p class="font-mono-num text-sm font-bold mt-0.5">${nutritionToday.calories} / ${state.nutritionTargets.targetCalories} kcal</p>
            </div>
            <div class="fj-surface-2 rounded-xl px-3.5 py-2.5">
              <p class="text-[10px] uppercase text-[var(--fj-muted)]">Protein Logged</p>
              <p class="font-mono-num text-sm font-bold mt-0.5">${nutritionToday.proteinG}g / ${state.nutritionTargets.proteinG}g</p>
            </div>
            <div class="fj-surface-2 rounded-xl px-3.5 py-2.5 col-span-2 sm:col-span-1">
              <p class="text-[10px] uppercase text-[var(--fj-muted)]">Exercise Burn (Est.)</p>
              <p class="font-mono-num text-sm font-bold text-[#658C0A] dark:text-[#B9F43A] mt-0.5">${metrics.thisWeekCaloriesBurned} kcal wk</p>
            </div>
          </div>
        </div>
      </section>

      <!-- Bottom Encouragement & Action Banner -->
      <section class="fj-hero-banner rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <p class="font-display text-base font-bold text-[#F4F7F2]">
            ${metrics.currentStreak > 0 ? `Momentum Active · ${metrics.currentStreak}-Day Streak!` : 'Ready to build your training rhythm?'}
          </p>
          <p class="text-xs text-[#A7B0A5] mt-0.5">
            Eat Smart. Move Better. Live Healthy.
          </p>
        </div>
        ${
          todayPlan && !todayPlan.isRestDay
            ? `<button type="button" data-fj-start-live="${todayPlan.dayName}" class="px-5 py-2.5 rounded-xl text-xs fj-cta-btn shrink-0">Start Today's Workout →</button>`
            : `<button type="button" data-fj-tab="workouts" class="px-5 py-2.5 rounded-xl text-xs fj-cta-btn shrink-0">Explore Exercise Library →</button>`
        }
      </section>
    </div>
  `;
}

export function renderPlanSection({ state, fj, selectedDay }) {
  const assets = getFitJourneyAssets(state.profile.biometrics.gender);
  const program = fj.activeProgram;
  const todayShort = getRealTimeTodayShort();
  const activeDayName = selectedDay || todayShort;
  const dayPlan = program?.days?.find((d) => d.dayName === activeDayName) || program?.days?.[0];
  const todayISO = getLocalDateKey();
  const checkedMap = fj.dailyChecklists?.[todayISO] || {};
  const pendingProposal = (fj.planProposals || []).find((p) => p.status === 'pending');

  return `
    <div class="space-y-5">
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <p class="text-xs font-semibold uppercase tracking-wider text-[#658C0A] dark:text-[#B9F43A]">
            Deterministic 7-Day Schedule
          </p>
          <h1 class="font-display text-2xl font-bold mt-0.5">${escapeHtml(program?.name || 'Weekly Workout Plan')}</h1>
        </div>
        <div class="flex flex-wrap gap-2">
          <button type="button" data-fj-generate-proposal class="px-3.5 py-2 rounded-xl text-xs font-semibold fj-surface-2 hover:border-[#B9F43A]">
            Generate Adaptive Review
          </button>
          <button type="button" data-fj-regenerate-plan class="px-3.5 py-2 rounded-xl text-xs fj-cta-btn">
            Regenerate Week
          </button>
        </div>
      </div>

      ${
        pendingProposal
          ? `
            <div class="fj-card-glow p-5 space-y-3">
              <div class="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div>
                  <span class="px-2.5 py-0.5 rounded-full bg-[#B9F43A]/20 text-[#658C0A] dark:text-[#B9F43A] text-[11px] font-bold">
                    Adaptive Proposal · User Approval Required
                  </span>
                  <h2 class="font-display text-lg font-bold mt-1.5">${escapeHtml(pendingProposal.title)}</h2>
                  <p class="text-xs text-[var(--fj-muted)] mt-1 leading-relaxed">${escapeHtml(pendingProposal.rationale)}</p>
                </div>
                <div class="flex items-center gap-2 shrink-0">
                  <button type="button" data-fj-approve-proposal="${pendingProposal.id}" class="px-4 py-2 rounded-xl text-xs fj-cta-btn">
                    Approve &amp; Apply
                  </button>
                  <button type="button" data-fj-dismiss-proposal="${pendingProposal.id}" class="px-3.5 py-2 rounded-xl text-xs font-semibold fj-surface-2">
                    Dismiss
                  </button>
                </div>
              </div>
            </div>
          `
          : ''
      }

      <!-- Day Switcher Strip -->
      <div class="grid grid-cols-7 gap-2">
        ${(program?.days || [])
          .map((d) => {
            const isSel = d.dayName === dayPlan?.dayName;
            const isToday = d.dayName === todayShort;
            return `
              <button
                type="button"
                data-fj-plan-day="${d.dayName}"
                ${isToday ? 'aria-current="date"' : ''}
                title="${isToday ? `${d.dayName} (Today)` : d.dayName}"
                class="relative py-2.5 px-2 rounded-xl text-center border transition-colors ${
                  isSel
                    ? 'bg-[#B9F43A] text-[#080D0A] border-[#B9F43A] font-bold'
                    : isToday
                      ? 'fj-card text-[var(--fj-text)] border-[#658C0A]/70 dark:border-[#B9F43A]/75 ring-1 ring-[#B9F43A]/30'
                      : 'fj-card text-[var(--fj-muted)] hover:text-[var(--fj-text)]'
                }"
              >
                <span class="block text-xs font-bold">${d.dayName}</span>
                <span class="block text-[10px] opacity-80 truncate">${d.isRestDay ? 'Rest' : `${d.estimatedMinutes}m`}</span>
                ${
                  isToday
                    ? `<span data-today-dot aria-hidden="true" class="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full ${
                        isSel ? 'bg-[#080D0A]/75' : 'bg-[#658C0A] dark:bg-[#B9F43A]'
                      }"></span>`
                    : ''
                }
              </button>
            `;
          })
          .join('')}
      </div>

      ${
        dayPlan
          ? `
            <div class="fj-card p-5 space-y-4">
              <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[var(--fj-border)]">
                <div>
                  <span class="text-xs font-semibold text-[#658C0A] dark:text-[#B9F43A]">
                    Day ${dayPlan.dayNumber} · ${dayPlan.dayName} · ${escapeHtml(dayPlan.focus)}
                  </span>
                  <h2 class="font-display text-xl font-bold mt-0.5">${escapeHtml(dayPlan.title)}</h2>
                  <p class="text-xs text-[var(--fj-muted)] font-mono-num mt-0.5">
                    ${dayPlan.estimatedMinutes} min · ~${dayPlan.estimatedCalories} est. kcal (MET)
                  </p>
                </div>
                ${
                  dayPlan.exercises.length > 0
                    ? `
                      <div class="flex flex-wrap gap-2">
                        <button type="button" data-fj-start-live="${dayPlan.dayName}" class="px-4 py-2.5 rounded-xl text-xs fj-cta-btn">
                          Start Live Session
                        </button>
                        <button type="button" data-fj-quick-complete-day="${dayPlan.dayName}" class="px-4 py-2.5 rounded-xl text-xs font-semibold fj-surface-2 hover:border-[#B9F43A]">
                          Log Completed
                        </button>
                      </div>
                    `
                    : ''
                }
              </div>

              ${
                dayPlan.exercises.length > 0
                  ? `
                    <div class="space-y-3">
                      ${dayPlan.exercises
                        .map((ex, idx) => {
                          const fullDef = getExerciseById(ex.exerciseId);
                          const alts = (fullDef?.alternatives || [])
                            .map((id) => getExerciseById(id))
                            .filter(Boolean);
                          const isChecked = Boolean(checkedMap[ex.planExerciseId]);
                          const exMedia = resolveExerciseMedia(
                            ex,
                            state.profile.biometrics.gender,
                            getExerciseMediaMap()
                          );
                          return `
                            <div class="p-3.5 rounded-2xl fj-surface-2 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                              <div class="flex items-center gap-3 min-w-0">
                                <input
                                  type="checkbox"
                                  data-fj-check-ex="${ex.planExerciseId}"
                                  data-fj-check-date="${todayISO}"
                                  ${isChecked ? 'checked' : ''}
                                  class="w-4 h-4 accent-[#B9F43A] shrink-0"
                                />
                                <button
                                  type="button"
                                  data-fj-open-ex="${ex.exerciseId}"
                                  aria-label="Inspect ${escapeHtml(ex.name)} form and positions"
                                  class="fj-ex-photo-frame fj-ex-card-media w-20 h-14 sm:w-24 sm:h-16 rounded-xl border border-[#75D66D]/25 shrink-0 block"
                                >
                                  <img
                                    src="${escapeHtml(exMedia.primaryUrl)}"
                                    alt="${escapeHtml(ex.name)}"
                                    loading="lazy"
                                    referrerpolicy="no-referrer"
                                    onerror="this.onerror=null;this.src='${escapeHtml(exMedia.fallbackUrl)}';"
                                    class="w-full h-full object-cover object-center"
                                  />
                                  ${
                                    exMedia.hasSecondaryPosition && exMedia.secondaryUrl
                                      ? `
                                        <img
                                          src="${escapeHtml(exMedia.secondaryUrl)}"
                                          alt=""
                                          loading="lazy"
                                          referrerpolicy="no-referrer"
                                          onerror="this.remove();"
                                          class="fj-ex-photo-secondary absolute inset-0 w-full h-full object-cover object-center"
                                        />
                                      `
                                      : ''
                                  }
                                  <div class="fj-ex-photo-vignette"></div>
                                </button>
                                <div class="min-w-0">
                                  <p class="text-[11px] font-semibold uppercase text-[#658C0A] dark:text-[#75D66D]">
                                    ${idx + 1}. ${escapeHtml(ex.category)} · ${escapeHtml(ex.primaryMuscle)}
                                  </p>
                                  <p class="text-sm font-bold truncate">${escapeHtml(ex.name)}</p>
                                  <p class="text-xs font-mono-num text-[var(--fj-muted)]">
                                    ${ex.sets} sets × ${ex.reps ? `${ex.reps} reps` : `${ex.durationSec}s`} · Rest ${ex.restSec}s
                                  </p>
                                </div>
                              </div>
                              <div class="flex flex-wrap items-center gap-2 shrink-0">
                                <button type="button" data-fj-open-ex="${ex.exerciseId}" class="px-3 py-1.5 rounded-xl text-xs font-semibold fj-card hover:border-[#B9F43A]">
                                  Form &amp; Safety
                                </button>
                                ${
                                  alts.length > 0
                                    ? `
                                      <select
                                        data-fj-swap-ex="${dayPlan.dayName}::${ex.planExerciseId}"
                                        aria-label="Swap ${escapeHtml(ex.name)}"
                                        class="px-2.5 py-1.5 rounded-xl text-xs fj-card bg-white dark:bg-[#0B120D]"
                                      >
                                        <option value="">Swap Alternative…</option>
                                        ${alts.map((a) => `<option value="${a.id}">${escapeHtml(a.name)}</option>`).join('')}
                                      </select>
                                    `
                                    : ''
                                }
                              </div>
                            </div>
                          `;
                        })
                        .join('')}
                    </div>
                  `
                  : `
                    <div class="p-6 text-center rounded-2xl fj-surface-2 space-y-2">
                      <p class="font-display text-lg font-bold">Rest &amp; Recovery Day</p>
                      <p class="text-xs text-[var(--fj-muted)] max-w-md mx-auto">
                        Scheduled recovery lets muscles rebuild stronger. Stay hydrated, hit your NutriSense protein target, and enjoy light walking or stretching.
                      </p>
                    </div>
                  `
              }
            </div>
          `
          : ''
      }
    </div>
  `;
}

export function renderWorkoutsLibrarySection({ state, filter }) {
  const assets = getFitJourneyAssets(state.profile.biometrics.gender);
  const query = String(filter?.query || '').trim().toLowerCase();
  const category = filter?.category || 'All';
  const muscle = filter?.muscle || 'All';

  const filtered = EXERCISE_LIBRARY.filter((ex) => {
    if (category !== 'All' && ex.category !== category) return false;
    if (muscle !== 'All' && ex.primaryMuscle !== muscle && !(ex.secondaryMuscles || []).includes(muscle)) return false;
    if (query && !ex.name.toLowerCase().includes(query) && !ex.primaryMuscle.toLowerCase().includes(query)) return false;
    return true;
  });

  const categories = ['All', 'Strength', 'Cardio', 'Mobility', 'Warm-up', 'Cool-down', 'Recovery'];

  return `
    <div class="space-y-5">
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <p class="text-xs font-semibold uppercase tracking-wider text-[#658C0A] dark:text-[#B9F43A]">
            Structured Exercise Library · ${EXERCISE_LIBRARY.length} Exercises
          </p>
          <h1 class="font-display text-2xl font-bold mt-0.5">Guided Movements &amp; Form Cues</h1>
        </div>
        <input
          type="search"
          id="fj-lib-search"
          value="${escapeHtml(filter?.query || '')}"
          placeholder="Search exercise or muscle..."
          class="w-full sm:w-64 px-3.5 py-2 rounded-xl text-xs bg-white dark:bg-[#111914] border border-zinc-300 dark:border-[#243629] focus:outline-none focus:border-[#B9F43A]"
        />
      </div>

      <div class="flex flex-wrap gap-2">
        ${categories
          .map(
            (cat) => `
          <button
            type="button"
            data-fj-lib-cat="${cat}"
            class="px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
              category === cat
                ? 'bg-[#B9F43A] text-[#080D0A] border-[#B9F43A]'
                : 'fj-card text-[var(--fj-muted)] hover:text-[var(--fj-text)]'
            }"
          >${cat}</button>
        `
          )
          .join('')}
        <select
          id="fj-lib-muscle"
          aria-label="Filter by muscle group"
          class="px-3 py-1.5 rounded-xl text-xs font-semibold fj-card bg-white dark:bg-[#111914]"
        >
          <option value="All">All Muscles</option>
          ${MUSCLE_GROUPS.map(
            (m) => `<option value="${m.id}" ${muscle === m.id ? 'selected' : ''}>${m.label}</option>`
          ).join('')}
        </select>
      </div>

      ${
        filtered.length > 0
          ? `
            <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
              ${filtered
                .map((ex) => {
                  const exMedia = resolveExerciseMedia(
                    ex,
                    state.profile.biometrics.gender,
                    getExerciseMediaMap()
                  );
                  return `
                <article class="fj-card overflow-hidden flex flex-col justify-between">
                  <div>
                    <div class="fj-ex-photo-frame fj-ex-card-media w-full h-44 border-b border-[var(--fj-border)]" data-fj-pos="start">
                      <img
                        src="${escapeHtml(exMedia.primaryUrl)}"
                        alt="${escapeHtml(ex.name)} demonstration"
                        loading="lazy"
                        referrerpolicy="no-referrer"
                        onerror="this.onerror=null;this.src='${escapeHtml(exMedia.fallbackUrl)}';"
                        class="w-full h-full object-cover object-center"
                      />
                      ${
                        exMedia.hasSecondaryPosition && exMedia.secondaryUrl
                          ? `
                            <img
                              src="${escapeHtml(exMedia.secondaryUrl)}"
                              alt="${escapeHtml(ex.name)} finish position"
                              loading="lazy"
                              referrerpolicy="no-referrer"
                              onerror="this.remove();"
                              class="fj-ex-photo-secondary absolute inset-0 w-full h-full object-cover object-center"
                            />
                          `
                          : ''
                      }
                      <div class="fj-ex-photo-vignette"></div>
                      ${
                        exMedia.hasSecondaryPosition
                          ? `
                            <button
                              type="button"
                              data-fj-toggle-card-pos
                              aria-label="Toggle start and finish position for ${escapeHtml(ex.name)}"
                              class="fj-ex-pos-btn absolute bottom-2 right-2 px-2.5 py-1 rounded-lg text-[10px] font-semibold whitespace-nowrap"
                            >
                              Finish View
                            </button>
                          `
                          : ''
                      }
                    </div>
                    <div class="p-4 space-y-2">
                      <div class="flex items-center justify-between gap-2 text-[11px]">
                        <span class="font-semibold text-[#658C0A] dark:text-[#B9F43A]">${escapeHtml(ex.category)}</span>
                        <span class="font-mono-num text-[var(--fj-muted)]">MET ${ex.metValue} · ${escapeHtml(ex.difficulty)}</span>
                      </div>
                      <h2 class="font-display text-base font-bold">${escapeHtml(ex.name)}</h2>
                      <p class="text-xs text-[var(--fj-muted)] capitalize">
                        Primary: ${escapeHtml(ex.primaryMuscle)} · ${escapeHtml(ex.equipment.replace(/_/g, ' '))}
                      </p>
                      <p class="text-xs font-mono-num text-[var(--fj-muted)]">
                        ${ex.defaultSets} sets × ${ex.defaultReps ? `${ex.defaultReps} reps` : `${ex.defaultDurationSec}s`} · Rest ${ex.defaultRestSec}s
                      </p>
                    </div>
                  </div>
                  <div class="px-4 pb-4 flex items-center gap-2">
                    <button type="button" data-fj-open-ex="${ex.id}" class="flex-1 py-2 px-3 rounded-xl text-xs font-semibold fj-surface-2 hover:border-[#B9F43A] whitespace-nowrap">
                      Form &amp; Safety
                    </button>
                    <button type="button" data-fj-quick-log-ex="${ex.id}" class="py-2 px-3 rounded-xl text-xs fj-cta-btn whitespace-nowrap">
                      Quick Log
                    </button>
                  </div>
                </article>
              `;
                })
                .join('')}
            </div>
          `
          : `
            <div class="fj-card p-8 text-center text-sm text-[var(--fj-muted)]">
              No exercises matched your filters. Try resetting the search or muscle filter.
            </div>
          `
      }
    </div>
  `;
}

export function renderProgressSection({ state, fj, metrics, timeframe }) {
  const todayISO = getTodayISO();
  const nutritionToday = summarizeDailyLogs(state.foodLogs, todayISO);

  return `
    <div class="space-y-5">
      <div>
        <p class="text-xs font-semibold uppercase tracking-wider text-[#658C0A] dark:text-[#B9F43A]">
          Authentic Analytics from Logged Records
        </p>
        <h1 class="font-display text-2xl font-bold mt-0.5">Progress, MET Calories &amp; Personal Records</h1>
      </div>

      <div class="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div class="fj-card p-4">
          <p class="text-xs text-[var(--fj-muted)]">Total Workouts</p>
          <p class="font-mono-num text-2xl font-bold mt-1">${metrics.totalWorkouts}</p>
        </div>
        <div class="fj-card p-4">
          <p class="text-xs text-[var(--fj-muted)]">Active Minutes</p>
          <p class="font-mono-num text-2xl font-bold mt-1">${metrics.totalActiveMinutes}</p>
        </div>
        <div class="fj-card p-4">
          <p class="text-xs text-[var(--fj-muted)]">Est. Calories Burned</p>
          <p class="font-mono-num text-2xl font-bold mt-1 text-[#658C0A] dark:text-[#B9F43A]">${metrics.estimatedCaloriesBurned}</p>
        </div>
        <div class="fj-card p-4">
          <p class="text-xs text-[var(--fj-muted)]">Weekly Completion</p>
          <p class="font-mono-num text-2xl font-bold mt-1">${metrics.completionRate}%</p>
        </div>
        <div class="fj-card p-4 col-span-2 lg:col-span-1">
          <p class="text-xs text-[var(--fj-muted)]">Current Streak</p>
          <p class="font-mono-num text-2xl font-bold mt-1">${metrics.currentStreak}d</p>
        </div>
      </div>

      <div class="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div class="lg:col-span-7 fj-card p-5 space-y-4">
          <div class="flex items-center justify-between gap-2">
            <h2 class="font-display text-lg font-bold">Workout Adherence Trend</h2>
            <div class="inline-flex gap-1 p-1 rounded-xl fj-surface-2">
              ${['1W', '1M', '3M', '1Y']
                .map(
                  (tf) => `
                <button type="button" data-fj-timeframe="${tf}" class="px-2.5 py-1 rounded-lg text-[11px] font-bold ${
                  timeframe === tf ? 'bg-[#B9F43A] text-[#080D0A]' : 'text-[var(--fj-muted)]'
                }">${tf}</button>
              `
                )
                .join('')}
            </div>
          </div>
          ${renderProgressChartSvg(metrics.chartSeries)}
        </div>

        <!-- Log Manual or Wearable Activity Burn -->
        <div class="lg:col-span-5 fj-card p-5 space-y-4">
          <div>
            <h2 class="font-display text-lg font-bold">Log Extra Activity Burn</h2>
            <p class="text-xs text-[var(--fj-muted)] mt-0.5">
              Track manual or wearable-imported calories separately from NutriSense food intake (${nutritionToday.calories} kcal today).
            </p>
          </div>
          <form id="fj-activity-cal-form" class="space-y-3 text-xs">
            <div>
              <label class="block font-semibold mb-1" for="fj-act-name">Activity Name</label>
              <input id="fj-act-name" name="activityName" required placeholder="e.g. Evening Brisk Walk" class="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#0B120D] border border-zinc-300 dark:border-[#243629]" />
            </div>
            <div class="grid grid-cols-2 gap-2.5">
              <div>
                <label class="block font-semibold mb-1" for="fj-act-cals">Calories (kcal)</label>
                <input id="fj-act-cals" name="calories" type="number" min="10" max="2500" required placeholder="220" class="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#0B120D] border border-zinc-300 dark:border-[#243629] font-mono-num" />
              </div>
              <div>
                <label class="block font-semibold mb-1" for="fj-act-mins">Duration (min)</label>
                <input id="fj-act-mins" name="durationMinutes" type="number" min="5" max="360" required value="30" class="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#0B120D] border border-zinc-300 dark:border-[#243629] font-mono-num" />
              </div>
            </div>
            <div>
              <label class="block font-semibold mb-1" for="fj-act-source">Calorie Source</label>
              <select id="fj-act-source" name="source" class="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#0B120D] border border-zinc-300 dark:border-[#243629]">
                <option value="manual">Manual Entry</option>
                <option value="wearable_imported">Wearable Imported (Apple Watch / Garmin / Fitbit)</option>
                <option value="formula_estimated">Formula Estimated (MET)</option>
              </select>
            </div>
            <button type="submit" class="w-full py-2.5 rounded-xl text-xs fj-cta-btn">Save Activity Burn</button>
          </form>
        </div>
      </div>

      <!-- Personal Records Table -->
      <div class="fj-card p-5 space-y-3">
        <h2 class="font-display text-lg font-bold">Personal Records</h2>
        ${
          metrics.personalRecords.length > 0
            ? `
              <div class="overflow-x-auto">
                <table class="w-full text-xs text-left">
                  <thead class="text-[var(--fj-muted)] border-b border-[var(--fj-border)]">
                    <tr>
                      <th class="py-2 pr-3">Exercise</th>
                      <th class="py-2 px-3 text-right">Best Weight</th>
                      <th class="py-2 px-3 text-right">Best Reps</th>
                      <th class="py-2 px-3 text-right">Sets</th>
                      <th class="py-2 pl-3 text-right">Date</th>
                    </tr>
                  </thead>
                  <tbody class="divide-y divide-[var(--fj-border)]">
                    ${metrics.personalRecords
                      .map(
                        (pr) => `
                      <tr>
                        <td class="py-2.5 pr-3 font-semibold">${escapeHtml(pr.name)}</td>
                        <td class="py-2.5 px-3 text-right font-mono-num">${pr.bestWeightKg > 0 ? `${pr.bestWeightKg} kg` : 'Bodyweight'}</td>
                        <td class="py-2.5 px-3 text-right font-mono-num">${pr.bestReps || '—'}</td>
                        <td class="py-2.5 px-3 text-right font-mono-num">${pr.bestSets}</td>
                        <td class="py-2.5 pl-3 text-right font-mono-num text-[var(--fj-muted)]">${escapeHtml(pr.achievedDate)}</td>
                      </tr>
                    `
                      )
                      .join('')}
                  </tbody>
                </table>
              </div>
            `
            : `<p class="text-xs text-[var(--fj-muted)] py-4 text-center rounded-xl fj-surface-2">Complete a live workout session with reps or weights to record your first Personal Records.</p>`
        }
      </div>
    </div>
  `;
}

export function renderBodyStatsSection({ state, fj, heatmap, selectedMuscle }) {
  const bio = state.profile.biometrics;
  const measurements = fj.bodyMeasurements || [];
  const latest = measurements[0] || null;
  const bmi = computeBmi(latest?.weightKg ?? bio.weightKg, bio.heightCm);

  return `
    <div class="space-y-5">
      <div>
        <p class="text-xs font-semibold uppercase tracking-wider text-[#658C0A] dark:text-[#B9F43A]">
          Body Progress &amp; Interactive Anatomy
        </p>
        <h1 class="font-display text-2xl font-bold mt-0.5">Body Measurements &amp; Muscle Heatmap</h1>
      </div>

      <!-- Interactive Male / Female Front + Back Anatomy Map -->
      ${renderInteractiveAnatomyPanel({
        gender: bio.gender,
        heatmap,
        selectedMuscle,
      })}

      <div class="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <!-- Log Measurement Form -->
        <div class="lg:col-span-5 fj-card p-5 space-y-4">
          <div>
            <h2 class="font-display text-lg font-bold">Log Body Measurements</h2>
            <p class="text-xs text-[var(--fj-muted)] mt-0.5">
              Body fat % is shown only when explicitly entered—never fabricated.
            </p>
          </div>
          <form id="fj-measurement-form" class="space-y-3 text-xs">
            <div class="grid grid-cols-2 gap-2.5">
              <div>
                <label class="block font-semibold mb-1" for="fj-m-weight">Weight (kg) *</label>
                <input id="fj-m-weight" name="weightKg" type="number" step="0.1" min="25" max="300" required value="${latest?.weightKg ?? bio.weightKg}" class="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#0B120D] border border-zinc-300 dark:border-[#243629] font-mono-num" />
              </div>
              <div>
                <label class="block font-semibold mb-1" for="fj-m-target">Target Weight (kg)</label>
                <input id="fj-m-target" name="targetWeightKg" type="number" step="0.1" min="25" max="300" value="${fj.fitnessProfile?.targetWeightKg ?? ''}" placeholder="Optional" class="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#0B120D] border border-zinc-300 dark:border-[#243629] font-mono-num" />
              </div>
            </div>
            <div class="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              <div>
                <label class="block font-semibold mb-1" for="fj-m-waist">Waist (cm)</label>
                <input id="fj-m-waist" name="waistCm" type="number" step="0.5" placeholder="e.g. 80" class="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#0B120D] border border-zinc-300 dark:border-[#243629] font-mono-num" />
              </div>
              <div>
                <label class="block font-semibold mb-1" for="fj-m-chest">Chest (cm)</label>
                <input id="fj-m-chest" name="chestCm" type="number" step="0.5" placeholder="e.g. 96" class="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#0B120D] border border-zinc-300 dark:border-[#243629] font-mono-num" />
              </div>
              <div>
                <label class="block font-semibold mb-1" for="fj-m-arm">Arm (cm)</label>
                <input id="fj-m-arm" name="armCm" type="number" step="0.5" placeholder="e.g. 33" class="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#0B120D] border border-zinc-300 dark:border-[#243629] font-mono-num" />
              </div>
              <div>
                <label class="block font-semibold mb-1" for="fj-m-hip">Hip (cm)</label>
                <input id="fj-m-hip" name="hipCm" type="number" step="0.5" placeholder="e.g. 95" class="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#0B120D] border border-zinc-300 dark:border-[#243629] font-mono-num" />
              </div>
              <div class="col-span-2">
                <label class="block font-semibold mb-1" for="fj-m-bf">Body Fat % (Optional)</label>
                <input id="fj-m-bf" name="bodyFatPct" type="number" step="0.1" min="4" max="60" placeholder="Only if measured" class="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#0B120D] border border-zinc-300 dark:border-[#243629] font-mono-num" />
              </div>
            </div>
            <button type="submit" class="w-full py-2.5 rounded-xl text-xs fj-cta-btn">Save Body Measurement</button>
          </form>
        </div>

        <!-- History Table -->
        <div class="lg:col-span-7 fj-card p-5 space-y-4">
          <div class="flex items-center justify-between gap-2">
            <h2 class="font-display text-lg font-bold">Measurement History</h2>
            ${bmi ? `<span class="text-xs font-mono-num px-2.5 py-1 rounded-full fj-surface-2">Current BMI: ${bmi.bmi} (${bmi.category})</span>` : ''}
          </div>
          ${
            measurements.length > 0
              ? `
                <div class="overflow-x-auto">
                  <table class="w-full text-xs text-left">
                    <thead class="text-[var(--fj-muted)] border-b border-[var(--fj-border)]">
                      <tr>
                        <th class="py-2 pr-2">Date</th>
                        <th class="py-2 px-2 text-right">Weight</th>
                        <th class="py-2 px-2 text-right">Waist</th>
                        <th class="py-2 px-2 text-right">Chest</th>
                        <th class="py-2 px-2 text-right">Arm</th>
                        <th class="py-2 pl-2 text-right">Body Fat</th>
                      </tr>
                    </thead>
                    <tbody class="divide-y divide-[var(--fj-border)]">
                      ${measurements
                        .slice(0, 12)
                        .map(
                          (m) => `
                        <tr>
                          <td class="py-2.5 pr-2 font-mono-num">${escapeHtml(m.dateISO)}</td>
                          <td class="py-2.5 px-2 text-right font-mono-num font-bold">${m.weightKg} kg</td>
                          <td class="py-2.5 px-2 text-right font-mono-num">${m.waistCm != null ? `${m.waistCm} cm` : '—'}</td>
                          <td class="py-2.5 px-2 text-right font-mono-num">${m.chestCm != null ? `${m.chestCm} cm` : '—'}</td>
                          <td class="py-2.5 px-2 text-right font-mono-num">${m.armCm != null ? `${m.armCm} cm` : '—'}</td>
                          <td class="py-2.5 pl-2 text-right font-mono-num">${m.bodyFatPct != null ? `${m.bodyFatPct}%` : '—'}</td>
                        </tr>
                      `
                        )
                        .join('')}
                    </tbody>
                  </table>
                </div>
              `
              : `<div class="p-6 text-center rounded-2xl fj-surface-2 text-xs text-[var(--fj-muted)]">No body measurements logged yet. Save your first check-in to start tracking composition trends.</div>`
          }
        </div>
      </div>
    </div>
  `;
}

export function renderRecoverySection({ fj }) {
  const mobilityExercises = EXERCISE_LIBRARY.filter((e) =>
    ['Mobility', 'Cool-down', 'Recovery'].includes(e.category)
  );
  const logs = fj.recoveryLogs || [];

  return `
    <div class="space-y-5">
      <div>
        <p class="text-xs font-semibold uppercase tracking-wider text-[#658C0A] dark:text-[#B9F43A]">
          Sustainable Training &amp; Joint Care
        </p>
        <h1 class="font-display text-2xl font-bold mt-0.5">Recovery, Mobility &amp; Readiness Check-In</h1>
      </div>

      <div class="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div class="lg:col-span-6 fj-card p-5 space-y-4">
          <h2 class="font-display text-lg font-bold">Daily Recovery Check-In</h2>
          <form id="fj-recovery-form" class="space-y-3.5 text-xs">
            <div class="grid grid-cols-2 gap-3">
              <div>
                <label class="block font-semibold mb-1" for="fj-rec-soreness">Muscle Soreness (1–5)</label>
                <select id="fj-rec-soreness" name="sorenessLevel" class="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#0B120D] border border-zinc-300 dark:border-[#243629]">
                  <option value="1">1 — Fresh / No soreness</option>
                  <option value="2">2 — Mild stiffness</option>
                  <option value="3" selected>3 — Moderate soreness</option>
                  <option value="4">4 — High soreness</option>
                  <option value="5">5 — Very sore (Rest advised)</option>
                </select>
              </div>
              <div>
                <label class="block font-semibold mb-1" for="fj-rec-fatigue">Fatigue Level (1–5)</label>
                <select id="fj-rec-fatigue" name="fatigueLevel" class="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#0B120D] border border-zinc-300 dark:border-[#243629]">
                  <option value="1">1 — Energized</option>
                  <option value="2" selected>2 — Normal</option>
                  <option value="3">3 — Slightly tired</option>
                  <option value="4">4 — Fatigued</option>
                  <option value="5">5 — Exhausted</option>
                </select>
              </div>
            </div>

            <label class="flex items-start gap-2.5 p-3 rounded-xl border border-amber-500/30 bg-amber-500/10 cursor-pointer">
              <input type="checkbox" name="painReported" class="mt-0.5 accent-[#B9F43A]" />
              <span>
                <strong>Sharp pain or concerning symptom present</strong>
                <span class="block text-[11px] text-[var(--fj-muted)] mt-0.5">
                  Never push through sharp joint pain, chest pain, or dizziness. Pause training and consult a qualified clinician.
                </span>
              </span>
            </label>

            <div>
              <label class="block font-semibold mb-1" for="fj-rec-notes">Recovery Notes (Optional)</label>
              <textarea id="fj-rec-notes" name="notes" rows="2" placeholder="Sleep quality, tight hamstrings, stretch completed..." class="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#0B120D] border border-zinc-300 dark:border-[#243629]"></textarea>
            </div>

            <button type="submit" class="w-full py-2.5 rounded-xl text-xs fj-cta-btn">Save Recovery Check-In</button>
          </form>
        </div>

        <div class="lg:col-span-6 fj-card p-5 space-y-3">
          <h2 class="font-display text-lg font-bold">Guided Stretching &amp; Mobility Routines</h2>
          <div class="space-y-2.5">
            ${mobilityExercises
              .map(
                (ex) => `
              <div class="p-3 rounded-2xl fj-surface-2 flex items-center justify-between gap-3">
                <div class="min-w-0">
                  <p class="text-xs font-bold truncate">${escapeHtml(ex.name)}</p>
                  <p class="text-[11px] text-[var(--fj-muted)]">
                    ${escapeHtml(ex.category)} · ${ex.defaultSets}×${ex.defaultDurationSec || 45}s · ${escapeHtml(ex.primaryMuscle)}
                  </p>
                </div>
                <button type="button" data-fj-open-ex="${ex.id}" class="px-3 py-1.5 rounded-xl text-xs font-semibold fj-card hover:border-[#B9F43A] shrink-0">
                  Guide
                </button>
              </div>
            `
              )
              .join('')}
          </div>
        </div>
      </div>

      <div class="fj-card p-5 space-y-3">
        <h2 class="font-display text-base font-bold">Recent Recovery Check-Ins</h2>
        ${
          logs.length > 0
            ? `
              <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
                ${logs
                  .slice(0, 6)
                  .map(
                    (r) => `
                  <div class="p-3.5 rounded-2xl fj-surface-2 space-y-1.5">
                    <div class="flex items-center justify-between">
                      <span class="font-mono-num font-bold">${escapeHtml(r.dateISO)}</span>
                      ${
                        r.painReported
                          ? '<span class="px-2 py-0.5 rounded-full bg-red-500/20 text-red-500 dark:text-red-300 text-[10px] font-bold">Pain Flagged</span>'
                          : '<span class="px-2 py-0.5 rounded-full bg-[#B9F43A]/20 text-[#658C0A] dark:text-[#B9F43A] text-[10px] font-bold">Checked In</span>'
                      }
                    </div>
                    <p class="font-mono-num text-[var(--fj-muted)]">Soreness: ${r.sorenessLevel}/5 · Fatigue: ${r.fatigueLevel}/5</p>
                    ${r.notes ? `<p class="text-[var(--fj-muted)]">${escapeHtml(r.notes)}</p>` : ''}
                  </div>
                `
                  )
                  .join('')}
              </div>
            `
            : `<p class="text-xs text-[var(--fj-muted)] py-4 text-center rounded-xl fj-surface-2">No recovery check-ins logged yet. Checking in helps FitJourney propose smarter deload weeks.</p>`
        }
      </div>
    </div>
  `;
}

export function renderHistorySection({ fj, metrics }) {
  const milestones = [
    {
      title: 'First Step',
      desc: 'Complete 1 structured workout',
      earned: metrics.totalWorkouts >= 1,
    },
    {
      title: '3-Day Momentum',
      desc: 'Build a 3-day workout streak',
      earned: metrics.currentStreak >= 3,
    },
    {
      title: 'Consistency Club',
      desc: 'Complete 5 total workouts',
      earned: metrics.totalWorkouts >= 5,
    },
    {
      title: 'Body Tracker',
      desc: 'Log a body measurement check-in',
      earned: (fj.bodyMeasurements || []).length >= 1,
    },
    {
      title: 'Recovery Mindful',
      desc: 'Complete a recovery check-in',
      earned: (fj.recoveryLogs || []).length >= 1,
    },
  ];

  return `
    <div class="space-y-5">
      <div>
        <p class="text-xs font-semibold uppercase tracking-wider text-[#658C0A] dark:text-[#B9F43A]">
          Consistency Without Guilt
        </p>
        <h1 class="font-display text-2xl font-bold mt-0.5">Workout History, Calendar &amp; Milestones</h1>
      </div>

      <!-- This Week Calendar Status Breakdown -->
      <div class="fj-card p-5 space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h2 class="font-display text-lg font-bold">Current Week Schedule Status</h2>
          <div class="flex flex-wrap gap-2 text-[11px]">
            <span class="px-2 py-0.5 rounded bg-[#B9F43A] text-[#080D0A] font-semibold">Completed</span>
            <span class="px-2 py-0.5 rounded fj-surface-2">Planned</span>
            <span class="px-2 py-0.5 rounded bg-amber-500/15 text-amber-600 dark:text-amber-300">Missed (No Guilt)</span>
            <span class="px-2 py-0.5 rounded fj-surface-2 opacity-70">Rest</span>
          </div>
        </div>
        <div class="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
          ${metrics.weeklyCalendar
            .map(
              (d) => `
            <div class="p-3 rounded-2xl border ${
              d.status === 'completed'
                ? 'bg-[#B9F43A]/15 border-[#B9F43A]'
                : d.status === 'missed'
                  ? 'bg-amber-500/10 border-amber-500/30'
                  : 'fj-surface-2'
            }">
              <div class="flex items-center justify-between text-xs font-bold">
                <span>${d.dayName}</span>
                <span class="font-mono-num">${d.dayNumber}</span>
              </div>
              <p class="text-[11px] font-medium mt-1.5 line-clamp-2">${escapeHtml(d.title)}</p>
              <p class="text-[10px] uppercase tracking-wider mt-1 font-semibold text-[var(--fj-muted)]">${escapeHtml(d.status)}</p>
            </div>
          `
            )
            .join('')}
        </div>
      </div>

      <!-- Milestones -->
      <div class="fj-card p-5 space-y-3">
        <h2 class="font-display text-lg font-bold">Milestones &amp; Achievements</h2>
        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          ${milestones
            .map(
              (m) => `
            <div class="p-3.5 rounded-2xl border ${
              m.earned ? 'bg-[#B9F43A]/15 border-[#B9F43A]' : 'fj-surface-2 opacity-65'
            }">
              <p class="text-xs font-bold">${m.earned ? '✓ ' : ''}${escapeHtml(m.title)}</p>
              <p class="text-[11px] text-[var(--fj-muted)] mt-1">${escapeHtml(m.desc)}</p>
            </div>
          `
            )
            .join('')}
        </div>
      </div>

      <!-- Workout Log Feed -->
      <div class="fj-card p-5 space-y-3">
        <h2 class="font-display text-lg font-bold">Completed Sessions (${fj.workoutLogs.length})</h2>
        ${
          fj.workoutLogs.length > 0
            ? `
              <div class="space-y-2.5">
                ${fj.workoutLogs
                  .map(
                    (log) => `
                  <div class="p-3.5 rounded-2xl fj-surface-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                    <div>
                      <p class="font-bold text-sm">${escapeHtml(log.title)}</p>
                      <p class="text-[var(--fj-muted)] font-mono-num mt-0.5">
                        ${escapeHtml(log.dateISO)} · ${log.durationMinutes} min · ~${log.estimatedCalories} est. kcal · ${(log.exercises || []).length} exercises
                      </p>
                    </div>
                    <span class="px-2.5 py-1 rounded-full fj-card capitalize self-start sm:self-center">
                      Effort: ${escapeHtml((log.difficultyFeedback || 'just_right').replace(/_/g, ' '))}
                    </span>
                  </div>
                `
                  )
                  .join('')}
              </div>
            `
            : `<p class="text-xs text-[var(--fj-muted)] py-6 text-center rounded-xl fj-surface-2">No workout sessions recorded yet. Start a workout from Overview or My Plan to build your history.</p>`
        }
      </div>
    </div>
  `;
}

export function renderFitnessProfileSection({ state, fj }) {
  const bio = state.profile.biometrics;
  const assets = getFitJourneyAssets(bio.gender);
  const prefs = fj.emailPreferences || {};
  const recipientEmail = prefs.recipientEmail || state.profile.email || '';

  const workflows = [
    { key: 'weeklyWorkoutPlan', apiType: 'weekly_workout_plan', label: 'Weekly Workout Plan Email', desc: 'Send your structured 7-day plan at the start of the week.' },
    { key: 'workoutReminder', apiType: 'workout_reminder', label: 'Scheduled Workout Reminder', desc: 'Gentle reminder before your planned training session.' },
    { key: 'weeklyProgressReport', apiType: 'weekly_progress_report', label: 'Weekly Progress Report', desc: 'Summary of completed workouts, active minutes, and estimated burn.' },
    { key: 'missedWorkoutReminder', apiType: 'missed_workout_reminder', label: 'Supportive Missed-Workout Check-In', desc: 'Zero-guilt encouragement to resume cleanly on your next training day.' },
    { key: 'adaptivePlanUpdate', apiType: 'adaptive_plan_update', label: 'Adaptive Plan Proposal Notice', desc: 'Notification when a new weekly adjustment proposal is ready for review.' },
  ];

  return `
    <div class="space-y-5">
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <p class="text-xs font-semibold uppercase tracking-wider text-[#658C0A] dark:text-[#B9F43A]">
            Fitness Settings &amp; Optional Automation
          </p>
          <h1 class="font-display text-2xl font-bold mt-0.5">FitJourney Profile &amp; Email Workflows</h1>
        </div>
        <button type="button" data-fj-rerun-onboarding class="px-4 py-2 rounded-xl text-xs fj-cta-btn">
          Edit Fitness Setup Wizard
        </button>
      </div>

      <!-- Gender Asset Sync Preview Card -->
      <div class="fj-card p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div class="flex items-center gap-4">
          ${renderUserAvatar(state.profile, {
            sizeClass: 'w-16 h-16',
            roundedClass: 'rounded-full',
            textClass: 'font-display text-lg font-bold',
            bgClass: 'bg-[#1A251D] text-[#B9F43A]',
            borderClass: 'border border-[#B9F43A]/50',
            fallbackImageUrl: assets.avatarImage,
            alt: state.profile.name || assets.genderLabel,
            dataAttr: 'data-fj-profile-avatar',
          })}
          <div>
            <p class="text-xs font-semibold text-[#658C0A] dark:text-[#B9F43A]">${assets.genderLabel} Active</p>
            <h2 class="font-display text-lg font-bold">${escapeHtml(state.profile.name)}</h2>
            <p class="text-xs text-[var(--fj-muted)] mt-0.5">
              Synced automatically with NutriSense Profile gender (<span class="capitalize font-semibold">${escapeHtml(bio.gender)}</span>). Changing gender in Profile updates all FitJourney heroes, demonstrations, and Front/Back body maps immediately.
            </p>
          </div>
        </div>
        <button type="button" data-nav="profile" class="px-4 py-2 rounded-xl text-xs font-semibold fj-surface-2 hover:border-[#B9F43A] shrink-0">
          Open NutriSense Profile →
        </button>
      </div>

      <!-- Current Fitness Summary -->
      <div class="fj-card p-5 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
        <div class="fj-surface-2 rounded-xl p-3">
          <p class="text-[var(--fj-muted)]">Experience</p>
          <p class="font-bold capitalize mt-0.5">${escapeHtml(fj.fitnessProfile?.experienceLevel || 'beginner')}</p>
        </div>
        <div class="fj-surface-2 rounded-xl p-3">
          <p class="text-[var(--fj-muted)]">Workout Days</p>
          <p class="font-bold mt-0.5">${(fj.fitnessProfile?.preferredDays || []).join(', ') || 'Not set'}</p>
        </div>
        <div class="fj-surface-2 rounded-xl p-3">
          <p class="text-[var(--fj-muted)]">Session Length</p>
          <p class="font-mono-num font-bold mt-0.5">${fj.fitnessProfile?.availableMinutes || 30} min</p>
        </div>
        <div class="fj-surface-2 rounded-xl p-3">
          <p class="text-[var(--fj-muted)]">Equipment</p>
          <p class="font-bold mt-0.5">${escapeHtml(EQUIPMENT_OPTIONS.find((e) => e.id === fj.fitnessProfile?.equipment)?.label || 'No Equipment')}</p>
        </div>
      </div>

      <!-- Phase 3: Optional n8n + Gmail Email Automation Preferences -->
      <div class="fj-card p-5 space-y-4">
        <div>
          <p class="text-xs font-semibold uppercase tracking-wider text-[#658C0A] dark:text-[#B9F43A]">
            Phase 3 · Optional n8n + Gmail Automation
          </p>
          <h2 class="font-display text-lg font-bold mt-0.5">Email Reminder &amp; Report Preferences</h2>
          <p class="text-xs text-[var(--fj-muted)] mt-1">
            Opt in to automated email summaries via <code class="font-mono-num">/api/fitjourney-automation</code>. Live Gmail sending activates once server-side <code class="font-mono-num">N8N_WEBHOOK_BASE_URL</code> is configured.
          </p>
        </div>

        <form id="fj-email-prefs-form" class="space-y-4 text-xs">
          <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label class="block font-semibold mb-1" for="fj-email-addr">Recipient Email</label>
              <input id="fj-email-addr" name="recipientEmail" type="email" value="${escapeHtml(recipientEmail)}" placeholder="you@example.com" class="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#0B120D] border border-zinc-300 dark:border-[#243629]" />
            </div>
            <div>
              <label class="block font-semibold mb-1" for="fj-email-tz">Timezone</label>
              <select id="fj-email-tz" name="timezone" class="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#0B120D] border border-zinc-300 dark:border-[#243629]">
                ${['Asia/Dhaka', 'UTC', 'America/New_York', 'America/Los_Angeles', 'Europe/London', 'Asia/Singapore']
                  .map((tz) => `<option value="${tz}" ${(prefs.timezone || 'Asia/Dhaka') === tz ? 'selected' : ''}>${tz}</option>`)
                  .join('')}
              </select>
            </div>
            <div>
              <label class="block font-semibold mb-1" for="fj-email-time">Reminder Time</label>
              <input id="fj-email-time" name="reminderTime" type="time" value="${escapeHtml(prefs.reminderTime || '07:30')}" class="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#0B120D] border border-zinc-300 dark:border-[#243629] font-mono-num" />
            </div>
          </div>

          <div class="space-y-2">
            ${workflows
              .map(
                (wf) => `
              <div class="p-3 rounded-xl fj-surface-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <label class="flex items-start gap-2.5 cursor-pointer flex-1">
                  <input type="checkbox" name="${wf.key}" ${prefs[wf.key] ? 'checked' : ''} class="mt-0.5 accent-[#B9F43A]" />
                  <span>
                    <strong class="block">${wf.label}</strong>
                    <span class="text-[11px] text-[var(--fj-muted)]">${wf.desc}</span>
                  </span>
                </label>
                <button
                  type="button"
                  data-fj-test-workflow="${wf.apiType}"
                  class="px-3 py-1.5 rounded-lg text-[11px] font-semibold fj-card hover:border-[#B9F43A] shrink-0 self-start sm:self-center"
                >
                  Test Dispatch
                </button>
              </div>
            `
              )
              .join('')}
          </div>

          <button type="submit" class="px-5 py-2.5 rounded-xl text-xs fj-cta-btn">Save Email Automation Preferences</button>
        </form>

        ${
          (fj.emailDeliveries || []).length > 0
            ? `
              <div class="pt-3 border-t border-[var(--fj-border)] space-y-2">
                <p class="text-xs font-bold uppercase tracking-wider text-[var(--fj-muted)]">Recent Automation Dispatch Log</p>
                <div class="space-y-1.5 text-xs">
                  ${fj.emailDeliveries
                    .slice(0, 5)
                    .map(
                      (d) => `
                    <div class="p-2.5 rounded-xl fj-surface-2 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                      <div>
                        <span class="font-mono-num font-semibold">${escapeHtml(d.workflowType)}</span>
                        <span class="text-[var(--fj-muted)] ml-2">${escapeHtml(d.responseMessage)}</span>
                      </div>
                      <span class="font-mono-num text-[11px] uppercase font-bold ${
                        d.status === 'sent' ? 'text-[#658C0A] dark:text-[#B9F43A]' : 'text-amber-600 dark:text-amber-300'
                      }">${escapeHtml(d.status)}</span>
                    </div>
                  `
                    )
                    .join('')}
                </div>
              </div>
            `
            : ''
        }
      </div>
    </div>
  `;
}
