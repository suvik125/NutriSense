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
import ttsHandler, {
  buildAzureSsml,
  cleanEnv,
  ensureWavBase64,
  escapeXml,
  hasRiffWavHeader,
  hasValidMp3Header,
  isValidAzureRegion,
  parsePcmSampleRate,
  redactSecrets,
  selectAzureVoice,
} from '../../api/tts.js';
import { evaluateWhisperSegments } from '../../api/stt.js';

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
    summaryBn.normalize('NFC').includes('মোট প্রায় ৪৮০ ক্যালোরি'.normalize('NFC')),
    `Expected spaced approximation & Bangla calorie expansion in summary: ${summaryBn}`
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

test('sanitizeTextForSpeech expands Bangla-adjacent nutrition units cleanly without breaking Latin expansion', () => {
  const bn = sanitizeTextForSpeech('আপনার প্রোটিন ৪৫g, পানি ২৫০ml, সোডিয়াম ৫০০mg এবং মোট≈৩২০kcal।');
  assert.ok(bn.normalize('NFC').includes('৪৫ গ্রাম'.normalize('NFC')), `Got: ${bn}`);
  assert.ok(bn.normalize('NFC').includes('২৫০ মিলিলিটার'.normalize('NFC')), `Got: ${bn}`);
  assert.ok(bn.normalize('NFC').includes('৫০০ মিলিগ্রাম'.normalize('NFC')), `Got: ${bn}`);
  assert.ok(bn.normalize('NFC').includes('প্রায় ৩২০ ক্যালোরি'.normalize('NFC')), `Got: ${bn}`);

  const bnLatinDigits = sanitizeTextForSpeech('আজকে 1,500kcal এবং 70kg ওজনের জন্য 60g প্রোটিন দরকার।');
  assert.ok(bnLatinDigits.includes('1,500 ক্যালোরি'), `Got: ${bnLatinDigits}`);
  assert.ok(bnLatinDigits.includes('70 কেজি'), `Got: ${bnLatinDigits}`);
  assert.ok(bnLatinDigits.includes('60 গ্রাম'), `Got: ${bnLatinDigits}`);

  const en = sanitizeTextForSpeech('Eat 45g protein, 250ml water, and 320kcal for lunch.');
  assert.ok(en.includes('45 grams'), `Got: ${en}`);
  assert.ok(en.includes('250 milliliters'), `Got: ${en}`);
  assert.ok(en.includes('320 calories'), `Got: ${en}`);
});

test('ensureWavBase64 wraps raw Gemini L16 PCM into a valid 44-byte RIFF/WAVE payload and preserves valid WAV', () => {
  assert.equal(parsePcmSampleRate('audio/L16;codec=pcm;rate=24000'), 24000);
  assert.equal(parsePcmSampleRate('audio/pcm; rate=16000'), 16000);
  assert.equal(parsePcmSampleRate('audio/L16'), 24000);

  // Synthesize 64 bytes of raw 16-bit PCM silence/samples (no RIFF header)
  const rawPcm = Buffer.alloc(64, 0x11);
  const rawPcmBase64 = rawPcm.toString('base64');
  assert.equal(hasRiffWavHeader(rawPcmBase64), false);

  const wrapped = ensureWavBase64(rawPcmBase64, 'audio/L16;codec=pcm;rate=24000');
  assert.ok(wrapped, 'Expected raw L16 PCM to wrap into WAV');
  assert.equal(wrapped.wrapped, true);
  assert.equal(wrapped.mimeType, 'audio/wav');
  assert.equal(wrapped.sampleRate, 24000);
  assert.equal(hasRiffWavHeader(wrapped.data), true);

  const wavBuf = Buffer.from(wrapped.data, 'base64');
  assert.equal(wavBuf.length, 44 + 64);
  assert.equal(wavBuf.toString('ascii', 0, 4), 'RIFF');
  assert.equal(wavBuf.toString('ascii', 8, 12), 'WAVE');
  assert.equal(wavBuf.readUInt32LE(24), 24000);
  assert.equal(wavBuf.readUInt16LE(34), 16);
  assert.equal(wavBuf.readUInt32LE(40), 64);

  // Passing an already-valid WAV returns it without double-wrapping
  const passthrough = ensureWavBase64(wrapped.data, 'audio/wav');
  assert.ok(passthrough);
  assert.equal(passthrough.wrapped, false);
  assert.equal(passthrough.data, wrapped.data);

  // Non-PCM non-WAV MIME is rejected cleanly
  assert.equal(ensureWavBase64(rawPcmBase64, 'audio/ogg'), null);
});

