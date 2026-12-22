import test from 'node:test';
import assert from 'node:assert/strict';
import { LruMap, LruSet } from '../src/shared/lib/lruMap.ts';
import {
  getPlaybackTime,
  resetPlaybackTime,
  setPlaybackTime,
  subscribePlaybackTime,
} from '../src/player/playbackTimeStore.ts';

test('LruMap enforces maxSize, evicts oldest, and refreshes recency on get/set', () => {
  const map = new LruMap<string, number>(3);
  map.set('a', 1);
  map.set('b', 2);
  map.set('c', 3);
  assert.equal(map.size, 3);

  // Touch 'a' via get() so 'b' becomes the oldest
  assert.equal(map.get('a'), 1);

  map.set('d', 4);
  assert.equal(map.size, 3);
  assert.equal(map.has('b'), false);
  assert.equal(map.get('a'), 1);
  assert.equal(map.get('c'), 3);
  assert.equal(map.get('d'), 4);

  // Updating existing key refreshes recency without growing size
  map.set('a', 10);
  map.set('e', 5);
  assert.equal(map.size, 3);
  assert.equal(map.has('c'), false);
  assert.equal(map.get('a'), 10);
  assert.equal(map.get('d'), 4);
  assert.equal(map.get('e'), 5);

  assert.equal(map.delete('d'), true);
  assert.equal(map.size, 2);
  map.clear();
  assert.equal(map.size, 0);
});

test('LruSet enforces maxSize, evicts oldest, and refreshes recency on has/add', () => {
  const set = new LruSet<string>(3);
  set.add('u1');
  set.add('u2');
  set.add('u3');
  assert.equal(set.size, 3);

  // Touch 'u1' via has() so 'u2' becomes least-recently used
  assert.equal(set.has('u1'), true);

  set.add('u4');
  assert.equal(set.size, 3);
  assert.equal(set.has('u2'), false);
  assert.equal(set.has('u1'), true);
  assert.equal(set.has('u3'), true);
  assert.equal(set.has('u4'), true);

  // Re-adding existing item refreshes recency
  set.add('u1');
  set.add('u5');
  assert.equal(set.size, 3);
  assert.equal(set.has('u3'), false);
  assert.equal(set.has('u1'), true);
  assert.equal(set.has('u4'), true);
  assert.equal(set.has('u5'), true);

  assert.equal(set.delete('u4'), true);
  assert.equal(set.size, 2);
  set.clear();
  assert.equal(set.size, 0);
});

test('playbackTimeStore updates snapshots, deduplicates no-op writes, and notifies subscribers', () => {
  resetPlaybackTime();
  assert.deepEqual(getPlaybackTime(), { currentTime: 0, duration: 0 });

  let notifications = 0;
  const unsub = subscribePlaybackTime(() => {
    notifications += 1;
  });

  // Setting same values should not notify or replace snapshot reference
  const snap0 = getPlaybackTime();
  setPlaybackTime(0, 0);
  assert.equal(notifications, 0);
  assert.equal(getPlaybackTime(), snap0);

  // Setting new time and duration notifies once
  setPlaybackTime(12.5, 240);
  assert.equal(notifications, 1);
  assert.deepEqual(getPlaybackTime(), { currentTime: 12.5, duration: 240 });

  // Omitting duration preserves existing duration
  setPlaybackTime(13.25);
  assert.equal(notifications, 2);
  assert.deepEqual(getPlaybackTime(), { currentTime: 13.25, duration: 240 });

  // Duplicate write does not re-notify
  setPlaybackTime(13.25, 240);
  assert.equal(notifications, 2);

  // Non-finite or negative inputs clamp to 0
  setPlaybackTime(Number.NaN, -10);
  assert.equal(notifications, 3);
  assert.deepEqual(getPlaybackTime(), { currentTime: 0, duration: 0 });

  // Unsubscribe stops future notifications
  unsub();
  setPlaybackTime(45, 180);
  assert.equal(notifications, 3);
  assert.deepEqual(getPlaybackTime(), { currentTime: 45, duration: 180 });

  resetPlaybackTime();
  assert.deepEqual(getPlaybackTime(), { currentTime: 0, duration: 0 });
});
