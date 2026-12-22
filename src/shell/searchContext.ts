import type { ActiveTab } from '../shared/types/index.ts';

export type SearchBarMode = 'analyze' | 'filter-library' | 'filter-queue' | 'hidden';

export function getSearchBarMode(tab: ActiveTab): SearchBarMode {
  switch (tab) {
    case 'analyzer':
      return 'analyze';
    case 'library':
      return 'filter-library';
    case 'queue':
      return 'filter-queue';
    case 'settings':
    case 'about':
      return 'hidden';
  }
}

export function extractFirstHttpUrl(text: string): string | null {
  if (!text || !text.trim()) return null;
  const match = text.match(/https?:\/\/[^\s<>"'\])\}]+/i);
  if (!match) return null;
  let candidate = match[0].replace(/[.,;!?]+$/, '');
  const openParens = (candidate.match(/\(/g) || []).length;
  let closeParens = (candidate.match(/\)/g) || []).length;
  while (candidate.endsWith(')') && closeParens > openParens) {
    candidate = candidate.slice(0, -1);
    closeParens--;
  }
  return /^https?:\/\//i.test(candidate) ? candidate : null;
}
