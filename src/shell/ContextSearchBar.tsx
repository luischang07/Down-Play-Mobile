import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AnimatePresence, m } from 'motion/react';
import { Search, ArrowRight, X, Clock } from 'lucide-react';
import { ActiveTab } from '../shared/types';
import { getSearchBarMode, extractFirstHttpUrl } from './searchContext';
import { useLanguage } from '../app/providers/LanguageContext';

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
  const [arrivalPulseKey, setArrivalPulseKey] = useState(0);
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

  useEffect(() => {
    if (currentTab === 'analyzer') {
      setArrivalPulseKey((k) => k + 1);
    }
  }, [currentTab]);

  const isAnalyze = mode === 'analyze';
  const value = isAnalyze ? urlValue : filterQuery;

  // Auto-grow search/URL bar height when text wraps to multiple lines
  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const nextHeight = Math.min(el.scrollHeight, MAX_INPUT_HEIGHT_PX);
    el.style.height = `${nextHeight}px`;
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
          <AnimatePresence initial={false}>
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
                      Recent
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
                  exit={{ opacity: 0, height: 0, marginBottom: 0, transition: { duration: 0.18 } }}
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
                      Recent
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
        key={isAnalyze ? `analyze-${arrivalPulseKey}` : mode}
        onSubmit={handleSubmit}
        className={`flex items-end gap-1.5 px-3 py-1.5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-subtle)] shadow-2xl ${
          isAnalyze && arrivalPulseKey > 0 ? 'search-bar-arrival-pulse' : ''
        }`}
      >
        <div className="h-10 flex items-center flex-shrink-0 ml-1">
          <Search className="w-4 h-4 text-[var(--text-secondary)]" />
        </div>
        <textarea
          ref={inputRef}
          rows={1}
          inputMode={isAnalyze ? 'url' : 'search'}
          enterKeyHint={isAnalyze ? 'go' : 'search'}
          autoCapitalize="none"
          autoCorrect="off"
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
          onChange={(e) => {
            const nextVal = e.target.value.replace(/\r?\n/g, '');
            if (isAnalyze) onUrlChange(nextVal);
            else onFilterChange(nextVal);
          }}
          placeholder={
            isAnalyze
              ? t.analyzer.inputPlaceholder
              : mode === 'filter-library'
                ? 'Filter library...'
                : 'Filter queue...'
          }
          className={`flex-1 min-w-0 bg-transparent py-2 px-1.5 text-base leading-snug text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:outline-none resize-none overflow-y-auto max-h-32 ${
            isAnalyze ? 'break-all' : 'break-words'
          }`}
        />

        {value.length > 0 && (
          <button
            type="button"
            onClick={() => (isAnalyze ? onUrlChange('') : onFilterChange(''))}
            aria-label="Clear"
            className="w-9 h-10 flex items-center justify-center rounded-xl text-[var(--text-secondary)] active:bg-white/[0.08] flex-shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        )}

        {isAnalyze && (
          <button
            type="submit"
            disabled={isLoading || !urlValue.trim()}
            aria-label="Analyze"
            className="w-10 h-10 flex items-center justify-center rounded-xl bg-rose-500 text-white disabled:opacity-40 active:scale-95 transition-transform shadow-md shadow-rose-500/25 flex-shrink-0"
          >
            <ArrowRight className="w-4 h-4" />
          </button>
        )}
      </form>
    </div>
  );
};
