import { useCallback, useEffect, useRef, useState } from 'react';
import { PlatformService } from '../../../infrastructure/platform/platform';
import { parseLrc, findActiveLrcIndex, LrcLine } from '../domain/lrcParser';
import { clampLyricsOffset, loadLyricsOffset, saveLyricsOffset } from '../../../infrastructure/storage/lyricsOffset';
import { isSafeLocalSidecarUrl } from '../../../shared/lib/safeUrl';
import { LruMap } from '../../../shared/lib/lruMap';
import { setPlaybackTime } from '../../../player/playbackTimeStore';

export interface SyncedLyricsState {
  lines: LrcLine[];
  activeIndex: number;
  offsetSecs: number;
  loading: boolean;
  missing: boolean;
  seekTo: (time: number) => void;
  nudgeOffset: (deltaSecs: number) => void;
  resetOffset: () => void;
  retryFetch: () => void;
  applyManualLyrics: (lrcContent: string) => Promise<boolean>;
}

export interface LyricsTaskLike {
  filePath?: string;
  title: string;
  format: string;
  duration?: number;
  channel?: string;
}

const lyricsCache = new LruMap<string, LrcLine[]>(50);

function notifyLyricsSaved(filePath?: string): void {
  if (!filePath || typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('downplay:lyrics-saved', { detail: { filePath } }));
}

