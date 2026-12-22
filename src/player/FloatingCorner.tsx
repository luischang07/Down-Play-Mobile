import React, { useCallback, useLayoutEffect, useRef } from 'react';
import { Music, Pause, Play, X } from 'lucide-react';
import { DownloadTask } from '../shared/types';
import {
  CornerId,
  computeCornerBounds,
  getCornerPosition,
  snapToNearestCorner,
} from './playerGestureMath';

export interface VideoSlotRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface FloatingCornerProps {
  task: DownloadTask;
  isAudio: boolean;
  isPlaying: boolean;
  onExpand: () => void;
  onClose: () => void;
  onTogglePlay: () => void;
  onSyncVideoRect: (rect: VideoSlotRect | null) => void;
}

const MIN_CORNER_WIDTH = 148;
const EDGE_MARGIN = 10;

function getSafeInsets() {
  const rootStyle = getComputedStyle(document.documentElement);
  const stackH = parseFloat(rootStyle.getPropertyValue('--stack-h')) || 72;
  const safeTop = parseFloat(rootStyle.getPropertyValue('--safe-top')) || 0;
  return { top: safeTop + 56, bottom: stackH + 8 };
}

export const FloatingCorner: React.FC<FloatingCornerProps> = React.memo(({
  task,
  isAudio,
  isPlaying,
  onExpand,
  onClose,
  onTogglePlay,
  onSyncVideoRect,
}) => {
  const initialW = Math.min(264, Math.max(204, Math.round(window.innerWidth * 0.56)));
  const initialH = Math.round((initialW * 9) / 16);

  const boxRef = useRef<HTMLDivElement | null>(null);
  const cornerRef = useRef<CornerId>('bottom-right');
  const initializedRef = useRef(false);
  const rectRef = useRef<VideoSlotRect>({ left: 12, top: 120, width: initialW, height: initialH });
  if (!initializedRef.current) {
    initializedRef.current = true;
    const insets = getSafeInsets();
    const bounds = computeCornerBounds(
      window.innerWidth,
      window.innerHeight,
      initialW,
      initialH,
      insets.top,
      insets.bottom,
      EDGE_MARGIN
    );
    const pos = getCornerPosition('bottom-right', bounds);
    rectRef.current = { left: pos.x, top: pos.y, width: initialW, height: initialH };
  }

  const animFrameRef = useRef<number | null>(null);
  const moveRafRef = useRef<number | null>(null);
  const pendingRectRef = useRef<VideoSlotRect | null>(null);
  const appliedSizeRef = useRef<{ width: number; height: number }>({ width: -1, height: -1 });
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    origLeft: number;
    origTop: number;
    t: number;
    moved: boolean;
  } | null>(null);
  const pinchRef = useRef<{
    startDist: number;
    startWidth: number;
    startCenterX: number;
    startCenterY: number;
    startMidX: number;
    startMidY: number;
  } | null>(null);
  const wasPinchingRef = useRef(false);

  const cancelAnim = useCallback(() => {
    if (animFrameRef.current !== null) {
      cancelAnimationFrame(animFrameRef.current);
      animFrameRef.current = null;
    }
    if (moveRafRef.current !== null) {
      cancelAnimationFrame(moveRafRef.current);
      moveRafRef.current = null;
    }
    pendingRectRef.current = null;
  }, []);

  const applyRect = useCallback(
    (next: VideoSlotRect) => {
      rectRef.current = next;
      const el = boxRef.current;
      if (el) {
        el.style.transform = `translate3d(${next.left}px, ${next.top}px, 0)`;
        if (appliedSizeRef.current.width !== next.width) {
          el.style.width = `${next.width}px`;
          appliedSizeRef.current.width = next.width;
        }
        if (appliedSizeRef.current.height !== next.height) {
          el.style.height = `${next.height}px`;
          appliedSizeRef.current.height = next.height;
        }
      }
      onSyncVideoRect(next);
    },
    [onSyncVideoRect]
  );

  // Coalesce high-frequency touch events (120-240Hz) to a single DOM update per vsync frame
  const scheduleRect = useCallback(
    (next: VideoSlotRect) => {
      pendingRectRef.current = next;
      if (moveRafRef.current === null) {
        moveRafRef.current = requestAnimationFrame(() => {
          moveRafRef.current = null;
          const r = pendingRectRef.current;
          pendingRectRef.current = null;
          if (r) applyRect(r);
        });
      }
    },
    [applyRect]
  );

  const animateTo = useCallback(
    (target: VideoSlotRect, durationMs = 220) => {
      cancelAnim();
      const from = { ...rectRef.current };
      const start = performance.now();

      const step = (now: number) => {
        const rawT = Math.min(1, (now - start) / durationMs);
        // Ease-out cubic
        const ease = 1 - Math.pow(1 - rawT, 3);
        const cur: VideoSlotRect = {
          left: from.left + (target.left - from.left) * ease,
          top: from.top + (target.top - from.top) * ease,
          width: from.width + (target.width - from.width) * ease,
          height: from.height + (target.height - from.height) * ease,
        };
        applyRect(cur);
        if (rawT < 1) {
          animFrameRef.current = requestAnimationFrame(step);
        } else {
          animFrameRef.current = null;
        }
      };

      animFrameRef.current = requestAnimationFrame(step);
    },
    [applyRect, cancelAnim]
  );

  const clampAndSnap = useCallback(
    (cur: VideoSlotRect, vx: number, vy: number, animate = true) => {
      const insets = getSafeInsets();
      const maxW = Math.max(MIN_CORNER_WIDTH, window.innerWidth - EDGE_MARGIN * 2);
      const w = Math.min(maxW, Math.max(MIN_CORNER_WIDTH, cur.width));
      const h = Math.round((w * 9) / 16);
      const bounds = computeCornerBounds(
        window.innerWidth,
        window.innerHeight,
        w,
        h,
        insets.top,
        insets.bottom,
        EDGE_MARGIN
      );
      const snapped = snapToNearestCorner({ x: cur.left, y: cur.top }, { x: vx, y: vy }, bounds);
      cornerRef.current = snapped.corner;
      const target: VideoSlotRect = {
        left: snapped.position.x,
        top: snapped.position.y,
        width: w,
        height: h,
      };
      if (animate) {
        animateTo(target);
      } else {
        applyRect(target);
      }
    },
    [animateTo, applyRect]
  );

  useLayoutEffect(() => {
    applyRect(rectRef.current);
    const onResize = () => {
      clampAndSnap(rectRef.current, 0, 0, false);
    };
    window.addEventListener('resize', onResize);
    return () => {
      cancelAnim();
      window.removeEventListener('resize', onResize);
      onSyncVideoRect(null);
    };
  }, [applyRect, cancelAnim, clampAndSnap, onSyncVideoRect]);

  const startPinchIfReady = () => {
    const pts = Array.from(pointersRef.current.values());
    if (pts.length !== 2) return;
    const dx = pts[1].x - pts[0].x;
    const dy = pts[1].y - pts[0].y;
    const dist = Math.max(20, Math.hypot(dx, dy));
    const midX = (pts[0].x + pts[1].x) / 2;
    const midY = (pts[0].y + pts[1].y) / 2;
    const cur = rectRef.current;
    pinchRef.current = {
      startDist: dist,
      startWidth: cur.width,
      startCenterX: cur.left + cur.width / 2,
      startCenterY: cur.top + cur.height / 2,
      startMidX: midX,
      startMidY: midY,
    };
    wasPinchingRef.current = true;
    dragRef.current = null;
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('button')) return;
    cancelAnim();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size === 2) {
      startPinchIfReady();
      return;
    }

    if (pointersRef.current.size === 1) {
      wasPinchingRef.current = false;
      const cur = rectRef.current;
      dragRef.current = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        origLeft: cur.left,
        origTop: cur.top,
        t: performance.now(),
        moved: false,
      };
    }
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!pointersRef.current.has(e.pointerId)) return;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    // Two-finger pinch-to-zoom (up to full device width)
    if (pointersRef.current.size === 2 && pinchRef.current) {
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.max(20, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y));
      const midX = (pts[0].x + pts[1].x) / 2;
      const midY = (pts[0].y + pts[1].y) / 2;
      const p = pinchRef.current;

      const maxW = Math.max(MIN_CORNER_WIDTH, window.innerWidth - EDGE_MARGIN * 2);
      const nextW = Math.min(maxW, Math.max(MIN_CORNER_WIDTH, Math.round(p.startWidth * (dist / p.startDist))));
      const nextH = Math.round((nextW * 9) / 16);

      const centerX = p.startCenterX + (midX - p.startMidX);
      const centerY = p.startCenterY + (midY - p.startMidY);
      const insets = getSafeInsets();
      const bounds = computeCornerBounds(
        window.innerWidth,
        window.innerHeight,
        nextW,
        nextH,
        insets.top,
        insets.bottom,
        EDGE_MARGIN
      );
      const nextLeft = Math.min(bounds.maxX, Math.max(bounds.minX, centerX - nextW / 2));
      const nextTop = Math.min(bounds.maxY, Math.max(bounds.minY, centerY - nextH / 2));

      scheduleRect({ left: nextLeft, top: nextTop, width: nextW, height: nextH });
      return;
    }

    // Single-finger drag
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    if (Math.abs(dx) > 6 || Math.abs(dy) > 6) {
      d.moved = true;
    }
    const cur = rectRef.current;
    scheduleRect({
      left: d.origLeft + dx,
      top: d.origTop + dy,
      width: cur.width,
      height: cur.height,
    });
  };

  const handlePointerUpOrCancel = (e: React.PointerEvent) => {
    pointersRef.current.delete(e.pointerId);

    if (pointersRef.current.size < 2 && pinchRef.current) {
      pinchRef.current = null;
    }

    if (wasPinchingRef.current) {
      if (pointersRef.current.size === 0) {
        wasPinchingRef.current = false;
        clampAndSnap(rectRef.current, 0, 0, true);
      }
      dragRef.current = null;
      return;
    }

    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    dragRef.current = null;

    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    const dt = Math.max(16, performance.now() - d.t) / 1000;
    const vx = dx / dt;
    const vy = dy / dt;

    if (!d.moved) {
      onExpand();
      return;
    }

    const cur = pendingRectRef.current ?? rectRef.current;
    if (pendingRectRef.current) {
      applyRect(pendingRectRef.current);
      pendingRectRef.current = null;
    }
    // Only dismiss when explicitly dragged off the left/right screen edge
    const draggedPastEdge =
      cur.left < -cur.width * 0.42 || cur.left + cur.width > window.innerWidth + cur.width * 0.42;
    if (draggedPastEdge) {
      onClose();
      return;
    }

    clampAndSnap(cur, vx, vy, true);
  };

  return (
    <div
      ref={boxRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUpOrCancel}
      onPointerCancel={handlePointerUpOrCancel}
      style={{
        width: `${rectRef.current.width}px`,
        height: `${rectRef.current.height}px`,
        left: 0,
        top: 0,
        transform: `translate3d(${rectRef.current.left}px, ${rectRef.current.top}px, 0)`,
        willChange: 'transform',
        contain: 'layout style paint',
        boxShadow: '0 6px 18px rgba(0, 0, 0, 0.45)',
      }}
      className={`fixed z-[32] rounded-[14px] overflow-hidden border border-white/25 touch-none select-none dark-surface ${
        isAudio ? 'bg-black' : 'bg-transparent'
      }`}
    >
      {/* Audio-only cover art + equalizer */}
      {isAudio && (
        <div className="absolute inset-0 bg-[var(--bg-card)] flex items-center justify-center">
          {task.thumbnail ? (
            <img
              src={task.thumbnail}
              alt={task.title}
              className="w-full h-full object-cover opacity-80"
            />
          ) : (
            <Music className="w-8 h-8 text-rose-400" />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-black/35" />
          {isPlaying && (
            <div className="absolute bottom-2 left-2.5 flex items-end gap-0.5 h-4">
              <span className="w-1 h-4 rounded-full bg-rose-400 eq-bar-1" />
              <span className="w-1 h-4 rounded-full bg-rose-400 eq-bar-2" />
              <span className="w-1 h-4 rounded-full bg-rose-400 eq-bar-3" />
            </div>
          )}
        </div>
      )}

      {/* Top-left Play/Pause button (crisp white fill over dark pill with light border for any video bg or theme) */}
      <button
        type="button"
        onPointerDown={(e) => e.stopPropagation()}
        onPointerUp={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          onTogglePlay();
        }}
        aria-label={isPlaying ? 'Pause' : 'Play'}
        style={{ color: '#ffffff' }}
        className="dark-surface absolute top-1.5 left-1.5 z-[35] w-8 h-8 rounded-full bg-black/80 border border-white/30 text-white shadow-lg flex items-center justify-center active:scale-90"
      >
        {isPlaying ? (
          <Pause className="w-3.5 h-3.5" fill="currentColor" strokeWidth={2.2} />
        ) : (
          <Play className="w-3.5 h-3.5 ml-0.5" fill="currentColor" strokeWidth={2.2} />
        )}
      </button>

      {/* Top-right Close button */}
      <button
        type="button"
        onPointerDown={(e) => e.stopPropagation()}
        onPointerUp={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          onClose();
        }}
        aria-label="Close mini-player"
        style={{ color: '#ffffff' }}
        className="dark-surface absolute top-1.5 right-1.5 z-[35] w-8 h-8 rounded-full bg-black/80 border border-white/30 text-white shadow-lg flex items-center justify-center active:scale-90"
      >
        <X className="w-3.5 h-3.5" strokeWidth={2.5} />
      </button>
    </div>
  );
});
