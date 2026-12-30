// Interactive "Weekly NutriCard Studio" Modal Component
// Renders live High-DPI HTML5 2D Canvas preview with instant Theme, Format, Privacy, QR, & Sample toggles,
// pre-caches rendered PNG Blob/File for 0ms gesture sharing, and provides a zero-freeze Cross-Platform Share Sheet.

import { icon } from './icons.js';
import { store } from '../state/store.js';
import { showToast } from './toast.js';
import {
  NUTRISENSE_DISPLAY_HOST,
  NUTRISENSE_PUBLIC_URL,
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
import {
  buildDesktopShareBannerCopy,
  buildShareAppDestinations,
  copyPngBlobToClipboard,
  getRuntimeShareEnvironment,
} from '../utils/weeklyCardShare.js';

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

// Pre-cached HD PNG Blob/File for instant 0ms sharing & clipboard copy
let cachedPngAsset = null; // { seq, blob, file, filename }
let pendingBlobPromise = null;
let pendingBlobSeq = -1;

// Persisted across background store re-renders (e.g. Supabase visibility/token refresh on tab return)
let shareSheetOpen = false;
let shareSheetBanner = null; // { mode, message, showSaveFallback } | null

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
  shareSheetOpen = false;
  shareSheetBanner = null;
  // Begin preloading the brand logo immediately before modal finishes mounting
  preloadBrandLogo();
  store.setUI({ weeklyCardModalOpen: true });
}

export function closeWeeklyNutriCardModal() {
  shareSheetOpen = false;
  shareSheetBanner = null;
  syncModalBodyScrollLock(false);
  if (store.getUI().weeklyCardModalOpen) {
    store.setUI({ weeklyCardModalOpen: false });
  }
}

/**
 * Closes ONLY the layered NutriSense App Share Sheet if currently open (used by global Esc handler).
 * Returns true if the sheet was open and handled, false otherwise.
 */
