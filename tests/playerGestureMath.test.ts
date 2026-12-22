import test from 'node:test';
import assert from 'node:assert/strict';
import {
  shouldMinimizeFromDrag,
  computeCornerBounds,
  getCornerPosition,
  snapToNearestCorner,
  shouldCloseCornerFling,
  classifyStripSwipe,
  shouldEnterFullscreenFromSwipe,
  shouldExitFullscreenFromSwipe,
  computePinchDistance,
  computePinchMidpoint,
  clampVideoZoomScale,
  settleVideoZoomScale,
  computeFittedMediaSize,
  computeVideoPanBounds,
  clampVideoPan,
  computeFocalZoomTransform,
  computeFullscreenSwipeEnterVisual,
  computeFullscreenSwipeExitVisual,
} from '../src/player/playerGestureMath.ts';

test('shouldMinimizeFromDrag triggers on high velocity or >35% drag distance', () => {
  assert.equal(shouldMinimizeFromDrag(50, 700, 800), true);
  assert.equal(shouldMinimizeFromDrag(300, 0, 800), true);
  assert.equal(shouldMinimizeFromDrag(100, 100, 800), false);
});

test('snapToNearestCorner snaps to each of the 4 corners within safe bounds', () => {
  const bounds = computeCornerBounds(400, 840, 168, 94, 56, 80, 12);
  assert.deepEqual(getCornerPosition('top-left', bounds), { x: 12, y: 68 });
  assert.deepEqual(getCornerPosition('bottom-right', bounds), { x: 220, y: 654 });

  const tl = snapToNearestCorner({ x: 30, y: 90 }, { x: 0, y: 0 }, bounds);
  assert.equal(tl.corner, 'top-left');

  const br = snapToNearestCorner({ x: 210, y: 600 }, { x: 100, y: 100 }, bounds);
  assert.equal(br.corner, 'bottom-right');

  const tr = snapToNearestCorner({ x: 250, y: 80 }, { x: 0, y: 0 }, bounds);
  assert.equal(tr.corner, 'top-right');

  const bl = snapToNearestCorner({ x: 20, y: 600 }, { x: 0, y: 0 }, bounds);
  assert.equal(bl.corner, 'bottom-left');
});

test('shouldCloseCornerFling detects horizontal or downward fling', () => {
  assert.equal(shouldCloseCornerFling(140, 0, 200, 0, 168), true);
  assert.equal(shouldCloseCornerFling(0, 0, -950, 0, 168), true);
  assert.equal(shouldCloseCornerFling(0, 70, 0, 1000, 168), true);
  assert.equal(shouldCloseCornerFling(20, 10, 50, 50, 168), false);
});

test('classifyStripSwipe classifies next, previous, and close gestures', () => {
  assert.equal(classifyStripSwipe(-80, 5, -100, 0), 'next');
  assert.equal(classifyStripSwipe(80, 5, 100, 0), 'previous');
  assert.equal(classifyStripSwipe(5, 60, 0, 200), 'close');
  assert.equal(classifyStripSwipe(10, 10, 50, 50), 'none');
});

test('shouldEnterFullscreenFromSwipe and shouldExitFullscreenFromSwipe detect vertical swipes', () => {
  assert.equal(shouldEnterFullscreenFromSwipe(-60, 0), true);
  assert.equal(shouldEnterFullscreenFromSwipe(-20, -520), true);
  assert.equal(shouldEnterFullscreenFromSwipe(-20, -100), false);

  assert.equal(shouldExitFullscreenFromSwipe(60, 0), true);
  assert.equal(shouldExitFullscreenFromSwipe(20, 520), true);
  assert.equal(shouldExitFullscreenFromSwipe(20, 100), false);
});

test('video pinch zoom helpers compute distance, clamp scale, and snap near-1x', () => {
  assert.equal(computePinchDistance({ x: 0, y: 0 }, { x: 3, y: 4 }), 5);
  assert.deepEqual(computePinchMidpoint({ x: 10, y: 20 }, { x: 30, y: 60 }), { x: 20, y: 40 });
  assert.equal(clampVideoZoomScale(0.5), 1);
  assert.equal(clampVideoZoomScale(0.5, { allowUndershoot: true }), 0.92);
  assert.equal(clampVideoZoomScale(5), 4);
  assert.equal(settleVideoZoomScale(1.05), 1);
  assert.equal(settleVideoZoomScale(1.624), 1.62);
  assert.equal(settleVideoZoomScale(5), 4);
});

test('focal pinch zoom anchors under pinch zone and clamps within video bounds', () => {
  // 16:9 video in 400x225 stage zoomed to 2x around right-of-center focal point (300, 112.5)
  const res = computeFocalZoomTransform({
    prevScale: 1,
    prevTx: 0,
    prevTy: 0,
    nextScale: 2,
    prevFocalX: 300,
    prevFocalY: 112.5,
    nextFocalX: 300,
    nextFocalY: 112.5,
    stageCenterX: 200,
    stageCenterY: 112.5,
    stageWidth: 400,
    stageHeight: 225,
    mediaWidth: 1920,
    mediaHeight: 1080,
  });
  assert.equal(res.scale, 2);
  assert.equal(Math.round(res.tx), -100);
  assert.equal(Math.round(res.ty), 0);

  // Bounds for letterboxed vertical video (9:16 inside 800x400 stage):
  // fitted size = 225x400, at 2x => 450x800 => maxX=0 (still fits inside 800), maxY=200
  const fitted = computeFittedMediaSize(800, 400, 1080, 1920);
  assert.equal(Math.round(fitted.width), 225);
  assert.equal(Math.round(fitted.height), 400);
  const bounds = computeVideoPanBounds(800, 400, 2, 1080, 1920);
  assert.equal(bounds.maxX, 0);
  assert.equal(Math.round(bounds.maxY), 200);

  // Hard clamp vs rubber-band clamp
  assert.deepEqual(clampVideoPan(500, -350, { maxX: 200, maxY: 150 }), { tx: 200, ty: -150 });
  const rb = clampVideoPan(300, -250, { maxX: 200, maxY: 150 }, { rubberBand: 0.25 });
  assert.equal(rb.tx, 225);
  assert.equal(rb.ty, -175);
});

test('swipe fullscreen enter/exit visuals produce bounded YouTube-style transforms', () => {
  const enter = computeFullscreenSwipeEnterVisual(-100);
  assert.ok(enter.scale > 1.1 && enter.scale < 1.36);
  assert.ok(enter.translateY < 0 && enter.translateY > -28);
  assert.ok(enter.backdropOpacity > 0 && enter.backdropOpacity <= 0.65);

  const exit = computeFullscreenSwipeExitVisual(140, 800);
  assert.ok(exit.translateY > 110);
  assert.ok(exit.scale < 1 && exit.scale >= 0.78);
  assert.ok(exit.backdropOpacity < 1 && exit.backdropOpacity >= 0.15);
  assert.ok(exit.borderRadius > 0);
});
