import { icon } from './icons.js';
import { store } from '../state/store.js';

export function renderFloatingCommunityButton() {
  return `
    <button
      type="button"
      id="floating-community-btn"
      data-action="open-community"
      aria-label="Join Our Community"
      title="Join Our Community"
      class="print:hidden fixed bottom-[131px] md:bottom-[79px] right-4 md:right-6 z-30 h-11 w-11 sm:w-[178px] px-3.5 sm:px-4 rounded-full bg-[#B8F527] hover:bg-[#A8E51B] text-zinc-950 font-semibold text-xs shadow-xl ring-4 ring-zinc-50 dark:ring-[#090A0C] flex items-center justify-center gap-2 transition-transform active:scale-95 whitespace-nowrap"
    >
      ${icon('users', 'w-4 h-4 shrink-0')}
      <span class="hidden sm:inline">Join Our Community</span>
    </button>
  `;
}

export function bindFloatingCommunityButtonEvents(root) {
  root.querySelector('[data-action="open-community"]')?.addEventListener('click', () => {
    store.setView('community');
  });
}
