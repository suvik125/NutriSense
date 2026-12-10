// src/services/geminiVisionScanner.js
// Client service for Gemini Vision Multi-Item Food Detection + Live Camera Capture

const MAX_IMAGE_DIMENSION = 1024;
const JPEG_QUALITY = 0.82;
const SCAN_TIMEOUT_MS = 35000;

const GEMINI_API_MODELS_BASE = [
  'https:',
  '',
  'generativelanguage.googleapis.com',
  'v1beta',
  'models',
].join('/');

export const BOX_PALETTE = [
  '#B8F527', // Neon Lime
  '#38BDF8', // Sky Blue
  '#F59E0B', // Amber
  '#34D399', // Emerald
  '#F472B6', // Pink
  '#A78BFA', // Violet
];

function cleanEnv(val) {
  return String(val || '')
    .trim()
    .replace(/^['"]+|['"]+$/g, '')
    .trim();
}

function redactSecrets(text) {
  return String(text || '')
    .replace(/key=[^&\s"']+/gi, 'key=REDACTED')
    .replace(/AIza[0-9A-Za-z\-_]{10,}/g, 'AIza***')
    .replace(/AQ\.[0-9A-Za-z\-_.]{10,}/g, 'AQ.***');
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not decode selected image.'));
    img.src = src;
  });
}

/**
 * Resizes and compresses any image (uploaded file, preset, or camera capture) to JPEG <= 1024px
 * so it stays fast and well under Vercel's 4.5MB serverless request limit.
 */
export async function compressImageForVision(imageSrc) {
  const img = await loadImage(imageSrc);
  const scale = Math.min(1, MAX_IMAGE_DIMENSION / Math.max(img.width, img.height));
  const width = Math.max(1, Math.round(img.width * scale));
  const height = Math.max(1, Math.round(img.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0, width, height);

  const dataUrl = canvas.toDataURL('image/jpeg', JPEG_QUALITY);
  const base64 = dataUrl.split(',')[1] || '';

  return {
    dataUrl,
    base64,
    mimeType: 'image/jpeg',
    width,
    height,
  };
}

async function fetchWithTimeout(url, options, timeoutMs = SCAN_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    clearTimeout(timer);
    return res;
  } catch (err) {
    clearTimeout(timer);
    throw err;
  }
}

function extractJsonLoose(rawText) {
  const cleaned = String(rawText || '')
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

function normalizeBoxClient(box2d, idx = 0) {
  if (Array.isArray(box2d) && box2d.length === 4 && box2d.every((n) => Number.isFinite(Number(n)))) {
    const nums = box2d.map(Number);
    const divisor = Math.max(...nums) > 1.5 ? 1000 : 1;
    let y1 = Math.max(0.02, Math.min(0.92, nums[0] / divisor));
    let x1 = Math.max(0.02, Math.min(0.92, nums[1] / divisor));
    let y2 = Math.max(y1 + 0.06, Math.min(0.98, nums[2] / divisor));
    let x2 = Math.max(x1 + 0.06, Math.min(0.98, nums[3] / divisor));
    return { x1, y1, x2, y2 };
  }
  const offset = (idx % 4) * 0.06;
  return {
    x1: Math.min(0.7, 0.1 + offset),
    y1: Math.min(0.7, 0.12 + offset),
    x2: Math.min(0.94, 0.86 - offset / 2),
    y2: Math.min(0.92, 0.84 - offset / 2),
  };
}

function attachBoxColors(payload) {
  const items = (payload.items || []).map((item, idx) => ({
    ...item,
    uid: item.uid || `vision-item-${idx}-${Date.now()}`,
    selected: item.selected !== false,
    portionMultiplier: Number(item.portionMultiplier) || 1,
    color: item.color || BOX_PALETTE[idx % BOX_PALETTE.length],
    box: item.box || normalizeBoxClient(item.box_2d, idx),
  }));

  return {
    ...payload,
    items,
  };
}

async function callDevGeminiVisionDirect(base64, mimeType, userAllergies = []) {
  const devApiKey = cleanEnv(import.meta.env?.VITE_GEMINI_API_KEY);
  if (!devApiKey) return null;

  const preferredModel = cleanEnv(import.meta.env?.VITE_GEMINI_VISION_MODEL) || 'gemini-2.5-flash';
  const models = Array.from(new Set([preferredModel, 'gemini-2.5-flash', 'gemini-2.5-flash-lite']));
  const allergyText = userAllergies.length ? userAllergies.join(', ') : 'None';

  const prompt = `You are NutriSense Vision AI (Bangladeshi, South Asian & global nutrition expert).
Detect EVERY distinct food item/drink visible in the photo (including multi-item plates).
User allergies: ${allergyText}.
Return ONLY valid JSON:
{"isFood":true,"mealSummaryName":"string","suggestedMealType":"Breakfast|Lunch|Snack|Dinner","cuisineType":"Bangladeshi|South Asian|Global|Mixed","containerLabel":"Plate / Bowl","nutritionNote":"1 short tip","items":[{"name":"English (বাংলা নাম if Bangladeshi)","portion":"1 cup (200g)","estimatedWeightG":200,"calories":250,"proteinG":10,"carbsG":35,"fatG":8,"fiberG":3,"sodiumMg":300,"ironMg":1.5,"confidence":90,"allergens":[],"ingredients":["..."],"box_2d":[100,100,500,500]}]}`;

  let lastError = 'Gemini Vision dev request failed.';

  for (const model of models) {
    const endpoint = `${GEMINI_API_MODELS_BASE}/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(devApiKey)}`;

    const res = await fetchWithTimeout(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [
          {
            role: 'user',
            parts: [
              { text: prompt },
              { inlineData: { mimeType, data: base64 } },
            ],
          },
        ],
        generationConfig: {
          temperature: 0.2,
          responseMimeType: 'application/json',
        },
      }),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      lastError = `Gemini API error (${res.status}): ${redactSecrets(errText).slice(0, 180)}`;
      if (res.status === 401 || res.status === 403) {
        throw new Error(lastError);
      }
      continue;
    }

    const data = await res.json();
    const parts = data?.candidates?.[0]?.content?.parts || [];
    const rawText = parts
      .filter((p) => !p?.thought && typeof p?.text === 'string')
      .map((p) => p.text)
      .join('\n')
      .trim();

    const parsed = extractJsonLoose(rawText);
    if (!parsed) {
      lastError = 'Invalid JSON from Gemini Vision';
      continue;
    }

    return attachBoxColors({
      isFood: parsed.isFood !== false && Array.isArray(parsed.items) && parsed.items.length > 0,
      mealSummaryName: parsed.mealSummaryName || parsed.items?.[0]?.name || 'Analyzed Meal',
      suggestedMealType: parsed.suggestedMealType || 'Lunch',
      cuisineType: parsed.cuisineType || 'Mixed',
      containerLabel: parsed.containerLabel || 'Plate / Bowl',
      nutritionNote: parsed.nutritionNote || '',
      items: (parsed.items || []).map((item, idx) => ({
        uid: `vision-item-${idx}-${Date.now()}`,
        name: String(item.name || 'Food Item').trim(),
        portion: String(item.portion || '1 serving').trim(),
        estimatedWeightG: Math.max(5, Math.round(Number(item.estimatedWeightG) || 150)),
        calories: Math.max(0, Math.round(Number(item.calories) || 0)),
        proteinG: Math.max(0, Math.round(Number(item.proteinG) || 0)),
        carbsG: Math.max(0, Math.round(Number(item.carbsG) || 0)),
        fatG: Math.max(0, Math.round(Number(item.fatG) || 0)),
        fiberG: Math.max(0, Math.round(Number(item.fiberG) || 0)),
        sodiumMg: Math.max(0, Math.round(Number(item.sodiumMg) || 0)),
        ironMg: Math.max(0, Math.round((Number(item.ironMg) || 0) * 10) / 10),
        confidence: Math.max(40, Math.min(99, Math.round(Number(item.confidence) || 88))),
        allergens: Array.isArray(item.allergens) ? item.allergens : [],
        ingredients: Array.isArray(item.ingredients) ? item.ingredients : [],
        box: normalizeBoxClient(item.box_2d, idx),
        selected: true,
        portionMultiplier: 1,
      })),
      modelUsed: `${model} (dev)`,
    });
  }

  throw new Error(lastError);
}

/**
 * Analyzes a food photo with Gemini Vision via /api/scan (with local DEV fallback).
 */
export async function analyzeFoodWithGeminiVision(imageSrc, { userAllergies = [] } = {}) {
  const compressed = await compressImageForVision(imageSrc);

  // 1. Primary path: Vercel Serverless Proxy (/api/scan)
  let serverErrMsg = '';
  try {
    const res = await fetchWithTimeout('/api/scan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        imageBase64: compressed.base64,
        mimeType: compressed.mimeType,
        userAllergies,
      }),
    });

    const contentType = res.headers.get('content-type') || '';
    if (res.ok && contentType.includes('application/json')) {
      const data = await res.json();
      return {
        ...attachBoxColors(data),
        compressedDataUrl: compressed.dataUrl,
      };
    }

    if (contentType.includes('application/json')) {
      const errData = await res.json().catch(() => ({}));
      serverErrMsg = errData.error || `Server returned ${res.status}`;
    } else {
      serverErrMsg = `Scan API unavailable (${res.status})`;
    }
  } catch (err) {
    serverErrMsg =
      err?.name === 'AbortError'
        ? 'Vision analysis timed out. Please try again.'
        : redactSecrets(err?.message || 'Unable to reach /api/scan');
  }

  // 2. Local Vite dev fallback (only active when running `npm run dev` with VITE_GEMINI_API_KEY)
  if (import.meta.env?.DEV && cleanEnv(import.meta.env?.VITE_GEMINI_API_KEY)) {
    const devResult = await callDevGeminiVisionDirect(
      compressed.base64,
      compressed.mimeType,
      userAllergies
    );
    if (devResult) {
      return {
        ...devResult,
        compressedDataUrl: compressed.dataUrl,
      };
    }
  }

  throw new Error(serverErrMsg || 'Gemini Vision analysis failed. Check GEMINI_API_KEY configuration.');
}

