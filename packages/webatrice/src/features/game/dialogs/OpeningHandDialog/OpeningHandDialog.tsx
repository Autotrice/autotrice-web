import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { games } from '@autotrice/data';
import { useWebClient } from '@autotrice/data/react';
import { ZoneName } from '@autotrice/sockatrice';
import { Response_ResponseCode } from '@autotrice/sockatrice/generated';
import { DialogShell } from '@app/dialogs';
import { useAppSelector } from '@app/store';

import Card from '../../components/ui/SeatCard/SeatCard';
import { zoneToSeatCards } from '../../components/ui/GameBoardCell/usePlayerSeatViewModel';
import { GAME_FOCUS_RING } from '../../components/ui/focusRing';
import { useGameId } from '../../components/ui/GameIdContext';
import { useGameActionsLocked } from '../../components/ui/GameReadOnlyContext';
import { useGameCommandFailure } from '../../hooks/useGameCommandFailure';
import { useIsReplay } from '../../hooks/useIsReplay';
import { PanelResizeHandle } from '../shared/PanelResizeHandle';
import { useStoredPanelSize } from '../shared/useFloatingPanelGeometry';
import { canConfirmDiscard, discardCountFor, handSignature, keptOnServer, openingHandView, toggleDiscard } from './openingHand';

const OPENING_HAND_SIZE = 7;
/** Where the size the user resizes it to is stored (`${key}Size`), as the floating panels store theirs. */
export const OPENING_HAND_STORAGE_KEY = 'webatrice.openingHand';
const MIN_SIZE = { w: 360, h: 240 };
const EMPTY_SELECTION: ReadonlySet<string> = new Set();

const PRIMARY_BUTTON =
  'whitespace-nowrap px-3 py-1.5 rounded-md text-sm font-semibold bg-accent text-on-accent hover:bg-accent-hover '
  + 'shadow-glow board-motion transition-colors disabled:opacity-50 disabled:cursor-not-allowed';

const SECONDARY_BUTTON =
  'whitespace-nowrap px-3 py-1.5 rounded-md text-sm font-medium text-text-secondary hover:bg-bg-base '
  + 'board-motion transition-colors disabled:opacity-50 disabled:cursor-not-allowed';

const CARD_TOGGLE = `shrink-0 rounded-md board-motion transition-shadow ${GAME_FOCUS_RING}`;

/**
 * Wide enough for the seven cards of an opening hand in one row (7 cards, 6 gap-2 gaps, the body's px-5 and a
 * border) and for the four footer buttons on one line, whatever card size the board set; the panel is w-full,
 * so a narrower window still caps it (#629).
 */
export const OPENING_HAND_MAX_WIDTH = 'max-w-[max(48rem,calc(7*var(--card-width,72px)+6rem))]';

/** The footer's buttons keep their labels on one line, and wrap as whole buttons only when the window is narrow. */
const FOOTER_ROW = 'flex min-w-0 flex-1 flex-wrap items-center justify-end gap-2';

/**
 * One-time opening-hand dialog for the local seated player: it waits for the
 * starting roll-off to be dismissed, then offers to draw the first hand and to
 * keep it or take a free or discard mulligan. A discard mulligan draws a fresh
 * seven and then asks the player to put cards back on the bottom of the
 * library: one after the first discard mulligan, two after the second, and so
 * on. Keeping (or closing it) tells the server and hides it for the rest of the
 * game; it never shows in a replay, for spectators, or read-only.
 */
