import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_VOICE_PREFS,
  classifyVoiceOverlayAction,
  detectSpeechLanguage,
  findBestBrowserVoice,
  formatCaptionText,
  formatVoiceTimer,
  isLikelyWhisperHallucination,
  loadVoicePrefs,
  pickSupportedRecordingMimeType,
  prepareSpokenSummary,
  sanitizeTextForSpeech,
  saveVoicePrefs,
  splitTextIntoSpeechChunks,
  stripVoiceDisclaimers,
  summarizeForVoicePlayback,
} from './voiceSpeech.js';

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem(k) {
      return map.has(k) ? map.get(k) : null;
    },
    setItem(k, v) {
      map.set(k, String(v));
    },
  };
}

test('formatCaptionText unescapes literal \\n-, strips markdown/[S1], cleans :, and converts math symbols', () => {
  const rawEn =
    '**Done!** Executed on NutriSense:\\n- Logged +2 glasses\\n- Target: ≈2,100 kcal (≤2,200 kcal) [S1]\\n**Today:,** looking great';
  const outEn = formatCaptionText(rawEn);
  assert.doesNotMatch(outEn, /\\n/);
  assert.doesNotMatch(outEn, /\*\*/);
  assert.doesNotMatch(outEn, /\[S\d/);
  assert.doesNotMatch(outEn, /:,\s*/);
  assert.match(outEn, /• Logged \+2 glasses/);
  assert.match(outEn, /about 2,100 kcal/);
  assert.match(outEn, /up to 2,200 kcal/);

  const rawBn = '**আজকের লক্ষ্য:**\\n- ক্যালরি: ≈২,০০০ kcal (≤২,১০০) [S2]';
  const outBn = formatCaptionText(rawBn);
  assert.doesNotMatch(outBn, /\\n/);
  assert.match(outBn, /প্রায় ২,০০০/);
  assert.match(outBn, /সর্বোচ্চ ২,১০০/);
  assert.match(outBn, /• ক্যালরি:/);
});

test('sanitizeTextForSpeech removes markdown, literal \\n-, RAG citations, URLs, and expands English units', () => {
  const raw =
    '### **Lunch Recommendation** 🍽️\\n- Eat **180g** grilled chicken (≈320 kcal) [S1] · **45g** protein [S2, S3]\nSee [guide](https://example.com/guide)';
  const out = sanitizeTextForSpeech(raw);
  assert.doesNotMatch(out, /\\n/);
  assert.doesNotMatch(out, /\[S\d/);
  assert.doesNotMatch(out, /\*\*/);
  assert.doesNotMatch(out, /:,\s*/);
  assert.doesNotMatch(out, /https?:\/\//);
  assert.match(out, /180 grams/);
  assert.match(out, /about 320 calories/);
  assert.match(out, /45 grams/);
  assert.match(out, /guide/);
});

test('sanitizeTextForSpeech preserves Bangla Unicode script and fixes colon-newline glitches cleanly', () => {
  const raw = '**আজকের লক্ষ্য:**\n- ২ গ্লাস পানি লগ করা হয়েছে [S1]। এখন মোট ≈৫/৮ গ্লাস।';
  const out = sanitizeTextForSpeech(raw);
  assert.doesNotMatch(out, /:,\s*/);
  assert.equal(out, 'আজকের লক্ষ্য: ২ গ্লাস পানি লগ করা হয়েছে। এখন মোট প্রায় ৫/৮ গ্লাস।');
});

test('summarizeForVoicePlayback keeps long replies concise for spoken TTS', () => {
  const longProfile = [
    'Your daily target is 2,200 calories with 150 grams of protein and 65 grams of healthy fats.',
    'So far today you have logged 1,150 calories across breakfast and lunch.',
    'You still have 1,050 calories and 75 grams of protein remaining for dinner and snacks.',
    'Hydration is at 4 out of 8 glasses so try drinking two glasses before dinner.',
    'For dinner consider 180 grams of grilled rohu fish with 150 grams of steamed rice and mixed vegetables.',
    'Remember to avoid peanuts due to your allergy profile and keep sodium moderate for blood pressure.',
  ].join(' ');
  const concise = summarizeForVoicePlayback(longProfile, { maxWords: 55, maxSentences: 3 });
  const words = concise.split(/\s+/).length;
  assert.ok(words <= 60, `Expected concise spoken summary <= 60 words, got ${words}`);
  assert.match(concise, /2,200 calories/);
});

test('detectSpeechLanguage selects bn-BD for Bangla script and honors explicit preferences', () => {
  assert.equal(detectSpeechLanguage('আপনার আজকে ৪৫০ ক্যালরি বাকি আছে।', 'auto'), 'bn-BD');
  assert.equal(detectSpeechLanguage('আপনার আজকে ৪৫০ ক্যালরি বাকি আছে।', 'en-US'), 'bn-BD');
  assert.equal(detectSpeechLanguage('You have 450 calories left today.', 'auto'), 'en-US');
  assert.equal(detectSpeechLanguage('Ami 2 glass pani kheyechi.', 'bn-BD'), 'bn-BD');
  assert.equal(detectSpeechLanguage('Log 2 eggs for breakfast.', 'en-US'), 'en-US');
});

test('splitTextIntoSpeechChunks splits cleanly on English and Bangla sentence boundaries', () => {
  const banglaText =
    'আপনার আজকের ক্যালরি লক্ষ্য ২,০০০। এখন পর্যন্ত ১,২০০ ক্যালরি লগ করা হয়েছে। রাতে ভাত ও মাছ খেতে পারেন।';
  const chunks = splitTextIntoSpeechChunks(banglaText, 60);
  assert.ok(chunks.length >= 2);
  for (const chunk of chunks) {
    assert.ok(chunk.length <= 60, `Chunk exceeded cap: ${chunk}`);
  }

  const shortEn = 'Done! Logged 2 glasses of water.';
  assert.deepEqual(splitTextIntoSpeechChunks(shortEn, 220), [shortEn]);
});

test('isLikelyWhisperHallucination catches silence artifacts but passes real queries', () => {
  assert.equal(isLikelyWhisperHallucination(''), true);
  assert.equal(isLikelyWhisperHallucination('Thank you for watching.'), true);
  assert.equal(isLikelyWhisperHallucination('Subtitles by Amara.org'), true);
  assert.equal(isLikelyWhisperHallucination('...'), true);
  assert.equal(isLikelyWhisperHallucination('সাবস্ক্রাইব করুন'), true);
  assert.equal(isLikelyWhisperHallucination('Log 2 glasses of water'), false);
  assert.equal(isLikelyWhisperHallucination('আমার জ্বর হয়েছে'), false);
  assert.equal(isLikelyWhisperHallucination('Amar dinner e 2ta dim log koro'), false);
});

test('pickSupportedRecordingMimeType prefers WebM Opus on Chrome and MP4 on iOS Safari', () => {
  const chromeMime = pickSupportedRecordingMimeType((m) => m.startsWith('audio/webm'));
  assert.equal(chromeMime, 'audio/webm;codecs=opus');

  const iosMime = pickSupportedRecordingMimeType((m) => m === 'audio/mp4');
  assert.equal(iosMime, 'audio/mp4');

  const fallbackMime = pickSupportedRecordingMimeType(() => false);
  assert.equal(fallbackMime, '');
});

test('classifyVoiceOverlayAction flags NutriCard & PDF exports for auto-close and navigation for View CTA', () => {
  assert.equal(
    classifyVoiceOverlayAction(['Opened Weekly NutriCard Studio']).behavior,
    'auto_close_after_speech'
  );
  assert.equal(
    classifyVoiceOverlayAction([], { reportType: 'full_report' }).behavior,
    'auto_close_after_speech'
  );
  assert.equal(
    classifyVoiceOverlayAction(['Navigated to Meal Plan']).behavior,
    'show_view_cta'
  );
  assert.equal(
    classifyVoiceOverlayAction(['Logged 2 glasses of water']).behavior,
    'stay_open'
  );
});

test('formatVoiceTimer formats milliseconds into M:SS', () => {
  assert.equal(formatVoiceTimer(0), '0:00');
  assert.equal(formatVoiceTimer(9400), '0:09');
  assert.equal(formatVoiceTimer(65000), '1:05');
});

test('loadVoicePrefs and saveVoicePrefs enforce defaults and validate persisted values', () => {
  const storage = createMemoryStorage();
  assert.deepEqual(loadVoicePrefs(storage), DEFAULT_VOICE_PREFS);

  const saved = saveVoicePrefs(
    {
      voice: 'Puck',
      ttsMode: 'browser',
      language: 'bn-BD',
      captions: false,
      handsFreeBargeIn: true,
      soundEffects: false,
      speechRate: 1.15,
    },
    storage
  );
  assert.equal(saved.voice, 'Puck');
  assert.equal(saved.ttsMode, 'browser');
  assert.equal(saved.language, 'bn-BD');
  assert.equal(saved.captions, false);
  assert.equal(saved.handsFreeBargeIn, true);
  assert.equal(saved.soundEffects, false);
  assert.equal(saved.speechRate, 1.15);
  assert.deepEqual(loadVoicePrefs(storage), saved);

  // Invalid inputs fall back safely to defaults
  const sanitized = saveVoicePrefs({ voice: 'InvalidVoice', ttsMode: 'paid', speechRate: 9 }, storage);
  assert.equal(sanitized.voice, 'Kore');
  assert.equal(sanitized.ttsMode, 'neural');
  assert.equal(sanitized.speechRate, 1.0);
});

test('formatCaptionText inserts clean spacing around ≈/≤/≥, glued প্রায়, and Bangla/Latin kcal units', () => {
  assert.equal(formatCaptionText('মোট≈৩২০kcal').normalize('NFC'), 'মোট প্রায় ৩২০ kcal'.normalize('NFC'));
  assert.equal(
    formatCaptionText('মোটপ্রায় ৩২০kcal').normalize('NFC'),
    'মোট প্রায় ৩২০ kcal'.normalize('NFC')
  );
  assert.equal(formatCaptionText('খাবারপ্রায়').normalize('NFC'), 'খাবার প্রায়'.normalize('NFC'));
  assert.equal(formatCaptionText('লক্ষ্য≤২,০০০kcal এবং প্রোটিন≥৬০g').normalize('NFC'), 'লক্ষ্য সর্বোচ্চ ২,০০০ kcal এবং প্রোটিন কমপক্ষে ৬০g'.normalize('NFC'));
  assert.equal(formatCaptionText('Total≈320kcal  today'), 'Total about 320 kcal today');
});

test('findBestBrowserVoice strictly returns only Bangla voices for bn*/Bangla text and null when none exist', () => {
  const macEnglishOnly = [
    { name: 'Samantha', lang: 'en-US', default: true },
    { name: 'Daniel', lang: 'en-GB', default: false },
  ];
  assert.equal(findBestBrowserVoice(macEnglishOnly, 'bn-BD'), null);
  assert.equal(findBestBrowserVoice(macEnglishOnly, 'en-US', 'আপনার ২ গ্লাস পানি লগ হয়েছে।'), null);
  assert.equal(findBestBrowserVoice(macEnglishOnly, 'en-US')?.name, 'Samantha');

  const mixedBangla = [
    { name: 'Samantha', lang: 'en-US', default: true },
    { name: 'Google বাংলা', lang: 'bn-IN', default: false },
    { name: 'Bangla Generic', lang: 'bn', default: false },
    { name: 'Microsoft Nabanita', lang: 'bn-BD', default: false },
  ];
  // Priority: bn-BD > bn-IN > bn* > name includes bangla/bengali
  assert.equal(findBestBrowserVoice(mixedBangla, 'bn-BD')?.name, 'Microsoft Nabanita');
  assert.equal(
    findBestBrowserVoice(
      mixedBangla.filter((v) => v.lang !== 'bn-BD'),
      'bn-BD'
    )?.name,
    'Google বাংলা'
  );
  assert.equal(
    findBestBrowserVoice([{ name: 'Custom Bengali Voice', lang: 'und' }], 'bn-BD')?.name,
    'Custom Bengali Voice'
  );
});

test('prepareSpokenSummary strips Bangla/English disclaimers and truncates cleanly to <= 220 chars', () => {
  const longBanglaMeal = [
    'আজকের ডিনারে ১৮০ গ্রাম গ্রিলড রুই মাছ, ১ কাপ ভাত এবং মিশ্র সবজি খেতে পারেন।',
    'এতে মোট≈৪৮০kcal, ৩৮ গ্রাম প্রোটিন এবং ৪৫ গ্রাম কার্বোহাইড্রেট আছে।',
    'রাত ৯টার আগে খাওয়া শেষ করলে হজম ও ঘুম অনেক ভালো হবে এবং সকালের এনার্জি বাড়বে।',
    'দ্রষ্টব্য: এটি সাধারণ পুষ্টি পরামর্শ, কোনো চিকিৎসা পরামর্শ নয়। আপনার কোনো শারীরিক সমস্যা থাকলে অবশ্যই ডাক্তারের পরামর্শ নিন।',
  ].join('\n');

  const withoutDisc = stripVoiceDisclaimers(longBanglaMeal);
  assert.doesNotMatch(withoutDisc, /দ্রষ্টব্য/);

  const summaryBn = prepareSpokenSummary(longBanglaMeal, { maxChars: 220, maxSentences: 2 });
  assert.ok(summaryBn.length > 20);
  assert.ok(summaryBn.length <= 220, `Expected <= 220 chars, got ${summaryBn.length}: ${summaryBn}`);
  assert.doesNotMatch(summaryBn, /দ্রষ্টব্য/);
  assert.doesNotMatch(summaryBn, /চিকিৎসা পরামর্শ/);
  assert.ok(
    summaryBn.normalize('NFC').includes('মোট প্রায় ৪৮০ kcal'.normalize('NFC')),
    `Expected spaced approximation in summary: ${summaryBn}`
  );

  const longEnglishWithNote =
    'For dinner, eat 180g grilled chicken with 150g brown rice and steamed broccoli for balanced macros. ' +
    'This gives about 490 kcal and 46g protein while keeping saturated fat low for heart health. ' +
    'Drink a full glass of water thirty minutes before your meal to support steady digestion and satiety. ' +
    'Disclaimer: This is general nutrition information and not medical advice. Consult a physician.';

  const summaryEn = prepareSpokenSummary(longEnglishWithNote, { maxChars: 220, maxSentences: 2 });
  assert.ok(summaryEn.length > 20);
  assert.ok(summaryEn.length <= 220, `Expected <= 220 chars, got ${summaryEn.length}: ${summaryEn}`);
  assert.doesNotMatch(summaryEn, /disclaimer/i);
  assert.doesNotMatch(summaryEn, /medical advice/i);
});
