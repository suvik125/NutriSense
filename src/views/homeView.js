import { icon, renderFoodImage } from '../components/icons.js';
import { store } from '../state/store.js';
import { renderCalorieRingSVG } from '../utils/charts.js';
import {
  DAYS_OF_WEEK,
  FOOD_IMAGES,
  NUTRI_NOTES,
  PRODUCT_INSIGHTS,
} from '../data/catalog.js';
import { formatNumber, getTodayISO, summarizeDailyLogs } from '../utils/nutrition.js';
import { getRealTimeGreeting, getRealTimeTodayShort } from '../utils/dateTime.js';
import { showToast } from '../components/toast.js';
import { openProfileMcpTab } from './profileView.js';
import { openWeeklyNutriCardModal } from '../components/weeklyNutriCardModal.js';

export function renderHomeView(state) {
  const targets = state.nutritionTargets;
  const todaySummary = summarizeDailyLogs(state.foodLogs, getTodayISO());
  const note = NUTRI_NOTES[state.nutriNoteIndex % NUTRI_NOTES.length];

  const heroConsumed = state.isAuthenticated ? todaySummary.calories : 1847;
  const heroTarget = targets.targetCalories || 2200;

  const pVal = state.isAuthenticated ? todaySummary.proteinG : Math.round(targets.proteinG * 0.72);
  const cVal = state.isAuthenticated ? todaySummary.carbsG : Math.round(targets.carbsG * 0.78);
  const fVal = state.isAuthenticated ? todaySummary.fatG : Math.round(targets.fatG * 0.68);
  const realTodayShort = getRealTimeTodayShort();
  const activeDay = DAYS_OF_WEEK.includes(state.selectedPlannerDay)
    ? state.selectedPlannerDay
    : realTodayShort;

  return `
    <div class="space-y-10 sm:space-y-12">
      <!-- 1. Welcome Hero & Reference Spotlight Card -->
      <section class="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center">
        <div class="lg:col-span-7 space-y-6">
          <p class="text-xs font-semibold tracking-wide text-[#658C0A] dark:text-[#B8F527]">
            Personalized Nutrition &amp; Adaptive Diet Platform
          </p>
          <h1 class="font-display text-4xl sm:text-5xl lg:text-[3.35rem] font-bold tracking-tight text-zinc-950 dark:text-white leading-[1.08]" style="text-wrap: balance;">
            Adaptive nutrition engineered around your real week.
          </h1>
          <p class="text-base sm:text-lg text-zinc-600 dark:text-zinc-400 max-w-2xl leading-relaxed">
            Calculate precision macro and micronutrient targets, generate allergy-safe weekly meal plans that adapt when you feel unwell, and analyze dish photos in seconds.
          </p>

          <div class="flex flex-wrap items-center gap-3.5 pt-1">
            <button
              type="button"
              data-nav="calculator"
              class="px-6 py-3.5 rounded-full bg-[#B8F527] hover:bg-[#A8E51B] text-zinc-950 font-semibold text-sm inline-flex items-center gap-2 transition-transform active:scale-[0.98] shadow-sm whitespace-nowrap"
            >
              <span>Calculate My Nutrition</span>
              ${icon('chevronRight', 'w-4 h-4')}
            </button>
            <button
              type="button"
              data-nav="planner"
              class="px-6 py-3.5 rounded-full border border-zinc-300 dark:border-[#2C3038] bg-white dark:bg-[#15171B] hover:border-[#B8F527]/70 text-zinc-900 dark:text-white font-semibold text-sm inline-flex items-center gap-2 transition-colors whitespace-nowrap"
            >
              <span>Plan My Meals</span>
            </button>
          </div>

          <div class="pt-2 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-zinc-500 dark:text-zinc-400">
            <span>Personalized Daily Targets</span>
            <span aria-hidden="true">·</span>
            <span>Sick-Day Meal Mode</span>
            <span aria-hidden="true">·</span>
            <span>AI Dish Scan &amp; Workouts</span>
          </div>
        </div>

        <!-- Reference-inspired Charcoal & Neon-Lime Live Preview Card -->
        <div class="lg:col-span-5">
          <div class="rounded-3xl bg-white dark:bg-[#131518] border border-zinc-200 dark:border-[#24272F] p-5 sm:p-6 space-y-5 shadow-xl">
            <div class="flex items-center justify-between gap-2">
              <div>
                <p data-realtime-greeting class="text-xs text-zinc-500 dark:text-zinc-400">${getRealTimeGreeting()}</p>
                <h2 class="font-display text-lg font-bold text-zinc-950 dark:text-white">
                  ${state.isAuthenticated ? state.profile.name : 'Athlete Preview'}
                </h2>
              </div>
              <div class="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  data-action="open-weekly-nutricard"
                  aria-label="Open NutriCard Studio"
                  title="Open NutriCard Studio"
                  class="px-4 py-1.5 rounded-full border border-[#658C0A]/40 dark:border-lime-400/40 bg-[#B8FF2C]/15 dark:bg-lime-400/[0.12] hover:bg-[#B8FF2C]/25 dark:hover:bg-lime-400/20 hover:border-[#658C0A]/70 dark:hover:border-lime-300/70 hover:shadow-[0_0_16px_rgba(184,255,44,0.22)] text-[#456300] dark:text-lime-300 text-xs font-semibold tracking-tight inline-flex items-center justify-center transition-all cursor-pointer whitespace-nowrap"
                >
                  NutriCard
                </button>
                <button
                  type="button"
                  data-nav="scanner"
                  class="px-3 py-1.5 rounded-full bg-zinc-100 dark:bg-[#1E2128] text-xs font-semibold text-zinc-800 dark:text-zinc-200 hover:text-[#658C0A] dark:hover:text-[#B8F527] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                >
                  ${icon('scan', 'w-3.5 h-3.5')}
                  <span>Scan Dish</span>
                </button>
              </div>
            </div>

            <!-- Neon Lime Daily Challenge Card (matching top-left screenshot) -->
            <div class="rounded-2xl bg-[#B8F527] text-zinc-950 overflow-hidden grid grid-cols-12 items-stretch">
              <div class="col-span-7 p-4 flex flex-col justify-between gap-2">
                <div>
                  <p class="text-[11px] font-semibold opacity-75">Daily Focus</p>
                  <p class="font-display text-lg font-bold leading-tight mt-0.5">Hit ${targets.proteinG}g Protein</p>
                </div>
                <button
                  type="button"
                  data-action="view-todays-menu"
                  class="self-start text-xs font-bold underline underline-offset-4 hover:opacity-80"
                >
                  View Today's Menu
                </button>
              </div>
              <div class="col-span-5 min-h-[104px]">
                ${renderFoodImage(FOOD_IMAGES.bdFishCurry, 'Traditional Bangladeshi fish curry and steamed rice meal', 'w-full h-full object-cover')}
              </div>
            </div>

            <!-- 7-Day Real-Time Synced Pill Bar (Mon–Sun, Day labels only) -->
            <div
              data-home-day-bar
              class="grid grid-cols-7 gap-1.5"
              role="group"
              aria-label="Weekly schedule day selector"
            >
              ${DAYS_OF_WEEK.map((d) => {
                const isActive = d === activeDay;
                const isToday = d === realTodayShort;
                return `
                  <button
                    type="button"
                    data-hero-day="${d}"
                    aria-pressed="${isActive}"
                    ${isToday ? 'aria-current="date"' : ''}
                    title="${isToday ? `${d} (Today)` : d}"
                    class="relative py-2 rounded-xl text-xs font-semibold transition-all text-center ${
                      isActive
                        ? 'bg-[#B8F527] text-zinc-950 font-bold shadow-sm'
                        : isToday
                          ? 'bg-zinc-100 dark:bg-[#1B1E24] text-zinc-950 dark:text-white ring-1 ring-[#658C0A]/70 dark:ring-[#B8F527]/75 hover:bg-zinc-200/80 dark:hover:bg-[#232730]'
                          : 'bg-zinc-100 dark:bg-[#1B1E24] text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white'
                    }"
                  >
                    <span>${d}</span>
                    ${
                      isToday
                        ? `<span data-today-dot aria-hidden="true" class="absolute bottom-0.5 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full ${
                            isActive ? 'bg-zinc-950/75' : 'bg-[#658C0A] dark:bg-[#B8F527]'
                          }"></span>`
                        : ''
                    }
                  </button>
                `;
              }).join('')}
            </div>

            <!-- Glowing Progress Ring -->
            <div class="flex justify-center py-1">
              ${renderCalorieRingSVG({
                consumed: heroConsumed,
                target: heroTarget,
                size: 190,
                strokeWidth: 15,
                label: 'kcal',
                sublabel: `of ${formatNumber(heroTarget)} kcal target`,
              })}
            </div>

            <!-- Macro Progress Bars -->
            <div class="space-y-2.5 pt-1">
              ${renderCompactMacroRow('Protein', pVal, targets.proteinG, '#B8F527')}
              ${renderCompactMacroRow('Carbs', cVal, targets.carbsG, '#E4E4E7')}
              ${renderCompactMacroRow('Fat', fVal, targets.fatG, '#71717A')}
            </div>
          </div>
        </div>
      </section>

      <!-- 2. Rotating Nutri Note -->
      <section class="rounded-3xl bg-white dark:bg-[#131518] border border-zinc-200 dark:border-[#24272F] p-5 sm:p-6 space-y-3">
        <div class="flex items-center justify-between gap-4">
          <div class="flex items-center gap-2 text-xs font-semibold text-[#658C0A] dark:text-[#B8F527]">
            <span>Nutri Note</span>
            <span aria-hidden="true">·</span>
            <span>${note.topic}</span>
          </div>
          <div class="flex items-center gap-2 shrink-0">
            <button
              type="button"
              data-action="prev-note"
              aria-label="Previous nutrition note"
              class="w-9 h-9 rounded-full border border-zinc-200 dark:border-[#282B33] bg-zinc-50 dark:bg-[#1B1E24] flex items-center justify-center text-zinc-700 dark:text-zinc-300 hover:border-[#B8F527]"
            >${icon('chevronLeft', 'w-4 h-4')}</button>
            <button
              type="button"
              data-action="next-note"
              aria-label="Next nutrition note"
              class="w-9 h-9 rounded-full border border-zinc-200 dark:border-[#282B33] bg-zinc-50 dark:bg-[#1B1E24] flex items-center justify-center text-zinc-700 dark:text-zinc-300 hover:border-[#B8F527]"
            >${icon('chevronRight', 'w-4 h-4')}</button>
          </div>
        </div>
        <p class="text-sm sm:text-base text-zinc-700 dark:text-zinc-200 leading-relaxed max-w-4xl">
          ${note.note}
        </p>
      </section>

      <!-- 3. Feature Shortcuts -->
      <section class="space-y-5">
        <div class="flex items-end justify-between gap-4">
          <div>
            <h2 class="font-display text-2xl sm:text-3xl font-bold text-zinc-950 dark:text-white">Core Tools</h2>
            <p class="text-sm text-zinc-500 dark:text-zinc-400 mt-1">Jump directly into any NutriSense workflow.</p>
          </div>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
          ${renderShortcutCard(
            'calculator',
            'Nutrition Calculator',
            'Compute Mifflin-St Jeor BMR, BMI gauge, macro split & micronutrients.',
            'Open Calculator',
            'calculator'
          )}
          ${renderShortcutCard(
            'calendar',
            'Adaptive Meal Planner',
            'Monday–Sunday plans with instant swaps & Feeling Unwell recovery meals.',
            'Open Meal Plan',
            'planner'
          )}
          ${renderShortcutCard(
            'scan',
            'Food Photo Analyzer',
            'Upload or test sample dishes for instant macro & allergy estimates.',
            'Analyze Photo',
            'scanner'
          )}
          ${renderShortcutCard(
            'utensils',
            'My Foods Dashboard',
            'Track progress rings, 7/30-day charts, biometrics & food log history.',
            state.isAuthenticated ? 'Open My Foods' : 'Preview My Foods',
            'myfoods'
          )}
          ${renderShortcutCard(
            'dumbbell',
            'FitJourney Workouts',
            'Guided home & gym workouts with exercise visuals, a live workout timer, and weekly fitness tracking.',
            'Open FitJourney',
            'fitjourney'
          )}
          ${renderShortcutCard(
            'sparkles',
            'Smart AI Connect',
            'Connect your NutriSense meals, calories, and workouts directly with ChatGPT or Claude in seconds.',
            'Connect AI',
            null,
            { action: 'open-smart-ai-connect', badge: 'NEW' }
          )}
        </div>
      </section>

      ${
        state.isAuthenticated
          ? ''
          : `<!-- 4. Locked My Foods Preview (Guest Only) -->
      <section class="rounded-3xl bg-white dark:bg-[#131518] border border-zinc-200 dark:border-[#24272F] p-6 sm:p-8">
        <div class="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          <div class="lg:col-span-6 space-y-3">
            <div class="inline-flex items-center gap-2 text-xs font-semibold text-zinc-500 dark:text-zinc-400">
              ${icon('lock', 'w-4 h-4 text-[#658C0A] dark:text-[#B8F527]')}
              <span>My Foods · Member Workspace</span>
            </div>
            <h2 class="font-display text-2xl sm:text-3xl font-bold text-zinc-950 dark:text-white">
              Unlock your daily rings, 30-day charts &amp; food log.
            </h2>
            <p class="text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
              Sign in or launch one-click Demo Mode to inspect editable biometrics, illness synchronization, searchable meal logs, and target adherence trends.
            </p>
            <div class="flex flex-wrap items-center gap-3 pt-2">
              <button
                type="button"
                data-action="home-demo-signin"
                class="px-5 py-2.5 rounded-full bg-[#B8F527] hover:bg-[#A8E51B] text-zinc-950 text-sm font-semibold transition-colors"
              >
                Unlock with Demo Sign-in
              </button>
              <button
                type="button"
                data-action="home-open-auth"
                class="px-5 py-2.5 rounded-full border border-zinc-300 dark:border-[#2C3038] text-zinc-900 dark:text-white text-sm font-semibold hover:border-[#B8F527] transition-colors"
              >
                Sign In / Sign Up
              </button>
            </div>
          </div>

          <div class="lg:col-span-6 relative rounded-2xl border border-zinc-200 dark:border-[#262932] bg-zinc-50 dark:bg-[#181B20] p-5 overflow-hidden">
            <div class="blur-[3px] opacity-60 pointer-events-none select-none space-y-4" aria-hidden="true">
              <div class="flex items-center justify-between">
                <span class="text-sm font-bold text-zinc-900 dark:text-white">7-Day Calorie Adherence</span>
                <span class="font-mono-num text-xs text-[#B8F527]">2,140 avg kcal</span>
              </div>
              <div class="grid grid-cols-7 gap-2 items-end h-24 pt-4">
                <div class="bg-zinc-600 rounded-t h-12"></div>
                <div class="bg-zinc-600 rounded-t h-16"></div>
                <div class="bg-[#B8F527] rounded-t h-20"></div>
                <div class="bg-zinc-600 rounded-t h-14"></div>
                <div class="bg-zinc-600 rounded-t h-18"></div>
                <div class="bg-[#B8F527] rounded-t h-20"></div>
                <div class="bg-[#B8F527] rounded-t h-16"></div>
              </div>
              <div class="h-px bg-zinc-200 dark:bg-zinc-700"></div>
              <div class="flex justify-between text-xs text-zinc-500">
                <span>Avocado Toast + Eggs</span>
                <span>440 kcal</span>
              </div>
            </div>
            <div class="absolute inset-0 flex items-center justify-center bg-zinc-950/20">
              <div class="px-4 py-2.5 rounded-2xl bg-zinc-900/90 text-white border border-zinc-700 flex items-center gap-2 text-xs font-semibold shadow-lg">
                ${icon('lock', 'w-4 h-4 text-[#B8F527]')}
                <span>Sign in or use Demo Mode to unlock</span>
              </div>
            </div>
          </div>
        </div>
      </section>`
      }

      <!-- 5. Product Insights: Stats, Workflow & Testimonials -->
      <section class="space-y-10">
        <div class="grid grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
          ${PRODUCT_INSIGHTS.stats
            .map(
              (st) => `
            <div class="rounded-3xl bg-white dark:bg-[#131518] border border-zinc-200 dark:border-[#24272F] p-4 sm:p-6 flex flex-col">
              <p class="font-display text-2xl sm:text-3xl font-bold tabular-nums text-zinc-950 dark:text-[#B8FF2C] leading-tight">${st.value}</p>
              <p class="mt-2 text-sm sm:text-[15px] font-semibold text-zinc-900 dark:text-white leading-snug">${st.label}</p>
              <p class="mt-1.5 text-[13px] sm:text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">${st.detail}</p>
            </div>
          `
            )
            .join('')}
        </div>

        <div class="space-y-4">
          <h2 class="font-display text-2xl font-bold text-zinc-950 dark:text-white">How NutriSense Works</h2>
          <div class="grid grid-cols-1 md:grid-cols-3 gap-4">
            ${PRODUCT_INSIGHTS.workflow
              .map(
                (w) => `
              <div class="rounded-3xl bg-white dark:bg-[#131518] border border-zinc-200 dark:border-[#24272F] p-6 space-y-2">
                <span class="font-mono-num text-xs font-bold text-[#658C0A] dark:text-[#B8F527]">${w.step}</span>
                <h3 class="font-display text-lg font-bold text-zinc-950 dark:text-white">${w.title}</h3>
                <p class="text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">${w.desc}</p>
              </div>
            `
              )
              .join('')}
          </div>
        </div>

        <div class="space-y-4">
          <h2 class="font-display text-2xl font-bold text-zinc-950 dark:text-white">Community Outcomes</h2>
          <div class="grid grid-cols-1 md:grid-cols-3 gap-4">
            ${PRODUCT_INSIGHTS.testimonials
              .map(
                (t) => `
              <blockquote class="rounded-3xl bg-white dark:bg-[#131518] border border-zinc-200 dark:border-[#24272F] p-6 flex flex-col justify-between gap-4">
                <p class="text-sm text-zinc-700 dark:text-zinc-200 leading-relaxed">“${t.quote}”</p>
                <footer>
                  <p class="text-sm font-semibold text-zinc-950 dark:text-white">${t.name}</p>
                  <p class="text-[13px] text-zinc-600 dark:text-zinc-400 mt-0.5">${t.role}</p>
                </footer>
              </blockquote>
            `
              )
              .join('')}
          </div>
        </div>
      </section>
    </div>
  `;
}

