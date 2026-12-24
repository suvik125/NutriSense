// src/utils/fuzzyFoodSearch.js
// Pure, typo-tolerant Google-style fuzzy autocomplete engine for NutriSense's 105+ RAG Foods
// Supports English, Bangla Unicode script, and phonetic Banglish spelling variations.

/**
 * Normalizes a string for matching while preserving Bangla Unicode (\u0980-\u09FF)
 * and collapsing punctuation/whitespace cleanly.
 */
export function normalizeFoodQuery(raw) {
  return String(raw || '')
    .toLowerCase()
    .replace(/[()[\]{},./\\\-_&+:'"!?]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Phonetic canonicalizer tailored for English + Banglish food terms:
 * e.g. "hilsa" / "hilsha" / "ilish" -> close phonetic forms,
 * "chiken" / "chicken" -> "ciken", "korla" / "korola" -> "korla"/"korola",
 * "shak" / "sak" -> "sak", "daal" / "dal" -> "dal", "bhaat" / "bhat" -> "bat".
 */
export function phoneticNormalize(token) {
  const s = String(token || '').toLowerCase().trim();
  if (!s) return '';
  // Preserve Bangla tokens as-is (do not mangle non-Latin script)
  if (/[\u0980-\u09FF]/.test(s)) return s;

  return s
    .replace(/sh/g, 's')
    .replace(/ch/g, 'c')
    .replace(/ck/g, 'k')
    .replace(/ph/g, 'f')
    .replace(/bh/g, 'b')
    .replace(/kh/g, 'k')
    .replace(/gh/g, 'g')
    .replace(/dh/g, 'd')
    .replace(/th/g, 't')
    .replace(/jh/g, 'j')
    .replace(/aa+/g, 'a')
    .replace(/ee+/g, 'i')
    .replace(/oo+/g, 'u')
    .replace(/([a-z])\1+/g, '$1');
}

// Common Banglish & English synonym bridges for instant high-confidence hits
const PHONETIC_SYNONYMS = {
  hilsa: ['hilsha', 'ilish'],
  hilsha: ['hilsa', 'ilish'],
  ilish: ['hilsha', 'hilsa'],
  elish: ['ilish', 'hilsha'],
  dim: ['egg', 'eggs'],
  deem: ['egg', 'eggs'],
  eg: ['egg', 'eggs'],
  egg: ['dim', 'eggs'],
  eggs: ['egg', 'dim'],
  chiken: ['chicken', 'murgi'],
  chickn: ['chicken', 'murgi'],
  murgi: ['chicken'],
  morgi: ['chicken', 'murgi'],
  sak: ['shak', 'greens'],
  shaak: ['shak'],
  shak: ['sak', 'greens'],
  korla: ['korola', 'bitter'],
  karela: ['korola', 'bitter'],
  korola: ['korla', 'bitter'],
  dharos: ['dharosh', 'okra'],
  bhendi: ['dharosh', 'okra'],
  bhindi: ['dharosh', 'okra'],
  dal: ['daal', 'lentil'],
  daal: ['dal', 'lentil'],
  bhat: ['bhaat', 'rice'],
  bhaat: ['bhat', 'rice'],
  roti: ['ruti'],
  ruti: ['roti'],
  alu: ['aloo', 'potato'],
  aloo: ['alu', 'potato'],
  goru: ['beef'],
  khashi: ['khasi', 'mutton'],
  khasi: ['khashi', 'mutton'],
  mach: ['fish', 'maach'],
  maach: ['fish', 'mach'],
  rohu: ['rui'],
  rui: ['rohu'],
  katla: ['catla'],
  catla: ['katla'],
  shrimp: ['chingri', 'prawn'],
  prawn: ['chingri', 'shrimp'],
  chingri: ['shrimp', 'prawn'],
  doi: ['yogurt', 'curd'],
  curd: ['doi', 'yogurt'],
  yogurt: ['doi', 'curd'],
  oat: ['oats'],
  kachhi: ['kacchi'],
  biriani: ['biryani', 'kacchi'],
  briyani: ['biryani', 'kacchi'],
  khichdi: ['khichuri'],
  khicuri: ['khichuri'],
  parota: ['paratha', 'porota'],
  porota: ['paratha', 'parota'],
  vorta: ['bhorta'],
  borta: ['bhorta'],
  begun: ['brinjal', 'eggplant'],
  lau: ['bottle', 'gourd'],
  law: ['lau'],
};

/**
 * Optimal String Alignment (Damerau-Levenshtein) distance for typo tolerance
 * (insertions, deletions, substitutions, and adjacent transpositions like "hlisa").
 */
export function damerauLevenshtein(a, b) {
  const s = String(a || '');
  const t = String(b || '');
  const m = s.length;
  const n = t.length;
  if (m === 0) return n;
  if (n === 0) return m;
  if (s === t) return 0;

  const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = s[i - 1] === t[j - 1] ? 0 : 1;
      let val = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost
      );
      if (i > 1 && j > 1 && s[i - 1] === t[j - 2] && s[i - 2] === t[j - 1]) {
        val = Math.min(val, dp[i - 2][j - 2] + 1);
      }
      dp[i][j] = val;
    }
  }
  return dp[m][n];
}