test('evaluateWhisperSegments tolerates valid Bangla desktop speech while still filtering Latin noise & silence', () => {
  // Valid Bangla speech on a desktop mic: higher UTF-8 compression ratio (2.8) and moderate noise
  const banglaDesktopPass = evaluateWhisperSegments(
    [{ text: 'আজকের ক্যালোরি কত বাকি আছে?', compression_ratio: 2.8, no_speech_prob: 0.72, avg_logprob: -1.25 }],
    'আজকের ক্যালোরি কত বাকি আছে?'
  );
  assert.equal(banglaDesktopPass.filtered, false);

  // True Bangla silence / extreme compression loop still gets filtered
  const banglaSilence = evaluateWhisperSegments(
    [{ text: 'ভাত', compression_ratio: 1.8, no_speech_prob: 0.92, avg_logprob: -1.6 }],
    'ভাত'
  );
  assert.equal(banglaSilence.filtered, true);

  const banglaLoop = evaluateWhisperSegments(
    [{ text: 'পানি পানি পানি', compression_ratio: 3.5, no_speech_prob: 0.2, avg_logprob: -0.4 }],
    'পানি পানি পানি'
  );
  assert.equal(banglaLoop.filtered, true);

  // Latin-only transcript retains strict > 2.4 compression_ratio & -1.1 avg_logprob thresholds
  const latinGibberish = evaluateWhisperSegments(
    [{ text: 'aaaa aaaa aaaa', compression_ratio: 2.7, no_speech_prob: 0.3, avg_logprob: -0.5 }],
    'aaaa aaaa aaaa'
  );
  assert.equal(latinGibberish.filtered, true);

  const latinNoisySilence = evaluateWhisperSegments(
    [{ text: 'hmm', compression_ratio: 1.2, no_speech_prob: 0.72, avg_logprob: -1.25 }],
    'hmm'
  );
  assert.equal(latinNoisySilence.filtered, true);
});

test('api/tts.js Azure SSML helpers escape XML, validate regions, map Bangla/English voices, and redact secrets', () => {
  assert.equal(
    escapeXml(`Eat <180g> & "2 eggs" 'today'\u0007`),
    'Eat &lt;180g&gt; &amp; &quot;2 eggs&quot; &apos;today&apos;'
  );

  assert.equal(isValidAzureRegion('southeastasia'), true);
  assert.equal(isValidAzureRegion('eastus2'), true);
  assert.equal(isValidAzureRegion('eastus.evil.com/path'), false);
  assert.equal(isValidAzureRegion(''), false);

  assert.deepEqual(selectAzureVoice('আপনার ২ গ্লাস পানি লগ হয়েছে।', 'en-US', 'Kore'), {
    xmlLang: 'bn-BD',
    voiceName: 'bn-BD-NabanitaNeural',
  });
  assert.deepEqual(selectAzureVoice('আপনার ২ গ্লাস পানি লগ হয়েছে।', 'bn-BD', 'Puck'), {
    xmlLang: 'bn-BD',
    voiceName: 'bn-BD-PradeepNeural',
  });
  assert.deepEqual(selectAzureVoice('Logged 2 glasses of water.', 'en-US', 'Zephyr'), {
    xmlLang: 'en-US',
    voiceName: 'en-US-JennyNeural',
  });
  assert.deepEqual(selectAzureVoice('Logged 2 glasses of water.', 'en-US', 'Fenrir'), {
    xmlLang: 'en-US',
    voiceName: 'en-US-GuyNeural',
  });

  const ssml = buildAzureSsml({
    text: 'আজকে <২০০> & "প্রোটিন"',
    language: 'bn-BD',
    voice: 'Kore',
  });
  assert.match(ssml, /xmlns='http:\/\/www\.w3\.org\/2001\/10\/synthesis'/);
  assert.match(ssml, /<voice xml:lang='bn-BD' name='bn-BD-NabanitaNeural'>/);
  assert.match(ssml, /&lt;২০০&gt; &amp; &quot;প্রোটিন&quot;/);
  assert.doesNotMatch(ssml, /<২০০>/);

  assert.equal(cleanEnv('  "southeastasia"  '), 'southeastasia');
  assert.equal(cleanEnv(" 'my-secret-key' "), 'my-secret-key');

  const validId3Mp3 = Buffer.concat([Buffer.from('ID3'), Buffer.alloc(160, 0x00)]);
  const validSyncMp3 = Buffer.concat([Buffer.from([0xff, 0xfb, 0x90, 0x00]), Buffer.alloc(160, 0x00)]);
  const invalidHtml = Buffer.from('<html><body>Access Denied Error Page 1234567890</body></html>'.repeat(4));
  assert.equal(hasValidMp3Header(validId3Mp3), true);
  assert.equal(hasValidMp3Header(validSyncMp3), true);
  assert.equal(hasValidMp3Header(invalidHtml), false);
  assert.equal(hasValidMp3Header(Buffer.from([0xff, 0xfb])), false);

  const redacted = redactSecrets(
    'Failed with AIzaSyTestKey1234567890123456, Ocp-Apim-Subscription-Key: abcdef1234567890, and myAzureSecretKey99887766',
    ['myAzureSecretKey99887766']
  );
  assert.doesNotMatch(redacted, /AIzaSyTestKey/);
  assert.doesNotMatch(redacted, /myAzureSecretKey99887766/);
  assert.doesNotMatch(redacted, /abcdef1234567890/);
});

