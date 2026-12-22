import { useCallback, useEffect, useState } from 'react';
import {
  CornerId,
  Point2D,
  RectBounds,
  computeCornerBounds,
  getCornerPosition,
  snapToNearestCorner,
} from './playerGestureMath';

export function useCornerPosition(boxWidth: number, boxHeight: number) {
  const [corner, setCorner] = useState<CornerId>('bottom-right');

  const getBounds = useCallback((): RectBounds => {
    const rootStyle = getComputedStyle(document.documentElement);
    const stackH = parseFloat(rootStyle.getPropertyValue('--stack-h')) || 72;
    const safeTop = parseFloat(rootStyle.getPropertyValue('--safe-top')) || 0;
    return computeCornerBounds(
      window.innerWidth,
      window.innerHeight,
      boxWidth,
      boxHeight,
      safeTop + 56,
      stackH + 8,
      12
    );
  }, [boxWidth, boxHeight]);

  const [bounds, setBounds] = useState<RectBounds>(() => getBounds());
  const [position, setPosition] = useState<Point2D>(() =>
    getCornerPosition('bottom-right', getBounds())
  );

  useEffect(() => {
    const refresh = () => {
      const nextBounds = getBounds();
      setBounds(nextBounds);
      setPosition(getCornerPosition(corner, nextBounds));
    };
    refresh();
    window.addEventListener('resize', refresh);
    return () => window.removeEventListener('resize', refresh);
  }, [corner, getBounds]);

  const snapFromDrag = useCallback(
    (current: Point2D, velocity: Point2D) => {
      const currentBounds = getBounds();
      const snapped = snapToNearestCorner(current, velocity, currentBounds);
      setCorner(snapped.corner);
      setPosition(snapped.position);
      return snapped;
    },
    [getBounds]
  );

  return {
    corner,
    bounds,
    position,
    setPosition,
    snapFromDrag,
  };
}
