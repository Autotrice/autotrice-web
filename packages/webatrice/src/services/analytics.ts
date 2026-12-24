/**
 * Thin wrapper around Google Analytics 4 (gtag.js). `initAnalytics()` bootstraps
 * the tag at app startup from the runtime GA measurement id (see below); the
 * rest of the app talks only to `trackEvent`, so we can swap providers, add
 * sampling, or inject a no-op stub for tests without hunting through the
 * codebase.
 *
 * The measurement id is supplied per-environment at deploy time via
 * `window.Cockatrice.env.RR_GA_KEY` (public/env.js, overwritten by
 * .github/workflows/deploy.yml from the RR_GA_KEY variable). It is optional —
 * when absent, `initAnalytics()` is a no-op and `window.gtag` is never defined.
 * It is also a no-op when the browser sends Do Not Track or Global Privacy Control.
 *
 * Every export is safe to call from any context — SSR, ad-blocked browsers, dev
 * without a key — because they all short-circuit when the key is missing or
 * `window.gtag` isn't a function. Analytics failures never take down
 * user-facing code.
 */

/**
 * True when the browser asks not to be tracked: Do Not Track or Global Privacy
 * Control. Either signal keeps the tag from loading at all.
 */
export function isTrackingOptedOut(): boolean {
  if (typeof navigator === 'undefined') {
    return false;
  }

  const isDntEnabled = (value: unknown): boolean => {
    if (value === undefined || value === null) {
      return false;
    }
    const s = String(value).toLowerCase();
    return s === '1' || s === 'yes';
  };

  const nav = navigator as Navigator & { globalPrivacyControl?: boolean; msDoNotTrack?: string };
  if (isDntEnabled(nav.doNotTrack) || isDntEnabled(nav.msDoNotTrack)) {
    return true;
  }
  if (typeof window !== 'undefined') {
    const win = window as Window & { doNotTrack?: string };
    if (isDntEnabled(win.doNotTrack)) {
      return true;
    }
  }
  return nav.globalPrivacyControl === true;
}

export type AnalyticsEventName =
  | 'deck_opened'
  | 'game_deck_submitted';

/**
 * Bootstrap Google Analytics if a measurement id was injected for this
 * environment. Idempotent and side-effect-free when the key is absent — safe to
 * call unconditionally at app startup. No-ops if already initialized.
 */
export function initAnalytics(): void {
  if (typeof window === 'undefined') {
    return;
  }
  if (typeof window.gtag === 'function') {
    return;
  } // already initialized

  const measurementId = window.Cockatrice?.env?.RR_GA_KEY;
  if (!measurementId) {
    return;
  }
  if (isTrackingOptedOut()) {
    return;
  }

  window.dataLayer = window.dataLayer || [];
  const gtag: Window['gtag'] = (...args) => {
    window.dataLayer!.push(args);
  };
  window.gtag = gtag;

  const loader = document.createElement('script');
  loader.async = true;
  loader.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(measurementId)}`;
  document.head.appendChild(loader);

  gtag('js', new Date());
  gtag('config', measurementId);
}

export function trackEvent(
  name: AnalyticsEventName,
  params?: Record<string, string | number | boolean | undefined>,
): void {
  if (typeof window === 'undefined') {
    return;
  }
  const gtag = window.gtag;
  if (typeof gtag !== 'function') {
    return;
  }
  try {
    gtag('event', name, params);
  } catch {
    // Swallow — an analytics hiccup should never surface to the user.
  }
}
