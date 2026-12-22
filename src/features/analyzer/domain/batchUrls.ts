import { hasValidOptionalPort, isBlockedLocalOrInternalHost } from '../../../shared/lib/safeUrl.ts';

export const MAX_BATCH_URLS = 500;

const VALID_BATCH_URL_REGEX =
  /^https?:\/\/(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}(?::\d{1,5})?(?:[/?#][^\s]*)?$/i;

export function extractBatchUrls(raw: string): string[] {
  if (!raw || typeof raw !== 'string') return [];

  const urls: string[] = [];
  const seen = new Set<string>();

  for (const line of raw.split(/\r?\n/)) {
    if (urls.length >= MAX_BATCH_URLS) break;
    const trimmedLine = line.trim();
    if (!trimmedLine || trimmedLine.startsWith('#')) continue;

    for (const token of trimmedLine.split(/\s+/)) {
      if (urls.length >= MAX_BATCH_URLS) break;
      const cleaned = token
        .trim()
        .replace(/^[<("']+/, '')
        .replace(/[.,;)\]}>"']+$/, '');
      if (!cleaned || !VALID_BATCH_URL_REGEX.test(cleaned)) continue;
      try {
        const parsed = new URL(cleaned);
        if (
          (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
          parsed.hostname &&
          !parsed.username &&
          !parsed.password &&
          hasValidOptionalPort(parsed) &&
          !isBlockedLocalOrInternalHost(parsed.hostname)
        ) {
          if (!seen.has(cleaned)) {
            seen.add(cleaned);
            urls.push(cleaned);
          }
        }
      } catch {
        // ignore invalid URL tokens
      }
    }
  }

  return urls;
}

export function deriveFallbackTitleFromUrl(url: string, index?: number): string {
  try {
    const parsed = new URL(url);
    const vParam = parsed.searchParams.get('v');
    if (vParam) return `Video ${vParam}`;
    const lastSegment = parsed.pathname
      .split('/')
      .filter(Boolean)
      .pop();
    if (lastSegment) {
      return decodeURIComponent(lastSegment).replace(/[-_]+/g, ' ').slice(0, 80);
    }
    return parsed.hostname;
  } catch {
    return typeof index === 'number' ? `Link ${index + 1}` : url;
  }
}
