import {
  calculateNutritionPlan,
  findAllergyConflicts,
  getCurrentDayShortName,
  getOffsetDateISO,
  getTodayISO,
} from '../utils/nutrition.js';
import {
  DAYS_OF_WEEK,
  FOOD_IMAGES,
  ILLNESS_OPTIONS,
  MEAL_CATALOG,
  RECOVERY_MEALS,
} from '../data/catalog.js';
import { supabase } from '../supabaseClient.js';
import {
  clearChatMessageRows,
  clearNotificationRows,
  deleteFoodLogRow,
  deleteNotificationRow,
  fetchUserWorkspace,
  insertChatMessage,
  insertFoodLog,
  insertNotification,
  markAllNotificationsReadRows,
  updateUserProfileFields,
  upsertMealPlanAndItems,
  upsertMealPlanDayItems,
  upsertNotificationPrefs,
  upsertProfileHealthAndTargets,
  upsertSingleMealPlanItem,
} from '../services/supabaseDb.js';
import { processRagChatMessage } from '../services/ragChatbotService.js';
import { showToast } from '../components/toast.js';
import {
  DEFAULT_HYDRATION_GOAL,
  DEFAULT_HYDRATION_INTERVAL_HOURS,
  clampWaterGlasses,
  formatHHMM,
  isHydrationReminderDue,
  isWithinQuietHours,
  shouldSendBrowserPush,
} from '../utils/notifications.js';
import {
  playNotificationChime,
  triggerBrowserNotification,
  triggerNotificationVibration,
} from '../utils/notificationEffects.js';

const LEGACY_STORAGE_KEY = 'nutrisense_state_v1';
const DEMO_STORAGE_KEY = 'nutrisense_demo_state_v1';
const THEME_STORAGE_KEY = 'nutrisense_theme';
const NOTIFICATIONS_STORAGE_KEY = 'nutrisense_notifications_v1';
const NOTIF_PREFS_STORAGE_KEY = 'nutrisense_notification_prefs_v1';
const HYDRATION_STORAGE_KEY = 'nutrisense_hydration_v1';
const MEAL_REMINDER_SENT_KEY = 'nutrisense_meal_reminders_sent_v1';
const PRIVATE_VIEWS = new Set(['myfoods', 'profile']);

function createWelcomeChatMessage() {
  return {
    id: 'chat-welcome',
    role: 'assistant',
    text: 'Hello! I am **NutriSense AI Copilot** (RAG + System Control). Ask me about Bangladeshi/global food nutrition, control your meal plan, log water or meals, activate illness recovery mode, or export your data as an **A4 PDF**.',
    timeLabel: 'Now',
  };
}

function readStoredJSON(key) {
  if (typeof localStorage === 'undefined') {
    return { exists: false, value: null };
  }
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return { exists: false, value: null };
    return { exists: true, value: JSON.parse(raw) };
  } catch {
    return { exists: false, value: null };
  }
}

function writeStoredJSON(key, value) {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors
  }
}

function buildDefaultHydration(today = getTodayISO()) {
  return {
    dateISO: today,
    glasses: 0,
    goalGlasses: DEFAULT_HYDRATION_GOAL,
    lastReminderAt: Date.now(),
  };
}

function readStoredHydration(today = getTodayISO()) {
  const { exists, value } = readStoredJSON(HYDRATION_STORAGE_KEY);
  if (!exists || !value || typeof value !== 'object') {
    return buildDefaultHydration(today);
  }
  const goalGlasses = Number(value.goalGlasses) || DEFAULT_HYDRATION_GOAL;
  const lastReminderAt = Number(value.lastReminderAt) || Date.now();
  if (value.dateISO !== today) {
    return {
      dateISO: today,
      glasses: 0,
      goalGlasses,
      lastReminderAt,
    };
  }
  return {
    dateISO: today,
    glasses: clampWaterGlasses(value.glasses, 16),
    goalGlasses,
    lastReminderAt,
  };
}

function readLocalBrowserPrefs() {
  const { exists, value } = readStoredJSON(NOTIF_PREFS_STORAGE_KEY);
  if (!exists || !value || typeof value !== 'object') return {};
  return {
    browserPushEnabled: Boolean(value.browserPushEnabled),
    soundVibrationEnabled: Boolean(value.soundVibrationEnabled),
    hydrationIntervalEnabled: Boolean(value.hydrationIntervalEnabled),
    hydrationReminderIntervalHours:
      Number(value.hydrationReminderIntervalHours) || DEFAULT_HYDRATION_INTERVAL_HOURS,
  };
}

function pickSafeMeal(slot, userAllergies = [], offset = 0, avoidId = null) {
  const options = MEAL_CATALOG[slot] || [];
  const safeOptions = options.filter(
    (m) => findAllergyConflicts(m.allergens, userAllergies).length === 0
  );
  const pool = safeOptions.length > 0 ? safeOptions : options;
  const filtered = avoidId && pool.length > 1 ? pool.filter((m) => m.id !== avoidId) : pool;
  return { ...filtered[offset % filtered.length] };
}

export function buildWeeklyMealPlan({ allergies = [], illnessMode = 'none', seedOffset = 0 } = {}) {
  const planDays = {};
  const illnessInfo = ILLNESS_OPTIONS.find((i) => i.id === illnessMode) || ILLNESS_OPTIONS[0];

  DAYS_OF_WEEK.forEach((day, idx) => {
    if (illnessMode !== 'none' && RECOVERY_MEALS[illnessMode]) {
      const rec = RECOVERY_MEALS[illnessMode];
      planDays[day] = {
        breakfast:
          findAllergyConflicts(rec.breakfast.allergens, allergies).length === 0
            ? { ...rec.breakfast }
            : pickSafeMeal('breakfast', allergies, idx + seedOffset),
        lunch:
          findAllergyConflicts(rec.lunch.allergens, allergies).length === 0
            ? { ...rec.lunch }
            : pickSafeMeal('lunch', allergies, idx + seedOffset),
        snack:
          findAllergyConflicts(rec.snack.allergens, allergies).length === 0
            ? { ...rec.snack }
            : pickSafeMeal('snack', allergies, idx + seedOffset),
        dinner:
          findAllergyConflicts(rec.dinner.allergens, allergies).length === 0
            ? { ...rec.dinner }
            : pickSafeMeal('dinner', allergies, idx + seedOffset),
      };
    } else {
      planDays[day] = {
        breakfast: pickSafeMeal('breakfast', allergies, idx + seedOffset),
        lunch: pickSafeMeal('lunch', allergies, idx + seedOffset),
        snack: pickSafeMeal('snack', allergies, idx + seedOffset),
        dinner: pickSafeMeal('dinner', allergies, idx + seedOffset),
      };
    }
  });

  return {
    days: planDays,
    adaptedForIllness: illnessMode,
    wellnessSummary: illnessInfo.guidance,
    generatedAt: new Date().toISOString(),
  };
}

