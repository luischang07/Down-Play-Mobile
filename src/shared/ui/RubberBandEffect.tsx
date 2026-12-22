import React, { useEffect } from 'react';

const MAX_STRETCH_PX = 52;
const RESISTANCE = 135;

function findScrollable(start: HTMLElement | null): HTMLElement | null {
  let el: HTMLElement | null = start;
  while (el && el !== document.body && el !== document.documentElement) {
    if (
      el.classList.contains('mobile-scroll') ||
      el.dataset.rubberBand === 'true' ||
      ((getComputedStyle(el).overflowY === 'auto' ||
        getComputedStyle(el).overflowY === 'scroll') &&
        el.scrollHeight > el.clientHeight + 2)
    ) {
      return el;
    }
    el = el.parentElement;
  }
  return null;
}

/**
 * Adds a tactile native rubber-band overscroll bounce at the top/bottom edges of all
 * scrollable containers (`.mobile-scroll` and overflow-y scroll containers) across the app.
 */
export const RubberBandEffect: React.FC = () => {
  useEffect(() => {
    let scroller: HTMLElement | null = null;
    let startY = 0;
    let startX = 0;
    let activeStretch = 0;
    let locked: 'none' | 'v' | 'h' = 'none';
    let cleanupTimer: number | null = null;

    const resetTransform = (el: HTMLElement) => {
      el.style.transition = 'transform 300ms cubic-bezier(0.22, 1, 0.36, 1)';
      el.style.transform = 'translate3d(0, 0, 0)';
      if (cleanupTimer !== null) window.clearTimeout(cleanupTimer);
      cleanupTimer = window.setTimeout(() => {
        el.style.transition = '';
        el.style.transform = '';
      }, 320);
    };

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      const target = e.target as HTMLElement | null;
      if (!target || target.closest('[data-scrubber="true"]')) return;
      const found = findScrollable(target);
      if (!found) {
        scroller = null;
        return;
      }
      scroller = found;
      startY = e.touches[0].clientY;
      startX = e.touches[0].clientX;
      activeStretch = 0;
      locked = 'none';
      if (cleanupTimer !== null) {
        window.clearTimeout(cleanupTimer);
        cleanupTimer = null;
      }
      found.style.transition = '';
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!scroller || e.touches.length !== 1) return;
      const dy = e.touches[0].clientY - startY;
      const dx = e.touches[0].clientX - startX;

      if (locked === 'none') {
        if (Math.abs(dy) < 6 && Math.abs(dx) < 6) return;
        locked = Math.abs(dy) >= Math.abs(dx) ? 'v' : 'h';
      }
      if (locked !== 'v') return;

      const atTop = scroller.scrollTop <= 1;
      const atBottom = scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2;

      if ((atTop && dy > 0) || (atBottom && dy < 0)) {
        const damped = Math.sign(dy) * MAX_STRETCH_PX * (1 - Math.exp(-Math.abs(dy) / RESISTANCE));
        activeStretch = damped;
        scroller.style.transition = 'none';
        scroller.style.transform = `translate3d(0, ${damped.toFixed(1)}px, 0)`;
      } else if (activeStretch !== 0) {
        activeStretch = 0;
        scroller.style.transform = '';
      }
    };

    const onTouchEnd = () => {
      if (scroller && activeStretch !== 0) {
        resetTransform(scroller);
      }
      scroller = null;
      activeStretch = 0;
      locked = 'none';
    };

    document.addEventListener('touchstart', onTouchStart, { passive: true });
    document.addEventListener('touchmove', onTouchMove, { passive: true });
    document.addEventListener('touchend', onTouchEnd, { passive: true });
    document.addEventListener('touchcancel', onTouchEnd, { passive: true });

    return () => {
      if (cleanupTimer !== null) window.clearTimeout(cleanupTimer);
      document.removeEventListener('touchstart', onTouchStart);
      document.removeEventListener('touchmove', onTouchMove);
      document.removeEventListener('touchend', onTouchEnd);
      document.removeEventListener('touchcancel', onTouchEnd);
    };
  }, []);

  return null;
};