/**
 * Splits a food's display name into clean English title and Bangla script subtitle.
 */
export function extractDisplayNames(food) {
  const fullName = String(food?.name || '').trim();
  const banglaMatch = fullName.match(/\(([^)]*[\u0980-\u09FF][^)]*)\)/);
  const banglaName = banglaMatch ? banglaMatch[1].trim() : '';
  const englishName = String(food?.shortEn || fullName.replace(/\s*\([^)]*[\u0980-\u09FF][^)]*\)\s*/g, ' ').trim())
    .replace(/\s+/g, ' ')
    .trim();
  return { englishName: englishName || fullName, banglaName };
}

function getSearchTermsForFood(food) {
  const rawTerms = [
    food.shortEn || '',
    food.name || '',
    food.mainIng || '',
    ...(Array.isArray(food.aliases) ? food.aliases : []),
  ]
    .map(normalizeFoodQuery)
    .filter(Boolean);

  const uniqueTerms = Array.from(new Set(rawTerms));
  const wordSet = new Set();
  uniqueTerms.forEach((t) => {
    t.split(' ').forEach((w) => {
      if (w) wordSet.add(w);
    });
  });

  const primaryNorm = [food.shortEn || '', food.name || ''].map(normalizeFoodQuery).filter(Boolean);
  const primaryWordSet = new Set();
  primaryNorm.forEach((t) => {
    t.split(' ').forEach((w) => {
      if (w) primaryWordSet.add(w);
    });
  });

  const words = Array.from(wordSet);
  const phoneticWords = words.map(phoneticNormalize).filter(Boolean);

  return {
    terms: uniqueTerms,
    words,
    primaryWordSet,
    phoneticWords,
    categoryNorm: normalizeFoodQuery(food.category || ''),
  };
}

