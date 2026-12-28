import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';

import { games } from '@autotrice/data';
import { useAppSelector } from '@app/store';
import { costTextInWords } from '@app/utils';
import type { PromptResponseParams, ServerInfo_Prompt } from '@autotrice/sockatrice/generated';
import { useWebClient } from '@autotrice/data/react';

import { useLocalIdentity } from '../../hooks/useLocalIdentity';
import { useTestPlayers } from '../../hooks/useTestPlayers';
import { useTurnControl } from '../../hooks/useTurnControl';
import { useGameId } from '../../components/ui/GameIdContext';
import { useGameActionsLocked } from '../../components/ui/GameReadOnlyContext';

interface PromptResponseResult { onAccepted?: () => void; onRefused?: (responseCode: number) => void }

/** The prompt with the raw costs in its question and answers ("Cast it for PayLife<2>") put in words. */
function promptInWords(prompt: ServerInfo_Prompt, t: TFunction): ServerInfo_Prompt {
  const source = prompt.sourceCardName || undefined;
  return {
    ...prompt,
    text: costTextInWords(prompt.text, t, source),
    options: prompt.options.map((option) => (option.label.includes('<')
      ? { ...option, label: costTextInWords(option.label, t, option.card?.name || source) }
      : option)),
  };
}

/** The server prompt a card resolve is waiting on, plus who may answer it and the commands to do so. */
export function useServerPrompt() {
  const { t } = useTranslation();
  const gameId = useGameId();
  const webClient = useWebClient();
  const readOnly = useGameActionsLocked();
  const { localPlayerId, isJudge } = useLocalIdentity();
  const state = useAppSelector((s) => (gameId != null ? games.Selectors.getServerPrompt(s, gameId) : undefined));
  const rawPrompt = state?.prompt;
  const prompt = useMemo(() => (rawPrompt == null ? rawPrompt : promptInWords(rawPrompt, t)), [rawPrompt, t]);
  const timeReceived = state?.timeReceived ?? 0;

  // Admin test players (Autotrice/autotrice#2325): the admin answers for every test player they control, whichever
  // seat they act as at the moment, and the answer is sent as that test player.
  const { controls: controlsTestPlayer, actingPlayerId, ownPlayerId } = useTestPlayers(gameId);
  // Likewise for the player whose turn the user controls (CR 722), from either seat.
  const { controlledPlayerId } = useTurnControl(gameId);
  const mine = (playerId: number) => (localPlayerId != null && playerId === localPlayerId)
    || (ownPlayerId != null && playerId === ownPlayerId) || playerId === controlledPlayerId || controlsTestPlayer(playerId);
  const isResponder = prompt != null && mine(prompt.responderPlayerId);
  const isCaster = prompt != null && mine(prompt.casterPlayerId);
  // The seat the answer or cancel is sent as: the responder or caster when it is one of the user's, else the own seat.
  const answerSeat = prompt == null ? null : isResponder ? prompt.responderPlayerId : isCaster ? prompt.casterPlayerId : null;
  const responder = useAppSelector((s) =>
    gameId != null && prompt != null ? games.Selectors.getPlayer(s, gameId, prompt.responderPlayerId) : undefined);
  // Set when the responder is a test player: the dialog says whom the admin answers for.
  const testPlayerName = responder?.properties.testPlayer ? responder.properties.userInfo?.name ?? '' : undefined;
  // The server lets the responder or a judge answer; only they are sent the options.
  const canAnswer = !readOnly && prompt != null && (isResponder || (isJudge && prompt.options.length > 0));
  const canCancel = !readOnly && prompt != null && (isResponder || isCaster || isJudge);

  const commands = useMemo(() => {
    if (gameId == null || prompt == null) {
      return undefined;
    }
    const promptId = prompt.promptId;
    // Name the seat only when it is not the one commands act as anyway (the shown seat, localPlayerId).
    const seat = answerSeat === localPlayerId || (answerSeat === null && actingPlayerId === undefined) ? undefined : answerSeat;
    const send = (params: PromptResponseParams, result?: PromptResponseResult) => {
      if (seat !== undefined) {
        webClient.request.game.promptResponse(gameId, params, result, seat);
      } else if (result) {
        webClient.request.game.promptResponse(gameId, params, result);
      } else {
        webClient.request.game.promptResponse(gameId, params);
      }
    };
    return {
      answer: (option: number[], amount?: number[]) => send({ promptId, option, ...(amount ? { amount } : {}) }),
      answerText: (text: string, result: PromptResponseResult) => send({ promptId, text }, result),
      cancel: () => send({ promptId, cancel: true }),
    };
  }, [gameId, prompt, webClient, answerSeat, localPlayerId, actingPlayerId]);

  return { gameId, prompt, timeReceived, canAnswer, canCancel, commands, testPlayerName };
}

/** Whole seconds left before the server abandons the prompt, or undefined when it reports no deadline. */
export function usePromptCountdown(secondsLeft: number | undefined, timeReceived: number): number | undefined {
  const [now, setNow] = useState(() => Date.now());
  const hasDeadline = secondsLeft != null && secondsLeft > 0;
  useEffect(() => {
    if (!hasDeadline) {
      return undefined;
    }
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [hasDeadline, secondsLeft, timeReceived]);
  if (!hasDeadline) {
    return undefined;
  }
  return Math.max(0, secondsLeft - Math.floor((now - timeReceived) / 1000));
}
