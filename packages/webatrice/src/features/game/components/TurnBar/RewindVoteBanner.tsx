import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';

import { games, type Enriched } from '@autotrice/data';
import { useAppDispatch, useAppSelector } from '@app/store';
import { cx } from '@app/utils';

import { usePromptCountdown } from '../../dialogs/ServerPromptDialog/useServerPrompt';
import { useLocalIdentity } from '../../hooks/useLocalIdentity';
import { useRewindVoteCommands } from '../ui/GameBoardCell/useRewindVoteCommands';
import { useGameId } from '../ui/GameIdContext';
import { useGameReadOnly } from '../ui/GameReadOnlyContext';
import { GAME_FOCUS_RING } from '../ui/focusRing';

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

/**
 * The rewind approval flow in the action rail. The requester sees who is being waited on, a countdown and a
 * withdraw button; an asked player gets approve and deny; everyone sees how the request ended, briefly.
 */
export default function RewindVoteBanner() {
  const { t } = useTranslation();
  const gameId = useGameId();
  const readOnly = useGameReadOnly();
  const commands = useRewindVoteCommands(gameId ?? undefined);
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
  return (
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
            onClick={() => commands.withdraw()}
          >
            {t('RewindVoteBanner.withdraw')}
          </button>
        </span>
      )}
      {approval && (
        <span data-testid="rewind-approval" role="alertdialog" aria-label={t('RewindVoteBanner.label')} className={PILL}>
          <span className="max-w-[440px]">
            {approval.targetLabel
              ? t('RewindVoteBanner.asked', {
                player: nameOf(approval.requesterPlayerId), target: approval.targetLabel, count: approval.actionCount,
              })
              : t('RewindVoteBanner.askedGeneric', { player: nameOf(approval.requesterPlayerId), count: approval.actionCount })}
          </span>
          {approvalSeconds != null && (
            <span className="text-text-muted">{t('RewindVoteBanner.secondsLeft', { count: approvalSeconds })}</span>
          )}
          <button
            type="button"
            data-testid="rewind-approve"
            className={PILL_BUTTON}
            onClick={() => commands.approve()}
          >
            {t('RewindVoteBanner.approve')}
          </button>
          <button
            type="button"
            data-testid="rewind-deny"
            className={PILL_BUTTON}
            onClick={() => commands.deny()}
          >
            {t('RewindVoteBanner.deny')}
          </button>
        </span>
      )}
      {outcome && (
        <span data-testid="rewind-outcome" className={PILL}>
          <span className="pr-2">{outcomeText(outcome, nameOf, t)}</span>
        </span>
      )}
    </div>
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