function scoreSingleToken(tok, meta) {
  const phonTok = phoneticNormalize(tok);
  const synonyms = PHONETIC_SYNONYMS[tok] || PHONETIC_SYNONYMS[phonTok] || [];

  // 1. Exact word match
  if (meta.words.includes(tok)) {
    return { score: 45, matchType: 'exact', didYouMean: false, matchedWord: tok };
  }

  // 2. Prefix match on any food word (e.g. "eg" -> "egg", "hil" -> "hilsha")
  const prefixHit = meta.words.find((w) => w.startsWith(tok));
  if (prefixHit) {
    const isShortCorrection = tok.length >= 2 && prefixHit.length - tok.length <= 2;
    return {
      score: 36 + (isShortCorrection ? 4 : 0),
      matchType: 'prefix',
      didYouMean: false,
      matchedWord: prefixHit,
    };
  }

  // 3. Synonym bridge match (e.g. "hilsa" -> "hilsha", "dim" -> "egg", "chiken" -> "chicken")
  for (const syn of synonyms) {
    if (meta.words.includes(syn)) {
      const isTypoBridge =
        !['dim', 'deem', 'egg', 'eggs', 'dal', 'daal', 'bhat', 'bhaat', 'roti', 'ruti', 'alu', 'aloo', 'doi', 'murgi', 'goru', 'mach', 'maach', 'rohu', 'katla', 'catla', 'chingri', 'shrimp', 'prawn', 'begun', 'lau', 'ilish', 'hilsa', 'hilsha'].includes(tok);
      return {
        score: 38,
        matchType: isTypoBridge ? 'fuzzy' : 'phonetic',
        didYouMean: isTypoBridge,
        matchedWord: syn,
      };
    }
    const synPrefix = meta.words.find((w) => w.startsWith(syn));
    if (synPrefix) {
      return { score: 31, matchType: 'phonetic', didYouMean: false, matchedWord: synPrefix };
    }
  }

  // 4. Phonetic exact / prefix match (e.g. "lau sak" -> "lau shak")
  if (phonTok.length >= 2) {
    const phonIdx = meta.phoneticWords.indexOf(phonTok);
    if (phonIdx !== -1) {
      return {
        score: 35,
        matchType: 'phonetic',
        didYouMean: meta.words[phonIdx] !== tok,
        matchedWord: meta.words[phonIdx],
      };
    }
    const phonPrefixIdx = meta.phoneticWords.findIndex((pw) => pw.startsWith(phonTok));
    if (phonPrefixIdx !== -1) {
      return {
        score: 26,
        matchType: 'phonetic',
        didYouMean: false,
        matchedWord: meta.words[phonPrefixIdx],
      };
    }
  }

  // 5. Substring match inside a term (for queries >= 3 chars)
  if (tok.length >= 3) {
    const subHit = meta.words.find((w) => w.includes(tok));
    if (subHit) {
      return { score: 22, matchType: 'substring', didYouMean: false, matchedWord: subHit };
    }
  }

  // 6. Damerau-Levenshtein typo tolerance on raw + phonetic words (for tokens >= 3 chars)
  if (tok.length >= 3) {
    const maxDist = tok.length <= 4 ? 1 : 2;
    let bestDist = Infinity;
    let bestWord = '';
    let bestIsPrimary = false;

    for (let i = 0; i < meta.words.length; i++) {
      const w = meta.words[i];
      if (Math.abs(w.length - tok.length) > maxDist + 1) continue;
      const isPrimary = meta.primaryWordSet.has(w);
      const allowedDist = isPrimary ? maxDist : 1;
      const dRaw = damerauLevenshtein(tok, w);
      const dPhon = phonTok.length >= 3 ? damerauLevenshtein(phonTok, meta.phoneticWords[i]) : dRaw;
      const d = Math.min(dRaw, dPhon);
      if (d <= allowedDist) {
        if (d < bestDist || (d === bestDist && isPrimary && !bestIsPrimary)) {
          bestDist = d;
          bestWord = w;
          bestIsPrimary = isPrimary;
        }
      }
    }

    if (bestDist <= maxDist && bestWord) {
      const fuzzyScore = bestIsPrimary ? (bestDist === 1 ? 28 : 18) : 14;
      return { score: fuzzyScore, matchType: 'fuzzy', didYouMean: true, matchedWord: bestWord };
    }
  }

  // 7. Category match fallback
  if (tok.length >= 3 && meta.categoryNorm.includes(tok)) {
    return { score: 8, matchType: 'category', didYouMean: false, matchedWord: tok };
  }

  return null;
}

/**
 * Performs Google-style typo-tolerant fuzzy autocomplete search over RAG_FOOD_ITEMS.
 * Returns ranked suggestion objects with display names and "Did you mean" metadata.
 */
