// Interactive "Weekly NutriCard Studio" Modal Component
// Renders live High-DPI HTML5 2D Canvas preview with instant Theme, Format, Privacy, QR, & Sample toggles,
// plus 1-tap Share to Story (Web Share API Level 2), Download HD PNG, and Copy Share Caption.

import { icon } from './icons.js';
import { store } from '../state/store.js';
import { showToast } from './toast.js';
import {
  NUTRISENSE_DISPLAY_HOST,
  buildShareCaption,
  computeWeeklyNutriStats,
} from '../utils/weeklyStatsEngine.js';
import {
  CARD_FORMATS,
  CARD_THEMES,
  buildWeeklyCardFilename,
  canvasToPngBlob,
  preloadBrandLogo,
  renderWeeklyNutriCardToCanvas,
} from '../utils/weeklyCardRenderer.js';

const STUDIO_PREFS_KEY = 'nutrisense_weekly_card_prefs_v1';

let studioState = {
  themeId: 'obsidian',
  format: 'story',
  hideExactNumbers: false,
  showQrCode: true,
  useSampleData: false,
};

let renderSeq = 0;
let bodyScrollLocked = false;
let prevBodyOverflow = '';

function loadStudioPrefs() {
  if (typeof localStorage === 'undefined') return;
  try {
    const raw = localStorage.getItem(STUDIO_PREFS_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      if (CARD_THEMES[parsed.themeId]) studioState.themeId = parsed.themeId;
      if (CARD_FORMATS[parsed.format]) studioState.format = parsed.format;
      if (typeof parsed.hideExactNumbers === 'boolean') {
        studioState.hideExactNumbers = parsed.hideExactNumbers;
      }
      if (typeof parsed.showQrCode === 'boolean') {
        studioState.showQrCode = parsed.showQrCode;
      }
    }
  } catch {
    // Ignore storage errors
  }
}

function saveStudioPrefs() {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(
      STUDIO_PREFS_KEY,
      JSON.stringify({
        themeId: studioState.themeId,
        format: studioState.format,
        hideExactNumbers: studioState.hideExactNumbers,
        showQrCode: studioState.showQrCode,
      })
    );
  } catch {
    // Ignore storage errors
  }
}

loadStudioPrefs();

function syncModalBodyScrollLock(shouldLock) {
  if (typeof document === 'undefined') return;
  if (shouldLock && !bodyScrollLocked) {
    prevBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    bodyScrollLocked = true;
  } else if (!shouldLock && bodyScrollLocked) {
    document.body.style.overflow = prevBodyOverflow;
    bodyScrollLocked = false;
  }
}

export function openWeeklyNutriCardModal({ useSampleData } = {}) {
  if (typeof useSampleData === 'boolean') {
    studioState.useSampleData = useSampleData;
  }
  // Begin preloading the brand logo immediately before modal finishes mounting
  preloadBrandLogo();
  store.setUI({ weeklyCardModalOpen: true });
}

export function closeWeeklyNutriCardModal() {
  syncModalBodyScrollLock(false);
  if (store.getUI().weeklyCardModalOpen) {
    store.setUI({ weeklyCardModalOpen: false });
  }
}

function renderToggleRow({ id, title, subtitle, checked, dataToggle }) {
  return `
    <div class="flex items-center justify-between gap-3 py-2.5">
      <div class="min-w-0">
        <p class="text-sm font-semibold text-zinc-900 dark:text-zinc-100 leading-snug">${title}</p>
        <p class="text-xs text-zinc-500 dark:text-zinc-400 leading-snug mt-0.5">${subtitle}</p>
      </div>
      <button
        type="button"
        id="${id}"
        role="switch"
        aria-checked="${checked ? 'true' : 'false'}"
        aria-label="${title}"
        data-card-toggle="${dataToggle}"
        class="nutricard-switch relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8F527]"
      >
        <span
          aria-hidden="true"
          class="nutricard-switch-knob pointer-events-none inline-block h-4 w-4 rounded-full shadow-sm transition-transform duration-150"
        ></span>
      </button>
    </div>
  `;
}

