import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { isFieldSet } from '@bufbuild/protobuf';

import { games } from '@autotrice/data';
import { ServerInfo_PlayerPropertiesSchema, ServerInfo_PlayStateSchema } from '@autotrice/sockatrice/generated';
import { useAppSelector } from '@app/store';

import { isOpeningTurn, keptOnServer } from '../../dialogs/OpeningHandDialog/openingHand';
import { useCombat } from '../../hooks/useCombat';
import { useGameClock } from '../ChatLog/useGameClock';
import { usePhaseBar } from '../PhaseTrack/usePhaseBar';
import { summarizeStack, type StackSummaryItem } from './stackSummary';
import { deriveWaitingOn, type WaitingOn } from './waitingOn';

export interface TurnBarModel {
  activePlayerName: string | undefined;
  isLocalTurn: boolean;
  elapsedSeconds: number;
  stack: StackSummaryItem[];
  /** What the game is waiting on right now, derived from the store; absent when nothing is pending. */
  waitingOn: WaitingOn | undefined;
  /** The display name of the player the game is waiting on, when it names one. */
  waitingOnPlayerName: string | undefined;
  /** Display names of every player the game is waiting on (several may owe blocks or an opening hand). */
  waitingOnPlayerNames: string[];
  /** The active player's land drops this turn; absent when the server sends no play state. */
  landPlays?: { used: number; max: number };
  canPassTurn: boolean;
  /** The pass is off only because another player is active, not because the user may not act at all. */
  passIsActivePlayers: boolean;
  handlePass: () => void;
}

export function useTurnBar(gameId: number | undefined): TurnBarModel {
  const { t } = useTranslation();
  const seated = useAppSelector((state) =>
    gameId != null ? games.Selectors.getSeatedPlayers(state, gameId) : undefined,
  );
  const stackOrder = useAppSelector((state) =>
    gameId != null ? games.Selectors.getStackOrder(state, gameId) : undefined,
  );
  const activePlayerId = useAppSelector((state) =>
    gameId != null ? games.Selectors.getActivePlayerId(state, gameId) : undefined,
  );
  const localPlayerId = useAppSelector((state) =>
    gameId != null ? games.Selectors.getLocalPlayerId(state, gameId) : undefined,
  );
  const serverPrompt = useAppSelector((state) =>
    gameId != null ? games.Selectors.getServerPrompt(state, gameId)?.prompt : undefined,
  );
  const serverCombat = useAppSelector((state) =>
    gameId != null ? games.Selectors.getCombat(state, gameId) : undefined,
  );
  const activePhase = useAppSelector((state) =>
    gameId != null ? games.Selectors.getActivePhase(state, gameId) : undefined,
  );
  const automatedCombat = useAppSelector((state) =>
    gameId != null
      && (games.Selectors.getGame(state, gameId)?.info.automateCardEffects ?? false)
      && games.Selectors.isStarted(state, gameId),
  );
  const openingTurn = useAppSelector((state) =>
    gameId != null
      && games.Selectors.isStarted(state, gameId)
      && isOpeningTurn(games.Selectors.getTurnNumber(state, gameId)),
  );
  const elapsedSeconds = useGameClock(gameId);
  const { canPassTurn, canReverseTurn, handlePass } = usePhaseBar(gameId);
  // Reversing the turn order needs the same (seated, not conceded, nobody controls the turn) without being active.
  const passIsActivePlayers = !canPassTurn && canReverseTurn;
  const combat = useCombat({ gameId });

  const active = seated?.find((p) => p.properties.playerId === activePlayerId);
  const activePlayerName = active
    ? active.properties.userInfo?.name ?? t('GameLog.player.number', { id: active.properties.playerId })
    : undefined;
  const isLocalTurn = active != null && localPlayerId != null && localPlayerId >= 0 && activePlayerId === localPlayerId;
  const stack = useMemo(() => summarizeStack(seated ?? [], stackOrder), [seated, stackOrder]);

  const seatedPlayerIds = useMemo(() => (seated ?? []).map((p) => p.properties.playerId), [seated]);
  const keepingPlayerIds = useMemo(
    () => (openingTurn ? (seated ?? []).filter((p) => keptOnServer(p) === false).map((p) => p.properties.playerId) : []),
    [openingTurn, seated],
  );

  const waitingOn = useMemo(
    () =>
      deriveWaitingOn({
        prompt: serverPrompt,
        remoteCombat: serverCombat,
        automatedCombat,
        activePhase,
        seatedPlayerIds,
        combat: {
          canDeclare: combat.canDeclare,
          canBlock: combat.canBlock,
          canDealDamage: combat.canDealDamage,
          isDefending: combat.isDefending,
          attackersConfirmed: combat.combat?.attackersConfirmed ?? false,
          blocksConfirmedCount: combat.blocksConfirmedCount,
          defenderCount: combat.defenderCount,
        },
        stackSize: stack.length,
        keepingPlayerIds,
        activePlayerId,
        localPlayerId,
      }),
    [
      serverPrompt, serverCombat, automatedCombat, activePhase, seatedPlayerIds, combat, stack.length, keepingPlayerIds,
      activePlayerId, localPlayerId,
    ],
  );
  const nameOf = (id: number) =>
    seated?.find((p) => p.properties.playerId === id)?.properties.userInfo?.name ?? t('GameLog.player.number', { id });
  const waitingOnPlayerName = waitingOn?.playerId != null ? nameOf(waitingOn.playerId) : undefined;
  const waitingOnPlayerNames = (waitingOn?.playerIds ?? (waitingOn?.playerId != null ? [waitingOn.playerId] : [])).map(nameOf);

  const playState = active?.properties.playState;
  const landPlays =
    active != null &&
    playState != null &&
    isFieldSet(active.properties, ServerInfo_PlayerPropertiesSchema.field.playState) &&
    isFieldSet(playState, ServerInfo_PlayStateSchema.field.maxLandPlays)
      ? { used: playState.landsPlayed, max: playState.maxLandPlays }
      : undefined;

  return {
    activePlayerName, isLocalTurn, elapsedSeconds, stack, waitingOn, waitingOnPlayerName, waitingOnPlayerNames,
    landPlays, canPassTurn, passIsActivePlayers, handlePass,
  };
}