/**
 * Opens an isolated Live Camera modal directly on document.body so full-app re-renders
 * never interrupt the live video stream. Falls back cleanly via onFallbackFileCamera if unavailable.
 */
export function openCameraCaptureModal({ onCapture, onFallbackFileCamera, onError }) {
  if (typeof window === 'undefined' || !navigator?.mediaDevices?.getUserMedia) {
    onFallbackFileCamera?.();
    return;
  }

  const existing = document.getElementById('nutrisense-camera-modal');
  if (existing) existing.remove();

  let activeStream = null;
  let facingMode = 'environment';

  const overlay = document.createElement('div');
  overlay.id = 'nutrisense-camera-modal';
  overlay.className =
    'fixed inset-0 z-[100] bg-black/90 backdrop-blur-md flex items-center justify-center p-4';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', 'Take Food Photo');

  overlay.innerHTML = `
    <div class="w-full max-w-xl rounded-3xl bg-[#111317] border border-[#272B35] overflow-hidden shadow-2xl flex flex-col">
      <div class="px-5 py-3.5 border-b border-[#23262E] flex items-center justify-between gap-3">
        <div>
          <h3 class="font-display text-base font-bold text-white">Take Food Photo</h3>
          <p class="text-[11px] text-zinc-400">Frame your full plate clearly for multi-item Gemini Vision detection</p>
        </div>
        <button
          type="button"
          data-cam-close
          aria-label="Close camera"
          class="w-9 h-9 rounded-full bg-[#1E2128] text-zinc-300 hover:text-white flex items-center justify-center text-sm font-bold"
        >✕</button>
      </div>

      <div class="relative aspect-[4/3] bg-black flex items-center justify-center overflow-hidden">
        <video
          id="nutrisense-camera-video"
          autoplay
          playsinline
          muted
          class="w-full h-full object-cover"
        ></video>
        <div id="nutrisense-camera-status" class="absolute inset-0 flex items-center justify-center bg-black/70 text-xs text-zinc-300 px-4 text-center">
          Starting camera...
        </div>
        <div class="absolute inset-5 pointer-events-none">
          <span class="absolute top-0 left-0 w-7 h-7 border-t-[3px] border-l-[3px] border-[#B8F527] rounded-tl-lg"></span>
          <span class="absolute top-0 right-0 w-7 h-7 border-t-[3px] border-r-[3px] border-[#B8F527] rounded-tr-lg"></span>
          <span class="absolute bottom-0 left-0 w-7 h-7 border-b-[3px] border-l-[3px] border-[#B8F527] rounded-bl-lg"></span>
          <span class="absolute bottom-0 right-0 w-7 h-7 border-b-[3px] border-r-[3px] border-[#B8F527] rounded-br-lg"></span>
        </div>
      </div>

      <div class="px-5 py-4 bg-[#14171D] flex items-center justify-between gap-3">
        <button
          type="button"
          data-cam-flip
          class="px-4 py-2.5 rounded-full border border-[#2F3440] text-xs font-semibold text-zinc-200 hover:border-[#B8F527] transition-colors"
        >Flip Camera</button>

        <button
          type="button"
          data-cam-shutter
          disabled
          class="px-7 py-3 rounded-full bg-[#B8F527] hover:bg-[#A8E51B] disabled:opacity-40 text-zinc-950 text-xs font-bold shadow-lg transition-transform active:scale-95"
        >Capture &amp; Analyze</button>

        <button
          type="button"
          data-cam-close
          class="px-4 py-2.5 rounded-full text-xs font-semibold text-zinc-400 hover:text-white transition-colors"
        >Cancel</button>
      </div>
    </div>
  `;

  document.body.appendChild(overlay);

  const videoEl = overlay.querySelector('#nutrisense-camera-video');
  const statusEl = overlay.querySelector('#nutrisense-camera-status');
  const shutterBtn = overlay.querySelector('[data-cam-shutter]');

  const stopStream = () => {
    if (activeStream) {
      activeStream.getTracks().forEach((track) => track.stop());
      activeStream = null;
    }
  };

  const closeModal = () => {
    stopStream();
    window.removeEventListener('keydown', onKeyDown);
    overlay.remove();
  };

  const onKeyDown = (e) => {
    if (e.key === 'Escape') closeModal();
  };
  window.addEventListener('keydown', onKeyDown);

  const startCamera = async () => {
    stopStream();
    if (statusEl) {
      statusEl.classList.remove('hidden');
      statusEl.textContent = 'Starting camera...';
    }
    if (shutterBtn) shutterBtn.disabled = true;

    try {
      activeStream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: facingMode },
          width: { ideal: 1280 },
          height: { ideal: 960 },
        },
        audio: false,
      });
      videoEl.srcObject = activeStream;
      await videoEl.play();
      if (statusEl) statusEl.classList.add('hidden');
      if (shutterBtn) shutterBtn.disabled = false;
    } catch (err) {
      closeModal();
      if (onFallbackFileCamera) {
        onFallbackFileCamera();
      } else {
        onError?.(err?.message || 'Camera permission denied or unavailable.');
      }
    }
  };

  overlay.querySelectorAll('[data-cam-close]').forEach((btn) =>
    btn.addEventListener('click', closeModal)
  );
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) closeModal();
  });

  overlay.querySelector('[data-cam-flip]')?.addEventListener('click', () => {
    facingMode = facingMode === 'environment' ? 'user' : 'environment';
    startCamera();
  });

  shutterBtn?.addEventListener('click', () => {
    if (!videoEl || !videoEl.videoWidth) return;
    const canvas = document.createElement('canvas');
    canvas.width = videoEl.videoWidth;
    canvas.height = videoEl.videoHeight;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.88);
    closeModal();
    onCapture?.(dataUrl, `camera-meal-${Date.now()}.jpg`);
  });

  startCamera();
}
