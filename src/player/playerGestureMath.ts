export type CornerId = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';

export interface RectBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface Point2D {
  x: number;
  y: number;
}

/**
 * Resolves whether a downward drag on the full player sheet should minimize to corner.
 */
export function shouldMinimizeFromDrag(
  deltaY: number,
  velocityY: number,
  sheetHeight: number
): boolean {
  if (velocityY > 600) return true;
  if (sheetHeight <= 0) return deltaY > 120;
  const progress = deltaY / sheetHeight;
  return progress > 0.35;
}

/**
 * Computes safe bounds for the floating corner box so it avoids the header and bottom stack.
 */
export function computeCornerBounds(
  viewportWidth: number,
  viewportHeight: number,
  boxWidth: number,
  boxHeight: number,
  topInset: number,
  bottomInset: number,
  margin = 12
): RectBounds {
  const minX = margin;
  const maxX = Math.max(margin, viewportWidth - boxWidth - margin);
  const minY = topInset + margin;
  const maxY = Math.max(minY, viewportHeight - bottomInset - boxHeight - margin);
  return { minX, maxX, minY, maxY };
}

/**
 * Returns the (x, y) coordinates for a given corner within [bounds].
 */
export function getCornerPosition(corner: CornerId, bounds: RectBounds): Point2D {
  switch (corner) {
    case 'top-left':
      return { x: bounds.minX, y: bounds.minY };
    case 'top-right':
      return { x: bounds.maxX, y: bounds.minY };
    case 'bottom-left':
      return { x: bounds.minX, y: bounds.maxY };
    case 'bottom-right':
      return { x: bounds.maxX, y: bounds.maxY };
  }
}

/**
 * Snaps a dragged corner box (with velocity projection) to the nearest of the 4 corners.
 */
export function snapToNearestCorner(
  current: Point2D,
  velocity: Point2D,
  bounds: RectBounds
): { corner: CornerId; position: Point2D } {
  const projectedX = current.x + velocity.x * 0.12;
  const projectedY = current.y + velocity.y * 0.12;
  const midX = (bounds.minX + bounds.maxX) / 2;
  const midY = (bounds.minY + bounds.maxY) / 2;

  const isRight = projectedX >= midX;
  const isBottom = projectedY >= midY;
  const corner: CornerId = isBottom
    ? isRight
      ? 'bottom-right'
      : 'bottom-left'
    : isRight
      ? 'top-right'
      : 'top-left';

  return {
    corner,
    position: getCornerPosition(corner, bounds),
  };
}

/**
 * Returns true if the corner box was flung off-screen horizontally or downward to close.
 */
export function shouldCloseCornerFling(
  deltaX: number,
  deltaY: number,
  velocityX: number,
  velocityY: number,
  boxWidth: number
): boolean {
  if (Math.abs(velocityX) > 900 || Math.abs(deltaX) > boxWidth * 0.75) {
    return true;
  }
  if (velocityY > 950 && deltaY > 60) {
    return true;
  }
  return false;
}

export type StripSwipeAction = 'next' | 'previous' | 'close' | 'none';

/**
 * Classifies a swipe gesture on the MiniPlayerStrip.
 */
export function classifyStripSwipe(
  deltaX: number,
  deltaY: number,
  velocityX: number,
  velocityY: number
): StripSwipeAction {
  if (deltaY > 48 || velocityY > 550) {
    if (Math.abs(deltaY) >= Math.abs(deltaX)) {
      return 'close';
    }
  }
  if (deltaX <= -60 || velocityX <= -500) {
    return 'next';
  }
  if (deltaX >= 60 || velocityX >= 500) {
    return 'previous';
  }
  return 'none';
}

/**
 * YouTube-style swipe up on the stage enters fullscreen.
 */
export function shouldEnterFullscreenFromSwipe(
  deltaY: number,
  velocityY: number
): boolean {
  return deltaY <= -48 || velocityY <= -450;
}

/**
 * YouTube-style swipe down on the fullscreen stage exits fullscreen.
 */
export function shouldExitFullscreenFromSwipe(
  deltaY: number,
  velocityY: number
): boolean {
  return deltaY >= 48 || velocityY >= 450;
}

export const MIN_VIDEO_ZOOM = 1;
export const MAX_VIDEO_ZOOM = 4;

export interface VideoZoomTransform {
  scale: number;
  tx: number;
  ty: number;
}

export interface VideoPanBounds {
  maxX: number;
  maxY: number;
}

export function computePinchDistance(p1: Point2D, p2: Point2D): number {
  return Math.hypot(p2.x - p1.x, p2.y - p1.y);
}

export function computePinchMidpoint(p1: Point2D, p2: Point2D): Point2D {
  return {
    x: (p1.x + p2.x) / 2,
    y: (p1.y + p2.y) / 2,
  };
}

/**
 * Clamps live pinch-to-zoom scale (allows tiny elastic undershoot while actively pinching).
 */
export function clampVideoZoomScale(
  scale: number,
  options?: { allowUndershoot?: boolean }
): number {
  if (!Number.isFinite(scale)) return MIN_VIDEO_ZOOM;
  const min = options?.allowUndershoot ? 0.92 : MIN_VIDEO_ZOOM;
  return Math.max(min, Math.min(MAX_VIDEO_ZOOM, scale));
}

/**
 * Settles pinch-to-zoom scale on release, snapping near-1x back to 1.0.
 */
export function settleVideoZoomScale(scale: number): number {
  if (!Number.isFinite(scale) || scale < 1.08) return MIN_VIDEO_ZOOM;
  return Math.min(MAX_VIDEO_ZOOM, Number(scale.toFixed(2)));
}

