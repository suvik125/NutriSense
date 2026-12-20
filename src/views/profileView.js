import { icon } from '../components/icons.js';
import { renderProfileFormFieldsHTML } from '../components/profileForm.js';
import { showToast } from '../components/toast.js';
import { ILLNESS_OPTIONS } from '../data/catalog.js';
import { store } from '../state/store.js';
import {
  GOAL_ADJUSTMENTS,
  calculateNutritionPlan,
  cmToFtIn,
  formatNumber,
  ftInToCm,
  kgToLb,
  lbToKg,
} from '../utils/nutrition.js';
import {
  validateHealthProfile,
  validatePersonalProfile,
} from '../utils/profileValidation.js';
import {
  isSafeAvatarUrl,
  processAvatarFileToSquare,
  renderUserAvatar,
  validateAvatarFile,
} from '../utils/avatar.js';
import { getRealTimeTodayFull, getRealTimeTodayShort } from '../utils/dateTime.js';
import {
  createUserMcpApiKey,
  deleteUserMcpApiKey,
  listUserMcpApiKeys,
  revokeUserMcpApiKey,
} from '../services/supabaseDb.js';

const JOB_LABELS = {
  desk: 'Desk / Sedentary Work',
  light_active: 'Light Active (Teacher, Retail)',
  standing: 'Standing / Walking (Nurse, Chef)',
  physical: 'Physical Labor / Trade',
};

const ACTIVITY_LABELS = {
  sedentary: 'Sedentary (Little exercise)',
  light: 'Light (1–2 workouts/wk)',
  moderate: 'Moderate (3–5 workouts/wk)',
  very: 'Very Active (6–7 workouts/wk)',
  athlete: 'Athlete (2x daily training)',
};

const GOAL_LABELS = {
  lose: 'Fat Loss',
  maintain: 'Maintain',
  recomp: 'Body Recomposition',
  gain: 'Lean Gain',
};

let activeTab = 'all'; // 'all' | 'personal' | 'health' | 'mcp'
let ownerKey = null;
let pendingTabOverride = null;

// MCP & AI Connect token manager state
let mcpKeys = [];
let mcpLoading = false;
let mcpLoadedForUser = null;
let mcpGenerating = false;
let mcpActionKeyId = null;
let mcpMigrationMissing = false;
let mcpLabelInput = 'ChatGPT / Claude / Cursor';
let mcpExpiryDays = '0'; // '0' = Never, '30' = 30d, '90' = 90d
let mcpFreshSecret = null; // { rawToken, label } shown once right after generation
let mcpError = '';
let mcpSuccess = '';

export function openProfileMcpTab() {
  activeTab = 'mcp';
  pendingTabOverride = 'mcp';
}

// Personal section edit state
let personalEditing = false;
let personalSaving = false;
let personalDraft = null;
let personalError = '';
let personalSuccess = '';
let avatarUploading = false;

// Health section edit state
let healthEditing = false;
let healthSaving = false;
let healthDraftBio = null;
let healthDraftConditions = null;
let healthDraftAllergies = null;
let healthRawInputs = null;
let healthError = '';
let healthSuccess = '';
let syncedUpdatedAt = '';

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function buildOwnerKey(state) {
  return `${state.authUserId || 'guest'}:${state.isDemoMode ? 'demo' : 'pub'}:${state.profile?.email || ''}`;
}

function resetPersonalDraftFromState(state) {
  personalDraft = {
    name: state.profile.name || '',
    theme: state.theme === 'light' ? 'light' : 'dark',
    selectedPlannerDay: getRealTimeTodayShort(),
    illnessMode: state.profile.illnessMode || 'none',
  };
  personalError = '';
}

function resetHealthDraftFromState(state) {
  const bio = state.profile.biometrics || {};
  const { feet, inches } = cmToFtIn(bio.heightCm);
  const weightDisplay = bio.weightUnit === 'lb' ? kgToLb(bio.weightKg) : bio.weightKg;
  healthDraftBio = { ...bio };
  healthDraftConditions = [...(state.profile.healthConditions || [])];
  healthDraftAllergies = [...(state.profile.allergies || [])];
  healthRawInputs = {
    age: String(bio.age ?? ''),
    heightCm: String(bio.heightCm ?? ''),
    feet: String(feet),
    inches: String(inches),
    weightDisplay: String(weightDisplay ?? ''),
  };
  healthError = '';
  syncedUpdatedAt = state.nutritionTargets?.updatedAt || '';
}

function ensureProfileDrafts(state) {
  const nextOwner = buildOwnerKey(state);
  if (ownerKey !== nextOwner) {
    ownerKey = nextOwner;
    activeTab = pendingTabOverride || 'all';
    pendingTabOverride = null;
    personalEditing = false;
    personalSaving = false;
    personalSuccess = '';
    healthEditing = false;
    healthSaving = false;
    healthSuccess = '';
    mcpKeys = [];
    mcpLoading = false;
    mcpLoadedForUser = null;
    mcpGenerating = false;
    mcpActionKeyId = null;
    mcpMigrationMissing = false;
    mcpFreshSecret = null;
    mcpError = '';
    mcpSuccess = '';
    resetPersonalDraftFromState(state);
    resetHealthDraftFromState(state);
    return;
  }
  if (pendingTabOverride) {
    activeTab = pendingTabOverride;
    pendingTabOverride = null;
  }

  if (!personalDraft) {
    resetPersonalDraftFromState(state);
  }
  if (!healthDraftBio || (!healthEditing && syncedUpdatedAt !== (state.nutritionTargets?.updatedAt || ''))) {
    resetHealthDraftFromState(state);
  }
}

function formatHeightDisplay(bio) {
  if (bio.heightUnit === 'ft') {
    const { feet, inches } = cmToFtIn(bio.heightCm);
    return `${feet} ft ${inches} in (${bio.heightCm} cm)`;
  }
  return `${bio.heightCm} cm`;
}

function formatWeightDisplay(bio) {
  if (bio.weightUnit === 'lb') {
    return `${kgToLb(bio.weightKg)} lb (${bio.weightKg} kg)`;
  }
  return `${bio.weightKg} kg`;
}

