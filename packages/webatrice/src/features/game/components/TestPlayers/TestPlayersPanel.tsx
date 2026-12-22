import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, FlaskConical, Loader2, UserPlus } from 'lucide-react';

import { Button } from '@app/components';
import type { BackendDeck } from '@app/hooks';

import { useTestPlayers } from '../../hooks/useTestPlayers';
import { testPlayerErrorMessage } from './testPlayerErrors';

const FIELD_CLASS = [
  'w-full rounded-md border border-border-strong bg-bg-elevated px-2 py-1.5 text-sm text-text-primary',
  'focus:outline-none focus:ring-2 focus:ring-accent/60',
].join(' ');

/**
 * Admin-only (Autotrice/autotrice#2325): seat a test player before the game starts, playing one of the admin's own
 * saved decks. Renders nothing unless the server offers test players and the user is a seated admin.
 */
export default function TestPlayersPanel({
  gameId,
  decks,
  decksLoaded,
  seatsLeft,
}: {
  gameId: number;
  /** The admin's own saved decks (the deck list the lobby already loads). */
  decks: BackendDeck[];
  decksLoaded: boolean;
  seatsLeft: number;
}) {
  const { t } = useTranslation();
  const { enabled, add } = useTestPlayers(gameId);
  const [deckId, setDeckId] = useState<number | null>(null);
  const [name, setName] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Keep the picked deck valid as the deck list loads or changes.
  useEffect(() => {
    if (deckId != null && !decks.some((deck) => deck.id === deckId)) {
      setDeckId(null);
    }
  }, [deckId, decks]);

  if (!enabled) {
    return null;
  }

  const full = seatsLeft <= 0;
  const canAdd = deckId != null && !pending && !full;

  const submit = () => {
    if (deckId == null || !canAdd) {
      return;
    }
    setPending(true);
    setError(null);
    add({ deckId, name: name.trim() || undefined }, {
      onSuccess: () => {
        setPending(false);
        setName('');
      },
      onFailure: (responseCode) => {
        setPending(false);
        setError(testPlayerErrorMessage(responseCode, t));
      },
    });
  };

  return (
    <section
      data-testid="test-players-panel"
      aria-labelledby="test-players-heading"
      className="rounded-lg border border-dashed border-warning/50 bg-warning/5 p-3 space-y-2"
    >
      <div
        id="test-players-heading"
        className="flex items-center gap-2 text-xs font-semibold uppercase tracking-widest text-warning"
      >
        <FlaskConical size={13} aria-hidden /> {t('TestPlayers.heading')}
      </div>
      <p className="text-xs text-text-muted">{t('TestPlayers.hint')}</p>
      <form
        className="flex flex-col gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <label className="flex flex-col gap-1 text-xs text-text-secondary">
          {t('TestPlayers.deck')}
          <select
            className={FIELD_CLASS}
            value={deckId ?? ''}
            disabled={!decksLoaded || decks.length === 0}
            onChange={(event) => setDeckId(event.target.value === '' ? null : Number(event.target.value))}
          >
            <option value="">
              {!decksLoaded ? t('TestPlayers.decksLoading') : decks.length === 0 ? t('TestPlayers.noDecks') : t('TestPlayers.pickDeck')}
            </option>
            {decks.map((deck) => (
              <option key={deck.id} value={deck.id}>{deck.name}</option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-text-secondary">
          {t('TestPlayers.name')}
          <input
            type="text"
            className={FIELD_CLASS}
            value={name}
            maxLength={40}
            placeholder={t('TestPlayers.namePlaceholder')}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        {error && (
          <div role="alert" className="flex items-start gap-2 text-xs text-danger">
            <AlertTriangle size={12} className="shrink-0 mt-0.5" aria-hidden />
            <span>{error}</span>
          </div>
        )}
        {full && <p className="text-xs text-text-muted">{t('TestPlayers.full')}</p>}
        <Button
          type="submit"
          size="sm"
          disabled={!canAdd}
          icon={pending ? <Loader2 size={13} className="board-motion animate-spin" aria-hidden /> : <UserPlus size={13} aria-hidden />}
        >
          {t('TestPlayers.add')}
        </Button>
      </form>
    </section>
  );
}
