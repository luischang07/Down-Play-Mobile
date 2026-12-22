import { isForbiddenObjectKey } from '../../../shared/lib/safeUrl.ts';

export function parseOrderMap(raw: string): Record<string, number> | null {
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const map: Record<string, number> = Object.create(null);
    for (const [k, v] of Object.entries(parsed)) {
      const normalizedKey = k.toLowerCase();
      if (isForbiddenObjectKey(k) || isForbiddenObjectKey(normalizedKey)) {
        return null;
      }
      if (typeof v !== 'number' || !Number.isInteger(v) || v < 0) return null;
      map[normalizedKey] = v;
    }
    return map;
  } catch {
    return null;
  }
}

export function serializeOrderMapToJson(map: Record<string, number>): string {
  const canonical: Record<string, number> = Object.create(null);
  for (const [k, v] of Object.entries(map)) {
    const normalizedKey = k.toLowerCase();
    if (isForbiddenObjectKey(k) || isForbiddenObjectKey(normalizedKey)) continue;
    if (typeof v === 'number' && Number.isInteger(v) && v >= 0) {
      canonical[normalizedKey] = v;
    }
  }
  return JSON.stringify(canonical, null, 2) + '\n';
}