export function fuzzySearchFoods(
  foods = [],
  { query = '', category = 'all', limit = 8 } = {}
) {
  const pool =
    category && category !== 'all'
      ? foods.filter((f) => f.category === category)
      : foods;

  const q = normalizeFoodQuery(query);
  if (!q) {
    return pool.slice(0, limit).map((food) => {
      const { englishName, banglaName } = extractDisplayNames(food);
      return {
        food,
        score: 10,
        matchType: 'category',
        didYouMean: false,
        englishName,
        banglaName,
      };
    });
  }

  const tokens = q.split(' ').filter(Boolean);
  const scored = [];

  for (const food of pool) {
    const meta = getSearchTermsForFood(food);
    let totalScore = 0;
    let matchedTokenCount = 0;
    let usedFuzzyCorrection = false;
    let strongExactOrPrefix = false;
    let bestMatchType = 'fuzzy';

    // Phrase-level exact & prefix bonuses
    const nameNorm = normalizeFoodQuery(food.shortEn || food.name);
    const fullNorm = normalizeFoodQuery(food.name);
    if (nameNorm === q || fullNorm === q || meta.terms.includes(q)) {
      totalScore += 90;
      strongExactOrPrefix = true;
      bestMatchType = 'exact';
    } else if (nameNorm.startsWith(q) || meta.terms.some((t) => t.startsWith(q))) {
      totalScore += 65;
      strongExactOrPrefix = true;
      bestMatchType = 'prefix';
    } else if (fullNorm.includes(q) || meta.terms.some((t) => t.includes(q))) {
      totalScore += 42;
      strongExactOrPrefix = true;
      bestMatchType = 'substring';
    }

    // Token-level scoring (handles multi-word queries like "lau sak", "shorshe hilsa", "korola bhaji")
    for (const tok of tokens) {
      const hit = scoreSingleToken(tok, meta);
      if (hit) {
        totalScore += hit.score;
        matchedTokenCount += 1;
        if (hit.didYouMean) usedFuzzyCorrection = true;
        if (hit.matchType === 'exact' && bestMatchType !== 'exact') bestMatchType = 'exact';
        else if (hit.matchType === 'prefix' && bestMatchType === 'fuzzy') bestMatchType = 'prefix';
        else if (hit.matchType === 'phonetic' && bestMatchType === 'fuzzy') bestMatchType = 'phonetic';
      }
    }

    if (matchedTokenCount === 0 && !strongExactOrPrefix) continue;

    // Bonus when ALL user query tokens match the same food item
    if (tokens.length > 1 && matchedTokenCount === tokens.length) {
      totalScore += 35;
    }

    // Small preference for core/shorter dish names when scores tie (e.g. "Egg (Dim)" over side mentions)
    const primaryWords = normalizeFoodQuery(food.shortEn || food.name).split(' ');
    if (tokens.some((tok) => primaryWords.some((pw) => pw.startsWith(tok) || (PHONETIC_SYNONYMS[tok] || []).includes(pw)))) {
      totalScore += 14;
    }

    const { englishName, banglaName } = extractDisplayNames(food);
    scored.push({
      food,
      score: totalScore,
      matchType: strongExactOrPrefix ? bestMatchType : usedFuzzyCorrection ? 'fuzzy' : bestMatchType,
      didYouMean: !strongExactOrPrefix && usedFuzzyCorrection,
      englishName,
      banglaName,
    });
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.englishName.localeCompare(b.englishName);
  });

  // When a strong primary/exact/synonym match exists, prune weak alias-only fuzzy noise
  const topScore = scored[0]?.score || 0;
  const filtered =
    topScore >= 38
      ? scored.filter((item) => !(item.matchType === 'fuzzy' && item.score < 20))
      : scored;

  return filtered.slice(0, limit);
}

/**
 * Resolves the best single food match when the user submits a Search / presses Enter.
 * Searches the active category first, then falls back to all foods so users never hit an empty dead end.
 */
export function resolveBestFuzzyFood(foods = [], { query = '', category = 'all', fallbackFoodId = null } = {}) {
  const cleanQuery = String(query || '').trim();
  if (!cleanQuery) {
    const byFallback = fallbackFoodId ? foods.find((f) => f.id === fallbackFoodId) : null;
    const catPool = category && category !== 'all' ? foods.filter((f) => f.category === category) : foods;
    const chosen = byFallback || catPool[0] || foods[0] || null;
    return {
      food: chosen,
      didYouMean: false,
      widenedCategory: false,
      originalQuery: '',
    };
  }

  const inCategory = fuzzySearchFoods(foods, { query: cleanQuery, category, limit: 1 });
  if (inCategory.length > 0) {
    return {
      food: inCategory[0].food,
      didYouMean: inCategory[0].didYouMean,
      widenedCategory: false,
      originalQuery: cleanQuery,
    };
  }

  if (category && category !== 'all') {
    const acrossAll = fuzzySearchFoods(foods, { query: cleanQuery, category: 'all', limit: 1 });
    if (acrossAll.length > 0) {
      return {
        food: acrossAll[0].food,
        didYouMean: acrossAll[0].didYouMean,
        widenedCategory: true,
        originalQuery: cleanQuery,
      };
    }
  }

  return {
    food: null,
    didYouMean: false,
    widenedCategory: false,
    originalQuery: cleanQuery,
  };
}
