/**
 * NutriSense FitJourney — Automatic Real Exercise Photo Importer & Media Cache
 * Fetches the open-source free-exercise-db index once, caches in memory + localStorage,
 * maps every FitJourney exercise via curated exact matches + scored keyword fallback,
 * and merges optional Supabase `exercise_library` gender-specific URL overrides.
 */

import { EXERCISE_LIBRARY } from '../data/fitjourneyExercises.js';
import { isSafeMediaUrl } from '../utils/fitjourneyAssets.js';

export const FREE_EXERCISE_DB_INDEX_URL =
  'https://cdn.jsdelivr.net/gh/yuhonas/free-exercise-db@main/dist/exercises.json';

export const FREE_EXERCISE_DB_IMG_BASE =
  'https://cdn.jsdelivr.net/gh/yuhonas/free-exercise-db@main/exercises/';

const MEDIA_CACHE_STORAGE_KEY = 'nutrisense_fitjourney_exercise_media_v1';
const CACHE_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days

/**
 * Verified 1-to-1 curated mappings from every FitJourney exercise ID to real
 * entries in `yuhonas/free-exercise-db` that provide both 0.jpg (start) & 1.jpg (finish).
 */
export const CURATED_EXERCISE_DB_MAP = {
  'ex-arm-circles-march': 'Arm_Circles',
  'ex-world-greatest-stretch': 'Groiners',
  'ex-cat-cow': 'Cat_Stretch',
  'ex-bodyweight-squat': 'Bodyweight_Squat',
  'ex-goblet-squat': 'Goblet_Squat',
  'ex-reverse-lunge': 'Crossover_Reverse_Lunge',
  'ex-glute-bridge': 'Butt_Lift_Bridge',
  'ex-romanian-deadlift-db': 'Stiff-Legged_Dumbbell_Deadlift',
  'ex-band-pull-through': 'Band_Good_Morning_Pull_Through',
  'ex-standing-calf-raise': 'Standing_Calf_Raises',
  'ex-barbell-back-squat': 'Barbell_Squat',
  'ex-push-ups': 'Pushups',
  'ex-db-floor-press': 'Dumbbell_Floor_Press',
  'ex-band-chest-press': 'Cross_Over_-_With_Bands',
  'ex-bent-over-row-db': 'Bent_Over_Two-Dumbbell_Row',
  'ex-band-row': 'Seated_Cable_Rows',
  'ex-superman-back-ext': 'Superman',
  'ex-db-shoulder-press': 'Seated_Dumbbell_Press',
  'ex-lateral-raise': 'Side_Lateral_Raise',
  'ex-db-bicep-tricep': 'Hammer_Curls',
  'ex-chair-tricep-dip': 'Bench_Dips',
  'ex-lat-pulldown': 'Wide-Grip_Lat_Pulldown',
  'ex-forearm-plank': 'Plank',
  'ex-dead-bug': 'Dead_Bug',
  'ex-bird-dog': 'All_Fours_Quad_Stretch',
  'ex-jumping-jacks': 'Star_Jump',
  'ex-step-jacks': 'Carioca_Quick_Step',
  'ex-brisk-march': 'Step-up_with_Knee_Raise',
  'ex-mountain-climbers': 'Mountain_Climbers',
  'ex-hip-opener-flow': 'Kneeling_Hip_Flexor',
  'ex-childs-pose-reach': 'Childs_Pose',
  'ex-seated-breathing-stretch': 'Chest_And_Front_Of_Shoulder_Stretch',
};

const MUSCLE_SYNONYMS = {
  chest: ['chest', 'pectorals'],
  shoulders: ['shoulders', 'delts'],
  arms: ['biceps', 'triceps', 'forearms'],
  abs: ['abdominals', 'abs', 'core'],
  back: ['lats', 'middle back', 'lower back', 'traps', 'back'],
  glutes: ['glutes'],
  quads: ['quadriceps', 'quads'],
  hamstrings: ['hamstrings'],
  calves: ['calves'],
};

const EQUIPMENT_SYNONYMS = {
  no_equipment: ['body only', 'none', ''],
  home_equipment: ['body only', 'other', 'bands'],
  dumbbells: ['dumbbell'],
  resistance_bands: ['bands', 'cable'],
  full_gym: ['barbell', 'cable', 'machine', 'dumbbell'],
};

