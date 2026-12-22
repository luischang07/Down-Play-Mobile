import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

interface TooltipState {
  text: string;
  x: number;
  y: number;
  placement: 'above' | 'below';
}

const HOLD_DELAY_MS = 450;
const MOVE_CANCEL_PX = 10;
const LINGER_AFTER_RELEASE_MS = 1100;

function extractTooltipLabel(el: HTMLElement): string | null {
  const custom = el.getAttribute('data-tooltip')?.trim();
  if (custom) return custom;
  const aria = el.getAttribute('aria-label')?.trim();
  if (aria) return aria;
  const title = el.getAttribute('title')?.trim();
  if (title) return title;
  return null;
}

/**
 * Global touch/pointer long-press tooltip for icon buttons (`aria-label`, `title`, or `data-tooltip`).
 * Suppresses the trailing `click` event once a long-press tooltip has been shown.
 */
export const LongPressTooltip: React.FC = () => {
  const [tip, setTip] = useState<TooltipState | null>(null);
  const holdTimerRef = useRef<number | null>(null);
  const hideTimerRef = useRef<number | null>(null);
  const suppressClickUntilRef = useRef<number>(0);
  const activeRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    target: HTMLElement;
    shown: boolean;
  } | null>(null);

  useEffect(() => {
    const clearHold = () => {
      if (holdTimerRef.current !== null) {
        window.clearTimeout(holdTimerRef.current);
        holdTimerRef.current = null;
      }
    };
    const clearHide = () => {
      if (hideTimerRef.current !== null) {
        window.clearTimeout(hideTimerRef.current);
        hideTimerRef.current = null;
      }
    };

    const showForTarget = (target: HTMLElement, text: string) => {
      const rect = target.getBoundingClientRect();
      const centerX = rect.left + rect.width / 2;
      const margin = 12;
      const clampedX = Math.min(window.innerWidth - margin, Math.max(margin, centerX));
      const placeBelow = rect.top < 76;
      const y = placeBelow ? rect.bottom + 10 : rect.top - 10;
      setTip({
        text,
        x: clampedX,
        y,
        placement: placeBelow ? 'below' : 'above',
      });
    };

    const onPointerDown = (e: PointerEvent) => {
      clearHold();
      clearHide();
      setTip(null);
      if (e.button > 0) return;

      const raw = e.target as HTMLElement | null;
      const btn = raw?.closest('button, [role="button"]') as HTMLElement | null;
      if (!btn || btn.hasAttribute('data-hold-confirm')) return;
      const label = extractTooltipLabel(btn);
      if (!label) return;

      activeRef.current = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        target: btn,
        shown: false,
      };

      holdTimerRef.current = window.setTimeout(() => {
        const cur = activeRef.current;
        if (!cur || !cur.target.isConnected) return;
        cur.shown = true;
        suppressClickUntilRef.current = Date.now() + 700;
        if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
          try {
            navigator.vibrate(10);
          } catch {
            // ignore
          }
        }
        showForTarget(cur.target, label);
      }, HOLD_DELAY_MS);
    };

    const onPointerMove = (e: PointerEvent) => {
      const cur = activeRef.current;
      if (!cur || cur.pointerId !== e.pointerId) return;
      const dist = Math.hypot(e.clientX - cur.startX, e.clientY - cur.startY);
      if (dist > MOVE_CANCEL_PX) {
        clearHold();
        if (!cur.shown) {
          activeRef.current = null;
        }
      }
    };

    const onPointerEnd = (e: PointerEvent) => {
      const cur = activeRef.current;
      if (!cur || cur.pointerId !== e.pointerId) return;
      clearHold();
      if (cur.shown) {
        suppressClickUntilRef.current = Date.now() + 400;
        clearHide();
        hideTimerRef.current = window.setTimeout(() => {
          setTip(null);
        }, LINGER_AFTER_RELEASE_MS);
      }
      activeRef.current = null;
    };

    const onClickCapture = (e: MouseEvent) => {
      if (Date.now() < suppressClickUntilRef.current) {
        e.preventDefault();
        e.stopPropagation();
        suppressClickUntilRef.current = 0;
      }
    };

    const onScroll = () => {
      clearHold();
      if (activeRef.current && !activeRef.current.shown) {
        activeRef.current = null;
      }
      setTip(null);
    };

    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('pointermove', onPointerMove, true);
    document.addEventListener('pointerup', onPointerEnd, true);
    document.addEventListener('pointercancel', onPointerEnd, true);
    document.addEventListener('click', onClickCapture, true);
    window.addEventListener('scroll', onScroll, true);

    return () => {
      clearHold();
      clearHide();
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('pointermove', onPointerMove, true);
      document.removeEventListener('pointerup', onPointerEnd, true);
      document.removeEventListener('pointercancel', onPointerEnd, true);
      document.removeEventListener('click', onClickCapture, true);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, []);

  if (!tip) return null;

  return createPortal(
    <div
      role="tooltip"
      className="dark-surface fixed z-[95] pointer-events-none px-3 py-1.5 rounded-xl bg-slate-950/95 border border-white/20 text-white text-xs font-medium shadow-2xl max-w-[78vw] text-center whitespace-nowrap truncate"
      style={{
        left: `${tip.x}px`,
        top: `${tip.y}px`,
        color: '#ffffff',
        transform:
          tip.placement === 'above'
            ? 'translate(-50%, -100%)'
            : 'translate(-50%, 0)',
      }}
    >
      {tip.text}
    </div>,
    document.body
  );
};
