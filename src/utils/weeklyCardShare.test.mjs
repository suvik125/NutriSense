import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDesktopShareBannerCopy,
  buildShareAppDestinations,
  copyPngBlobToClipboard,
  detectShareEnvironment,
} from './weeklyCardShare.js';
import { NUTRISENSE_PUBLIC_URL } from './weeklyStatsEngine.js';

test('detectShareEnvironment NEVER enables native share on Windows Desktop (Chrome/Edge)', () => {
  const winChrome = detectShareEnvironment({
    userAgent:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    userAgentDataMobile: false,
    isInsideIframe: false,
    hasNavigatorShare: true,
    canShareFiles: true,
  });
  assert.equal(winChrome.isWindows, true);
  assert.equal(winChrome.isTouchMobile, false);
  assert.equal(winChrome.shouldUseNativeFileShare, false);
  assert.equal(winChrome.canShowSystemShareOption, false);

  const winTouchSurface = detectShareEnvironment({
    userAgent:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
    userAgentDataMobile: true,
    maxTouchPoints: 10,
    isInsideIframe: false,
    hasNavigatorShare: true,
    canShareFiles: true,
  });
  assert.equal(winTouchSurface.isWindows, true);
  assert.equal(winTouchSurface.shouldUseNativeFileShare, false);
  assert.equal(winTouchSurface.canShowSystemShareOption, false);
});

test('detectShareEnvironment disables native share inside preview iframes even on mobile', () => {
  const androidIframe = detectShareEnvironment({
    userAgent:
      'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
    userAgentDataMobile: true,
    isInsideIframe: true,
    hasNavigatorShare: true,
    canShareFiles: true,
  });
  assert.equal(androidIframe.isTouchMobile, true);
  assert.equal(androidIframe.isInsideIframe, true);
  assert.equal(androidIframe.shouldUseNativeFileShare, false);
  assert.equal(androidIframe.canShowSystemShareOption, false);
});

test('detectShareEnvironment routes genuine Android & iOS live browsers to native file share', () => {
  const androidLive = detectShareEnvironment({
    userAgent:
      'Mozilla/5.0 (Linux; Android 14; SM-S928B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
    userAgentDataMobile: true,
    isInsideIframe: false,
    hasNavigatorShare: true,
    canShareFiles: true,
  });
  assert.equal(androidLive.isTouchMobile, true);
  assert.equal(androidLive.shouldUseNativeFileShare, true);
  assert.equal(androidLive.canShowSystemShareOption, true);

  const iosLive = detectShareEnvironment({
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
    isInsideIframe: false,
    hasNavigatorShare: true,
    canShareFiles: true,
  });
  assert.equal(iosLive.isTouchMobile, true);
  assert.equal(iosLive.shouldUseNativeFileShare, true);
  assert.equal(iosLive.canShowSystemShareOption, true);

  const iosNoFileShare = detectShareEnvironment({
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1',
    isInsideIframe: false,
    hasNavigatorShare: true,
    canShareFiles: false,
  });
  assert.equal(iosNoFileShare.shouldUseNativeFileShare, false);
  assert.equal(iosNoFileShare.canShowSystemShareOption, true);
});

test('detectShareEnvironment routes macOS Safari to custom sheet first while allowing System Share button', () => {
  const macSafari = detectShareEnvironment({
    userAgent:
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
    isInsideIframe: false,
    hasNavigatorShare: true,
    canShareFiles: true,
  });
  assert.equal(macSafari.isWindows, false);
  assert.equal(macSafari.isMacSafari, true);
  assert.equal(macSafari.shouldUseNativeFileShare, false);
  assert.equal(macSafari.canShowSystemShareOption, true);
});

test('buildShareAppDestinations builds clean encoded share URLs for all 8 apps without duplicating Telegram URL', () => {
  const caption = `My Weekly NutriCard: 92/100!\nTry it free: ${NUTRISENSE_PUBLIC_URL}`;
  const dest = buildShareAppDestinations({
    caption,
    url: NUTRISENSE_PUBLIC_URL,
    title: 'My Weekly NutriCard — NutriSense',
  });

  assert.ok(dest.links.whatsapp.startsWith('https://wa.me/?text='));
  assert.ok(decodeURIComponent(dest.links.whatsapp).includes(NUTRISENSE_PUBLIC_URL));

  assert.equal(
    dest.links.facebook,
    `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(NUTRISENSE_PUBLIC_URL)}`
  );
  assert.equal(dest.links.instagram, 'https://www.instagram.com/');
  assert.equal(dest.links.messenger, 'https://www.messenger.com/');
  assert.equal(
    dest.links.linkedin,
    `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(NUTRISENSE_PUBLIC_URL)}`
  );
  assert.ok(dest.links.x.startsWith('https://twitter.com/intent/tweet?text='));
  assert.ok(
    dest.links.telegram.startsWith(
      `https://t.me/share/url?url=${encodeURIComponent(NUTRISENSE_PUBLIC_URL)}&text=`
    )
  );
  // Telegram text param shouldn't duplicate the URL since url= already carries it
  assert.ok(!dest.captionWithoutUrl.includes(NUTRISENSE_PUBLIC_URL));
  assert.ok(dest.links.email.startsWith('mailto:?subject='));
});

test('copyPngBlobToClipboard handles supported and unsupported clipboard environments cleanly', async () => {
  let writtenItems = null;
  class FakeClipboardItem {
    constructor(map) {
      this.map = map;
    }
  }
  const fakeClipboard = {
    async write(items) {
      writtenItems = items;
    },
  };
  const fakeBlob = { size: 128, type: 'image/png' };

  const okRes = await copyPngBlobToClipboard(fakeBlob, fakeClipboard, FakeClipboardItem);
  assert.equal(okRes.ok, true);
  assert.equal(writtenItems.length, 1);
  assert.equal(writtenItems[0].map['image/png'], fakeBlob);

  const unsupportedRes = await copyPngBlobToClipboard(fakeBlob, null, undefined);
  assert.equal(unsupportedRes.ok, false);
  assert.equal(unsupportedRes.reason, 'unsupported');
});

test('buildDesktopShareBannerCopy produces clear persistent guidance for copied and downloaded states', () => {
  const copied = buildDesktopShareBannerCopy({
    appName: 'Facebook',
    clipboardCopied: true,
    downloaded: false,
  });
  assert.equal(copied.mode, 'copied');
  assert.equal(copied.showSaveFallback, true);
  assert.ok(copied.message.includes('Ctrl + V'));
  assert.ok(copied.message.includes('Facebook'));

  const downloaded = buildDesktopShareBannerCopy({
    appName: 'Instagram',
    clipboardCopied: false,
    downloaded: true,
  });
  assert.equal(downloaded.mode, 'downloaded');
  assert.equal(downloaded.showSaveFallback, false);
  assert.ok(downloaded.message.includes('downloaded'));
  assert.ok(downloaded.message.includes('Instagram'));
});

