import { useEffect, useMemo, useState } from 'react';

import { games } from '@cockatrice/datatrice';
import { useAppSelector } from '@app/store';
import { useWebClient } from '@cockatrice/datatrice/react';

import { useLocalIdentity } from '../../hooks/useLocalIdentity';
import { useGameId } from '../../components/ui/GameIdContext';
import { useGameReadOnly } from '../../components/ui/GameReadOnlyContext';

/** The server prompt a card resolve is waiting on, plus who may answer it and the commands to do so. */
export function useServerPrompt() {
  const gameId = useGameId();
  const webClient = useWebClient();
  const readOnly = useGameReadOnly();
  const { localPlayerId, isJudge } = useLocalIdentity();
  const state = useAppSelector((s) => (gameId != null ? games.Selectors.getServerPrompt(s, gameId) : undefined));
  const prompt = state?.prompt;
  const timeReceived = state?.timeReceived ?? 0;

  const isResponder = prompt != null && localPlayerId != null && prompt.responderPlayerId === localPlayerId;
  const isCaster = prompt != null && localPlayerId != null && prompt.casterPlayerId === localPlayerId;
  // The server lets the responder or a judge answer; only they are sent the options.
  const canAnswer = !readOnly && prompt != null && (isResponder || (isJudge && prompt.options.length > 0));
  const canCancel = !readOnly && prompt != null && (isResponder || isCaster || isJudge);

  const commands = useMemo(() => {
    if (gameId == null || prompt == null) {
      return undefined;
    }
    const promptId = prompt.promptId;
    return {
      answer: (option: number[], amount?: number[]) =>
        webClient.request.game.promptResponse(gameId, { promptId, option, ...(amount ? { amount } : {}) }),
      answerText: (text: string, result: { onAccepted?: () => void; onRefused?: (responseCode: number) => void }) =>
        webClient.request.game.promptResponse(gameId, { promptId, text }, result),
      cancel: () => webClient.request.game.promptResponse(gameId, { promptId, cancel: true }),
    };
  }, [gameId, prompt, webClient]);

  return { gameId, prompt, timeReceived, canAnswer, canCancel, commands };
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
