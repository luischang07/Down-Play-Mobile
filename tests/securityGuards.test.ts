import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isSupportedAutoPasteUrl,
  validateMediaUrl,
} from '../src/features/analyzer/domain/supportedPlatforms.ts';
import {
  extractBatchUrls,
  MAX_BATCH_URLS,
} from '../src/features/analyzer/domain/batchUrls.ts';
import { detectExternalPlaylistSource } from '../src/features/playlist-import/domain/externalPlaylistUrl.ts';
import {
  isBlockedLocalOrInternalHost,
  isSafeLocalSidecarUrl,
  isSafeMediaImageUrl,
  isSafeServerUrl,
  isValidYouTubePreview,
  resolveSafeLoginBrowserUrl,
} from '../src/shared/lib/safeUrl.ts';
import {
  parseOrderMap,
  serializeOrderMapToJson,
} from '../src/features/library/domain/playlistOrder.ts';
import {
  loadPlaybackPosition,
  PLAYBACK_PROGRESS_KEY,
  savePlaybackPosition,
} from '../src/infrastructure/storage/playbackProgress.ts';
import {
  sanitizePersistedDownloadTask,
  sanitizePersistedSettings,
} from '../src/shared/lib/storageSanitizers.ts';
import type { AppSettings } from '../src/shared/types/index.ts';

