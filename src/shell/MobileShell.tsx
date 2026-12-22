import React, { useEffect, useRef, useState } from 'react';
import {
  animate,
  m,
  useMotionValue,
  useTransform,
} from 'motion/react';
import { ActiveTab } from '../shared/types';
import { PushDrawer } from './PushDrawer';
import { MobileHeader } from './MobileHeader';
import { BottomStack } from './BottomStack';
import { useLanguage } from '../app/providers/LanguageContext';

interface MobileShellProps {
  currentTab: ActiveTab;
  isDrawerOpen: boolean;
  isKeyboardOpen: boolean;
  queueCount: number;
  globalSpeed: string;
  engineStatus?: {
    ytDlpVersion: string | null;
    ffmpegReady: boolean;
  };
  urlValue: string;
  filterQuery: string;
  recentUrls: string[];
  isLoading: boolean;
  onOpenDrawer: () => void;
  onCloseDrawer: () => void;
  onSelectTab: (tab: ActiveTab) => void;
  onUrlChange: (url: string) => void;
  onAnalyzeUrl: (url: string) => void;
  onFilterChange: (query: string) => void;
  onDeleteRecentUrl?: (url: string) => void;
  miniPlayerStrip?: React.ReactNode;
  children: React.ReactNode;
}

const DRAWER_SPRING = { type: 'spring' as const, stiffness: 340, damping: 34, mass: 0.9 };

function computeDrawerWidth(): number {
  if (typeof window === 'undefined') return 260;
  return Math.min(300, Math.round(window.innerWidth * 0.66));
}

