import test from 'node:test';
import assert from 'node:assert/strict';
import { getSearchBarMode, extractFirstHttpUrl } from '../src/shell/searchContext.ts';

test('getSearchBarMode returns context-aware mode and hides on settings/about', () => {
  assert.equal(getSearchBarMode('analyzer'), 'analyze');
  assert.equal(getSearchBarMode('library'), 'filter-library');
  assert.equal(getSearchBarMode('queue'), 'filter-queue');
  assert.equal(getSearchBarMode('settings'), 'hidden');
  assert.equal(getSearchBarMode('about'), 'hidden');
});

test('extractFirstHttpUrl extracts clean URL from shared text', () => {
  assert.equal(
    extractFirstHttpUrl('Watch this: https://youtu.be/abc123?si=xyz!'),
    'https://youtu.be/abc123?si=xyz'
  );
  assert.equal(
    extractFirstHttpUrl('See (https://music.youtube.com/watch?v=123).'),
    'https://music.youtube.com/watch?v=123'
  );
  assert.equal(extractFirstHttpUrl('no links here'), null);
});
