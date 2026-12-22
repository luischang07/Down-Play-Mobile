import type { ResumePlaybackMode } from '../../shared/types';
import { STORAGE_KEYS } from '../../shared/constants/storageKeys.ts';
import { normalizeMediaPathKey } from '../../shared/lib/pathKey.ts';
import { isForbiddenObjectKey } from '../../shared/lib/safeUrl.ts';

export const PLAYBACK_PROGRESS_KEY = STORAGE_KEYS.playbackProgress;
export const MEDIA_META_KEY = STORAGE_KEYS.mediaMeta;

const MAX_PROGRESS_ENTRIES = 500;
const MAX_MEDIA_META_ENTRIES = 1000;
export const MIN_RESUME_SECONDS = 10;
export const MIN_REMAINING_SECONDS = 10;
export const MAX_WATCHED_RATIO = 0.95;

export interface SavedPlaybackEntry {
  currentTime: number;
  duration: number;
  updatedAt: number;
}

interface StoredMediaMetaEntry {
  isMusic: boolean;
  updatedAt: number;
}

let cachedStorageRef: Storage | null = null;
const memoryMapCache = new Map<string, Record<string, any>>();
const dirtyStorageKeys = new Set<string>();
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let flushListenersAttached = false;
const FLUSH_DEBOUNCE_MS = 2000;

function clearPendingFlushTimer(): void {
  if (flushTimer !== null) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
}

function flushStorageKey(storage: Storage, storageKey: string): void {
  dirtyStorageKeys.delete(storageKey);
  const map = memoryMapCache.get(storageKey);
  if (!map) return;
  try {
    storage.setItem(storageKey, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

export function flushPlaybackProgressWrites(): void {
  clearPendingFlushTimer();
  if (dirtyStorageKeys.size === 0) return;
  const storage = getStorage();
  if (!storage) {
    dirtyStorageKeys.clear();
    return;
  }
  const keys = Array.from(dirtyStorageKeys);
  for (const key of keys) {
    flushStorageKey(storage, key);
  }
}

function ensureFlushListeners(): void {
  if (flushListenersAttached || typeof window === 'undefined') return;
  flushListenersAttached = true;
  const onPageHide = () => flushPlaybackProgressWrites();
  const onVisChange = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      flushPlaybackProgressWrites();
    }
  };
  window.addEventListener('pagehide', onPageHide);
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisChange);
  }
}

function getStorage(): Storage | null {
  if (typeof localStorage === 'undefined') return null;
  if (cachedStorageRef !== localStorage) {
    clearPendingFlushTimer();
    dirtyStorageKeys.clear();
    memoryMapCache.clear();
    cachedStorageRef = localStorage;
  }
  return localStorage;
}

export function normalizeMediaKey(filePath: string): string {
  return normalizeMediaPathKey(filePath);
}

function readJsonMap<T>(storageKey: string): Record<string, T> {
  try {
    const storage = getStorage();
    if (!storage) return Object.create(null);
    const cached = memoryMapCache.get(storageKey);
    if (cached) return cached as Record<string, T>;

    const raw = storage.getItem(storageKey);
    const map: Record<string, T> = Object.create(null);
    if (!raw) {
      memoryMapCache.set(storageKey, map);
      return map;
    }
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      for (const [k, v] of Object.entries(parsed)) {
        if (!isForbiddenObjectKey(k)) {
          map[k] = v as T;
        }
      }
    }
    memoryMapCache.set(storageKey, map);
    return map;
  } catch {
    return Object.create(null);
  }
}

function writeJsonMap<T extends { updatedAt: number }>(
  storageKey: string,
  map: Record<string, T>,
  maxEntries: number,
  options: { immediate?: boolean } = {}
): void {
  try {
    const storage = getStorage();
    if (!storage) return;
    const entries = Object.entries(map).filter(([k]) => !isForbiddenObjectKey(k));
    const trimmed =
      entries.length > maxEntries
        ? entries
            .sort((a, b) => (a[1]?.updatedAt ?? 0) - (b[1]?.updatedAt ?? 0))
            .slice(entries.length - maxEntries)
        : entries;
    const nextMap: Record<string, T> = Object.create(null);
    for (const [k, v] of trimmed) {
      nextMap[k] = v;
    }
    memoryMapCache.set(storageKey, nextMap);

    if (options.immediate || typeof window === 'undefined') {
      flushStorageKey(storage, storageKey);
      return;
    }

    ensureFlushListeners();
    dirtyStorageKeys.add(storageKey);
    if (flushTimer === null) {
      flushTimer = setTimeout(() => {
        flushTimer = null;
        flushPlaybackProgressWrites();
      }, FLUSH_DEBOUNCE_MS);
    }
  } catch {
    // ignore storage quota errors
  }
}

