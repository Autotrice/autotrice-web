import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';

import { games } from '@autotrice/data';
import { useAppDispatch, useAppSelector } from '@app/store';
import { cx } from '@app/utils';

import { useLocalIdentity } from '../../../hooks/useLocalIdentity';
import PromptCard from '../../../dialogs/ServerPromptDialog/PromptCard';
import { useGameId } from '../GameIdContext';
import { useGameActionsLocked } from '../GameReadOnlyContext';
import { useHandSizeCommands } from '../GameBoardCell/useHandSizeCommands';
import { GAME_FOCUS_RING } from '../focusRing';
import { useHandSizeHoldRestoreRequests } from '../../../hooks/handSizeHoldStore';
import { MinimisedChip, usePopupMinimise, ViewBoardButton } from '../MinimisablePopup/MinimisablePopup';
import { useTurnControl } from '../../../hooks/useTurnControl';

const BTN = cx(
  'rounded-ui-sm border border-border-subtle bg-bg-base px-3 py-1 text-[12px] font-semibold text-text-primary',
  'hover:border-accent hover:bg-bg-elevated coarse:min-h-10',
  GAME_FOCUS_RING,
);

/** Below the dig reveal (1), the off-board targets (1.5) and the server prompt (2): a prompt that needs an answer shows in front. */
const HAND_SIZE_HOLD_LAYER = 0.5;

/**
 * Pop-up for the local player while the server holds the turn at cleanup because their hand is over the limit.
 * The hold itself is the server's (`game.handSizeAlert` mirrors it); this only shows it, counts the hand live as
 * cards are discarded, and offers the override (`Command_KeepHandSize`). It is the shared centre pop-up: "View
 * board" or Escape minimise it to the shared chip and lift nothing, and its wrapper lets clicks through so cards
 * can still be discarded from the hand while it is open.
 */
export default function HandSizeHoldDialog() {
  const gameId = useGameId();
  const readOnly = useGameActionsLocked();
  // Holding the turn pass for a hand size choice is that player's own answer.
  const { actingAsControlled } = useTurnControl(gameId);
  const { localPlayerId, isSpectator } = useLocalIdentity();
  const alert = useAppSelector((state) =>
    gameId != null ? games.Selectors.getHandSizeAlert(state, gameId) : undefined,
  );
  const handCount = useAppSelector((state) =>
    gameId != null && localPlayerId != null
      ? games.Selectors.getZone(state, gameId, localPlayerId, 'hand')?.cardCount
      : undefined,
  );

  const turnNumber = useAppSelector((state) =>
    gameId != null ? games.Selectors.getTurnNumber(state, gameId) : undefined,
  );

  if (gameId == null || readOnly || actingAsControlled || isSpectator || !alert || alert.playerId !== localPlayerId) {
    return null;
  }
  const count = handCount ?? alert.count;

  if (alert.limit != null && count <= alert.limit) {
    return null;
  }
  // Keyed on the hold (whose turn), not the notice time: a re-announce of the same hold keeps a minimised pop-up
  // minimised, and a new turn's hold opens expanded. The hold closing unmounts this entirely.
  const holdKey = `${alert.playerId}:${turnNumber ?? 0}`;
  return (
    <HandSizeHold key={holdKey} gameId={gameId} holdKey={holdKey} count={count} limit={alert.limit} />
  );
}

function HandSizeHold({
  gameId,
  holdKey,
  count,
  limit,
}: {
  gameId: number;
  holdKey: string;
  count: number;
  limit: number | undefined;
}) {
  const { t } = useTranslation();
  const commands = useHandSizeCommands();
  const dispatch = useAppDispatch();
  const popup = usePopupMinimise(holdKey, { layer: HAND_SIZE_HOLD_LAYER });
  const [keepSent, setKeepSent] = useState(false);
  const over = limit != null ? count - limit : undefined;

  // A blocked pass (button, shortcut, next phase) asks for the pop-up back; the minimise state is the hook's own.
  const restoreRequests = useHandSizeHoldRestoreRequests(gameId);
  const seenRequests = useRef(restoreRequests);
  const { minimised, restore } = popup;
  useEffect(() => {
    if (restoreRequests === seenRequests.current) {
      return;
    }
    seenRequests.current = restoreRequests;
    if (minimised) {
      restore();
    }
  }, [restoreRequests, minimised, restore]);

  const chipTitle = over != null ? t('HandSizeHoldDialog.chip', { over }) : t('HandSizeHoldDialog.chipNoLimit');

  return createPortal(
    <>
      {popup.minimised && <MinimisedChip title={chipTitle} onRestore={popup.restore} />}
      <div
        data-testid="hand-size-hold-dialog"
        className={`pointer-events-none fixed inset-0 ${popup.raised ? 'z-[1110]' : 'z-[1080]'} flex items-center justify-center p-6`}
        style={popup.minimised ? { display: 'none' } : undefined}
      >
        <PromptCard
          title={t('HandSizeHoldDialog.title')}
          badge={<ViewBoardButton onClick={popup.minimise} />}
          panelRef={popup.panelRef}
          focusable
          testId="hand-size-hold-panel"
          className="max-w-[380px]"
          footer={(
            <button
              type="button"
              data-testid="hand-size-hold-keep"
              className={BTN}
              disabled={keepSent}
              onClick={() => {
                setKeepSent(true);
                commands?.keepHandSize(() => {
                  // The server holds nothing (it ended the hold itself): drop the local copy so passes go through.
                  // If it does still hold, the next pass is refused and announces it again.
                  setKeepSent(false);
                  dispatch(games.Actions.handSizeHoldSnapshot({ gameId, hold: undefined, timeReceived: Date.now() }));
                });
              }}
            >
              {t('HandSizeHoldDialog.keep', { count })}
            </button>
          )}
        >
          <p className="text-[13px] text-text-primary">
            {over != null
              ? t('HandSizeHoldDialog.body', { count, over, limit })
              : t('HandSizeHoldDialog.bodyNoLimit', { count })}
          </p>
          <p className="mt-1 text-[11px] text-text-muted">{t('HandSizeHoldDialog.note')}</p>
        </PromptCard>
      </div>
    </>,
    document.body,
  );
}
