import { icon } from '../components/icons.js';

const FACEBOOK_GROUP_URL = 'https://www.facebook.com/share/g/1He292AVie/';

export function renderCommunityView() {
  return `
    <div class="max-w-3xl mx-auto py-4 sm:py-8">
      <section
        id="community-page"
        aria-labelledby="community-page-title"
        class="rounded-3xl bg-white dark:bg-[#131518] border border-zinc-200 dark:border-[#24272F] p-6 sm:p-10 shadow-sm space-y-6"
      >
        <div class="flex items-center gap-3.5">
          <div class="w-12 h-12 rounded-2xl bg-[#B8F527]/15 border border-[#B8F527]/40 text-[#658C0A] dark:text-[#B8F527] flex items-center justify-center shrink-0">
            ${icon('users', 'w-6 h-6')}
          </div>
          <h1
            id="community-page-title"
            class="font-display text-2xl sm:text-4xl font-bold tracking-tight text-zinc-950 dark:text-white"
          >
            NutriSense Community
          </h1>
        </div>

        <div class="pt-1">
          <a
            href="${FACEBOOK_GROUP_URL}"
            target="_blank"
            rel="noopener noreferrer"
            data-action="join-facebook-community"
            class="inline-flex items-center justify-center gap-2.5 px-6 py-3.5 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] active:bg-[#1464CC] text-white text-sm font-semibold shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1877F2] focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-[#131518] w-full sm:w-auto"
          >
            <svg class="w-4 h-4 shrink-0 text-white" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M15.12 5.32H17V2.14A26.11 26.11 0 0 0 14.26 2c-2.72 0-4.58 1.66-4.58 4.7v2.62H6.61v3.56h3.07V22h3.68v-9.12h3.06l.46-3.56h-3.52V7.05c0-1.05.29-1.73 1.76-1.73Z" />
            </svg>
            <span>Join Our Facebook Community</span>
          </a>
        </div>

        <p
          id="community-page-description"
          class="text-sm sm:text-base text-zinc-600 dark:text-zinc-400 leading-relaxed max-w-2xl"
        >
          Share healthy recipes, explore meal ideas, ask nutrition questions, exchange fitness experiences, and join wellness challenges with fellow members!
        </p>
      </section>
    </div>
  `;
}