export function loadPlaybackPosition(filePath?: string): SavedPlaybackEntry | null {
  if (!filePath || !filePath.trim()) return null;
  const key = normalizeMediaKey(filePath);
  if (isForbiddenObjectKey(key)) return null;
  const map = readJsonMap<SavedPlaybackEntry>(PLAYBACK_PROGRESS_KEY);
  const entry = map[key];
  if (
    !entry ||
    typeof entry.currentTime !== 'number' ||
    !Number.isFinite(entry.currentTime) ||
    entry.currentTime < 0
  ) {
    return null;
  }
  return { ...entry };
}

export function clearPlaybackPosition(filePath?: string): void {
  if (!filePath || !filePath.trim()) return;
  const key = normalizeMediaKey(filePath);
  if (isForbiddenObjectKey(key)) return;
  const map = readJsonMap<SavedPlaybackEntry>(PLAYBACK_PROGRESS_KEY);
  if (key in map) {
    delete map[key];
    writeJsonMap(PLAYBACK_PROGRESS_KEY, map, MAX_PROGRESS_ENTRIES, { immediate: true });
  }
}

export function savePlaybackPosition(
  filePath: string | undefined,
  currentTime: number,
  duration: number
): void {
  if (!filePath || !filePath.trim()) return;
  if (!Number.isFinite(currentTime) || currentTime < 1) return;

  const safeDuration = Number.isFinite(duration) && duration > 0 ? duration : 0;
  if (
    safeDuration > 0 &&
    (safeDuration - currentTime < MIN_REMAINING_SECONDS ||
      currentTime / safeDuration >= MAX_WATCHED_RATIO)
  ) {
    clearPlaybackPosition(filePath);
    return;
  }

  const key = normalizeMediaKey(filePath);
  if (isForbiddenObjectKey(key)) return;
  const map = readJsonMap<SavedPlaybackEntry>(PLAYBACK_PROGRESS_KEY);
  map[key] = {
    currentTime,
    duration: safeDuration,
    updatedAt: Date.now()
  };
  writeJsonMap(PLAYBACK_PROGRESS_KEY, map, MAX_PROGRESS_ENTRIES);
}

export function saveMediaIsMusic(filePath: string | undefined, isMusic: boolean): void {
  if (!filePath || !filePath.trim()) return;
  const key = normalizeMediaKey(filePath);
  if (isForbiddenObjectKey(key)) return;
  const map = readJsonMap<StoredMediaMetaEntry>(MEDIA_META_KEY);
  map[key] = {
    isMusic,
    updatedAt: Date.now()
  };
  writeJsonMap(MEDIA_META_KEY, map, MAX_MEDIA_META_ENTRIES, { immediate: true });
}

export function resolveMediaIsMusic(
  filePath: string | undefined,
  format: string
): boolean {
  if (format === 'audio') return true;
  if (!filePath || !filePath.trim()) return false;
  const key = normalizeMediaKey(filePath);
  if (isForbiddenObjectKey(key)) return false;
  const map = readJsonMap<StoredMediaMetaEntry>(MEDIA_META_KEY);
  return map[key]?.isMusic === true;
}

export function shouldPromptResume({
  mode,
  savedTime,
  duration,
  isMusic,
  skipPrompt = false
}: {
  mode: ResumePlaybackMode;
  savedTime: number;
  duration: number;
  isMusic: boolean;
  skipPrompt?: boolean;
}): boolean {
  if (skipPrompt) return false;
  if (mode === 'off') return false;
  if (mode === 'non-music' && isMusic) return false;
  if (!Number.isFinite(savedTime) || savedTime < MIN_RESUME_SECONDS) return false;
  if (Number.isFinite(duration) && duration > 0) {
    if (duration - savedTime < MIN_REMAINING_SECONDS) return false;
    if (savedTime / duration >= MAX_WATCHED_RATIO) return false;
  }
  return true;
}

export function formatResumeTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${m}:${String(s).padStart(2, '0')}`;
}
