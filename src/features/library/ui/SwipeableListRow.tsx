import React, { useCallback, useEffect, useRef } from 'react';
import { prefersReducedMotionNow } from '../../../shared/hooks/usePrefersReducedMotion';

interface SwipeableListRowProps {
  id: string;
  isOpen: boolean;
  disabled?: boolean;
  actionWidth: number;
  actions: React.ReactNode;
  onOpenChange: (id: string | null) => void;
  onHorizontalSwipeStart?: () => void;
  children: React.ReactNode;
  className?: string;
}

/**
 * Mobile list row with swipe-left action reveal.
 * Slides the foreground card left while revealing a fixed-width action tray via GPU-composited transforms.
 */
export const SwipeableListRow: React.FC<SwipeableListRowProps> = ({
  id,
  isOpen,
  disabled = false,
  actionWidth,
  actions,
  onOpenChange,
  onHorizontalSwipeStart,
  children,
  className = '',
}) => {
  const cardRef = useRef<HTMLDivElement | null>(null);
  const trayRef = useRef<HTMLDivElement | null>(null);
  const willChangeTimerRef = useRef<number | null>(null);
  const swipeRef = useRef<{
    startX: number;
    startY: number;
    startTime: number;
    baseOffset: number;
    currentOffset: number;
    axis: 'pending' | 'h' | 'v';
  } | null>(null);
  const suppressClickUntilRef = useRef<number>(0);

  const clearWillChangeTimer = useCallback(() => {
    if (willChangeTimerRef.current !== null) {
      window.clearTimeout(willChangeTimerRef.current);
      willChangeTimerRef.current = null;
    }
  }, []);

  const applyTransform = useCallback(
    (x: number, animate: boolean, isSwiping = false) => {
      clearWillChangeTimer();
      const el = cardRef.current;
      const tray = trayRef.current;
      const shouldAnimate = animate && !prefersReducedMotionNow();
      const ease = '240ms cubic-bezier(0.22, 1, 0.36, 1)';
      const active = isSwiping || x !== 0;

      if (el) {
        if (active || shouldAnimate) {
          el.style.willChange = 'transform';
        } else {
          el.style.willChange = 'auto';
        }
        el.style.transition = shouldAnimate ? `transform ${ease}` : 'none';
        el.style.transform = x === 0 ? 'translate3d(0, 0, 0)' : `translate3d(${x}px, 0, 0)`;
      }
      if (tray) {
        const tx = Math.max(0, Math.min(actionWidth, actionWidth + x));
        const opacity = Math.min(1, Math.max(0, -x / 24));
        if (active || shouldAnimate) {
          tray.style.willChange = 'transform, opacity';
        } else {
          tray.style.willChange = 'auto';
        }
        tray.style.transition = shouldAnimate
          ? `transform ${ease}, opacity 160ms ease`
          : 'none';
        tray.style.transform = `translate3d(${tx}px, 0, 0)`;
        tray.style.opacity = String(opacity);
      }

      if (!active && shouldAnimate) {
        willChangeTimerRef.current = window.setTimeout(() => {
          willChangeTimerRef.current = null;
          if (swipeRef.current?.axis === 'h') return;
          if (cardRef.current) cardRef.current.style.willChange = 'auto';
          if (trayRef.current) trayRef.current.style.willChange = 'auto';
        }, 260);
      }
    },
    [actionWidth, clearWillChangeTimer]
  );

  useEffect(() => {
    return () => clearWillChangeTimer();
  }, [clearWillChangeTimer]);

  useEffect(() => {
    if (disabled && isOpen) {
      onOpenChange(null);
    }
    applyTransform(disabled || !isOpen ? 0 : -actionWidth, true, false);
  }, [isOpen, disabled, actionWidth, onOpenChange, applyTransform]);

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (disabled || e.touches.length !== 1) return;
    const t = e.touches[0];
    swipeRef.current = {
      startX: t.clientX,
      startY: t.clientY,
      startTime: performance.now(),
      baseOffset: isOpen ? -actionWidth : 0,
      currentOffset: isOpen ? -actionWidth : 0,
      axis: 'pending',
    };
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    const st = swipeRef.current;
    if (!st || disabled || e.touches.length !== 1) return;
    const t = e.touches[0];
    const dx = t.clientX - st.startX;
    const dy = t.clientY - st.startY;

    if (st.axis === 'pending') {
      if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
      if (Math.abs(dy) > Math.abs(dx)) {
        st.axis = 'v';
        return;
      }
      st.axis = 'h';
      onHorizontalSwipeStart?.();
    }

    if (st.axis !== 'h') return;
    e.stopPropagation();

    const raw = st.baseOffset + dx;
    let clamped = raw;
    if (raw > 0) {
      clamped = raw * 0.15;
    } else if (raw < -actionWidth) {
      clamped = -actionWidth + (raw + actionWidth) * 0.2;
    }
    st.currentOffset = clamped;
    applyTransform(clamped, false, true);
  };

  const handleTouchEnd = () => {
    const st = swipeRef.current;
    swipeRef.current = null;
    if (!st || st.axis !== 'h') return;

    suppressClickUntilRef.current = performance.now() + 260;
    const dt = Math.max(1, performance.now() - st.startTime);
    const velocity = (st.currentOffset - st.baseOffset) / dt; // px per ms
    const shouldOpen = st.currentOffset < -actionWidth * 0.4 || velocity < -0.35;

    applyTransform(shouldOpen ? -actionWidth : 0, true, false);
    if (shouldOpen !== isOpen) {
      onOpenChange(shouldOpen ? id : null);
    }
  };

  const handleTouchCancel = () => {
    const st = swipeRef.current;
    swipeRef.current = null;
    if (!st || st.axis !== 'h') return;

    applyTransform(0, true, false);
    if (isOpen) {
      onOpenChange(null);
    }
  };

  const handleCardClickCapture = (e: React.MouseEvent<HTMLDivElement>) => {
    if (performance.now() < suppressClickUntilRef.current) {
      e.stopPropagation();
      e.preventDefault();
      return;
    }
    if (isOpen) {
      e.stopPropagation();
      e.preventDefault();
      onOpenChange(null);
    }
  };

  return (
    <div className={`relative overflow-hidden rounded-[20px] ${className}`.trim()}>
      {/* Fixed-width action tiles revealed purely via compositor transform + opacity */}
      <div
        ref={trayRef}
        aria-hidden={!isOpen}
        onTouchStart={(e) => e.stopPropagation()}
        className={`absolute inset-y-0 right-0 flex items-stretch justify-end gap-2 pl-2 overflow-hidden ${
          isOpen ? 'pointer-events-auto' : 'pointer-events-none'
        }`}
        style={{
          width: `${actionWidth}px`,
          transform: `translate3d(${actionWidth}px, 0, 0)`,
          opacity: 0,
          willChange: 'auto',
        }}
      >
        {actions}
      </div>

      {/* Foreground card */}
      <div
        ref={cardRef}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchCancel}
        onClickCapture={handleCardClickCapture}
        style={{ willChange: 'auto', touchAction: 'pan-y' }}
        className="relative z-10"
      >
        {children}
      </div>
    </div>
  );
};
