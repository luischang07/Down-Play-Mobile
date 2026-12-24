import test from 'node:test';
import assert from 'node:assert/strict';
import {
  defaultTranslation,
  getLoadedTranslation,
  isTranslationLoaded,
  loadTranslation,
} from '../src/shared/i18n/translations.ts';

test('en locale is loaded eagerly and unloaded locales fall back safely until loaded', () => {
  assert.equal(isTranslationLoaded('en'), true);
  assert.equal(getLoadedTranslation('en'), defaultTranslation);
  assert.equal(isTranslationLoaded('ja'), false);
  assert.equal(getLoadedTranslation('ja'), defaultTranslation);
});

test('loadTranslation dynamically loads ja locale and populates getLoadedTranslation cache', async () => {
  const jaDict = await loadTranslation('ja');
  assert.equal(isTranslationLoaded('ja'), true);
  assert.equal(getLoadedTranslation('ja'), jaDict);
  assert.notEqual(jaDict, defaultTranslation);
  assert.ok(jaDict.common.downloading.length > 0);
  assert.notEqual(jaDict.common.downloading, defaultTranslation.common.downloading);

  // Subsequent loadTranslation returns the exact cached instance
  const cachedJa = await loadTranslation('ja');
  assert.equal(cachedJa, jaDict);
});