function renderCompactMacroRow(label, current, target, colorHex) {
  const safeTarget = Math.max(1, Number(target) || 100);
  const pct = Math.min(100, Math.round((current / safeTarget) * 100));
  return `
    <div class="space-y-1">
      <div class="flex justify-between text-xs">
        <span class="font-medium text-zinc-600 dark:text-zinc-300">${label}</span>
        <span class="font-mono-num text-zinc-900 dark:text-zinc-100">${current}g / ${safeTarget}g</span>
      </div>
      <div class="h-1.5 rounded-full bg-zinc-200 dark:bg-[#24272F] overflow-hidden">
        <div class="h-full rounded-full transition-all duration-300" style="width:${pct}%;background:${colorHex};"></div>
      </div>
    </div>
  `;
}

function renderShortcutCard(iconName, title, desc, ctaLabel, viewId, options = {}) {
  const { action = null, badge = '' } = options;
  const triggerAttr = action ? `data-action="${action}"` : `data-nav="${viewId}"`;
  return `
    <button
      type="button"
      ${triggerAttr}
      class="relative text-left rounded-3xl bg-white dark:bg-[#131518] border border-zinc-200 dark:border-[#24272F] hover:border-[#B8FF2C]/80 hover:shadow-[0_0_24px_rgba(184,255,44,0.14)] p-5 sm:p-6 flex flex-col justify-between gap-5 transition-all group cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8FF2C]"
    >
      <div class="space-y-3">
        <div class="flex items-start justify-between gap-3">
          <div class="w-10 h-10 rounded-2xl bg-zinc-100 dark:bg-[#1D2026] text-zinc-900 dark:text-[#B8FF2C] flex items-center justify-center shrink-0">
            ${icon(iconName, 'w-5 h-5')}
          </div>
          ${
            badge
              ? `<span class="px-2.5 py-0.5 rounded-full text-[11px] font-bold tracking-wide uppercase bg-[#B8FF2C]/20 text-[#4D6D00] dark:bg-[#B8FF2C]/15 dark:text-[#B8FF2C] border border-[#658C0A]/30 dark:border-[#B8FF2C]/35 shrink-0">${badge}</span>`
              : ''
          }
        </div>
        <h3 class="font-display text-lg font-bold text-zinc-950 dark:text-white">${title}</h3>
        <p class="text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">${desc}</p>
      </div>
      <span class="inline-flex items-center gap-1 text-sm font-semibold text-[#5A7D08] dark:text-[#B8FF2C]">
        <span>${ctaLabel}</span>
        ${icon('chevronRight', 'w-4 h-4 transition-transform group-hover:translate-x-0.5')}
      </span>
    </button>
  `;
}