export function renderProfileView(state) {
  if (!state.isAuthenticated) {
    return `
      <section class="max-w-3xl mx-auto py-8">
        <div class="rounded-3xl bg-white dark:bg-[#131518] border border-zinc-200 dark:border-[#24272F] p-7 sm:p-10 text-center space-y-5">
          <div class="w-14 h-14 mx-auto rounded-2xl bg-[#B8F527]/15 text-[#658C0A] dark:text-[#B8F527] flex items-center justify-center">
            ${icon('user', 'w-7 h-7')}
          </div>
          <div class="space-y-2">
            <h1 class="font-display text-2xl sm:text-3xl font-bold text-zinc-950 dark:text-white">
              Profile Settings
            </h1>
            <p class="text-sm text-zinc-600 dark:text-zinc-400 max-w-lg mx-auto leading-relaxed">
              Sign in or launch Demo Mode to view and manage your personal information, biometrics, health considerations, and dietary exclusions.
            </p>
          </div>
          <div class="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              type="button"
              data-action="profile-demo-signin"
              class="px-6 py-3 rounded-full bg-[#B8F527] hover:bg-[#A8E51B] text-zinc-950 text-sm font-semibold transition-colors"
            >
              Demo Sign-in (Alex Mercer)
            </button>
            <button
              type="button"
              data-action="profile-open-auth"
              class="px-6 py-3 rounded-full border border-zinc-300 dark:border-[#2C3038] text-zinc-900 dark:text-white text-sm font-semibold hover:border-[#B8F527] transition-colors"
            >
              Sign In / Create Account
            </button>
          </div>
        </div>
      </section>
    `;
  }

  ensureProfileDrafts(state);

  const profile = state.profile || {};
  const bio = profile.biometrics || {};
  const targets = state.nutritionTargets || {};
  const illnessInfo = ILLNESS_OPTIONS.find((o) => o.id === (profile.illnessMode || 'none')) || ILLNESS_OPTIONS[0];
  const conditions = profile.healthConditions || [];
  const allergies = profile.allergies || [];
  const accountModeLabel = state.isDemoMode
    ? 'Demo Workspace · Browser Storage'
    : 'Authenticated Account · Synced';

  const bothEditing = personalEditing && healthEditing;
  const showPersonal = activeTab === 'all' || activeTab === 'personal';
  const showHealth = activeTab === 'all' || activeTab === 'health';
  const showMcp = activeTab === 'all' || activeTab === 'mcp';

  return `
    <div class="space-y-7">
      <!-- Page Header & Identity Banner -->
      <section class="rounded-3xl bg-white dark:bg-[#131518] border border-zinc-200 dark:border-[#24272F] p-5 sm:p-7 space-y-6">
        <div class="flex flex-col md:flex-row md:items-center justify-between gap-5">
          <div class="flex items-center gap-4 min-w-0">
            <div class="relative shrink-0">
              <input
                id="profile-avatar-file-input"
                type="file"
                accept="image/png,image/jpeg,image/webp"
                class="sr-only"
                aria-label="Upload profile photo"
              />
              <button
                type="button"
                data-action="upload-avatar"
                ${avatarUploading ? 'disabled' : ''}
                title="Upload profile photo"
                aria-label="Upload profile photo"
                class="group relative block rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8F527] focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-[#131518] cursor-pointer disabled:opacity-75 disabled:cursor-wait"
              >
                ${renderUserAvatar(profile, {
                  sizeClass: 'w-14 h-14 sm:w-16 sm:h-16',
                  roundedClass: 'rounded-2xl',
                  textClass: 'font-display text-xl sm:text-2xl font-bold',
                  bgClass: 'bg-[#B8F527] text-zinc-950',
                  alt: `${profile.name || 'Member'} profile photo`,
                  extraClass:
                    'ring-2 ring-transparent group-hover:ring-[#B8F527]/80 transition-all shadow-sm',
                  dataAttr: 'data-profile-header-avatar',
                })}
                <span
                  aria-hidden="true"
                  class="pointer-events-none absolute inset-0 rounded-2xl bg-zinc-950/0 group-hover:bg-zinc-950/25 transition-colors flex items-center justify-center"
                >
                  ${
                    avatarUploading
                      ? '<span class="w-5 h-5 rounded-full border-2 border-white/90 border-t-transparent animate-spin"></span>'
                      : ''
                  }
                </span>
                <span
                  aria-hidden="true"
                  data-avatar-plus-badge
                  class="absolute -bottom-1.5 -right-1.5 w-6 h-6 rounded-full bg-zinc-950 dark:bg-[#B8F527] text-[#B8F527] dark:text-zinc-950 border-2 border-white dark:border-[#131518] flex items-center justify-center text-sm font-extrabold leading-none shadow-md group-hover:scale-110 transition-transform"
                >${avatarUploading ? '·' : '+'}</span>
              </button>
            </div>
            <div class="min-w-0">
              <p class="text-xs font-semibold text-[#658C0A] dark:text-[#B8F527]">Account &amp; Wellness Settings</p>
              <h1 class="font-display text-2xl sm:text-3xl font-bold text-zinc-950 dark:text-white truncate mt-0.5">
                ${escapeHtml(profile.name || 'Member')}
              </h1>
              <p class="text-xs text-zinc-500 dark:text-zinc-400 truncate mt-1">
                ${escapeHtml(profile.email || '')} · ${accountModeLabel}
              </p>
            </div>
          </div>

          <!-- Section Filter Tabs -->
          <div class="inline-flex flex-wrap p-1 rounded-xl bg-zinc-100 dark:bg-[#1B1D23] self-start md:self-auto gap-0.5" role="tablist" aria-label="Profile settings sections">
            ${[
              { id: 'all', label: 'All Settings' },
              { id: 'personal', label: 'Personal Info' },
              { id: 'health', label: 'Health Profile' },
              { id: 'mcp', label: 'MCP & AI Connect' },
            ]
              .map(
                (tab) => `
              <button
                type="button"
                role="tab"
                aria-selected="${activeTab === tab.id}"
                data-profile-tab="${tab.id}"
                class="px-3.5 py-2 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                  activeTab === tab.id
                    ? 'bg-[#B8F527] text-zinc-950 shadow-sm'
                    : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white'
                }"
              >${tab.label}</button>
            `
              )
              .join('')}
          </div>
        </div>

        <!-- Summary Metrics Strip -->
        <div class="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-5 border-t border-zinc-200 dark:border-[#23262E]">
          <div class="p-3.5 rounded-2xl bg-zinc-50 dark:bg-[#1A1C22] border border-zinc-200/70 dark:border-[#262932]">
            <p class="text-xs text-zinc-500 dark:text-zinc-400">Daily Target</p>
            <p class="font-mono-num text-lg font-bold text-zinc-950 dark:text-[#B8F527] mt-0.5">
              ${formatNumber(targets.targetCalories)} kcal
            </p>
            <p class="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
              BMR ${formatNumber(targets.bmr)} · TDEE ${formatNumber(targets.tdee)}
            </p>
          </div>
          <div class="p-3.5 rounded-2xl bg-zinc-50 dark:bg-[#1A1C22] border border-zinc-200/70 dark:border-[#262932] min-w-0">
            <p class="text-xs text-zinc-500 dark:text-zinc-400">BMI &amp; Fitness Goal</p>
            <p class="font-mono-num text-base sm:text-lg font-bold text-zinc-950 dark:text-white mt-0.5 truncate">
              BMI ${targets.bmi || '—'}
            </p>
            <p class="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5 truncate">
              ${escapeHtml(GOAL_LABELS[bio.goal] || GOAL_ADJUSTMENTS[bio.goal]?.label || 'Maintain')} · ${escapeHtml(targets.bmiCategory || 'Healthy Weight')}
            </p>
          </div>
          <div class="p-3.5 rounded-2xl bg-zinc-50 dark:bg-[#1A1C22] border border-zinc-200/70 dark:border-[#262932]">
            <p class="text-xs text-zinc-500 dark:text-zinc-400">Health Considerations</p>
            <p class="font-mono-num text-lg font-bold text-zinc-950 dark:text-white mt-0.5">
              ${conditions.length} selected
            </p>
            <p class="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5 truncate">
              ${conditions.length ? escapeHtml(conditions.join(', ')) : 'No conditions active'}
            </p>
          </div>
          <div class="p-3.5 rounded-2xl bg-zinc-50 dark:bg-[#1A1C22] border border-zinc-200/70 dark:border-[#262932]">
            <p class="text-xs text-zinc-500 dark:text-zinc-400">Allergies &amp; Wellness</p>
            <p class="font-mono-num text-lg font-bold text-zinc-950 dark:text-white mt-0.5">
              ${allergies.length} exclusion${allergies.length === 1 ? '' : 's'}
            </p>
            <p class="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5 truncate">
              ${escapeHtml(illnessInfo.label)}
            </p>
          </div>
        </div>
      </section>

      ${
        bothEditing
          ? `
        <div class="rounded-2xl bg-[#B8F527]/12 border border-[#B8F527]/45 px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div class="text-xs text-zinc-900 dark:text-zinc-100">
            <span class="font-semibold text-[#658C0A] dark:text-[#B8F527]">Combined Editing Active:</span>
            You are editing both Personal Information and Health Profile. Save sections independently or save everything together.
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-action="cancel-all-profile"
              class="px-3.5 py-2 rounded-full text-xs font-semibold border border-zinc-300 dark:border-[#323642] text-zinc-700 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white"
            >Cancel Changes</button>
            <button
              type="button"
              data-action="reset-all-profile"
              class="px-3.5 py-2 rounded-full text-xs font-semibold text-zinc-700 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white"
            >Reset to Saved Information</button>
            <button
              type="button"
              data-action="save-all-profile"
              ${personalSaving || healthSaving ? 'disabled' : ''}
              class="px-4 py-2 rounded-full bg-[#B8F527] hover:bg-[#A8E51B] disabled:opacity-60 text-zinc-950 text-xs font-semibold inline-flex items-center gap-1.5"
            >${icon('check', 'w-3.5 h-3.5')}<span>${personalSaving || healthSaving ? 'Saving...' : 'Save All Changes'}</span></button>
          </div>
        </div>
      `
          : ''
      }

      ${
        showPersonal || showHealth
          ? `<div class="grid grid-cols-1 ${activeTab === 'all' ? 'lg:grid-cols-12' : ''} gap-6 items-start">
              ${showPersonal ? renderPersonalSection(state, activeTab === 'all' ? 'lg:col-span-5' : '') : ''}
              ${showHealth ? renderHealthSection(state, activeTab === 'all' ? 'lg:col-span-7' : '') : ''}
            </div>`
          : ''
      }

      ${showMcp ? renderMcpConnectSection(state) : ''}
    </div>
  `;
}