function createSeedFoodLogs() {
  const today = getTodayISO();
  const yesterday = getOffsetDateISO(1);
  const twoDaysAgo = getOffsetDateISO(2);
  return [
    {
      id: 'log-seed-1',
      name: 'Avocado Toast + Poached Eggs',
      mealType: 'Breakfast',
      calories: 440,
      proteinG: 22,
      carbsG: 34,
      fatG: 24,
      fiberG: 8,
      portion: '2 slices + 2 eggs',
      image: FOOD_IMAGES.avocadoEggs,
      confidence: 92,
      allergens: ['Gluten', 'Eggs'],
      dateISO: today,
      timeLabel: '08:15 AM',
      source: 'Meal Plan',
    },
    {
      id: 'log-seed-2',
      name: 'Herb Chicken & Quinoa Power Bowl',
      mealType: 'Lunch',
      calories: 560,
      proteinG: 46,
      carbsG: 48,
      fatG: 19,
      fiberG: 9,
      portion: '1 bowl (420g)',
      image: FOOD_IMAGES.quinoaBowl,
      confidence: 95,
      allergens: [],
      dateISO: today,
      timeLabel: '12:50 PM',
      source: 'Photo Scan',
    },
    {
      id: 'log-seed-3',
      name: 'Blueberry Yogurt & Toasted Almonds',
      mealType: 'Snack',
      calories: 245,
      proteinG: 18,
      carbsG: 20,
      fatG: 10,
      fiberG: 4,
      portion: '1 small bowl (180g)',
      image: FOOD_IMAGES.berryYogurt,
      confidence: 91,
      allergens: ['Dairy', 'Tree Nuts'],
      dateISO: today,
      timeLabel: '04:10 PM',
      source: 'Quick Log',
    },
    {
      id: 'log-seed-4',
      name: 'Grilled Atlantic Salmon & Lemon Asparagus',
      mealType: 'Dinner',
      calories: 525,
      proteinG: 44,
      carbsG: 22,
      fatG: 28,
      fiberG: 6,
      portion: '1 fillet (180g)',
      image: FOOD_IMAGES.salmon,
      confidence: 94,
      allergens: ['Fish'],
      dateISO: yesterday,
      timeLabel: '07:20 PM',
      source: 'Photo Scan',
    },
    {
      id: 'log-seed-5',
      name: 'Herb Chicken & Quinoa Power Bowl',
      mealType: 'Lunch',
      calories: 560,
      proteinG: 46,
      carbsG: 48,
      fatG: 19,
      fiberG: 9,
      portion: '1 bowl (420g)',
      image: FOOD_IMAGES.quinoaBowl,
      confidence: 95,
      allergens: [],
      dateISO: yesterday,
      timeLabel: '01:05 PM',
      source: 'Meal Plan',
    },
    {
      id: 'log-seed-6',
      name: 'Greek Yogurt Berry & Chia Bowl',
      mealType: 'Breakfast',
      calories: 365,
      proteinG: 28,
      carbsG: 38,
      fatG: 11,
      fiberG: 7,
      portion: '1 bowl (290g)',
      image: FOOD_IMAGES.berryYogurt,
      confidence: 91,
      allergens: ['Dairy', 'Tree Nuts'],
      dateISO: twoDaysAgo,
      timeLabel: '08:40 AM',
      source: 'Meal Plan',
    },
  ];
}