const CATEGORY_SYNONYMS = {
  Strength: ['strength', 'powerlifting'],
  Cardio: ['cardio', 'plyometrics'],
  Mobility: ['stretching'],
  'Warm-up': ['stretching', 'cardio', 'plyometrics'],
  'Cool-down': ['stretching'],
  Recovery: ['stretching'],
};

export function buildExerciseImageUrls(imagePaths = []) {
  if (!Array.isArray(imagePaths)) return [];
  return imagePaths
    .filter((p) => typeof p === 'string' && p.trim().length > 0)
    .map((p) => {
      const cleaned = p.trim();
      if (cleaned.startsWith('https://')) return cleaned;
      return `${FREE_EXERCISE_DB_IMG_BASE}${cleaned.replace(/^\/+/, '')}`;
    })
    .filter((url) => isSafeMediaUrl(url));
}

function tokenize(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 2);
}

/**
 * Matches a FitJourney exercise to an entry in `free-exercise-db` using
 * curated exact ID lookup first, then a scored keyword/muscle/equipment matcher.
 */
export function matchExerciseFromCatalog(exercise, catalog = []) {
  if (!exercise || !Array.isArray(catalog) || catalog.length === 0) return null;

  const curatedId = CURATED_EXERCISE_DB_MAP[exercise.id];
  if (curatedId) {
    const exact = catalog.find(
      (item) =>
        item &&
        item.id === curatedId &&
        Array.isArray(item.images) &&
        item.images.length > 0
    );
    if (exact) {
      return {
        dbId: exact.id,
        dbName: exact.name || '',
        imageUrls: buildExerciseImageUrls(exact.images),
      };
    }
  }

  const nameTokens = tokenize(exercise.name);
  const muscleTargets = MUSCLE_SYNONYMS[exercise.primaryMuscle] || [exercise.primaryMuscle];
  const equipTargets = EQUIPMENT_SYNONYMS[exercise.equipment] || [];
  const catTargets = CATEGORY_SYNONYMS[exercise.category] || [];

  let bestItem = null;
  let bestScore = -1;

  for (const item of catalog) {
    if (!item || !Array.isArray(item.images) || item.images.length === 0) continue;

    let score = 0;
    const itemNameLower = String(item.name || '').toLowerCase();
    const itemTokens = tokenize(item.name);

    for (const token of nameTokens) {
      if (itemTokens.includes(token)) score += 6;
      else if (itemNameLower.includes(token)) score += 3;
    }

    const itemPrimary = Array.isArray(item.primaryMuscles)
      ? item.primaryMuscles.map((m) => String(m).toLowerCase())
      : [];
    if (itemPrimary.some((m) => muscleTargets.includes(m))) {
      score += 5;
    }

    const itemEquip = String(item.equipment || '').toLowerCase();
    if (equipTargets.includes(itemEquip)) {
      score += 3;
    }

    const itemCat = String(item.category || '').toLowerCase();
    if (catTargets.includes(itemCat)) {
      score += 2;
    }

    if (item.images.length >= 2) {
      score += 1;
    }

    if (score > bestScore) {
      bestScore = score;
      bestItem = item;
    }
  }

  if (!bestItem) return null;
  return {
    dbId: bestItem.id,
    dbName: bestItem.name || '',
    imageUrls: buildExerciseImageUrls(bestItem.images),
  };
}

function buildCuratedBootstrapMap() {
  const map = {};
  for (const ex of EXERCISE_LIBRARY) {
    const dbId = CURATED_EXERCISE_DB_MAP[ex.id];
    if (dbId) {
      map[ex.id] = {
        dbId,
        imageUrls: buildExerciseImageUrls([`${dbId}/0.jpg`, `${dbId}/1.jpg`]),
        male_image_url: '',
        female_image_url: '',
        neutral_image_url: '',
      };
    }
  }
  return map;
}

function readCachedMediaFromStorage() {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(MEDIA_CACHE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !parsed.entries) return null;
    if (parsed.savedAt && Date.now() - parsed.savedAt > CACHE_TTL_MS) return null;
    return parsed.entries;
  } catch {
    return null;
  }
}

