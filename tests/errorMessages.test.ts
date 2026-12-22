import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyAppError, localizeAppError } from '../src/shared/lib/errorMessages.ts';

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