function createMockReqRes(body, ip = '10.0.0.1') {
  const headers = {};
  const closeListeners = new Set();
  let statusCode = 200;
  let jsonBody = null;
  const req = {
    method: 'POST',
    headers: { 'x-forwarded-for': ip },
    body,
  };
  const res = {
    writableEnded: false,
    setHeader(k, v) {
      headers[k.toLowerCase()] = v;
    },
    on(evt, fn) {
      if (evt === 'close') closeListeners.add(fn);
    },
    off(evt, fn) {
      if (evt === 'close') closeListeners.delete(fn);
    },
    status(code) {
      statusCode = code;
      return this;
    },
    json(payload) {
      jsonBody = payload;
      this.writableEnded = true;
      return this;
    },
  };
  return {
    req,
    res,
    emitClose: () => {
      for (const fn of [...closeListeners]) fn();
    },
    getResult: () => ({ statusCode, jsonBody, headers }),
  };
}

function makeTinyValidWavBase64() {
  const wrapped = ensureWavBase64(Buffer.alloc(64, 0x22).toString('base64'), 'audio/L16;rate=24000');
  return wrapped.data;
}

function makeValidFakeMp3Buffer() {
  return Buffer.concat([Buffer.from([0xff, 0xfb, 0x90, 0x00]), Buffer.alloc(252, 0x11)]);
}

function makeMockAzureMp3Response(buf = makeValidFakeMp3Buffer(), contentType = 'audio/mpeg') {
  return {
    ok: true,
    status: 200,
    headers: new Headers({ 'content-type': contentType }),
    arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
  };
}

