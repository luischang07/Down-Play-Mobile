export type ExternalPlaylistSource = 'spotify' | 'amazon' | 'apple' | 'deezer';

const AMAZON_MUSIC_HOST_RE = /^music\.amazon\.(?:com|es|com\.mx|co\.uk|de|fr|it|co\.jp|ca|com\.br|in|com\.au)$/;

const SPOTIFY_PATH_RE = /^\/(?:(?:intl-[a-z0-9-]+|user\/[^/]+)\/)?(?:playlist|album)\/[^/]+(?:\/.*)?$/i;
const AMAZON_PATH_RE = /^\/(?:(?:my|[a-z]{2}(?:-[a-z]{2})?)\/)?(?:user-playlists|playlists|albums)\/[^/]+(?:\/.*)?$/i;
const APPLE_PATH_RE = /^\/(?:(?:[a-z]{2}|library)\/)?(?:playlist|album)\/[^/]+(?:\/.*)?$/i;
const DEEZER_PATH_RE = /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?(?:playlist|album)\/[^/]+(?:\/.*)?$/i;

export function detectExternalPlaylistSource(rawUrl: string): ExternalPlaylistSource | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!/^https:\/\//i.test(trimmed) || /[\u0000-\u001f\u007f]/.test(trimmed)) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:') return null;
  if (parsed.username || parsed.password) return null;
  if (parsed.port !== '') return null;

  const host = parsed.hostname.toLowerCase();
  const path = parsed.pathname;

  if (host === 'open.spotify.com' && SPOTIFY_PATH_RE.test(path)) {
    return 'spotify';
  }
  if (AMAZON_MUSIC_HOST_RE.test(host) && AMAZON_PATH_RE.test(path)) {
    return 'amazon';
  }
  if (host === 'music.apple.com' && APPLE_PATH_RE.test(path)) {
    return 'apple';
  }
  if (
    (host === 'deezer.com' || host === 'www.deezer.com' || host === 'api.deezer.com') &&
    DEEZER_PATH_RE.test(path)
  ) {
    return 'deezer';
  }

  return null;
}
