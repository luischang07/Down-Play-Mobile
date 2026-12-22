import test from 'node:test';
import assert from 'node:assert/strict';
import { compareSemver, isNewerReleaseAvailable } from '../src/shared/lib/apkVersionCompare.ts';

test('compareSemver compares versions with optional v prefix', () => {
  assert.equal(compareSemver('v1.12.1', '1.12.1'), 0);
  assert.equal(compareSemver('1.13.0', '1.12.1'), 1);
  assert.equal(compareSemver('1.12.0', '1.12.1'), -1);
  assert.equal(isNewerReleaseAvailable('1.12.1', 'v1.12.2'), true);
  assert.equal(isNewerReleaseAvailable('1.12.1', 'v1.12.1'), false);
});
