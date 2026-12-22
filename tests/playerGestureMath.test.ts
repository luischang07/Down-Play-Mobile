import test from 'node:test';
import assert from 'node:assert/strict';
import {
  shouldMinimizeFromDrag,
  computeCornerBounds,
  getCornerPosition,
  snapToNearestCorner,
  shouldCloseCornerFling,
  classifyStripSwipe,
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