function renderPersonalSection(state, colSpanClass) {
  const profile = state.profile || {};
  const illnessInfo = ILLNESS_OPTIONS.find((o) => o.id === (profile.illnessMode || 'none')) || ILLNESS_OPTIONS[0];

  const feedbackHtml = `
    ${
      personalError
        ? `<div id="personal-profile-error" role="alert" class="p-3.5 rounded-2xl bg-red-500/10 border border-red-500/40 text-xs font-medium text-red-600 dark:text-red-400 flex items-start gap-2">
            ${icon('alert', 'w-4 h-4 shrink-0 mt-0.5')}
            <span>${escapeHtml(personalError)}</span>
          </div>`
        : ''
    }
    ${
      personalSuccess
        ? `<div id="personal-profile-success" role="status" class="p-3.5 rounded-2xl bg-[#B8F527]/15 border border-[#B8F527]/50 text-xs font-medium text-zinc-900 dark:text-[#B8F527] flex items-start gap-2">
            ${icon('check', 'w-4 h-4 shrink-0 mt-0.5')}
            <span>${escapeHtml(personalSuccess)}</span>
          </div>`
        : ''
    }
  `;

  if (!personalEditing) {
    return `
      <section id="personal-profile-section" class="${colSpanClass} rounded-3xl bg-white dark:bg-[#131518] border border-zinc-200 dark:border-[#24272F] p-5 sm:p-7 space-y-5">
        <div class="flex items-start justify-between gap-4">
          <div>
            <p class="text-xs font-semibold text-[#658C0A] dark:text-[#B8F527]">Section A</p>
            <h2 class="font-display text-xl font-bold text-zinc-950 dark:text-white mt-0.5">Personal Information</h2>
            <p class="text-xs text-zinc-500 dark:text-zinc-400 mt-1">Account identity and personal workspace preferences.</p>
          </div>
          <button
            type="button"
            data-action="edit-personal-profile"
            class="px-4 py-2 rounded-full bg-[#B8F527] hover:bg-[#A8E51B] text-zinc-950 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors"
          >Edit Profile</button>
        </div>

        ${feedbackHtml}

        <dl class="divide-y divide-zinc-200 dark:divide-[#23262E] text-sm">
          <div class="py-3 flex items-center justify-between gap-4">
            <dt class="text-xs font-medium text-zinc-500 dark:text-zinc-400">Full Name</dt>
            <dd class="font-semibold text-zinc-950 dark:text-white text-right">${escapeHtml(profile.name || 'Member')}</dd>
          </div>
          <div class="py-3 flex items-start justify-between gap-4">
            <dt class="text-xs font-medium text-zinc-500 dark:text-zinc-400">Email Address</dt>
            <dd class="text-right">
              <div class="font-medium text-zinc-900 dark:text-zinc-100 break-all">${escapeHtml(profile.email || '')}</div>
              <div class="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">Authentication-managed · Read-only</div>
            </dd>
          </div>
          <div class="py-3 flex items-center justify-between gap-4 flex-wrap">
            <dt class="text-xs font-medium text-zinc-500 dark:text-zinc-400">Profile Avatar Badge</dt>
            <dd class="flex items-center gap-2.5 flex-wrap justify-end">
              <div class="flex items-center gap-2 font-mono-num text-xs font-bold text-zinc-900 dark:text-white">
                ${renderUserAvatar(profile, {
                  sizeClass: 'w-7 h-7',
                  roundedClass: 'rounded-full',
                  textClass: 'text-[10px] font-bold',
                  bgClass: 'bg-[#B8F527] text-zinc-950',
                  alt: `${profile.name || 'Member'} avatar badge`,
                  dataAttr: 'data-personal-avatar-badge',
                })}
                <span>${isSafeAvatarUrl(profile.avatarUrl) ? 'Uploaded photo' : 'Auto-derived initials'}</span>
              </div>
              <div class="flex items-center gap-1.5">
                <button
                  type="button"
                  data-action="upload-avatar"
                  ${avatarUploading ? 'disabled' : ''}
                  class="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-zinc-100 hover:bg-zinc-200 dark:bg-[#1E2128] dark:hover:bg-[#272B34] text-zinc-800 dark:text-zinc-200 transition-colors cursor-pointer disabled:opacity-60"
                >${avatarUploading ? 'Saving...' : isSafeAvatarUrl(profile.avatarUrl) ? 'Change Photo' : 'Upload Photo'}</button>
                ${
                  isSafeAvatarUrl(profile.avatarUrl)
                    ? `<button
                        type="button"
                        data-action="remove-avatar"
                        ${avatarUploading ? 'disabled' : ''}
                        class="px-2.5 py-1 rounded-lg text-[11px] font-semibold text-red-600 dark:text-red-400 hover:bg-red-500/10 transition-colors cursor-pointer disabled:opacity-60"
                      >Remove Photo</button>`
                    : ''
                }
              </div>
            </dd>
          </div>
          <div class="py-3 flex items-center justify-between gap-4">
            <dt class="text-xs font-medium text-zinc-500 dark:text-zinc-400">Interface Theme</dt>
            <dd class="font-medium text-zinc-900 dark:text-zinc-100 capitalize">${state.theme === 'light' ? 'Light Mode' : 'Dark Mode'}</dd>
          </div>
          <div class="py-3 flex items-center justify-between gap-4">
            <dt class="text-xs font-medium text-zinc-500 dark:text-zinc-400">Default Planner Day</dt>
            <dd data-profile-realtime-day class="font-medium text-zinc-900 dark:text-zinc-100 text-right">
              <span class="text-[#658C0A] dark:text-[#B8F527] font-semibold">Auto (Real-Time)</span>
              <span aria-hidden="true"> · </span>
              <span>${escapeHtml(getRealTimeTodayFull())}</span>
            </dd>
          </div>
          <div class="py-3 flex items-center justify-between gap-4">
            <dt class="text-xs font-medium text-zinc-500 dark:text-zinc-400">Wellness Mode</dt>
            <dd class="font-medium text-zinc-900 dark:text-zinc-100">${escapeHtml(illnessInfo.label)}</dd>
          </div>
        </dl>
      </section>
    `;
  }

  return `
    <section id="personal-profile-section" class="${colSpanClass} rounded-3xl bg-white dark:bg-[#131518] border border-[#B8F527]/50 p-5 sm:p-7 space-y-5">
      <div class="flex items-start justify-between gap-4">
        <div>
          <p class="text-xs font-semibold text-[#658C0A] dark:text-[#B8F527]">Section A · Editing</p>
          <h2 class="font-display text-xl font-bold text-zinc-950 dark:text-white mt-0.5">Personal Information</h2>
          <p class="text-xs text-zinc-500 dark:text-zinc-400 mt-1">Update your display name and workspace preferences.</p>
        </div>
      </div>

      ${feedbackHtml}

      <form id="personal-profile-form" class="space-y-4" novalidate>
        <div class="flex items-center justify-between gap-3 p-3 rounded-2xl bg-zinc-50 dark:bg-[#1B1D23] border border-zinc-200 dark:border-[#2B2E36]">
          <div class="flex items-center gap-3 min-w-0">
            ${renderUserAvatar(profile, {
              sizeClass: 'w-11 h-11',
              roundedClass: 'rounded-xl',
              textClass: 'font-display text-sm font-bold',
              bgClass: 'bg-[#B8F527] text-zinc-950',
              alt: `${profile.name || 'Member'} profile photo preview`,
            })}
            <div class="min-w-0">
              <p class="text-xs font-semibold text-zinc-900 dark:text-white">Profile Photo</p>
              <p class="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                ${isSafeAvatarUrl(profile.avatarUrl) ? 'Synced across Profile, FitJourney & Navbar' : 'JPEG, PNG, or WebP (max 5 MB)'}
              </p>
            </div>
          </div>
          <div class="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              data-action="upload-avatar"
              ${avatarUploading ? 'disabled' : ''}
              class="px-3 py-1.5 rounded-lg text-xs font-semibold bg-zinc-200/80 hover:bg-zinc-300/80 dark:bg-[#252932] dark:hover:bg-[#2F3440] text-zinc-900 dark:text-white transition-colors cursor-pointer disabled:opacity-60"
            >${avatarUploading ? 'Saving...' : isSafeAvatarUrl(profile.avatarUrl) ? 'Change' : 'Upload'}</button>
            ${
              isSafeAvatarUrl(profile.avatarUrl)
                ? `<button
                    type="button"
                    data-action="remove-avatar"
                    ${avatarUploading ? 'disabled' : ''}
                    class="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-red-600 dark:text-red-400 hover:bg-red-500/10 transition-colors cursor-pointer disabled:opacity-60"
                  >Remove</button>`
                : ''
            }
          </div>
        </div>

        <div>
          <label for="profile-name" class="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">Full Name</label>
          <input
            id="profile-name"
            name="name"
            type="text"
            required
            minlength="2"
            maxlength="80"
            value="${escapeHtml(personalDraft.name)}"
            placeholder="Enter your full name"
            class="w-full px-3.5 py-2.5 rounded-xl bg-zinc-50 dark:bg-[#1B1D23] border border-zinc-200 dark:border-[#2B2E36] text-sm text-zinc-950 dark:text-white focus:outline-none focus:border-[#B8F527]"
          />
        </div>

        <div>
          <label for="profile-email" class="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">Email Address</label>
          <input
            id="profile-email"
            type="email"
            readonly
            disabled
            value="${escapeHtml(profile.email || '')}"
            class="w-full px-3.5 py-2.5 rounded-xl bg-zinc-100 dark:bg-[#17191E] border border-zinc-200 dark:border-[#262932] text-sm text-zinc-500 dark:text-zinc-400 cursor-not-allowed"
          />
          <p class="mt-1 text-[11px] text-zinc-500 dark:text-zinc-400">
            Authentication-managed email is read-only and cannot be changed here.
          </p>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <span class="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">Interface Theme</span>
            <div class="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-zinc-100 dark:bg-[#1B1D23]">
              ${['dark', 'light']
                .map(
                  (t) => `
                <button
                  type="button"
                  data-personal-theme="${t}"
                  class="py-2 rounded-lg text-xs font-semibold capitalize transition-colors ${
                    personalDraft.theme === t
                      ? 'bg-[#B8F527] text-zinc-950'
                      : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white'
                  }"
                >${t}</button>
              `
                )
                .join('')}
            </div>
          </div>

          <div>
            <span class="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">Default Planner Day</span>
            <div
              data-profile-edit-realtime-day
              class="w-full px-3.5 py-2.5 rounded-xl bg-zinc-100 dark:bg-[#17191E] border border-zinc-200 dark:border-[#262932] text-sm font-medium text-zinc-800 dark:text-zinc-200 flex items-center justify-between gap-2"
            >
              <span>Auto · ${escapeHtml(getRealTimeTodayFull())}</span>
              <span class="text-[11px] font-semibold text-[#658C0A] dark:text-[#B8F527]">Live</span>
            </div>
            <p class="mt-1 text-[11px] text-zinc-500 dark:text-zinc-400">
              Planner Day syncs automatically with your real-time local day.
            </p>
          </div>
        </div>

        <div>
          <label for="profile-illness-mode" class="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">Wellness Adaptation Mode</label>
          <select
            id="profile-illness-mode"
            name="illnessMode"
            class="w-full px-3.5 py-2.5 rounded-xl bg-zinc-50 dark:bg-[#1B1D23] border border-zinc-200 dark:border-[#2B2E36] text-sm text-zinc-950 dark:text-white focus:outline-none focus:border-[#B8F527]"
          >
            ${ILLNESS_OPTIONS.map(
              (opt) =>
                `<option value="${opt.id}" ${personalDraft.illnessMode === opt.id ? 'selected' : ''}>${escapeHtml(opt.label)}</option>`
            ).join('')}
          </select>
        </div>

        <div class="pt-3 flex flex-wrap items-center justify-between gap-2.5 border-t border-zinc-200 dark:border-[#23262E]">
          <div class="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-action="cancel-personal-profile"
              class="px-3.5 py-2 rounded-full border border-zinc-200 dark:border-[#2C3038] text-xs font-semibold text-zinc-600 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white"
            >Cancel Changes</button>
            <button
              type="button"
              data-action="reset-personal-profile"
              class="px-3.5 py-2 rounded-full text-xs font-semibold text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white"
            >Reset to Saved Information</button>
          </div>

          <button
            type="submit"
            ${personalSaving ? 'disabled' : ''}
            class="px-5 py-2.5 rounded-full bg-[#B8F527] hover:bg-[#A8E51B] disabled:opacity-60 text-zinc-950 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
          >
            ${icon('check', 'w-4 h-4')}
            <span>${personalSaving ? 'Saving...' : 'Save Changes'}</span>
          </button>
        </div>
      </form>
    </section>
  `;
}

