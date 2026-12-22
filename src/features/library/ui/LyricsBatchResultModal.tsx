import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Mic2,
  Music,
  Play,
  Search,
  Upload,
  X
} from 'lucide-react';
import { DownloadTask } from '../../../shared/types';
import { LyricsSearchCandidate, PlatformService } from '../../../infrastructure/platform/platform';
import { useLanguage } from '../../../app/providers/LanguageContext';
import { formatDuration } from '../../analyzer/domain/timeRange';
import { LruMap } from '../../../shared/lib/lruMap';
import { prefersReducedMotionNow } from '../../../shared/hooks/usePrefersReducedMotion';
import { ModalSheet } from '../../../shared/ui/ModalSheet';

const durationProbeCache = new LruMap<string, number>(200);
const MAX_LRC_FILE_BYTES = 512 * 1024; // 512 KB

interface LyricsBatchResultModalProps {
  isOpen?: boolean;
  foundCount: number;
  notFoundItems: DownloadTask[];
  onPlayWithLyrics: (item: DownloadTask) => void;
  onLyricsApplied: (filePath: string) => void;
  onClose: () => void;
}

export const LyricsBatchResultModal: React.FC<LyricsBatchResultModalProps> = ({
  isOpen = true,
  foundCount,
  notFoundItems,
  onPlayWithLyrics,
  onLyricsApplied,
  onClose
}) => {
  const { t } = useLanguage();
  const [activeIndex, setActiveIndex] = useState(0);
  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [results, setResults] = useState<LyricsSearchCandidate[] | null>(null);
  const [applyingId, setApplyingId] = useState<number | null>(null);
  const [importingLrc, setImportingLrc] = useState(false);
  const lrcFileInputRef = useRef<HTMLInputElement | null>(null);
  const [probedDurations, setProbedDurations] = useState<Record<string, number>>({});

  const clampedIndex =
    notFoundItems.length === 0 ? 0 : Math.min(activeIndex, notFoundItems.length - 1);
  const activeItem = notFoundItems[clampedIndex] ?? null;

  useEffect(() => {
    const fp = activeItem?.filePath;
    if (!fp || typeof activeItem.duration === 'number') return;
    const cached = durationProbeCache.get(fp);
    if (cached !== undefined) {
      setProbedDurations((prev) => (prev[fp] === cached ? prev : { ...prev, [fp]: cached }));
      return;
    }
    let cancelled = false;
    const audio = new Audio();
    audio.preload = 'metadata';
    const onLoaded = () => {
      if (cancelled) return;
      const d = audio.duration;
      if (Number.isFinite(d) && d > 0) {
        durationProbeCache.set(fp, d);
        setProbedDurations((prev) => ({ ...prev, [fp]: d }));
      }
      audio.src = '';
    };
    audio.addEventListener('loadedmetadata', onLoaded);
    audio.src = PlatformService.getStreamUrl(fp);
    return () => {
      cancelled = true;
      audio.removeEventListener('loadedmetadata', onLoaded);
      audio.src = '';
    };
  }, [activeItem?.filePath, activeItem?.duration]);

  useEffect(() => {
    if (activeIndex !== clampedIndex) {
      setActiveIndex(clampedIndex);
    }
  }, [activeIndex, clampedIndex]);

  useEffect(() => {
    if (!activeItem) {
      setSearchQuery('');
      setResults(null);
      setSearchError(null);
      return;
    }
    const defaultQuery = activeItem.channel
      ? `${activeItem.title} ${activeItem.channel}`
      : activeItem.title;
    setSearchQuery(defaultQuery);
    setResults(null);
    setSearchError(null);
  }, [activeItem?.filePath, activeItem?.id]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
        return;
      }
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.key === 'ArrowLeft' && notFoundItems.length > 1) {
        e.preventDefault();
        setActiveIndex((i) => Math.max(0, i - 1));
      } else if (e.key === 'ArrowRight' && notFoundItems.length > 1) {
        e.preventDefault();
        setActiveIndex((i) => Math.min(notFoundItems.length - 1, i + 1));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, notFoundItems.length, onClose]);

  const runSearch = async (query: string) => {
    const q = query.trim();
    if (!q) return;
    setSearching(true);
    setSearchError(null);
    setResults(null);
    try {
      const cands = await PlatformService.searchLyricsCandidates(q);
      setResults(cands);
    } catch (err: unknown) {
      setSearchError(err instanceof Error ? err.message : String(err));
    } finally {
      setSearching(false);
    }
  };

  const handleApply = async (cand: LyricsSearchCandidate) => {
    if (!activeItem?.filePath || applyingId !== null) return;
    setApplyingId(cand.id);
    try {
      await PlatformService.saveManualLyricsForFile(activeItem.filePath, cand.syncedLyrics);
      onLyricsApplied(activeItem.filePath);
      setResults(null);
    } catch (err: unknown) {
      setSearchError(err instanceof Error ? err.message : String(err));
    } finally {
      setApplyingId(null);
    }
  };

  const handleImportLrcFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !activeItem?.filePath || importingLrc) return;
    if (file.size > MAX_LRC_FILE_BYTES) {
      setSearchError(t.player.lyricsFileTooLargeError);
      return;
    }
    setImportingLrc(true);
    setSearchError(null);
    try {
      const rawText = await file.text();
      const text = rawText.replace(/\0/g, '');
      if (!text.trim()) {
        setSearchError(t.player.lyricsEmptyFileError);
        return;
      }
      await PlatformService.saveManualLyricsForFile(activeItem.filePath, text);
      onLyricsApplied(activeItem.filePath);
      setResults(null);
    } catch (err: unknown) {
      setSearchError(err instanceof Error ? err.message : String(err));
    } finally {
      setImportingLrc(false);
    }
  };

  const reducedMotion = prefersReducedMotionNow();

  return (
    <ModalSheet
      open={isOpen}
      onClose={onClose}
      ariaLabel={t.library.lyricsBatchTitle}
      zIndexClassName="z-50"
      backdropClassName="bg-black/60 backdrop-blur-sm"
      panelClassName="ws-panel w-full max-w-2xl max-h-[86vh] flex flex-col overflow-hidden shadow-2xl border border-[var(--border-subtle)]"
    >
      <div
        onTouchStart={(e) => e.stopPropagation()}
        className="flex flex-col flex-1 min-h-0 max-h-[86vh]"
      >
        {/* Header */}
        <div className="px-4 py-3 border-b border-[var(--border-subtle)] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <Mic2 className="w-4 h-4 text-rose-400 flex-shrink-0" />
            <div className="min-w-0">
              <h3 className="text-sm font-semibold truncate">{t.library.lyricsBatchTitle}</h3>
              <p className="text-[11px] text-slate-400">
                {notFoundItems.length === 0
                  ? t.library.lyricsBatchAllFound(foundCount)
                  : t.library.lyricsBatchSummary(foundCount, notFoundItems.length)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.common.close}
            className="p-1.5 rounded-lg hover:bg-white/[0.08] text-slate-400 hover:text-white transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {notFoundItems.length === 0 ? (
            <div className="py-10 flex flex-col items-center justify-center gap-2.5 text-center">
              <CheckCircle2 className="w-10 h-10 text-emerald-400" />
              <p className="text-sm font-medium">{t.library.lyricsBatchAllFound(foundCount)}</p>
            </div>
          ) : (
            <>
              {/* Depth Carousel */}
              <div className="relative h-56 sm:h-60 flex items-center justify-center overflow-hidden select-none">
                {notFoundItems.map((item, idx) => {
                  const offset = idx - clampedIndex;
                  const absOffset = Math.abs(offset);
                  if (absOffset > 2) return null;

                  const isCenter = offset === 0;
                  const translateX = offset * 138;
                  const scale = isCenter ? 1 : absOffset === 1 ? 0.82 : 0.66;
                  const opacity = isCenter ? 1 : absOffset === 1 ? 0.6 : 0.28;
                  const zIndex = 30 - absOffset * 10;

                  const cardDuration =
                    typeof item.duration === 'number' && item.duration > 0
                      ? item.duration
                      : item.filePath
                        ? probedDurations[item.filePath]
                        : undefined;

                  return (
                    <button
                      key={item.filePath || item.id}
                      type="button"
                      onClick={() => {
                        if (isCenter) {
                          onPlayWithLyrics(item);
                        } else {
                          setActiveIndex(idx);
                        }
                      }}
                      style={{
                        transform: `translate3d(${translateX}px, 0, 0) scale(${scale})`,
                        opacity,
                        zIndex,
                        transition: reducedMotion
                          ? 'none'
                          : 'transform 320ms cubic-bezier(0.22, 1, 0.36, 1), opacity 280ms ease'
                      }}
                      className={`group absolute w-40 sm:w-44 h-48 sm:h-52 rounded-2xl overflow-hidden border text-left shadow-2xl focus:outline-none cursor-pointer ${
                        isCenter
                          ? 'border-rose-500/60 shadow-[0_18px_40px_-12px_rgba(0,0,0,0.65)]'
                          : 'border-white/15 hover:opacity-85'
                      }`}
                    >
                      {!isCenter && (
                        <div className="absolute inset-0 z-10 bg-black/25 pointer-events-none" />
                      )}
                      {isCenter && (
                        <div className="absolute inset-0 z-10 bg-black/25 [@media(hover:hover)]:bg-black/30 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 transition-opacity flex items-center justify-center">
                          <div className="w-10 h-10 rounded-full bg-rose-500 text-white flex items-center justify-center shadow-lg">
                            <Play className="w-4 h-4 ml-0.5 fill-current" />
                          </div>
                        </div>
                      )}
                      {cardDuration !== undefined && (
                        <span className="absolute top-2 right-2 z-10 px-1.5 py-0.5 rounded-md bg-black/75 border border-white/15 text-[10px] font-mono text-white tabular-nums">
                          {formatDuration(cardDuration)}
                        </span>
                      )}
                      {item.thumbnail ? (
                        <img
                          src={item.thumbnail}
                          alt={item.title}
                          loading="lazy"
                          decoding="async"
                          draggable={false}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full bg-gradient-to-br from-rose-500/30 via-slate-800 to-slate-950 flex items-center justify-center">
                          <Music className="w-10 h-10 text-white/60" />
                        </div>
                      )}
                      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/55 to-transparent p-3 pt-8">
                        <p className="text-xs font-bold text-white line-clamp-2 leading-tight drop-shadow">
                          {item.title}
                        </p>
                        {item.channel && (
                          <p className="text-[10px] text-white/75 truncate mt-0.5">
                            {item.channel}
                          </p>
                        )}
                      </div>
                    </button>
                  );
                })}

                {notFoundItems.length > 1 && (
                  <>
                    <button
                      type="button"
                      disabled={clampedIndex === 0}
                      onClick={() => setActiveIndex((i) => Math.max(0, i - 1))}
                      aria-label={t.common.previous}
                      className="absolute left-1 z-40 p-2 rounded-full bg-black/55 hover:bg-black/75 border border-white/15 text-white disabled:opacity-25 transition-colors"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      disabled={clampedIndex >= notFoundItems.length - 1}
                      onClick={() =>
                        setActiveIndex((i) => Math.min(notFoundItems.length - 1, i + 1))
                      }
                      aria-label={t.common.next}
                      className="absolute right-1 z-40 p-2 rounded-full bg-black/55 hover:bg-black/75 border border-white/15 text-white disabled:opacity-25 transition-colors"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </>
                )}
              </div>

              {/* Position indicator */}
              {notFoundItems.length > 1 && (
                <div className="flex items-center justify-center gap-1.5">
                  <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                    {clampedIndex + 1} / {notFoundItems.length}
                  </span>
                </div>
              )}

              {/* Search panel for the active center song */}
              {activeItem && (
                <div className="ws-panel-subtle rounded-xl p-3 space-y-2.5">
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void runSearch(searchQuery);
                    }}
                    className="flex items-center gap-2"
                  >
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder={t.player.lyricsSearchPlaceholder}
                      className="flex-1 min-w-0 px-3 py-1.5 rounded-lg bg-white/[0.04] border border-white/[0.1] text-xs focus:outline-none focus:border-rose-500/60"
                    />
                    <button
                      type="submit"
                      disabled={searching || !searchQuery.trim()}
                      className="px-2.5 py-1.5 rounded-lg bg-rose-500 hover:bg-rose-600 text-white disabled:opacity-40 text-xs font-semibold flex items-center gap-1 flex-shrink-0 transition-colors"
                    >
                      {searching ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Search className="w-3.5 h-3.5" />
                      )}
                      <span>{t.player.lyricsSearchBtn}</span>
                    </button>
                    <input
                      ref={lrcFileInputRef}
                      type="file"
                      accept=".lrc,.txt"
                      onChange={(e) => void handleImportLrcFile(e)}
                      className="hidden"
                    />
                    <button
                      type="button"
                      disabled={importingLrc}
                      onClick={() => lrcFileInputRef.current?.click()}
                      title={t.player.lyricsImportLrcBtn}
                      aria-label={t.player.lyricsImportLrcBtn}
                      className="px-2 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] disabled:opacity-40 text-xs font-medium flex items-center gap-1 flex-shrink-0 transition-colors"
                    >
                      {importingLrc ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Upload className="w-3.5 h-3.5" />
                      )}
                      <span>.lrc</span>
                    </button>
                  </form>

                  {searchError && <p className="text-[11px] text-rose-400">{searchError}</p>}

                  {searching ? (
                    <div className="py-4 flex items-center justify-center gap-2 text-xs text-slate-400">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>{t.player.lyricsLoading}</span>
                    </div>
                  ) : results && results.length === 0 ? (
                    <p className="py-3 text-center text-xs text-slate-400">
                      {t.player.lyricsSearchEmpty}
                    </p>
                  ) : results && results.length > 0 ? (
                    <div className="max-h-44 overflow-y-auto space-y-1.5 pr-0.5">
                      {results.map((cand) => (
                        <div
                          key={cand.id}
                          className="p-2 rounded-lg bg-white/[0.04] border border-white/[0.08] flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-semibold truncate">
                              {cand.trackName}
                              {cand.artistName ? ` — ${cand.artistName}` : ''}
                            </p>
                            <p className="text-[11px] text-slate-400 truncate">
                              {cand.duration ? `${formatDuration(cand.duration)} · ` : ''}
                              {cand.preview}
                            </p>
                          </div>
                          <button
                            type="button"
                            disabled={applyingId !== null}
                            onClick={() => void handleApply(cand)}
                            className="px-2.5 py-1 rounded-lg bg-rose-500 hover:bg-rose-600 text-white disabled:opacity-40 text-[11px] font-semibold flex-shrink-0 transition-colors"
                          >
                            {applyingId === cand.id ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              t.player.lyricsApplyBtn
                            )}
                          </button>
                        </div>
                      ))}
                    </div>
                  ) : null}
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 py-2.5 border-t border-[var(--border-subtle)] flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-xs font-medium transition-colors"
          >
            {t.common.close}
          </button>
        </div>
      </div>
    </ModalSheet>
  );
};