function readStoredTheme() {
  if (typeof localStorage === 'undefined') return 'dark';
  try {
    const t = localStorage.getItem(THEME_STORAGE_KEY);
    return t === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}

export function createInitialState(preservedTheme = readStoredTheme()) {
  const defaultProfile = {
    id: 'usr-demo-alex',
    name: 'Alex Mercer',
    email: 'alex.mercer@nutrisense.demo',
    avatarInitials: 'AM',
    biometrics: {
      age: 29,
      gender: 'male',
      heightCm: 178,
      weightKg: 76,
      heightUnit: 'cm',
      weightUnit: 'kg',
      jobType: 'desk',
      activityLevel: 'moderate',
      goal: 'recomp',
    },
    healthConditions: [],
    allergies: [],
    illnessMode: 'none',
  };

  const nutritionTargets = calculateNutritionPlan(
    defaultProfile.biometrics,
    defaultProfile.healthConditions
  );

  const mealPlan = buildWeeklyMealPlan({
    allergies: defaultProfile.allergies,
    illnessMode: defaultProfile.illnessMode,
  });

  const today = getTodayISO();

  return {
    theme: preservedTheme,
    authUserId: null,
    isAuthenticated: false,
    isDemoMode: false,
    activeView: 'home',
    selectedPlannerDay: getCurrentDayShortName(),
    selectedDashboardDay: today,
    chartRangeDays: 7,
    nutriNoteIndex: 0,
    profile: defaultProfile,
    nutritionTargets,
    mealPlan,
    foodLogs: createSeedFoodLogs(),
    notifications: [
      {
        id: 'notif-1',
        title: 'Dinner Reminder · 7:00 PM',
        message: 'Grilled Atlantic Salmon & Lemon Asparagus (525 kcal) is scheduled for tonight.',
        category: 'Meal Reminder',
        timeLabel: '18m ago',
        read: false,
      },
      {
        id: 'notif-2',
        title: 'Protein Target Pace',
        message: 'You have logged 86g of your daily protein target so far today.',
        category: 'Macro Insight',
        timeLabel: '2h ago',
        read: false,
      },
      {
        id: 'notif-3',
        title: 'Adaptive Plan Ready',
        message: 'Your Monday–Sunday meal plan is synced to your body recomposition target.',
        category: 'Planner',
        timeLabel: 'Yesterday',
        read: true,
      },
    ],
    notificationPrefs: {
      mealReminders: true,
      hydrationAlerts: true,
      weeklySummary: true,
      illnessCheckins: true,
      quietHoursEnabled: true,
      quietStart: '22:00',
      quietEnd: '07:00',
      browserPushEnabled: false,
      soundVibrationEnabled: false,
      hydrationIntervalEnabled: false,
      hydrationReminderIntervalHours: DEFAULT_HYDRATION_INTERVAL_HOURS,
      mealTimes: {
        Breakfast: '08:00',
        Lunch: '12:45',
        Snack: '16:00',
        Dinner: '19:00',
      },
    },
    hydration: buildDefaultHydration(today),
    chatHistory: [createWelcomeChatMessage()],
  };
}

function mergeNotificationStateFromLocalStorage(baseState) {
  const today = getTodayISO();
  const storedNotifs = readStoredJSON(NOTIFICATIONS_STORAGE_KEY);
  const storedPrefs = readStoredJSON(NOTIF_PREFS_STORAGE_KEY);
  const storedHydration = readStoredHydration(today);

  const nextNotifications =
    storedNotifs.exists && Array.isArray(storedNotifs.value)
      ? storedNotifs.value
      : baseState.notifications;

  const prefOverride =
    storedPrefs.exists && storedPrefs.value && typeof storedPrefs.value === 'object'
      ? storedPrefs.value
      : {};

  return {
    ...baseState,
    notifications: nextNotifications,
    hydration: storedHydration,
    notificationPrefs: {
      ...baseState.notificationPrefs,
      ...prefOverride,
      mealTimes: {
        ...baseState.notificationPrefs.mealTimes,
        ...(prefOverride.mealTimes || {}),
      },
    },
  };
}

function loadDemoOrPublicState() {
  const fallback = mergeNotificationStateFromLocalStorage(createInitialState());
  if (typeof localStorage === 'undefined') return fallback;
  try {
    localStorage.removeItem(LEGACY_STORAGE_KEY);
    const raw = localStorage.getItem(DEMO_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    if (!parsed.isDemoMode) return fallback;
    return mergeNotificationStateFromLocalStorage({
      ...fallback,
      ...parsed,
      authUserId: null,
      selectedPlannerDay: parsed.selectedPlannerDay || fallback.selectedPlannerDay,
      activeView:
        PRIVATE_VIEWS.has(parsed.activeView) && !parsed.isDemoMode
          ? 'home'
          : parsed.activeView || fallback.activeView,
      profile: {
        ...fallback.profile,
        ...(parsed.profile || {}),
        biometrics: {
          ...fallback.profile.biometrics,
          ...(parsed.profile?.biometrics || {}),
        },
      },
      nutritionTargets: {
        ...fallback.nutritionTargets,
        ...(parsed.nutritionTargets || {}),
      },
      mealPlan: {
        ...fallback.mealPlan,
        ...(parsed.mealPlan || {}),
        days: {
          ...fallback.mealPlan.days,
          ...(parsed.mealPlan?.days || {}),
        },
      },
      notificationPrefs: {
        ...fallback.notificationPrefs,
        ...(parsed.notificationPrefs || {}),
        mealTimes: {
          ...fallback.notificationPrefs.mealTimes,
          ...(parsed.notificationPrefs?.mealTimes || {}),
        },
      },
    });
  } catch {
    return fallback;
  }
}

class NutriStore {
  constructor() {
    this.state = loadDemoOrPublicState();
    this.listeners = new Set();
    this._hydratedUserId = null;
    this._hydrationPromise = null;
    this._dismissedProfileSetupUsers = new Set();
    this._signOutPromise = null;
    this.ui = {
      authModalOpen: false,
      authModalTab: 'login',
      authPrefillEmail: '',
      authSuccessMessage: '',
      profileSetupModalOpen: false,
      logoutConfirmOpen: false,
      isLoggingOut: false,
      logoutError: '',
      notificationsOpen: false,
      chatOpen: false,
      chatExpanded: false,
      chatTyping: false,
      simulatedError: false,
      syncError: '',
      isLoadingDashboard: false,
      scannerState: {
        selectedPresetId: 'preset-salmon',
        customUpload: null,
        isScanning: false,
        awaitingConfirmation: false,
        isConfirmed: true,
        detectionSummary: null,
        selectedCandidateKey: null,
        portionMultiplier: 1,
        selectedMealType: 'Dinner',
        result: null,
        ragQuery: '',
        ragFocusItemIdx: 0,
        ragSelectedFoodId: null,
        allergyDrawerOpen: false,
      },
      foodFilter: {
        query: '',
        mealType: 'All',
      },
      recipeModal: {
        open: false,
        tab: 'recipe',
        mealSlot: 'Lunch',
        recipe: null,
        foodTitle: '',
      },
      plannerRag: {
        query: '',
        category: 'all',
        selectedFoodId: 'egg_curry',
        mealSlot: 'Lunch',
        allergyDrawerOpen: false,
      },
    };
  }

  getState() {
    return this.state;
  }

  getUI() {
    return this.ui;
  }

  isSupabaseUser() {
    return Boolean(
      this.state.authUserId && !this.state.isDemoMode && this.state.isAuthenticated
    );
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  persist() {
    if (typeof localStorage === 'undefined') return;
    try {
      localStorage.setItem(THEME_STORAGE_KEY, this.state.theme);
      writeStoredJSON(NOTIFICATIONS_STORAGE_KEY, this.state.notifications || []);
      writeStoredJSON(NOTIF_PREFS_STORAGE_KEY, this.state.notificationPrefs || {});
      writeStoredJSON(HYDRATION_STORAGE_KEY, this.state.hydration || buildDefaultHydration());
      if (this.state.isDemoMode) {
        localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(this.state));
      } else {
        localStorage.removeItem(DEMO_STORAGE_KEY);
      }
    } catch {
      // Ignore storage quota errors in private browsing
    }
  }

  notify() {
    this.persist();
    this.listeners.forEach((fn) => fn(this.state, this.ui));
  }

  setState(updater) {
    const patch = typeof updater === 'function' ? updater(this.state) : updater;
    this.state = { ...this.state, ...patch };
    this.notify();
  }

  setUI(updater) {
    const patch = typeof updater === 'function' ? updater(this.ui) : updater;
    this.ui = { ...this.ui, ...patch };
    this.listeners.forEach((fn) => fn(this.state, this.ui));
  }

  async runDbSync(taskFn) {
    try {
      const data = await taskFn();
      if (this.ui.syncError) {
        this.setUI({ syncError: '' });
      }
      return { ok: true, data };
    } catch (err) {
      const message = err?.message || 'Unable to sync changes with Supabase.';
      this.setUI({ syncError: message });
      showToast(message, 'error');
      return { ok: false, error: message };
    }
  }

  async hydrateFromSupabase(user, { force = false } = {}) {
    if (!user?.id) return null;
    if (!force && this._hydratedUserId === user.id && this.isSupabaseUser()) {
      return this.state;
    }
    if (this._hydrationPromise && !force) {
      return this._hydrationPromise;
    }

    this.setUI({ isLoadingDashboard: true, syncError: '' });

    this._hydrationPromise = (async () => {
      try {
        const defaults = createInitialState(this.state.theme);
        const workspace = await fetchUserWorkspace(user, defaults);
        const { hasSavedHealthProfile, ...workspaceState } = workspace;
        const localBrowserPrefs = readLocalBrowserPrefs();
        const storedHydration = readStoredHydration(getTodayISO());
        this._hydratedUserId = user.id;
        const shouldShowProfileSetup =
          !hasSavedHealthProfile && !this._dismissedProfileSetupUsers.has(user.id);
        this.setState({
          ...workspaceState,
          notificationPrefs: {
            ...defaults.notificationPrefs,
            ...workspaceState.notificationPrefs,
            ...localBrowserPrefs,
          },
          hydration: storedHydration,
          selectedPlannerDay: workspaceState.selectedPlannerDay || getCurrentDayShortName(),
          authUserId: user.id,
          isAuthenticated: true,
          isDemoMode: false,
        });
        this.setUI({
          isLoadingDashboard: false,
          syncError: '',
          authModalOpen: false,
          authPrefillEmail: '',
          authSuccessMessage: '',
          profileSetupModalOpen: shouldShowProfileSetup,
        });
        return this.state;
      } catch (err) {
        const message = err?.message || 'Unable to load your Supabase workspace.';
        const fallbackName = (
          user.user_metadata?.full_name ||
          user.email?.split('@')[0] ||
          'Member'
        ).trim();
        const initials =
          fallbackName
            .split(/\s+/)
            .slice(0, 2)
            .map((p) => p[0]?.toUpperCase() || '')
            .join('') || 'NS';

        this.setState((prev) => ({
          authUserId: user.id,
          isAuthenticated: true,
          isDemoMode: false,
          profile: {
            ...prev.profile,
            id: user.id,
            name: fallbackName,
            email: user.email || prev.profile.email,
            avatarInitials: initials,
          },
        }));
        this.setUI({
          isLoadingDashboard: false,
          syncError: message,
          authModalOpen: false,
          authPrefillEmail: '',
          authSuccessMessage: '',
          profileSetupModalOpen: false,
        });
        showToast(message, 'error');
        return null;
      } finally {
        this._hydrationPromise = null;
      }
    })();

    return this._hydrationPromise;
  }

  async refreshWorkspace() {
    if (!this.isSupabaseUser()) {
      this.setUI({ isLoadingDashboard: true, simulatedError: false, syncError: '' });
      setTimeout(() => {
        this.setUI({ isLoadingDashboard: false });
        showToast('Dashboard synced');
      }, 450);
      return;
    }

    const { data } = await supabase.auth.getUser();
    if (!data?.user) {
      showToast('Session expired. Please sign in again.', 'error');
      await this.signOut({ forceLocalCleanup: true });
      return;
    }

    const hydrated = await this.hydrateFromSupabase(data.user, { force: true });
    if (hydrated) {
      showToast('Synced with Supabase');
    }
  }

  toggleTheme() {
    const next = this.state.theme === 'dark' ? 'light' : 'dark';
    this.setState({ theme: next });
    if (this.isSupabaseUser()) {
      this.runDbSync(() => updateUserProfileFields(this.state.authUserId, { theme: next }));
    }
  }

  setSelectedPlannerDay(day) {
    this.setState({ selectedPlannerDay: day });
    if (this.isSupabaseUser()) {
      this.runDbSync(() =>
        updateUserProfileFields(this.state.authUserId, { selected_planner_day: day })
      );
    }
  }

  setChartRangeDays(days) {
    const range = days === 30 ? 30 : 7;
    this.setState({ chartRangeDays: range });
    if (this.isSupabaseUser()) {
      this.runDbSync(() =>
        updateUserProfileFields(this.state.authUserId, { chart_range_days: range })
      );
    }
  }

  async setView(view) {
    if (PRIVATE_VIEWS.has(view)) {
      let session = null;
      try {
        const { data } = await supabase.auth.getSession();
        session = data?.session || null;
      } catch {
        session = null;
      }

      if (!session && !this.state.isDemoMode) {
        if (window.location.pathname !== '/login') {
          window.history.pushState(null, '', '/login');
        }
        this.setState({ isAuthenticated: false, authUserId: null, activeView: 'home' });
        this.setUI({ authModalOpen: true, authModalTab: 'login' });
        return;
      }

      if (session?.user && (!this.isSupabaseUser() || this._hydratedUserId !== session.user.id)) {
        await this.hydrateFromSupabase(session.user);
      }

      if (view === 'profile') {
        if (window.location.pathname !== '/profile') {
          window.history.pushState(null, '', '/profile');
        }
      } else if (
        window.location.pathname === '/login' ||
        window.location.pathname === '/docs' ||
        window.location.pathname === '/profile' ||
        window.location.pathname === '/community'
      ) {
        window.history.pushState(null, '', '/');
      }
    } else if (view === 'docs') {
      if (window.location.pathname !== '/docs') {
        window.history.pushState(null, '', '/docs');
      }
    } else if (view === 'community') {
      if (window.location.pathname !== '/community') {
        window.history.pushState(null, '', '/community');
      }
    } else if (
      window.location.pathname === '/login' ||
      window.location.pathname === '/docs' ||
      window.location.pathname === '/profile' ||
      window.location.pathname === '/community'
    ) {
      window.history.pushState(null, '', '/');
    }

    this.setState({ activeView: view });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async syncFromSupabaseSession(session) {
    if (session?.user) {
      await this.hydrateFromSupabase(session.user);
    } else if (!this.state.isDemoMode && (this.state.isAuthenticated || this.state.authUserId)) {
      this._hydratedUserId = null;
      const fresh = createInitialState(this.state.theme);
      this.setState({
        ...fresh,
        activeView: PRIVATE_VIEWS.has(this.state.activeView) ? 'home' : this.state.activeView,
      });
      this.setUI({ profileSetupModalOpen: false });
    }
  }

  demoSignIn({ name = 'Alex Mercer', email = 'alex.mercer@nutrisense.demo' } = {}) {
    this._hydratedUserId = null;
    const cleanName = name.trim();
    const initials =
      cleanName
        .split(/\s+/)
        .slice(0, 2)
        .map((p) => p[0]?.toUpperCase() || '')
        .join('') || 'AM';

    this.setState((prev) => ({
      authUserId: null,
      isAuthenticated: true,
      isDemoMode: true,
      selectedPlannerDay: getCurrentDayShortName(),
      profile: {
        ...prev.profile,
        name: cleanName,
        email,
        avatarInitials: initials,
      },
    }));
    this.setUI({
      authModalOpen: false,
      authPrefillEmail: '',
      authSuccessMessage: '',
      profileSetupModalOpen: false,
      syncError: '',
    });
    this.addNotification({
      title: `Signed in as ${cleanName}`,
      message: 'My Foods dashboard, 7/30-day charts, and profile sync are now unlocked.',
      category: 'Account',
    });
  }

  dismissProfileSetupModal() {
    if (this.state.authUserId) {
      this._dismissedProfileSetupUsers.add(this.state.authUserId);
    }
    this.setUI({ profileSetupModalOpen: false });
  }

  openLogoutConfirmModal() {
    if (!this.state.isAuthenticated) return;
    this.setUI({
      logoutConfirmOpen: true,
      isLoggingOut: false,
      logoutError: '',
    });
  }

  closeLogoutConfirmModal() {
    if (this.ui.isLoggingOut) return;
    this.setUI({
      logoutConfirmOpen: false,
      logoutError: '',
    });
  }

  async signOut({ forceLocalCleanup = false } = {}) {
    if (this._signOutPromise) {
      return this._signOutPromise;
    }

    const run = async () => {
      this.setUI({ isLoggingOut: true, logoutError: '' });
      try {
        if (!forceLocalCleanup) {
          const res = await supabase.auth.signOut();
          if (res?.error) {
            throw res.error;
          }
        } else {
          await supabase.auth.signOut().catch(() => {});
        }
      } catch (err) {
        if (!forceLocalCleanup) {
          const message =
            err?.message || 'Unable to sign out right now. Please try again.';
          this.setUI({ isLoggingOut: false, logoutError: message });
          return { ok: false, error: message };
        }
      }

      const wasPrivate = PRIVATE_VIEWS.has(this.state.activeView);
      this._hydratedUserId = null;
      this._dismissedProfileSetupUsers.clear();
      const fresh = createInitialState(this.state.theme);
      this.setState({
        ...fresh,
        activeView: wasPrivate ? 'home' : this.state.activeView,
      });
      this.setUI({
        syncError: '',
        profileSetupModalOpen: false,
        logoutConfirmOpen: false,
        isLoggingOut: false,
        logoutError: '',
      });
      try {
        localStorage.removeItem(DEMO_STORAGE_KEY);
        localStorage.removeItem(LEGACY_STORAGE_KEY);
      } catch {
        // Ignore storage errors
      }
      if (wasPrivate) {
        window.history.pushState(null, '', '/login');
        this.setUI({ authModalOpen: true, authModalTab: 'login' });
      }
      return { ok: true };
    };

    this._signOutPromise = run().finally(() => {
      this._signOutPromise = null;
    });
    return this._signOutPromise;
  }

  async savePersonalProfile({ name, theme, selectedPlannerDay, illnessMode }) {
    const prevSnapshot = {
      theme: this.state.theme,
      selectedPlannerDay: this.state.selectedPlannerDay,
      profile: this.state.profile,
      mealPlan: this.state.mealPlan,
    };

    const nextName = String(name ?? prevSnapshot.profile.name).trim();
    const nextTheme = theme === 'light' ? 'light' : 'dark';
    const nextDay = selectedPlannerDay || prevSnapshot.selectedPlannerDay;
    const nextIllness = illnessMode || prevSnapshot.profile.illnessMode || 'none';
    const illnessChanged = nextIllness !== (prevSnapshot.profile.illnessMode || 'none');

    const initials =
      nextName
        .split(/\s+/)
        .slice(0, 2)
        .map((p) => p[0]?.toUpperCase() || '')
        .join('') || prevSnapshot.profile.avatarInitials;

    const nextMealPlan = illnessChanged
      ? {
          ...buildWeeklyMealPlan({
            allergies: prevSnapshot.profile.allergies,
            illnessMode: nextIllness,
            seedOffset: 0,
          }),
          id: prevSnapshot.mealPlan?.id,
        }
      : prevSnapshot.mealPlan;

    this.setState({
      theme: nextTheme,
      selectedPlannerDay: nextDay,
      profile: {
        ...prevSnapshot.profile,
        name: nextName,
        avatarInitials: initials,
        illnessMode: nextIllness,
      },
      mealPlan: nextMealPlan,
    });

    if (this.isSupabaseUser()) {
      const userId = this.state.authUserId;
      const syncResult = await this.runDbSync(async () => {
        await updateUserProfileFields(userId, {
          name: nextName,
          avatar_initials: initials,
          theme: nextTheme,
          selected_planner_day: nextDay,
          illness_mode: nextIllness,
        });
        if (illnessChanged) {
          const savedPlan = await upsertMealPlanAndItems(userId, this.state.mealPlan);
          this.setState({ mealPlan: savedPlan });
        }
      });

      if (!syncResult.ok) {
        this.setState(prevSnapshot);
        return syncResult;
      }
    }

    this.addNotification({
      title: 'Personal Profile Updated',
      message: `Saved profile preferences for ${nextName}.`,
      category: 'Profile',
    });

    return { ok: true };
  }

  async saveProfileAndTargets({ name, email, biometrics, healthConditions, allergies }) {
    const prevSnapshot = {
      profile: this.state.profile,
      nutritionTargets: this.state.nutritionTargets,
      mealPlan: this.state.mealPlan,
    };
    const prevProfile = prevSnapshot.profile;
    const nextBiometrics = { ...prevProfile.biometrics, ...(biometrics || {}) };
    const nextConditions = Array.isArray(healthConditions)
      ? healthConditions
      : prevProfile.healthConditions;
    const nextAllergies = Array.isArray(allergies) ? allergies : prevProfile.allergies;

    const nextTargets = calculateNutritionPlan(nextBiometrics, nextConditions);
    const nextMealPlan = buildWeeklyMealPlan({
      allergies: nextAllergies,
      illnessMode: prevProfile.illnessMode,
      seedOffset: 0,
    });

    const nextName = name !== undefined ? name : prevProfile.name;
    const initials =
      nextName
        .split(/\s+/)
        .slice(0, 2)
        .map((p) => p[0]?.toUpperCase() || '')
        .join('') || prevProfile.avatarInitials;

    this.setState({
      profile: {
        ...prevProfile,
        name: nextName,
        email: email !== undefined ? email : prevProfile.email,
        avatarInitials: initials,
        biometrics: nextBiometrics,
        healthConditions: nextConditions,
        allergies: nextAllergies,
      },
      nutritionTargets: nextTargets,
      mealPlan: {
        ...nextMealPlan,
        id: this.state.mealPlan?.id,
      },
    });

    if (this.isSupabaseUser()) {
      const userId = this.state.authUserId;
      const syncResult = await this.runDbSync(async () => {
        await upsertProfileHealthAndTargets(userId, this.state);
        const savedPlan = await upsertMealPlanAndItems(userId, this.state.mealPlan);
        this.setState({ mealPlan: savedPlan });
      });
      if (!syncResult.ok) {
        this.setState(prevSnapshot);
        return syncResult;
      }
      this._dismissedProfileSetupUsers.delete(userId);
    }

    if (this.ui.profileSetupModalOpen) {
      this.setUI({ profileSetupModalOpen: false });
    }

    this.addNotification({
      title: 'Nutrition Targets Updated',
      message: `Saved ~${nextTargets.targetCalories} kcal/day target (${nextTargets.proteinG}g P · ${nextTargets.carbsG}g C · ${nextTargets.fatG}g F) and synced your meal plan.`,
      category: 'Profile',
    });

    return { ok: true };
  }

  async setIllnessMode(illnessId) {
    const nextIllness = illnessId || 'none';
    const nextPlan = buildWeeklyMealPlan({
      allergies: this.state.profile.allergies,
      illnessMode: nextIllness,
      seedOffset: 0,
    });

    const info = ILLNESS_OPTIONS.find((i) => i.id === nextIllness) || ILLNESS_OPTIONS[0];
    this.setState((prev) => ({
      profile: {
        ...prev.profile,
        illnessMode: nextIllness,
      },
      mealPlan: {
        ...nextPlan,
        id: prev.mealPlan?.id,
      },
    }));

    if (this.isSupabaseUser()) {
      const userId = this.state.authUserId;
      await this.runDbSync(async () => {
        await updateUserProfileFields(userId, { illness_mode: nextIllness });
        const savedPlan = await upsertMealPlanAndItems(userId, this.state.mealPlan);
        this.setState({ mealPlan: savedPlan });
      });
    }

    this.addNotification({
      title: nextIllness === 'none' ? 'Standard Meal Plan Restored' : `Recovery Mode: ${info.label}`,
      message:
        nextIllness === 'none'
          ? 'Your weekly meal plan has returned to standard macro-balanced meals.'
          : 'Meal Planner and My Foods synced with gentle recovery alternatives.',
      category: 'Wellness',
    });
  }

  async generateMealPlan(seedOffset = Math.floor(Math.random() * 6) + 1) {
    const nextPlan = buildWeeklyMealPlan({
      allergies: this.state.profile.allergies,
      illnessMode: this.state.profile.illnessMode,
      seedOffset,
    });
    this.setState((prev) => ({
      mealPlan: { ...nextPlan, id: prev.mealPlan?.id },
    }));

    if (this.isSupabaseUser()) {
      const userId = this.state.authUserId;
      await this.runDbSync(async () => {
        const savedPlan = await upsertMealPlanAndItems(userId, this.state.mealPlan);
        this.setState({ mealPlan: savedPlan });
      });
    }

    this.addNotification({
      title: 'Weekly Meal Plan Generated',
      message: 'All 7 days refreshed around your targets and allergen filters.',
      category: 'Planner',
    });
  }

  async regenerateDay(day) {
    const currentDay = this.state.mealPlan.days[day] || {};
    const allergies = this.state.profile.allergies;
    const seed = Math.floor(Math.random() * 5) + 1;
    const updatedDay = {
      breakfast: pickSafeMeal('breakfast', allergies, seed, currentDay.breakfast?.id),
      lunch: pickSafeMeal('lunch', allergies, seed + 1, currentDay.lunch?.id),
      snack: pickSafeMeal('snack', allergies, seed + 2, currentDay.snack?.id),
      dinner: pickSafeMeal('dinner', allergies, seed + 3, currentDay.dinner?.id),
    };
    const generatedAt = new Date().toISOString();

    this.setState((prev) => ({
      mealPlan: {
        ...prev.mealPlan,
        days: {
          ...prev.mealPlan.days,
          [day]: updatedDay,
        },
        generatedAt,
      },
    }));

    if (this.isSupabaseUser()) {
      const userId = this.state.authUserId;
      await this.runDbSync(async () => {
        if (this.state.mealPlan.id) {
          await upsertMealPlanDayItems(userId, this.state.mealPlan.id, day, updatedDay, generatedAt);
        } else {
          const savedPlan = await upsertMealPlanAndItems(userId, this.state.mealPlan);
          this.setState({ mealPlan: savedPlan });
        }
      });
    }
  }

  swapMeal(day, slot) {
    const currentMeal = this.state.mealPlan.days?.[day]?.[slot];
    const allergies = this.state.profile.allergies;
    const pool = (MEAL_CATALOG[slot] || []).filter(
      (m) => findAllergyConflicts(m.allergens, allergies).length === 0
    );
    const list = pool.length > 0 ? pool : MEAL_CATALOG[slot] || [];
    const curIdx = list.findIndex((m) => m.id === currentMeal?.id);
    const nextMeal = { ...list[(curIdx + 1) % list.length] };

    this.setState((prev) => ({
      mealPlan: {
        ...prev.mealPlan,
        days: {
          ...prev.mealPlan.days,
          [day]: {
            ...prev.mealPlan.days[day],
            [slot]: nextMeal,
          },
        },
      },
    }));

    if (this.isSupabaseUser()) {
      const userId = this.state.authUserId;
      this.runDbSync(async () => {
        if (this.state.mealPlan.id) {
          await upsertSingleMealPlanItem(userId, this.state.mealPlan.id, day, slot, nextMeal);
        } else {
          const savedPlan = await upsertMealPlanAndItems(userId, this.state.mealPlan);
          this.setState({ mealPlan: savedPlan });
        }
      });
    }

    return nextMeal;
  }

  assignCustomMealToPlan(day, slot, meal) {
    const validDay = DAYS_OF_WEEK.includes(day) ? day : this.state.selectedPlannerDay || 'Mon';
    const cleanSlot = String(slot || 'lunch').toLowerCase();
    const targetSlot = ['breakfast', 'lunch', 'snack', 'dinner'].includes(cleanSlot)
      ? cleanSlot
      : 'lunch';

    const nextMeal = {
      id: meal.id || `rag-${Date.now()}`,
      name: meal.name,
      calories: Math.round(Number(meal.calories) || 0),
      proteinG: Math.round(Number(meal.proteinG) || 0),
      carbsG: Math.round(Number(meal.carbsG) || 0),
      fatG: Math.round(Number(meal.fatG) || 0),
      fiberG: Math.round(Number(meal.fiberG) || 0),
      portion: meal.portion || '1 serving',
      image: meal.image || FOOD_IMAGES.bdRiceBhortaDal,
      allergens: Array.isArray(meal.allergens) ? meal.allergens : [],
      prepMins: Math.round(Number(meal.prepMins) || 15),
      tags: (meal.badges || []).map((b) => b.label).slice(0, 2),
      recipeSteps: meal.recipeSteps || [],
      healthTip: meal.healthTip || '',
      items: meal.items || [],
    };

    this.setState((prev) => ({
      mealPlan: {
        ...prev.mealPlan,
        days: {
          ...prev.mealPlan.days,
          [validDay]: {
            ...(prev.mealPlan.days?.[validDay] || {}),
            [targetSlot]: nextMeal,
          },
        },
      },
    }));

    if (this.isSupabaseUser()) {
      const userId = this.state.authUserId;
      this.runDbSync(async () => {
        if (this.state.mealPlan.id) {
          await upsertSingleMealPlanItem(userId, this.state.mealPlan.id, validDay, targetSlot, nextMeal);
        } else {
          const savedPlan = await upsertMealPlanAndItems(userId, this.state.mealPlan);
          this.setState({ mealPlan: savedPlan });
        }
      });
    }

    return nextMeal;
  }

  async addFoodLog(entry) {
    const now = new Date();
    const timeLabel = now.toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
    });

    const tempId = `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const newEntry = {
      id: tempId,
      name: entry.name,
      mealType: entry.mealType || 'Lunch',
      calories: Math.round(Number(entry.calories) || 0),
      proteinG: Math.round(Number(entry.proteinG) || 0),
      carbsG: Math.round(Number(entry.carbsG) || 0),
      fatG: Math.round(Number(entry.fatG) || 0),
      fiberG: Math.round(Number(entry.fiberG) || 0),
      portion: entry.portion || '1 serving',
      image: entry.image || FOOD_IMAGES.quinoaBowl,
      confidence: entry.confidence || 92,
      allergens: entry.allergens || [],
      dateISO: entry.dateISO || getTodayISO(),
      timeLabel: entry.timeLabel || timeLabel,
      source: entry.source || 'Photo Scan',
    };

    this.setState((prev) => ({
      foodLogs: [newEntry, ...prev.foodLogs],
    }));

    if (this.isSupabaseUser()) {
      const userId = this.state.authUserId;
      const res = await this.runDbSync(() => insertFoodLog(userId, newEntry));
      if (res.ok && res.data) {
        this.setState((prev) => ({
          foodLogs: prev.foodLogs.map((item) => (item.id === tempId ? res.data : item)),
        }));
      } else {
        this.setState((prev) => ({
          foodLogs: prev.foodLogs.filter((item) => item.id !== tempId),
        }));
        return null;
      }
    }

    this.addNotification({
      title: `Logged ${newEntry.name}`,
      message: `+${newEntry.calories} kcal (${newEntry.proteinG}g P) added to ${newEntry.mealType}.`,
      category: 'Food Log',
    });

    return newEntry;
  }

  async deleteFoodLog(id) {
    const removed = this.state.foodLogs.find((entry) => entry.id === id);
    this.setState((prev) => ({
      foodLogs: prev.foodLogs.filter((entry) => entry.id !== id),
    }));

    if (this.isSupabaseUser()) {
      const userId = this.state.authUserId;
      const res = await this.runDbSync(() => deleteFoodLogRow(userId, id));
      if (!res.ok && removed) {
        this.setState((prev) => ({
          foodLogs: [removed, ...prev.foodLogs],
        }));
      }
    }
  }

  addNotification({ title, message, category = 'System' }) {
    const tempId = `notif-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
    const item = {
      id: tempId,
      title,
      message,
      category,
      timeLabel: 'Just now',
      read: false,
    };
    this.setState((prev) => ({
      notifications: [item, ...prev.notifications].slice(0, 20),
    }));

    const prefs = this.state.notificationPrefs || {};
    if (prefs.soundVibrationEnabled) {
      playNotificationChime();
      triggerNotificationVibration(200);
    }
    if (shouldSendBrowserPush(prefs, category, new Date())) {
      triggerBrowserNotification({ title, message, category });
    }

    if (this.isSupabaseUser()) {
      const userId = this.state.authUserId;
      insertNotification(userId, item)
        .then((saved) => {
          this.setState((prev) => ({
            notifications: prev.notifications.map((n) => (n.id === tempId ? saved : n)),
          }));
        })
        .catch(() => {
          // Keep UI notification non-blocking if background notification insert fails
        });
    }
  }

  markAllNotificationsRead() {
    this.setState((prev) => ({
      notifications: prev.notifications.map((n) => ({ ...n, read: true })),
    }));
    if (this.isSupabaseUser()) {
      this.runDbSync(() => markAllNotificationsReadRows(this.state.authUserId));
    }
  }

  deleteNotification(id) {
    if (!id) return;
    this.setState((prev) => ({
      notifications: prev.notifications.filter((n) => n.id !== id),
    }));
    if (this.isSupabaseUser() && !String(id).startsWith('notif-')) {
      this.runDbSync(() => deleteNotificationRow(this.state.authUserId, id));
    }
  }

  clearAllNotifications() {
    this.setState({ notifications: [] });
    if (this.isSupabaseUser()) {
      this.runDbSync(() => clearNotificationRows(this.state.authUserId));
    }
  }

  updateNotificationPrefs(patch) {
    const nextPrefs = {
      ...this.state.notificationPrefs,
      ...patch,
      mealTimes: {
        ...this.state.notificationPrefs.mealTimes,
        ...(patch.mealTimes || {}),
      },
    };
    this.setState({ notificationPrefs: nextPrefs });
    if (this.isSupabaseUser()) {
      this.runDbSync(() => upsertNotificationPrefs(this.state.authUserId, nextPrefs));
    }
  }

  addWaterGlass(delta = 1) {
    const today = getTodayISO();
    const currentHydration =
      this.state.hydration?.dateISO === today
        ? this.state.hydration
        : buildDefaultHydration(today);
    const goal = currentHydration.goalGlasses || DEFAULT_HYDRATION_GOAL;
    const prevGlasses = Number(currentHydration.glasses) || 0;
    const nextGlasses = clampWaterGlasses(prevGlasses + delta, 16);

    this.setState({
      hydration: {
        ...currentHydration,
        dateISO: today,
        glasses: nextGlasses,
        lastReminderAt: delta > 0 ? Date.now() : currentHydration.lastReminderAt,
      },
    });

    if (delta > 0 && prevGlasses < goal && nextGlasses >= goal) {
      this.addNotification({
        title: 'Daily Hydration Goal Reached',
        message: `Great job—you logged ${nextGlasses} of ${goal} glasses of water today.`,
        category: 'Hydration',
      });
    }
  }

  resetWaterTracker() {
    const today = getTodayISO();
    this.setState((prev) => ({
      hydration: {
        dateISO: today,
        glasses: 0,
        goalGlasses: prev.hydration?.goalGlasses || DEFAULT_HYDRATION_GOAL,
        lastReminderAt: Date.now(),
      },
    }));
  }

  checkScheduledReminders(now = new Date()) {
    const prefs = this.state.notificationPrefs || {};
    const today = getTodayISO();

    // 1. Hydration interval reminder (outside Quiet Hours)
    const hydration =
      this.state.hydration?.dateISO === today
        ? this.state.hydration
        : buildDefaultHydration(today);

    if (isHydrationReminderDue(hydration, prefs, now.getTime(), now)) {
      const intervalHrs =
        Number(prefs.hydrationReminderIntervalHours) || DEFAULT_HYDRATION_INTERVAL_HOURS;
      this.setState({
        hydration: {
          ...hydration,
          lastReminderAt: now.getTime(),
        },
      });
      this.addNotification({
        title: 'Hydration Reminder',
        message: `Time for a glass of water (${hydration.glasses}/${hydration.goalGlasses || DEFAULT_HYDRATION_GOAL} glasses today · every ${intervalHrs}h).`,
        category: 'Hydration',
      });
    }

    // 2. Meal-time reminders (outside Quiet Hours)
    if (prefs.mealReminders && !isWithinQuietHours(prefs, now)) {
      const currentHHMM = formatHHMM(now);
      const sentMapRes = readStoredJSON(MEAL_REMINDER_SENT_KEY);
      const sentMap =
        sentMapRes.exists && sentMapRes.value && sentMapRes.value.dateISO === today
          ? sentMapRes.value
          : { dateISO: today, slots: {} };

      Object.entries(prefs.mealTimes || {}).forEach(([slot, timeVal]) => {
        if (timeVal === currentHHMM && !sentMap.slots[slot]) {
          sentMap.slots[slot] = true;
          writeStoredJSON(MEAL_REMINDER_SENT_KEY, sentMap);
          this.addNotification({
            title: `${slot} Reminder · ${timeVal}`,
            message: `Your scheduled ${slot.toLowerCase()} reminder is active—check your daily meal plan.`,
            category: 'Meal Reminder',
          });
        }
      });
    }
  }

  async clearChatHistory() {
    const welcomeMsg = createWelcomeChatMessage();
    this.setState({ chatHistory: [welcomeMsg] });
    if (this.isSupabaseUser()) {
      const userId = this.state.authUserId;
      await this.runDbSync(async () => {
        await clearChatMessageRows(userId);
        await insertChatMessage(userId, welcomeMsg);
      });
    }
  }

  async sendChatMessage(text) {
    const trimmed = String(text || '').trim();
    if (!trimmed || this.ui.chatTyping) return;

    const nowLabel = new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
    const userMsg = { id: `chat-u-${Date.now()}`, role: 'user', text: trimmed, timeLabel: nowLabel };

    this.setState((prev) => ({
      chatHistory: [...prev.chatHistory, userMsg],
    }));
    this.setUI({ chatTyping: true });

    if (this.isSupabaseUser()) {
      const userId = this.state.authUserId;
      insertChatMessage(userId, userMsg)
        .then((saved) => {
          this.setState((prev) => ({
            chatHistory: prev.chatHistory.map((m) => (m.id === userMsg.id ? saved : m)),
          }));
        })
        .catch((err) => {
          this.setUI({ syncError: err?.message || 'Failed to save chat message.' });
        });
    }

    try {
      const result = await processRagChatMessage(trimmed, this);
      const replyTime = new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
      const assistantMsg = {
        id: `chat-a-${Date.now()}`,
        role: 'assistant',
        text: result.text,
        timeLabel: replyTime,
        meta: result.meta || null,
      };

      this.setState((prev) => ({
        chatHistory: [...prev.chatHistory, assistantMsg],
      }));

      if (this.isSupabaseUser()) {
        const userId = this.state.authUserId;
        insertChatMessage(userId, assistantMsg)
          .then((saved) => {
            this.setState((prev) => ({
              chatHistory: prev.chatHistory.map((m) =>
                m.id === assistantMsg.id ? { ...saved, meta: assistantMsg.meta } : m
              ),
            }));
          })
          .catch((err) => {
            this.setUI({ syncError: err?.message || 'Failed to save assistant reply.' });
          });
      }
    } catch {
      const replyTime = new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
      this.setState((prev) => ({
        chatHistory: [
          ...prev.chatHistory,
          {
            id: `chat-err-${Date.now()}`,
            role: 'assistant',
            text: 'Sorry, I encountered an unexpected issue while processing that request. Please try again.',
            timeLabel: replyTime,
          },
        ],
      }));
    } finally {
      this.setUI({ chatTyping: false });
    }
  }

  cycleNutriNote(delta = 1) {
    this.setState((prev) => ({
      nutriNoteIndex: (prev.nutriNoteIndex + delta + 4) % 4,
    }));
  }
}

export const store = new NutriStore();
