import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { WIZARDS_STORE_LOCATOR_URL } from '@app/utils';

import { fetchScryfallSets, upcomingSets, type ScryfallSetSummary } from '../../services/scryfall/sets';

export const MAGIC_PRODUCTS_URL = 'https://magic.wizards.com/en/products';

const FIXED_LINKS = [
  { key: 'home', url: 'https://magic.wizards.com/' },
  { key: 'products', url: MAGIC_PRODUCTS_URL },
  { key: 'secretLair', url: 'https://secretlair.wizards.com/' },
  { key: 'storeLocator', url: WIZARDS_STORE_LOCATOR_URL },
] as const;

const LINK_LABEL_KEYS = {
  home: 'OfficialMagicLinks.home',
  products: 'OfficialMagicLinks.products',
  secretLair: 'OfficialMagicLinks.secretLair',
  storeLocator: 'OfficialMagicLinks.storeLocator',
} as const;

const LINK_CLASS = [
  'rounded-ui text-text-secondary underline-offset-2 hover:text-text-primary hover:underline',
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
].join(' ');

function todayIso(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** A collapsed panel of plain links to Wizards of the Coast's sites. Text only; no affiliate parameters. */
export default function OfficialMagicLinks() {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState(false);
  const [sets, setSets] = useState<ScryfallSetSummary[]>([]);

  useEffect(() => {
    if (!open) {
      return undefined;
    }
    const controller = new AbortController();
    fetchScryfallSets(controller.signal).then((all) => {
      if (!controller.signal.aborted) {
        setSets(upcomingSets(all, todayIso()));
      }
    }, () => undefined);
    return () => controller.abort();
  }, [open]);

  const formatDate = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString(i18n.language, { dateStyle: 'medium' });

  return (
    <details
      className="text-[12px] text-text-muted"
      onToggle={(event) => setOpen((event.currentTarget as HTMLDetailsElement).open)}
    >
      <summary
        className={[
          'cursor-pointer rounded-ui px-1.5 py-1 hover:text-text-primary',
          'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
        ].join(' ')}
      >
        {t('OfficialMagicLinks.title')}
      </summary>
      <div className="flex flex-col gap-1.5 px-1.5 pb-1 pt-1">
        <p>{t('OfficialMagicLinks.subtitle')}</p>
        <ul className="flex flex-col gap-1">
          {FIXED_LINKS.map(({ key, url }) => (
            <li key={key}>
              <a className={LINK_CLASS} href={url} target="_blank" rel="noopener noreferrer">
                {t(LINK_LABEL_KEYS[key])}
              </a>
            </li>
          ))}
        </ul>
        {sets.length > 0 && (
          <div>
            <p className="font-medium text-text-secondary">{t('OfficialMagicLinks.upcoming')}</p>
            <ul className="mt-1 flex flex-col gap-1">
              {sets.map((set) => (
                <li key={`${set.name}-${set.releasedAt}`}>
                  <a className={LINK_CLASS} href={MAGIC_PRODUCTS_URL} target="_blank" rel="noopener noreferrer">
                    {t('OfficialMagicLinks.upcomingSet', { name: set.name, date: formatDate(set.releasedAt) })}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </details>
  );
}
