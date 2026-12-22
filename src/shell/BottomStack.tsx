import React, { useEffect, useRef } from 'react';
import { AnimatePresence, motion } from 'motion/react';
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

  useEffect(() => {
    const el = stackRef.current;
    if (!el) return;
    const updateHeight = () => {
      const h = Math.ceil(el.getBoundingClientRect().height);
      document.documentElement.style.setProperty('--stack-h', `${h}px`);
    };
    updateHeight();
    const ro = new ResizeObserver(updateHeight);
    ro.observe(el);
    return () => ro.disconnect();
  }, [currentTab, isKeyboardOpen, hideSearchBar, Boolean(miniPlayerStrip)]);

  const showSearch = !(hideSearchBar && !isKeyboardOpen);

  return (
    <div
      ref={stackRef}
      className="absolute inset-x-0 z-20 pointer-events-none flex flex-col"
      style={{
        bottom: 'var(--kb-inset, 0px)',
        paddingBottom: isKeyboardOpen ? '6px' : 'calc(var(--safe-bottom) + 6px)',
      }}
    >
      <AnimatePresence initial={false}>
        {showSearch && (
          <motion.div
            key="search-bar-slot"
            initial={{ height: 0, opacity: 0, y: 18 }}
            animate={{ height: 'auto', opacity: 1, y: 0 }}
            exit={{ height: 0, opacity: 0, y: 18 }}
            transition={{ duration: 0.22, ease: [0.23, 1, 0.32, 1] }}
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
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence initial={false}>
        {!isKeyboardOpen && miniPlayerStrip && (
          <motion.div
            key="mini-player-strip-slot"
            initial={{ height: 0, opacity: 0, y: 20 }}
            animate={{ height: 'auto', opacity: 1, y: 0 }}
            exit={{ height: 0, opacity: 0, y: 20 }}
            transition={{ duration: 0.24, ease: [0.23, 1, 0.32, 1] }}
            className="pointer-events-auto overflow-hidden px-3 pt-0.5"
          >
            {miniPlayerStrip}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
