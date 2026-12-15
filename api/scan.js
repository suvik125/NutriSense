// api/scan.js
// Accuracy-First Vercel Serverless Proxy for Gemini Vision Multi-Item Food Analyzer
// Defaults to gemini-3.5-flash-lite with automatic active-model discovery fallback.

const GEMINI_API_MODELS_BASE = [
  'https:',
  '',
  'generativelanguage.googleapis.com',
  'v1beta',
  'models',
].join('/');

const VERTEX_EXPRESS_MODELS_BASE = [
  'https:',
  '',
  'aiplatform.googleapis.com',
  'v1',
  'publishers',
  'google',
  'models',
].join('/');

// 55s per attempt keeps us safely inside Vercel Hobby's 60s maxDuration limit
const MODEL_ATTEMPT_TIMEOUT_MS = 55000;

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

function extractErrorDetail(rawText) {
  const safe = redactSecrets(rawText);
  try {
    const obj = JSON.parse(safe);
    if (obj?.error?.message) return String(obj.error.message).slice(0, 220);
  } catch {
    // plain text fallback
  }
  return safe.replace(/\s+/g, ' ').trim().slice(0, 220);
}

async function fetchWithTimeout(url, options, timeoutMs = MODEL_ATTEMPT_TIMEOUT_MS) {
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

function extractJsonPayload(rawText) {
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

function normalizeAllergens(list) {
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

function normalizeBox(box2d, idx = 0) {
  if (Array.isArray(box2d) && box2d.length === 4 && box2d.every((n) => Number.isFinite(Number(n)))) {
    const nums = box2d.map(Number);
    const maxVal = Math.max(...nums);
    const divisor = maxVal > 1.5 ? 1000 : 1;
    let y1 = nums[0] / divisor;
    let x1 = nums[1] / divisor;
    let y2 = nums[2] / divisor;
    let x2 = nums[3] / divisor;

    x1 = Math.max(0.02, Math.min(0.92, x1));
    y1 = Math.max(0.02, Math.min(0.92, y1));
    x2 = Math.max(x1 + 0.06, Math.min(0.98, x2));
    y2 = Math.max(y1 + 0.06, Math.min(0.98, y2));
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

function sanitizeVisionPayload(parsed, model) {
  if (!parsed || typeof parsed !== 'object') return null;

  const isFood = parsed.isFood !== false;
  const rawItems = Array.isArray(parsed.items) ? parsed.items : [];
  const validMealTypes = new Set(['Breakfast', 'Lunch', 'Snack', 'Dinner']);
  const suggestedMealType = validMealTypes.has(parsed.suggestedMealType)
    ? parsed.suggestedMealType
    : 'Lunch';

  const items = rawItems
    .filter((item) => item && typeof item === 'object' && String(item.name || '').trim())
    .slice(0, 14)
    .map((item, idx) => {
      const confidence = Math.max(40, Math.min(99, Math.round(Number(item.confidence) || 85)));
      return {
        uid: `vision-item-${idx}-${Date.now()}`,
        name: String(item.name).trim(),
        portion: String(item.portion || '1 serving').trim(),
        estimatedWeightG: Math.max(5, Math.round(Number(item.estimatedWeightG) || 150)),
        calories: Math.max(0, Math.round(Number(item.calories) || 0)),
        proteinG: Math.max(0, Math.round(Number(item.proteinG) || 0)),
        carbsG: Math.max(0, Math.round(Number(item.carbsG) || 0)),
        fatG: Math.max(0, Math.round(Number(item.fatG) || 0)),
        fiberG: Math.max(0, Math.round(Number(item.fiberG) || 0)),
        sodiumMg: Math.max(0, Math.round(Number(item.sodiumMg) || 0)),
        ironMg: Math.max(0, Math.round((Number(item.ironMg) || 0) * 10) / 10),
        confidence,
        allergens: normalizeAllergens(item.allergens),
        ingredients: Array.isArray(item.ingredients)
          ? item.ingredients.map((x) => String(x || '').trim()).filter(Boolean).slice(0, 8)
          : [],
        box: normalizeBox(item.box_2d, idx),
        selected: true,
        portionMultiplier: 1,
      };
    });

  return {
    isFood: isFood && items.length > 0,
    mealSummaryName:
      String(parsed.mealSummaryName || '').trim() ||
      (items.length === 1
        ? items[0].name
        : items.length > 1
          ? `${items[0].name} + ${items.length - 1} more`
          : 'No food detected'),
    suggestedMealType,
    cuisineType: String(parsed.cuisineType || 'Mixed').trim(),
    containerLabel: String(parsed.containerLabel || 'Plate / Bowl').trim(),
    nutritionNote: String(parsed.nutritionNote || '').trim(),
    items,
    modelUsed: model,
  };
}

function formatProfileContextForPrompt(profileContext) {
  if (!profileContext || typeof profileContext !== 'object') {
    return 'Standard adult profile (no specific conditions provided)';
  }
  const parts = [];
  if (profileContext.age) parts.push(`Age: ${Number(profileContext.age)} yrs`);
  if (profileContext.weightKg) parts.push(`Weight: ${Number(profileContext.weightKg)} kg`);
  if (profileContext.heightCm) parts.push(`Height: ${Number(profileContext.heightCm)} cm`);
  if (profileContext.goal) parts.push(`Goal: ${String(profileContext.goal).slice(0, 40)}`);
  if (Array.isArray(profileContext.healthConditions) && profileContext.healthConditions.length > 0) {
    parts.push(`Conditions: ${profileContext.healthConditions.slice(0, 8).join(', ')}`);
  }
  if (profileContext.illnessMode && profileContext.illnessMode !== 'none') {
    parts.push(`Active Recovery Mode: ${String(profileContext.illnessMode).slice(0, 30)}`);
  }
  if (profileContext.mealSlot && profileContext.slotTargetKcal) {
    parts.push(
      `Target ${String(profileContext.mealSlot)} budget: ~${Number(profileContext.slotTargetKcal)} kcal (Daily target ${Number(profileContext.dailyTargetKcal) || 2000} kcal, remaining today ${Number(profileContext.remainingDailyKcal) || 0} kcal)`
    );
  }
  return parts.join(' · ') || 'Standard adult profile';
}

function buildVisionPrompt(userAllergies = [], profileContext = null) {
  const allergyText =
    Array.isArray(userAllergies) && userAllergies.length > 0
      ? userAllergies.join(', ')
      : 'None specified';
  const profileSummary = formatProfileContextForPrompt(profileContext);

  return `You are NutriSense Vision AI, a clinical-grade nutritionist specializing in Bangladeshi, South Asian, and global cuisines. Take your time and prioritize accuracy over speed.

USER ALLERGIES TO WATCH FOR: ${allergyText}
USER PROFILE FOR PERSONALIZED NOTE ONLY: ${profileSummary}

STEP-BY-STEP ANALYSIS PROTOCOL:
1. FULL PLATE INVENTORY: Carefully inspect every region of the photo (main plate, small bowls, side dishes, salads, sauces, chutneys, bhorta, lemon wedges, drinks). List EVERY distinct edible food item or beverage separately. Never merge distinct dishes into one generic label. If no food/drink exists, set "isFood": false and "items": [].
2. PRECISE DISH IDENTIFICATION:
   - For Bangladeshi/South Asian dishes, examine grain type, spice/oil color, cut of meat/fish, and garnishes carefully (e.g., distinguish Kacchi Biryani vs Beef Tehari vs Morog Polao; Ilish vs Rui/Katla; Masoor Dal vs Mug Dal; Bhuna Khichuri vs Plain Rice; Aloo/Begun/Shutki Bhorta).
   - Include both English and Bengali script for Bangladeshi/South Asian items (e.g., "Steamed White Rice (সাদা ভাত)", "Rui Fish Curry (রুই মাছের ঝোল)", "Bhuna Khichuri (ভুনা খিচুড়ি)", "Aloo Bhorta (আলু ভর্তা)"). Use clear English names for global dishes.
   - Be honest with "confidence" (40-99): if two dishes look very similar visually (e.g. beef vs mutton curry), report 65-80 instead of exaggerating.
3. REALISTIC PORTION & COOKED WEIGHT (WHAT IS ACTUALLY IN THE PHOTO):
   - Always report the REAL visual amount on the plate in "estimatedWeightG" and "portion" using visual scale cues (plate diameter ~25cm, cutlery, bowl depth, visible piece count). Do NOT distort what is visually on the plate based on the user's profile.
   - Account for realistic cooking oil, ghee, butter, or thick gravy visible in the dish.
4. MATHEMATICAL MACRO CONSISTENCY:
   - Calculate realistic proteinG, carbsG, fatG, fiberG, sodiumMg, and ironMg for the exact visual estimatedWeightG.
   - Verify that "calories" closely matches (proteinG * 4) + (carbsG * 4) + (fatG * 9) within +-10%.
5. PERSONALIZED NUTRITION NOTE:
   - In "nutritionNote", write 1-2 concise, practical clinical sentences tailored to USER PROFILE FOR PERSONALIZED NOTE ONLY (their age, weight, goal, health conditions, active illness mode, and meal budget).
6. ALLERGENS & BOUNDING BOXES:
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

async function discoverActiveVisionModels(apiKey) {
  try {
    const res = await fetchWithTimeout(
      `${GEMINI_API_MODELS_BASE}?key=${encodeURIComponent(apiKey)}`,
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

async function tryGeminiVision(model, apiKey, imageBase64, mimeType, prompt, baseUrl) {
  const endpoint = `${baseUrl}/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  // Leave thinkingConfig unset so Gemini uses full dynamic reasoning for maximum accuracy
  const generationConfig = {
    temperature: 0.1,
    responseMimeType: 'application/json',
  };

  let upstream;
  try {
    upstream = await fetchWithTimeout(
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
                {
                  inlineData: {
                    mimeType,
                    data: imageBase64,
                  },
                },
              ],
            },
          ],
          generationConfig,
        }),
      },
      MODEL_ATTEMPT_TIMEOUT_MS
    );
  } catch (err) {
    return {
      ok: false,
      status: err?.name === 'AbortError' ? 504 : 502,
      error: err?.name === 'AbortError' ? 'Model analysis timed out' : redactSecrets(err?.message || 'Network error'),
    };
  }

  if (!upstream.ok) {
    const errText = await upstream.text().catch(() => '');
    return {
      ok: false,
      status: upstream.status,
      error: extractErrorDetail(errText) || `HTTP ${upstream.status}`,
    };
  }

  const data = await upstream.json();
  const parts = data?.candidates?.[0]?.content?.parts || [];
  const rawText = parts
    .filter((p) => !p?.thought && typeof p?.text === 'string')
    .map((p) => p.text)
    .join('\n')
    .trim();

  if (!rawText) {
    const finishReason = data?.candidates?.[0]?.finishReason || 'EMPTY';
    return { ok: false, status: 502, error: `Empty candidate text (${finishReason})` };
  }

  const parsed = extractJsonPayload(rawText);
  const sanitized = sanitizeVisionPayload(parsed, model);
  if (!sanitized) {
    return { ok: false, status: 502, error: 'Malformed JSON returned by Gemini Vision' };
  }

  return { ok: true, payload: sanitized };
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const apiKey = cleanEnv(process.env.GEMINI_API_KEY);
  if (!apiKey) {
    return res.status(500).json({ error: 'GEMINI_API_KEY is not configured on the server.' });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
    let imageBase64 = String(body.imageBase64 || '').trim();
    let mimeType = String(body.mimeType || 'image/jpeg').trim();
    const userAllergies = Array.isArray(body.userAllergies) ? body.userAllergies : [];
    const profileContext =
      body.profileContext && typeof body.profileContext === 'object' ? body.profileContext : null;

    if (imageBase64.startsWith('data:')) {
      const match = /^data:([^;]+);base64,(.+)$/i.exec(imageBase64);
      if (match) {
        mimeType = match[1];
        imageBase64 = match[2];
      }
    }

    if (!imageBase64 || imageBase64.length < 100) {
      return res.status(400).json({ error: 'Missing or invalid image data.' });
    }

    if (imageBase64.length > 4800000) {
      return res.status(413).json({ error: 'Image is too large. Please upload a smaller photo.' });
    }

    const prompt = buildVisionPrompt(userAllergies, profileContext);
    const preferredModel = cleanEnv(process.env.GEMINI_VISION_MODEL) || 'gemini-3.5-flash-lite';
    const candidates = Array.from(
      new Set([
        preferredModel,
        'gemini-3.5-flash-lite',
        'gemini-3.5-flash',
        'gemini-flash-latest',
      ])
    );

    const failures = [];
    let primaryAuthFailure = null;

    for (const model of candidates) {
      const attempt = await tryGeminiVision(
        model,
        apiKey,
        imageBase64,
        mimeType,
        prompt,
        GEMINI_API_MODELS_BASE
      );
      if (attempt.ok) {
        return res.status(200).json(attempt.payload);
      }
      failures.push(`gemini-api/${model} (${attempt.status}): ${attempt.error}`);
      if (attempt.status === 401 || attempt.status === 403) {
        primaryAuthFailure = attempt;
        break;
      }
    }

    // Dynamic model discovery if hardcoded model names are unavailable/deprecated
    if (!primaryAuthFailure) {
      const discovered = await discoverActiveVisionModels(apiKey);
      for (const model of discovered.slice(0, 4)) {
        if (candidates.includes(model)) continue;
        const attempt = await tryGeminiVision(
          model,
          apiKey,
          imageBase64,
          mimeType,
          prompt,
          GEMINI_API_MODELS_BASE
        );
        if (attempt.ok) {
          return res.status(200).json(attempt.payload);
        }
        failures.push(`gemini-api/${model} (${attempt.status}): ${attempt.error}`);
      }
    }

    if (primaryAuthFailure && apiKey.startsWith('AQ.')) {
      const vertexAttempt = await tryGeminiVision(
        'gemini-3.5-flash-lite',
        apiKey,
        imageBase64,
        mimeType,
        prompt,
        VERTEX_EXPRESS_MODELS_BASE
      );
      if (vertexAttempt.ok) {
        return res.status(200).json(vertexAttempt.payload);
      }
      failures.push(`vertex/${vertexAttempt.status}: ${vertexAttempt.error}`);
    }

    if (primaryAuthFailure) {
      return res.status(primaryAuthFailure.status).json({
        error: `Gemini API key rejected (${primaryAuthFailure.status}): ${primaryAuthFailure.error}`,
        failures,
      });
    }

    return res.status(502).json({
      error: `Gemini Vision failed — ${failures[0] || 'No working model succeeded'}`,
      failures,
    });
  } catch (err) {
    return res.status(500).json({ error: redactSecrets(err?.message || 'Vision scan server error') });
  }
}
