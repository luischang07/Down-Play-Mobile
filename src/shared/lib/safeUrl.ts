const FORBIDDEN_OBJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function isForbiddenObjectKey(key: string): boolean {
  return FORBIDDEN_OBJECT_KEYS.has(key);
}

function isBlockedIpv4(host: string): boolean {
  const parts = host.split('.');
  if (parts.length !== 4) return false;
  const octets: number[] = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return false;
    const n = Number(part);
    if (!Number.isInteger(n) || n < 0 || n > 255) return false;
    octets.push(n);
  }
  const [a, b] = octets;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  return false;
}

function isBlockedIpv6(rawHost: string): boolean {
  const host = rawHost.replace(/^\[|\]$/g, '').toLowerCase();
  if (!host.includes(':')) return false;
  if (
    host === '::1' ||
    host === '::' ||
    host === '0:0:0:0:0:0:0:1' ||
    host === '0:0:0:0:0:0:0:0'
  ) {
    return true;
  }
  // Link-local fe80::/10 or Unique Local fc00::/7
  if (/^fe[89ab][0-9a-f]:/i.test(host) || /^f[cd][0-9a-f]{2}:/i.test(host)) {
    return true;
  }
  // IPv4-mapped IPv6 addresses: ::ffff:127.0.0.1 or ::ffff:7f00:1
  if (host.startsWith('::ffff:')) {
    const mapped = host.slice('::ffff:'.length);
    if (isBlockedIpv4(mapped)) return true;
    const hexMatch = /^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(mapped);
    if (hexMatch) {
      const hi = parseInt(hexMatch[1], 16);
      const lo = parseInt(hexMatch[2], 16);
      const dotted = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
      if (isBlockedIpv4(dotted)) return true;
    }
  }
  return false;
}

export function isBlockedLocalOrInternalHost(hostname: string): boolean {
  if (!hostname || typeof hostname !== 'string') return true;
  const normalized = hostname.trim().toLowerCase().replace(/\.+$/, '');
  if (!normalized) return true;

  if (
    normalized === 'localhost' ||
    normalized.endsWith('.localhost') ||
    normalized.endsWith('.local') ||
    normalized.endsWith('.internal')
  ) {
    return true;
  }

  if (isBlockedIpv4(normalized)) return true;
  if (isBlockedIpv6(normalized)) return true;

  return false;
}

export function hasValidOptionalPort(parsed: URL): boolean {
  if (!parsed.port) return true;
  if (!/^\d{1,5}$/.test(parsed.port)) return false;
  const portNum = Number(parsed.port);
  return Number.isInteger(portNum) && portNum >= 1 && portNum <= 65535;
}

function hasControlChars(str: string): boolean {
  return /[\u0000-\u001f\u007f]/.test(str);
}

/**
 * Validates thumbnail/artwork URLs before storing or rendering in <img>.
 * Allows: https:, http://local-media.localhost/, local-media://, asset:, http://asset.localhost/
 */
export function isSafeMediaImageUrl(url: unknown): boolean {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed || hasControlChars(trimmed)) return false;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }

  if (parsed.username || parsed.password) return false;

  if (parsed.protocol === 'https:') {
    return Boolean(parsed.hostname) && hasValidOptionalPort(parsed) && !isBlockedLocalOrInternalHost(parsed.hostname);
  }
  if (parsed.protocol === 'http:') {
    const host = parsed.hostname.toLowerCase();
    return (host === 'local-media.localhost' || host === 'asset.localhost') && parsed.port === '';
  }
  if (parsed.protocol === 'local-media:' || parsed.protocol === 'asset:') {
    return true;
  }

  return false;
}

/**
 * Restricts local sidecar fetch() targets (subtitles, .lrc lyrics).
 * Allows ONLY: http://local-media.localhost/, local-media://, or relative /api/
 */
