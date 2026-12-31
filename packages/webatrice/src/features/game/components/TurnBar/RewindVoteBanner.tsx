import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';

import { games, type Enriched } from '@autotrice/data';
import { useAppDispatch, useAppSelector } from '@app/store';
import { cx } from '@app/utils';

import PromptCard from '../../dialogs/ServerPromptDialog/PromptCard';
import { PROMPT_BUTTON, PROMPT_PRIMARY_BUTTON } from '../../dialogs/ServerPromptDialog/promptStyles';
import { usePromptCountdown } from '../../dialogs/ServerPromptDialog/useServerPrompt';
import { useLocalIdentity } from '../../hooks/useLocalIdentity';
import { useRewindVoteCommands } from '../ui/GameBoardCell/useRewindVoteCommands';
import { useGameId } from '../ui/GameIdContext';
import { useGameReadOnly } from '../ui/GameReadOnlyContext';
import { MinimisedChip, usePopupMinimise, ViewBoardButton } from '../ui/MinimisablePopup/MinimisablePopup';
import { GAME_FOCUS_RING } from '../ui/focusRing';
import { useTurnControl } from '../../hooks/useTurnControl';

/** How long the outcome of a finished rewind request stays on screen. */
export const REWIND_OUTCOME_MS = 5000;

const PILL = cx(
  'pointer-events-auto flex flex-wrap items-center gap-2 rounded-ui-md border border-accent/70',
  'bg-bg-surface/95 p-1 pl-2.5 shadow-lg backdrop-blur-sm text-[12px] font-medium text-text-primary',
);
const PILL_BUTTON = cx(
  'h-7 rounded-ui-sm bg-accent/15 px-2.5 hover:bg-accent/25 board-motion transition-colors',
  GAME_FOCUS_RING,
);

/** Above the off-board target pop-up (1.5) and below the server prompt (2), which needs an answer first. */
const REWIND_VOTE_LAYER = 1.75;

/**
 * The rewind approval flow. The requester sees, in the action rail, who is being waited on, a countdown and a
 * withdraw button; an asked player gets approve and deny in a centre pop-up (View board hides it to a chip);
 * everyone sees in the rail how the request ended, briefly. The store has no "already voted" state: the
 * approval stays until the request resolves.
 */
export default function RewindVoteBanner() {
  const { t } = useTranslation();
  const gameId = useGameId();
  const readOnly = useGameReadOnly();
  const commands = useRewindVoteCommands(gameId ?? undefined);
  // A rewind vote is the user's own choice: they go back to their seat to cast or withdraw it.
  const { actingAsControlled } = useTurnControl(gameId ?? undefined);
  const dispatch = useAppDispatch();
  const { localPlayerId, isSpectator, isJudge } = useLocalIdentity();
  const request = useAppSelector((state) => (gameId != null ? games.Selectors.getRewindRequest(state, gameId) : undefined));
  const approval = useAppSelector((state) => (gameId != null ? games.Selectors.getRewindApproval(state, gameId) : undefined));
  const outcome = useAppSelector((state) => (gameId != null ? games.Selectors.getRewindOutcome(state, gameId) : undefined));
  const players = useAppSelector((state) => (gameId != null ? games.Selectors.getPlayers(state, gameId) : undefined));
  const requestSeconds = usePromptCountdown(request?.timeoutSeconds, request?.timeReceived ?? 0);
  const approvalSeconds = usePromptCountdown(
    approval && request?.requestId === approval.requestId ? request.timeoutSeconds : undefined,
    request?.timeReceived ?? 0,
  );

  const outcomeId = outcome?.requestId;
  const outcomeTime = outcome?.timeReceived;
  useEffect(() => {
    if (gameId == null || outcomeId == null || outcomeTime == null) {
      return undefined;
    }
    const left = Math.max(0, REWIND_OUTCOME_MS - (Date.now() - outcomeTime));
    const id = window.setTimeout(() => dispatch(games.Actions.rewindOutcomeDismissed({ gameId, requestId: outcomeId })), left);
    return () => window.clearTimeout(id);
  }, [gameId, outcomeId, outcomeTime, dispatch]);

  if (gameId == null || commands == null || readOnly || isSpectator) {
    return null;
  }
  const nameOf = (playerId: number) => players?.[playerId]?.properties.userInfo?.name ?? `#${playerId}`;

  // A judge rewinds directly (the server skips the vote), so no waiting banner; the approve/deny prompt still shows.
  const isRequester = !isJudge && request != null && request.requesterPlayerId === localPlayerId;
  if (!isRequester && !approval && !outcome) {
    return null;
  }
  const showRail = isRequester || outcome != null;
  return (
    <>
      {approval && (
        <RewindApprovalPopup
          title={t('RewindVoteBanner.label')}
          text={approval.targetLabel
            ? t('RewindVoteBanner.asked', {
              player: nameOf(approval.requesterPlayerId), target: approval.targetLabel, count: approval.actionCount,
            })
            : t('RewindVoteBanner.askedGeneric', { player: nameOf(approval.requesterPlayerId), count: approval.actionCount })}
          resetKey={`rewind:${approval.requestId}`}
          seconds={approvalSeconds}
          blocked={actingAsControlled}
          onApprove={() => commands.approve(approval.requestId)}
          onDeny={() => commands.deny(approval.requestId)}
        />
      )}
      {showRail && (
        <div
          role="status"
          aria-live="polite"
          aria-label={t('RewindVoteBanner.label')}
          data-testid="rewind-vote"
          className="pointer-events-none flex flex-col items-start gap-1.5"
        >
          {isRequester && request && (
            <span data-testid="rewind-waiting" className={PILL}>
              <span className="max-w-[440px] truncate">
                {t('RewindVoteBanner.waiting', { names: request.approverPlayerIds.map(nameOf).join(', ') })}
              </span>
              {requestSeconds != null && (
                <span className="text-text-muted">{t('RewindVoteBanner.secondsLeft', { count: requestSeconds })}</span>
              )}
              <button
                type="button"
                data-testid="rewind-withdraw"
                className={PILL_BUTTON}
                disabled={actingAsControlled}
                title={actingAsControlled ? t('TurnControl.ownSeatOnly') : undefined}
                onClick={() => commands.withdraw(request.requestId)}
              >
                {t('RewindVoteBanner.withdraw')}
              </button>
            </span>
          )}
          {outcome && (
            <span data-testid="rewind-outcome" className={PILL}>
              <span className="pr-2">{outcomeText(outcome, nameOf, t)}</span>
            </span>
          )}
        </div>
      )}
    </>
  );
}

