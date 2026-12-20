import { useTranslation } from 'react-i18next';

import { currentSiteTier, SITE_TIER_COLOR, type SiteTierInfo } from './siteTier';

/**
 * A thin stripe down the left edge of the window on the beta and development sites (#550), over the nav rail when
 * it shows and beside the board in a game. It takes no clicks, so it never covers a control. Screen readers get its
 * label as a note.
 */
export function SiteTierStripe({ info = currentSiteTier() }: { info?: SiteTierInfo | null }) {
  const { t } = useTranslation();
  if (!info) {
    return null;
  }
  return (
    <div
      role="note"
      aria-label={siteTierLabel(t, info)}
      data-site-tier={info.tier}
      className="pointer-events-none fixed inset-y-0 left-0 z-[1400] w-[3px]"
      style={{ backgroundColor: SITE_TIER_COLOR[info.tier] }}
    />
  );
}

/** The short badge under the logo in the nav rail: "Beta" or "Dev", with the full description on hover. */
export function SiteTierBadge({ info = currentSiteTier() }: { info?: SiteTierInfo | null }) {
  const { t } = useTranslation();
  if (!info) {
    return null;
  }
  return (
    <span
      title={siteTierLabel(t, info)}
      data-site-tier={info.tier}
      className="rounded-full px-1.5 py-px text-[10px] font-semibold uppercase leading-4 tracking-wide text-black"
      style={{ backgroundColor: SITE_TIER_COLOR[info.tier] }}
    >
      {t(info.tier === 'beta' ? 'SiteTier.badge.beta' : 'SiteTier.badge.dev')}
    </span>
  );
}

type Translate = (key: string, options?: Record<string, unknown>) => string;

export function siteTierLabel(t: Translate, info: SiteTierInfo): string {
  if (info.tier === 'beta') {
    return t('SiteTier.label.beta');
  }
  return info.branch ? t('SiteTier.label.devBranch', { branch: info.branch }) : t('SiteTier.label.dev');
}