export function bindHomeViewEvents(root) {
  root.querySelectorAll('[data-hero-day]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const day = btn.getAttribute('data-hero-day');
      if (day) store.setSelectedPlannerDay(day);
    })
  );

  root.querySelector('[data-action="view-todays-menu"]')?.addEventListener('click', () => {
    store.jumpToTodayPlanner();
  });

  root.querySelector('[data-action="prev-note"]')?.addEventListener('click', () => {
    store.cycleNutriNote(-1);
  });
  root.querySelector('[data-action="next-note"]')?.addEventListener('click', () => {
    store.cycleNutriNote(1);
  });

  root.querySelector('[data-action="open-smart-ai-connect"]')?.addEventListener('click', () => {
    openProfileMcpTab();
    store.setView('profile');
  });

  root.querySelector('[data-action="home-demo-signin"]')?.addEventListener('click', () => {
    store.demoSignIn();
    store.setView('myfoods');
    showToast('Signed in to Demo Profile');
  });

  root.querySelector('[data-action="home-open-auth"]')?.addEventListener('click', () => {
    store.setUI({ authModalOpen: true, authModalTab: 'login' });
  });

  root.querySelector('[data-action="open-weekly-nutricard"]')?.addEventListener('click', () => {
    openWeeklyNutriCardModal();
  });
}
