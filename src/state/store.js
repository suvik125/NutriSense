import {
  calculateNutritionPlan,
  findAllergyConflicts,
  getCurrentDayShortName,
  getOffsetDateISO,
  getTodayISO,
} from '../utils/nutrition.js';
import {
  getLocalDateKey,
  getRealTimeTodayShort,
  hasLocalDateChanged,
  resolvePlannerDayForDate,
} from '../utils/dateTime.js';
import {
  DAYS_OF_WEEK,
  FOOD_IMAGES,
  ILLNESS_OPTIONS,
  MEAL_CATALOG,
  RECOVERY_MEALS,
} from '../data/catalog.js';
import { supabase } from '../supabaseClient.js';
import { isVoiceCaptureActive } from '../services/voiceAudioEngine.js';
import {
  clearAllChatSessionRows,
  clearNotificationRows,
  createChatSessionRow,
  deleteChatSessionRow,
  deleteFoodLogRow,
  deleteNotificationRow,
  fetchChatSessionMessages,
  fetchChatSessions,
  fetchUserWorkspace,
  insertChatMessageInSession,
  insertFoodLog,
  insertNotification,
  markAllNotificationsReadRows,
  removeUserAvatarFromStorage,
  renameChatSessionRow,
  touchChatSessionUpdatedAt,
  updateUserAvatarUrl,
  updateUserProfileFields,
  uploadUserAvatarToStorage,
  upsertMealPlanAndItems,
  upsertMealPlanDayItems,
  upsertNotificationPrefs,
  upsertProfileHealthAndTargets,
  upsertSingleMealPlanItem,
} from '../services/supabaseDb.js';
import {
  MAX_CLOUD_CHAT_SESSIONS,
  appendLocalChatMessages,
  clearLocalChatSessions,
  deleteLocalChatSession,
  generateChatSessionTitle,
  loadLocalChatSessions,
  loadPinnedChatIds,
  loadSidebarOpenPref,
  removePinnedChatId,
  renameLocalChatSession,
  sanitizeSessionTitle,
  savePinnedChatIds,
  saveSidebarOpenPref,
  togglePinnedChatId,
  upsertLocalChatSession,
} from '../utils/chatSessions.js';
import { isSafeAvatarUrl } from '../utils/avatar.js';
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
import { calculatePersonalizedHydrationTarget } from '../utils/hydrationEngine.js';
import {
  playNotificationChime,
  triggerBrowserNotification,
  triggerNotificationVibration,
} from '../utils/notificationEffects.js';
import {
  calculateMetCalories,
  createDefaultFitJourneyState,
  generateAdaptivePlanProposal,
  generateWeeklyWorkoutPlan,
  stepLiveSessionTick,
} from '../utils/fitjourneyEngine.js';
import { getExerciseById } from '../data/fitjourneyExercises.js';
import {
  fetchFitJourneyWorkspace,
  insertActivityCalorieRow,
  insertBodyMeasurementRow,
  insertRecoveryLogRow,
  insertWorkoutLogRow,
  loadLocalFitJourneyState,
  saveLocalFitJourneyState,
  syncActiveWorkoutProgram,
  syncEmailPreferencesRow,
  syncExerciseProfile,
  triggerFitJourneyEmailAutomation,
} from '../services/fitjourneyDb.js';

const LEGACY_STORAGE_KEY = 'nutrisense_state_v1';
const DEMO_STORAGE_KEY = 'nutrisense_demo_state_v1';
const THEME_STORAGE_KEY = 'nutrisense_theme';
const NOTIFICATIONS_STORAGE_KEY = 'nutrisense_notifications_v1';
const NOTIF_PREFS_STORAGE_KEY = 'nutrisense_notification_prefs_v1';
const HYDRATION_STORAGE_KEY = 'nutrisense_hydration_v1';
const MEAL_REMINDER_SENT_KEY = 'nutrisense_meal_reminders_sent_v1';
const AVATAR_CACHE_STORAGE_KEY = 'nutrisense_avatar_cache_v1';
const PLANNER_DAY_STORAGE_KEY = 'nutrisense_planner_day_v1';
const PRIVATE_VIEWS = new Set(['myfoods', 'profile']);

