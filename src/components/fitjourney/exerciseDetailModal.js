/**
 * NutriSense FitJourney — Exercise Detail Modal (Form & Safety)
 * Displays real exercise photograph with Start/Finish Position toggle, gender-isolated media resolution,
 * muscles, starting position, step-by-step instructions, correct form cues, common mistakes,
 * safety notes, and clickable alternative exercises.
 */

import { getExerciseById } from '../../data/fitjourneyExercises.js';
import { getFitJourneyAssets, resolveExerciseMedia } from '../../utils/fitjourneyAssets.js';
import { getExerciseMediaMap } from '../../services/fitjourneyMedia.js';
import { escapeHtml } from '../../utils/fitjourneyEngine.js';

export function renderExerciseDetailModal({ exerciseId, gender, positionMode = 'start' }) {
  if (!exerciseId) return '';
  const ex = getExerciseById(exerciseId);
  if (!ex) return '';

  const assets = getFitJourneyAssets(gender);
  const media = resolveExerciseMedia(ex, gender, getExerciseMediaMap());
  const showingFinish = positionMode === 'finish' && media.hasSecondaryPosition && Boolean(media.secondaryUrl);
  const activePhotoUrl = showingFinish ? media.secondaryUrl : media.primaryUrl;
  const altExercises = (ex.alternatives || []).map((id) => getExerciseById(id)).filter(Boolean);

  return `
    <div
      class="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto modal-backdrop-enter"
      data-fj-close-ex-modal-backdrop
      role="dialog"
      aria-modal="true"
      aria-label="${escapeHtml(ex.name)} details"
    >
      <div class="w-full max-w-2xl bg-white dark:bg-[#111914] text-zinc-900 dark:text-[#F4F7F2] border border-zinc-200 dark:border-[#B9F43A]/30 rounded-3xl overflow-hidden shadow-2xl modal-card-enter my-auto">
        <div class="p-5 border-b border-zinc-200 dark:border-[#75D66D]/20 flex items-start justify-between gap-3">
          <div>
            <p class="text-xs font-semibold text-[#658C0A] dark:text-[#B9F43A]">
              ${escapeHtml(ex.category)} · ${escapeHtml(ex.difficulty)} · MET ${ex.metValue}
            </p>
            <h2 class="font-display text-xl font-bold mt-0.5">${escapeHtml(ex.name)}</h2>
          </div>
          <button
            type="button"
            data-fj-close-ex-modal
            aria-label="Close exercise details"
            class="w-9 h-9 rounded-full flex items-center justify-center bg-zinc-100 dark:bg-[#1A251D] hover:bg-zinc-200 dark:hover:bg-[#25362A] text-sm font-bold shrink-0"
          >
            ✕
          </button>
        </div>

        <div class="p-5 max-h-[75vh] overflow-y-auto space-y-5 text-sm">
          <div class="grid grid-cols-1 sm:grid-cols-12 gap-4 items-start">
            <div class="sm:col-span-6 space-y-2.5">
              <div class="fj-ex-photo-frame rounded-2xl border border-[#75D66D]/25 h-48 sm:h-52 w-full">
                <img
                  src="${escapeHtml(activePhotoUrl)}"
                  alt="${escapeHtml(ex.name)} — ${showingFinish ? 'Finish' : 'Start'} position (${assets.genderLabel})"
                  referrerpolicy="no-referrer"
                  onerror="this.onerror=null;this.src='${escapeHtml(media.fallbackUrl)}';"
                  class="w-full h-full object-cover object-center"
                />
                <div class="fj-ex-photo-vignette"></div>
                <span class="absolute bottom-2.5 left-3 text-[11px] font-semibold text-[#F4F7F2] drop-shadow">
                  ${showingFinish ? 'Finish Position' : 'Start Position'}
                </span>
              </div>
              ${
                media.hasSecondaryPosition
                  ? `
                    <div class="flex items-center gap-1.5 p-1 rounded-xl bg-zinc-100 dark:bg-[#0B120D] border border-zinc-200 dark:border-[#243629]" role="group" aria-label="Movement position toggle">
                      <button
                        type="button"
                        data-fj-modal-pos="start"
                        aria-pressed="${!showingFinish ? 'true' : 'false'}"
                        class="flex-1 py-1.5 px-2.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
                          !showingFinish
                            ? 'bg-[#B9F43A] text-[#080D0A]'
                            : 'text-zinc-600 dark:text-[#A7B0A5] hover:text-zinc-900 dark:hover:text-[#F4F7F2]'
                        }"
                      >
                        Start Position
                      </button>
                      <button
                        type="button"
                        data-fj-modal-pos="finish"
                        aria-pressed="${showingFinish ? 'true' : 'false'}"
                        class="flex-1 py-1.5 px-2.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
                          showingFinish
                            ? 'bg-[#B9F43A] text-[#080D0A]'
                            : 'text-zinc-600 dark:text-[#A7B0A5] hover:text-zinc-900 dark:hover:text-[#F4F7F2]'
                        }"
                      >
                        Finish Position
                      </button>
                    </div>
                  `
                  : ''
              }
            </div>

            <div class="sm:col-span-6 space-y-2.5 text-xs">
              <p class="text-zinc-600 dark:text-[#A7B0A5]">
                <strong class="text-zinc-900 dark:text-[#F4F7F2]">Primary Muscle:</strong>
                <span class="capitalize font-semibold text-[#658C0A] dark:text-[#B9F43A]">${escapeHtml(ex.primaryMuscle)}</span>
              </p>
              ${
                (ex.secondaryMuscles || []).length > 0
                  ? `
                    <p class="text-zinc-600 dark:text-[#A7B0A5]">
                      <strong class="text-zinc-900 dark:text-[#F4F7F2]">Secondary:</strong>
                      <span class="capitalize">${(ex.secondaryMuscles || []).map((m) => escapeHtml(m)).join(' · ')}</span>
                    </p>
                  `
                  : ''
              }
              <p class="text-zinc-600 dark:text-[#A7B0A5]">
                <strong class="text-zinc-900 dark:text-[#F4F7F2]">Default Prescription:</strong>
                <span class="font-mono-num">${ex.defaultSets} sets × ${ex.defaultReps ? `${ex.defaultReps} reps` : `${ex.defaultDurationSec}s`} · Rest ${ex.defaultRestSec}s</span>
              </p>
              <p class="text-zinc-600 dark:text-[#A7B0A5]">
                <strong class="text-zinc-900 dark:text-[#F4F7F2]">Equipment:</strong>
                <span class="capitalize">${escapeHtml(ex.equipment.replace(/_/g, ' '))}</span>
              </p>
              <p class="text-zinc-600 dark:text-[#A7B0A5]">
                <strong class="text-zinc-900 dark:text-[#F4F7F2]">View Profile:</strong>
                <span>${escapeHtml(assets.genderLabel)}</span>
              </p>
            </div>
          </div>

          <div class="rounded-2xl p-4 bg-zinc-50 dark:bg-[#1A251D]/70 border border-zinc-200 dark:border-[#75D66D]/15">
            <p class="text-xs font-bold text-[#658C0A] dark:text-[#B9F43A] mb-1">Starting Position</p>
            <p class="text-xs leading-relaxed text-zinc-700 dark:text-[#F4F7F2]">${escapeHtml(ex.startingPosition)}</p>
          </div>

          <div>
            <p class="text-xs font-bold text-zinc-500 dark:text-[#A7B0A5] mb-2">Step-by-Step Instructions</p>
            <ol class="space-y-1.5 list-decimal list-inside text-xs leading-relaxed text-zinc-700 dark:text-[#F4F7F2]">
              ${(ex.instructions || []).map((step) => `<li>${escapeHtml(step)}</li>`).join('')}
            </ol>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div class="rounded-2xl p-3.5 bg-emerald-500/10 border border-emerald-500/25 space-y-1.5">
              <p class="font-bold text-emerald-700 dark:text-[#75D66D]">✓ Correct Form Cues</p>
              <ul class="space-y-1 list-disc list-inside text-zinc-700 dark:text-[#F4F7F2]">
                ${(ex.correctForm || []).map((c) => `<li>${escapeHtml(c)}</li>`).join('')}
              </ul>
            </div>
            <div class="rounded-2xl p-3.5 bg-amber-500/10 border border-amber-500/25 space-y-1.5">
              <p class="font-bold text-amber-700 dark:text-amber-300">! Common Mistakes</p>
              <ul class="space-y-1 list-disc list-inside text-zinc-700 dark:text-[#F4F7F2]">
                ${(ex.commonMistakes || []).map((m) => `<li>${escapeHtml(m)}</li>`).join('')}
              </ul>
            </div>
          </div>

          <div class="rounded-2xl p-3.5 bg-zinc-100 dark:bg-[#0B120D] border border-zinc-200 dark:border-[#243629] text-xs">
            <strong class="text-[#658C0A] dark:text-[#B9F43A]">Safety Note:</strong>
            <span class="text-zinc-700 dark:text-[#A7B0A5]"> ${escapeHtml(ex.safetyNotes)}</span>
          </div>

          ${
            altExercises.length > 0
              ? `
                <div>
                  <p class="text-xs font-bold text-zinc-500 dark:text-[#A7B0A5] mb-2">Alternative Exercises</p>
                  <div class="flex flex-wrap gap-2">
                    ${altExercises
                      .map(
                        (alt) => `
                      <button
                        type="button"
                        data-fj-open-ex="${alt.id}"
                        class="px-3 py-1.5 rounded-xl text-xs font-semibold bg-zinc-100 dark:bg-[#1A251D] hover:border-[#B9F43A] border border-zinc-200 dark:border-[#75D66D]/20"
                      >
                        ${escapeHtml(alt.name)} →
                      </button>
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
    </div>
  `;
}