function renderHealthSection(state, colSpanClass) {
  const profile = state.profile || {};
  const bio = profile.biometrics || {};
  const conditions = profile.healthConditions || [];
  const allergies = profile.allergies || [];

  const feedbackHtml = `
    ${
      healthError
        ? `<div id="health-profile-error" role="alert" class="p-3.5 rounded-2xl bg-red-500/10 border border-red-500/40 text-xs font-medium text-red-600 dark:text-red-400 flex items-start gap-2">
            ${icon('alert', 'w-4 h-4 shrink-0 mt-0.5')}
            <span>${escapeHtml(healthError)}</span>
          </div>`
        : ''
    }
    ${
      healthSuccess
        ? `<div id="health-profile-success" role="status" class="p-3.5 rounded-2xl bg-[#B8F527]/15 border border-[#B8F527]/50 text-xs font-medium text-zinc-900 dark:text-[#B8F527] flex items-start gap-2">
            ${icon('check', 'w-4 h-4 shrink-0 mt-0.5')}
            <span>${escapeHtml(healthSuccess)}</span>
          </div>`
        : ''
    }
  `;

  if (!healthEditing) {
    return `
      <section id="health-profile-section" class="${colSpanClass} rounded-3xl bg-white dark:bg-[#131518] border border-zinc-200 dark:border-[#24272F] p-5 sm:p-7 space-y-5">
        <div class="flex items-start justify-between gap-4">
          <div class="flex items-start gap-3.5 min-w-0">
            ${renderUserAvatar(profile, {
              sizeClass: 'w-11 h-11',
              roundedClass: 'rounded-xl',
              textClass: 'font-display text-sm font-bold',
              bgClass: 'bg-[#B8F527] text-zinc-950',
              borderClass: 'border border-zinc-200 dark:border-[#2C303A]',
              alt: `${profile.name || 'Member'} health profile avatar`,
              extraClass: 'mt-0.5',
              dataAttr: 'data-health-profile-avatar',
            })}
            <div class="min-w-0">
              <p class="text-xs font-semibold text-[#658C0A] dark:text-[#B8F527]">Section B</p>
              <h2 class="font-display text-xl font-bold text-zinc-950 dark:text-white mt-0.5">Health Profile Information</h2>
              <p class="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
                Biometrics, activity, fitness goals, health considerations, and allergens synced with Calculator and Meal Planner.
              </p>
            </div>
          </div>
          <button
            type="button"
            data-action="edit-health-profile"
            class="px-4 py-2 rounded-full bg-[#B8F527] hover:bg-[#A8E51B] text-zinc-950 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors"
          >Edit Health Information</button>
        </div>

        ${feedbackHtml}

        <dl class="grid grid-cols-1 sm:grid-cols-2 gap-x-6 divide-y sm:divide-y-0 sm:gap-y-4 text-sm">
          <div class="py-2 sm:py-0 border-b sm:border-b-0 border-zinc-200 dark:border-[#23262E]">
            <dt class="text-xs font-medium text-zinc-500 dark:text-zinc-400">Age</dt>
            <dd class="font-mono-num font-semibold text-zinc-950 dark:text-white mt-0.5">${escapeHtml(bio.age ?? '—')} years</dd>
          </div>
          <div class="py-2 sm:py-0 border-b sm:border-b-0 border-zinc-200 dark:border-[#23262E]">
            <dt class="text-xs font-medium text-zinc-500 dark:text-zinc-400">Sex / Physiology</dt>
            <dd class="font-semibold text-zinc-950 dark:text-white capitalize mt-0.5">${escapeHtml(bio.gender || '—')}</dd>
          </div>
          <div class="py-2 sm:py-0 border-b sm:border-b-0 border-zinc-200 dark:border-[#23262E]">
            <dt class="text-xs font-medium text-zinc-500 dark:text-zinc-400">Height</dt>
            <dd class="font-mono-num font-semibold text-zinc-950 dark:text-white mt-0.5">${escapeHtml(formatHeightDisplay(bio))}</dd>
          </div>
          <div class="py-2 sm:py-0 border-b sm:border-b-0 border-zinc-200 dark:border-[#23262E]">
            <dt class="text-xs font-medium text-zinc-500 dark:text-zinc-400">Weight</dt>
            <dd class="font-mono-num font-semibold text-zinc-950 dark:text-white mt-0.5">${escapeHtml(formatWeightDisplay(bio))}</dd>
          </div>
          <div class="py-2 sm:py-0 border-b sm:border-b-0 border-zinc-200 dark:border-[#23262E]">
            <dt class="text-xs font-medium text-zinc-500 dark:text-zinc-400">Daily Job Type</dt>
            <dd class="font-medium text-zinc-950 dark:text-white mt-0.5">${escapeHtml(JOB_LABELS[bio.jobType] || bio.jobType || '—')}</dd>
          </div>
          <div class="py-2 sm:py-0 border-b sm:border-b-0 border-zinc-200 dark:border-[#23262E]">
            <dt class="text-xs font-medium text-zinc-500 dark:text-zinc-400">Exercise / Activity Level</dt>
            <dd class="font-medium text-zinc-950 dark:text-white mt-0.5">${escapeHtml(ACTIVITY_LABELS[bio.activityLevel] || bio.activityLevel || '—')}</dd>
          </div>
          <div class="py-2 sm:py-0 sm:col-span-2">
            <dt class="text-xs font-medium text-zinc-500 dark:text-zinc-400">Fitness Goal</dt>
            <dd class="font-semibold text-[#658C0A] dark:text-[#B8F527] mt-0.5">${escapeHtml(GOAL_LABELS[bio.goal] || GOAL_ADJUSTMENTS[bio.goal]?.label || '—')}</dd>
          </div>
        </dl>

        <div class="pt-4 border-t border-zinc-200 dark:border-[#23262E] grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <p class="text-xs font-medium text-zinc-500 dark:text-zinc-400">Health Considerations</p>
            <p class="text-sm font-medium text-zinc-900 dark:text-zinc-100 mt-1">
              ${conditions.length ? escapeHtml(conditions.join(' · ')) : 'None reported'}
            </p>
          </div>
          <div>
            <p class="text-xs font-medium text-zinc-500 dark:text-zinc-400">Allergies &amp; Dietary Exclusions</p>
            <p class="text-sm font-medium text-zinc-900 dark:text-zinc-100 mt-1">
              ${allergies.length ? escapeHtml(allergies.join(' · ')) : 'None reported'}
            </p>
          </div>
        </div>
      </section>
    `;
  }

  const healthCheck = validateHealthProfile(
    {
      ...healthDraftBio,
      healthConditions: healthDraftConditions,
      allergies: healthDraftAllergies,
    },
    healthRawInputs
  );
  const livePreview = healthCheck.valid
    ? calculateNutritionPlan(
        healthCheck.sanitized.biometrics,
        healthCheck.sanitized.healthConditions
      )
    : null;

  return `
    <section id="health-profile-section" class="${colSpanClass} rounded-3xl bg-white dark:bg-[#131518] border border-[#B8F527]/50 p-5 sm:p-7 space-y-5">
      <div class="flex items-start justify-between gap-4">
        <div class="flex items-start gap-3.5 min-w-0">
          ${renderUserAvatar(profile, {
            sizeClass: 'w-11 h-11',
            roundedClass: 'rounded-xl',
            textClass: 'font-display text-sm font-bold',
            bgClass: 'bg-[#B8F527] text-zinc-950',
            borderClass: 'border border-zinc-200 dark:border-[#2C303A]',
            alt: `${profile.name || 'Member'} health profile avatar`,
            extraClass: 'mt-0.5',
            dataAttr: 'data-health-profile-avatar',
          })}
          <div class="min-w-0">
            <p class="text-xs font-semibold text-[#658C0A] dark:text-[#B8F527]">Section B · Editing</p>
            <h2 class="font-display text-xl font-bold text-zinc-950 dark:text-white mt-0.5">Health Profile Information</h2>
            <p class="text-xs text-zinc-500 dark:text-zinc-400 mt-1">Saving recalculates daily nutrition targets and updates your adaptive meal plan.</p>
          </div>
        </div>
      </div>

      ${feedbackHtml}

      <div id="health-live-preview" class="p-3.5 rounded-2xl bg-zinc-50 dark:bg-[#1A1C22] border border-zinc-200 dark:border-[#262932] flex flex-wrap items-center justify-between gap-3 text-xs">
        <span class="font-semibold text-zinc-700 dark:text-zinc-300">Updated Target Preview</span>
        <span class="font-mono-num text-zinc-950 dark:text-[#B8F527] font-semibold">
          ${
            livePreview
              ? `${formatNumber(livePreview.targetCalories)} kcal/day · P ${livePreview.proteinG}g · C ${livePreview.carbsG}g · F ${livePreview.fatG}g · BMI ${livePreview.bmi}`
              : 'Enter valid measurements to preview targets'
          }
        </span>
      </div>

      <form id="health-profile-form" class="space-y-6" novalidate>
        ${renderProfileFormFieldsHTML({
          prefix: 'prof',
          draftBio: healthDraftBio,
          draftConditions: healthDraftConditions,
          draftAllergies: healthDraftAllergies,
          resetAction: 'reset-health-profile',
          isSaving: healthSaving,
          showActions: false,
          rawInputs: healthRawInputs,
        })}

        <div class="pt-3 flex flex-wrap items-center justify-between gap-2.5 border-t border-zinc-200 dark:border-[#23262E]">
          <div class="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-action="cancel-health-profile"
              class="px-3.5 py-2 rounded-full border border-zinc-200 dark:border-[#2C3038] text-xs font-semibold text-zinc-600 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white"
            >Cancel Changes</button>
            <button
              type="button"
              data-action="reset-health-profile"
              class="px-3.5 py-2 rounded-full text-xs font-semibold text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white"
            >Reset to Saved Information</button>
          </div>

          <button
            type="submit"
            ${healthSaving ? 'disabled' : ''}
            class="px-5 py-2.5 rounded-full bg-[#B8F527] hover:bg-[#A8E51B] disabled:opacity-60 text-zinc-950 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
          >
            ${icon('check', 'w-4 h-4')}
            <span>${healthSaving ? 'Saving...' : 'Save Changes'}</span>
          </button>
        </div>
      </form>
    </section>
  `;
}

