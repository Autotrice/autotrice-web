import { useContext, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Download, ExternalLink, Loader2 } from 'lucide-react';

import { WebClientContext } from '@autotrice/data/react';

import { fallbackText, fetchableProvider, PROVIDER_NAMES, type FetchedDeck } from '../deckLinkImport';
import { parseDeckUrl } from '../deckServices';

export interface DeckLinkHandoffProps {
  /** Called with a deck the server fetched from a Moxfield or Archidekt link. Without it there is no Import button. */
  onFetched?: (fetched: FetchedDeck, url: string) => void;
}

export function DeckLinkHandoff({ onFetched }: DeckLinkHandoffProps = {}) {
  const { t } = useTranslation();
  const client = useContext(WebClientContext);
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [fallback, setFallback] = useState<string | null>(null);
  const link = url.trim() ? parseDeckUrl(url) : null;
  const provider = link ? PROVIDER_NAMES[link.provider] : '';
  const canFetch = Boolean(onFetched && client && fetchableProvider(url));

  const fetchDeck = async () => {
    if (!client || !onFetched || busy) {
      return;
    }
    setBusy(true);
    setFallback(null);
    const result = await client.request.session.fetchExternalDeck(url.trim());
    setBusy(false);
    if (result.kind === 'ok') {
      onFetched(result, url.trim());
      return;
    }
    setFallback(fallbackText(t, result, provider));
  };

  return (
    <div>
      <label className="block">
        <span className="text-xs font-medium text-text-secondary uppercase tracking-wider">
          {t('DeckLink.label')}
        </span>
        <input
          type="url"
          value={url}
          onChange={(e) => {
            setUrl(e.target.value);
            setFallback(null);
          }}
          placeholder={t('DeckLink.placeholder')}
          className={[
            'mt-1 w-full bg-bg-base border border-border-subtle rounded-md px-3 py-2 text-sm',
            'text-text-primary focus:outline-none focus:border-accent focus:ring-1 focus:ring-accent',
          ].join(' ')}
        />
      </label>
      {url.trim() && !link && (
        <p role="alert" className="mt-1 text-xs text-danger">{t('DeckLink.unsupported')}</p>
      )}
      {link && (
        <div className="mt-2 rounded-md border border-border-subtle bg-bg-elevated px-3 py-2 text-xs text-text-secondary">
          {canFetch && (
            <button
              type="button"
              onClick={() => void fetchDeck()}
              disabled={busy}
              className="mb-2 inline-flex items-center gap-1 rounded-md bg-accent px-3 py-1.5 font-semibold text-on-accent
                hover:bg-accent-hover disabled:opacity-60"
            >
              {busy ? <Loader2 size={12} className="animate-spin" /> : <Download size={12} />}
              {t('DeckLink.import', { provider })}
            </button>
          )}
          {fallback && <p role="status" className="mb-2 text-warning">{fallback}</p>}
          <p>
            {t(link.handoffIsText ? 'DeckLink.copyText' : 'DeckLink.copyFromPage', { provider })}
          </p>
          <a
            href={link.handoffUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-1 inline-flex items-center gap-1 text-accent hover:text-accent-hover"
          >
            <ExternalLink size={11} /> {t('DeckLink.open', { provider })}
          </a>
        </div>
      )}
    </div>
  );
}
