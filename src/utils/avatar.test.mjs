import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_AVATAR_FILE_BYTES,
  isSafeAvatarUrl,
  renderUserAvatar,
  validateAvatarFile,
} from './avatar.js';

test('isSafeAvatarUrl permits https URLs and raster base64 data URLs only', () => {
  assert.equal(isSafeAvatarUrl('https://example.supabase.co/storage/v1/object/public/avatars/u1/avatar.webp?t=123'), true);
  assert.equal(isSafeAvatarUrl('data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA='), true);
  assert.equal(isSafeAvatarUrl('data:image/png;base64,iVBORw0KGgo='), true);
  assert.equal(isSafeAvatarUrl('data:image/jpeg;base64,/9j/4AAQSkZJRg=='), true);

  // Reject unsafe schemes, SVGs, HTML, and malformed URLs
  assert.equal(isSafeAvatarUrl(''), false);
  assert.equal(isSafeAvatarUrl(null), false);
  assert.equal(isSafeAvatarUrl('javascript:alert(1)'), false);
  assert.equal(isSafeAvatarUrl('http://insecure.example.com/a.png'), false);
  assert.equal(isSafeAvatarUrl('data:image/svg+xml;base64,PHN2Zz48L3N2Zz4='), false);
  assert.equal(isSafeAvatarUrl('data:text/html;base64,PHNjcmlwdD48L3NjcmlwdD4='), false);
  assert.equal(isSafeAvatarUrl('data:image/png;base64,<script>alert(1)</script>'), false);
});

test('validateAvatarFile enforces allowed MIME types and 5MB cap', () => {
  assert.equal(validateAvatarFile({ type: 'image/jpeg', size: 120_000 }).valid, true);
  assert.equal(validateAvatarFile({ type: 'image/png', size: 500_000 }).valid, true);
  assert.equal(validateAvatarFile({ type: 'image/webp', size: MAX_AVATAR_FILE_BYTES }).valid, true);

  const svgRes = validateAvatarFile({ type: 'image/svg+xml', size: 1024 });
  assert.equal(svgRes.valid, false);
  assert.match(svgRes.error, /JPEG, PNG, or WebP/i);

  const tooBig = validateAvatarFile({ type: 'image/png', size: MAX_AVATAR_FILE_BYTES + 1 });
  assert.equal(tooBig.valid, false);
  assert.match(tooBig.error, /5 MB/i);

  const emptyFile = validateAvatarFile({ type: 'image/png', size: 0 });
  assert.equal(emptyFile.valid, false);
});

test('renderUserAvatar renders uploaded photo with safe fallback and falls back to initials when unset or unsafe', () => {
  const safeUrl = 'https://cdn.example.com/avatars/user-1/avatar.webp?t=99';
  const htmlWithPhoto = renderUserAvatar(
    { name: 'Samira Sen', avatarInitials: 'SS', avatarUrl: safeUrl },
    { sizeClass: 'w-16 h-16', roundedClass: 'rounded-2xl' }
  );
  assert.match(htmlWithPhoto, /<img[^>]+src="https:\/\/cdn\.example\.com\/avatars\/user-1\/avatar\.webp\?t=99"/);
  assert.match(htmlWithPhoto, /object-cover/);
  assert.match(htmlWithPhoto, /SS/); // hidden onerror fallback initials

  const htmlInitialsOnly = renderUserAvatar(
    { name: 'Samira Sen', avatarInitials: 'SS', avatarUrl: '' },
    { sizeClass: 'w-16 h-16' }
  );
  assert.doesNotMatch(htmlInitialsOnly, /<img/);
  assert.match(htmlInitialsOnly, />SS</);

  // Unsafe URL is ignored and safely falls back to initials
  const htmlUnsafe = renderUserAvatar({
    name: 'Samira Sen',
    avatarInitials: 'SS',
    avatarUrl: 'javascript:alert(1)',
  });
  assert.doesNotMatch(htmlUnsafe, /javascript:/);
  assert.doesNotMatch(htmlUnsafe, /<img/);
  assert.match(htmlUnsafe, />SS</);

  // FitJourney silhouette fallback when no photo is uploaded
  const htmlFallbackImg = renderUserAvatar(
    { name: 'Alex Mercer', avatarInitials: 'AM', avatarUrl: '' },
    { fallbackImageUrl: 'data:image/svg+xml;utf8,%3Csvg%3E%3C/svg%3E' }
  );
  assert.match(htmlFallbackImg, /<img[^>]+data:image\/svg\+xml/);
});