export function closeWeeklyShareSheetIfOpen() {
  if (!shareSheetOpen) return false;
  shareSheetOpen = false;
  shareSheetBanner = null;
  if (typeof document !== 'undefined') {
    const sheetOverlay = document.getElementById('weekly-nutricard-share-sheet');
    if (sheetOverlay) {
      sheetOverlay.classList.add('hidden');
      sheetOverlay.setAttribute('aria-hidden', 'true');
    }
  }
  return true;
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

// Crisp, recognizable brand SVGs for the Custom NutriSense App Share Sheet
const SHARE_BRAND_SVGS = {
  whatsapp: `<svg viewBox="0 0 24 24" class="w-6 h-6 fill-white" aria-hidden="true"><path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38c1.45.79 3.08 1.21 4.74 1.21 5.46 0 9.91-4.45 9.91-9.91 0-2.65-1.03-5.14-2.9-7.01A9.816 9.816 0 0 0 12.04 2m5.81 14.07c-.24.68-1.42 1.3-1.95 1.38-.5.07-1.13.1-1.82-.12-.42-.13-.96-.31-1.65-.61-2.9-1.25-4.79-4.18-4.94-4.38-.14-.2-1.18-1.57-1.18-3s.75-2.12 1.01-2.41c.26-.29.58-.36.77-.36.19 0 .39 0 .56.01.18.01.42-.07.66.5.24.58.82 2.01.89 2.16.07.15.12.32.02.52-.1.19-.14.32-.29.49-.14.17-.3.38-.43.51-.14.14-.29.3-.13.59.17.29.74 1.22 1.59 1.98 1.09.97 2.01 1.28 2.3 1.42.29.14.46.12.63-.07.17-.2.72-.84.91-1.13.19-.29.39-.24.65-.14.26.1 1.68.79 1.97.94.29.14.48.21.55.33.07.12.07.69-.17 1.37"/></svg>`,
  facebook: `<svg viewBox="0 0 24 24" class="w-6 h-6 fill-white" aria-hidden="true"><path d="M13.5 22v-8.2h2.76l.41-3.2H13.5V8.56c0-.93.26-1.56 1.59-1.56h1.7V4.14c-.3-.04-1.31-.14-2.49-.14-2.46 0-4.15 1.5-4.15 4.26v2.34H7.36v3.2h2.79V22h3.35z"/></svg>`,
  instagram: `<svg viewBox="0 0 24 24" class="w-6 h-6 fill-white" aria-hidden="true"><path d="M7.8 2h8.4C19.4 2 22 4.6 22 7.8v8.4a5.8 5.8 0 0 1-5.8 5.8H7.8C4.6 22 2 19.4 2 16.2V7.8A5.8 5.8 0 0 1 7.8 2m-.2 2A3.6 3.6 0 0 0 4 7.6v8.8C4 18.39 5.61 20 7.6 20h8.8a3.6 3.6 0 0 0 3.6-3.6V7.6C20 5.61 18.39 4 16.4 4H7.6m9.65 1.5a1.25 1.25 0 0 1 1.25 1.25A1.25 1.25 0 0 1 17.25 8 1.25 1.25 0 0 1 16 6.75a1.25 1.25 0 0 1 1.25-1.25M12 7a5 5 0 0 1 5 5 5 5 0 0 1-5 5 5 5 0 0 1-5-5 5 5 0 0 1 5-5m0 2a3 3 0 0 0-3 3 3 3 0 0 0 3 3 3 3 0 0 0 3-3 3 3 0 0 0-3-3z"/></svg>`,
  messenger: `<svg viewBox="0 0 24 24" class="w-6 h-6 fill-white" aria-hidden="true"><path d="M12 2C6.36 2 2 6.13 2 11.7c0 2.91 1.19 5.44 3.14 7.17.16.14.26.35.27.57l.05 1.78c.02.57.61.94 1.13.71l1.98-.87c.17-.08.36-.1.55-.05.91.25 1.87.39 2.88.39 5.64 0 10-4.13 10-9.7C22 6.13 17.64 2 12 2m5.99 7.45-2.93 4.66c-.47.74-1.46.92-2.16.4l-2.34-1.75a.6.6 0 0 0-.72 0l-3.16 2.4c-.42.32-.97-.18-.69-.63l2.93-4.66c.47-.74 1.46-.92 2.16-.4l2.34 1.75c.21.16.51.16.72 0l3.16-2.4c.42-.32.97.18.69.63z"/></svg>`,
  linkedin: `<svg viewBox="0 0 24 24" class="w-5.5 h-5.5 fill-white" aria-hidden="true"><path d="M19 3a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h14m-.5 15.5v-5.3a3.26 3.26 0 0 0-3.26-3.26c-.85 0-1.84.52-2.28 1.3v-1.11h-2.79v8.37h2.79v-4.93c0-.77.62-1.4 1.39-1.4a1.4 1.4 0 0 1 1.4 1.4v4.93h2.75M6.88 8.56a1.68 1.68 0 0 0 1.68-1.68c0-.93-.75-1.69-1.68-1.69a1.69 1.69 0 0 0-1.69 1.69c0 .93.76 1.68 1.69 1.68m1.39 9.94v-8.37H5.5v8.37h2.77z"/></svg>`,
  x: `<svg viewBox="0 0 24 24" class="w-5 h-5 fill-white" aria-hidden="true"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/></svg>`,
  telegram: `<svg viewBox="0 0 24 24" class="w-5.5 h-5.5 fill-white" aria-hidden="true"><path d="M11.944 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12 12 12 0 0 0 12-12A12 12 0 0 0 12 0zm4.962 7.224c.1-.002.321.023.465.14a.506.506 0 0 1 .171.325c.016.093.036.306.02.472-.18 1.898-.962 6.502-1.36 8.627-.168.9-.499 1.201-.82 1.23-.696.065-1.225-.46-1.9-.902-1.056-.693-1.653-1.124-2.678-1.8-1.185-.78-.417-1.21.258-1.91.177-.184 3.247-2.977 3.307-3.23.007-.032.014-.15-.056-.212s-.174-.041-.249-.024c-.106.024-1.793 1.14-5.061 3.345-.48.33-.913.49-1.302.48-.428-.008-1.252-.241-1.865-.44-.752-.245-1.349-.374-1.297-.789.027-.216.325-.437.893-.663 3.498-1.524 5.83-2.529 6.998-3.014 3.332-1.386 4.025-1.627 4.476-1.635z"/></svg>`,
  email: `<svg viewBox="0 0 24 24" class="w-5.5 h-5.5 fill-none stroke-white stroke-[2]" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/></svg>`,
  system: `<svg viewBox="0 0 24 24" class="w-5.5 h-5.5 fill-none stroke-white stroke-[2]" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.59 13.51 6.83 3.98M15.41 6.51l-6.82 3.98"/></svg>`,
  imageCopy: `<svg viewBox="0 0 24 24" class="w-4 h-4 shrink-0" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="9" cy="9" r="1.5"/><path d="m21 15-4.5-4.5L7 20"/></svg>`,
  link: `<svg viewBox="0 0 24 24" class="w-4 h-4 shrink-0" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>`,
};

function renderShareSheetOverlay(stats) {
  const caption = buildShareCaption(stats, {
    hideExactNumbers: studioState.hideExactNumbers,
  });
  const dest = buildShareAppDestinations({
    caption,
    url: NUTRISENSE_PUBLIC_URL,
    title: 'My Weekly NutriCard — NutriSense',
  });
  const env = getRuntimeShareEnvironment(cachedPngAsset?.file || null);

  const appTiles = [
    {
      id: 'whatsapp',
      label: 'WhatsApp',
      href: dest.links.whatsapp,
      bgStyle: 'background: #25D366;',
      iconHtml: SHARE_BRAND_SVGS.whatsapp,
    },
    {
      id: 'facebook',
      label: 'Facebook',
      href: dest.links.facebook,
      bgStyle: 'background: #1877F2;',
      iconHtml: SHARE_BRAND_SVGS.facebook,
    },
    {
      id: 'instagram',
      label: 'Instagram',
      href: dest.links.instagram,
      bgStyle: 'background: linear-gradient(135deg, #F58529 0%, #DD2A7B 52%, #8134AF 100%);',
      iconHtml: SHARE_BRAND_SVGS.instagram,
    },
    {
      id: 'messenger',
      label: 'Messenger',
      href: dest.links.messenger,
      bgStyle: 'background: linear-gradient(135deg, #00B2FF 0%, #006AFF 100%);',
      iconHtml: SHARE_BRAND_SVGS.messenger,
    },
    {
      id: 'linkedin',
      label: 'LinkedIn',
      href: dest.links.linkedin,
      bgStyle: 'background: #0A66C2;',
      iconHtml: SHARE_BRAND_SVGS.linkedin,
    },
    {
      id: 'x',
      label: 'X / Twitter',
      href: dest.links.x,
      bgStyle: 'background: #09090B; border: 1px solid rgba(255,255,255,0.22);',
      iconHtml: SHARE_BRAND_SVGS.x,
    },
    {
      id: 'telegram',
      label: 'Telegram',
      href: dest.links.telegram,
      bgStyle: 'background: #26A5E4;',
      iconHtml: SHARE_BRAND_SVGS.telegram,
    },
  ];

  // Slot 8: On non-Windows mobile/macOS Safari (never Windows/iframe), show System Share; otherwise Email.
  const eighthTileHtml = env.canShowSystemShareOption
    ? `
      <button
        type="button"
        data-share-system="true"
        aria-label="More apps via system share"
        class="nutricard-app-tile group flex flex-col items-center gap-2 p-2.5 rounded-2xl hover:bg-zinc-100 dark:hover:bg-white/[0.06] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8F527]"
      >
        <span
          class="w-12 h-12 rounded-2xl flex items-center justify-center shadow-md"
          style="background: linear-gradient(135deg, #334155 0%, #0F172A 100%); border: 1px solid rgba(255,255,255,0.16);"
        >
          ${SHARE_BRAND_SVGS.system}
        </span>
        <span class="text-[11px] font-semibold text-zinc-700 dark:text-zinc-200 leading-tight text-center">More</span>
      </button>
    `
    : `
      <a
        href="${dest.links.email}"
        data-share-app="email"
        aria-label="Share via Email"
        class="nutricard-app-tile group flex flex-col items-center gap-2 p-2.5 rounded-2xl hover:bg-zinc-100 dark:hover:bg-white/[0.06] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8F527]"
      >
        <span
          class="w-12 h-12 rounded-2xl flex items-center justify-center shadow-md"
          style="background: linear-gradient(135deg, #4F46E5 0%, #7C3AED 100%);"
        >
          ${SHARE_BRAND_SVGS.email}
        </span>
        <span class="text-[11px] font-semibold text-zinc-700 dark:text-zinc-200 leading-tight text-center">Email</span>
      </a>
    `;

  const tilesHtml =
    appTiles
      .map(
        (t) => `
      <a
        href="${t.href}"
        target="_blank"
        rel="noopener noreferrer"
        data-share-app="${t.id}"
        aria-label="Share to ${t.label}"
        class="nutricard-app-tile group flex flex-col items-center gap-2 p-2.5 rounded-2xl hover:bg-zinc-100 dark:hover:bg-white/[0.06] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8F527]"
      >
        <span
          class="w-12 h-12 rounded-2xl flex items-center justify-center shadow-md"
          style="${t.bgStyle}"
        >
          ${t.iconHtml}
        </span>
        <span class="text-[11px] font-semibold text-zinc-700 dark:text-zinc-200 leading-tight text-center">${t.label}</span>
      </a>
    `
      )
      .join('') + eighthTileHtml;

  const bannerHtml = shareSheetBanner
    ? `
      <div
        id="weekly-share-status-banner"
        data-testid="weekly-share-status-banner"
        data-banner-mode="${shareSheetBanner.mode}"
        role="status"
        aria-live="polite"
        class="rounded-2xl p-3 bg-[#B8FF2C]/14 dark:bg-[#B8FF2C]/[0.11] border border-[#658C0A]/40 dark:border-[#B8FF2C]/45 flex items-start gap-2.5"
      >
        <span class="w-5 h-5 rounded-full bg-[#B8FF2C] text-zinc-950 font-black text-xs inline-flex items-center justify-center shrink-0 mt-0.5" aria-hidden="true">✓</span>
        <div class="flex-1 min-w-0">
          <p class="text-xs font-semibold text-zinc-900 dark:text-zinc-100 leading-snug">${shareSheetBanner.message}</p>
          ${
            shareSheetBanner.showSaveFallback
              ? `<div class="mt-2 flex items-center gap-2">
                   <button
                     type="button"
                     data-action="sheet-download-png"
                     class="px-2.5 py-1 rounded-lg bg-zinc-900 dark:bg-white/15 hover:bg-zinc-800 dark:hover:bg-white/25 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors"
                   >
                     ${icon('download', 'w-3 h-3 shrink-0')}
                     <span>Save PNG</span>
                   </button>
                 </div>`
              : ''
          }
        </div>
        <button
          type="button"
          data-action="dismiss-share-banner"
          aria-label="Dismiss share status message"
          class="w-6 h-6 rounded-full hover:bg-black/10 dark:hover:bg-white/10 text-zinc-600 dark:text-zinc-300 inline-flex items-center justify-center shrink-0 cursor-pointer"
        >
          ${icon('x', 'w-3.5 h-3.5')}
        </button>
      </div>
    `
    : `<div id="weekly-share-status-banner" data-testid="weekly-share-status-banner" class="hidden" role="status" aria-live="polite"></div>`;

  return `
    <div
      id="weekly-nutricard-share-sheet"
      data-testid="weekly-nutricard-share-sheet"
      role="dialog"
      aria-modal="true"
      aria-labelledby="weekly-share-sheet-title"
      aria-hidden="${shareSheetOpen ? 'false' : 'true'}"
      class="${shareSheetOpen ? '' : 'hidden '}fixed inset-0 z-[70] bg-black/65 backdrop-blur-sm flex items-end sm:items-center justify-center p-3 sm:p-5"
    >
      <div
        id="weekly-nutricard-share-sheet-panel"
        class="nutricard-share-sheet-panel w-full max-w-md rounded-3xl bg-white dark:bg-[#111620] border border-zinc-200 dark:border-[#273042] shadow-[0_28px_80px_rgba(0,0,0,0.68)] overflow-hidden"
      >
        <!-- Header -->
        <div class="px-5 pt-4 pb-3 border-b border-zinc-200/80 dark:border-[#1E2534] flex items-center justify-between gap-3">
          <div class="min-w-0">
            <h3
              id="weekly-share-sheet-title"
              class="font-display text-base font-bold text-zinc-950 dark:text-white leading-tight"
            >
              Share Weekly NutriCard
            </h3>
            <p class="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5 leading-snug">
              Mobile shares the PNG directly · On desktop, your HD PNG copies automatically — just press Ctrl+V in the opened app.
            </p>
          </div>
          <button
            type="button"
            id="weekly-share-sheet-close-btn"
            data-action="close-weekly-share-sheet"
            aria-label="Close Share Sheet"
            title="Close (Esc)"
            class="w-9 h-9 rounded-full bg-zinc-100 dark:bg-[#1B2230] hover:bg-zinc-200 dark:hover:bg-[#252E40] border border-zinc-200 dark:border-[#2D374B] text-zinc-700 dark:text-zinc-200 inline-flex items-center justify-center shrink-0 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8F527]"
          >
            ${icon('x', 'w-4 h-4')}
          </button>
        </div>

        <div class="p-5 space-y-4">
          <!-- Persistent Action Status Banner (stays visible when returning from external tab) -->
          ${bannerHtml}

          <!-- Top Link Bar (Android/iOS-style Sharing Link bar) -->
          <div class="flex items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-2xl bg-zinc-100/90 dark:bg-[#171D2A] border border-zinc-200 dark:border-[#263042]">
            <div class="flex items-center gap-2.5 min-w-0">
              <span class="w-8 h-8 rounded-xl bg-[#B8F527]/15 border border-[#658C0A]/30 dark:border-[#B8F527]/35 text-[#4E6D04] dark:text-[#B8F527] inline-flex items-center justify-center shrink-0">
                ${SHARE_BRAND_SVGS.link}
              </span>
              <div class="min-w-0">
                <p class="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400 leading-none">Sharing link</p>
                <p class="text-xs font-mono-num font-semibold text-zinc-900 dark:text-zinc-100 truncate mt-1">
                  ${NUTRISENSE_PUBLIC_URL}
                </p>
              </div>
            </div>
            <button
              type="button"
              id="weekly-share-copy-link-btn"
              data-action="sheet-copy-link"
              aria-label="Copy NutriSense link"
              class="min-h-[36px] px-3 rounded-xl bg-white dark:bg-[#222B3D] hover:border-[#658C0A] dark:hover:border-[#B8F527] border border-zinc-200 dark:border-[#323E54] text-zinc-900 dark:text-white text-xs font-bold inline-flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer whitespace-nowrap"
            >
              ${icon('copy', 'w-3.5 h-3.5 shrink-0')}
              <span>Copy</span>
            </button>
          </div>

          <!-- 4-Column App Suggestion Grid -->
          <div class="grid grid-cols-4 gap-1.5" role="group" aria-label="Share to apps">
            ${tilesHtml}
          </div>

          <!-- Quick Utility Row -->
          <div class="pt-3 border-t border-zinc-200/80 dark:border-[#1E2534] grid grid-cols-3 gap-2">
            <button
              type="button"
              id="weekly-share-copy-image-btn"
              data-action="sheet-copy-image"
              class="min-h-[42px] px-2.5 py-2 rounded-xl bg-[#B8FF2C]/15 dark:bg-[#B8FF2C]/12 hover:bg-[#B8FF2C]/25 border border-[#658C0A]/35 dark:border-[#B8FF2C]/40 text-[#3F5900] dark:text-[#C8FF57] text-[11px] font-bold inline-flex flex-col sm:flex-row items-center justify-center gap-1.5 transition-colors cursor-pointer text-center leading-tight"
            >
              ${SHARE_BRAND_SVGS.imageCopy}
              <span>Copy Image</span>
            </button>

            <button
              type="button"
              id="weekly-share-download-btn"
              data-action="sheet-download-png"
              class="min-h-[42px] px-2.5 py-2 rounded-xl bg-zinc-100 dark:bg-[#19202E] hover:border-[#658C0A] dark:hover:border-[#B8F527] border border-zinc-200 dark:border-[#2A3346] text-zinc-900 dark:text-zinc-100 text-[11px] font-bold inline-flex flex-col sm:flex-row items-center justify-center gap-1.5 transition-colors cursor-pointer text-center leading-tight"
            >
              ${icon('download', 'w-4 h-4 shrink-0')}
              <span>Save PNG</span>
            </button>

            <button
              type="button"
              id="weekly-share-copy-caption-btn"
              data-action="sheet-copy-caption"
              class="min-h-[42px] px-2.5 py-2 rounded-xl bg-zinc-100 dark:bg-[#19202E] hover:border-[#658C0A] dark:hover:border-[#B8F527] border border-zinc-200 dark:border-[#2A3346] text-zinc-900 dark:text-zinc-100 text-[11px] font-bold inline-flex flex-col sm:flex-row items-center justify-center gap-1.5 transition-colors cursor-pointer text-center leading-tight"
            >
              ${icon('copy', 'w-4 h-4 shrink-0')}
              <span>Caption</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  `;
}

export function renderWeeklyNutriCardModal(state, ui) {
  if (!ui?.weeklyCardModalOpen) {
    shareSheetOpen = false;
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
        class="relative w-full max-w-5xl max-h-[92dvh] rounded-3xl bg-white dark:bg-[#0E1117] border border-zinc-200 dark:border-[#242834] shadow-[0_28px_90px_rgba(0,0,0,0.75)] flex flex-col overflow-hidden modal-card-enter"
      >
        <!-- Sticky Top Header -->
        <div class="shrink-0 px-4 sm:px-6 py-3.5 sm:py-4 border-b border-zinc-200 dark:border-[#1E222D] flex items-center justify-between gap-3 bg-white/95 dark:bg-[#0E1117]/95 backdrop-blur-md">
          <div class="flex items-center gap-3 min-w-0">
            <img
              src="/nutricard-badge-logo.png"
              alt="NutriCard"
              class="h-[48px] sm:h-[52px] w-auto rounded-[7px] overflow-hidden shrink-0 block object-cover shadow-[0_0_12px_rgba(184,255,44,0.22)] select-none pointer-events-none"
            />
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

        <!-- 2-Column Studio Workspace (Desktop) / Single Smooth Vertical Scroll (Mobile) -->
        <div
          id="weekly-nutricard-body"
          class="flex-1 min-h-0 overflow-y-auto overscroll-contain flex flex-col lg:flex-row lg:overflow-hidden scanner-thin-scroll"
        >
          <!-- Left: Live High-DPI Poster Preview Stage (full uncut card on mobile; viewport-fitted on desktop) -->
          <div class="relative shrink-0 h-auto overflow-visible flex flex-col items-center justify-start px-4 pt-4 pb-5 lg:w-[58.333333%] lg:flex-1 lg:min-h-0 lg:overflow-hidden lg:justify-center lg:p-5 bg-zinc-100/90 dark:bg-[#080B10]">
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
              data-blob-ready="false"
              data-render-status="rendering"
              class="relative shrink-0 lg:flex-1 lg:min-h-0 w-full flex items-center justify-center"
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
                    class="w-full h-full block object-contain"
                  ></canvas>
                </div>
              </div>
            </div>

            <!-- Quiet Resolution Metadata Bar (always visible & never clipped) -->
            <div
              id="weekly-nutricard-meta-bar"
              class="shrink-0 mt-3 text-center flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5 text-xs text-zinc-500 dark:text-zinc-400 font-mono-num"
            >
              <span id="weekly-nutricard-format-meta">${fmt.shortLabel}</span>
              <span aria-hidden="true">·</span>
              <span id="weekly-nutricard-res-meta">${fmt.resolutionLabel} px PNG</span>
              <span aria-hidden="true">·</span>
              <span>${NUTRISENSE_DISPLAY_HOST}</span>
            </div>
          </div>

          <!-- Right: Studio Customization & Share Controls -->
          <div class="shrink-0 h-auto overflow-visible border-t border-zinc-200 dark:border-white/10 lg:border-t-0 lg:border-l lg:border-zinc-200 lg:dark:border-[#1D212B] lg:w-[41.666667%] lg:min-h-0 lg:overflow-y-auto px-4 pt-4 pb-6 sm:px-6 lg:py-5 space-y-5 scanner-thin-scroll">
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

              <div class="flex items-center justify-center pt-0.5">
                <button
                  type="button"
                  id="weekly-nutricard-choose-app-btn"
                  data-action="open-weekly-share-sheet"
                  class="text-xs font-semibold text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-[#B8F527] underline decoration-dotted underline-offset-4 transition-colors cursor-pointer py-1 px-2"
                >
                  Choose App &amp; Share Options
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      ${renderShareSheetOverlay(stats)}
    </div>
  `;
}

function updateToggleVisual(btn, checked) {
  if (!btn) return;
  btn.setAttribute('aria-checked', checked ? 'true' : 'false');
}

function preCacheCanvasPngBlob(canvas, seq, stage) {
  if (!canvas) return null;
  pendingBlobSeq = seq;
  const filename = buildWeeklyCardFilename();

  const promise = canvasToPngBlob(canvas)
    .then((blob) => {
      if (seq !== renderSeq) return null;
      const file =
        typeof File === 'function'
          ? new File([blob], filename, { type: 'image/png' })
          : null;
      const asset = { seq, blob, file, filename };
      cachedPngAsset = asset;
      if (stage && stage.isConnected) {
        stage.setAttribute('data-blob-ready', 'true');
      }
      return asset;
    })
    .catch(() => null);

  pendingBlobPromise = promise;
  return promise;
}

async function getReadyPngAsset(root) {
  if (cachedPngAsset && cachedPngAsset.seq === renderSeq && cachedPngAsset.blob) {
    return cachedPngAsset;
  }
  if (pendingBlobPromise && pendingBlobSeq === renderSeq) {
    const awaited = await pendingBlobPromise;
    if (awaited && awaited.blob) return awaited;
  }
  const canvas = root.querySelector('#weekly-nutricard-canvas');
  const stage = root.querySelector('#weekly-nutricard-stage');
  if (!canvas) return null;
  return preCacheCanvasPngBlob(canvas, renderSeq, stage);
}

function syncShareSheetLinks(root) {
  const stats = computeWeeklyNutriStats(store.getState(), {
    useSampleData: studioState.useSampleData,
  });
  const caption = buildShareCaption(stats, {
    hideExactNumbers: studioState.hideExactNumbers,
  });
  const dest = buildShareAppDestinations({
    caption,
    url: NUTRISENSE_PUBLIC_URL,
    title: 'My Weekly NutriCard — NutriSense',
  });

  root.querySelectorAll('[data-share-app]').forEach((anchor) => {
    const id = anchor.getAttribute('data-share-app');
    if (id && dest.links[id]) {
      anchor.setAttribute('href', dest.links[id]);
    }
  });
  return { stats, caption, dest };
}

function updateShareStatusBannerDom(root, bannerObj, onDownloadClick) {
  shareSheetBanner = bannerObj || null;
  const el = root.querySelector('#weekly-share-status-banner');
  if (!el) return;

  if (!shareSheetBanner) {
    el.className = 'hidden';
    el.removeAttribute('data-banner-mode');
    el.innerHTML = '';
    return;
  }

  el.className =
    'rounded-2xl p-3 bg-[#B8FF2C]/14 dark:bg-[#B8FF2C]/[0.11] border border-[#658C0A]/40 dark:border-[#B8FF2C]/45 flex items-start gap-2.5';
  el.setAttribute('data-banner-mode', shareSheetBanner.mode);
  el.innerHTML = `
    <span class="w-5 h-5 rounded-full bg-[#B8FF2C] text-zinc-950 font-black text-xs inline-flex items-center justify-center shrink-0 mt-0.5" aria-hidden="true">✓</span>
    <div class="flex-1 min-w-0">
      <p class="text-xs font-semibold text-zinc-900 dark:text-zinc-100 leading-snug">${shareSheetBanner.message}</p>
      ${
        shareSheetBanner.showSaveFallback
          ? `<div class="mt-2 flex items-center gap-2">
               <button
                 type="button"
                 data-action="sheet-banner-download-png"
                 class="px-2.5 py-1 rounded-lg bg-zinc-900 dark:bg-white/15 hover:bg-zinc-800 dark:hover:bg-white/25 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors"
               >
                 ${icon('download', 'w-3 h-3 shrink-0')}
                 <span>Save PNG</span>
               </button>
             </div>`
          : ''
      }
    </div>
    <button
      type="button"
      data-action="dismiss-share-banner"
      aria-label="Dismiss share status message"
      class="w-6 h-6 rounded-full hover:bg-black/10 dark:hover:bg-white/10 text-zinc-600 dark:text-zinc-300 inline-flex items-center justify-center shrink-0 cursor-pointer"
    >
      ${icon('x', 'w-3.5 h-3.5')}
    </button>
  `;

  el.querySelector('[data-action="dismiss-share-banner"]')?.addEventListener('click', (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    updateShareStatusBannerDom(root, null, onDownloadClick);
  });

  if (onDownloadClick) {
    el.querySelector('[data-action="sheet-banner-download-png"]')?.addEventListener('click', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      onDownloadClick();
    });
  }
}

function openExternalShareUrl(url, isMailto = false) {
  if (!url || typeof document === 'undefined') return;
  const link = document.createElement('a');
  link.href = url;
  if (!isMailto) {
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
  }
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  link.remove();
}

function openShareSheet(root) {
  const overlay = root.querySelector('#weekly-nutricard-share-sheet');
  if (!overlay) return;
  syncShareSheetLinks(root);
  shareSheetOpen = true;
  overlay.classList.remove('hidden');
  overlay.setAttribute('aria-hidden', 'false');
}

function closeShareSheet(root) {
  shareSheetOpen = false;
  shareSheetBanner = null;
  const overlay = root.querySelector('#weekly-nutricard-share-sheet');
  if (!overlay) return;
  overlay.classList.add('hidden');
  overlay.setAttribute('aria-hidden', 'true');
  updateShareStatusBannerDom(root, null);
}

async function redrawWeeklyCardCanvasInPlace(root) {
  const canvas = root.querySelector('#weekly-nutricard-canvas');
  const stage = root.querySelector('#weekly-nutricard-stage');
  const frame = root.querySelector('#weekly-nutricard-frame');
  if (!canvas || !stage) return;

  const seq = ++renderSeq;
  cachedPngAsset = null;
  stage.setAttribute('data-blob-ready', 'false');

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
    // Immediately pre-cache PNG Blob + File asynchronously for instant 0ms sharing
    preCacheCanvasPngBlob(canvas, seq, stage);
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

async function invokeNativeMobileShareIfAllowed(root) {
  const asset = cachedPngAsset?.seq === renderSeq ? cachedPngAsset : await getReadyPngAsset(root);
  const env = getRuntimeShareEnvironment(asset?.file || null);

  if (!env.shouldUseNativeFileShare || !asset?.file) {
    return { handled: false };
  }

  const stats = computeWeeklyNutriStats(store.getState(), {
    useSampleData: studioState.useSampleData,
  });
  const caption = buildShareCaption(stats, {
    hideExactNumbers: studioState.hideExactNumbers,
  });

  try {
    await navigator.share({
      files: [asset.file],
      title: 'My Weekly NutriCard — NutriSense',
      text: caption,
    });
    showToast('Shared your Weekly NutriCard!');
    return { handled: true };
  } catch (err) {
    if (err?.name === 'AbortError') {
      return { handled: true };
    }
    return { handled: false };
  }
}

export function bindWeeklyNutriCardModalEvents(root) {
  const backdrop = root.querySelector('#weekly-nutricard-backdrop');
  if (!backdrop) {
    shareSheetOpen = false;
    syncModalBodyScrollLock(false);
    return;
  }

  syncModalBodyScrollLock(true);

  // Initial high-DPI canvas draw + async PNG Blob pre-cache as soon as modal mounts
  redrawWeeklyCardCanvasInPlace(root);

  // Backdrop click closes modal
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) {
      closeWeeklyNutriCardModal();
    }
  });

  // Close Studio button
  root.querySelectorAll('[data-action="close-weekly-nutricard"]').forEach((btn) =>
    btn.addEventListener('click', () => closeWeeklyNutriCardModal())
  );

  // Share Sheet overlay backdrop & close button (strictly click-only; zero hover/blur/auto-close)
  const shareSheetOverlay = root.querySelector('#weekly-nutricard-share-sheet');
  const shareSheetPanel = root.querySelector('#weekly-nutricard-share-sheet-panel');
  shareSheetPanel?.addEventListener('click', (e) => {
    // Keep clicks inside the sheet from ever reaching outer backdrops
    e.stopPropagation();
  });
  shareSheetOverlay?.addEventListener('click', (e) => {
    e.stopPropagation();
    if (e.target === e.currentTarget) {
      closeShareSheet(root);
    }
  });
  root.querySelectorAll('[data-action="close-weekly-share-sheet"]').forEach((btn) =>
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      closeShareSheet(root);
    })
  );
  root.querySelector('[data-action="dismiss-share-banner"]')?.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    updateShareStatusBannerDom(root, null);
  });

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

  // Primary CTA: Smart Cross-Platform Share to Story
  // Route A: Genuine live Android/iOS browser (NOT iframe, NOT Windows) -> instant native OS Share Sheet with pre-cached PNG File
  // Route B: Desktop (Windows / macOS / Linux) OR preview iframe -> NEVER calls navigator.share; opens Custom NutriSense App Share Sheet
  root.querySelector('[data-action="share-weekly-card"]')?.addEventListener('click', async () => {
    const preCachedFile = cachedPngAsset?.seq === renderSeq ? cachedPngAsset.file : null;
    const quickEnv = getRuntimeShareEnvironment(preCachedFile);

    if (!quickEnv.isTouchMobile || quickEnv.isInsideIframe || quickEnv.isWindows) {
      openShareSheet(root);
      return;
    }

    const res = await invokeNativeMobileShareIfAllowed(root);
    if (!res.handled) {
      openShareSheet(root);
    }
  });

  // Explicit "Choose App & Share Options" trigger (available on both Mobile & Desktop)
  root.querySelector('[data-action="open-weekly-share-sheet"]')?.addEventListener('click', () => {
    openShareSheet(root);
  });

  // Studio Secondary CTA: Download HD PNG (uses pre-cached blob when available)
  const handleDownloadPng = async () => {
    try {
      const asset = await getReadyPngAsset(root);
      if (!asset?.blob) throw new Error('missing_blob');
      triggerBlobDownload(asset.blob, asset.filename);
      showToast(`Downloaded ${asset.filename}`);
    } catch {
      showToast('Failed to export HD PNG', 'error');
    }
  };

  root
    .querySelector('[data-action="download-weekly-card"]')
    ?.addEventListener('click', handleDownloadPng);

  // Studio Secondary CTA: Copy Share Caption
  const handleCopyCaption = async (btn, successMsg = 'Caption copied!') => {
    const stats = computeWeeklyNutriStats(store.getState(), {
      useSampleData: studioState.useSampleData,
    });
    const caption = buildShareCaption(stats, {
      hideExactNumbers: studioState.hideExactNumbers,
    });
    const ok = await copyTextToClipboard(caption);
    if (ok) {
      showToast(successMsg);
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
  };

  root
    .querySelector('[data-action="copy-weekly-caption"]')
    ?.addEventListener('click', (e) => handleCopyCaption(e.currentTarget, 'Caption copied!'));

  // Share Sheet: Copy Link Bar
  root.querySelector('[data-action="sheet-copy-link"]')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const ok = await copyTextToClipboard(NUTRISENSE_PUBLIC_URL);
    if (ok) {
      showToast('Link copied!');
      const span = btn?.querySelector('span');
      if (span) {
        const prev = span.textContent;
        span.textContent = 'Copied!';
        window.setTimeout(() => {
          if (span.isConnected) span.textContent = prev;
        }, 1600);
      }
    } else {
      showToast('Unable to copy link', 'error');
    }
  });

  // Share Sheet: Copy Card Image utility button
  root.querySelector('[data-action="sheet-copy-image"]')?.addEventListener('click', async (e) => {
    e.preventDefault();
    e.stopPropagation();
    const btn = e.currentTarget;
    const asset =
      cachedPngAsset?.seq === renderSeq && cachedPngAsset.blob
        ? cachedPngAsset
        : await getReadyPngAsset(root);
    if (!asset?.blob) {
      showToast('Card is still preparing — please try again', 'error');
      return;
    }

    const res = await copyPngBlobToClipboard(asset.blob);
    if (res.ok) {
      updateShareStatusBannerDom(
        root,
        buildDesktopShareBannerCopy({
          appName: 'any post or chat',
          clipboardCopied: true,
          downloaded: false,
        }),
        handleDownloadPng
      );
      showToast('HD Card PNG copied! Press Ctrl + V to paste.');
      const span = btn?.querySelector('span');
      if (span) {
        const prev = span.textContent;
        span.textContent = 'Copied!';
        window.setTimeout(() => {
          if (span.isConnected) span.textContent = prev;
        }, 1600);
      }
    } else {
      // Graceful fallback when browser/iframe restricts ClipboardItem image writes
      triggerBlobDownload(asset.blob, asset.filename);
      updateShareStatusBannerDom(
        root,
        buildDesktopShareBannerCopy({
          appName: 'your social app',
          clipboardCopied: false,
          downloaded: true,
        }),
        handleDownloadPng
      );
      showToast('HD PNG saved — upload directly in your app!');
    }
  });

  // Share Sheet: Save PNG & Copy Full Caption utility buttons
  root.querySelectorAll('[data-action="sheet-download-png"]').forEach((btn) =>
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      handleDownloadPng();
    })
  );

  root
    .querySelector('[data-action="sheet-copy-caption"]')
    ?.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      handleCopyCaption(e.currentTarget, 'Full caption copied!');
    });

  // Share Sheet: Optional System Share button (strictly non-Windows mobile/macOS Safari only)
  root.querySelector('[data-share-system="true"]')?.addEventListener('click', async (e) => {
    e.preventDefault();
    e.stopPropagation();
    const asset =
      cachedPngAsset?.seq === renderSeq && cachedPngAsset.blob
        ? cachedPngAsset
        : await getReadyPngAsset(root);
    const env = getRuntimeShareEnvironment(asset?.file || null);
    if (!env.canShowSystemShareOption || typeof navigator.share !== 'function') {
      showToast('System share is unavailable on this browser', 'error');
      return;
    }
    const { caption } = syncShareSheetLinks(root);
    try {
      if (asset?.file && typeof navigator.canShare === 'function' && navigator.canShare({ files: [asset.file] })) {
        await navigator.share({
          files: [asset.file],
          title: 'My Weekly NutriCard — NutriSense',
          text: caption,
        });
      } else {
        await navigator.share({
          title: 'My Weekly NutriCard — NutriSense',
          text: caption,
          url: NUTRISENSE_PUBLIC_URL,
        });
      }
      closeShareSheet(root);
    } catch (err) {
      if (err?.name !== 'AbortError') {
        showToast('Could not open system share — pick an app above', 'error');
      }
    }
  });

  // Share Sheet: App Suggestion Tiles (WhatsApp, Facebook, Instagram, Messenger, LinkedIn, X, Telegram, Email)
  // CRITICAL ORDERING:
  //   1) preventDefault() so the external tab does NOT steal focus before clipboard write completes!
  //   2) AWAIT navigator.clipboard.write([ClipboardItem({ 'image/png': blob })]) while this tab still has focus.
  //   3) Download PNG fallback if clipboard copy was blocked (or for Instagram / Email file upload).
  //   4) Show persistent in-sheet status banner (survives tab-switching!).
  //   5) Open the target app in a new tab cleanly AFTER copy/save finishes.
  const APP_LABELS = {
    whatsapp: 'WhatsApp',
    facebook: 'Facebook',
    instagram: 'Instagram',
    messenger: 'Messenger',
    linkedin: 'LinkedIn',
    x: 'X',
    telegram: 'Telegram',
    email: 'Email',
  };

  root.querySelectorAll('[data-share-app]').forEach((anchor) =>
    anchor.addEventListener('click', async (e) => {
      e.preventDefault();
      e.stopPropagation();

      const appId = anchor.getAttribute('data-share-app');
      const appName = APP_LABELS[appId] || 'the opened app';
      const { dest } = syncShareSheetLinks(root);
      const targetUrl = dest.links[appId] || anchor.getAttribute('href');
      const asset =
        cachedPngAsset?.seq === renderSeq && cachedPngAsset.blob
          ? cachedPngAsset
          : await getReadyPngAsset(root);

      let clipboardCopied = false;
      let downloaded = false;

      if (appId === 'instagram') {
        // Instagram web upload requires a file, while also trying image copy for convenience
        if (asset?.blob) {
          triggerBlobDownload(asset.blob, asset.filename);
          downloaded = true;
        }
      } else if (appId === 'email') {
        if (asset?.blob) {
          triggerBlobDownload(asset.blob, asset.filename);
          downloaded = true;
        }
      } else {
        // Facebook, WhatsApp, Telegram, Messenger, LinkedIn, X:
        // Copy HD PNG image to clipboard FIRST while document is focused so Ctrl+V pastes the real card image!
        if (asset?.blob) {
          const imgCopy = await copyPngBlobToClipboard(asset.blob);
          clipboardCopied = imgCopy.ok;
          if (!clipboardCopied) {
            triggerBlobDownload(asset.blob, asset.filename);
            downloaded = true;
          }
        }
      }

      const banner = buildDesktopShareBannerCopy({
        appName,
        clipboardCopied,
        downloaded,
      });
      updateShareStatusBannerDom(root, banner, handleDownloadPng);

      // Open external app AFTER clipboard copy / download & persistent banner are complete
      openExternalShareUrl(targetUrl, appId === 'email');
    })
  );
}
