import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyAppError,
  detectAuthPromptTarget,
  localizeAppError,
} from '../src/shared/lib/errorMessages.ts';

test('classifies Android DNS/offline, 403, auth, and I/O closed file errors cleanly', () => {
  assert.equal(
    classifyAppError('Unable to download API page: [Errno 7] No address associated with hostname'),
    'ERR_NO_INTERNET'
  );
  assert.equal(classifyAppError('ERROR: unable to download video data: HTTP Error 403: Forbidden'), 'ERR_FORBIDDEN');
  assert.equal(classifyAppError('ValueError: I/O operation on closed file'), 'ERR_ENGINE_IO');
  assert.equal(classifyAppError("Sign in to confirm you're not a bot"), 'ERR_YT_AUTH_REQUIRED');
});

test('localizes errors across languages and hides raw technical tracebacks', () => {
  const esOffline = localizeAppError(
    'Unable to download API page: [Errno 7] No address associated with hostname',
    'es'
  );
  assert.match(esOffline, /Sin conexión a internet/i);
  assert.ok(!esOffline.includes('Errno 7'));

  const jaForbidden = localizeAppError('HTTP Error 403: Forbidden', 'ja');
  assert.match(jaForbidden, /403/);
  assert.ok(!jaForbidden.includes('HTTP Error'));

  const frClosed = localizeAppError('I/O operation on closed file', 'fr');
  assert.ok(!frClosed.includes('closed file'));

  const koUnknown = localizeAppError('Traceback (most recent call last):\n  File "yt_dlp/__main__.py"', 'ko');
  assert.ok(!koUnknown.includes('Traceback'));
});

test('does not suggest YouTube sign-in for non-YouTube URLs like TikTok', () => {
  const tiktokUrl = 'https://www.tiktok.com/@user/video/1234567890';
  assert.equal(classifyAppError('HTTP Error 403: Forbidden', tiktokUrl), 'ERR_FORBIDDEN_GENERIC');
  assert.equal(classifyAppError('ERROR: [TikTok] 123: HTTP Error 403: Forbidden'), 'ERR_FORBIDDEN_GENERIC');
  assert.equal(classifyAppError('Login required to view this video', tiktokUrl), 'ERR_AUTH_REQUIRED');
  assert.equal(
    classifyAppError(
      'This post may not be comfortable for some audiences. Log in for access. Use --cookies-from-browser or --cookies for the authentication.',
      tiktokUrl
    ),
    'ERR_AUTH_REQUIRED'
  );

  const esMsg = localizeAppError('HTTP Error 403: Forbidden', 'es', 'ERR_GENERIC_DOWNLOAD', tiktokUrl);
  assert.match(esMsg, /403/);
  assert.ok(!/youtube/i.test(esMsg));

  const ytMsg = localizeAppError(
    'HTTP Error 403: Forbidden',
    'en',
    'ERR_GENERIC_DOWNLOAD',
    'https://youtu.be/eHHQaoEW30Q'
  );
  assert.match(ytMsg, /YouTube/i);
});

test('detectAuthPromptTarget returns site-specific login target for auth gates', () => {
  const tiktokPrompt = detectAuthPromptTarget(
    'This post may not be comfortable for some audiences. Log in for access.',
    'https://www.tiktok.com/@user/video/123'
  );
  assert.deepEqual(tiktokPrompt, {
    domain: 'tiktok.com',
    label: 'TikTok',
    loginUrl: 'https://www.tiktok.com/login',
  });

  const ytPrompt = detectAuthPromptTarget(
    "Sign in to confirm you're not a bot",
    'https://youtu.be/eHHQaoEW30Q'
  );
  assert.equal(ytPrompt?.domain, 'youtube.com');
  assert.equal(ytPrompt?.label, 'YouTube');

  assert.equal(
    detectAuthPromptTarget('No internet connection', 'https://www.tiktok.com/@user/video/123'),
    null
  );
});
