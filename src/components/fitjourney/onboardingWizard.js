/**
 * NutriSense FitJourney — Multi-Step Fitness Profile & Readiness Onboarding Wizard
 * Reuses existing NutriSense profile & biometrics; adds fitness preferences & readiness screening.
 */

import { EQUIPMENT_OPTIONS, LIMITATION_OPTIONS } from '../../data/fitjourneyExercises.js';
import {
  FIT_DAYS,
  escapeHtml,
  evaluateReadinessScreening,
} from '../../utils/fitjourneyEngine.js';
import { getFitJourneyAssets } from '../../utils/fitjourneyAssets.js';
import { renderUserAvatar } from '../../utils/avatar.js';

export function renderOnboardingWizard({ state, draft, step = 1 }) {
  const bio = state.profile.biometrics;
  const assets = getFitJourneyAssets(bio.gender);
  const readinessEval = evaluateReadinessScreening(draft.readiness, draft.limitations);

  const goalLabelMap = {
    lose: 'Fat Loss',
    maintain: 'Maintain Weight',
    recomp: 'Body Recomposition',
    gain: 'Lean Muscle Gain',
  };

  const steps = [
    { num: 1, label: 'NutriSense Profile' },
    { num: 2, label: 'Schedule & Gear' },
    { num: 3, label: 'Readiness & Safety' },
    { num: 4, label: 'Generate Plan' },
  ];

  let bodyHtml = '';

  if (step === 1) {
    bodyHtml = `
      <div class="space-y-4">
        <div class="flex flex-col sm:flex-row sm:items-center gap-4 p-4 rounded-2xl fj-surface-2">
          ${renderUserAvatar(state.profile, {
            sizeClass: 'w-16 h-16',
            roundedClass: 'rounded-full',
            textClass: 'font-display text-lg font-bold',
            bgClass: 'bg-[#1A251D] text-[#B9F43A]',
            borderClass: 'border border-[#B9F43A]/40',
            fallbackImageUrl: assets.avatarImage,
            alt: state.profile.name || assets.genderLabel,
          })}
          <div class="min-w-0">
            <p class="text-xs font-semibold uppercase tracking-wider text-[#658C0A] dark:text-[#B9F43A]">Synced from Your NutriSense Profile</p>
            <h3 class="font-display text-lg font-bold truncate">${escapeHtml(state.profile.name)}</h3>
            <p class="text-xs text-[var(--fj-muted)]">
              ${assets.genderLabel} · Visuals &amp; anatomical body maps automatically match your profile gender.
            </p>
          </div>
          <button type="button" data-nav="profile" class="sm:ml-auto text-xs font-semibold underline underline-offset-4 text-[#658C0A] dark:text-[#B9F43A] shrink-0">
            Edit in Profile
          </button>
        </div>

        <div class="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div class="fj-surface-2 rounded-xl p-3">
            <p class="text-[11px] text-[var(--fj-muted)]">Age &amp; Gender</p>
            <p class="font-mono-num text-sm font-bold mt-0.5 capitalize">${bio.age} yrs · ${escapeHtml(bio.gender)}</p>
          </div>
          <div class="fj-surface-2 rounded-xl p-3">
            <p class="text-[11px] text-[var(--fj-muted)]">Height &amp; Weight</p>
            <p class="font-mono-num text-sm font-bold mt-0.5">${bio.heightCm} cm · ${bio.weightKg} kg</p>
          </div>
          <div class="fj-surface-2 rounded-xl p-3">
            <p class="text-[11px] text-[var(--fj-muted)]">Activity Level</p>
            <p class="text-sm font-bold mt-0.5 capitalize">${escapeHtml(bio.activityLevel)} (${escapeHtml(bio.jobType)})</p>
          </div>
          <div class="fj-surface-2 rounded-xl p-3">
            <p class="text-[11px] text-[var(--fj-muted)]">Fitness Goal</p>
            <p class="text-sm font-bold mt-0.5 text-[#658C0A] dark:text-[#B9F43A]">${goalLabelMap[bio.goal] || 'Balanced Fitness'}</p>
          </div>
        </div>

        <div class="fj-surface-2 rounded-xl p-4">
          <label class="block text-xs font-semibold mb-1.5" for="fj-ob-target-weight">
            Optional Target Weight (kg)
          </label>
          <input
            id="fj-ob-target-weight"
            type="number"
            step="0.5"
            min="25"
            max="300"
            value="${draft.targetWeightKg ?? ''}"
            placeholder="e.g. ${Math.max(45, Math.round(bio.weightKg - 4))}"
            class="w-full sm:w-56 px-3.5 py-2 rounded-xl text-sm bg-white dark:bg-[#0B120D] border border-zinc-300 dark:border-[#243629] focus:outline-none focus:border-[#B9F43A]"
          />
          <p class="text-[11px] text-[var(--fj-muted)] mt-1.5">
            Leave blank if you prefer focusing purely on strength, consistency, and energy.
          </p>
        </div>
      </div>
    `;
  } else if (step === 2) {
    bodyHtml = `
      <div class="space-y-5">
        <div>
          <label class="block text-xs font-semibold uppercase tracking-wider text-[var(--fj-muted)] mb-2">
            Fitness Experience Level
          </label>
          <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            ${[
              { id: 'beginner', title: 'Beginner', desc: 'Foundational patterns, 2–3 sets, form-first pacing' },
              { id: 'intermediate', title: 'Intermediate', desc: 'Consistent training, progressive compound volume' },
              { id: 'advanced', title: 'Advanced', desc: 'Higher structured sets, stronger conditioning load' },
            ]
              .map(
                (opt) => `
              <button
                type="button"
                data-fj-ob-exp="${opt.id}"
                class="text-left p-3.5 rounded-xl border transition-colors ${
                  draft.experienceLevel === opt.id
                    ? 'bg-[#B9F43A]/15 border-[#B9F43A] text-[var(--fj-text)]'
                    : 'fj-surface-2 hover:border-[#75D66D]/50'
                }"
              >
                <p class="text-sm font-bold">${opt.title}</p>
                <p class="text-[11px] text-[var(--fj-muted)] mt-0.5">${opt.desc}</p>
              </button>
            `
              )
              .join('')}
          </div>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label class="block text-xs font-semibold uppercase tracking-wider text-[var(--fj-muted)] mb-2">
              Preferred Workout Days (keep ≥1 rest day)
            </label>
            <div class="flex flex-wrap gap-2">
              ${FIT_DAYS.map((day) => {
                const active = (draft.preferredDays || []).includes(day);
                return `
                  <button
                    type="button"
                    data-fj-ob-day="${day}"
                    class="w-11 h-10 rounded-xl text-xs font-bold border transition-colors ${
                      active
                        ? 'bg-[#B9F43A] text-[#080D0A] border-[#B9F43A]'
                        : 'fj-surface-2 text-[var(--fj-muted)] hover:text-[var(--fj-text)]'
                    }"
                  >${day}</button>
                `;
              }).join('')}
            </div>
          </div>

          <div>
            <label class="block text-xs font-semibold uppercase tracking-wider text-[var(--fj-muted)] mb-2">
              Available Time Per Session
            </label>
            <div class="flex flex-wrap gap-2">
              ${[20, 30, 45, 60]
                .map((m) => {
                  const active = Number(draft.availableMinutes) === m;
                  return `
                    <button
                      type="button"
                      data-fj-ob-mins="${m}"
                      class="px-3.5 h-10 rounded-xl text-xs font-bold font-mono-num border transition-colors ${
                        active
                          ? 'bg-[#B9F43A] text-[#080D0A] border-[#B9F43A]'
                          : 'fj-surface-2 text-[var(--fj-muted)] hover:text-[var(--fj-text)]'
                      }"
                    >${m} min</button>
                  `;
                })
                .join('')}
            </div>
          </div>
        </div>

        <div>
          <label class="block text-xs font-semibold uppercase tracking-wider text-[var(--fj-muted)] mb-2">
            Available Equipment
          </label>
          <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            ${EQUIPMENT_OPTIONS.map((eq) => {
              const active = draft.equipment === eq.id;
              return `
                <button
                  type="button"
                  data-fj-ob-equip="${eq.id}"
                  class="text-left px-3.5 py-2.5 rounded-xl text-xs font-semibold border transition-colors ${
                    active
                      ? 'bg-[#B9F43A]/15 border-[#B9F43A] text-[var(--fj-text)]'
                      : 'fj-surface-2 text-[var(--fj-muted)] hover:text-[var(--fj-text)]'
                  }"
                >${escapeHtml(eq.label)}</button>
              `;
            }).join('')}
          </div>
        </div>
      </div>
    `;
  } else if (step === 3) {
    bodyHtml = `
      <div class="space-y-5">
        <div>
          <p class="text-xs font-semibold uppercase tracking-wider text-[var(--fj-muted)] mb-2">
            Joint Sensitivities &amp; Physical Limitations (Optional)
          </p>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
            ${LIMITATION_OPTIONS.map((lim) => {
              const checked = (draft.limitations || []).includes(lim.id);
              return `
                <label class="flex items-start gap-2.5 p-3 rounded-xl fj-surface-2 cursor-pointer text-xs">
                  <input type="checkbox" data-fj-ob-lim="${lim.id}" ${checked ? 'checked' : ''} class="mt-0.5 accent-[#B9F43A]" />
                  <span>${escapeHtml(lim.label)}</span>
                </label>
              `;
            }).join('')}
          </div>
        </div>

        <div class="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 space-y-2.5">
          <p class="text-xs font-bold uppercase tracking-wider text-amber-600 dark:text-amber-300">
            Exercise-Readiness Safety Check (PAR-Q)
          </p>
          <p class="text-xs text-[var(--fj-muted)]">
            Check any statement that applies to you. FitJourney automatically caps intensity when medical clearance is advised.
          </p>
          ${[
            { key: 'chestPain', label: 'I experience chest pain or pressure during physical activity.' },
            { key: 'dizziness', label: 'I frequently experience dizziness, lightheadedness, or balance loss when exercising.' },
            { key: 'doctorAdvisedLimit', label: 'A doctor has advised me to restrict exercise or only perform supervised activity.' },
            { key: 'jointInjury', label: 'I currently have an active joint or muscular injury requiring low-impact modifications.' },
          ]
            .map(
              (q) => `
            <label class="flex items-start gap-2.5 text-xs cursor-pointer">
              <input type="checkbox" data-fj-ob-readiness="${q.key}" ${draft.readiness?.[q.key] ? 'checked' : ''} class="mt-0.5 accent-[#B9F43A]" />
              <span>${escapeHtml(q.label)}</span>
            </label>
          `
            )
            .join('')}
        </div>

        ${
          readinessEval.warnings.length > 0
            ? `
              <div class="rounded-xl p-3.5 text-xs border ${
                readinessEval.level === 'medical_review_required'
                  ? 'border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-300'
                  : 'border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-200'
              }">
                ${escapeHtml(readinessEval.warnings[0])}
              </div>
            `
            : ''
        }
      </div>
    `;
  } else {
    const equipLabel =
      EQUIPMENT_OPTIONS.find((e) => e.id === draft.equipment)?.label || draft.equipment;
    bodyHtml = `
      <div class="space-y-4">
        <div class="fj-hero-banner rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <p class="text-xs font-semibold uppercase tracking-wider text-[#B9F43A]">Ready to Build Your Week</p>
            <h3 class="font-display text-xl font-bold mt-1">Structured 7-Day FitJourney Program</h3>
            <p class="text-xs text-[#A7B0A5] mt-1">
              Deterministic warm-ups, safety-checked strength &amp; cardio progressions, cool-downs, and dedicated rest days.
            </p>
          </div>
          ${renderUserAvatar(state.profile, {
            sizeClass: 'w-16 h-16',
            roundedClass: 'rounded-full',
            textClass: 'font-display text-lg font-bold',
            bgClass: 'bg-[#1A251D] text-[#B9F43A]',
            borderClass: 'border border-[#B9F43A]/50',
            fallbackImageUrl: assets.avatarImage,
            alt: state.profile.name || assets.genderLabel,
          })}
        </div>

        <div class="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div class="fj-surface-2 rounded-xl p-3">
            <p class="text-[var(--fj-muted)]">Level</p>
            <p class="font-bold capitalize mt-0.5">${escapeHtml(draft.experienceLevel)}</p>
          </div>
          <div class="fj-surface-2 rounded-xl p-3">
            <p class="text-[var(--fj-muted)]">Schedule</p>
            <p class="font-bold mt-0.5">${(draft.preferredDays || []).join(', ')}</p>
          </div>
          <div class="fj-surface-2 rounded-xl p-3">
            <p class="text-[var(--fj-muted)]">Session Length</p>
            <p class="font-mono-num font-bold mt-0.5">${draft.availableMinutes} min</p>
          </div>
          <div class="fj-surface-2 rounded-xl p-3">
            <p class="text-[var(--fj-muted)]">Equipment</p>
            <p class="font-bold mt-0.5 truncate">${escapeHtml(equipLabel)}</p>
          </div>
        </div>

        ${
          readinessEval.warnings.length > 0
            ? `<div class="rounded-xl p-3.5 text-xs border border-amber-500/40 bg-amber-500/10">${escapeHtml(readinessEval.warnings[0])}</div>`
            : `<div class="rounded-xl p-3.5 text-xs border border-[#B9F43A]/30 bg-[#B9F43A]/10">Readiness check cleared. Your daily NutriSense nutrition targets stay strictly separate from estimated exercise burn.</div>`
        }
      </div>
    `;
  }

  return `
    <div class="fj-card-glow p-5 sm:p-6 space-y-6">
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <p class="text-xs font-semibold uppercase tracking-wider text-[#658C0A] dark:text-[#B9F43A]">
            NutriSense FitJourney Setup
          </p>
          <h2 class="font-display text-xl sm:text-2xl font-bold mt-0.5">
            Personalize Your Weekly Training Plan
          </h2>
        </div>
        <span class="text-xs font-mono-num font-semibold text-[var(--fj-muted)]">Step ${step} of 4</span>
      </div>

      <!-- Step Indicator -->
      <div class="grid grid-cols-4 gap-2">
        ${steps
          .map(
            (s) => `
          <div class="space-y-1.5">
            <div class="h-1.5 rounded-full ${s.num <= step ? 'bg-[#B9F43A]' : 'bg-zinc-300 dark:bg-[#223026]'}"></div>
            <p class="text-[11px] font-medium truncate ${s.num === step ? 'text-[var(--fj-text)] font-semibold' : 'text-[var(--fj-muted)]'}">
              ${s.num}. ${s.label}
            </p>
          </div>
        `
          )
          .join('')}
      </div>

      ${bodyHtml}

      <div class="flex items-center justify-between gap-3 pt-2 border-t border-[var(--fj-border)]">
        <button
          type="button"
          data-fj-ob-prev
          ${step === 1 ? 'disabled' : ''}
          class="px-4 py-2.5 rounded-xl text-xs font-semibold fj-surface-2 disabled:opacity-40"
        >
          ← Back
        </button>

        ${
          step < 4
            ? `
              <button
                type="button"
                data-fj-ob-next
                class="px-5 py-2.5 rounded-xl text-xs fj-cta-btn"
              >
                Continue →
              </button>
            `
            : `
              <button
                type="button"
                data-fj-ob-finish
                class="px-5 py-2.5 rounded-xl text-xs fj-cta-btn"
              >
                Generate My FitJourney Plan
              </button>
            `
        }
      </div>
    </div>
  `;
}