export const MobileShell: React.FC<MobileShellProps> = ({
  currentTab,
  isDrawerOpen,
  isKeyboardOpen,
  queueCount,
  globalSpeed,
  engineStatus,
  urlValue,
  filterQuery,
  recentUrls,
  isLoading,
  onOpenDrawer,
  onCloseDrawer,
  onSelectTab,
  onUrlChange,
  onAnalyzeUrl,
  onFilterChange,
  onDeleteRecentUrl,
  miniPlayerStrip,
  children,
}) => {
  const { t } = useLanguage();
  const [drawerWidth, setDrawerWidth] = useState<number>(computeDrawerWidth);
  const [isDragging, setIsDragging] = useState(false);
  const [hideSearchBar, setHideSearchBar] = useState(false);
  const shellRef = useRef<HTMLDivElement | null>(null);
  const mainScrollRef = useRef<HTMLElement | null>(null);
  const lastScrollTopRef = useRef(0);
  const progress = useMotionValue(isDrawerOpen ? 1 : 0);

  useEffect(() => {
    setHideSearchBar(false);
    lastScrollTopRef.current = 0;
  }, [currentTab]);

  const handleMainScroll = (e: React.UIEvent<HTMLElement>) => {
    if (currentTab !== 'library') return;
    const top = e.currentTarget.scrollTop;
    const delta = top - lastScrollTopRef.current;
    if (top <= 16) {
      if (hideSearchBar) setHideSearchBar(false);
    } else if (delta > 12) {
      if (!hideSearchBar) setHideSearchBar(true);
    } else if (delta < -10) {
      if (hideSearchBar) setHideSearchBar(false);
    }
    lastScrollTopRef.current = top;
  };
  const isDraggingRef = useRef(false);
  const didDragRef = useRef(false);
  const dragRef = useRef<{
    startX: number;
    startY: number;
    startProgress: number;
    lastX: number;
    lastT: number;
    vx: number;
    lockedAxis: 'h' | 'v' | null;
  } | null>(null);

  useEffect(() => {
    const onResize = () => setDrawerWidth(computeDrawerWidth());
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    if (isDraggingRef.current) return;
    const ctrl = animate(progress, isDrawerOpen ? 1 : 0, DRAWER_SPRING);
    return () => ctrl.stop();
  }, [isDrawerOpen, progress]);

  // Animate ONLY GPU-composited transform properties (no per-frame boxShadow/borderRadius repaint)
  const cardTransform = useTransform(progress, (p) => {
    const x = p * drawerWidth;
    const scale = 1 - p * 0.14;
    const rotY = -p * 10;
    return `perspective(1200px) translate3d(${x.toFixed(1)}px, 0, 0) scale(${scale.toFixed(4)}) rotateY(${rotY.toFixed(2)}deg)`;
  });
  const scrimOpacity = useTransform(progress, [0, 1], [0, 0.18]);

  const isElevated = isDrawerOpen || isDragging;

  const handleTouchStart = (e: React.TouchEvent) => {
    didDragRef.current = false;
    if (e.touches.length !== 1) return;
    const targetNode = e.target as Node | null;
    const targetEl = e.target as HTMLElement | null;
    // Block drawer swipe when touch starts in a portal or while any modal/dialog is open
    if (
      !targetNode ||
      (shellRef.current && !shellRef.current.contains(targetNode)) ||
      targetEl?.closest('[role="dialog"], [aria-modal="true"], [data-modal="true"]') ||
      document.querySelector('[role="dialog"], [aria-modal="true"], [data-modal="true"]')
    ) {
      dragRef.current = null;
      return;
    }
    // Never hijack touches inside horizontally scrollable pill menus or swipeable cards
    if (
      !isDrawerOpen &&
      targetEl?.closest('[data-horizontal-scroll="true"], [data-no-drawer-swipe="true"]')
    ) {
      dragRef.current = null;
      return;
    }
    const t = e.touches[0];
    if (!isDrawerOpen && t.clientX < 24) {
      dragRef.current = null;
      return;
    }
    dragRef.current = {
      startX: t.clientX,
      startY: t.clientY,
      startProgress: progress.get(),
      lastX: t.clientX,
      lastT: performance.now(),
      vx: 0,
      lockedAxis: null,
    };
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    const d = dragRef.current;
    if (!d || e.touches.length !== 1) return;
    const t = e.touches[0];
    const dx = t.clientX - d.startX;
    const dy = t.clientY - d.startY;

    if (!d.lockedAxis) {
      if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
      if (Math.abs(dy) > Math.abs(dx) * 0.9) {
        d.lockedAxis = 'v';
        return;
      }
      d.lockedAxis = 'h';
      isDraggingRef.current = true;
      didDragRef.current = true;
      setIsDragging(true);
    }

    if (d.lockedAxis !== 'h') return;

    const now = performance.now();
    const dt = Math.max(8, now - d.lastT);
    d.vx = ((t.clientX - d.lastX) / dt) * 1000;
    d.lastX = t.clientX;
    d.lastT = now;

    const next = Math.max(0, Math.min(1, d.startProgress + dx / Math.max(180, drawerWidth)));
    progress.set(next);
  };

  const handleTouchEnd = () => {
    const d = dragRef.current;
    dragRef.current = null;
    if (!d || d.lockedAxis !== 'h') return;

    isDraggingRef.current = false;
    setIsDragging(false);
    const p = progress.get();
    const shouldOpen = d.vx > 450 || (d.vx > -350 && p > 0.35);

    if (shouldOpen !== isDrawerOpen) {
      if (shouldOpen) onOpenDrawer();
      else onCloseDrawer();
    } else {
      animate(progress, isDrawerOpen ? 1 : 0, DRAWER_SPRING);
    }
  };

  return (
    <div
      ref={shellRef}
      className="relative w-screen h-[100dvh] bg-[var(--bg-sidebar)] text-[var(--text-primary)] overflow-hidden select-none font-sans"
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchEnd}
    >
      {/* Layer 0: Push-aside Drawer (isolated compositor layer behind card) */}
      <PushDrawer
        isOpen={isDrawerOpen}
        drawerWidth={drawerWidth}
        currentTab={currentTab}
        queueCount={queueCount}
        engineStatus={engineStatus}
        onSelectTab={onSelectTab}
        onClose={onCloseDrawer}
      />

      {/* Layer 1: 3D Push-Over Content Card */}
      <m.div
        className="relative z-10 w-full h-full"
        style={{
          transform: cardTransform,
          transformOrigin: 'left center',
          touchAction: isDrawerOpen ? 'none' : 'pan-y',
          willChange: isElevated ? 'transform' : 'auto',
        }}
      >
        {/* Opacity-faded shadow layer (compositor-only, avoids box-shadow repaint) */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-[28px] transition-opacity duration-[180ms] ease-out"
          style={{
            opacity: isElevated ? 1 : 0,
            boxShadow:
              '-20px 18px 48px rgba(0, 0, 0, 0.45), -4px 0 14px rgba(0, 0, 0, 0.25)',
          }}
        />

        <div
          className="relative w-full h-full bg-[var(--bg-app)] flex flex-col overflow-hidden"
          style={{
            borderRadius: isElevated ? '28px' : '0px',
            transition: 'border-radius 180ms ease-out',
          }}
        >
          <MobileHeader
            currentTab={currentTab}
            globalSpeed={globalSpeed}
            onOpenDrawer={onOpenDrawer}
          />

          <main
            ref={mainScrollRef}
            onScroll={handleMainScroll}
            className="flex-1 mobile-scroll px-4 py-3"
            style={{ paddingBottom: 'calc(var(--stack-h, 72px) + 16px)' }}
          >
            {children}
          </main>

          {/* Tap exposed card to close drawer — opacity tracks drag progress continuously */}
          <m.div
            role={isDrawerOpen ? 'button' : undefined}
            tabIndex={isDrawerOpen ? 0 : -1}
            aria-hidden={!isDrawerOpen}
            aria-label={isDrawerOpen ? t.sidebar.closeDrawer : undefined}
            style={{
              opacity: scrimOpacity,
              pointerEvents: isDrawerOpen ? 'auto' : 'none',
            }}
            onClick={() => {
              if (!isDrawerOpen || didDragRef.current) return;
              onCloseDrawer();
            }}
            onKeyDown={(e) => {
              if (!isDrawerOpen) return;
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onCloseDrawer();
              }
            }}
            className="absolute inset-0 z-30 bg-black cursor-pointer"
          />

          {/* Layer 2: Bottom Stack locked inside content card */}
          <div className={isDrawerOpen ? 'pointer-events-none' : ''}>
            <BottomStack
              currentTab={currentTab}
              isKeyboardOpen={isKeyboardOpen}
              hideSearchBar={hideSearchBar}
              urlValue={urlValue}
              filterQuery={filterQuery}
              recentUrls={recentUrls}
              isLoading={isLoading}
              onUrlChange={onUrlChange}
              onAnalyzeUrl={onAnalyzeUrl}
              onFilterChange={onFilterChange}
              onDeleteRecentUrl={onDeleteRecentUrl}
              miniPlayerStrip={miniPlayerStrip}
            />
          </div>
        </div>
      </m.div>
    </div>
  );
};
