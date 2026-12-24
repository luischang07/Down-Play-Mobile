import type {
  AppSettings,
  CookiesBrowser,
  DownloadFormat,
  DownloadTask,
  ResumePlaybackMode,
  SponsorBlockMode,
  VideoCodec,
} from '../types/index.ts';
import { normalizeLanguage } from '../i18n/translations.ts';
import { normalizeThemeMode, sanitizeCustomTheme, sanitizeSavedCustomThemes } from './theme.ts';
import { isSafeMediaImageUrl, isSafeServerUrl } from './safeUrl.ts';
import { validateMediaUrl } from '../../features/analyzer/domain/supportedPlatforms.ts';

const VALID_RESUME_MODES = new Set<ResumePlaybackMode>(['off', 'non-music', 'on']);
const VALID_SPONSOR_MODES = new Set<SponsorBlockMode>(['off', 'sponsor', 'music', 'all']);
const VALID_COOKIES_BROWSERS = new Set<CookiesBrowser>([
  'none',
  'chrome',
  'edge',
  'firefox',
  'brave',
  'opera',
]);
const VALID_CODECS = new Set<VideoCodec>(['AV1', 'VP9', 'H264']);
const VALID_TASK_STATUSES = new Set<DownloadTask['status']>([
  'pending',
  'downloading',
  'paused',
  'completed',
  'error',
  'cancelled',
]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function asSafeOptionalString(value: unknown, maxLen = 2048): string | undefined {
  if (typeof value !== 'string') return undefined;
  if (value.includes('\0')) return undefined;
  return value.length > maxLen ? value.slice(0, maxLen) : value;
}

function asSafeOptionalFiniteNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

export function sanitizePersistedSettings(raw: unknown, defaults: AppSettings): AppSettings {
  if (!isPlainObject(raw)) return { ...defaults };

  const rawConc = Number(raw.maxConcurrentDownloads);
  const normalizedConc =
    Number.isFinite(rawConc) && rawConc > 0
      ? Math.min(15, Math.round(rawConc))
      : rawConc === 0
        ? 15
        : defaults.maxConcurrentDownloads;

  const downloadPath =
    typeof raw.downloadPath === 'string' && !raw.downloadPath.includes('\0')
      ? raw.downloadPath.slice(0, 1024)
      : defaults.downloadPath;

  const serverUrl =
    typeof raw.serverUrl === 'string' && isSafeServerUrl(raw.serverUrl)
      ? raw.serverUrl.trim()
      : defaults.serverUrl;

  const speedLimit =
    typeof raw.speedLimit === 'string' && !raw.speedLimit.includes('\0') && raw.speedLimit.length <= 32
      ? raw.speedLimit
      : defaults.speedLimit;

  const resumePlayback =
    typeof raw.resumePlayback === 'string' && VALID_RESUME_MODES.has(raw.resumePlayback as ResumePlaybackMode)
      ? (raw.resumePlayback as ResumePlaybackMode)
      : defaults.resumePlayback;

  const sponsorBlock =
    typeof raw.sponsorBlock === 'string' && VALID_SPONSOR_MODES.has(raw.sponsorBlock as SponsorBlockMode)
      ? (raw.sponsorBlock as SponsorBlockMode)
      : defaults.sponsorBlock;

  const cookiesBrowser =
    typeof raw.cookiesBrowser === 'string' && VALID_COOKIES_BROWSERS.has(raw.cookiesBrowser as CookiesBrowser)
      ? (raw.cookiesBrowser as CookiesBrowser)
      : defaults.cookiesBrowser;

  const cookiesFile =
    typeof raw.cookiesFile === 'string' && !raw.cookiesFile.includes('\0') && raw.cookiesFile.trim()
      ? raw.cookiesFile.slice(0, 1024)
      : undefined;

  return {
    theme: normalizeThemeMode(typeof raw.theme === 'string' ? raw.theme : undefined),
    customTheme: raw.customTheme !== undefined ? sanitizeCustomTheme(raw.customTheme) : defaults.customTheme,
    savedCustomThemes:
      raw.savedCustomThemes !== undefined
        ? sanitizeSavedCustomThemes(raw.savedCustomThemes)
        : defaults.savedCustomThemes,
    language: normalizeLanguage(typeof raw.language === 'string' ? raw.language : undefined),
    downloadPath,
    serverUrl,
    maxConcurrentDownloads: normalizedConc,
    speedLimit,
    embedMetadata: typeof raw.embedMetadata === 'boolean' ? raw.embedMetadata : defaults.embedMetadata,
    resumePlayback,
    sponsorBlock,
    cookiesBrowser,
    cookiesFile,
    publicStorage: typeof raw.publicStorage === 'boolean' ? raw.publicStorage : defaults.publicStorage,
    wifiOnlyDownloads:
      typeof raw.wifiOnlyDownloads === 'boolean' ? raw.wifiOnlyDownloads : defaults.wifiOnlyDownloads,
  };
}

export function sanitizePersistedDownloadTask(
  raw: unknown,
  options: { requireMediaUrl?: boolean; requireFilePath?: boolean } = {}
): DownloadTask | null {
  if (!isPlainObject(raw)) return null;

  const id = asSafeOptionalString(raw.id, 256)?.trim();
  if (!id) return null;

  const filePath = asSafeOptionalString(raw.filePath, 2048);
  if (options.requireFilePath && (!filePath || !filePath.trim())) {
    return null;
  }

  let safeUrl = '';
  if (typeof raw.url === 'string' && raw.url.trim()) {
    const validated = validateMediaUrl(raw.url);
    if (validated.valid) {
      safeUrl = validated.url;
    } else if (options.requireMediaUrl) {
      return null;
    }
  } else if (options.requireMediaUrl) {
    return null;
  }

  const format: DownloadFormat = raw.format === 'audio' ? 'audio' : 'video';
  const status: DownloadTask['status'] =
    typeof raw.status === 'string' && VALID_TASK_STATUSES.has(raw.status as DownloadTask['status'])
      ? (raw.status as DownloadTask['status'])
      : 'pending';

  const rawProgress = asSafeOptionalFiniteNumber(raw.progress) ?? 0;
  const progress = Math.max(0, Math.min(100, rawProgress));
  const title = asSafeOptionalString(raw.title, 512) ?? '';
  const thumbnail = isSafeMediaImageUrl(raw.thumbnail) ? (raw.thumbnail as string).trim() : '';
  const quality = asSafeOptionalString(raw.quality, 64) || 'best';
  const codec =
    typeof raw.codec === 'string' && VALID_CODECS.has(raw.codec as VideoCodec)
      ? (raw.codec as VideoCodec)
      : undefined;
  const stage =
    raw.stage === 'downloading' || raw.stage === 'merging' ? raw.stage : undefined;
  const createdAt = asSafeOptionalFiniteNumber(raw.createdAt) ?? Date.now();

  const sanitized: DownloadTask = {
    id,
    url: safeUrl,
    title,
    thumbnail,
    format,
    quality,
    status,
    progress,
    createdAt,
  };

  const qualityLabel = asSafeOptionalString(raw.qualityLabel, 64);
  if (qualityLabel !== undefined) sanitized.qualityLabel = qualityLabel;
  if (codec !== undefined) sanitized.codec = codec;
  const outputSubdir = asSafeOptionalString(raw.outputSubdir, 256);
  if (outputSubdir !== undefined) sanitized.outputSubdir = outputSubdir;
  const customTitle = asSafeOptionalString(raw.customTitle, 512);
  if (customTitle !== undefined) sanitized.customTitle = customTitle;
  const folderName = asSafeOptionalString(raw.folderName, 256);
  if (folderName !== undefined) sanitized.folderName = folderName;
  const duration = asSafeOptionalFiniteNumber(raw.duration);
  if (duration !== undefined && duration >= 0) sanitized.duration = duration;
  const clipStart = asSafeOptionalFiniteNumber(raw.clipStart);
  if (clipStart !== undefined && clipStart >= 0) sanitized.clipStart = clipStart;
  const clipEnd = asSafeOptionalFiniteNumber(raw.clipEnd);
  if (clipEnd !== undefined && clipEnd >= 0) sanitized.clipEnd = clipEnd;
  if (typeof raw.splitChapters === 'boolean') sanitized.splitChapters = raw.splitChapters;
  const subtitleLang = asSafeOptionalString(raw.subtitleLang, 128);
  if (subtitleLang !== undefined) sanitized.subtitleLang = subtitleLang;
  if (stage !== undefined) sanitized.stage = stage;
  const totalSize = asSafeOptionalString(raw.totalSize, 64);
  if (totalSize !== undefined) sanitized.totalSize = totalSize;
  const speed = asSafeOptionalString(raw.speed, 64);
  if (speed !== undefined) sanitized.speed = speed;
  const eta = asSafeOptionalString(raw.eta, 64);
  if (eta !== undefined) sanitized.eta = eta;
  const emaSpeedBps = asSafeOptionalFiniteNumber(raw.emaSpeedBps);
  if (emaSpeedBps !== undefined && emaSpeedBps >= 0) sanitized.emaSpeedBps = emaSpeedBps;
  const remainingBytes = asSafeOptionalFiniteNumber(raw.remainingBytes);
  if (remainingBytes !== undefined && remainingBytes >= 0) sanitized.remainingBytes = remainingBytes;
  const totalBytes = asSafeOptionalFiniteNumber(raw.totalBytes);
  if (totalBytes !== undefined && totalBytes >= 0) sanitized.totalBytes = totalBytes;
  if (raw.etaSeconds === null) {
    sanitized.etaSeconds = null;
  } else {
    const etaSeconds = asSafeOptionalFiniteNumber(raw.etaSeconds);
    if (etaSeconds !== undefined && etaSeconds >= 0) sanitized.etaSeconds = etaSeconds;
  }
  if (filePath !== undefined) sanitized.filePath = filePath;
  const error = asSafeOptionalString(raw.error, 512);
  if (error !== undefined) sanitized.error = error;
  const channel = asSafeOptionalString(raw.channel, 256);
  if (channel !== undefined) sanitized.channel = channel;
  const playlistIndex = asSafeOptionalFiniteNumber(raw.playlistIndex);
  if (playlistIndex !== undefined && Number.isInteger(playlistIndex) && playlistIndex >= 0) {
    sanitized.playlistIndex = playlistIndex;
  }
  if (typeof raw.hasLyrics === 'boolean') sanitized.hasLyrics = raw.hasLyrics;

  return sanitized;
}