function createWelcomeChatMessage() {
  return {
    id: 'chat-welcome',
    role: 'assistant',
    text: 'Ask in **বাংলা, Banglish, or English** for exact gram portions, meal & water logging, recovery mode, or **A4 PDF** reports.',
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

function readCachedAvatarUrl(ownerKey) {
  if (!ownerKey) return '';
  const { exists, value } = readStoredJSON(AVATAR_CACHE_STORAGE_KEY);
  if (!exists || !value || typeof value !== 'object') return '';
  const candidate = value[ownerKey];
  return isSafeAvatarUrl(candidate) ? candidate : '';
}

function writeCachedAvatarUrl(ownerKey, avatarUrl) {
  if (!ownerKey) return;
  const { exists, value } = readStoredJSON(AVATAR_CACHE_STORAGE_KEY);
  const map = exists && value && typeof value === 'object' ? { ...value } : {};
  if (avatarUrl && isSafeAvatarUrl(avatarUrl)) {
    map[ownerKey] = avatarUrl;
  } else {
    delete map[ownerKey];
  }
  writeStoredJSON(AVATAR_CACHE_STORAGE_KEY, map);
}

function readStoredPlannerDaySession(ownerKey) {
  const { exists, value } = readStoredJSON(PLANNER_DAY_STORAGE_KEY);
  if (!exists || !value || typeof value !== 'object') return null;
  if (ownerKey && value.ownerKey !== ownerKey) return null;
  return {
    day: typeof value.day === 'string' ? value.day : '',
    dateKey: typeof value.dateKey === 'string' ? value.dateKey : '',
  };
}

function writeStoredPlannerDaySession(ownerKey, day, dateKey) {
  writeStoredJSON(PLANNER_DAY_STORAGE_KEY, {
    ownerKey: ownerKey || 'public',
    day,
    dateKey,
  });
}

function computeHydrationGoalGlasses(profile) {
  try {
    return calculatePersonalizedHydrationTarget(profile, profile?.illnessMode).targetGlasses;
  } catch {
    return DEFAULT_HYDRATION_GOAL;
  }
}

function buildDefaultHydration(today = getTodayISO(), goalGlasses = DEFAULT_HYDRATION_GOAL) {
  return {
    dateISO: today,
    glasses: 0,
    goalGlasses: Number(goalGlasses) || DEFAULT_HYDRATION_GOAL,
    lastReminderAt: Date.now(),
  };
}

function readStoredHydration(today = getTodayISO(), profileGoalGlasses = null) {
  const resolvedGoal = Number(profileGoalGlasses) || null;
  const { exists, value } = readStoredJSON(HYDRATION_STORAGE_KEY);
  if (!exists || !value || typeof value !== 'object') {
    return buildDefaultHydration(today, resolvedGoal || DEFAULT_HYDRATION_GOAL);
  }
  const goalGlasses = resolvedGoal || Number(value.goalGlasses) || DEFAULT_HYDRATION_GOAL;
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
    glasses: clampWaterGlasses(value.glasses, Math.max(24, goalGlasses + 4)),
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
    avatarUrl: '',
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
    selectedPlannerDay: getRealTimeTodayShort(),
    selectedPlannerDate: today,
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
    hydration: buildDefaultHydration(today, computeHydrationGoalGlasses(defaultProfile)),
    chatHistory: [createWelcomeChatMessage()],
    activeChatSessionId: null,
    chatSessions: [],
    pinnedChatIds: loadPinnedChatIds(),
    chatStorageMode: 'local',
    fitjourney: loadLocalFitJourneyState(),
  };
}

function mergeNotificationStateFromLocalStorage(baseState) {
  const today = getTodayISO();
  const storedNotifs = readStoredJSON(NOTIFICATIONS_STORAGE_KEY);
  const storedPrefs = readStoredJSON(NOTIF_PREFS_STORAGE_KEY);
  const storedHydration = readStoredHydration(today, computeHydrationGoalGlasses(baseState.profile));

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
  const localSessions = loadLocalChatSessions();
  const pinnedChatIds = loadPinnedChatIds();
  const baseWithSessions = {
    ...mergeNotificationStateFromLocalStorage(createInitialState()),
    chatHistory: [createWelcomeChatMessage()],
    activeChatSessionId: null,
    chatSessions: localSessions,
    pinnedChatIds,
    chatStorageMode: 'local',
  };
  const fallback = baseWithSessions;
  if (typeof localStorage === 'undefined') return fallback;
  try {
    localStorage.removeItem(LEGACY_STORAGE_KEY);
    const raw = localStorage.getItem(DEMO_STORAGE_KEY);
    if (!raw) {
      const publicSession = readStoredPlannerDaySession('public');
      const resolvedPublic = resolvePlannerDayForDate(
        publicSession?.day,
        publicSession?.dateKey
      );
      return {
        ...fallback,
        selectedPlannerDay: resolvedPublic.selectedPlannerDay,
        selectedPlannerDate: resolvedPublic.selectedPlannerDate,
      };
    }
    const parsed = JSON.parse(raw);
    if (!parsed.isDemoMode) {
      const publicSession = readStoredPlannerDaySession('public');
      const resolvedPublic = resolvePlannerDayForDate(
        publicSession?.day,
        publicSession?.dateKey
      );
      return {
        ...fallback,
        selectedPlannerDay: resolvedPublic.selectedPlannerDay,
        selectedPlannerDate: resolvedPublic.selectedPlannerDate,
      };
    }
    const resolvedDemo = resolvePlannerDayForDate(
      parsed.selectedPlannerDay,
      parsed.selectedPlannerDate
    );
    return mergeNotificationStateFromLocalStorage({
      ...fallback,
      ...parsed,
      authUserId: null,
      chatHistory: [createWelcomeChatMessage()],
      activeChatSessionId: null,
      chatSessions: localSessions,
      pinnedChatIds,
      chatStorageMode: 'local',
      selectedPlannerDay: resolvedDemo.selectedPlannerDay,
      selectedPlannerDate: resolvedDemo.selectedPlannerDate,
      selectedDashboardDay: getLocalDateKey(),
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
    this._lastKnownLocalDate = getLocalDateKey();
    this._chatSessionsLoadedOwner = null;
    this._chatSessionMessagesCache = new Map();
    this._chatSessionRequestSeq = 0;
    const savedSidebarPref = loadSidebarOpenPref();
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
      weeklyCardModalOpen: false,
      chatOpen: false,
      chatExpanded: false,
      chatFullPage: false,
      chatSize: null,
      chatTyping: false,
      chatSidebarOpen: savedSidebarPref !== null ? savedSidebarPref : true,
      chatSidebarSectionFocus: null,
      chatDrawerOpen: false,
      chatSessionsLoading: false,
      chatMessagesLoading: false,
      chatSearchOpen: false,
      chatSearchQuery: '',
      chatRenamingSessionId: null,
      chatDeletingSessionId: null,
      chatConfirmClearAll: false,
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
        mode: 'recipe', // 'recipe' | 'purchase'
        tab: 'recipe',
        mealSlot: 'Lunch',
        dateISO: '',
        dateScopeKey: '',
        recipe: null,
        foodTitle: '',
      },
      mealActionDates: {},
      mealDatePicker: {
        open: false,
        scopeKey: '',
        title: '',
        dateISO: '',
      },
      plannerRag: {
        query: '',
        category: 'all',
        selectedFoodId: 'egg_curry',
        mealSlot: 'Lunch',
        filtersExpanded: false,
        allergyDrawerOpen: false,
        modalAllergyDrawerOpen: false,
        modalOpen: false,
        dropdownOpen: false,
        didYouMeanQuery: '',
      },
      myFoodsAdvisor: {
        mealSlot: 'Lunch',
        searchQuery: '',
        category: 'all',
        selectedItems: [],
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
      if (this.state.fitjourney) {
        saveLocalFitJourneyState(this.state.fitjourney);
      }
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
        const { hasSavedHealthProfile, storedPlannerDay, ...workspaceState } = workspace;
        const localBrowserPrefs = readLocalBrowserPrefs();
        const storedHydration = readStoredHydration(getTodayISO());
        const fjWorkspace = await fetchFitJourneyWorkspace(user.id).catch(() => ({
          migrated: false,
          data: loadLocalFitJourneyState(),
        }));
        this._hydratedUserId = user.id;
        const shouldShowProfileSetup =
          !hasSavedHealthProfile && !this._dismissedProfileSetupUsers.has(user.id);
        const remoteAvatarUrl = isSafeAvatarUrl(workspaceState.profile?.avatarUrl)
          ? workspaceState.profile.avatarUrl
          : '';
        const resolvedAvatarUrl = remoteAvatarUrl || readCachedAvatarUrl(user.id);
        if (remoteAvatarUrl) {
          writeCachedAvatarUrl(user.id, remoteAvatarUrl);
        }

        const todayKey = getLocalDateKey();
        const realTodayShort = getRealTimeTodayShort();
        const userSession = readStoredPlannerDaySession(user.id);
        const resolvedPlanner = resolvePlannerDayForDate(
          userSession?.day,
          userSession?.dateKey
        );
        this._lastKnownLocalDate = todayKey;
        writeStoredPlannerDaySession(
          user.id,
          resolvedPlanner.selectedPlannerDay,
          resolvedPlanner.selectedPlannerDate
        );
        const isNewAuthUser = this._chatSessionsLoadedOwner !== user.id;
        if (isNewAuthUser) {
          this._chatSessionsLoadedOwner = null;
          this._chatSessionMessagesCache.clear();
        }
        this.setState((prev) => ({
          ...workspaceState,
          chatHistory: isNewAuthUser ? [createWelcomeChatMessage()] : prev.chatHistory,
          activeChatSessionId: isNewAuthUser ? null : prev.activeChatSessionId,
          chatSessions: isNewAuthUser ? [] : prev.chatSessions,
          chatStorageMode: isNewAuthUser ? 'cloud' : prev.chatStorageMode,
          profile: {
            ...workspaceState.profile,
            avatarUrl: resolvedAvatarUrl,
          },
          fitjourney: fjWorkspace.data || createDefaultFitJourneyState(),
          notificationPrefs: {
            ...defaults.notificationPrefs,
            ...workspaceState.notificationPrefs,
            ...localBrowserPrefs,
          },
          hydration: {
            ...storedHydration,
            goalGlasses: computeHydrationGoalGlasses(workspaceState.profile),
          },
          selectedPlannerDay: resolvedPlanner.selectedPlannerDay,
          selectedPlannerDate: resolvedPlanner.selectedPlannerDate,
          selectedDashboardDay: todayKey,
          authUserId: user.id,
          isAuthenticated: true,
          isDemoMode: false,
        }));
        // Keep public.user_profiles.selected_planner_day aligned with today's real-time local weekday
        if (storedPlannerDay !== realTodayShort) {
          updateUserProfileFields(user.id, { selected_planner_day: realTodayShort }).catch(() => {});
        }
        this.setUI({
          isLoadingDashboard: false,
          syncError: '',
          authModalOpen: false,
          authPrefillEmail: '',
          authSuccessMessage: '',
          profileSetupModalOpen: shouldShowProfileSetup,
        });
        if (this.ui.chatOpen) {
          this.loadChatSessions({ force: isNewAuthUser });
        }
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

  /**
   * Silent, throttled background re-sync triggered on browser tab focus so changes made
   * externally via NutriSense MCP (ChatGPT, Claude, Gemini, Cursor) appear automatically
   * without consuming Supabase Free Plan's 200-connection Realtime WebSocket quota.
   */
  async refreshWorkspaceSilentlyOnFocus(minCooldownMs = 15000) {
    if (!this.isSupabaseUser() || !this.state.authUserId) return;
    if (this._hydrationPromise || this._silentFocusSyncPromise) return;
    if (
      this.ui.scannerState?.isScanning ||
      this.ui.scannerState?.awaitingConfirmation ||
      this.ui.profileSetupModalOpen ||
      this.ui.isLoggingOut
    ) {
      return;
    }
    try {
      if (isVoiceCaptureActive()) return;
    } catch {
      // Fail-safe: never block normal sync if voice module errors
    }

    const nowMs = Date.now();
    if (this._lastSilentFocusSyncAt && nowMs - this._lastSilentFocusSyncAt < minCooldownMs) {
      return;
    }
    this._lastSilentFocusSyncAt = nowMs;

    this._silentFocusSyncPromise = (async () => {
      try {
        const { data: sessionData } = await supabase.auth.getSession();
        const user = sessionData?.session?.user;
        if (!user?.id || user.id !== this.state.authUserId) return;

        const defaults = createInitialState(this.state.theme);
        const [workspace, fjWorkspace] = await Promise.all([
          fetchUserWorkspace(user, defaults),
          fetchFitJourneyWorkspace(user.id).catch(() => null),
        ]);

        const remoteAvatarUrl = isSafeAvatarUrl(workspace.profile?.avatarUrl)
          ? workspace.profile.avatarUrl
          : readCachedAvatarUrl(user.id);

        this.setState((prev) => ({
          ...prev,
          theme: workspace.theme,
          profile: {
            ...workspace.profile,
            avatarUrl: remoteAvatarUrl,
          },
          nutritionTargets: workspace.nutritionTargets,
          mealPlan: workspace.mealPlan,
          foodLogs: workspace.foodLogs,
          notifications: workspace.notifications,
          ...(fjWorkspace?.migrated && fjWorkspace?.data
            ? {
                fitjourney: {
                  ...prev.fitjourney,
                  ...fjWorkspace.data,
                  dailyChecklists: prev.fitjourney?.dailyChecklists || {},
                  activeLiveSession: prev.fitjourney?.activeLiveSession || null,
                },
              }
            : {}),
        }));
      } catch {
        // Keep current in-memory state silently if offline
      } finally {
        this._silentFocusSyncPromise = null;
      }
    })();

    return this._silentFocusSyncPromise;
  }

  toggleTheme() {
    const next = this.state.theme === 'dark' ? 'light' : 'dark';
    this.setState({ theme: next });
    if (this.isSupabaseUser()) {
      this.runDbSync(() => updateUserProfileFields(this.state.authUserId, { theme: next }));
    }
  }

  _getPlannerSessionOwnerKey() {
    if (this.isSupabaseUser() && this.state.authUserId) return this.state.authUserId;
    if (this.state.isDemoMode) return 'demo';
    return 'public';
  }

  setSelectedPlannerDay(day) {
    const todayKey = getLocalDateKey();
    const realTodayShort = getRealTimeTodayShort();
    const nextDay = DAYS_OF_WEEK.includes(day) ? day : realTodayShort;
    this._lastKnownLocalDate = todayKey;
    writeStoredPlannerDaySession(this._getPlannerSessionOwnerKey(), nextDay, todayKey);
    if (
      this.state.selectedPlannerDay !== nextDay ||
      this.state.selectedPlannerDate !== todayKey
    ) {
      this.setState({
        selectedPlannerDay: nextDay,
        selectedPlannerDate: todayKey,
      });
    }
  }

  jumpToTodayPlanner() {
    const todayKey = getLocalDateKey();
    const realTodayShort = getRealTimeTodayShort();
    this._lastKnownLocalDate = todayKey;
    writeStoredPlannerDaySession(this._getPlannerSessionOwnerKey(), realTodayShort, todayKey);
    if (
      this.state.selectedPlannerDay !== realTodayShort ||
      this.state.selectedPlannerDate !== todayKey
    ) {
      this.setState({
        selectedPlannerDay: realTodayShort,
        selectedPlannerDate: todayKey,
      });
    }
    this.setView('planner');
  }

  syncRealTimeDay(now = new Date()) {
    const { changed: clockDateChanged, todayKey, nextDay } = hasLocalDateChanged(
      this._lastKnownLocalDate,
      now
    );
    const plannerDateStale =
      !this.state.selectedPlannerDate || this.state.selectedPlannerDate !== todayKey;
    const dashboardDayChanged =
      Boolean(this.state.selectedDashboardDay) && this.state.selectedDashboardDay !== todayKey;
    const hydrationDateChanged =
      Boolean(this.state.hydration?.dateISO) && this.state.hydration.dateISO !== todayKey;

    if (!clockDateChanged && !plannerDateStale && !dashboardDayChanged && !hydrationDateChanged) {
      return false;
    }

    this._lastKnownLocalDate = todayKey;
    writeStoredPlannerDaySession(this._getPlannerSessionOwnerKey(), nextDay.short, todayKey);

    this.setState((prev) => ({
      selectedPlannerDay: nextDay.short,
      selectedPlannerDate: todayKey,
      selectedDashboardDay: todayKey,
      hydration: hydrationDateChanged
        ? buildDefaultHydration(todayKey, computeHydrationGoalGlasses(prev.profile))
        : prev.hydration,
    }));

    if (this.isSupabaseUser()) {
      updateUserProfileFields(this.state.authUserId, {
        selected_planner_day: nextDay.short,
      }).catch(() => {});
    }

    return true;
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
        window.location.pathname === '/community' ||
        window.location.pathname === '/fitjourney'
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
    } else if (view === 'fitjourney') {
      if (window.location.pathname !== '/fitjourney') {
        window.history.pushState(null, '', '/fitjourney');
      }
    } else if (
      window.location.pathname === '/login' ||
      window.location.pathname === '/docs' ||
      window.location.pathname === '/profile' ||
      window.location.pathname === '/community' ||
      window.location.pathname === '/fitjourney'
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
      this._chatSessionsLoadedOwner = null;
      this._chatSessionMessagesCache.clear();
      const fresh = createInitialState(this.state.theme);
      this.setState({
        ...fresh,
        chatSessions: loadLocalChatSessions(),
        chatStorageMode: 'local',
        activeView: PRIVATE_VIEWS.has(this.state.activeView) ? 'home' : this.state.activeView,
      });
      this.setUI({
        profileSetupModalOpen: false,
        chatDrawerOpen: false,
        chatRenamingSessionId: null,
        chatDeletingSessionId: null,
        chatConfirmClearAll: false,
      });
    }
  }

  demoSignIn({ name = 'Alex Mercer', email = 'alex.mercer@nutrisense.demo' } = {}) {
    this._hydratedUserId = null;
    this._chatSessionsLoadedOwner = null;
    this._chatSessionMessagesCache.clear();
    const cleanName = name.trim();
    const initials =
      cleanName
        .split(/\s+/)
        .slice(0, 2)
        .map((p) => p[0]?.toUpperCase() || '')
        .join('') || 'AM';

    const cachedDemoAvatar = readCachedAvatarUrl('demo');
    const todayKey = getLocalDateKey();
    const realTodayShort = getRealTimeTodayShort();
    this._lastKnownLocalDate = todayKey;
    writeStoredPlannerDaySession('demo', realTodayShort, todayKey);
    const localSessions = loadLocalChatSessions();
    this.setState((prev) => ({
      authUserId: null,
      isAuthenticated: true,
      isDemoMode: true,
      activeChatSessionId: null,
      chatHistory: [createWelcomeChatMessage()],
      chatSessions: localSessions,
      chatStorageMode: 'local',
      selectedPlannerDay: realTodayShort,
      selectedPlannerDate: todayKey,
      profile: {
        ...prev.profile,
        name: cleanName,
        email,
        avatarInitials: initials,
        avatarUrl: isSafeAvatarUrl(prev.profile?.avatarUrl)
          ? prev.profile.avatarUrl
          : cachedDemoAvatar,
      },
    }));
    this.setUI({
      authModalOpen: false,
      authPrefillEmail: '',
      authSuccessMessage: '',
      profileSetupModalOpen: false,
      syncError: '',
      chatDrawerOpen: false,
      chatRenamingSessionId: null,
      chatDeletingSessionId: null,
      chatConfirmClearAll: false,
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
      this._chatSessionsLoadedOwner = null;
      this._chatSessionMessagesCache.clear();
      this._dismissedProfileSetupUsers.clear();
      const fresh = createInitialState(this.state.theme);
      this.setState({
        ...fresh,
        chatSessions: loadLocalChatSessions(),
        chatStorageMode: 'local',
        activeView: wasPrivate ? 'home' : this.state.activeView,
      });
      this.setUI({
        syncError: '',
        profileSetupModalOpen: false,
        logoutConfirmOpen: false,
        isLoggingOut: false,
        logoutError: '',
        chatDrawerOpen: false,
        chatSearchOpen: false,
        chatSearchQuery: '',
        chatRenamingSessionId: null,
        chatDeletingSessionId: null,
        chatConfirmClearAll: false,
      });
      try {
        localStorage.removeItem(DEMO_STORAGE_KEY);
        localStorage.removeItem(LEGACY_STORAGE_KEY);
        localStorage.removeItem(PLANNER_DAY_STORAGE_KEY);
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
    const todayKey = getLocalDateKey();
    const realTodayShort = getRealTimeTodayShort();
    const resolvedPlanner = resolvePlannerDayForDate(
      this.state.selectedPlannerDay,
      this.state.selectedPlannerDate
    );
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
      selectedPlannerDay: resolvedPlanner.selectedPlannerDay,
      selectedPlannerDate: todayKey,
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
          selected_planner_day: realTodayShort,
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

  async uploadUserAvatar({ blob, dataUrl, mimeType = 'image/webp', extension = 'webp' }) {
    if (!isSafeAvatarUrl(dataUrl)) {
      return { ok: false, error: 'Processed avatar image is invalid.' };
    }

    const prevAvatarUrl = this.state.profile?.avatarUrl || '';
    const isSupa = this.isSupabaseUser();
    const ownerKey = isSupa ? this.state.authUserId : 'demo';

    let finalUrl = dataUrl;
    let storageMode = isSupa ? 'data-url-fallback' : 'local-demo';

    if (isSupa) {
      const userId = this.state.authUserId;
      // 1. Try Supabase Storage bucket 'avatars' first
      if (blob) {
        const storageRes = await uploadUserAvatarToStorage(userId, blob, {
          mimeType,
          extension,
        });
        if (storageRes.ok && isSafeAvatarUrl(storageRes.publicUrl)) {
          finalUrl = storageRes.publicUrl;
          storageMode = 'supabase-storage';
        }
      }

      // 2. Optimistically update state & local cache so every surface updates immediately
      writeCachedAvatarUrl(ownerKey, finalUrl);
      this.setState((prev) => ({
        profile: {
          ...prev.profile,
          avatarUrl: finalUrl,
        },
      }));

      // 3. Persist avatar_url to public.user_profiles
      const dbSync = await this.runDbSync(() => updateUserAvatarUrl(userId, finalUrl));
      if (!dbSync.ok) {
        writeCachedAvatarUrl(ownerKey, prevAvatarUrl);
        this.setState((prev) => ({
          profile: {
            ...prev.profile,
            avatarUrl: prevAvatarUrl,
          },
        }));
        return { ok: false, error: dbSync.error || 'Could not save profile picture.' };
      }

      if (dbSync.data?.columnMissing) {
        storageMode = 'local-cache-pending-migration';
      }
    } else {
      writeCachedAvatarUrl(ownerKey, finalUrl);
      this.setState((prev) => ({
        profile: {
          ...prev.profile,
          avatarUrl: finalUrl,
        },
      }));
    }

    this.addNotification({
      title: 'Profile Photo Updated',
      message: 'Your profile picture is now synced across NutriSense and FitJourney.',
      category: 'Profile',
    });

    return { ok: true, avatarUrl: finalUrl, storageMode };
  }

  async removeUserAvatar() {
    const prevAvatarUrl = this.state.profile?.avatarUrl || '';
    const isSupa = this.isSupabaseUser();
    const ownerKey = isSupa ? this.state.authUserId : 'demo';

    writeCachedAvatarUrl(ownerKey, '');
    this.setState((prev) => ({
      profile: {
        ...prev.profile,
        avatarUrl: '',
      },
    }));

    if (isSupa) {
      const userId = this.state.authUserId;
      await removeUserAvatarFromStorage(userId);
      const dbSync = await this.runDbSync(() => updateUserAvatarUrl(userId, ''));
      if (!dbSync.ok) {
        writeCachedAvatarUrl(ownerKey, prevAvatarUrl);
        this.setState((prev) => ({
          profile: {
            ...prev.profile,
            avatarUrl: prevAvatarUrl,
          },
        }));
        return { ok: false, error: dbSync.error || 'Could not remove profile picture.' };
      }
    }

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

    const nextProfile = {
      ...prevProfile,
      name: nextName,
      email: email !== undefined ? email : prevProfile.email,
      avatarInitials: initials,
      biometrics: nextBiometrics,
      healthConditions: nextConditions,
      allergies: nextAllergies,
    };
    const nextGoalGlasses = computeHydrationGoalGlasses(nextProfile);

    this.setState((prev) => ({
      profile: nextProfile,
      nutritionTargets: nextTargets,
      mealPlan: {
        ...nextMealPlan,
        id: prev.mealPlan?.id,
      },
      hydration: {
        ...(prev.hydration || buildDefaultHydration(getTodayISO(), nextGoalGlasses)),
        goalGlasses: nextGoalGlasses,
      },
    }));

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
    this.setState((prev) => {
      const nextProfile = {
        ...prev.profile,
        illnessMode: nextIllness,
      };
      const nextGoalGlasses = computeHydrationGoalGlasses(nextProfile);
      return {
        profile: nextProfile,
        mealPlan: {
          ...nextPlan,
          id: prev.mealPlan?.id,
        },
        hydration: {
          ...(prev.hydration || buildDefaultHydration(getTodayISO(), nextGoalGlasses)),
          goalGlasses: nextGoalGlasses,
        },
      };
    });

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
    const enablingInterval =
      patch.hydrationIntervalEnabled === true && !this.state.notificationPrefs?.hydrationIntervalEnabled;
    if (enablingInterval) {
      const today = getTodayISO();
      const goal = computeHydrationGoalGlasses(this.state.profile);
      const curHydration =
        this.state.hydration?.dateISO === today
          ? this.state.hydration
          : buildDefaultHydration(today, goal);
      this.setState({
        notificationPrefs: nextPrefs,
        hydration: {
          ...curHydration,
          goalGlasses: goal,
          lastReminderAt: Date.now(),
        },
      });
    } else {
      this.setState({ notificationPrefs: nextPrefs });
    }
    if (this.isSupabaseUser()) {
      this.runDbSync(() => upsertNotificationPrefs(this.state.authUserId, nextPrefs));
    }
  }

  addWaterGlass(delta = 1) {
    const today = getTodayISO();
    const goal = computeHydrationGoalGlasses(this.state.profile);
    const currentHydration =
      this.state.hydration?.dateISO === today
        ? this.state.hydration
        : buildDefaultHydration(today, goal);
    const prevGlasses = Number(currentHydration.glasses) || 0;
    const maxCap = Math.max(24, goal + 4);
    const nextGlasses = clampWaterGlasses(prevGlasses + delta, maxCap);

    this.setState({
      hydration: {
        ...currentHydration,
        dateISO: today,
        glasses: nextGlasses,
        goalGlasses: goal,
        lastReminderAt: delta > 0 ? Date.now() : currentHydration.lastReminderAt,
      },
    });

    if (delta > 0 && prevGlasses < goal && nextGlasses >= goal) {
      this.addNotification({
        title: 'Daily Hydration Goal Reached',
        message: `Great job—you logged ${nextGlasses} of ${goal} glasses (${nextGlasses * 250} ml) today.`,
        category: 'Hydration',
      });
    }
  }

  setWaterGlasses(targetCount) {
    const today = getTodayISO();
    const goal = computeHydrationGoalGlasses(this.state.profile);
    const currentHydration =
      this.state.hydration?.dateISO === today
        ? this.state.hydration
        : buildDefaultHydration(today, goal);
    const prevGlasses = Number(currentHydration.glasses) || 0;
    const maxCap = Math.max(24, goal + 4);
    const nextGlasses = clampWaterGlasses(targetCount, maxCap);

    this.setState({
      hydration: {
        ...currentHydration,
        dateISO: today,
        glasses: nextGlasses,
        goalGlasses: goal,
        lastReminderAt: nextGlasses > prevGlasses ? Date.now() : currentHydration.lastReminderAt,
      },
    });

    if (nextGlasses > prevGlasses && prevGlasses < goal && nextGlasses >= goal) {
      this.addNotification({
        title: 'Daily Hydration Goal Reached',
        message: `Great job—you logged ${nextGlasses} of ${goal} glasses (${nextGlasses * 250} ml) today.`,
        category: 'Hydration',
      });
    }
  }

  resetWaterTracker() {
    const today = getTodayISO();
    const goal = computeHydrationGoalGlasses(this.state.profile);
    this.setState({
      hydration: {
        dateISO: today,
        glasses: 0,
        goalGlasses: goal,
        lastReminderAt: Date.now(),
      },
    });
  }

  checkScheduledReminders(now = new Date()) {
    const prefs = this.state.notificationPrefs || {};
    const today = getTodayISO();
    const goal = computeHydrationGoalGlasses(this.state.profile);

    // 1. Hydration interval reminder (outside Quiet Hours)
    const hydration =
      this.state.hydration?.dateISO === today
        ? { ...this.state.hydration, goalGlasses: goal }
        : buildDefaultHydration(today, goal);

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
        message: `Time for a glass of water (${hydration.glasses}/${goal} glasses today · every ${intervalHrs}h).`,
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

  setChatSidebarOpen(isOpen) {
    const next = Boolean(isOpen);
    saveSidebarOpenPref(next);
    this.setUI({
      chatSidebarOpen: next,
      ...(next
        ? {}
        : {
            chatRenamingSessionId: null,
            chatDeletingSessionId: null,
            chatConfirmClearAll: false,
          }),
    });
  }

  setChatDrawerOpen(isOpen) {
    const next = Boolean(isOpen);
    this.setUI({
      chatDrawerOpen: next,
      ...(next
        ? {}
        : {
            chatRenamingSessionId: null,
            chatDeletingSessionId: null,
            chatConfirmClearAll: false,
          }),
    });
  }

  async loadChatSessions({ force = false } = {}) {
    const isCloudEligible = this.isSupabaseUser();
    const ownerKey = isCloudEligible ? this.state.authUserId : 'local';

    if (!force && this._chatSessionsLoadedOwner === ownerKey) {
      return this.state.chatSessions;
    }

    if (!isCloudEligible) {
      const localSessions = loadLocalChatSessions();
      localSessions.forEach((s) => {
        if (Array.isArray(s.messages)) {
          this._chatSessionMessagesCache.set(s.id, s.messages);
        }
      });
      this._chatSessionsLoadedOwner = 'local';
      this.setState({
        chatSessions: localSessions,
        chatStorageMode: 'local',
      });
      return localSessions;
    }

    const userId = this.state.authUserId;
    this.setUI({ chatSessionsLoading: true });
    try {
      const res = await fetchChatSessions(userId, MAX_CLOUD_CHAT_SESSIONS);
      if (this.state.authUserId !== userId) return this.state.chatSessions;

      if (res.ok) {
        this._chatSessionsLoadedOwner = userId;
        this.setState({
          chatSessions: res.sessions,
          chatStorageMode: 'cloud',
        });
        return res.sessions;
      }

      // Graceful zero-crash fallback when SQL migration has not been run yet or DB is offline
      const localSessions = loadLocalChatSessions();
      localSessions.forEach((s) => {
        if (Array.isArray(s.messages)) {
          this._chatSessionMessagesCache.set(s.id, s.messages);
        }
      });
      this._chatSessionsLoadedOwner = userId;
      this.setState({
        chatSessions: localSessions,
        chatStorageMode: 'local',
      });
      return localSessions;
    } finally {
      this.setUI({ chatSessionsLoading: false });
    }
  }

  startNewChatSession() {
    this._chatSessionRequestSeq += 1;
    this.setState({
      activeChatSessionId: null,
      chatHistory: [createWelcomeChatMessage()],
    });
    this.setUI({
      chatDrawerOpen: false,
      chatMessagesLoading: false,
      chatTyping: false,
      chatRenamingSessionId: null,
      chatDeletingSessionId: null,
      chatConfirmClearAll: false,
    });
  }

  clearChatHistory() {
    // Non-destructive reset: returns to a fresh AI Welcome Hub without deleting saved sessions
    this.startNewChatSession();
  }

  async selectChatSession(sessionId) {
    if (!sessionId) return;
    const targetSession = (this.state.chatSessions || []).find((s) => s.id === sessionId);
    if (!targetSession) return;

    const reqSeq = ++this._chatSessionRequestSeq;
    const isLocalId = String(sessionId).startsWith('local-chat-');
    const cachedMsgs = this._chatSessionMessagesCache.get(sessionId);

    this.setUI({
      chatDrawerOpen: false,
      chatRenamingSessionId: null,
      chatDeletingSessionId: null,
      chatConfirmClearAll: false,
      chatMessagesLoading:
        this.state.chatStorageMode === 'cloud' && !isLocalId && !Array.isArray(cachedMsgs),
    });

    if (this.state.chatStorageMode === 'cloud' && this.isSupabaseUser() && !isLocalId) {
      if (Array.isArray(cachedMsgs) && cachedMsgs.length > 0) {
        this.setState({
          activeChatSessionId: sessionId,
          chatHistory: cachedMsgs,
        });
      } else {
        this.setState({
          activeChatSessionId: sessionId,
          chatHistory: [],
        });
      }

      const userId = this.state.authUserId;
      const res = await fetchChatSessionMessages(userId, sessionId);
      if (reqSeq !== this._chatSessionRequestSeq) return;

      this.setUI({ chatMessagesLoading: false });
      if (res.ok) {
        const msgs = res.messages.length > 0 ? res.messages : [createWelcomeChatMessage()];
        this._chatSessionMessagesCache.set(sessionId, res.messages);
        this.setState({
          activeChatSessionId: sessionId,
          chatHistory: msgs,
        });
        return;
      }

      if (res.schemaMissing) {
        this.setState({ chatStorageMode: 'local' });
      }
      const fallbackLocal = loadLocalChatSessions().find((s) => s.id === sessionId);
      const fallbackMsgs =
        fallbackLocal?.messages?.length > 0
          ? fallbackLocal.messages
          : cachedMsgs?.length > 0
            ? cachedMsgs
            : [createWelcomeChatMessage()];
      this.setState({
        activeChatSessionId: sessionId,
        chatHistory: fallbackMsgs,
      });
      return;
    }

    // LocalStorage mode
    const localMatch = loadLocalChatSessions().find((s) => s.id === sessionId);
    const messages =
      localMatch?.messages?.length > 0
        ? localMatch.messages
        : Array.isArray(cachedMsgs) && cachedMsgs.length > 0
          ? cachedMsgs
          : [createWelcomeChatMessage()];
    this._chatSessionMessagesCache.set(sessionId, messages);
    this.setState({
      activeChatSessionId: sessionId,
      chatHistory: messages,
    });
  }

  async renameChatSession(sessionId, rawTitle) {
    const cleanTitle = sanitizeSessionTitle(rawTitle, 80);
    this.setUI({ chatRenamingSessionId: null });
    if (!sessionId || !cleanTitle) return false;

    const existing = (this.state.chatSessions || []).find((s) => s.id === sessionId);
    if (!existing || existing.title === cleanTitle) return false;

    this.setState((prev) => ({
      chatSessions: (prev.chatSessions || []).map((s) =>
        s.id === sessionId ? { ...s, title: cleanTitle } : s
      ),
    }));

    const isLocalId = String(sessionId).startsWith('local-chat-');
    if (this.state.chatStorageMode === 'cloud' && this.isSupabaseUser() && !isLocalId) {
      const res = await renameChatSessionRow(this.state.authUserId, sessionId, cleanTitle);
      if (res.schemaMissing) {
        this.setState({ chatStorageMode: 'local' });
        renameLocalChatSession(sessionId, cleanTitle);
      }
    } else {
      renameLocalChatSession(sessionId, cleanTitle);
    }

    showToast('Chat renamed');
    return true;
  }

  togglePinChatSession(sessionId) {
    if (!sessionId) return false;
    const { ids, pinned } = togglePinnedChatId(sessionId, this.state.pinnedChatIds || []);
    this.setState({ pinnedChatIds: ids });
    showToast(pinned ? 'Chat pinned' : 'Chat unpinned');
    return pinned;
  }

  async deleteChatSession(sessionId) {
    if (!sessionId) return;
    const wasActive = this.state.activeChatSessionId === sessionId;
    this._chatSessionMessagesCache.delete(sessionId);
    const nextPinnedIds = removePinnedChatId(sessionId, this.state.pinnedChatIds || []);

    this.setState((prev) => ({
      chatSessions: (prev.chatSessions || []).filter((s) => s.id !== sessionId),
      pinnedChatIds: nextPinnedIds,
      ...(wasActive
        ? {
            activeChatSessionId: null,
            chatHistory: [createWelcomeChatMessage()],
          }
        : {}),
    }));
    this.setUI({
      chatDeletingSessionId: null,
      ...(this.ui.chatRenamingSessionId === sessionId ? { chatRenamingSessionId: null } : {}),
    });

    const isLocalId = String(sessionId).startsWith('local-chat-');
    if (this.state.chatStorageMode === 'cloud' && this.isSupabaseUser() && !isLocalId) {
      const res = await deleteChatSessionRow(this.state.authUserId, sessionId);
      if (res.schemaMissing) {
        this.setState({ chatStorageMode: 'local' });
      }
    }
    if (isLocalId || this.state.chatStorageMode === 'local') {
      deleteLocalChatSession(sessionId);
    }

    showToast('Chat deleted');
  }

  async clearAllChatSessions() {
    this._chatSessionRequestSeq += 1;
    this._chatSessionMessagesCache.clear();
    clearLocalChatSessions();
    savePinnedChatIds([]);

    const shouldClearCloud = this.state.chatStorageMode === 'cloud' && this.isSupabaseUser();
    const userId = this.state.authUserId;

    this.setState({
      chatSessions: [],
      pinnedChatIds: [],
      activeChatSessionId: null,
      chatHistory: [createWelcomeChatMessage()],
    });
    this.setUI({
      chatConfirmClearAll: false,
      chatDeletingSessionId: null,
      chatRenamingSessionId: null,
      chatDrawerOpen: false,
      chatSidebarSectionFocus: null,
      chatSearchQuery: '',
      chatSearchOpen: false,
    });

    if (shouldClearCloud && userId) {
      await clearAllChatSessionRows(userId);
    }

    showToast('Chat history cleared');
  }

  _bumpChatSessionInList(sessionId, { title = null, updatedAt = new Date().toISOString() } = {}) {
    this.setState((prev) => {
      const list = Array.isArray(prev.chatSessions) ? prev.chatSessions : [];
      const existing = list.find((s) => s.id === sessionId);
      const nextSession = existing
        ? { ...existing, ...(title ? { title } : {}), updatedAt }
        : {
            id: sessionId,
            title: title || 'New Chat',
            createdAt: updatedAt,
            updatedAt,
          };
      const rest = list.filter((s) => s.id !== sessionId);
      return {
        chatSessions: [nextSession, ...rest].slice(0, MAX_CLOUD_CHAT_SESSIONS),
      };
    });
  }

  async sendChatMessage(text, options = {}) {
    const trimmed = String(text || '').trim();
    if (!trimmed || this.ui.chatTyping) return null;

    const nowIso = new Date().toISOString();
    const nowLabel = new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
    const userMsg = {
      id: `chat-u-${Date.now()}`,
      role: 'user',
      text: trimmed,
      timeLabel: nowLabel,
      createdAt: nowIso,
    };

    const isCloudCandidate =
      this.isSupabaseUser() && this.state.chatStorageMode !== 'local';
    let sessionId = this.state.activeChatSessionId;
    let isBrandNewSession = !sessionId;
    let useCloudForTurn = isCloudCandidate;
    const autoTitle = isBrandNewSession ? generateChatSessionTitle(trimmed, 42) : null;

    if (isBrandNewSession) {
      // Create an immediate optimistic session id so the sidebar reflects the new chat immediately
      const tempSessionId = `local-chat-${Date.now()}`;
      sessionId = tempSessionId;
      const optimisticSession = {
        id: tempSessionId,
        title: autoTitle,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      this._chatSessionMessagesCache.set(tempSessionId, [userMsg]);
      this.setState((prev) => ({
        activeChatSessionId: tempSessionId,
        chatHistory: [userMsg],
        chatSessions: [optimisticSession, ...(prev.chatSessions || [])].slice(
          0,
          MAX_CLOUD_CHAT_SESSIONS
        ),
      }));
    } else {
      const existingVisible = (this.state.chatHistory || []).filter((m) => m.id !== 'chat-welcome');
      const nextMsgs = [...existingVisible, userMsg];
      this._chatSessionMessagesCache.set(sessionId, nextMsgs);
      this.setState({
        chatHistory: nextMsgs,
      });
      this._bumpChatSessionInList(sessionId, { updatedAt: nowIso });
    }

    this.setUI({
      chatTyping: true,
      chatDrawerOpen: false,
      chatDeletingSessionId: null,
      chatConfirmClearAll: false,
    });

    const userId = this.state.authUserId;
    const initialSessionId = sessionId;

    // 1. Lazily create cloud session (only on first real user message) & save user message
    if (useCloudForTurn && userId) {
      if (isBrandNewSession) {
        const created = await createChatSessionRow(userId, autoTitle);
        if (created.ok && created.session?.id) {
          const cloudId = created.session.id;
          const cachedMsgs = this._chatSessionMessagesCache.get(initialSessionId) || [userMsg];
          this._chatSessionMessagesCache.delete(initialSessionId);
          this._chatSessionMessagesCache.set(cloudId, cachedMsgs);
          sessionId = cloudId;
          this.setState((prev) => ({
            activeChatSessionId:
              prev.activeChatSessionId === initialSessionId ? cloudId : prev.activeChatSessionId,
            chatSessions: (prev.chatSessions || []).map((s) =>
              s.id === initialSessionId ? created.session : s
            ),
            chatStorageMode: 'cloud',
          }));
        } else {
          // Schema missing or DB error -> smooth fallback to localStorage without crashing
          useCloudForTurn = false;
          this.setState({ chatStorageMode: 'local' });
        }
      } else if (String(sessionId).startsWith('local-chat-')) {
        useCloudForTurn = false;
      }
    }

    if (useCloudForTurn && userId && !String(sessionId).startsWith('local-chat-')) {
      const savedUserRes = await insertChatMessageInSession(userId, sessionId, userMsg);
      if (savedUserRes.ok && savedUserRes.message) {
        const savedUser = savedUserRes.message;
        const cached = this._chatSessionMessagesCache.get(sessionId) || [];
        const updatedCache = cached.map((m) => (m.id === userMsg.id ? savedUser : m));
        this._chatSessionMessagesCache.set(sessionId, updatedCache);
        if (this.state.activeChatSessionId === sessionId) {
          this.setState((prev) => ({
            chatHistory: prev.chatHistory.map((m) => (m.id === userMsg.id ? savedUser : m)),
          }));
        }
        touchChatSessionUpdatedAt(userId, sessionId).catch(() => {});
      } else if (savedUserRes.schemaMissing) {
        useCloudForTurn = false;
        this.setState({ chatStorageMode: 'local' });
      }
    }

    if (!useCloudForTurn) {
      // Persist to localStorage cleanly (capped at 25 sessions)
      const currentMeta = (this.state.chatSessions || []).find((s) => s.id === sessionId);
      const localCached = this._chatSessionMessagesCache.get(sessionId) || [userMsg];
      if (isBrandNewSession) {
        const nextLocal = upsertLocalChatSession({
          id: sessionId,
          title: currentMeta?.title || autoTitle || 'New Chat',
          createdAt: currentMeta?.createdAt || nowIso,
          updatedAt: nowIso,
          messages: localCached,
        });
        this.setState({ chatSessions: nextLocal, chatStorageMode: 'local' });
      } else {
        const nextLocal = appendLocalChatMessages(sessionId, [userMsg]);
        if (nextLocal.length > 0) {
          this.setState({ chatSessions: nextLocal });
        }
      }
    }

    // 2. Generate AI Copilot reply & persist assistant row into the exact same session
    let turnResult = null;
    try {
      const result = await processRagChatMessage(trimmed, this, options);
      const replyIso = new Date().toISOString();
      const replyTime = new Date().toLocaleTimeString('en-US', {
        hour: '2-digit',
        minute: '2-digit',
      });
      const assistantMsg = {
        id: `chat-a-${Date.now()}`,
        role: 'assistant',
        text: result.text,
        timeLabel: replyTime,
        createdAt: replyIso,
        meta: result.meta || null,
      };

      const prevCached = this._chatSessionMessagesCache.get(sessionId) || [];
      const nextCached = [...prevCached, assistantMsg];
      this._chatSessionMessagesCache.set(sessionId, nextCached);

      if (this.state.activeChatSessionId === sessionId) {
        this.setState((prev) => ({
          chatHistory: [...prev.chatHistory, assistantMsg],
        }));
      }
      this._bumpChatSessionInList(sessionId, { updatedAt: replyIso });

      if (useCloudForTurn && userId && !String(sessionId).startsWith('local-chat-')) {
        const savedAsstRes = await insertChatMessageInSession(userId, sessionId, assistantMsg);
        if (savedAsstRes.ok && savedAsstRes.message) {
          const savedAsst = { ...savedAsstRes.message, meta: assistantMsg.meta };
          const cacheAfter = (this._chatSessionMessagesCache.get(sessionId) || []).map((m) =>
            m.id === assistantMsg.id ? savedAsst : m
          );
          this._chatSessionMessagesCache.set(sessionId, cacheAfter);
          if (this.state.activeChatSessionId === sessionId) {
            this.setState((prev) => ({
              chatHistory: prev.chatHistory.map((m) =>
                m.id === assistantMsg.id ? savedAsst : m
              ),
            }));
          }
          touchChatSessionUpdatedAt(userId, sessionId).catch(() => {});
        } else if (savedAsstRes.schemaMissing) {
          const fallbackLocal = upsertLocalChatSession({
            id: sessionId,
            title:
              (this.state.chatSessions || []).find((s) => s.id === sessionId)?.title ||
              autoTitle ||
              'New Chat',
            createdAt: nowIso,
            updatedAt: replyIso,
            messages: nextCached,
          });
          this.setState({ chatSessions: fallbackLocal, chatStorageMode: 'local' });
        }
      } else {
        const nextLocal = appendLocalChatMessages(sessionId, [assistantMsg]);
        if (nextLocal.length > 0) {
          this.setState({ chatSessions: nextLocal });
        }
      }
      turnResult = {
        ok: true,
        text: result.text,
        meta: result.meta || null,
        assistantMsg,
      };
    } catch {
      const replyIso = new Date().toISOString();
      const replyTime = new Date().toLocaleTimeString('en-US', {
        hour: '2-digit',
        minute: '2-digit',
      });
      const errMsg = {
        id: `chat-err-${Date.now()}`,
        role: 'assistant',
        text: 'Sorry, I encountered an unexpected issue while processing that request. Please try again.',
        timeLabel: replyTime,
        createdAt: replyIso,
      };
      const prevCached = this._chatSessionMessagesCache.get(sessionId) || [];
      this._chatSessionMessagesCache.set(sessionId, [...prevCached, errMsg]);
      if (this.state.activeChatSessionId === sessionId) {
        this.setState((prev) => ({
          chatHistory: [...prev.chatHistory, errMsg],
        }));
      }
      if (!useCloudForTurn) {
        appendLocalChatMessages(sessionId, [errMsg]);
      }
    } finally {
      this.setUI({ chatTyping: false });
    }
    return turnResult;
  }

  cycleNutriNote(delta = 1) {
    this.setState((prev) => ({
      nutriNoteIndex: (prev.nutriNoteIndex + delta + 4) % 4,
    }));
  }

  // =========================================================================
  // NutriSense FitJourney Module Actions (Isolated state slice)
  // =========================================================================

  _updateFitJourney(updater) {
    this.setState((prev) => {
      const currentFj = prev.fitjourney || createDefaultFitJourneyState();
      const patch = typeof updater === 'function' ? updater(currentFj, prev) : updater;
      return {
        fitjourney: {
          ...currentFj,
          ...patch,
        },
      };
    });
  }

  /**
   * Updates FitJourney state silently WITHOUT notifying global view re-render subscribers.
   * Used by the Live Workout timer tick & in-modal controls to prevent full DOM teardown/flicker.
   */
  _updateFitJourneySilent(updater, { persist = false } = {}) {
    const currentFj = this.state.fitjourney || createDefaultFitJourneyState();
    const patch = typeof updater === 'function' ? updater(currentFj, this.state) : updater;
    if (!patch || Object.keys(patch).length === 0) return this.state.fitjourney;
    this.state = {
      ...this.state,
      fitjourney: {
        ...currentFj,
        ...patch,
      },
    };
    if (persist) {
      this.persist();
    }
    return this.state.fitjourney;
  }

  completeFitJourneyOnboarding(draftProfile) {
    const nextProfile = {
      ...this.state.fitjourney?.fitnessProfile,
      ...draftProfile,
      updatedAt: new Date().toISOString(),
    };
    const nextPlan = generateWeeklyWorkoutPlan(nextProfile, this.state.profile);
    this._updateFitJourney({
      onboardingCompleted: true,
      fitnessProfile: nextProfile,
      activeProgram: nextPlan,
    });
    if (this.isSupabaseUser()) {
      const userId = this.state.authUserId;
      syncExerciseProfile(userId, nextProfile, true).catch(() => {});
      syncActiveWorkoutProgram(userId, nextPlan).catch(() => {});
    }
  }

  regenerateFitJourneyPlan() {
    const fj = this.state.fitjourney || createDefaultFitJourneyState();
    const nextPlan = generateWeeklyWorkoutPlan(fj.fitnessProfile, this.state.profile);
    this._updateFitJourney({ activeProgram: nextPlan });
    if (this.isSupabaseUser()) {
      syncActiveWorkoutProgram(this.state.authUserId, nextPlan).catch(() => {});
    }
  }

  toggleFitJourneyChecklistExercise(dateISO, planExerciseId, checked) {
    this._updateFitJourney((fj) => {
      const dayMap = { ...(fj.dailyChecklists?.[dateISO] || {}) };
      if (checked) dayMap[planExerciseId] = true;
      else delete dayMap[planExerciseId];
      return {
        dailyChecklists: {
          ...(fj.dailyChecklists || {}),
          [dateISO]: dayMap,
        },
      };
    });
  }

  swapFitJourneyPlanExercise(dayName, planExerciseId, newExerciseId) {
    const newDef = getExerciseById(newExerciseId);
    if (!newDef) return;
    this._updateFitJourney((fj) => {
      if (!fj.activeProgram?.days) return {};
      const nextDays = fj.activeProgram.days.map((d) => {
        if (d.dayName !== dayName) return d;
        return {
          ...d,
          exercises: d.exercises.map((ex) =>
            ex.planExerciseId === planExerciseId
              ? {
                  ...ex,
                  exerciseId: newDef.id,
                  name: newDef.name,
                  category: newDef.category,
                  visualKey: newDef.visualKey,
                  primaryMuscle: newDef.primaryMuscle,
                  secondaryMuscles: newDef.secondaryMuscles,
                  equipment: newDef.equipment,
                  metValue: newDef.metValue,
                  reps: newDef.defaultReps,
                  durationSec: newDef.defaultDurationSec,
                  restSec: newDef.defaultRestSec,
                }
              : ex
          ),
        };
      });
      const updatedProgram = { ...fj.activeProgram, days: nextDays };
      if (this.isSupabaseUser()) {
        syncActiveWorkoutProgram(this.state.authUserId, updatedProgram).catch(() => {});
      }
      return { activeProgram: updatedProgram };
    });
  }

  logFitJourneyDayCompleted(dayName, { difficultyFeedback = 'just_right', durationMinutes = null, exercisesOverride = null } = {}) {
    const fj = this.state.fitjourney || createDefaultFitJourneyState();
    const dayPlan = fj.activeProgram?.days?.find((d) => d.dayName === dayName);
    if (!dayPlan) return;

    const todayISO = getTodayISO();
    const weightKg = Number(this.state.profile?.biometrics?.weightKg) || 72;
    const mins = Math.max(5, Number(durationMinutes) || dayPlan.estimatedMinutes || 30);
    const exercisesList = exercisesOverride || (dayPlan.exercises || []).map((ex) => ({
      exerciseId: ex.exerciseId,
      name: ex.name,
      primaryMuscle: ex.primaryMuscle,
      secondaryMuscles: ex.secondaryMuscles,
      completedSets: ex.sets,
      actualReps: ex.reps,
      durationSec: ex.durationSec,
      weightKg: 0,
      metValue: ex.metValue,
    }));

    const avgMet =
      exercisesList.length > 0
        ? exercisesList.reduce((s, e) => s + (Number(e.metValue) || 4.5), 0) / exercisesList.length
        : 4.5;
    const calRes = calculateMetCalories({ met: avgMet, weightKg, durationMinutes: mins });

    const logEntry = {
      id: `fj-wlog-${Date.now()}`,
      dateISO: todayISO,
      dayName: dayPlan.dayName,
      title: dayPlan.title,
      status: 'completed',
      durationMinutes: mins,
      estimatedCalories: calRes.calories,
      difficultyFeedback,
      notes: '',
      exercises: exercisesList,
      completedAt: new Date().toISOString(),
    };

    const nextChecklist = { ...(fj.dailyChecklists?.[todayISO] || {}) };
    (dayPlan.exercises || []).forEach((ex) => {
      nextChecklist[ex.planExerciseId] = true;
    });

    this._updateFitJourney((prevFj) => ({
      workoutLogs: [logEntry, ...(prevFj.workoutLogs || [])],
      dailyChecklists: {
        ...(prevFj.dailyChecklists || {}),
        [todayISO]: nextChecklist,
      },
    }));

    if (this.isSupabaseUser()) {
      insertWorkoutLogRow(this.state.authUserId, logEntry).catch(() => {});
    }
  }

  quickLogSingleExercise(exerciseId) {
    const ex = getExerciseById(exerciseId);
    if (!ex) return;
    const todayISO = getTodayISO();
    const weightKg = Number(this.state.profile?.biometrics?.weightKg) || 72;
    const mins = 10;
    const calRes = calculateMetCalories({ met: ex.metValue, weightKg, durationMinutes: mins });
    const logEntry = {
      id: `fj-qlog-${Date.now()}`,
      dateISO: todayISO,
      dayName: getCurrentDayShortName(),
      title: `${ex.name} (Quick Session)`,
      status: 'completed',
      durationMinutes: mins,
      estimatedCalories: calRes.calories,
      difficultyFeedback: 'just_right',
      notes: '',
      exercises: [
        {
          exerciseId: ex.id,
          name: ex.name,
          primaryMuscle: ex.primaryMuscle,
          secondaryMuscles: ex.secondaryMuscles,
          completedSets: ex.defaultSets,
          actualReps: ex.defaultReps,
          durationSec: ex.defaultDurationSec,
          weightKg: 0,
          metValue: ex.metValue,
        },
      ],
      completedAt: new Date().toISOString(),
    };
    this._updateFitJourney((prevFj) => ({
      workoutLogs: [logEntry, ...(prevFj.workoutLogs || [])],
    }));
    if (this.isSupabaseUser()) {
      insertWorkoutLogRow(this.state.authUserId, logEntry).catch(() => {});
    }
  }

  createFitJourneyAdaptiveProposal() {
    const fj = this.state.fitjourney || createDefaultFitJourneyState();
    const proposal = generateAdaptivePlanProposal({
      fitnessProfile: fj.fitnessProfile,
      currentPlan: fj.activeProgram,
      workoutLogs: fj.workoutLogs || [],
      recoveryLogs: fj.recoveryLogs || [],
      nutritionProfile: this.state.profile,
      referenceDateISO: getTodayISO(),
    });
    if (!proposal) return null;
    this._updateFitJourney((prevFj) => ({
      planProposals: [proposal, ...(prevFj.planProposals || []).filter((p) => p.status !== 'pending')],
    }));
    return proposal;
  }

  resolveFitJourneyProposal(proposalId, approve) {
    this._updateFitJourney((prevFj) => {
      const target = (prevFj.planProposals || []).find((p) => p.id === proposalId);
      if (!target) return {};
      const nextProposals = (prevFj.planProposals || []).map((p) =>
        p.id === proposalId ? { ...p, status: approve ? 'approved' : 'dismissed' } : p
      );
      if (!approve) {
        return { planProposals: nextProposals };
      }
      const nextProfile = target.proposedFitnessProfile || prevFj.fitnessProfile;
      const nextPlan = target.proposedPlan || prevFj.activeProgram;
      if (this.isSupabaseUser()) {
        syncExerciseProfile(this.state.authUserId, nextProfile, true).catch(() => {});
        syncActiveWorkoutProgram(this.state.authUserId, nextPlan).catch(() => {});
      }
      return {
        planProposals: nextProposals,
        fitnessProfile: nextProfile,
        activeProgram: nextPlan,
      };
    });
  }

  startFitJourneyLiveSession(dayName) {
    const fj = this.state.fitjourney || createDefaultFitJourneyState();
    const dayPlan =
      fj.activeProgram?.days?.find((d) => d.dayName === dayName) ||
      fj.activeProgram?.days?.find((d) => !d.isRestDay);
    if (!dayPlan || !dayPlan.exercises?.length) return;

    const session = {
      id: `live-${Date.now()}`,
      open: true,
      paused: false,
      mode: 'exercise',
      dayName: dayPlan.dayName,
      title: dayPlan.title,
      currentIndex: 0,
      elapsedSeconds: 0,
      timerSeconds: Math.max(15, dayPlan.exercises[0].durationSec || 60),
      difficultyFeedback: 'just_right',
      exercises: dayPlan.exercises.map((ex) => ({
        ...ex,
        currentSet: 1,
        completedSets: ex.sets,
        actualReps: ex.reps ?? ex.durationSec ?? 12,
        weightKg: 0,
        completed: false,
      })),
    };
    this._updateFitJourney({ activeLiveSession: session });
  }

  updateFitJourneyLiveSession(patch) {
    this._updateFitJourney((fj) => {
      if (!fj.activeLiveSession) return {};
      return {
        activeLiveSession: {
          ...fj.activeLiveSession,
          ...patch,
        },
      };
    });
  }

  updateFitJourneyLiveSessionSilent(patch, { persist = true } = {}) {
    this._updateFitJourneySilent(
      (fj) => {
        if (!fj.activeLiveSession) return {};
        return {
          activeLiveSession: {
            ...fj.activeLiveSession,
            ...patch,
          },
        };
      },
      { persist }
    );
    return this.state.fitjourney?.activeLiveSession || null;
  }

  tickFitJourneyLiveSession() {
    const cur = this.state.fitjourney?.activeLiveSession;
    const step = stepLiveSessionTick(cur);
    if (!step.changed) return step;
    this._updateFitJourneySilent({ activeLiveSession: step.session }, { persist: false });
    return step;
  }

  toggleFitJourneyLiveRestMode({ silent = false } = {}) {
    const cur = this.state.fitjourney?.activeLiveSession;
    if (!cur) return null;
    const ex = cur.exercises[cur.currentIndex];
    if (!ex) return null;
    const patch =
      cur.mode === 'rest'
        ? {
            mode: 'exercise',
            timerSeconds: Math.max(15, ex.durationSec || 60),
          }
        : {
            mode: 'rest',
            timerSeconds: Math.max(10, ex.restSec || 45),
          };
    if (silent) {
      return this.updateFitJourneyLiveSessionSilent(patch, { persist: true });
    }
    this.updateFitJourneyLiveSession(patch);
    return this.state.fitjourney?.activeLiveSession || null;
  }

  updateFitJourneyLiveExerciseField(field, value, { silent = false } = {}) {
    const updater = (fj) => {
      const cur = fj.activeLiveSession;
      if (!cur) return {};
      const exercises = cur.exercises.map((ex, i) =>
        i === cur.currentIndex ? { ...ex, [field]: Number.isFinite(value) ? value : 0 } : ex
      );
      return { activeLiveSession: { ...cur, exercises } };
    };
    if (silent) {
      this._updateFitJourneySilent(updater, { persist: true });
      return this.state.fitjourney?.activeLiveSession || null;
    }
    this._updateFitJourney(updater);
    return this.state.fitjourney?.activeLiveSession || null;
  }

  completeCurrentFitJourneyLiveExercise({ silent = false } = {}) {
    const updater = (fj) => {
      const cur = fj.activeLiveSession;
      if (!cur) return {};
      const exercises = cur.exercises.map((ex, i) =>
        i === cur.currentIndex ? { ...ex, completed: true, completedSets: ex.currentSet || ex.sets } : ex
      );
      const nextIdx = Math.min(exercises.length - 1, cur.currentIndex + 1);
      const nextEx = exercises[nextIdx];
      return {
        activeLiveSession: {
          ...cur,
          exercises,
          currentIndex: nextIdx,
          mode: 'exercise',
          timerSeconds: Math.max(15, nextEx?.durationSec || 60),
        },
      };
    };
    if (silent) {
      this._updateFitJourneySilent(updater, { persist: true });
      return this.state.fitjourney?.activeLiveSession || null;
    }
    this._updateFitJourney(updater);
    return this.state.fitjourney?.activeLiveSession || null;
  }

  advanceFitJourneyLiveExercise({ silent = false } = {}) {
    const cur = this.state.fitjourney?.activeLiveSession;
    if (!cur) return null;
    const nextIdx = Math.min(cur.exercises.length - 1, cur.currentIndex + 1);
    const nextEx = cur.exercises[nextIdx];
    const patch = {
      currentIndex: nextIdx,
      mode: 'exercise',
      timerSeconds: Math.max(15, nextEx?.durationSec || 60),
    };
    if (silent) {
      return this.updateFitJourneyLiveSessionSilent(patch, { persist: true });
    }
    this.updateFitJourneyLiveSession(patch);
    return this.state.fitjourney?.activeLiveSession || null;
  }

  jumpFitJourneyLiveExercise(index, { silent = false } = {}) {
    const cur = this.state.fitjourney?.activeLiveSession;
    if (!cur || index < 0 || index >= cur.exercises.length) return null;
    const target = cur.exercises[index];
    const patch = {
      currentIndex: index,
      mode: 'exercise',
      timerSeconds: Math.max(15, target?.durationSec || 60),
    };
    if (silent) {
      return this.updateFitJourneyLiveSessionSilent(patch, { persist: true });
    }
    this.updateFitJourneyLiveSession(patch);
    return this.state.fitjourney?.activeLiveSession || null;
  }

  discardFitJourneyLiveSession() {
    this._updateFitJourney({ activeLiveSession: null });
  }

  finishFitJourneyLiveSession() {
    const cur = this.state.fitjourney?.activeLiveSession;
    if (!cur) return;
    const mins = Math.max(5, Math.round((cur.elapsedSeconds || 0) / 60) || 20);
    this.logFitJourneyDayCompleted(cur.dayName, {
      difficultyFeedback: cur.difficultyFeedback || 'just_right',
      durationMinutes: mins,
      exercisesOverride: cur.exercises.map((ex) => ({
        exerciseId: ex.exerciseId,
        name: ex.name,
        primaryMuscle: ex.primaryMuscle,
        secondaryMuscles: ex.secondaryMuscles,
        completedSets: ex.completedSets || ex.sets,
        actualReps: ex.actualReps ?? ex.reps,
        durationSec: ex.durationSec,
        weightKg: Number(ex.weightKg) || 0,
        metValue: ex.metValue,
      })),
    });
    this._updateFitJourney({ activeLiveSession: null });
  }

  addFitJourneyActivityCalorieLog({ activityName, calories, durationMinutes, source = 'manual' }) {
    const entry = {
      id: `fj-cal-${Date.now()}`,
      activityName,
      calories: Math.round(Number(calories) || 0),
      durationMinutes: Math.round(Number(durationMinutes) || 0),
      source,
      dateISO: getTodayISO(),
    };
    this._updateFitJourney((fj) => ({
      activityCalorieLogs: [entry, ...(fj.activityCalorieLogs || [])],
    }));
    if (this.isSupabaseUser()) {
      insertActivityCalorieRow(this.state.authUserId, entry).catch(() => {});
    }
  }

  addFitJourneyBodyMeasurement(payload) {
    const entry = {
      id: `fj-bm-${Date.now()}`,
      dateISO: getTodayISO(),
      ...payload,
    };
    this._updateFitJourney((fj) => ({
      bodyMeasurements: [entry, ...(fj.bodyMeasurements || [])],
      fitnessProfile:
        payload.targetWeightKg != null
          ? { ...fj.fitnessProfile, targetWeightKg: payload.targetWeightKg }
          : fj.fitnessProfile,
    }));
    if (this.isSupabaseUser()) {
      insertBodyMeasurementRow(this.state.authUserId, entry).catch(() => {});
    }
  }

  addFitJourneyRecoveryLog(payload) {
    const entry = {
      id: `fj-rec-${Date.now()}`,
      dateISO: getTodayISO(),
      sorenessLevel: Number(payload.sorenessLevel) || 2,
      fatigueLevel: Number(payload.fatigueLevel) || 2,
      painReported: Boolean(payload.painReported),
      affectedMuscles: payload.affectedMuscles || [],
      mobilityRoutineCompleted: payload.mobilityRoutineCompleted || '',
      notes: payload.notes || '',
    };
    this._updateFitJourney((fj) => ({
      recoveryLogs: [entry, ...(fj.recoveryLogs || [])],
    }));
    if (this.isSupabaseUser()) {
      insertRecoveryLogRow(this.state.authUserId, entry).catch(() => {});
    }
  }

  updateFitJourneyEmailPreferences(prefsPatch) {
    const nextPrefs = {
      ...(this.state.fitjourney?.emailPreferences || {}),
      ...prefsPatch,
    };
    this._updateFitJourney({ emailPreferences: nextPrefs });
    if (this.isSupabaseUser()) {
      syncEmailPreferencesRow(this.state.authUserId, nextPrefs).catch(() => {});
    }
  }

  async dispatchFitJourneyEmailWorkflow(workflowType) {
    const fj = this.state.fitjourney || createDefaultFitJourneyState();
    const recipientEmail =
      fj.emailPreferences?.recipientEmail || this.state.profile?.email || '';
    const timezone = fj.emailPreferences?.timezone || 'Asia/Dhaka';

    if (!recipientEmail) {
      const msg = 'Enter a recipient email address first before testing workflow dispatch.';
      return { ok: false, status: 'failed', message: msg };
    }

    let accessToken = null;
    try {
      const { data } = await supabase.auth.getSession();
      accessToken = data?.session?.access_token || null;
    } catch {
      accessToken = null;
    }

    let result;
    try {
      result = await triggerFitJourneyEmailAutomation({
        workflowType,
        recipientEmail,
        timezone,
        accessToken,
        payload: {
          memberName: this.state.profile?.name || 'Member',
          programName: fj.activeProgram?.name || 'FitJourney Plan',
          workoutsLogged: (fj.workoutLogs || []).length,
        },
      });
    } catch {
      result = {
        ok: false,
        status: 'unconfigured',
        message:
          'Serverless endpoint /api/fitjourney-automation is not reachable in local static Vite preview; deploy on Vercel with N8N_WEBHOOK_BASE_URL to enable live Gmail delivery.',
      };
    }

    const deliveryEntry = {
      id: `fj-deliv-${Date.now()}`,
      workflowType,
      status: result.status || (result.ok ? 'sent' : 'unconfigured'),
      responseMessage: result.message || 'Workflow dispatch processed.',
      createdAt: new Date().toISOString(),
    };

    this._updateFitJourney((prevFj) => ({
      emailDeliveries: [deliveryEntry, ...(prevFj.emailDeliveries || [])].slice(0, 20),
    }));

    return deliveryEntry;
  }
}

export const store = new NutriStore();