export function isSafeLocalSidecarUrl(url: unknown): boolean {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed || hasControlChars(trimmed)) return false;

  if (trimmed.startsWith('/api/') && !trimmed.startsWith('//')) {
    try {
      const resolved = new URL(trimmed, 'http://local-media.localhost');
      return resolved.origin === 'http://local-media.localhost' && resolved.pathname.startsWith('/api/');
    } catch {
      return false;
    }
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }

  if (parsed.username || parsed.password) return false;

  if (parsed.protocol === 'http:') {
    return parsed.hostname.toLowerCase() === 'local-media.localhost' && parsed.port === '';
  }
  if (parsed.protocol === 'local-media:') {
    return true;
  }

  return false;
}

/**
 * Validates persisted backend serverUrl (allows http/https including localhost, rejects credentials and unsafe schemes).
 */
export function isSafeServerUrl(url: unknown): boolean {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed || hasControlChars(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    if (!parsed.hostname || parsed.username || parsed.password) return false;
    return hasValidOptionalPort(parsed);
  } catch {
    return false;
  }
}

export const YOUTUBE_VIDEO_ID_RE = /^[a-zA-Z0-9_-]{11}$/;

export function isValidYouTubePreview(url: string, videoId?: string): boolean {
  if (!videoId || !YOUTUBE_VIDEO_ID_RE.test(videoId)) return false;
  if (!url || typeof url !== 'string') return false;
  try {
    const parsed = new URL(url.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    if (parsed.username || parsed.password) return false;
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    return host === 'youtube.com' || host.endsWith('.youtube.com') || host === 'youtu.be';
  } catch {
    return false;
  }
}

export type LoginProvider = 'youtube' | 'spotify' | 'amazon' | 'apple' | 'site';

const CANONICAL_LOGIN_URLS: Record<LoginProvider, string> = {
  youtube: 'https://accounts.google.com/ServiceLogin?service=youtube',
  spotify: 'https://accounts.spotify.com/en/login',
  amazon: 'https://music.amazon.com/',
  apple: 'https://music.apple.com/',
  site: 'https://www.youtube.com/',
};

const AMAZON_LOGIN_HOST_RE =
  /^(?:music\.|www\.|(?:na|eu)\.account\.)?amazon\.(?:com|es|com\.mx|co\.uk|de|fr|it|co\.jp|ca|com\.br|in|com\.au)$/;

function matchesLoginHost(provider: LoginProvider, host: string): boolean {
  switch (provider) {
    case 'youtube':
      return (
        host === 'accounts.google.com' ||
        host === 'youtube.com' ||
        host.endsWith('.youtube.com') ||
        host === 'youtu.be'
      );
    case 'spotify':
      return (
        host === 'open.spotify.com' ||
        host === 'accounts.spotify.com' ||
        host === 'spotify.com' ||
        host.endsWith('.spotify.com')
      );
    case 'amazon':
      return AMAZON_LOGIN_HOST_RE.test(host);
    case 'apple':
      return (
        host === 'music.apple.com' ||
        host === 'idmsa.apple.com' ||
        host === 'appleid.apple.com' ||
        host === 'account.apple.com'
      );
    case 'site':
      return !isBlockedLocalOrInternalHost(host);
    default:
      return false;
  }
}

export function isValidLoginProvider(provider: unknown): provider is LoginProvider {
  return (
    provider === 'youtube' ||
    provider === 'spotify' ||
    provider === 'amazon' ||
    provider === 'apple' ||
    provider === 'site'
  );
}

/**
 * Validates that a login browser URL uses https:, has no credentials or non-default port,
 * and matches the provider's allowlisted domains. Falls back to the provider's canonical login URL.
 */
export function resolveSafeLoginBrowserUrl(provider: LoginProvider, rawUrl: string): string {
  const fallback = CANONICAL_LOGIN_URLS[provider];
  if (typeof rawUrl !== 'string') return fallback;
  const trimmed = rawUrl.trim();
  if (!trimmed || hasControlChars(trimmed)) return fallback;

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return fallback;
    if (parsed.username || parsed.password) return fallback;
    if (parsed.port !== '') return fallback;
    const host = parsed.hostname.toLowerCase();
    if (!matchesLoginHost(provider, host)) return fallback;
    return trimmed;
  } catch {
    return fallback;
  }
}
