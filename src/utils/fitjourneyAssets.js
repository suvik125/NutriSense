/**
 * FitJourney Gender-Based Visual Asset Manager & Exercise Media Resolver
 * Reads existing NutriSense user profile gender and strictly isolates
 * Male, Female, and Neutral visual assets. Never cross-falls back Male <-> Female.
 */

export function resolveFitJourneyGenderVariant(gender) {
  const normalized = String(gender || '').trim().toLowerCase();
  if (normalized === 'male' || normalized === 'm' || normalized === 'man') {
    return 'male';
  }
  if (normalized === 'female' || normalized === 'f' || normalized === 'woman') {
    return 'female';
  }
  return 'neutral';
}

/**
 * Validates that a media URL is either an explicit HTTPS URL or an internal local asset path.
 * Blocks unsafe schemes (javascript:, data:, vbscript:, etc.).
 */
export function isSafeMediaUrl(url) {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/assets/')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function getFitJourneyAssets(gender) {
  const variant = resolveFitJourneyGenderVariant(gender);
  const base = `/assets/fitjourney/${variant}`;
  return {
    variant,
    genderLabel:
      variant === 'male'
        ? 'Male Athlete View'
        : variant === 'female'
          ? 'Female Athlete View'
          : 'Neutral Athlete View',
    heroImage: `${base}/hero.svg`,
    avatarImage: `${base}/avatar.svg`,
    workoutVisuals: {
      strength: `${base}/workout-strength.svg`,
      cardio: `${base}/workout-cardio.svg`,
      mobility: `${base}/workout-mobility.svg`,
      core: `${base}/workout-core.svg`,
    },
    getExerciseVisual(visualKey = 'strength') {
      const safeKey = ['strength', 'cardio', 'mobility', 'core'].includes(visualKey)
        ? visualKey
        : 'strength';
      return `${base}/workout-${safeKey}.svg`;
    },
  };
}

function pickStrictGenderOverride(record, variant) {
  if (!record || typeof record !== 'object') return '';
  if (variant === 'female') {
    const candidate = record.female_image_url || record.femaleImageUrl || '';
    return isSafeMediaUrl(candidate) ? candidate.trim() : '';
  }
  if (variant === 'male') {
    const candidate = record.male_image_url || record.maleImageUrl || '';
    return isSafeMediaUrl(candidate) ? candidate.trim() : '';
  }
  const candidate = record.neutral_image_url || record.neutralImageUrl || '';
  return isSafeMediaUrl(candidate) ? candidate.trim() : '';
}

function pickImportedImageUrls(record) {
  if (!record || typeof record !== 'object') return [];
  const raw = Array.isArray(record.imageUrls)
    ? record.imageUrls
    : Array.isArray(record.image_urls)
      ? record.image_urls
      : [];
  return raw.filter((u) => isSafeMediaUrl(u)).map((u) => u.trim());
}

/**
 * Resolves exercise photographs with strict gender isolation and graceful SVG fallback:
 *   Priority 1: Gender-specific custom URL from Supabase `exercise_library`
 *               (female_image_url for female, male_image_url for male, neutral_image_url for neutral).
 *   Priority 2: Matched real human exercise photographs (0.jpg & 1.jpg) imported from free-exercise-db.
 *   Priority 3: Gender-matched local SVG asset (also returned as fallbackUrl for onerror).
 */
export function resolveExerciseMedia(exercise, genderVariant, importedMediaMap = {}) {
  const variant = resolveFitJourneyGenderVariant(genderVariant);
  const assets = getFitJourneyAssets(variant);
  const fallbackUrl = assets.getExerciseVisual(exercise?.visualKey || 'strength');

  const exerciseId = exercise?.exerciseId || exercise?.id || '';
  const importedRecord = exerciseId && importedMediaMap ? importedMediaMap[exerciseId] : null;

  // Priority 1: Strictly gender-isolated Supabase custom URL override
  const genderOverrideUrl =
    pickStrictGenderOverride(importedRecord, variant) ||
    pickStrictGenderOverride(exercise, variant);

  if (genderOverrideUrl) {
    return {
      primaryUrl: genderOverrideUrl,
      secondaryUrl: null,
      fallbackUrl,
      hasSecondaryPosition: false,
      genderVariant: variant,
    };
  }

  // Priority 2: Matched real human exercise photographs (start 0.jpg & finish 1.jpg)
  const importedUrls = pickImportedImageUrls(importedRecord);
  const exerciseUrls = pickImportedImageUrls(exercise);
  const resolvedUrls = importedUrls.length > 0 ? importedUrls : exerciseUrls;

  if (resolvedUrls.length > 0) {
    const primaryUrl = resolvedUrls[0];
    const secondaryUrl = resolvedUrls.length > 1 && resolvedUrls[1] !== primaryUrl ? resolvedUrls[1] : null;
    return {
      primaryUrl,
      secondaryUrl,
      fallbackUrl,
      hasSecondaryPosition: Boolean(secondaryUrl),
      genderVariant: variant,
    };
  }

  // Priority 3: Gender-matched local SVG fallback
  return {
    primaryUrl: fallbackUrl,
    secondaryUrl: null,
    fallbackUrl,
    hasSecondaryPosition: false,
    genderVariant: variant,
  };
}
