// src/data/foodImagesRegistry.js
// Node-safe food image registry. Populated with Vite-hashed .jpg URLs in browser builds
// via foodImagesBrowser.js, while remaining 100% pure JS (zero .jpg imports) in Vercel Node serverless.

export const FOOD_IMAGES = {
  salmon: '',
  avocadoEggs: '',
  quinoaBowl: '',
  berryYogurt: '',
  recoverySoup: '',
  bdFishCurry: '',
  bdParatha: '',
  bdRiceBhortaDal: '',
  bdPitha: '',
  bdKhichuri: '',
  bdJauPorridge: '',
  bdGingerTea: '',
  bdDoiMilk: '',
  bdPolaoRoast: '',
  bdColdTeaRuti: '',
  bdColdDalSoupRice: '',
  bdColdLemonHoney: '',
  bdColdChickenSoupRice: '',
  bdThroatMilkBread: '',
  bdThroatDalRice: '',
  bdThroatGingerInfusion: '',
  bdThroatFishBrothRice: '',
  bdMuriChanachur: '',
  bdWarmGingerTeaRuti: '',
};

export function registerFoodImages(resolvedMap = {}) {
  if (resolvedMap && typeof resolvedMap === 'object') {
    Object.assign(FOOD_IMAGES, resolvedMap);
  }
  return FOOD_IMAGES;
}

const EXACT_ID_IMAGE_KEY = {
  'bk-avo-eggs': 'bdParatha',
  'bk-berry-parfait': 'bdParatha',
  'bk-oat-protein': 'bdPitha',
  'ln-quinoa-chicken': 'bdFishCurry',
  'ln-salmon-greens': 'bdRiceBhortaDal',
  'ln-avo-quinoa': 'bdKhichuri',
  'sn-yogurt-almonds': 'bdMuriChanachur',
  'sn-avo-toast-half': 'bdPitha',
  'sn-broth-cup': 'bdParatha',
  'dn-grilled-salmon': 'bdPolaoRoast',
  'dn-chicken-bowl': 'bdFishCurry',
  'dn-turmeric-soup': 'bdRiceBhortaDal',
  'rec-fever-bk': 'bdJauPorridge',
  'rec-fever-ln': 'bdRiceBhortaDal',
  'rec-fever-sn': 'bdGingerTea',
  'rec-fever-dn': 'bdKhichuri',
  'rec-cold-bk': 'bdWarmGingerTeaRuti',
  'rec-cold-ln': 'bdColdDalSoupRice',
  'rec-cold-sn': 'bdColdLemonHoney',
  'rec-cold-dn': 'bdColdChickenSoupRice',
  'rec-stom-bk': 'bdJauPorridge',
  'rec-stom-ln': 'bdKhichuri',
  'rec-stom-sn': 'bdDoiMilk',
  'rec-stom-dn': 'bdRiceBhortaDal',
  'rec-throat-bk': 'bdThroatMilkBread',
  'rec-throat-ln': 'bdThroatDalRice',
  'rec-throat-sn': 'bdThroatGingerInfusion',
  'rec-throat-dn': 'bdThroatFishBrothRice',
  'rec-fat-bk': 'bdDoiMilk',
  'rec-fat-ln': 'bdPolaoRoast',
  'rec-fat-sn': 'bdMuriChanachur',
  'rec-fat-dn': 'bdFishCurry',
  'preset-salmon': 'bdFishCurry',
  'preset-avocado': 'bdParatha',
  'preset-quinoa': 'bdRiceBhortaDal',
  'preset-yogurt': 'bdPitha',
};

/**
 * Resolves the best registered Vite food image URL for any catalog ID, dish name, or DB row.
 * Returns '' cleanly in Node.js serverless (where FOOD_IMAGES values are '') and real hashed
 * asset URLs in the browser — even for meals/logs created externally via MCP!
 */
export function resolveFoodImageFromRegistry(idOrKey = '', name = '', existingUrl = '', category = '') {
  const cleanUrl = typeof existingUrl === 'string' ? existingUrl.trim() : '';
  if (
    cleanUrl &&
    (cleanUrl.startsWith('/') ||
      cleanUrl.startsWith('https://') ||
      cleanUrl.startsWith('blob:') ||
      cleanUrl.startsWith('data:image/'))
  ) {
    return cleanUrl;
  }

  const idKey = EXACT_ID_IMAGE_KEY[String(idOrKey || '').trim()];
  if (idKey && FOOD_IMAGES[idKey]) {
    return FOOD_IMAGES[idKey];
  }

  const text = `${idOrKey || ''} ${name || ''} ${category || ''}`.toLowerCase();

  if (/\b(kacchi|polao|pulao|biryani|tehari|roast|rezala|korma|kala\s*bhuna|kalo\s*bhuna|beef|mutton|khashi|chicken|murgi|kebab)\b/.test(text)) {
    return FOOD_IMAGES.bdPolaoRoast || '';
  }
  if (/\b(salmon)\b/.test(text)) {
    return FOOD_IMAGES.salmon || FOOD_IMAGES.bdFishCurry || '';
  }
  if (/\b(fish|rui|rohu|katla|catla|ilish|hilsha|hilsa|chingri|shrimp|prawn|tilapia|pangas|rupchada|magur|koi|puti|laitta|seafood)\b/.test(text)) {
    return FOOD_IMAGES.bdFishCurry || '';
  }
  if (/\b(khichuri|haleem)\b/.test(text)) {
    return FOOD_IMAGES.bdKhichuri || '';
  }
  if (/\b(jau|porridge|congee|oats|oatmeal)\b/.test(text)) {
    return FOOD_IMAGES.bdJauPorridge || '';
  }
  if (/\b(paratha|porotha|ruti|roti|naan|luchi|puri|singara|samosa|bread|toast)\b/.test(text)) {
    return FOOD_IMAGES.bdParatha || '';
  }
  if (/\b(pitha|chitoi|bhapa|patishapta)\b/.test(text)) {
    return FOOD_IMAGES.bdPitha || '';
  }
  if (/\b(muri|chanachur|jhalmuri|fuchka|chotpoti)\b/.test(text)) {
    return FOOD_IMAGES.bdMuriChanachur || '';
  }
  if (/\b(lemon|honey\s*water)\b/.test(text)) {
    return FOOD_IMAGES.bdColdLemonHoney || '';
  }
  if (/\b(tea|cha|ginger|infusion|coffee)\b/.test(text)) {
    return FOOD_IMAGES.bdGingerTea || '';
  }
  if (/\b(soup|broth)\b/.test(text)) {
    return FOOD_IMAGES.bdColdChickenSoupRice || FOOD_IMAGES.recoverySoup || '';
  }
  if (/\b(doi|yogurt|curd|milk|borhani|lassi|payesh|firni|pudding|mishti|sweet|halwa|haluwa|faluda|berry|cake|donut)\b/.test(text)) {
    return FOOD_IMAGES.bdDoiMilk || FOOD_IMAGES.berryYogurt || '';
  }
  if (/\b(egg|dim|omelette|avocado)\b/.test(text)) {
    return FOOD_IMAGES.avocadoEggs || FOOD_IMAGES.bdParatha || '';
  }
  if (/\b(salad|quinoa|fruit|apple|banana|orange|broccoli|carrot)\b/.test(text)) {
    return FOOD_IMAGES.quinoaBowl || '';
  }
  return FOOD_IMAGES.bdRiceBhortaDal || '';
}
