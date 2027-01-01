import { useTranslation } from 'react-i18next';

const TOPICS = ['add', 'name', 'several', 'deck', 'game', 'others', 'delete'] as const;

const TITLE_KEYS = {
  add: 'ProxyArt.help.add.title',
  name: 'ProxyArt.help.name.title',
  several: 'ProxyArt.help.several.title',
  deck: 'ProxyArt.help.deck.title',
  game: 'ProxyArt.help.game.title',
  others: 'ProxyArt.help.others.title',
  delete: 'ProxyArt.help.delete.title',
} as const;

const TEXT_KEYS = {
  add: 'ProxyArt.help.add.text',
  name: 'ProxyArt.help.name.text',
  several: 'ProxyArt.help.several.text',
  deck: 'ProxyArt.help.deck.text',
  game: 'ProxyArt.help.game.text',
  others: 'ProxyArt.help.others.text',
  delete: 'ProxyArt.help.delete.text',
} as const;

/** How custom proxies work, from picking the images to playing with them. Starts open for a player without uploads. */
export function ProxyArtHelp({ startOpen }: { startOpen: boolean }) {
  const { t } = useTranslation();
  return (
    <details
      open={startOpen}
      className="mx-pad mb-pad shrink-0 rounded-md border border-border-subtle bg-bg-elevated px-3 py-2 text-[13px] text-text-secondary"
      data-testid="proxy-art-help"
    >
      <summary
        className="cursor-pointer font-medium text-text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
      >
        {t('ProxyArt.help.title')}
      </summary>
      <dl className="mt-2 grid gap-x-8 gap-y-2 md:grid-cols-2">
        {TOPICS.map((topic) => (
          <div key={topic}>
            <dt className="font-semibold text-text-primary">{t(TITLE_KEYS[topic])}</dt>
            <dd>{t(TEXT_KEYS[topic])}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}