function getMcpBaseEndpoint() {
  if (typeof window !== 'undefined' && window.location?.origin) {
    return `${window.location.origin}/api/mcp`;
  }
  return 'https://nutri-sense-gamma.vercel.app/api/mcp';
}

function buildMagicMcpUrl(rawToken) {
  return `${getMcpBaseEndpoint()}?token=${encodeURIComponent(rawToken)}`;
}

function buildMcpJsonConfigSnippet(rawToken) {
  const endpoint = getMcpBaseEndpoint();
  return JSON.stringify(
    {
      mcpServers: {
        nutrisense: {
          url: endpoint,
          headers: {
            Authorization: `Bearer ${rawToken}`,
          },
        },
      },
    },
    null,
    2
  );
}

async function copyTextToClipboard(text, toastMessage = 'Copied to clipboard') {
  try {
    if (navigator?.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      showToast(toastMessage);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
    showToast(toastMessage);
    return true;
  } catch {
    showToast('Unable to copy automatically — please select and copy manually.', 'error');
    return false;
  }
}

function formatShortTimestamp(iso) {
  if (!iso) return 'Never used yet';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Recently';
  return d.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

async function loadMcpKeysForProfile(state, rerender, { force = false } = {}) {
  if (state.isDemoMode || !state.authUserId) return;
  if (mcpLoading) return;
  if (!force && mcpLoadedForUser === state.authUserId) return;

  mcpLoading = true;
  mcpError = '';
  rerender();

  try {
    const res = await listUserMcpApiKeys(state.authUserId);
    mcpLoading = false;
    mcpLoadedForUser = state.authUserId;
    mcpMigrationMissing = Boolean(res.tableMissing);
    mcpKeys = Array.isArray(res.keys) ? res.keys : [];
  } catch (err) {
    mcpLoading = false;
    mcpLoadedForUser = state.authUserId;
    mcpError = err?.message || 'Unable to load MCP access tokens.';
  }
  rerender();
}

function renderMcpConnectSection(state) {
  const endpoint = getMcpBaseEndpoint();

  if (state.isDemoMode || !state.authUserId) {
    return `
      <section id="mcp-connect-section" class="rounded-3xl bg-white dark:bg-[#131518] border border-zinc-200 dark:border-[#24272F] p-5 sm:p-7 space-y-4">
        <div class="flex flex-wrap items-start justify-between gap-4">
          <div class="flex items-start gap-3.5">
            <div class="w-11 h-11 rounded-xl bg-[#B8F527]/15 text-[#658C0A] dark:text-[#B8F527] flex items-center justify-center shrink-0">
              ${icon('key', 'w-5 h-5')}
            </div>
            <div>
              <p class="text-xs font-semibold text-[#658C0A] dark:text-[#B8F527]">Section C · External AI Integration</p>
              <h2 class="font-display text-xl font-bold text-zinc-950 dark:text-white mt-0.5">MCP &amp; AI Assistant Connect</h2>
              <p class="text-xs text-zinc-500 dark:text-zinc-400 mt-1 max-w-2xl">
                Connect ChatGPT, Gemini, Claude, Cursor, or Windsurf directly to your personal NutriSense &amp; FitJourney account.
              </p>
            </div>
          </div>
          <button
            type="button"
            data-action="profile-open-auth"
            class="px-4 py-2 rounded-full bg-[#B8F527] hover:bg-[#A8E51B] text-zinc-950 text-xs font-semibold transition-colors"
          >Sign In with Supabase Account</button>
        </div>
        <div class="p-4 rounded-2xl bg-zinc-50 dark:bg-[#1A1C22] border border-zinc-200 dark:border-[#262932] text-xs text-zinc-600 dark:text-zinc-300 leading-relaxed">
          You are currently browsing in <strong>Demo Workspace (Browser LocalStorage)</strong>. Sign in with a real NutriSense account to generate a secure cloud-synced MCP token that external AI assistants can authenticate with.
        </div>
      </section>
    `;
  }

  const activeCount = mcpKeys.filter(
    (k) => !k.is_revoked && (!k.expires_at || new Date(k.expires_at).getTime() > Date.now())
  ).length;

  return `
    <section id="mcp-connect-section" class="rounded-3xl bg-white dark:bg-[#131518] border border-zinc-200 dark:border-[#24272F] p-5 sm:p-7 space-y-6">
      <!-- Header -->
      <div class="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
        <div class="flex items-start gap-3.5 min-w-0">
          <div class="w-11 h-11 rounded-xl bg-[#B8F527]/15 text-[#658C0A] dark:text-[#B8F527] flex items-center justify-center shrink-0 mt-0.5">
            ${icon('key', 'w-5 h-5')}
          </div>
          <div class="min-w-0">
            <div class="flex flex-wrap items-center gap-2">
              <p class="text-xs font-semibold text-[#658C0A] dark:text-[#B8F527]">Section C · 15 Dynamic MCP Tools</p>
              <span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#B8F527]/15 text-[#658C0A] dark:text-[#B8F527]">
                ${activeCount}/5 Active Tokens
              </span>
            </div>
            <h2 class="font-display text-xl font-bold text-zinc-950 dark:text-white mt-0.5">
              MCP &amp; AI Assistant Connect
            </h2>
            <p class="text-xs text-zinc-500 dark:text-zinc-400 mt-1 max-w-2xl leading-relaxed">
              Generate a personal token and paste it into ChatGPT, Claude, Gemini CLI, Cursor, or Antigravity to check food calories, review 7-day/custom history, update meal plans, analyze food photos with Portion Advisor + recipes, and track FitJourney workouts.
            </p>
          </div>
        </div>

        <div class="flex items-center gap-2 shrink-0">
          <button
            type="button"
            data-action="mcp-copy-endpoint"
            class="px-3.5 py-2 rounded-full border border-zinc-200 dark:border-[#2C3038] bg-zinc-50 dark:bg-[#1A1C22] hover:border-[#B8F527] text-xs font-semibold text-zinc-800 dark:text-zinc-200 inline-flex items-center gap-1.5 transition-colors"
          >
            ${icon('link', 'w-3.5 h-3.5')}
            <span>Copy Endpoint</span>
          </button>
          <button
            type="button"
            data-action="mcp-refresh-keys"
            ${mcpLoading ? 'disabled' : ''}
            title="Refresh token usage"
            class="w-9 h-9 rounded-full border border-zinc-200 dark:border-[#2C3038] bg-zinc-50 dark:bg-[#1A1C22] hover:border-[#B8F527] text-zinc-700 dark:text-zinc-300 flex items-center justify-center transition-colors disabled:opacity-50"
          >
            ${icon('refresh', `w-3.5 h-3.5 ${mcpLoading ? 'animate-spin' : ''}`)}
          </button>
        </div>
      </div>

      ${
        mcpMigrationMissing
          ? `<div class="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/40 text-xs text-amber-800 dark:text-amber-300 space-y-2">
              <div class="font-semibold flex items-center gap-2">
                ${icon('alert', 'w-4 h-4 shrink-0')}
                <span>One-Time Database Setup Needed in Supabase</span>
              </div>
              <p class="leading-relaxed">
                Run <code class="px-1.5 py-0.5 rounded bg-amber-500/15 font-mono">supabase/migrations/005_mcp_auth_and_rate_limit.sql</code> inside your <strong>Supabase Dashboard &rarr; SQL Editor</strong>, and set <code class="px-1.5 py-0.5 rounded bg-amber-500/15 font-mono">SUPABASE_SERVICE_ROLE_KEY</code> in Vercel Environment Variables. Then click Refresh above.
              </p>
            </div>`
          : ''
      }

      ${
        mcpError
          ? `<div role="alert" class="p-3.5 rounded-2xl bg-red-500/10 border border-red-500/40 text-xs font-medium text-red-600 dark:text-red-400 flex items-start gap-2">
              ${icon('alert', 'w-4 h-4 shrink-0 mt-0.5')}
              <span>${escapeHtml(mcpError)}</span>
            </div>`
          : ''
      }

      ${
        mcpSuccess && !mcpFreshSecret
          ? `<div role="status" class="p-3.5 rounded-2xl bg-[#B8F527]/15 border border-[#B8F527]/50 text-xs font-medium text-zinc-900 dark:text-[#B8F527] flex items-start gap-2">
              ${icon('check', 'w-4 h-4 shrink-0 mt-0.5')}
              <span>${escapeHtml(mcpSuccess)}</span>
            </div>`
          : ''
      }

      ${
        mcpFreshSecret
          ? `<div class="p-5 rounded-2xl bg-[#B8F527]/10 border-2 border-[#B8F527] space-y-4">
              <div class="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <span class="inline-flex items-center gap-1.5 text-xs font-bold text-[#658C0A] dark:text-[#B8F527]">
                    ${icon('check', 'w-4 h-4')}
                    New MCP Token Generated (${escapeHtml(mcpFreshSecret.label)})
                  </span>
                  <p class="text-xs text-zinc-700 dark:text-zinc-300 mt-1">
                    Copy your token or 1-paste Magic URL now. For security, only its SHA-256 hash is stored in Supabase, so this secret will not be shown again.
                  </p>
                </div>
                <button
                  type="button"
                  data-action="mcp-dismiss-secret"
                  class="px-2.5 py-1 rounded-lg text-xs font-semibold text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white"
                >Done</button>
              </div>

              <div class="grid grid-cols-1 lg:grid-cols-2 gap-3">
                <!-- Option 1: Raw Token -->
                <div class="p-3.5 rounded-xl bg-white dark:bg-[#101216] border border-zinc-200 dark:border-[#282C35] space-y-2">
                  <div class="flex items-center justify-between gap-2">
                    <span class="text-[11px] font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                      1. Bearer / API Token (Cursor · CLI · GPT Actions)
                    </span>
                    <button
                      type="button"
                      data-action="mcp-copy-raw-token"
                      class="px-3 py-1 rounded-lg bg-[#B8F527] hover:bg-[#A8E51B] text-zinc-950 text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                    >${icon('copy', 'w-3.5 h-3.5')}<span>Copy Token</span></button>
                  </div>
                  <code class="block w-full px-3 py-2 rounded-lg bg-zinc-100 dark:bg-[#181B21] text-xs font-mono text-zinc-900 dark:text-[#B8F527] break-all select-all">${escapeHtml(mcpFreshSecret.rawToken)}</code>
                </div>

                <!-- Option 2: 1-Paste Magic MCP URL -->
                <div class="p-3.5 rounded-xl bg-white dark:bg-[#101216] border border-zinc-200 dark:border-[#282C35] space-y-2">
                  <div class="flex items-center justify-between gap-2">
                    <span class="text-[11px] font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                      2. 1-Paste Magic URL (ChatGPT / Claude Web Connectors)
                    </span>
                    <button
                      type="button"
                      data-action="mcp-copy-magic-url"
                      class="px-3 py-1 rounded-lg bg-zinc-900 dark:bg-white text-white dark:text-zinc-950 hover:opacity-90 text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                    >${icon('link', 'w-3.5 h-3.5')}<span>Copy Magic URL</span></button>
                  </div>
                  <code class="block w-full px-3 py-2 rounded-lg bg-zinc-100 dark:bg-[#181B21] text-xs font-mono text-zinc-800 dark:text-zinc-200 break-all select-all">${escapeHtml(buildMagicMcpUrl(mcpFreshSecret.rawToken))}</code>
                </div>
              </div>

              <div class="flex flex-wrap items-center justify-between gap-3 pt-1">
                <p class="text-[11px] text-zinc-600 dark:text-zinc-400">
                  Need a ready <code class="font-mono">mcpServers</code> JSON block for Cursor, Windsurf, Gemini CLI, or Antigravity?
                </p>
                <button
                  type="button"
                  data-action="mcp-copy-json-config"
                  class="px-3.5 py-1.5 rounded-xl border border-zinc-300 dark:border-[#323744] bg-white dark:bg-[#161920] hover:border-[#B8F527] text-xs font-semibold text-zinc-900 dark:text-white inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                >${icon('copy', 'w-3.5 h-3.5')}<span>Copy Ready JSON Config</span></button>
              </div>
            </div>`
          : ''
      }

      <!-- Main 2-Column Workspace: Generator + Active Keys -->
      <div class="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <!-- Left: Generate Token Form -->
        <form id="mcp-generate-form" class="lg:col-span-5 p-4 sm:p-5 rounded-2xl bg-zinc-50 dark:bg-[#181A20] border border-zinc-200 dark:border-[#262A33] space-y-4">
          <div>
            <h3 class="font-display text-base font-bold text-zinc-950 dark:text-white">Generate New MCP Token</h3>
            <p class="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
              Rate-protected (30 req/min · 500 req/day) &amp; revocable anytime.
            </p>
          </div>

          <div>
            <label for="mcp-key-label" class="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
              Assistant / Device Label
            </label>
            <input
              id="mcp-key-label"
              type="text"
              maxlength="80"
              value="${escapeHtml(mcpLabelInput)}"
              placeholder="e.g. ChatGPT, Claude Desktop, Cursor"
              class="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-[#121418] border border-zinc-200 dark:border-[#2B2E36] text-sm text-zinc-950 dark:text-white focus:outline-none focus:border-[#B8F527]"
            />
            <div class="flex flex-wrap gap-1.5 mt-2">
              ${['ChatGPT', 'Claude', 'Gemini CLI', 'Cursor'].map(
                (preset) => `
                  <button
                    type="button"
                    data-mcp-label-preset="${preset}"
                    class="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-white dark:bg-[#121418] border border-zinc-200 dark:border-[#2A2E37] text-zinc-700 dark:text-zinc-300 hover:border-[#B8F527] transition-colors cursor-pointer"
                  >${preset}</button>
                `
              ).join('')}
            </div>
          </div>

          <div>
            <label for="mcp-key-expiry" class="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
              Token Expiration
            </label>
            <select
              id="mcp-key-expiry"
              class="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-[#121418] border border-zinc-200 dark:border-[#2B2E36] text-sm text-zinc-950 dark:text-white focus:outline-none focus:border-[#B8F527]"
            >
              <option value="0" ${mcpExpiryDays === '0' ? 'selected' : ''}>Never Expires (Recommended)</option>
              <option value="30" ${mcpExpiryDays === '30' ? 'selected' : ''}>30 Days</option>
              <option value="90" ${mcpExpiryDays === '90' ? 'selected' : ''}>90 Days</option>
            </select>
          </div>

          <button
            type="submit"
            ${mcpGenerating || activeCount >= 5 ? 'disabled' : ''}
            class="w-full py-2.5 px-4 rounded-full bg-[#B8F527] hover:bg-[#A8E51B] disabled:opacity-55 text-zinc-950 text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            ${icon('plus', 'w-4 h-4')}
            <span>${
              mcpGenerating
                ? 'Generating Secure Token...'
                : activeCount >= 5
                  ? 'Max 5 Active Tokens Reached'
                  : 'Generate MCP Token'
            }</span>
          </button>

          <div class="pt-2 border-t border-zinc-200 dark:border-[#262A33] text-[11px] text-zinc-500 dark:text-zinc-400 space-y-1">
            <p><strong class="text-zinc-700 dark:text-zinc-300">Server Endpoint:</strong> <code class="font-mono break-all">${escapeHtml(endpoint)}</code></p>
            <p><strong class="text-zinc-700 dark:text-zinc-300">Quick Tip:</strong> In ChatGPT / Claude Web MCP settings, choose <em>No Auth</em> and paste your <strong>Magic URL</strong>.</p>
          </div>
        </form>

        <!-- Right: Active & Historical Tokens List -->
        <div class="lg:col-span-7 space-y-3">
          <div class="flex items-center justify-between">
            <h3 class="font-display text-base font-bold text-zinc-950 dark:text-white">Your Personal MCP Tokens</h3>
            <span class="text-xs text-zinc-500 dark:text-zinc-400">SHA-256 Protected</span>
          </div>

          ${
            mcpLoading && mcpKeys.length === 0
              ? `<div class="p-6 rounded-2xl bg-zinc-50 dark:bg-[#181A20] border border-zinc-200 dark:border-[#262A33] text-center text-xs text-zinc-500 dark:text-zinc-400">
                  Loading your MCP tokens...
                </div>`
              : mcpKeys.length === 0
                ? `<div class="p-6 rounded-2xl bg-zinc-50 dark:bg-[#181A20] border border-dashed border-zinc-300 dark:border-[#2D313B] text-center space-y-2">
                    <p class="text-sm font-semibold text-zinc-800 dark:text-zinc-200">No MCP tokens generated yet</p>
                    <p class="text-xs text-zinc-500 dark:text-zinc-400 max-w-md mx-auto">
                      Click <strong>Generate MCP Token</strong> on the left to create your first token and connect any AI assistant in seconds.
                    </p>
                  </div>`
                : `<div class="space-y-2.5">
                    ${mcpKeys
                      .map((k) => {
                        const isExpired =
                          !k.is_revoked && k.expires_at && new Date(k.expires_at).getTime() <= Date.now();
                        const statusLabel = k.is_revoked
                          ? 'Revoked'
                          : isExpired
                            ? 'Expired'
                            : 'Active';
                        const statusCls = k.is_revoked
                          ? 'bg-red-500/10 text-red-600 dark:text-red-400 border-red-500/30'
                          : isExpired
                            ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/30'
                            : 'bg-[#B8F527]/15 text-[#658C0A] dark:text-[#B8F527] border-[#B8F527]/40';
                        const busy = mcpActionKeyId === k.id;

                        return `
                          <div class="p-4 rounded-2xl bg-zinc-50 dark:bg-[#181A20] border border-zinc-200 dark:border-[#262A33] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <div class="space-y-1 min-w-0">
                              <div class="flex flex-wrap items-center gap-2">
                                <span class="text-sm font-bold text-zinc-950 dark:text-white truncate">${escapeHtml(k.label)}</span>
                                <span class="px-2 py-0.5 rounded-full text-[10px] font-bold border ${statusCls}">${statusLabel}</span>
                              </div>
                              <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-500 dark:text-zinc-400">
                                <code class="font-mono text-zinc-700 dark:text-zinc-300">${escapeHtml(k.key_prefix)}</code>
                                <span>·</span>
                                <span>Last used: ${escapeHtml(formatShortTimestamp(k.last_used_at))}</span>
                                <span>·</span>
                                <span>${Number(k.total_requests) || 0} total calls</span>
                              </div>
                            </div>

                            <div class="flex items-center gap-2 shrink-0">
                              ${
                                !k.is_revoked && !isExpired
                                  ? `<button
                                      type="button"
                                      data-mcp-revoke="${escapeHtml(k.id)}"
                                      ${busy ? 'disabled' : ''}
                                      class="px-3 py-1.5 rounded-xl border border-amber-500/40 text-amber-700 dark:text-amber-300 hover:bg-amber-500/10 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
                                    >${busy ? 'Working...' : 'Revoke'}</button>`
                                  : ''
                              }
                              <button
                                type="button"
                                data-mcp-delete="${escapeHtml(k.id)}"
                                ${busy ? 'disabled' : ''}
                                title="Delete token record"
                                class="p-2 rounded-xl text-zinc-500 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-500/10 transition-colors cursor-pointer disabled:opacity-50"
                              >${icon('trash', 'w-4 h-4')}</button>
                            </div>
                          </div>
                        `;
                      })
                      .join('')}
                  </div>`
          }
        </div>
      </div>
    </section>
  `;
}

async function handleSavePersonal(rerender) {
  const check = validatePersonalProfile(personalDraft);
  if (!check.valid) {
    personalError = check.errorMessage;
    personalSuccess = '';
    rerender();
    return false;
  }

  personalSaving = true;
  personalError = '';
  personalSuccess = '';
  rerender();

  const res = await store.savePersonalProfile(check.sanitized);
  personalSaving = false;

  if (!res?.ok) {
    personalError = res?.error || 'Failed to save personal profile. Please try again.';
    rerender();
    return false;
  }

  resetPersonalDraftFromState(store.getState());
  personalEditing = false;
  personalSuccess = 'Personal information saved successfully.';
  showToast('Personal profile saved');
  rerender();
  return true;
}

async function handleSaveHealth(rerender) {
  const check = validateHealthProfile(
    {
      ...healthDraftBio,
      healthConditions: healthDraftConditions,
      allergies: healthDraftAllergies,
    },
    healthRawInputs
  );
  if (!check.valid) {
    healthError = check.errorMessage;
    healthSuccess = '';
    rerender();
    return false;
  }

  healthSaving = true;
  healthError = '';
  healthSuccess = '';
  rerender();

  const res = await store.saveProfileAndTargets(check.sanitized);
  healthSaving = false;

  if (!res?.ok) {
    healthError = res?.error || 'Failed to save health profile. Please try again.';
    rerender();
    return false;
  }

  resetHealthDraftFromState(store.getState());
  healthEditing = false;
  healthSuccess = 'Health profile saved and nutrition targets updated.';
  showToast('Health profile saved');
  rerender();
  return true;
}

function updateLiveHealthPreview(root) {
  const previewEl = root.querySelector('#health-live-preview span:last-child');
  if (!previewEl) return;
  const check = validateHealthProfile(
    {
      ...healthDraftBio,
      healthConditions: healthDraftConditions,
      allergies: healthDraftAllergies,
    },
    healthRawInputs
  );
  if (!check.valid) {
    previewEl.textContent = 'Enter valid measurements to preview targets';
    return;
  }
  const live = calculateNutritionPlan(
    check.sanitized.biometrics,
    check.sanitized.healthConditions
  );
  previewEl.textContent = `${formatNumber(live.targetCalories)} kcal/day · P ${live.proteinG}g · C ${live.carbsG}g · F ${live.fatG}g · BMI ${live.bmi}`;
}

export function bindProfileViewEvents(root, rerender) {
  root.querySelector('[data-action="profile-demo-signin"]')?.addEventListener('click', () => {
    store.demoSignIn();
    showToast('Signed in to Demo Profile');
  });

  root.querySelector('[data-action="profile-open-auth"]')?.addEventListener('click', () => {
    store.setUI({ authModalOpen: true, authModalTab: 'login' });
  });

  root.querySelectorAll('[data-profile-tab]').forEach((btn) =>
    btn.addEventListener('click', () => {
      activeTab = btn.getAttribute('data-profile-tab') || 'all';
      rerender();
    })
  );

  // Profile avatar upload & remove controls
  const avatarFileInput = root.querySelector('#profile-avatar-file-input');
  root.querySelectorAll('[data-action="upload-avatar"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (avatarUploading) return;
      avatarFileInput?.click();
    });
  });

  avatarFileInput?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const validation = validateAvatarFile(file);
    if (!validation.valid) {
      showToast(validation.error, 'error');
      e.target.value = '';
      return;
    }

    avatarUploading = true;
    personalError = '';
    personalSuccess = '';
    rerender();

    try {
      const processed = await processAvatarFileToSquare(file);
      const res = await store.uploadUserAvatar(processed);
      avatarUploading = false;
      if (!res?.ok) {
        personalError = res?.error || 'Unable to upload profile photo. Please try again.';
        showToast(personalError, 'error');
      } else {
        personalSuccess = 'Profile photo saved and synced across NutriSense & FitJourney.';
        showToast('Profile photo updated');
      }
      rerender();
    } catch (err) {
      avatarUploading = false;
      const msg = err?.message || 'Unable to process the selected image.';
      personalError = msg;
      showToast(msg, 'error');
      rerender();
    } finally {
      e.target.value = '';
    }
  });

  root.querySelectorAll('[data-action="remove-avatar"]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (avatarUploading) return;
      avatarUploading = true;
      personalError = '';
      personalSuccess = '';
      rerender();

      const res = await store.removeUserAvatar();
      avatarUploading = false;
      if (!res?.ok) {
        personalError = res?.error || 'Could not remove profile photo.';
        showToast(personalError, 'error');
      } else {
        personalSuccess = 'Profile photo removed — initials badge restored.';
        showToast('Profile photo removed');
      }
      rerender();
    });
  });

  // Personal section controls
  root.querySelector('[data-action="edit-personal-profile"]')?.addEventListener('click', () => {
    resetPersonalDraftFromState(store.getState());
    personalSuccess = '';
    personalEditing = true;
    rerender();
  });

  root.querySelector('[data-action="cancel-personal-profile"]')?.addEventListener('click', () => {
    resetPersonalDraftFromState(store.getState());
    personalEditing = false;
    rerender();
  });

  root.querySelector('[data-action="reset-personal-profile"]')?.addEventListener('click', () => {
    resetPersonalDraftFromState(store.getState());
    personalSuccess = '';
    rerender();
    showToast('Reset personal form to saved information');
  });

  root.querySelector('#profile-name')?.addEventListener('input', (e) => {
    personalDraft.name = e.target.value;
    personalError = '';
  });

  root.querySelectorAll('[data-personal-theme]').forEach((btn) =>
    btn.addEventListener('click', () => {
      personalDraft.theme = btn.getAttribute('data-personal-theme') === 'light' ? 'light' : 'dark';
      rerender();
    })
  );

  root.querySelector('#profile-illness-mode')?.addEventListener('change', (e) => {
    personalDraft.illnessMode = e.target.value;
  });

  root.querySelector('#personal-profile-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    await handleSavePersonal(rerender);
  });

  // Health section controls
  root.querySelector('[data-action="edit-health-profile"]')?.addEventListener('click', () => {
    resetHealthDraftFromState(store.getState());
    healthSuccess = '';
    healthEditing = true;
    rerender();
  });

  root.querySelector('[data-action="cancel-health-profile"]')?.addEventListener('click', () => {
    resetHealthDraftFromState(store.getState());
    healthEditing = false;
    rerender();
  });

  root.querySelector('[data-action="reset-health-profile"]')?.addEventListener('click', () => {
    resetHealthDraftFromState(store.getState());
    healthSuccess = '';
    rerender();
    showToast('Reset health form to saved information');
  });

  root.querySelector('#prof-age')?.addEventListener('input', (e) => {
    healthRawInputs.age = e.target.value;
    const n = Number(e.target.value);
    if (Number.isFinite(n) && n > 0) healthDraftBio.age = n;
    healthError = '';
    updateLiveHealthPreview(root);
  });

  root.querySelectorAll('[data-prof-gender]').forEach((btn) =>
    btn.addEventListener('click', () => {
      healthDraftBio.gender = btn.getAttribute('data-prof-gender');
      rerender();
    })
  );

  root.querySelectorAll('[data-prof-height-unit]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const nextUnit = btn.getAttribute('data-prof-height-unit');
      healthDraftBio.heightUnit = nextUnit;
      const { feet, inches } = cmToFtIn(healthDraftBio.heightCm);
      healthRawInputs.heightCm = String(healthDraftBio.heightCm);
      healthRawInputs.feet = String(feet);
      healthRawInputs.inches = String(inches);
      rerender();
    })
  );

  root.querySelectorAll('[data-prof-weight-unit]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const nextUnit = btn.getAttribute('data-prof-weight-unit');
      healthDraftBio.weightUnit = nextUnit;
      healthRawInputs.weightDisplay = String(
        nextUnit === 'lb' ? kgToLb(healthDraftBio.weightKg) : healthDraftBio.weightKg
      );
      rerender();
    })
  );

  root.querySelector('#prof-height-cm')?.addEventListener('input', (e) => {
    healthRawInputs.heightCm = e.target.value;
    const n = Number(e.target.value);
    if (Number.isFinite(n) && n > 0) healthDraftBio.heightCm = n;
    healthError = '';
    updateLiveHealthPreview(root);
  });

  const syncFtIn = () => {
    const ftVal = root.querySelector('#prof-height-ft')?.value ?? '';
    const inVal = root.querySelector('#prof-height-in')?.value ?? '';
    healthRawInputs.feet = ftVal;
    healthRawInputs.inches = inVal;
    const ft = Number(ftVal);
    const inch = Number(inVal === '' ? 0 : inVal);
    if (Number.isFinite(ft) && Number.isFinite(inch)) {
      healthDraftBio.heightCm = ftInToCm(ft, inch);
    }
    healthError = '';
    updateLiveHealthPreview(root);
  };
  root.querySelector('#prof-height-ft')?.addEventListener('input', syncFtIn);
  root.querySelector('#prof-height-in')?.addEventListener('input', syncFtIn);

  root.querySelector('#prof-weight')?.addEventListener('input', (e) => {
    healthRawInputs.weightDisplay = e.target.value;
    const val = Number(e.target.value);
    if (Number.isFinite(val) && val > 0) {
      healthDraftBio.weightKg = healthDraftBio.weightUnit === 'kg' ? val : lbToKg(val);
    }
    healthError = '';
    updateLiveHealthPreview(root);
  });

  root.querySelector('#prof-job')?.addEventListener('change', (e) => {
    healthDraftBio.jobType = e.target.value;
    updateLiveHealthPreview(root);
  });

  root.querySelector('#prof-activity')?.addEventListener('change', (e) => {
    healthDraftBio.activityLevel = e.target.value;
    updateLiveHealthPreview(root);
  });

  root.querySelectorAll('[data-prof-goal]').forEach((btn) =>
    btn.addEventListener('click', () => {
      healthDraftBio.goal = btn.getAttribute('data-prof-goal');
      rerender();
    })
  );

  root.querySelectorAll('[data-prof-condition]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const cond = btn.getAttribute('data-prof-condition');
      if (healthDraftConditions.includes(cond)) {
        healthDraftConditions = healthDraftConditions.filter((c) => c !== cond);
      } else {
        healthDraftConditions = [...healthDraftConditions, cond];
      }
      rerender();
    })
  );

  root.querySelectorAll('[data-prof-allergy]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const alg = btn.getAttribute('data-prof-allergy');
      if (healthDraftAllergies.includes(alg)) {
        healthDraftAllergies = healthDraftAllergies.filter((a) => a !== alg);
      } else {
        healthDraftAllergies = [...healthDraftAllergies, alg];
      }
      rerender();
    })
  );

  root.querySelector('#health-profile-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    await handleSaveHealth(rerender);
  });

  // Combined editing controls
  root.querySelector('[data-action="cancel-all-profile"]')?.addEventListener('click', () => {
    resetPersonalDraftFromState(store.getState());
    resetHealthDraftFromState(store.getState());
    personalEditing = false;
    healthEditing = false;
    rerender();
  });

  root.querySelector('[data-action="reset-all-profile"]')?.addEventListener('click', () => {
    resetPersonalDraftFromState(store.getState());
    resetHealthDraftFromState(store.getState());
    personalSuccess = '';
    healthSuccess = '';
    rerender();
    showToast('Reset all forms to saved information');
  });

  root.querySelector('[data-action="save-all-profile"]')?.addEventListener('click', async () => {
    const pCheck = validatePersonalProfile(personalDraft);
    const hCheck = validateHealthProfile(
      {
        ...healthDraftBio,
        healthConditions: healthDraftConditions,
        allergies: healthDraftAllergies,
      },
      healthRawInputs
    );

    if (!pCheck.valid || !hCheck.valid) {
      personalError = pCheck.valid ? '' : pCheck.errorMessage;
      healthError = hCheck.valid ? '' : hCheck.errorMessage;
      rerender();
      return;
    }

    const okPersonal = await handleSavePersonal(rerender);
    if (!okPersonal) return;
    await handleSaveHealth(rerender);
  });

  // =========================================================================
  // MCP & AI Connect Token Manager Events
  // =========================================================================
  const currentState = store.getState();
  if (
    currentState.isAuthenticated &&
    !currentState.isDemoMode &&
    currentState.authUserId &&
    mcpLoadedForUser !== currentState.authUserId &&
    !mcpLoading
  ) {
    loadMcpKeysForProfile(currentState, rerender);
  }

  root.querySelector('[data-action="mcp-copy-endpoint"]')?.addEventListener('click', () => {
    copyTextToClipboard(getMcpBaseEndpoint(), 'MCP server endpoint copied');
  });

  root.querySelector('[data-action="mcp-refresh-keys"]')?.addEventListener('click', () => {
    loadMcpKeysForProfile(store.getState(), rerender, { force: true });
  });

  root.querySelector('[data-action="mcp-dismiss-secret"]')?.addEventListener('click', () => {
    mcpFreshSecret = null;
    rerender();
  });

  root.querySelector('[data-action="mcp-copy-raw-token"]')?.addEventListener('click', () => {
    if (mcpFreshSecret?.rawToken) {
      copyTextToClipboard(mcpFreshSecret.rawToken, 'MCP Bearer Token copied!');
    }
  });

  root.querySelector('[data-action="mcp-copy-magic-url"]')?.addEventListener('click', () => {
    if (mcpFreshSecret?.rawToken) {
      copyTextToClipboard(
        buildMagicMcpUrl(mcpFreshSecret.rawToken),
        '1-Paste Magic MCP URL copied!'
      );
    }
  });

  root.querySelector('[data-action="mcp-copy-json-config"]')?.addEventListener('click', () => {
    if (mcpFreshSecret?.rawToken) {
      copyTextToClipboard(
        buildMcpJsonConfigSnippet(mcpFreshSecret.rawToken),
        'Ready MCP JSON config copied!'
      );
    }
  });

  root.querySelector('#mcp-key-label')?.addEventListener('input', (e) => {
    mcpLabelInput = e.target.value;
    mcpError = '';
  });

  root.querySelectorAll('[data-mcp-label-preset]').forEach((btn) =>
    btn.addEventListener('click', () => {
      mcpLabelInput = btn.getAttribute('data-mcp-label-preset') || 'ChatGPT';
      rerender();
    })
  );

  root.querySelector('#mcp-key-expiry')?.addEventListener('change', (e) => {
    mcpExpiryDays = e.target.value;
  });

  root.querySelector('#mcp-generate-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (mcpGenerating) return;
    const st = store.getState();
    if (!st.authUserId || st.isDemoMode) return;

    mcpGenerating = true;
    mcpError = '';
    mcpSuccess = '';
    rerender();

    try {
      const daysNum = Number(mcpExpiryDays);
      const created = await createUserMcpApiKey(st.authUserId, {
        label: mcpLabelInput || 'Personal AI Assistant',
        expiresInDays: daysNum > 0 ? daysNum : null,
      });
      mcpGenerating = false;

      if (!created.ok) {
        mcpMigrationMissing = Boolean(created.tableMissing);
        mcpError = created.error || 'Could not generate MCP token.';
        rerender();
        return;
      }

      mcpMigrationMissing = false;
      mcpFreshSecret = {
        rawToken: created.rawToken,
        label: created.record.label,
      };
      mcpKeys = [created.record, ...mcpKeys];
      showToast('MCP Token generated — copy it below!');
      rerender();
    } catch (err) {
      mcpGenerating = false;
      mcpError = err?.message || 'Failed to create MCP token.';
      showToast(mcpError, 'error');
      rerender();
    }
  });

  root.querySelectorAll('[data-mcp-revoke]').forEach((btn) =>
    btn.addEventListener('click', async () => {
      const keyId = btn.getAttribute('data-mcp-revoke');
      const st = store.getState();
      if (!keyId || !st.authUserId || mcpActionKeyId) return;

      mcpActionKeyId = keyId;
      mcpError = '';
      rerender();

      try {
        const updated = await revokeUserMcpApiKey(st.authUserId, keyId);
        mcpKeys = mcpKeys.map((k) => (k.id === keyId ? updated : k));
        mcpSuccess = `Token "${updated.label}" has been revoked immediately.`;
        showToast('MCP token revoked');
      } catch (err) {
        mcpError = err?.message || 'Unable to revoke MCP token.';
        showToast(mcpError, 'error');
      } finally {
        mcpActionKeyId = null;
        rerender();
      }
    })
  );

  root.querySelectorAll('[data-mcp-delete]').forEach((btn) =>
    btn.addEventListener('click', async () => {
      const keyId = btn.getAttribute('data-mcp-delete');
      const st = store.getState();
      if (!keyId || !st.authUserId || mcpActionKeyId) return;

      mcpActionKeyId = keyId;
      mcpError = '';
      rerender();

      try {
        await deleteUserMcpApiKey(st.authUserId, keyId);
        mcpKeys = mcpKeys.filter((k) => k.id !== keyId);
        showToast('MCP token deleted');
      } catch (err) {
        mcpError = err?.message || 'Unable to delete MCP token.';
        showToast(mcpError, 'error');
      } finally {
        mcpActionKeyId = null;
        rerender();
      }
    })
  );
}