function createMemoryStorage(initial?: Record<string, string>): Storage {
  const store = new Map<string, string>(Object.entries(initial ?? {}));
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

test('supportedPlatforms rejects embedded credentials, invalid ports, and local/internal hosts', () => {
  const dangerous = [
    'https://user:pass@www.youtube.com/watch?v=dQw4w9WgXcQ',
    'https://token@youtu.be/dQw4w9WgXcQ',
    'https://www.youtube.com:0/watch?v=dQw4w9WgXcQ',
    'https://www.youtube.com:99999/watch?v=dQw4w9WgXcQ',
    'http://localhost/watch?v=1',
    'https://sub.localhost/watch?v=1',
    'https://nas.local/video.mp4',
    'https://media.internal/video.mp4',
    'http://127.0.0.1/watch?v=1',
    'http://127.0.1.1:8080/video',
    'http://0.0.0.0/video',
    'http://[::1]/video',
    'http://169.254.169.254/latest/meta-data',
    'http://10.0.0.1/video',
    'http://192.168.1.1/video',
    'http://172.16.0.1/video',
    'http://172.31.255.254/video',
  ];

  for (const url of dangerous) {
    assert.equal(validateMediaUrl(url).valid, false, `validateMediaUrl should reject ${url}`);
    assert.equal(isSupportedAutoPasteUrl(url), false, `isSupportedAutoPasteUrl should reject ${url}`);
  }
});

test('extractBatchUrls rejects unsafe URLs and enforces MAX_BATCH_URLS cap', () => {
  const mixed = [
    'https://user:pass@www.youtube.com/watch?v=abc111',
    'http://127.0.0.1/secret',
    'https://printer.local/file.mp4',
    'https://svc.internal/item',
    'https://sub.localhost/item',
    'https://www.youtube.com:0/watch?v=zero',
    'https://www.youtube.com:70000/watch?v=high',
    'https://www.youtube.com/watch?v=valid111',
  ].join('\n');

  assert.deepEqual(extractBatchUrls(mixed), ['https://www.youtube.com/watch?v=valid111']);

  const huge = Array.from(
    { length: MAX_BATCH_URLS + 75 },
    (_, i) => `https://www.youtube.com/watch?v=vid${String(i).padStart(8, '0')}`
  ).join('\n');

  const extracted = extractBatchUrls(huge);
  assert.equal(extracted.length, MAX_BATCH_URLS);
  assert.equal(extracted[0], 'https://www.youtube.com/watch?v=vid00000000');
  assert.equal(
    extracted[MAX_BATCH_URLS - 1],
    `https://www.youtube.com/watch?v=vid${String(MAX_BATCH_URLS - 1).padStart(8, '0')}`
  );
});

test('detectExternalPlaylistSource validates host, https, credentials, port, and anchored paths', () => {
  assert.equal(
    detectExternalPlaylistSource('https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M'),
    'spotify'
  );
  assert.equal(
    detectExternalPlaylistSource('https://open.spotify.com/intl-es/album/123456'),
    'spotify'
  );
  assert.equal(
    detectExternalPlaylistSource('https://open.spotify.com/user/demo/playlist/123456'),
    'spotify'
  );
  assert.equal(
    detectExternalPlaylistSource('https://music.amazon.es/playlists/B012345678'),
    'amazon'
  );
  assert.equal(
    detectExternalPlaylistSource('https://music.amazon.com/user-playlists/abc123'),
    'amazon'
  );
  assert.equal(
    detectExternalPlaylistSource('https://music.apple.com/us/playlist/top-hits/pl.12345'),
    'apple'
  );
  assert.equal(
    detectExternalPlaylistSource('https://www.deezer.com/es/playlist/908622995'),
    'deezer'
  );

  const rejected = [
    'http://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M',
    'https://user:pass@open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M',
    'https://open.spotify.com:8443/playlist/37i9dQZF1DXcBWIGoYBM5M',
    'https://music.apple.com:8443/us/playlist/top/pl.123',
    'https://open.spotify.com/evil/nested/playlist/12345',
    'https://open.spotify.com/playlist/',
    'https://music.amazon.com/foo/bar/playlists/123',
    'https://evil.com/open.spotify.com/playlist/123',
  ];
  for (const url of rejected) {
    assert.equal(detectExternalPlaylistSource(url), null, `Should reject ${url}`);
  }
});

test('safeUrl helpers validate image URLs, local sidecar URLs, server URLs, YouTube previews, and login URLs', () => {
  // isBlockedLocalOrInternalHost
  assert.equal(isBlockedLocalOrInternalHost('localhost'), true);
  assert.equal(isBlockedLocalOrInternalHost('app.localhost'), true);
  assert.equal(isBlockedLocalOrInternalHost('printer.local'), true);
  assert.equal(isBlockedLocalOrInternalHost('db.internal'), true);
  assert.equal(isBlockedLocalOrInternalHost('127.0.0.1'), true);
  assert.equal(isBlockedLocalOrInternalHost('0.0.0.0'), true);
  assert.equal(isBlockedLocalOrInternalHost('[::1]'), true);
  assert.equal(isBlockedLocalOrInternalHost('[::ffff:127.0.0.1]'), true);
  assert.equal(isBlockedLocalOrInternalHost('169.254.169.254'), true);
  assert.equal(isBlockedLocalOrInternalHost('10.1.2.3'), true);
  assert.equal(isBlockedLocalOrInternalHost('192.168.0.10'), true);
  assert.equal(isBlockedLocalOrInternalHost('172.16.0.1'), true);
  assert.equal(isBlockedLocalOrInternalHost('172.31.0.1'), true);
  assert.equal(isBlockedLocalOrInternalHost('172.15.0.1'), false);
  assert.equal(isBlockedLocalOrInternalHost('172.32.0.1'), false);
  assert.equal(isBlockedLocalOrInternalHost('i.ytimg.com'), false);

  // isSafeMediaImageUrl
  assert.equal(isSafeMediaImageUrl('https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg'), true);
  assert.equal(isSafeMediaImageUrl('http://local-media.localhost/file/cover.jpg'), true);
  assert.equal(isSafeMediaImageUrl('local-media://file/cover.jpg'), true);
  assert.equal(isSafeMediaImageUrl('asset://localhost/cover.jpg'), true);
  assert.equal(isSafeMediaImageUrl('http://asset.localhost/cover.jpg'), true);
  assert.equal(isSafeMediaImageUrl('javascript:alert(1)'), false);
  assert.equal(isSafeMediaImageUrl('file:///etc/passwd'), false);
  assert.equal(isSafeMediaImageUrl('data:image/svg+xml,<svg/>'), false);
  assert.equal(isSafeMediaImageUrl('http://example.com/thumb.jpg'), false);
  assert.equal(isSafeMediaImageUrl('https://127.0.0.1/thumb.jpg'), false);
  assert.equal(isSafeMediaImageUrl('https://user:pass@i.ytimg.com/a.jpg'), false);

  // isSafeLocalSidecarUrl
  assert.equal(isSafeLocalSidecarUrl('http://local-media.localhost/file/sub.vtt'), true);
  assert.equal(isSafeLocalSidecarUrl('local-media://file/song.lrc'), true);
  assert.equal(isSafeLocalSidecarUrl('/api/sidecar?path=song.lrc'), true);
  assert.equal(isSafeLocalSidecarUrl('https://evil.example/sub.vtt'), false);
  assert.equal(isSafeLocalSidecarUrl('//evil.example/api/sub.vtt'), false);
  assert.equal(isSafeLocalSidecarUrl('http://local-media.localhost:8080/file/sub.vtt'), false);
  assert.equal(isSafeLocalSidecarUrl('file:///sdcard/song.lrc'), false);
  assert.equal(isSafeLocalSidecarUrl('javascript:alert(1)'), false);

  // isSafeServerUrl
  assert.equal(isSafeServerUrl('http://localhost:4000'), true);
  assert.equal(isSafeServerUrl('https://api.example.com'), true);
  assert.equal(isSafeServerUrl('javascript:alert(1)'), false);
  assert.equal(isSafeServerUrl('file:///tmp/x'), false);
  assert.equal(isSafeServerUrl('https://user:pass@example.com'), false);

  // isValidYouTubePreview
  assert.equal(isValidYouTubePreview('https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'dQw4w9WgXcQ'), true);
  assert.equal(isValidYouTubePreview('https://youtu.be/dQw4w9WgXcQ', 'dQw4w9WgXcQ'), true);
  assert.equal(isValidYouTubePreview('https://vimeo.com/12345678901', '12345678901'), false);
  assert.equal(isValidYouTubePreview('https://www.youtube.com/watch?v=bad', '../evil'), false);
  assert.equal(isValidYouTubePreview('https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'short'), false);

  // resolveSafeLoginBrowserUrl
  assert.equal(
    resolveSafeLoginBrowserUrl('spotify', 'https://open.spotify.com/playlist/123'),
    'https://open.spotify.com/playlist/123'
  );
  assert.equal(
    resolveSafeLoginBrowserUrl('spotify', 'https://evil.com/phish'),
    'https://accounts.spotify.com/en/login'
  );
  assert.equal(
    resolveSafeLoginBrowserUrl('youtube', 'http://accounts.google.com/ServiceLogin'),
    'https://accounts.google.com/ServiceLogin?service=youtube'
  );
  assert.equal(
    resolveSafeLoginBrowserUrl('apple', 'https://user:pass@music.apple.com/us/playlist/a/pl.1'),
    'https://music.apple.com/'
  );
  assert.equal(
    resolveSafeLoginBrowserUrl('amazon', 'https://music.amazon.es/playlists/B0123'),
    'https://music.amazon.es/playlists/B0123'
  );
  assert.equal(
    resolveSafeLoginBrowserUrl('amazon', 'https://music.amazon.com:8443/playlists/B0123'),
    'https://music.amazon.com/'
  );
});

test('parseOrderMap and playbackProgress block prototype pollution keys', () => {
  const validMap = parseOrderMap('{"Song A.mp3": 1, "Song B.mp3": 2}');
  assert.ok(validMap);
  assert.equal(Object.getPrototypeOf(validMap), null);
  assert.equal(validMap['song a.mp3'], 1);
  assert.equal(
    serializeOrderMapToJson(validMap),
    '{\n  "song a.mp3": 1,\n  "song b.mp3": 2\n}\n'
  );

  assert.equal(parseOrderMap('{"__proto__": 1, "a.mp3": 2}'), null);
  assert.equal(parseOrderMap('{"constructor": 1}'), null);
  assert.equal(parseOrderMap('{"prototype": 1}'), null);
  assert.equal(parseOrderMap('{"CONSTRUCTOR": 1}'), null);

  const originalStorage = (globalThis as any).localStorage;
  (globalThis as any).localStorage = createMemoryStorage({
    [PLAYBACK_PROGRESS_KEY]:
      '{"__proto__":{"polluted":true},"constructor":{"currentTime":50,"duration":100,"updatedAt":1},"c:/a.mp3":{"currentTime":30,"duration":120,"updatedAt":2}}',
  });
  try {
    assert.equal(loadPlaybackPosition('__proto__'), null);
    assert.equal(loadPlaybackPosition('constructor'), null);
    const valid = loadPlaybackPosition('C:\\a.mp3');
    assert.ok(valid);
    assert.equal(valid.currentTime, 30);

    savePlaybackPosition('__proto__', 45, 200);
    savePlaybackPosition('prototype', 45, 200);
    assert.equal(({} as any).polluted, undefined);
  } finally {
    (globalThis as any).localStorage = originalStorage;
  }
});

test('storageSanitizers drop unknown keys and unsafe URLs on hydration', () => {
  const defaults: AppSettings = {
    theme: 'system',
    language: 'es',
    downloadPath: '',
    serverUrl: 'http://localhost:4000',
    maxConcurrentDownloads: 5,
    speedLimit: 'unlimited',
    embedMetadata: true,
    resumePlayback: 'non-music',
    sponsorBlock: 'off',
    cookiesBrowser: 'none',
    publicStorage: true,
    wifiOnlyDownloads: false,
  };

  const hydrated = sanitizePersistedSettings(
    JSON.parse(
      '{"theme":"oled","serverUrl":"javascript:alert(1)","maxConcurrentDownloads":99,"injectedEvil":true,"__proto__":{"pwned":true}}'
    ),
    defaults
  );
  assert.equal(hydrated.theme, 'oled');
  assert.equal(hydrated.serverUrl, 'http://localhost:4000');
  assert.equal(hydrated.maxConcurrentDownloads, 15);
  assert.equal('injectedEvil' in hydrated, false);
  assert.equal(({} as any).pwned, undefined);

  // Queue task rejects unsafe media URL and strips unsafe thumbnail
  assert.equal(
    sanitizePersistedDownloadTask(
      { id: '1', url: 'javascript:alert(1)', title: 'x', format: 'video', quality: 'best', status: 'pending', progress: 0, createdAt: 1 },
      { requireMediaUrl: true }
    ),
    null
  );

  const validQueueTask = sanitizePersistedDownloadTask(
    {
      id: '2',
      url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      title: 'Demo',
      thumbnail: 'javascript:alert(1)',
      format: 'video',
      quality: 'best',
      status: 'pending',
      progress: 40,
      createdAt: 1000,
      extraInjected: 'drop-me',
    },
    { requireMediaUrl: true }
  );
  assert.ok(validQueueTask);
  assert.equal(validQueueTask.thumbnail, '');
  assert.equal('extraInjected' in validQueueTask, false);

  // Minimized local library task allows empty url when requireFilePath is true
  const localTask = sanitizePersistedDownloadTask(
    {
      id: 'local-1',
      url: 'file:///evil',
      filePath: '/storage/emulated/0/Music/song.mp3',
      title: 'Local Song',
      thumbnail: 'http://local-media.localhost/file/cover.jpg',
      format: 'audio',
      quality: 'best',
      status: 'completed',
      progress: 100,
      createdAt: 2000,
    },
    { requireFilePath: true }
  );
  assert.ok(localTask);
  assert.equal(localTask.url, '');
  assert.equal(localTask.thumbnail, 'http://local-media.localhost/file/cover.jpg');
});
