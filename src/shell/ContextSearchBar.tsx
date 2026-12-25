import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AnimatePresence, m } from 'motion/react';
import { Search, ArrowRight, X, Clock } from 'lucide-react';
import { ActiveTab } from '../shared/types';
import { getSearchBarMode, extractFirstHttpUrl } from './searchContext';
import { detectExternalPlaylistSource } from '../features/playlist-import/domain/externalPlaylistUrl';
import { useLanguage } from '../app/providers/LanguageContext';
import { MarqueeText } from '../shared/ui/MarqueeText';

interface ContextSearchBarProps {
  currentTab: ActiveTab;
  urlValue: string;
  filterQuery: string;
  recentUrls: string[];
  isLoading: boolean;
  onUrlChange: (url: string) => void;
  onAnalyzeUrl: (url: string) => void;
  onFilterChange: (query: string) => void;
  onDeleteRecentUrl?: (url: string) => void;
}

const MAX_INPUT_HEIGHT_PX = 128;

export const ContextSearchBar: React.FC<ContextSearchBarProps> = ({
  currentTab,
  urlValue,
  filterQuery,
  recentUrls,
  isLoading,
  onUrlChange,
  onAnalyzeUrl,
  onFilterChange,
  onDeleteRecentUrl,
}) => {
  const { t } = useLanguage();
  const mode = getSearchBarMode(currentTab);
  const [focused, setFocused] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const draggingRecentRef = useRef(false);
  const dragResetTimerRef = useRef<number | null>(null);
  const blurTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (dragResetTimerRef.current !== null) {
        window.clearTimeout(dragResetTimerRef.current);
        dragResetTimerRef.current = null;
      }
      if (blurTimerRef.current !== null) {
        window.clearTimeout(blurTimerRef.current);
        blurTimerRef.current = null;
      }
    };
  }, []);

  const isAnalyze = mode === 'analyze';
  const value = isAnalyze ? urlValue : filterQuery;
  const placeholderText = isAnalyze
    ? t.analyzer.inputPlaceholder
    : mode === 'filter-library'
      ? t.library.searchPlaceholder
      : t.queue.searchPlaceholder;

  // Auto-grow search/URL bar height when text wraps; keep overflow hidden until max height is exceeded
  useLayoutEffect(() => {
    const syncHeight = () => {
      const el = inputRef.current;
      if (!el) return;
      el.style.overflowY = 'hidden';
      el.style.height = 'auto';
      const contentHeight = el.scrollHeight;
      const nextHeight = Math.min(contentHeight, MAX_INPUT_HEIGHT_PX);
      el.style.height = `${nextHeight}px`;
      el.style.overflowY = value.length > 0 && contentHeight > MAX_INPUT_HEIGHT_PX ? 'auto' : 'hidden';
    };
    syncHeight();
    let cancelled = false;
    document.fonts?.ready?.then(() => {
      if (!cancelled) syncHeight();
    });
    return () => {
      cancelled = true;
    };
  }, [value, mode]);

  if (mode === 'hidden') return null;

  const submitCurrent = () => {
    if (isAnalyze) {
      const trimmed = urlValue.trim();
      if (!trimmed) return;
      const extracted = extractFirstHttpUrl(trimmed) ?? trimmed;
      onAnalyzeUrl(extracted);
      setFocused(false);
      inputRef.current?.blur();
    } else {
      inputRef.current?.blur();
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    submitCurrent();
  };

  const suggestions: { url: string }[] = [];
  if (isAnalyze && focused) {
    for (const r of recentUrls.slice(0, 3)) {
      if (r !== urlValue.trim()) {
        suggestions.push({ url: r });
      }
    }
  }

  return (
    <div className="relative px-3 pb-1.5">
      {/* Floating Suggestion Cards Above Bar (recent links swipe left/right to delete) */}
      {suggestions.length > 0 && (
        <div data-no-drawer-swipe="true" className="mb-2 space-y-1.5 animate-slide-up overflow-hidden">
          <AnimatePresence initial={false} mode="popLayout">
            {suggestions.map((s) =>
              !onDeleteRecentUrl ? (
                <button
                  key={s.url}
                  type="button"
                  onPointerDown={(e) => e.preventDefault()}
                  onClick={() => {
                    onUrlChange(s.url);
                    onAnalyzeUrl(s.url);
                    setFocused(false);
                    inputRef.current?.blur();
                  }}
                  className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-subtle)] shadow-2xl text-left active:scale-[0.99] transition-transform"
                >
                  <div className="w-8 h-8 rounded-xl bg-rose-500/15 text-rose-400 flex items-center justify-center flex-shrink-0">
                    <Clock className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-[11px] font-semibold text-rose-400 uppercase tracking-wider">
                      {t.analyzer.recentLabel}
                    </div>
                    <div className="text-xs text-[var(--text-primary)] truncate font-mono">
                      {s.url}
                    </div>
                  </div>
                  <ArrowRight className="w-4 h-4 text-[var(--text-secondary)] flex-shrink-0" />
                </button>
              ) : (
                <m.div
                  key={s.url}
                  data-no-drawer-swipe="true"
                  layout
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{
                    opacity: 0,
                    y: -6,
                    scale: 0.96,
                    transition: { duration: 0.16, ease: [0.23, 1, 0.32, 1] },
                  }}
                  drag="x"
                  dragSnapToOrigin
                  dragConstraints={{ left: 0, right: 0 }}
                  dragElastic={0.85}
                  onTouchStart={(e) => e.stopPropagation()}
                  onPointerDown={(e) => e.preventDefault()}
                  onDragStart={() => {
                    draggingRecentRef.current = true;
                  }}
                  onDragEnd={(_, info) => {
                    const shouldDelete =
                      Math.abs(info.offset.x) > 85 || Math.abs(info.velocity.x) > 420;
                    if (shouldDelete) {
                      onDeleteRecentUrl(s.url);
                    }
                    if (dragResetTimerRef.current !== null) {
                      window.clearTimeout(dragResetTimerRef.current);
                    }
                    dragResetTimerRef.current = window.setTimeout(() => {
                      dragResetTimerRef.current = null;
                      draggingRecentRef.current = false;
                    }, 60);
                  }}
                  onClick={() => {
                    if (draggingRecentRef.current) return;
                    onUrlChange(s.url);
                    onAnalyzeUrl(s.url);
                    setFocused(false);
                    inputRef.current?.blur();
                  }}
                  className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-subtle)] shadow-2xl text-left cursor-grab active:cursor-grabbing touch-pan-y select-none"
                >
                  <div className="w-8 h-8 rounded-xl bg-rose-500/15 text-rose-400 flex items-center justify-center flex-shrink-0">
                    <Clock className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-[11px] font-semibold text-rose-400 uppercase tracking-wider">
                      {t.analyzer.recentLabel}
                    </div>
                    <div className="text-xs text-[var(--text-primary)] truncate font-mono">
                      {s.url}
                    </div>
                  </div>
                  <ArrowRight className="w-4 h-4 text-[var(--text-secondary)] flex-shrink-0" />
                </m.div>
              )
            )}
          </AnimatePresence>
        </div>
      )}

      {/* Search / URL Pill */}
      <form
        onSubmit={handleSubmit}
        className="flex items-end gap-1.5 px-3 py-1.5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-subtle)] shadow-2xl"
      >
        <div className="h-10 flex items-center flex-shrink-0 ml-1">
          <Search className="w-4 h-4 text-[var(--text-secondary)]" />
        </div>
        <div className="relative flex-1 min-w-0 flex items-center">
          {value.length === 0 && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 flex items-center px-1.5 text-base leading-snug text-[var(--text-secondary)] overflow-hidden"
            >
              <MarqueeText text={placeholderText} className="w-full" />
            </div>
          )}
          <textarea
            ref={inputRef}
            rows={1}
            inputMode={isAnalyze ? 'url' : 'search'}
            enterKeyHint={isAnalyze ? 'go' : 'search'}
            autoCapitalize="none"
            autoCorrect="off"
            aria-label={placeholderText}
            value={value}
            onFocus={() => {
              if (blurTimerRef.current !== null) {
                window.clearTimeout(blurTimerRef.current);
                blurTimerRef.current = null;
              }
              setFocused(true);
            }}
            onBlur={() => {
              if (blurTimerRef.current !== null) {
                window.clearTimeout(blurTimerRef.current);
              }
              blurTimerRef.current = window.setTimeout(() => {
                blurTimerRef.current = null;
                setFocused(false);
              }, 120);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                submitCurrent();
              }
            }}
            onPaste={(e) => {
              if (!isAnalyze) return;
              const pasted = e.clipboardData?.getData('text')?.trim();
              if (!pasted) return;
              const extracted = extractFirstHttpUrl(pasted) ?? pasted;
              if (detectExternalPlaylistSource(extracted)) {
                e.preventDefault();
                onUrlChange(extracted);
                onAnalyzeUrl(extracted);
                setFocused(false);
                inputRef.current?.blur();
              }
            }}
            onChange={(e) => {
              const nextVal = e.target.value.replace(/\r?\n/g, '');
              if (isAnalyze) onUrlChange(nextVal);
              else onFilterChange(nextVal);
            }}
            placeholder=""
            className={`w-full min-w-0 bg-transparent py-2 px-1.5 text-base leading-snug text-[var(--text-primary)] focus:outline-none resize-none overflow-hidden max-h-32 ${
              isAnalyze ? 'break-all' : 'break-words'
            }`}
          />
        </div>

        {value.length > 0 && (
          <button
            type="button"
            onClick={() => (isAnalyze ? onUrlChange('') : onFilterChange(''))}
            aria-label={t.analyzer.clearTitle}
            className="w-9 h-10 flex items-center justify-center rounded-xl text-[var(--text-secondary)] active:bg-white/[0.08] flex-shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        )}

        {isAnalyze && (
          <button
            type="submit"
            disabled={isLoading || !urlValue.trim()}
            aria-label={t.analyzer.analyzeTitle}
            className="w-10 h-10 flex items-center justify-center rounded-xl bg-rose-500 text-white disabled:opacity-40 active:scale-95 transition-transform shadow-md shadow-rose-500/25 flex-shrink-0"
          >
            <ArrowRight className="w-4 h-4" />
          </button>
        )}
      </form>
    </div>
  );
};
