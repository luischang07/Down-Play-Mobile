import React, { useCallback, useEffect, useRef } from 'react';
import { AnimatePresence, m } from 'motion/react';
import { ActiveTab } from '../shared/types';
import { ContextSearchBar } from './ContextSearchBar';

interface BottomStackProps {
  currentTab: ActiveTab;
  isKeyboardOpen: boolean;
  hideSearchBar?: boolean;
  urlValue: string;
  filterQuery: string;
  recentUrls: string[];
  isLoading: boolean;
  onUrlChange: (url: string) => void;
  onAnalyzeUrl: (url: string) => void;
  onFilterChange: (query: string) => void;
  onDeleteRecentUrl?: (url: string) => void;
  miniPlayerStrip?: React.ReactNode;
}

const STACK_EASE = [0.23, 1, 0.32, 1] as const;

export const BottomStack: React.FC<BottomStackProps> = ({
  currentTab,
  isKeyboardOpen,
  hideSearchBar = false,
  urlValue,
  filterQuery,
  recentUrls,
  isLoading,
  onUrlChange,
  onAnalyzeUrl,
  onFilterChange,
  onDeleteRecentUrl,
  miniPlayerStrip,
}) => {
  const stackRef = useRef<HTMLDivElement | null>(null);
  const lastHeightRef = useRef<number>(-1);

  const updateStackHeight = useCallback(() => {
    const el = stackRef.current;
    if (!el) return;
    const h = Math.ceil(el.getBoundingClientRect().height);
    if (lastHeightRef.current === h) return;
    lastHeightRef.current = h;
    document.documentElement.style.setProperty('--stack-h', `${h}px`);
  }, []);

  const hasMiniPlayer = Boolean(miniPlayerStrip);
  const showSearch = !(hideSearchBar && !isKeyboardOpen);

  useEffect(() => {
    updateStackHeight();
    window.addEventListener('resize', updateStackHeight);
    return () => window.removeEventListener('resize', updateStackHeight);
  }, [currentTab, isKeyboardOpen, showSearch, hasMiniPlayer, updateStackHeight]);

  return (
    <div
      ref={stackRef}
      className="absolute inset-x-0 z-20 pointer-events-none flex flex-col"
      style={{
        bottom: 'var(--kb-inset, 0px)',
        paddingBottom: isKeyboardOpen ? '6px' : 'calc(var(--safe-bottom) + 6px)',
      }}
    >
      <AnimatePresence initial={false} onExitComplete={updateStackHeight}>
        {showSearch && (
          <m.div
            key="search-bar-slot"
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 18, pointerEvents: 'none' }}
            transition={{ duration: 0.2, ease: STACK_EASE }}
            onAnimationComplete={updateStackHeight}
            className="pointer-events-auto"
          >
            <ContextSearchBar
              currentTab={currentTab}
              urlValue={urlValue}
              filterQuery={filterQuery}
              recentUrls={recentUrls}
              isLoading={isLoading}
              onUrlChange={onUrlChange}
              onAnalyzeUrl={onAnalyzeUrl}
              onFilterChange={onFilterChange}
              onDeleteRecentUrl={onDeleteRecentUrl}
            />
          </m.div>
        )}
      </AnimatePresence>

      <AnimatePresence initial={false} onExitComplete={updateStackHeight}>
        {!isKeyboardOpen && miniPlayerStrip && (
          <m.div
            key="mini-player-strip-slot"
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 20, pointerEvents: 'none' }}
            transition={{ duration: 0.22, ease: STACK_EASE }}
            onAnimationComplete={updateStackHeight}
            className="pointer-events-auto px-3 pt-0.5"
          >
            {miniPlayerStrip}
          </m.div>
        )}
      </AnimatePresence>
    </div>
  );
};
