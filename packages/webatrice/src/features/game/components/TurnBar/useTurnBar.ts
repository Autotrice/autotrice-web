import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { isFieldSet } from '@bufbuild/protobuf';

import { games } from '@cockatrice/datatrice';
import { ServerInfo_PlayerPropertiesSchema, ServerInfo_PlayStateSchema } from '@cockatrice/sockatrice/generated';
import { useAppSelector } from '@app/store';

import { useGameClock } from '../ChatLog/useGameClock';
import { usePhaseBar } from '../PhaseTrack/usePhaseBar';
import { summarizeStack, type StackSummaryItem } from './stackSummary';

export interface TurnBarModel {
  activePlayerName: string | undefined;
  isLocalTurn: boolean;
  elapsedSeconds: number;
  stack: StackSummaryItem[];
  /** The active player's land drops this turn; absent when the server sends no play state. */
  landPlays?: { used: number; max: number };
  canPassTurn: boolean;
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
  const elapsedSeconds = useGameClock(gameId);
  const { canPassTurn, handlePass } = usePhaseBar(gameId);

  const active = seated?.find((p) => p.properties.playerId === activePlayerId);
  const activePlayerName = active
    ? active.properties.userInfo?.name ?? t('GameLog.player.number', { id: active.properties.playerId })
    : undefined;
  const isLocalTurn = active != null && localPlayerId != null && localPlayerId >= 0 && activePlayerId === localPlayerId;
  const stack = useMemo(() => summarizeStack(seated ?? [], stackOrder), [seated, stackOrder]);

  const playState = active?.properties.playState;
  const landPlays =
    active != null &&
    playState != null &&
    isFieldSet(active.properties, ServerInfo_PlayerPropertiesSchema.field.playState) &&
    isFieldSet(playState, ServerInfo_PlayStateSchema.field.maxLandPlays)
      ? { used: playState.landsPlayed, max: playState.maxLandPlays }
      : undefined;

  return { activePlayerName, isLocalTurn, elapsedSeconds, stack, landPlays, canPassTurn, handlePass };
}
