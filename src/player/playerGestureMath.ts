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
