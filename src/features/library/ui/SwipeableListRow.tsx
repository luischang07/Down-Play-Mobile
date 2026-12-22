import React, { useEffect, useRef } from 'react';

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
 * Slides the foreground card left while expanding standalone colored action tiles beside it.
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
  const swipeRef = useRef<{
    startX: number;
    startY: number;
    startTime: number;
    baseOffset: number;
    currentOffset: number;
    axis: 'pending' | 'h' | 'v';
  } | null>(null);
  const suppressClickUntilRef = useRef<number>(0);

  const applyTransform = (x: number, animate: boolean) => {
    const el = cardRef.current;
    const tray = trayRef.current;
    const ease = '240ms cubic-bezier(0.22, 1, 0.36, 1)';
    if (el) {
      el.style.transition = animate ? `transform ${ease}` : 'none';
      el.style.transform = x === 0 ? 'translate3d(0, 0, 0)' : `translate3d(${x}px, 0, 0)`;
    }
    if (tray) {
      const revealW = Math.max(0, Math.min(actionWidth + 24, -x));
      const opacity = Math.min(1, Math.max(0, -x / 24));
      tray.style.transition = animate ? `width ${ease}, opacity 160ms ease` : 'none';
      tray.style.width = `${revealW}px`;
      tray.style.opacity = String(opacity);
    }
  };

  useEffect(() => {
    if (disabled && isOpen) {
      onOpenChange(null);
    }
    applyTransform(disabled || !isOpen ? 0 : -actionWidth, true);
  }, [isOpen, disabled, actionWidth, onOpenChange]);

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
    applyTransform(clamped, false);
  };

  const handleTouchEnd = () => {
    const st = swipeRef.current;
    swipeRef.current = null;
    if (!st || st.axis !== 'h') return;

    suppressClickUntilRef.current = performance.now() + 260;
    const dt = Math.max(1, performance.now() - st.startTime);
    const velocity = (st.currentOffset - st.baseOffset) / dt; // px per ms
    const shouldOpen = st.currentOffset < -actionWidth * 0.4 || velocity < -0.35;

    applyTransform(shouldOpen ? -actionWidth : 0, true);
    if (shouldOpen !== isOpen) {
      onOpenChange(shouldOpen ? id : null);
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
      {/* Standalone colored swipe-left action tiles (no outer box) */}
      <div
        ref={trayRef}
        aria-hidden={!isOpen}
        onTouchStart={(e) => e.stopPropagation()}
        className={`absolute inset-y-0 right-0 flex items-stretch justify-end gap-2 pl-2 overflow-hidden ${
          isOpen ? 'pointer-events-auto' : 'pointer-events-none'
        }`}
        style={{ width: 0, opacity: 0 }}
      >
        {actions}
      </div>

      {/* Foreground card */}
      <div
        ref={cardRef}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchEnd}
        onClickCapture={handleCardClickCapture}
        style={{ willChange: 'transform', touchAction: 'pan-y' }}
        className="relative z-10"
      >
        {children}
      </div>
    </div>
  );
};