async function withMockedTtsEnv(envOverrides, mockFetch, fn) {
  const prevEnv = {
    GEMINI_API_KEY: process.env.GEMINI_API_KEY,
    GEMINI_API_KEY_BACKUP: process.env.GEMINI_API_KEY_BACKUP,
    AZURE_SPEECH_KEY: process.env.AZURE_SPEECH_KEY,
    AZURE_SPEECH_REGION: process.env.AZURE_SPEECH_REGION,
    TTS_PREFER_AZURE: process.env.TTS_PREFER_AZURE,
  };
  const prevFetch = globalThis.fetch;

  for (const [k, v] of Object.entries(envOverrides)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  globalThis.fetch = mockFetch;

  try {
    return await fn();
  } finally {
    globalThis.fetch = prevFetch;
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

test('api/tts.js multi-tier waterfall: Tier 1 429 -> Tier 2 flash-tts -> Tier 3 backup key -> Tier 4 Azure F0 -> Tier 5 browser fallback', async () => {
  const validWav = makeTinyValidWavBase64();
  const fakeMp3 = makeValidFakeMp3Buffer();

  // Case 1: Tier 1 hits 429 -> Tier 2 (gemini-3.8-flash-tts) rescues on same key
  {
    const calls = [];
    const mockFetch = async (url, opts) => {
      calls.push({ url, body: JSON.parse(opts.body), key: opts.headers['x-goog-api-key'] });
      if (calls.length === 1) {
        return { ok: false, status: 429, json: async () => ({}) };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ output_audio: { data: validWav, mime_type: 'audio/wav' } }),
      };
    };

    const { req, res, getResult } = createMockReqRes(
      { text: 'আপনার ২ গ্লাস পানি লগ হয়েছে।', language: 'bn-BD', voice: 'Kore' },
      '10.1.0.1'
    );
    await withMockedTtsEnv(
      {
        GEMINI_API_KEY: 'AIzaSyPrimaryKeyForTtsTest123456',
        GEMINI_API_KEY_BACKUP: undefined,
        AZURE_SPEECH_KEY: undefined,
        AZURE_SPEECH_REGION: undefined,
      },
      mockFetch,
      () => ttsHandler(req, res)
    );
    const { statusCode, jsonBody } = getResult();
    assert.equal(statusCode, 200);
    assert.equal(jsonBody.ok, true);
    assert.equal(jsonBody.stage, 'interactions_tier2');
    assert.equal(jsonBody.provider, 'gemini:gemini-3.8-flash-tts');
    assert.equal(jsonBody.mimeType, 'audio/wav');
    assert.equal(calls.length, 2);
    assert.equal(calls[0].body.model, 'gemini-3.8-flash-lite-tts');
    assert.equal(calls[1].body.model, 'gemini-3.8-flash-tts');
  }

  // Case 2: Tiers 1 & 2 hit 429 -> Tier 3 (GEMINI_API_KEY_BACKUP) rescues on flash-lite-tts
  {
    const calls = [];
    const mockFetch = async (url, opts) => {
      calls.push({ url, body: JSON.parse(opts.body), key: opts.headers['x-goog-api-key'] });
      if (calls.length <= 2) {
        return { ok: false, status: 429, json: async () => ({}) };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ output_audio: { data: validWav, mime_type: 'audio/wav' } }),
      };
    };

    const { req, res, getResult } = createMockReqRes(
      { text: 'আজকের ক্যালরি লক্ষ্য ২,০০০।', language: 'bn-BD', voice: 'Kore' },
      '10.1.0.2'
    );
    await withMockedTtsEnv(
      {
        GEMINI_API_KEY: 'AIzaSyPrimaryKeyForTtsTest123456',
        GEMINI_API_KEY_BACKUP: 'AIzaSyBackupKeyForTtsTest6543210',
        AZURE_SPEECH_KEY: undefined,
        AZURE_SPEECH_REGION: undefined,
      },
      mockFetch,
      () => ttsHandler(req, res)
    );
    const { statusCode, jsonBody } = getResult();
    assert.equal(statusCode, 200);
    assert.equal(jsonBody.ok, true);
    assert.equal(jsonBody.stage, 'interactions_tier3_backup');
    assert.equal(jsonBody.provider, 'gemini:gemini-3.8-flash-lite-tts:backup');
    assert.equal(calls.length, 3);
    assert.equal(calls[2].key, 'AIzaSyBackupKeyForTtsTest6543210');
    assert.equal(calls[2].body.model, 'gemini-3.8-flash-lite-tts');
  }

  // Case 3: Tiers 1–3 all hit 429 -> Tier 4 (Azure AI Speech F0 REST) rescues with Bangla neural MP3
  {
    const calls = [];
    const mockFetch = async (url, opts) => {
      calls.push({ url, headers: opts.headers, body: opts.body });
      if (url.includes('generativelanguage.googleapis.com')) {
        return { ok: false, status: 429, json: async () => ({}) };
      }
      return makeMockAzureMp3Response(fakeMp3, 'audio/mpeg');
    };

    const { req, res, getResult } = createMockReqRes(
      { text: 'আজকে <২> গ্লাস & পানি লগ হয়েছে।', language: 'bn-BD', voice: 'Puck' },
      '10.1.0.3'
    );
    await withMockedTtsEnv(
      {
        GEMINI_API_KEY: 'AIzaSyPrimaryKeyForTtsTest123456',
        GEMINI_API_KEY_BACKUP: 'AIzaSyBackupKeyForTtsTest6543210',
        AZURE_SPEECH_KEY: 'azure-secret-key-for-test-9999',
        AZURE_SPEECH_REGION: 'southeastasia',
      },
      mockFetch,
      () => ttsHandler(req, res)
    );
    const { statusCode, jsonBody } = getResult();
    assert.equal(statusCode, 200);
    assert.equal(jsonBody.ok, true);
    assert.equal(jsonBody.stage, 'azure_tier4');
    assert.equal(jsonBody.provider, 'azure:speech-f0');
    assert.equal(jsonBody.mimeType, 'audio/mpeg');
    assert.equal(jsonBody.voice, 'bn-BD-PradeepNeural');
    assert.equal(calls.length, 4);
    assert.equal(calls[3].url, 'https://southeastasia.tts.speech.microsoft.com/cognitiveservices/v1');
    assert.equal(calls[3].headers['Ocp-Apim-Subscription-Key'], 'azure-secret-key-for-test-9999');
    assert.equal(calls[3].headers['X-Microsoft-OutputFormat'], 'audio-24khz-48kbitrate-mono-mp3');
    assert.equal(calls[3].headers['User-Agent'], 'NutriSenseVoice');
    assert.match(calls[3].body, /&lt;২&gt; গ্লাস &amp; পানি/);
  }

  // Case 4: Non-429 schema errors on Tiers 1 & 2 still invoke generateContent PCM->WAV rescue
  {
    const calls = [];
    const rawPcmBase64 = Buffer.alloc(64, 0x15).toString('base64');
    const mockFetch = async (url) => {
      calls.push(url);
      if (url.includes(':generateContent')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            candidates: [
              {
                content: {
                  parts: [{ inlineData: { data: rawPcmBase64, mimeType: 'audio/L16;codec=pcm;rate=24000' } }],
                },
              },
            ],
          }),
        };
      }
      return { ok: false, status: 400, json: async () => ({}) };
    };

    const { req, res, getResult } = createMockReqRes(
      { text: 'Logged 2 glasses of water.', language: 'en-US', voice: 'Kore' },
      '10.1.0.4'
    );
    await withMockedTtsEnv(
      {
        GEMINI_API_KEY: 'AIzaSyPrimaryKeyForTtsTest123456',
        GEMINI_API_KEY_BACKUP: undefined,
        AZURE_SPEECH_KEY: undefined,
        AZURE_SPEECH_REGION: undefined,
      },
      mockFetch,
      () => ttsHandler(req, res)
    );
    const { statusCode, jsonBody } = getResult();
    assert.equal(statusCode, 200);
    assert.equal(jsonBody.ok, true);
    assert.equal(jsonBody.stage, 'generateContent');
    assert.equal(hasRiffWavHeader(jsonBody.audioBase64), true);
    assert.equal(calls.length, 3);
  }

  // Case 5: All tiers fail (and optional keys unset) -> Tier 5 HTTP 200 browser fallback, zero leaks
  {
    const mockFetch = async () => ({ ok: false, status: 429, json: async () => ({}) });
    const { req, res, getResult } = createMockReqRes(
      { text: 'আজকের ক্যালরি কত?', language: 'bn-BD', voice: 'Kore' },
      '10.1.0.5'
    );
    await withMockedTtsEnv(
      {
        GEMINI_API_KEY: 'AIzaSyPrimaryKeyForTtsTest123456',
        GEMINI_API_KEY_BACKUP: undefined,
        AZURE_SPEECH_KEY: undefined,
        AZURE_SPEECH_REGION: undefined,
      },
      mockFetch,
      () => ttsHandler(req, res)
    );
    const { statusCode, jsonBody } = getResult();
    assert.equal(statusCode, 200);
    assert.equal(jsonBody.ok, false);
    assert.equal(jsonBody.fallback, 'browser');
    assert.equal(jsonBody.reason, 'http_429');
    assert.equal(jsonBody.upstreamStatus, 429);
    assert.doesNotMatch(JSON.stringify(jsonBody), /AIzaSy/);
  }
});

