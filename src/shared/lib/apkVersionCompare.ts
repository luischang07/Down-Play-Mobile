export const GITHUB_REPO: string | null = 'luischang07/Down-Play-Mobile';

/**
 * Compares two semver strings (`v1.12.1` vs `1.13.0`).
 * Returns 1 if a > b, -1 if a < b, 0 if equal.
 */
export function compareSemver(a: string, b: string): number {
  const parse = (v: string) =>
    v
      .trim()
      .replace(/^v/i, '')
      .split('-')[0]
      .split('.')
      .map((n) => parseInt(n, 10) || 0);

  const pa = parse(a);
  const pb = parse(b);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i++) {
    const va = pa[i] ?? 0;
    const vb = pb[i] ?? 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  return 0;
}

export function isNewerReleaseAvailable(currentVersion: string, latestTag: string): boolean {
  return compareSemver(latestTag, currentVersion) > 0;
}