export function renderWeeklyNutriCardModal(state, ui) {
  if (!ui?.weeklyCardModalOpen) {
    syncModalBodyScrollLock(false);
    return '';
  }

  const stats = computeWeeklyNutriStats(state, { useSampleData: studioState.useSampleData });
  const fmt = CARD_FORMATS[studioState.format] || CARD_FORMATS.story;
  const activeTheme = CARD_THEMES[studioState.themeId] || CARD_THEMES.obsidian;
  const isStory = fmt.id === 'story';

  const themeSwatchesHtml = Object.values(CARD_THEMES)
    .map((t) => {
      const isActive = t.id === activeTheme.id;
      return `
        <button
          type="button"
          data-card-theme-btn="${t.id}"
          aria-pressed="${isActive ? 'true' : 'false'}"
          class="nutricard-theme-btn group text-left rounded-2xl p-2.5 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8F527]"
        >
          <div
            class="h-11 w-full rounded-xl relative overflow-hidden border border-white/10"
            style="background: ${t.swatchBg};"
          >
            <span
              aria-hidden="true"
              class="absolute -top-3 -right-3 w-10 h-10 rounded-full blur-md opacity-75"
              style="background: ${t.swatchAccentA};"
            ></span>
            <span
              aria-hidden="true"
              class="absolute -bottom-3 -left-2 w-10 h-10 rounded-full blur-md opacity-60"
              style="background: ${t.swatchAccentB};"
            ></span>
            <span class="absolute bottom-1.5 left-2 flex items-center gap-1">
              <span class="w-2 h-2 rounded-full" style="background:${t.swatchAccentA};"></span>
              <span class="w-2 h-2 rounded-full" style="background:${t.swatchAccentB};"></span>
            </span>
          </div>
          <p class="mt-2 text-xs font-bold text-zinc-900 dark:text-white leading-tight truncate">${t.name}</p>
          <p class="text-[11px] text-zinc-500 dark:text-zinc-400 leading-tight mt-0.5 truncate">${t.tagline}</p>
        </button>
      `;
    })
    .join('');

  return `
    <div
      id="weekly-nutricard-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="weekly-nutricard-title"
      class="fixed inset-0 z-[65] bg-black/75 backdrop-blur-md flex items-center justify-center p-2.5 sm:p-5 overflow-hidden modal-backdrop-enter"
    >
      <div
        id="weekly-nutricard-panel"
        class="relative w-full max-w-5xl max-h-[92vh] rounded-3xl bg-white dark:bg-[#0E1117] border border-zinc-200 dark:border-[#242834] shadow-[0_28px_90px_rgba(0,0,0,0.75)] flex flex-col overflow-hidden modal-card-enter"
      >
        <!-- Sticky Top Header -->
        <div class="shrink-0 px-4 sm:px-6 py-3.5 sm:py-4 border-b border-zinc-200 dark:border-[#1E222D] flex items-center justify-between gap-3 bg-white/95 dark:bg-[#0E1117]/95 backdrop-blur-md">
          <div class="flex items-center gap-3 min-w-0">
            <div class="w-10 h-10 rounded-2xl bg-[#B8F527]/15 border border-[#658C0A]/30 dark:border-[#B8F527]/40 text-[#587B07] dark:text-[#B8F527] flex items-center justify-center shrink-0">
              ${icon('sparkles', 'w-5 h-5')}
            </div>
            <div class="min-w-0">
              <h2
                id="weekly-nutricard-title"
                class="font-display text-lg sm:text-xl font-bold text-zinc-950 dark:text-white leading-tight truncate"
              >
                Weekly NutriCard Studio
              </h2>
              <p class="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                ${stats.dateRange} · Share-ready HD Story &amp; Feed graphic
              </p>
            </div>
          </div>

          <button
            type="button"
            id="weekly-nutricard-close-btn"
            data-action="close-weekly-nutricard"
            aria-label="Close Weekly NutriCard Studio"
            title="Close (Esc)"
            class="min-w-[44px] min-h-[44px] px-3.5 rounded-full bg-zinc-100 dark:bg-[#191D26] hover:bg-zinc-200 dark:hover:bg-[#232834] border border-zinc-200 dark:border-[#2B3140] text-zinc-800 dark:text-zinc-100 text-xs font-bold inline-flex items-center justify-center gap-1.5 shrink-0 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8F527]"
          >
            ${icon('x', 'w-4 h-4')}
            <span class="hidden sm:inline">Close</span>
          </button>
        </div>

        <!-- 2-Column Studio Workspace (Desktop) / Stacked Scroll (Mobile) -->
        <div class="flex-1 min-h-0 overflow-y-auto lg:overflow-hidden grid grid-cols-1 lg:grid-cols-12">
          <!-- Left: Live High-DPI Poster Preview Stage -->
          <div class="lg:col-span-7 relative flex flex-col items-center justify-center px-4 sm:px-8 py-5 sm:py-6 bg-zinc-100/90 dark:bg-[#080B10] border-b lg:border-b-0 lg:border-r border-zinc-200 dark:border-[#1D212B]">
            <div
              id="weekly-nutricard-stage"
              data-testid="weekly-nutricard-stage"
              data-card-theme="${activeTheme.id}"
              data-card-format="${fmt.id}"
              data-card-score="${stats.nutriScore}"
              data-card-persona="${stats.persona.id}"
              data-qr-visible="${studioState.showQrCode ? 'true' : 'false'}"
              data-privacy-mode="${studioState.hideExactNumbers ? 'true' : 'false'}"
              data-sample-mode="${studioState.useSampleData ? 'true' : 'false'}"
              data-render-status="rendering"
              class="relative w-full flex items-center justify-center"
            >
              <!-- Phone / Feed Frame Wrapper -->
              <div
                id="weekly-nutricard-frame"
                class="nutricard-frame-base ${isStory ? 'nutricard-frame-story' : 'nutricard-frame-post'}"
              >
                <div class="w-full h-full rounded-[21px] overflow-hidden bg-[#070B10] relative">
                  <canvas
                    id="weekly-nutricard-canvas"
                    data-testid="weekly-nutricard-canvas"
                    width="${fmt.width}"
                    height="${fmt.height}"
                    aria-label="Weekly NutriCard HD graphic preview"
                    class="w-full h-full block"
                  ></canvas>
                </div>
              </div>
            </div>

            <!-- Quiet Resolution Metadata Bar -->
            <div class="mt-3.5 flex items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400 font-mono-num">
              <span id="weekly-nutricard-format-meta">${fmt.shortLabel}</span>
              <span aria-hidden="true">·</span>
              <span id="weekly-nutricard-res-meta">${fmt.resolutionLabel} px PNG</span>
              <span aria-hidden="true">·</span>
              <span>${NUTRISENSE_DISPLAY_HOST}</span>
            </div>
          </div>

          <!-- Right: Studio Customization & Share Controls -->
          <div class="lg:col-span-5 lg:overflow-y-auto px-4 sm:px-6 py-5 space-y-5 scanner-thin-scroll">
            <!-- Contextual Day 1 / Demo Preview Banner -->
            <div
              id="weekly-nutricard-kickoff-banner"
              class="${
                stats.isDayOneKickoff && !studioState.useSampleData ? '' : 'hidden'
              } rounded-2xl p-3.5 bg-[#B8F527]/12 dark:bg-[#B8F527]/[0.09] border border-[#658C0A]/30 dark:border-[#B8F527]/35 flex items-center justify-between gap-3"
            >
              <div class="min-w-0">
                <p class="text-xs font-bold text-[#4D6D00] dark:text-[#B8F527]">Day 1 Kickoff Mode</p>
                <p class="text-xs text-zinc-700 dark:text-zinc-300 mt-0.5">
                  Want to inspect a rich 7-day Bangladeshi week?
                </p>
              </div>
              <button
                type="button"
                data-action="enable-sample-week"
                class="px-3 py-2 rounded-xl bg-[#B8F527] hover:bg-[#A8E51B] text-zinc-950 text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors"
              >
                Preview Sample
              </button>
            </div>

            <!-- 1. Export Format Selector -->
            <div class="space-y-2">
              <div class="flex items-center justify-between">
                <p class="text-xs font-bold text-zinc-700 dark:text-zinc-300">Card Format</p>
                <span class="text-[11px] text-zinc-500 dark:text-zinc-400">Lossless HD export</span>
              </div>
              <div
                role="group"
                aria-label="Export card format"
                class="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-zinc-100 dark:bg-[#161A23] border border-zinc-200 dark:border-[#242834]"
              >
                ${Object.values(CARD_FORMATS)
                  .map((f) => {
                    const active = f.id === fmt.id;
                    return `
                      <button
                        type="button"
                        data-card-format-btn="${f.id}"
                        aria-pressed="${active ? 'true' : 'false'}"
                        class="nutricard-format-btn min-h-[44px] px-3 py-2 rounded-xl text-xs font-bold cursor-pointer whitespace-nowrap flex flex-col items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8F527]"
                      >
                        <span>${f.label}</span>
                        <span class="text-[10px] font-mono-num font-medium opacity-70">${f.resolutionLabel}</span>
                      </button>
                    `;
                  })
                  .join('')}
              </div>
            </div>

            <!-- 2. Signature Theme Swatches -->
            <div class="space-y-2">
              <p class="text-xs font-bold text-zinc-700 dark:text-zinc-300">Visual Theme</p>
              <div class="grid grid-cols-3 gap-2" role="group" aria-label="Visual card theme">
                ${themeSwatchesHtml}
              </div>
            </div>

            <!-- 3. Smart Customization Toggles -->
            <div class="rounded-2xl bg-zinc-50 dark:bg-[#141821] border border-zinc-200 dark:border-[#222733] px-4 py-1 divide-y divide-zinc-200/80 dark:divide-[#222733]">
              ${renderToggleRow({
                id: 'toggle-card-privacy',
                title: 'Hide Exact Numbers',
                subtitle: 'Show motivating percentages & badges only',
                checked: studioState.hideExactNumbers,
                dataToggle: 'hideExactNumbers',
              })}
              ${renderToggleRow({
                id: 'toggle-card-qr',
                title: 'Show QR Code',
                subtitle: 'Real scannable link to NutriSense',
                checked: studioState.showQrCode,
                dataToggle: 'showQrCode',
              })}
              ${renderToggleRow({
                id: 'toggle-card-sample',
                title: 'Preview Sample Full Week',
                subtitle: 'Showcase a full 7-day Bangladeshi meal week',
                checked: studioState.useSampleData,
                dataToggle: 'useSampleData',
              })}
            </div>

            <!-- 4. Primary & Quick Share Actions -->
            <div class="space-y-2.5 pt-1">
              <button
                type="button"
                id="weekly-nutricard-share-btn"
                data-action="share-weekly-card"
                class="w-full min-h-[48px] px-5 py-3 rounded-2xl bg-[#B8FF2C] hover:bg-[#A8E51B] active:scale-[0.99] text-zinc-950 text-sm font-extrabold inline-flex items-center justify-center gap-2 shadow-[0_10px_28px_rgba(184,255,44,0.25)] transition-all cursor-pointer whitespace-nowrap"
              >
                ${icon('share', 'w-4 h-4')}
                <span>Share to Story</span>
              </button>

              <div class="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  id="weekly-nutricard-download-btn"
                  data-action="download-weekly-card"
                  class="min-h-[44px] px-3.5 py-2.5 rounded-2xl border border-zinc-300 dark:border-[#2B3140] bg-white dark:bg-[#171B24] hover:border-[#658C0A] dark:hover:border-[#B8F527] text-zinc-900 dark:text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                >
                  ${icon('download', 'w-4 h-4 shrink-0')}
                  <span>Download HD PNG</span>
                </button>

                <button
                  type="button"
                  id="weekly-nutricard-copy-btn"
                  data-action="copy-weekly-caption"
                  class="min-h-[44px] px-3.5 py-2.5 rounded-2xl border border-zinc-300 dark:border-[#2B3140] bg-white dark:bg-[#171B24] hover:border-[#658C0A] dark:hover:border-[#B8F527] text-zinc-900 dark:text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                >
                  ${icon('copy', 'w-4 h-4 shrink-0')}
                  <span>Copy Caption</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  `;
}

