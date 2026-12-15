/**
 * NutriSense Profile Avatar Helpers
 * - Strict file validation (JPEG, PNG, WebP up to 5MB)
 * - Client-side center-cropped 256x256 square canvas resize & compression
 * - Strict URL safety validation (HTTPS or safe raster base64 Data URLs only)
 * - Reusable cross-app avatar renderer with graceful fallback to initials or silhouette
 */

export const MAX_AVATAR_FILE_BYTES = 5 * 1024 * 1024; // 5 MB raw upload cap
export const MAX_AVATAR_DATA_URL_BYTES = 50 * 1024; // 50 KB cap for Data URL fallback
export const ALLOWED_AVATAR_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

const SAFE_RASTER_DATA_URL_RE = /^data:image\/(webp|jpeg|jpg|png);base64,[A-Za-z0-9+/=]+$/;

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Validates that an avatar URL is safe to render inside <img src="...">.
 * Permits only HTTPS URLs or strict raster (webp/jpeg/png) base64 Data URLs.
 * Rejects javascript:, data:text/html, data:image/svg+xml, and malformed inputs.
 */
export function isSafeAvatarUrl(url) {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;

  if (trimmed.startsWith('data:')) {
    if (trimmed.length > 120_000) return false;
    return SAFE_RASTER_DATA_URL_RE.test(trimmed);
  }

  if (trimmed.length > 2048) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Validates a user-selected File object before reading or canvas processing.
 */
export function validateAvatarFile(file) {
  if (!file || typeof file !== 'object') {
    return { valid: false, error: 'Please choose an image file to upload.' };
  }
  const mime = String(file.type || '').toLowerCase();
  if (!ALLOWED_AVATAR_MIME_TYPES.includes(mime)) {
    return {
      valid: false,
      error: 'Unsupported image format. Please choose a JPEG, PNG, or WebP photo.',
    };
  }
  const size = Number(file.size);
  if (!Number.isFinite(size) || size <= 0) {
    return { valid: false, error: 'Selected image file appears to be empty.' };
  }
  if (size > MAX_AVATAR_FILE_BYTES) {
    return {
      valid: false,
      error: 'Image is too large. Please upload a photo smaller than 5 MB.',
    };
  }
  return { valid: true, error: '' };
}

function dataUrlToBlob(dataUrl, mimeType) {
  const parts = dataUrl.split(',');
  const binary = atob(parts[1] || '');
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

function loadImageFromFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read the selected image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () =>
        reject(new Error('The selected file could not be decoded as a valid image.'));
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

function encodeSquareCanvas(img, dimension, preferredMime, quality) {
  const canvas = document.createElement('canvas');
  canvas.width = dimension;
  canvas.height = dimension;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Image processing is not supported in this browser.');
  }

  // Center-crop source image to 1:1 square before scaling
  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;
  const side = Math.min(srcW, srcH);
  const sx = Math.max(0, Math.floor((srcW - side) / 2));
  const sy = Math.max(0, Math.floor((srcH - side) / 2));

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.clearRect(0, 0, dimension, dimension);
  ctx.drawImage(img, sx, sy, side, side, 0, 0, dimension, dimension);

  let dataUrl = canvas.toDataURL(preferredMime, quality);
  let mimeType = preferredMime;
  // Some browsers fall back to PNG if WebP encoding isn't supported; prefer JPEG over bulky PNG
  if (preferredMime === 'image/webp' && !dataUrl.startsWith('data:image/webp')) {
    mimeType = 'image/jpeg';
    dataUrl = canvas.toDataURL('image/jpeg', quality);
  }
  return { dataUrl, mimeType };
}

/**
 * Center-crops and resizes a validated image File to a crisp 256x256 square.
 * Automatically steps down quality/size if needed so the Data URL fallback stays <= 50 KB.
 */
export async function processAvatarFileToSquare(
  file,
  { size = 256, maxDataUrlBytes = MAX_AVATAR_DATA_URL_BYTES } = {}
) {
  const check = validateAvatarFile(file);
  if (!check.valid) {
    throw new Error(check.error);
  }

  const img = await loadImageFromFile(file);
  const dimensions = [size, Math.min(192, size), Math.min(160, size)];
  const qualities = [0.84, 0.72, 0.6, 0.48, 0.36];

  let result = null;
  for (const dim of dimensions) {
    for (const q of qualities) {
      result = encodeSquareCanvas(img, dim, 'image/webp', q);
      if (result.dataUrl.length <= maxDataUrlBytes) {
        break;
      }
    }
    if (result && result.dataUrl.length <= maxDataUrlBytes) {
      break;
    }
  }

  if (!result || !isSafeAvatarUrl(result.dataUrl)) {
    throw new Error('Could not process image. Please try another photo.');
  }

  const extension = result.mimeType === 'image/webp' ? 'webp' : 'jpg';
  const blob = dataUrlToBlob(result.dataUrl, result.mimeType);

  return {
    blob,
    dataUrl: result.dataUrl,
    mimeType: result.mimeType,
    extension,
  };
}

/**
 * Reusable cross-app user avatar HTML renderer.
 * Renders the user's uploaded photo with `object-cover` and automatic fallback
 * to either a provided `fallbackImageUrl` (e.g. FitJourney athlete badge) or `avatarInitials`.
 */
export function renderUserAvatar(profile = {}, options = {}) {
  const {
    sizeClass = 'w-10 h-10',
    roundedClass = 'rounded-full',
    textClass = 'text-xs font-bold',
    bgClass = 'bg-[#B8F527] text-zinc-950',
    borderClass = '',
    fallbackImageUrl = '',
    alt = '',
    extraClass = '',
    dataAttr = '',
  } = options;

  const avatarUrl = isSafeAvatarUrl(profile?.avatarUrl) ? profile.avatarUrl.trim() : '';
  const initials = escapeHtml(profile?.avatarInitials || 'NS');
  const altText = escapeHtml(alt || `${profile?.name || 'User'} profile photo`);
  const safeFallbackImg =
    typeof fallbackImageUrl === 'string' && fallbackImageUrl.trim() ? fallbackImageUrl.trim() : '';

  let innerHtml = '';

  if (avatarUrl) {
    const fallbackNode = safeFallbackImg
      ? `<span class="hidden w-full h-full items-center justify-center"><img src="${escapeHtml(safeFallbackImg)}" alt="${altText}" class="w-full h-full object-cover" /></span>`
      : `<span class="hidden w-full h-full items-center justify-center ${textClass}">${initials}</span>`;

    innerHtml = `<img src="${escapeHtml(avatarUrl)}" alt="${altText}" data-user-avatar-img class="w-full h-full object-cover" decoding="async" onerror="this.classList.add('hidden');if(this.nextElementSibling){this.nextElementSibling.classList.remove('hidden');this.nextElementSibling.classList.add('flex');}" />${fallbackNode}`;
  } else if (safeFallbackImg) {
    innerHtml = `<img src="${escapeHtml(safeFallbackImg)}" alt="${altText}" class="w-full h-full object-cover" />`;
  } else {
    innerHtml = `<span class="w-full h-full flex items-center justify-center ${textClass}">${initials}</span>`;
  }

  return `<span class="relative inline-flex items-center justify-center overflow-hidden shrink-0 ${sizeClass} ${roundedClass} ${bgClass} ${borderClass} ${extraClass}" ${dataAttr}>${innerHtml}</span>`;
}
