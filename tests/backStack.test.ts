import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveBackAction } from '../src/shell/backStack.ts';

test('resolveBackAction follows exact priority order', () => {
  assert.equal(
    resolveBackAction({
      isKeyboardOpen: true,
      hasOpenModal: true,
      playerMode: 'full',
      isDrawerOpen: true,
      searchQuery: 'abc',
      tabHistoryLength: 2,
    }).action,
    'dismiss-keyboard'
  );

  assert.equal(
    resolveBackAction({
      isKeyboardOpen: false,
      hasOpenModal: true,
      playerMode: 'full',
      isDrawerOpen: true,
      searchQuery: 'abc',
      tabHistoryLength: 2,
    }).action,
    'close-modal'
  );

  assert.equal(
    resolveBackAction({
      isKeyboardOpen: false,
      hasOpenModal: false,
      playerMode: 'full',
      isDrawerOpen: true,
      searchQuery: 'abc',
      tabHistoryLength: 2,
    }).action,
    'minimize-player'
  );

  assert.equal(
    resolveBackAction({
      isKeyboardOpen: false,
      hasOpenModal: false,
      playerMode: 'mini',
      isDrawerOpen: true,
      searchQuery: 'abc',
      tabHistoryLength: 2,
    }).action,
    'close-drawer'
  );

  assert.equal(
    resolveBackAction({
      isKeyboardOpen: false,
      hasOpenModal: false,
      playerMode: 'closed',
      isDrawerOpen: false,
      searchQuery: 'abc',
      tabHistoryLength: 2,
    }).action,
    'clear-search'
  );

  assert.equal(
    resolveBackAction({
      isKeyboardOpen: false,
      hasOpenModal: false,
      playerMode: 'closed',
      isDrawerOpen: false,
      searchQuery: '',
      inLibraryFolder: true,
      tabHistoryLength: 1,
    }).action,
    'exit-library-folder'
  );

  assert.equal(
    resolveBackAction({
      isKeyboardOpen: false,
      hasOpenModal: false,
      playerMode: 'closed',
      isDrawerOpen: false,
      searchQuery: '',
      inLibraryFolder: false,
      tabHistoryLength: 1,
    }).action,
    'navigate-back'
  );

  assert.equal(
    resolveBackAction({
      isKeyboardOpen: false,
      hasOpenModal: false,
      playerMode: 'closed',
      isDrawerOpen: false,
      searchQuery: '',
      tabHistoryLength: 0,
    }).action,
    'exit'
  );
});
