// src/services/geminiVisionScanner.js
// Accuracy-First Client Service for Gemini Vision Multi-Item Food Detection + Live Camera Capture

const MAX_IMAGE_DIMENSION = 1280;
const JPEG_QUALITY = 0.88;
const SCAN_TIMEOUT_MS = 120000; // Full 2-minute allowance for thorough vision reasoning
const DEV_MODEL_TIMEOUT_MS = 120000;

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

const STANDARD_ALLERGENS = new Set([
  'Dairy',
  'Gluten',
  'Peanuts',
  'Tree Nuts',
  'Shellfish',
  'Soy',
  'Eggs',
  'Fish',
]);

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

function normalizeAllergensClient(list) {
  if (!Array.isArray(list)) return [];
  const found = new Set();
  list.forEach((raw) => {
    const s = String(raw || '').trim().toLowerCase();
    if (!s) return;
    if (s.includes('dairy') || s.includes('milk') || s.includes('ghee') || s.includes('yogurt') || s.includes('cheese') || s.includes('butter') || s.includes('paneer')) found.add('Dairy');
    if (s.includes('gluten') || s.includes('wheat') || s.includes('flour') || s.includes('bread') || s.includes('roti') || s.includes('paratha') || s.includes('naan') || s.includes('pasta')) found.add('Gluten');
    if (s.includes('peanut')) found.add('Peanuts');
    if (s.includes('nut') && !s.includes('peanut')) found.add('Tree Nuts');
    if (s.includes('shellfish') || s.includes('shrimp') || s.includes('prawn') || s.includes('chingri') || s.includes('crab')) found.add('Shellfish');
    if (s.includes('soy')) found.add('Soy');
    if (s.includes('egg')) found.add('Eggs');
    if (s.includes('fish') || s.includes('ilish') || s.includes('rui') || s.includes('rohu') || s.includes('katla') || s.includes('salmon') || s.includes('shutki')) found.add('Fish');
    const exact = Array.from(STANDARD_ALLERGENS).find((a) => a.toLowerCase() === s);
    if (exact) found.add(exact);
  });
  return Array.from(found);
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
 * Preserves high visual detail (up to 1280px, 88% JPEG quality) for accurate dish & portion recognition
 * while staying comfortably under Vercel's 4.5MB serverless payload limit.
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

function buildDevVisionPrompt(userAllergies = [], profileContext = null) {
  const allergyText =
    Array.isArray(userAllergies) && userAllergies.length > 0
      ? userAllergies.join(', ')
      : 'None specified';

  const profileLine =
    profileContext && typeof profileContext === 'object'
      ? `Age ${profileContext.age || 29}y · ${profileContext.weightKg || 70}kg · Goal: ${profileContext.goal || 'Balanced'} · Conditions: ${(profileContext.healthConditions || []).join(', ') || 'None'} · Meal budget: ~${profileContext.slotTargetKcal || 500} kcal`
      : 'Standard adult profile';

  return `You are NutriSense Vision AI, a clinical-grade nutritionist specializing in Bangladeshi, South Asian, and global cuisines. Take your time and prioritize accuracy over speed.

USER ALLERGIES TO WATCH FOR: ${allergyText}
USER PROFILE FOR PERSONALIZED NOTE ONLY: ${profileLine}

STEP-BY-STEP ANALYSIS PROTOCOL:
1. FULL PLATE INVENTORY: Carefully inspect every region of the photo (main plate, small bowls, side dishes, salads, sauces, chutneys, bhorta, lemon wedges, drinks). List EVERY distinct edible food item or beverage separately. Never merge distinct dishes into one generic label. If no food/drink exists, set "isFood": false and "items": [].
2. PRECISE DISH IDENTIFICATION:
   - For Bangladeshi/South Asian dishes, examine grain type, spice/oil color, cut of meat/fish, and garnishes carefully (e.g., distinguish Kacchi Biryani vs Beef Tehari vs Morog Polao; Ilish vs Rui/Katla; Masoor Dal vs Mug Dal; Bhuna Khichuri vs Plain Rice; Aloo/Begun/Shutki Bhorta).
   - Include both English and Bengali script for Bangladeshi/South Asian items (e.g., "Steamed White Rice (সাদা ভাত)", "Rui Fish Curry (রুই মাছের ঝোল)", "Bhuna Khichuri (ভুনা খিচুড়ি)", "Aloo Bhorta (আলু ভর্তা)"). Use clear English names for global dishes.
   - Be honest with "confidence" (40-99): if two dishes look very similar visually (e.g. beef vs mutton curry), report 65-80 instead of exaggerating.
3. REALISTIC PORTION & COOKED WEIGHT:
   - Estimate cooked weight in grams ("estimatedWeightG") using visual scale cues (plate diameter ~25cm, cutlery, bowl depth, visible piece count).
   - Account for realistic cooking oil, ghee, butter, or thick gravy visible in the dish.
4. MATHEMATICAL MACRO CONSISTENCY:
   - Calculate realistic proteinG, carbsG, fatG, fiberG, sodiumMg, and ironMg for the exact estimatedWeightG.
   - Verify that "calories" closely matches (proteinG * 4) + (carbsG * 4) + (fatG * 9) within +-10%.
5. ALLERGENS & BOUNDING BOXES:
   - For "allergens", use ONLY values from: ["Dairy", "Gluten", "Peanuts", "Tree Nuts", "Shellfish", "Soy", "Eggs", "Fish"].
   - Provide tight "box_2d" coordinates as [ymin, xmin, ymax, xmax] normalized on a 0-1000 integer scale around each specific food item.

Return ONLY valid JSON matching this exact schema (no markdown fences, no extra text):

{
  "isFood": true,
  "mealSummaryName": "Concise combined meal title",
  "suggestedMealType": "Breakfast" | "Lunch" | "Snack" | "Dinner",
  "cuisineType": "Bangladeshi" | "South Asian" | "Global" | "Mixed",
  "containerLabel": "e.g. Ceramic Plate, Thali, Bowl, Street Box",
  "nutritionNote": "1 short practical nutrition observation about this meal's balance",
  "items": [
    {
      "name": "Dish Name",
      "portion": "e.g. 1.5 cups (240g) or 2 pieces",
      "estimatedWeightG": 240,
      "calories": 312,
      "proteinG": 6,
      "carbsG": 68,
      "fatG": 1,
      "fiberG": 1,
      "sodiumMg": 15,
      "ironMg": 0.8,
      "confidence": 92,
      "allergens": [],
      "ingredients": ["ingredient 1", "ingredient 2"],
      "box_2d": [100, 100, 500, 500]
    }
  ]
}`;
}

async function discoverDevActiveModels(devApiKey) {
  try {
    const res = await fetchWithTimeout(
      `${GEMINI_API_MODELS_BASE}?key=${encodeURIComponent(devApiKey)}`,
      { method: 'GET' },
      10000
    );
    if (!res.ok) return [];
    const data = await res.json();
    const models = Array.isArray(data?.models) ? data.models : [];

    return models
      .filter((m) => {
        const methods = m.supportedGenerationMethods || [];
        const name = String(m.name || '').toLowerCase();
        return (
          methods.includes('generateContent') &&
          name.includes('gemini') &&
          !name.includes('embedding') &&
          !name.includes('imagen') &&
          !name.includes('image') &&
          !name.includes('audio') &&
          !name.includes('tts') &&
          !name.includes('robotics')
        );
      })
      .map((m) => String(m.name).replace(/^models\//, ''))
      .sort((a, b) => {
        const score = (id) => {
          let s = 0;
          if (id.includes('3.5')) s += 40;
          else if (id.includes('3.0') || id.includes('3-')) s += 30;
          if (id.includes('flash')) s += 20;
          if (id.includes('pro')) s += 10;
          if (id.includes('lite')) s += 5;
          return s;
        };
        return score(b) - score(a);
      });
  } catch {
    return [];
  }
}

async function callDevGeminiVisionDirect(base64, mimeType, userAllergies = [], profileContext = null) {
  const devApiKey = cleanEnv(import.meta.env?.VITE_GEMINI_API_KEY);
  if (!devApiKey) return null;

  const preferredModel = cleanEnv(import.meta.env?.VITE_GEMINI_VISION_MODEL) || 'gemini-3.5-flash-lite';
  const initialModels = Array.from(
    new Set([preferredModel, 'gemini-3.5-flash-lite', 'gemini-3.5-flash', 'gemini-flash-latest'])
  );
  const prompt = buildDevVisionPrompt(userAllergies, profileContext);

  let lastError = 'Vision analysis timed out after 2 minutes. Please try again.';
  const tried = new Set();

  const tryModelsList = async (modelList) => {
    for (const model of modelList) {
      if (tried.has(model)) continue;
      tried.add(model);

      const endpoint = `${GEMINI_API_MODELS_BASE}/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(devApiKey)}`;
      const generationConfig = {
        temperature: 0.1,
        responseMimeType: 'application/json',
      };

      let res;
      try {
        res = await fetchWithTimeout(
          endpoint,
          {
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
              generationConfig,
            }),
          },
          DEV_MODEL_TIMEOUT_MS
        );
      } catch (err) {
        lastError =
          err?.name === 'AbortError'
            ? 'Vision analysis timed out after 2 minutes. Please try again.'
            : redactSecrets(err?.message || 'Network error');
        continue;
      }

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
          confidence: Math.max(40, Math.min(99, Math.round(Number(item.confidence) || 85))),
          allergens: normalizeAllergensClient(item.allergens),
          ingredients: Array.isArray(item.ingredients) ? item.ingredients : [],
          box: normalizeBoxClient(item.box_2d, idx),
          selected: true,
          portionMultiplier: 1,
        })),
        modelUsed: `${model} (dev)`,
      });
    }
    return null;
  };

  const primaryHit = await tryModelsList(initialModels);
  if (primaryHit) return primaryHit;

  const discovered = await discoverDevActiveModels(devApiKey);
  const discoveredHit = await tryModelsList(discovered.slice(0, 4));
  if (discoveredHit) return discoveredHit;

  throw new Error(lastError);
}

/**
 * Analyzes a food photo with Gemini Vision via /api/scan (with local DEV fallback).
 */
export async function analyzeFoodWithGeminiVision(
  imageSrc,
  { userAllergies = [], profileContext = null } = {}
) {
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
        profileContext,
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
        ? 'Vision analysis timed out after 2 minutes. Please try again.'
        : redactSecrets(err?.message || 'Unable to reach /api/scan');
  }

  // 2. Local Vite dev fallback (only active when running `npm run dev` with VITE_GEMINI_API_KEY)
  if (import.meta.env?.DEV && cleanEnv(import.meta.env?.VITE_GEMINI_API_KEY)) {
    const devResult = await callDevGeminiVisionDirect(
      compressed.base64,
      compressed.mimeType,
      userAllergies,
      profileContext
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
    const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
    closeModal();
    onCapture?.(dataUrl, `camera-meal-${Date.now()}.jpg`);
  });

  startCamera();
}