function writeCachedMediaToStorage(entries) {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(
      MEDIA_CACHE_STORAGE_KEY,
      JSON.stringify({ savedAt: Date.now(), entries })
    );
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

// In-memory merged media map keyed by FitJourney exercise ID
const mediaState = {
  entries: {
    ...buildCuratedBootstrapMap(),
    ...(readCachedMediaFromStorage() || {}),
  },
  hydrated: false,
  inFlightPromise: null,
};

export function getExerciseMediaMap() {
  return mediaState.entries;
}

export function mergeSupabaseExerciseMedia(rows = []) {
  if (!Array.isArray(rows) || rows.length === 0) return false;
  let changed = false;

  for (const row of rows) {
    if (!row || !row.id) continue;
    const existing = mediaState.entries[row.id] || {
      imageUrls: [],
      male_image_url: '',
      female_image_url: '',
      neutral_image_url: '',
    };

    const nextMale = isSafeMediaUrl(row.male_image_url) ? row.male_image_url.trim() : existing.male_image_url || '';
    const nextFemale = isSafeMediaUrl(row.female_image_url) ? row.female_image_url.trim() : existing.female_image_url || '';
    const nextNeutral = isSafeMediaUrl(row.neutral_image_url) ? row.neutral_image_url.trim() : existing.neutral_image_url || '';
    const rowImages = buildExerciseImageUrls(row.image_urls || []);
    const nextImages = rowImages.length > 0 ? rowImages : existing.imageUrls || [];

    if (
      nextMale !== existing.male_image_url ||
      nextFemale !== existing.female_image_url ||
      nextNeutral !== existing.neutral_image_url ||
      JSON.stringify(nextImages) !== JSON.stringify(existing.imageUrls || [])
    ) {
      mediaState.entries[row.id] = {
        ...existing,
        male_image_url: nextMale,
        female_image_url: nextFemale,
        neutral_image_url: nextNeutral,
        imageUrls: nextImages,
      };
      changed = true;
    }
  }

  return changed;
}

/**
 * Non-blocking hydrator called when FitJourney renders.
 * Fetches free-exercise-db index once (with localStorage cache) + merges Supabase
 * `exercise_library` overrides if available, then notifies `onReady` to re-render.
 */
export function hydrateFitJourneyExerciseMedia({ onReady, fetchSupabaseRows } = {}) {
  if (mediaState.hydrated) return Promise.resolve(mediaState.entries);
  if (mediaState.inFlightPromise) return mediaState.inFlightPromise;

  mediaState.inFlightPromise = (async () => {
    let shouldNotify = false;

    // 1. Fetch & cache free-exercise-db catalog index if not freshly cached
    const cached = readCachedMediaFromStorage();
    if (!cached && typeof fetch === 'function') {
      try {
        const resp = await fetch(FREE_EXERCISE_DB_INDEX_URL, { cache: 'force-cache' });
        if (resp.ok) {
          const catalog = await resp.json();
          if (Array.isArray(catalog) && catalog.length > 0) {
            const matchedEntries = {};
            for (const ex of EXERCISE_LIBRARY) {
              const matched = matchExerciseFromCatalog(ex, catalog);
              if (matched && matched.imageUrls.length > 0) {
                const existing = mediaState.entries[ex.id] || {};
                matchedEntries[ex.id] = {
                  ...existing,
                  dbId: matched.dbId,
                  imageUrls: matched.imageUrls,
                };
              }
            }
            mediaState.entries = {
              ...mediaState.entries,
              ...matchedEntries,
            };
            writeCachedMediaToStorage(matchedEntries);
            shouldNotify = true;
          }
        }
      } catch {
        // Silently retain curated CDN bootstrap URLs & SVG fallback if offline
      }
    }

    // 2. Merge Supabase exercise_library overrides (silently skipped if unconfigured/unseeded)
    if (typeof fetchSupabaseRows === 'function') {
      try {
        const rows = await fetchSupabaseRows();
        if (mergeSupabaseExerciseMedia(rows)) {
          shouldNotify = true;
        }
      } catch {
        // Silent fallback without console errors
      }
    }

    mediaState.hydrated = true;
    mediaState.inFlightPromise = null;

    if (shouldNotify && typeof onReady === 'function') {
      onReady();
    }

    return mediaState.entries;
  })();

  return mediaState.inFlightPromise;
}
