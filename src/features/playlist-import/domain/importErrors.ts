import type { Language } from '../../../shared/types';
import { classifyAppError, localizeAppError } from '../../../shared/lib/errorMessages.ts';

export type ImportErrorTranslations = Record<string, string>;

const GENERIC_CODE_MAP: Record<string, string> = {
  ERR_GENERIC_IMPORT: 'genericImport',
  ERR_GENERIC_PARSE: 'genericParse',
  ERR_GENERIC_MATCH: 'genericMatch',
};

export function extractRawErrorMessage(err: unknown, fallbackCode = ''): string {
  if (typeof err === 'string') {
    const trimmed = err.trim();
    return trimmed || fallbackCode;
  }
  if (err && typeof err === 'object' && 'message' in err) {
    const msg = String((err as { message?: unknown }).message ?? '').trim();
    if (msg) return msg;
  }
  return fallbackCode;
}

const NETWORK_ERROR_RE =
  /no internet|offline|no address associated with hostname|failed to resolve|failed to lookup address|dns error|name or service not known|temporary failure in name resolution|network is unreachable|no route to host|error sending request|failed to fetch|timed out|connection refused|\[errno 7\]|\[errno 101\]/i;

export function localizeImportError(
  raw: string,
  errors: ImportErrorTranslations,
  fallback: string,
  language?: Language
): string {
  const trimmed = raw.trim();
  if (!trimmed) return fallback;

  const genericKey = GENERIC_CODE_MAP[trimmed];
  if (genericKey && Object.prototype.hasOwnProperty.call(errors, genericKey)) {
    return errors[genericKey];
  }

  if (Object.prototype.hasOwnProperty.call(errors, trimmed)) {
    return errors[trimmed];
  }

  if (trimmed === 'ERR_NO_INTERNET' || NETWORK_ERROR_RE.test(trimmed)) {
    return (
      errors.ERR_NO_INTERNET ||
      (language ? localizeAppError('ERR_NO_INTERNET', language) : 'No internet connection. Check your network and try again.')
    );
  }

  const prefixed = /^(ERR_[A-Z0-9_]+):\s*(.+)$/.exec(trimmed);
  if (prefixed) {
    const [, code, detail] = prefixed;
    if (Object.prototype.hasOwnProperty.call(errors, code)) {
      return `${errors[code]} (${detail})`;
    }
  }

  if (language) {
    const classified = classifyAppError(trimmed);
    if (classified) return localizeAppError(classified, language);
  }

  return trimmed;
}