test('api/tts.js Azure Tier 4 edge cases: auth failover, reserved timeout budget, Azure-only, quoted env, error/HTML rejection, client abort, TTS_PREFER_AZURE, English voices', async () => {
  // 1. Tier 1 401/403 -> direct Azure Tier 4 failover (skips Tier 2 & generateContent)
  {
    const calls = [];
    const mockFetch = async (url) => {
      calls.push(url);
      if (url.includes('generativelanguage.googleapis.com')) {
        return { ok: false, status: 403, json: async () => ({}) };
      }
      return makeMockAzureMp3Response();
    };
    const { req, res, getResult } = createMockReqRes(
      { text: 'আপনার ২ গ্লাস পানি লগ হয়েছে।', language: 'bn-BD', voice: 'Kore' },
      '10.2.0.1'
    );
    await withMockedTtsEnv(
      {
        GEMINI_API_KEY: 'AIzaSyPrimaryKeyForTtsTest123456',
        GEMINI_API_KEY_BACKUP: undefined,
        AZURE_SPEECH_KEY: 'azure-secret-key-for-test-9999',
        AZURE_SPEECH_REGION: 'southeastasia',
        TTS_PREFER_AZURE: undefined,
      },
      mockFetch,
      () => ttsHandler(req, res)
    );
    const { statusCode, jsonBody } = getResult();
    assert.equal(statusCode, 200);
    assert.equal(jsonBody.ok, true);
    assert.equal(jsonBody.stage, 'azure_tier4');
    assert.equal(calls.length, 2);
  }

  // 2. Tier 1 timeout (6.5s elapsed) -> Azure Tier 4 rescue using guaranteed >= 3.5s reserved budget
  {
    const realDateNow = Date.now;
    let fakeNow = realDateNow();
    Date.now = () => fakeNow;
    const calls = [];
    try {
      const mockFetch = async (url) => {
        calls.push({ url, elapsed: fakeNow });
        if (url.includes('generativelanguage.googleapis.com')) {
          fakeNow += 6500;
          const abortErr = new Error('The operation was aborted');
          abortErr.name = 'AbortError';
          throw abortErr;
        }
        return makeMockAzureMp3Response();
      };
      const { req, res, getResult } = createMockReqRes(
        { text: 'আজকের মিল প্ল্যান তৈরি হয়েছে।', language: 'bn-BD', voice: 'Kore' },
        '10.2.0.2'
      );
      await withMockedTtsEnv(
        {
          GEMINI_API_KEY: 'AIzaSyPrimaryKeyForTtsTest123456',
          GEMINI_API_KEY_BACKUP: 'AIzaSyBackupKeyForTtsTest6543210',
          AZURE_SPEECH_KEY: 'azure-secret-key-for-test-9999',
          AZURE_SPEECH_REGION: 'southeastasia',
          TTS_PREFER_AZURE: undefined,
        },
        mockFetch,
        () => ttsHandler(req, res)
      );
      const { statusCode, jsonBody } = getResult();
      assert.equal(statusCode, 200);
      assert.equal(jsonBody.ok, true);
      assert.equal(jsonBody.stage, 'azure_tier4');
      assert.equal(calls.length, 2); // Tier 1 timed out at 6.5s -> skipped Tier 2/3 -> rescued by Azure!
    } finally {
      Date.now = realDateNow;
    }
  }

  // 3. Missing GEMINI_API_KEY + Azure-only configuration -> routes directly to Azure Tier 4
  {
    const calls = [];
    const mockFetch = async (url) => {
      calls.push(url);
      return makeMockAzureMp3Response();
    };
    const { req, res, getResult } = createMockReqRes(
      { text: 'আজকের ক্যালরি ২,০০০।', language: 'bn-BD', voice: 'Kore' },
      '10.2.0.3'
    );
    await withMockedTtsEnv(
      {
        GEMINI_API_KEY: undefined,
        GEMINI_API_KEY_BACKUP: undefined,
        AZURE_SPEECH_KEY: 'azure-secret-key-for-test-9999',
        AZURE_SPEECH_REGION: 'southeastasia',
        TTS_PREFER_AZURE: undefined,
      },
      mockFetch,
      () => ttsHandler(req, res)
    );
    const { statusCode, jsonBody } = getResult();
    assert.equal(statusCode, 200);
    assert.equal(jsonBody.ok, true);
    assert.equal(jsonBody.stage, 'azure_tier4');
    assert.equal(calls.length, 1);
    assert.match(calls[0], /southeastasia\.tts\.speech\.microsoft\.com/);
  }

  // 4. Quoted & mixed-case env vars (e.g. AZURE_SPEECH_REGION="SoutheastAsia ") stripped cleanly
  {
    const calls = [];
    const mockFetch = async (url, opts) => {
      calls.push({ url, key: opts.headers['Ocp-Apim-Subscription-Key'] });
      return makeMockAzureMp3Response();
    };
    const { req, res, getResult } = createMockReqRes(
      { text: 'আজকে ৪ গ্লাস পানি লগ হয়েছে।', language: 'bn-BD', voice: 'Kore' },
      '10.2.0.4'
    );
    await withMockedTtsEnv(
      {
        GEMINI_API_KEY: undefined,
        GEMINI_API_KEY_BACKUP: undefined,
        AZURE_SPEECH_KEY: ' "azure-quoted-key-123456" ',
        AZURE_SPEECH_REGION: ' "SoutheastAsia" ',
        TTS_PREFER_AZURE: undefined,
      },
      mockFetch,
      () => ttsHandler(req, res)
    );
    const { statusCode, jsonBody } = getResult();
    assert.equal(statusCode, 200);
    assert.equal(jsonBody.ok, true);
    assert.equal(calls[0].url, 'https://southeastasia.tts.speech.microsoft.com/cognitiveservices/v1');
    assert.equal(calls[0].key, 'azure-quoted-key-123456');
  }

  // 5. Azure HTTP 401/400/429 and invalid non-audio HTML response -> clean Tier 5 fallback
  for (const [idx, scenario] of [
    { mock: async () => ({ ok: false, status: 401 }), expectedReason: 'http_401', expectedStatus: 401 },
    { mock: async () => ({ ok: false, status: 400 }), expectedReason: 'http_400', expectedStatus: 400 },
    { mock: async () => ({ ok: false, status: 429 }), expectedReason: 'http_429', expectedStatus: 429 },
    {
      mock: async () =>
        makeMockAzureMp3Response(Buffer.from('<html><body>Proxy error page</body></html>'.repeat(5)), 'text/html'),
      expectedReason: 'invalid_content_type',
      expectedStatus: 200,
    },
    {
      mock: async () =>
        makeMockAzureMp3Response(Buffer.from('not-an-mp3-payload-at-all-1234567890'.repeat(6)), 'audio/mpeg'),
      expectedReason: 'invalid_audio',
      expectedStatus: 200,
    },
  ].entries()) {
    const { req, res, getResult } = createMockReqRes(
      { text: 'পানি লগ হয়েছে।', language: 'bn-BD', voice: 'Kore' },
      `10.2.1.${idx + 1}`
    );
    await withMockedTtsEnv(
      {
        GEMINI_API_KEY: undefined,
        GEMINI_API_KEY_BACKUP: undefined,
        AZURE_SPEECH_KEY: 'azure-secret-key-for-test-9999',
        AZURE_SPEECH_REGION: 'southeastasia',
        TTS_PREFER_AZURE: undefined,
      },
      scenario.mock,
      () => ttsHandler(req, res)
    );
    const { statusCode, jsonBody } = getResult();
    assert.equal(statusCode, 200);
    assert.equal(jsonBody.ok, false);
    assert.equal(jsonBody.fallback, 'browser');
    assert.equal(jsonBody.stage, 'azure_tier4');
    assert.equal(jsonBody.reason, scenario.expectedReason);
    assert.equal(jsonBody.upstreamStatus, scenario.expectedStatus);
    assert.doesNotMatch(JSON.stringify(jsonBody), /azure-secret-key/);
  }

  // 6. Client res.on('close') disconnect abort during in-flight Azure fetch
  {
    let capturedSignal = null;
    const { req, res, emitClose, getResult } = createMockReqRes(
      { text: 'আজকের ক্যালরি কত?', language: 'bn-BD', voice: 'Kore' },
      '10.2.0.6'
    );
    const mockFetch = async (_url, opts) => {
      capturedSignal = opts.signal;
      return await new Promise((_resolve, reject) => {
        opts.signal.addEventListener('abort', () => {
          const err = new Error('Aborted');
          err.name = 'AbortError';
          reject(err);
        });
        // Trigger client disconnect immediately while fetch is in flight
        queueMicrotask(() => emitClose());
      });
    };
    await withMockedTtsEnv(
      {
        GEMINI_API_KEY: undefined,
        GEMINI_API_KEY_BACKUP: undefined,
        AZURE_SPEECH_KEY: 'azure-secret-key-for-test-9999',
        AZURE_SPEECH_REGION: 'southeastasia',
        TTS_PREFER_AZURE: undefined,
      },
      mockFetch,
      () => ttsHandler(req, res)
    );
    assert.equal(capturedSignal?.aborted, true);
    assert.equal(getResult().jsonBody, null);
  }

  // 7. Server-only TTS_PREFER_AZURE=1 routes straight to Azure Tier 4 (zero Gemini calls)
  {
    const calls = [];
    const mockFetch = async (url) => {
      calls.push(url);
      return makeMockAzureMp3Response();
    };
    const { req, res, getResult } = createMockReqRes(
      { text: 'আজকের ডিনার প্রস্তুত।', language: 'bn-BD', voice: 'Kore' },
      '10.2.0.7'
    );
    await withMockedTtsEnv(
      {
        GEMINI_API_KEY: 'AIzaSyPrimaryKeyForTtsTest123456',
        GEMINI_API_KEY_BACKUP: 'AIzaSyBackupKeyForTtsTest6543210',
        AZURE_SPEECH_KEY: 'azure-secret-key-for-test-9999',
        AZURE_SPEECH_REGION: 'southeastasia',
        TTS_PREFER_AZURE: '1',
      },
      mockFetch,
      () => ttsHandler(req, res)
    );
    const { statusCode, jsonBody } = getResult();
    assert.equal(statusCode, 200);
    assert.equal(jsonBody.ok, true);
    assert.equal(jsonBody.stage, 'azure_tier4');
    assert.equal(calls.length, 1);
    assert.match(calls[0], /tts\.speech\.microsoft\.com/);
  }

  // 8. English Azure voice mapping (en-US-JennyNeural / en-US-GuyNeural) + SSML xmlns check
  for (const [idx, voiceSpec] of [
    { voice: 'Kore', expectedAzureVoice: 'en-US-JennyNeural' },
    { voice: 'Charon', expectedAzureVoice: 'en-US-GuyNeural' },
  ].entries()) {
    const bodies = [];
    const mockFetch = async (_url, opts) => {
      bodies.push(opts.body);
      return makeMockAzureMp3Response();
    };
    const { req, res, getResult } = createMockReqRes(
      { text: 'Logged 2 glasses of water for today.', language: 'en-US', voice: voiceSpec.voice },
      `10.2.2.${idx + 1}`
    );
    await withMockedTtsEnv(
      {
        GEMINI_API_KEY: undefined,
        GEMINI_API_KEY_BACKUP: undefined,
        AZURE_SPEECH_KEY: 'azure-secret-key-for-test-9999',
        AZURE_SPEECH_REGION: 'southeastasia',
        TTS_PREFER_AZURE: undefined,
      },
      mockFetch,
      () => ttsHandler(req, res)
    );
    const { statusCode, jsonBody } = getResult();
    assert.equal(statusCode, 200);
    assert.equal(jsonBody.ok, true);
    assert.equal(jsonBody.voice, voiceSpec.expectedAzureVoice);
    assert.equal(jsonBody.language, 'en-US');
    assert.match(bodies[0], /xmlns='http:\/\/www\.w3\.org\/2001\/10\/synthesis'/);
    assert.match(bodies[0], new RegExp(`name='${voiceSpec.expectedAzureVoice}'`));
  }
});