function updateToggleVisual(btn, checked) {
  if (!btn) return;
  btn.setAttribute('aria-checked', checked ? 'true' : 'false');
}

async function redrawWeeklyCardCanvasInPlace(root) {
  const canvas = root.querySelector('#weekly-nutricard-canvas');
  const stage = root.querySelector('#weekly-nutricard-stage');
  const frame = root.querySelector('#weekly-nutricard-frame');
  if (!canvas || !stage) return;

  const seq = ++renderSeq;
  const stats = computeWeeklyNutriStats(store.getState(), {
    useSampleData: studioState.useSampleData,
  });
  const fmt = CARD_FORMATS[studioState.format] || CARD_FORMATS.story;
  const isStory = fmt.id === 'story';

  // Update frame aspect ratio & resolution labels instantaneously (zero letterboxing)
  if (frame) {
    frame.classList.toggle('nutricard-frame-story', isStory);
    frame.classList.toggle('nutricard-frame-post', !isStory);
  }

  const fmtMeta = root.querySelector('#weekly-nutricard-format-meta');
  const resMeta = root.querySelector('#weekly-nutricard-res-meta');
  if (fmtMeta) fmtMeta.textContent = fmt.shortLabel;
  if (resMeta) resMeta.textContent = `${fmt.resolutionLabel} px PNG`;

  const banner = root.querySelector('#weekly-nutricard-kickoff-banner');
  if (banner) {
    banner.classList.toggle('hidden', !(stats.isDayOneKickoff && !studioState.useSampleData));
  }

  stage.setAttribute('data-card-theme', studioState.themeId);
  stage.setAttribute('data-card-format', fmt.id);
  stage.setAttribute('data-card-score', String(stats.nutriScore));
  stage.setAttribute('data-card-persona', stats.persona.id);
  stage.setAttribute('data-qr-visible', studioState.showQrCode ? 'true' : 'false');
  stage.setAttribute('data-privacy-mode', studioState.hideExactNumbers ? 'true' : 'false');
  stage.setAttribute('data-sample-mode', studioState.useSampleData ? 'true' : 'false');
  stage.setAttribute('data-render-status', 'rendering');

  await renderWeeklyNutriCardToCanvas(canvas, stats, {
    format: fmt.id,
    themeId: studioState.themeId,
    hideExactNumbers: studioState.hideExactNumbers,
    showQrCode: studioState.showQrCode,
  });

  if (seq === renderSeq) {
    stage.setAttribute('data-render-status', 'ready');
  }
}

function triggerBlobDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

async function copyTextToClipboard(text) {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below
    }
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return Boolean(ok);
  } catch {
    return false;
  }
}

export function bindWeeklyNutriCardModalEvents(root) {
  const backdrop = root.querySelector('#weekly-nutricard-backdrop');
  if (!backdrop) {
    syncModalBodyScrollLock(false);
    return;
  }

  syncModalBodyScrollLock(true);

  // Initial high-DPI canvas draw as soon as modal mounts
  redrawWeeklyCardCanvasInPlace(root);

  // Backdrop click closes modal
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) {
      closeWeeklyNutriCardModal();
    }
  });

  // Close button
  root.querySelectorAll('[data-action="close-weekly-nutricard"]').forEach((btn) =>
    btn.addEventListener('click', () => closeWeeklyNutriCardModal())
  );

  // Format switch buttons (Story 9:16 | Post 4:5)
  root.querySelectorAll('[data-card-format-btn]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const nextFmt = btn.getAttribute('data-card-format-btn');
      if (!CARD_FORMATS[nextFmt] || studioState.format === nextFmt) return;
      studioState.format = nextFmt;
      saveStudioPrefs();

      root.querySelectorAll('[data-card-format-btn]').forEach((el) => {
        const active = el.getAttribute('data-card-format-btn') === nextFmt;
        el.setAttribute('aria-pressed', active ? 'true' : 'false');
      });
      redrawWeeklyCardCanvasInPlace(root);
    })
  );

  // Theme swatch buttons (Obsidian Neon | Aqua Depth | Winter Frost)
  root.querySelectorAll('[data-card-theme-btn]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const nextTheme = btn.getAttribute('data-card-theme-btn');
      if (!CARD_THEMES[nextTheme] || studioState.themeId === nextTheme) return;
      studioState.themeId = nextTheme;
      saveStudioPrefs();

      root.querySelectorAll('[data-card-theme-btn]').forEach((el) => {
        const active = el.getAttribute('data-card-theme-btn') === nextTheme;
        el.setAttribute('aria-pressed', active ? 'true' : 'false');
      });
      redrawWeeklyCardCanvasInPlace(root);
    })
  );

  // Smart toggles (Hide Exact Numbers, Show QR Code, Sample Full Week)
  root.querySelectorAll('[data-card-toggle]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const key = btn.getAttribute('data-card-toggle');
      if (!key || !(key in studioState)) return;
      studioState[key] = !studioState[key];
      if (key !== 'useSampleData') {
        saveStudioPrefs();
      }
      updateToggleVisual(btn, studioState[key]);
      redrawWeeklyCardCanvasInPlace(root);
    })
  );

  // One-click Preview Sample CTA inside Day 1 banner
  root.querySelector('[data-action="enable-sample-week"]')?.addEventListener('click', () => {
    studioState.useSampleData = true;
    updateToggleVisual(root.querySelector('#toggle-card-sample'), true);
    redrawWeeklyCardCanvasInPlace(root);
    showToast('Loaded Sample Full Week preview');
  });

  // Primary CTA: Share to Story (Web Share API Level 2 on mobile -> instant PNG download fallback on desktop)
  root.querySelector('[data-action="share-weekly-card"]')?.addEventListener('click', async () => {
    const canvas = root.querySelector('#weekly-nutricard-canvas');
    if (!canvas) return;
    try {
      const stats = computeWeeklyNutriStats(store.getState(), {
        useSampleData: studioState.useSampleData,
      });
      const blob = await canvasToPngBlob(canvas);
      const filename = buildWeeklyCardFilename();
      const file = new File([blob], filename, { type: 'image/png' });
      const caption = buildShareCaption(stats, {
        hideExactNumbers: studioState.hideExactNumbers,
      });

      if (
        typeof navigator !== 'undefined' &&
        typeof navigator.share === 'function' &&
        typeof navigator.canShare === 'function' &&
        navigator.canShare({ files: [file] })
      ) {
        await navigator.share({
          files: [file],
          title: `My Weekly NutriCard (${stats.nutriScore}/100)`,
          text: caption,
        });
        showToast('Shared your Weekly NutriCard!');
        return;
      }

      // Desktop / unsupported Web Share Level 2 graceful fallback
      triggerBlobDownload(blob, filename);
      showToast('HD PNG saved — ready to upload to your Story!');
    } catch (err) {
      if (err?.name === 'AbortError') return;
      showToast('Could not share card right now — try Download HD PNG', 'error');
    }
  });

  // Secondary CTA: Download HD PNG
  root.querySelector('[data-action="download-weekly-card"]')?.addEventListener('click', async () => {
    const canvas = root.querySelector('#weekly-nutricard-canvas');
    if (!canvas) return;
    try {
      const blob = await canvasToPngBlob(canvas);
      const filename = buildWeeklyCardFilename();
      triggerBlobDownload(blob, filename);
      showToast(`Downloaded ${filename}`);
    } catch {
      showToast('Failed to export HD PNG', 'error');
    }
  });

  // Quick CTA: Copy Share Caption
  root.querySelector('[data-action="copy-weekly-caption"]')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const stats = computeWeeklyNutriStats(store.getState(), {
      useSampleData: studioState.useSampleData,
    });
    const caption = buildShareCaption(stats, {
      hideExactNumbers: studioState.hideExactNumbers,
    });
    const ok = await copyTextToClipboard(caption);
    if (ok) {
      showToast('Caption copied!');
      const span = btn?.querySelector('span');
      if (span) {
        const prev = span.textContent;
        span.textContent = 'Copied!';
        window.setTimeout(() => {
          if (span.isConnected) span.textContent = prev;
        }, 1600);
      }
    } else {
      showToast('Unable to access clipboard', 'error');
    }
  });
}
