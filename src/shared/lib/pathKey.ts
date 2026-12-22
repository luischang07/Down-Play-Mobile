export function normalizeMediaPathKey(filePath: string): string {
  return filePath.replace(/\\/g, '/').trim().toLowerCase();
}