function RewindApprovalPopup({ title, text, resetKey, seconds, blocked, onApprove, onDeny }: {
  title: string;
  text: string;
  resetKey: string;
  seconds: number | undefined;
  blocked: boolean;
  onApprove: () => void;
  onDeny: () => void;
}) {
  const { t } = useTranslation();
  const popup = usePopupMinimise(resetKey, { layer: REWIND_VOTE_LAYER });
  const secondsText = seconds != null ? t('RewindVoteBanner.secondsLeft', { count: seconds }) : undefined;
  return createPortal(
    <>
      {popup.minimised && <MinimisedChip title={title} detail={secondsText} onRestore={popup.restore} />}
      <div
        className={`pointer-events-none fixed inset-0 ${popup.raised ? 'z-[1110]' : 'z-[1095]'} flex items-center justify-center p-6`}
        style={popup.minimised ? { display: 'none' } : undefined}
      >
        <PromptCard
          title={title}
          badge={(
            <div className="flex items-center gap-2">
              {secondsText && <span className="text-xs text-text-muted tabular-nums">{secondsText}</span>}
              <ViewBoardButton onClick={popup.minimise} />
            </div>
          )}
          panelRef={popup.panelRef}
          focusable
          testId="rewind-approval"
          className="max-w-md"
          footer={(
            <>
              <button type="button" data-testid="rewind-deny" className={PROMPT_BUTTON} disabled={blocked} onClick={onDeny}>
                {t('RewindVoteBanner.deny')}
              </button>
              <button type="button" data-testid="rewind-approve" className={PROMPT_PRIMARY_BUTTON} disabled={blocked} onClick={onApprove}>
                {t('RewindVoteBanner.approve')}
              </button>
            </>
          )}
        >
          <p className="text-[13px] text-text-secondary">{text}</p>
          {blocked && <p className="text-xs text-warning">{t('TurnControl.ownSeatOnly')}</p>}
        </PromptCard>
      </div>
    </>,
    document.body,
  );
}

function outcomeText(
  outcome: Enriched.RewindOutcomeState,
  nameOf: (playerId: number) => string,
  t: ReturnType<typeof useTranslation>['t'],
): string {
  switch (outcome.outcome) {
    case 'approved':
      return t('RewindVoteBanner.outcome.approved');
    case 'denied':
      return outcome.playerId >= 0
        ? t('RewindVoteBanner.outcome.denied', { player: nameOf(outcome.playerId) })
        : t('RewindVoteBanner.outcome.deniedUnknown');
    case 'timedOut':
      return t('RewindVoteBanner.outcome.timedOut');
    case 'cancelledByAction':
      return t('RewindVoteBanner.outcome.cancelledByAction');
    case 'withdrawn':
      return t('RewindVoteBanner.outcome.withdrawn');
    case 'refused':
      return t('RewindVoteBanner.outcome.refused');
  }
}