export function useSyncedLyrics({
  task,
  videoRef,
  enabled
}: {
  task: LyricsTaskLike | null;
  videoRef: React.MutableRefObject<HTMLVideoElement | null>;
  enabled: boolean;
}): SyncedLyricsState {
  const [lines, setLines] = useState<LrcLine[]>([]);
  const [loading, setLoading] = useState(false);
  const [missing, setMissing] = useState(false);
  const [activeIndex, setActiveIndex] = useState<number>(-1);
  const [offsetSecs, setOffsetSecs] = useState<number>(() => loadLyricsOffset(task?.filePath));
  const [retryNonce, setRetryNonce] = useState(0);

  const filePath = task?.filePath;
  const format = task?.format;
  const title = task?.title ?? '';
  const taskDuration = task?.duration;
  const prevFilePathRef = useRef<string | undefined>(filePath);
  const linesRef = useRef<LrcLine[]>(lines);
  linesRef.current = lines;
  const offsetSecsRef = useRef<number>(offsetSecs);
  offsetSecsRef.current = offsetSecs;

  // Track active lyric index directly from media events (only re-renders when active line changes)
  useEffect(() => {
    if (!enabled) return;
    const el = videoRef.current;
    const trackChanged = prevFilePathRef.current !== filePath;
    prevFilePathRef.current = filePath;
    if (trackChanged) {
      setActiveIndex(-1);
    }
    if (!el) return;
    const sync = () => {
      const t = el.currentTime || 0;
      const nextIdx = findActiveLrcIndex(linesRef.current, Math.max(0, t + offsetSecsRef.current));
      setActiveIndex((prev) => (prev === nextIdx ? prev : nextIdx));
    };
    const reset = () => {
      setActiveIndex((prev) => (prev === -1 ? prev : -1));
    };
    if (!trackChanged) sync();
    el.addEventListener('timeupdate', sync);
    el.addEventListener('seeked', sync);
    el.addEventListener('loadedmetadata', sync);
    el.addEventListener('emptied', reset);
    return () => {
      el.removeEventListener('timeupdate', sync);
      el.removeEventListener('seeked', sync);
      el.removeEventListener('loadedmetadata', sync);
      el.removeEventListener('emptied', reset);
    };
  }, [enabled, videoRef, filePath]);

  // Recompute active index when lines or offset change
  useEffect(() => {
    if (!enabled) return;
    const t = videoRef.current?.currentTime || 0;
    const nextIdx = findActiveLrcIndex(lines, Math.max(0, t + offsetSecs));
    setActiveIndex((prev) => (prev === nextIdx ? prev : nextIdx));
  }, [enabled, lines, offsetSecs, videoRef]);

  // Load lyrics
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    const force = retryNonce > 0;

    if (!filePath || format !== 'audio') {
      setLines([]);
      setMissing(true);
      setLoading(false);
      return;
    }
    const cached = lyricsCache.get(filePath);
    if (cached && !force) {
      setLines(cached);
      setMissing(false);
      setLoading(false);
      return;
    }

    setLines([]);
    setMissing(false);
    setLoading(true);
    (async () => {
      try {
        const sidecars = await PlatformService.getSidecarMedia(filePath);
        let rawLrc: string | null = sidecars.lrcText ?? null;
        let lrcUrl = sidecars.lrcUrl;

        if (!rawLrc && !lrcUrl) {
          const dur = videoRef.current?.duration;
          const resolved = dur && Number.isFinite(dur) && dur > 0 ? dur : taskDuration;
          const fetched = await PlatformService.fetchLyricsForFile(filePath, title, task?.channel, resolved);
          if (fetched) {
            if (isSafeLocalSidecarUrl(fetched)) {
              lrcUrl = fetched.trim();
            } else if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(fetched.trim())) {
              rawLrc = fetched;
            }
          }
        }
        if (cancelled) return;
        if (!rawLrc && lrcUrl && isSafeLocalSidecarUrl(lrcUrl)) {
          const res = await fetch(lrcUrl);
          if (cancelled) return;
          if (res.ok) {
            rawLrc = await res.text();
          }
        }
        if (cancelled) return;
        if (!rawLrc) {
          setMissing(true);
          return;
        }
        const parsed = parseLrc(rawLrc);
        if (cancelled) return;
        if (parsed.length > 0) {
          lyricsCache.set(filePath, parsed);
          notifyLyricsSaved(filePath);
        }
        setLines(parsed);
        setMissing(parsed.length === 0);
      } catch {
        if (!cancelled) setMissing(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, filePath, format, retryNonce]);

  // Reset retry counter when track changes
  useEffect(() => {
    setRetryNonce(0);
  }, [filePath]);

  useEffect(() => {
    setOffsetSecs(loadLyricsOffset(filePath));
  }, [filePath]);

  const nudgeOffset = useCallback(
    (deltaSecs: number) => {
      setOffsetSecs((prev) => saveLyricsOffset(filePath, clampLyricsOffset(prev + deltaSecs)));
    },
    [filePath]
  );

  const resetOffset = useCallback(() => {
    setOffsetSecs(saveLyricsOffset(filePath, 0));
  }, [filePath]);

  const applyManualLyrics = useCallback(
    async (lrcContent: string): Promise<boolean> => {
      const parsed = parseLrc(lrcContent);
      if (parsed.length === 0) return false;
      if (filePath) {
        try {
          await PlatformService.saveManualLyricsForFile(filePath, lrcContent);
        } catch {
          // Keep in-memory state even if file write fails in web mode
        }
        lyricsCache.set(filePath, parsed);
        notifyLyricsSaved(filePath);
      }
      setLines(parsed);
      setMissing(false);
      return true;
    },
    [filePath]
  );

  const seekTo = useCallback(
    (time: number) => {
      const el = videoRef.current;
      if (el) el.currentTime = time;
      setPlaybackTime(time);
      const nextIdx = findActiveLrcIndex(linesRef.current, Math.max(0, time + offsetSecsRef.current));
      setActiveIndex((prev) => (prev === nextIdx ? prev : nextIdx));
    },
    [videoRef]
  );

  const retryFetch = useCallback(() => setRetryNonce((n) => n + 1), []);

  return {
    lines,
    activeIndex,
    offsetSecs,
    loading,
    missing,
    seekTo,
    nudgeOffset,
    resetOffset,
    retryFetch,
    applyManualLyrics,
  };
}
