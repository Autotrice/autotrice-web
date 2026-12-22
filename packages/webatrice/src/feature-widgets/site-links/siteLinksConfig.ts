export const DEFAULT_SOURCE_URL = 'https://github.com/Autotrice/autotrice-web';

/** Returns the URL when it is a plain `https:` URL, otherwise `null`. */
export function validateHttpsUrl(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }
  try {
    const url = new URL(trimmed);
    return url.protocol === 'https:' && url.hostname ? url.href : null;
  } catch {
    return null;
  }
}

export interface SiteLinkConfig {
  /** Absent unless `RR_DONATE_URL` is a valid https URL. */
  donateUrl: string | null;
  sourceUrl: string;
}

export function readSiteLinkConfig(): SiteLinkConfig {
  const env = typeof window === 'undefined' ? undefined : window.Cockatrice?.env;
  return {
    donateUrl: validateHttpsUrl(env?.RR_DONATE_URL),
    sourceUrl: validateHttpsUrl(env?.RR_SOURCE_URL) ?? DEFAULT_SOURCE_URL,
  };
}