/**
 * Computes the object-fit:contain rendered media box inside a stage container.
 */
export function computeFittedMediaSize(
  stageWidth: number,
  stageHeight: number,
  mediaWidth = 0,
  mediaHeight = 0
): { width: number; height: number } {
  const safeW = Math.max(1, stageWidth);
  const safeH = Math.max(1, stageHeight);
  if (mediaWidth <= 0 || mediaHeight <= 0) {
    return { width: safeW, height: safeH };
  }
  const stageAspect = safeW / safeH;
  const mediaAspect = mediaWidth / mediaHeight;
  if (mediaAspect > stageAspect) {
    return { width: safeW, height: safeW / mediaAspect };
  }
  return { width: safeH * mediaAspect, height: safeH };
}

/**
 * Computes maximum horizontal/vertical pan offsets so the zoomed video stays within bounds.
 */
export function computeVideoPanBounds(
  stageWidth: number,
  stageHeight: number,
  scale: number,
  mediaWidth = 0,
  mediaHeight = 0
): VideoPanBounds {
  if (!Number.isFinite(scale) || scale <= MIN_VIDEO_ZOOM) {
    return { maxX: 0, maxY: 0 };
  }
  const fitted = computeFittedMediaSize(stageWidth, stageHeight, mediaWidth, mediaHeight);
  const maxX = Math.max(0, (fitted.width * scale - stageWidth) / 2);
  const maxY = Math.max(0, (fitted.height * scale - stageHeight) / 2);
  return { maxX, maxY };
}

function clampAxisWithRubberBand(value: number, limit: number, rubberBand: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value > limit) {
    return rubberBand > 0 ? limit + (value - limit) * rubberBand : limit;
  }
  if (value < -limit) {
    return rubberBand > 0 ? -limit + (value + limit) * rubberBand : -limit;
  }
  return value;
}

/**
 * Clamps pan offsets (tx, ty) to video bounds, with optional edge rubber-banding during active drag.
 */
export function clampVideoPan(
  tx: number,
  ty: number,
  bounds: VideoPanBounds,
  options?: { rubberBand?: number }
): { tx: number; ty: number } {
  const rb = options?.rubberBand ?? 0;
  return {
    tx: clampAxisWithRubberBand(tx, bounds.maxX, rb),
    ty: clampAxisWithRubberBand(ty, bounds.maxY, rb),
  };
}

/**
 * Updates video zoom + pan so the point under the user's pinch midpoint stays anchored (YouTube-style).
 */
export function computeFocalZoomTransform(params: {
  prevScale: number;
  prevTx: number;
  prevTy: number;
  nextScale: number;
  prevFocalX: number;
  prevFocalY: number;
  nextFocalX: number;
  nextFocalY: number;
  stageCenterX: number;
  stageCenterY: number;
  stageWidth: number;
  stageHeight: number;
  mediaWidth?: number;
  mediaHeight?: number;
  rubberBand?: number;
}): VideoZoomTransform {
  const safePrevScale = Math.max(0.5, params.prevScale);
  const ratio = params.nextScale / safePrevScale;
  const prevFx = params.prevFocalX - params.stageCenterX;
  const prevFy = params.prevFocalY - params.stageCenterY;
  const nextFx = params.nextFocalX - params.stageCenterX;
  const nextFy = params.nextFocalY - params.stageCenterY;

  const rawTx = nextFx - (prevFx - params.prevTx) * ratio;
  const rawTy = nextFy - (prevFy - params.prevTy) * ratio;
  const bounds = computeVideoPanBounds(
    params.stageWidth,
    params.stageHeight,
    Math.max(MIN_VIDEO_ZOOM, params.nextScale),
    params.mediaWidth,
    params.mediaHeight
  );
  const clamped = clampVideoPan(rawTx, rawTy, bounds, { rubberBand: params.rubberBand ?? 0 });
  return {
    scale: params.nextScale,
    tx: clamped.tx,
    ty: clamped.ty,
  };
}

/**
 * Live YouTube-style upward swipe zoom preview before entering fullscreen.
 */
export function computeFullscreenSwipeEnterVisual(dy: number): {
  progress: number;
  scale: number;
  translateY: number;
  backdropOpacity: number;
} {
  const up = Math.max(0, -dy);
  // Smooth asymptotic damping so the video zooms clearly under the finger without running away
  const progress = Math.min(1, up / 140);
  const damped = up / (up + 115);
  return {
    progress,
    scale: 1 + damped * 0.36,
    translateY: -damped * 28,
    backdropOpacity: Math.min(0.65, progress * 0.65),
  };
}

/**
 * Live YouTube-style downward drag preview before exiting fullscreen.
 */
export function computeFullscreenSwipeExitVisual(
  dy: number,
  viewportHeight: number
): {
  progress: number;
  scale: number;
  translateY: number;
  backdropOpacity: number;
  borderRadius: number;
} {
  const down = Math.max(0, dy);
  const refH = Math.max(220, viewportHeight * 0.5);
  const progress = Math.min(1, down / refH);
  // Follow the finger closely with gentle resistance past the threshold
  const translateY = down <= 180 ? down * 0.92 : 180 * 0.92 + (down - 180) * 0.52;
  const scale = Math.max(0.78, 1 - progress * 0.2);
  const backdropOpacity = Math.max(0.15, 1 - progress * 0.8);
  const borderRadius = Math.round(progress * 20);
  return {
    progress,
    scale,
    translateY,
    backdropOpacity,
    borderRadius,
  };
}