export default function OpeningHandDialog() {
  const { t } = useTranslation();
  const gameId = useGameId();
  const webClient = useWebClient();
  const readOnly = useGameActionsLocked();
  const isReplay = useIsReplay(gameId);
  const reportFailure = useGameCommandFailure();

  const game = useAppSelector((state) =>
    (gameId != null ? games.Selectors.getGame(state, gameId) : undefined));
  const localPlayerId = useAppSelector((state) =>
    (gameId != null ? games.Selectors.getLocalPlayerId(state, gameId) : undefined));
  const rollOff = useAppSelector((state) =>
    (gameId != null ? games.Selectors.getRollOff(state, gameId) : undefined));
  const handZone = useAppSelector((state) =>
    (gameId != null && localPlayerId != null
      ? games.Selectors.getZone(state, gameId, localPlayerId, ZoneName.HAND)
      : undefined));
  const cards = useMemo(() => zoneToSeatCards(handZone), [handZone]);

  const [kept, setKept] = useState(false);
  // The hand signature when a mulligan was sent: the buttons stay disabled
  // until the server replaces the hand with one whose signature differs.
  const [awaiting, setAwaiting] = useState<string | null>(null);
  // How many cards the current discard step asks to put back; null outside it.
  const [discardRequired, setDiscardRequired] = useState<number | null>(null);
  // Only discard mulligans raise the count; a free mulligan never does.
  const [discardMulligans, setDiscardMulligans] = useState(0);
  const [selected, setSelected] = useState<ReadonlySet<string>>(EMPTY_SELECTION);
  const panelRef = useRef<HTMLDivElement>(null);
  const seatKey = `${gameId}:${localPlayerId}`;
  const seatKeyRef = useRef(seatKey);
  seatKeyRef.current = seatKey;
  const signature = useMemo(() => handSignature(cards.map((card) => card.id)), [cards]);

  const started = game?.started ?? false;
  useEffect(() => {
    setKept(false);
    setAwaiting(null);
    setDiscardRequired(null);
    setDiscardMulligans(0);
    setSelected(EMPTY_SELECTION);
  }, [gameId, localPlayerId]);
  useEffect(() => {
    if (!started) {
      setKept(false);
      setAwaiting(null);
      setDiscardRequired(null);
      setDiscardMulligans(0);
      setSelected(EMPTY_SELECTION);
    }
  }, [started]);
  useEffect(() => {
    if (awaiting != null && awaiting !== signature) {
      setAwaiting(null);
    }
  }, [awaiting, signature]);

  // A spectator has no seat to deal an opening hand to, even when the local
  // player id is set.
  const hasLocalPlayer = localPlayerId != null && localPlayerId >= 0 && !(game?.spectator ?? false);
  const view = openingHandView({
    started,
    isReplay,
    readOnly,
    hasLocalPlayer,
    rollOffShowing: rollOff != null,
    handSize: cards.length,
    turnNumber: game?.turnNumber,
    // The server also counts a first other action as the keep, and still knows it after a reconnect.
    kept: kept || (keptOnServer(localPlayerId != null ? game?.players[localPlayerId] : undefined) ?? false),
  });

  useStoredPanelSize(panelRef, { storageKey: OPENING_HAND_STORAGE_KEY, minSize: MIN_SIZE, active: view !== 'hidden' });

  if (gameId == null || view === 'hidden') {
    return null;
  }

  const waiting = awaiting != null && awaiting === signature;
  // The discard step starts once the mulligan's new hand has arrived.
  const discarding = discardRequired != null && !waiting;
  const required = discardRequired ?? 0;
  const nextDiscardCount = discardCountFor(discardMulligans + 1);

  const keep = () => {
    // Closing without a settled hand (none drawn, a new one on its way, or cards still to put back) keeps nothing yet.
    if (view === 'choose' && !waiting && !discarding) {
      const sentFor = seatKey;
      webClient.request.game.keepHand(gameId, {
        // A server older than the command: the keep shows in the player's first action, as before.
        onResponseCode: { [Response_ResponseCode.RespInvalidCommand]: () => {} },
        onError: (code, _raw, failure) => {
          reportFailure(failure, code);
          if (seatKeyRef.current === sentFor) {
            setKept(false);
          }
        },
      });
    }
    setDiscardRequired(null);
    setDiscardMulligans(0);
    setSelected(EMPTY_SELECTION);
    setKept(true);
  };
  const drawInitial = () => webClient.request.game.drawCards(gameId, { number: OPENING_HAND_SIZE });
  const mulligan = () => {
    setAwaiting(signature);
    setDiscardRequired(null);
    webClient.request.game.mulligan(gameId, { number: OPENING_HAND_SIZE });
  };
  const mulliganDiscard = () => {
    setAwaiting(signature);
    setDiscardRequired(nextDiscardCount);
    setSelected(EMPTY_SELECTION);
    webClient.request.game.mulligan(gameId, { number: OPENING_HAND_SIZE });
  };
  const toggleCard = (id: string) => {
    if (discardRequired == null) {
      return;
    }
    setSelected((current) => toggleDiscard(current, id, discardRequired));
  };
  const confirmDiscard = () => {
    if (localPlayerId == null || discardRequired == null || !canConfirmDiscard(selected, discardRequired)) {
      return;
    }
    // The London mulligan: x -1 appends the cards at the bottom of the library.
    webClient.request.game.moveCard(gameId, {
      startPlayerId: localPlayerId,
      startZone: ZoneName.HAND,
      cardsToMove: { card: cards.filter((card) => selected.has(card.id)).map((card) => ({ cardId: Number(card.id) })) },
      targetPlayerId: localPlayerId,
      targetZone: ZoneName.DECK,
      x: -1,
      y: 0,
    });
    setSelected(EMPTY_SELECTION);
    setDiscardRequired(null);
    setDiscardMulligans((count) => count + 1);
  };
  const ptOf = (cardId: string) => handZone?.byId[Number(cardId)]?.pt || undefined;

  return (
    <DialogShell
      isOpen
      handleClose={keep}
      title={t('OpeningHandDialog.title')}
      description={t('OpeningHandDialog.description')}
      maxWidth={OPENING_HAND_MAX_WIDTH}
      panelRef={panelRef}
      resizeHandle={<PanelResizeHandle panelRef={panelRef} minSize={MIN_SIZE} centred />}
      footer={<div className={FOOTER_ROW}>{view === 'draw' ? (
        <>
          <button type="button" onClick={keep} className={SECONDARY_BUTTON}>
            {t('OpeningHandDialog.close')}
          </button>
          <button type="button" onClick={drawInitial} className={PRIMARY_BUTTON}>
            {t('OpeningHandDialog.drawInitial')}
          </button>
        </>
      ) : discarding ? (
        <>
          <button type="button" disabled className={SECONDARY_BUTTON}>
            {t('OpeningHandDialog.mulliganFree')}
          </button>
          <button type="button" disabled className={SECONDARY_BUTTON}>
            {t('OpeningHandDialog.mulliganDiscard', { count: required })}
          </button>
          <button type="button" disabled className={PRIMARY_BUTTON}>
            {t('OpeningHandDialog.keep')}
          </button>
          <button
            type="button"
            onClick={confirmDiscard}
            disabled={!canConfirmDiscard(selected, required)}
            className={PRIMARY_BUTTON}
          >
            {t('OpeningHandDialog.putBack')}
          </button>
        </>
      ) : (
        <>
          <button type="button" onClick={mulligan} disabled={waiting} className={SECONDARY_BUTTON}>
            {t('OpeningHandDialog.mulliganFree')}
          </button>
          <button type="button" onClick={mulliganDiscard} disabled={waiting} className={SECONDARY_BUTTON}>
            {t('OpeningHandDialog.mulliganDiscard', { count: nextDiscardCount })}
          </button>
          <button type="button" onClick={keep} disabled={waiting} className={PRIMARY_BUTTON}>
            {t('OpeningHandDialog.keep')}
          </button>
        </>
      )}</div>}
    >
      <div className="flex flex-wrap gap-2">
        {cards.map((card) => {
          const cardView = (
            <Card
              name={card.name}
              scryfallId={card.scryfallId}
              pt={ptOf(card.id)}
              foil={card.foil}
            />
          );
          if (!discarding) {
            return (
              <div key={card.id} data-opening-hand-card={card.id} className="shrink-0">
                {cardView}
              </div>
            );
          }
          const isSelected = selected.has(card.id);
          return (
            <div
              key={card.id}
              data-opening-hand-card={card.id}
              role="button"
              tabIndex={0}
              aria-label={card.name}
              aria-pressed={isSelected}
              onClick={() => toggleCard(card.id)}
              onKeyDown={(e) => {
                if (e.key === ' ' || e.key === 'Enter') {
                  e.preventDefault();
                  toggleCard(card.id);
                }
              }}
              className={[CARD_TOGGLE, isSelected ? 'ring-2 ring-accent' : 'hover:ring-1 hover:ring-accent/50'].join(' ')}
            >
              {cardView}
            </div>
          );
        })}
      </div>
      {discarding && (
        <>
          <p className="mt-3 text-xs text-text-muted">
            {t('OpeningHandDialog.discardHint', { count: required })}
          </p>
          <p
            role="status"
            aria-live="polite"
            data-testid="opening-hand-discard-status"
            className="mt-2 text-sm text-text-secondary"
          >
            {t('OpeningHandDialog.discardChosen', { selected: selected.size, count: required })}
          </p>
        </>
      )}
      {!discarding && view === 'choose' && (
        <>
          <p className="mt-3 text-xs text-text-muted">{t('OpeningHandDialog.mulliganFreeHint')}</p>
          <p className="mt-1 text-xs text-text-muted">{t('OpeningHandDialog.mulliganDiscardHint')}</p>
        </>
      )}
      {waiting && (
        <p role="status" aria-live="polite" data-testid="opening-hand-waiting" className="mt-2 text-sm text-text-secondary">
          {t('OpeningHandDialog.waiting')}
        </p>
      )}
    </DialogShell>
  );
}
