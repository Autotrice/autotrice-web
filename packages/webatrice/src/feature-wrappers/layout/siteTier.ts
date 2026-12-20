// Which copy of the client this is (#550): autotrice.com (prod, no marker), beta.autotrice.com (main) or
// autotrice.pages.dev and its previews (develop and branches). Decided from the hostname at runtime, not at build
// time: the same release tarball is served on prod, and Pages builds main and develop with identical settings.
// Unknown hosts (localhost, self-hosted servers) get no marker.

export type SiteTier = 'beta' | 'dev';

export interface SiteTierInfo {
  tier: SiteTier;
  /** The branch alias of a Pages preview (`feat-x.autotrice.pages.dev`), when the host names one. */
  branch: string | null;
}

const PAGES_HOST = 'autotrice.pages.dev';
/** Pages names a per-commit preview by an 8-hex deployment id; those carry no branch name. */
const DEPLOYMENT_ID = /^[0-9a-f]{8}$/;

export function siteTierFor(hostname: string): SiteTierInfo | null {
  const host = hostname.trim().toLowerCase().replace(/\.$/, '');
  if (host === 'beta.autotrice.com') {
    return { tier: 'beta', branch: null };
  }
  if (host === PAGES_HOST) {
    return { tier: 'dev', branch: null };
  }
  if (host.endsWith(`.${PAGES_HOST}`)) {
    const label = host.slice(0, -(PAGES_HOST.length + 1));
    return { tier: 'dev', branch: label && !label.includes('.') && !DEPLOYMENT_ID.test(label) ? label : null };
  }
  return null;
}

/** Stripe colours by tier, fixed rather than themed so a tier looks the same under every theme. */
export const SITE_TIER_COLOR: Record<SiteTier, string> = {
  beta: '#f59e0b',
  dev: '#a855f7',
};

export function currentSiteTier(): SiteTierInfo | null {
  return typeof window === 'undefined' ? null : siteTierFor(window.location.hostname);
}
