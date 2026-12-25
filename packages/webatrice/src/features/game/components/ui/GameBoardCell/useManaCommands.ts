import { useMemo } from 'react';

import { useWebClient } from '@autotrice/data/react';
import { GameCommands } from '@autotrice/sockatrice';
import type { MoveCardParams } from '@autotrice/sockatrice/generated';

export interface ManaCommands {
  tapForMana(
    cardId: number,
    abilityIndex: number,
    choice: readonly string[] | undefined,
    onResult: (result: GameCommands.TapForManaResult) => void,
    sacrificeCardId?: number,
    /** Key of a granted mana ability; wins over `abilityIndex` on the server. */
    abilityKey?: string,
    /** cockatrice-commander#1164: the mana (letters, `'U'`) that pays the ability's own cost. */
    spend?: string,
  ): void;
  undoMana(): void;
  payCost(params: GameCommands.PayCostParams, onResult: (result: GameCommands.PayCostResult) => void): void;
  /** Sends a refused cast back off the stack; `onSuccess` runs once the server has moved it. */
  returnRefusedCast(params: MoveCardParams, onSuccess: () => void): void;
}

/** Tap-for-mana and pay-cost command port (games with automated card effects). */
export function useManaCommands(gameId: number | undefined): ManaCommands | undefined {
  const webClient = useWebClient();
  return useMemo(() => {
    if (gameId == null) {
      return undefined;
    }
    return {
      tapForMana: (cardId, abilityIndex, choice, onResult, sacrificeCardId, abilityKey, spend) =>
        webClient.request.game.tapForMana(
          gameId,
          {
            cardId,
            abilityIndex,
            choice: [...(choice ?? [])],
            ...(sacrificeCardId != null ? { sacrificeCardId } : {}),
            ...(abilityKey ? { abilityKey } : {}),
            ...(spend ? { spend: GameCommands.manaPoolOfLetters(spend) } : {}),
          },
          onResult,
        ),
      undoMana: () => webClient.request.game.undoMana(gameId),
      payCost: (params, onResult) => webClient.request.game.payCost(gameId, params, onResult),
      returnRefusedCast: (params, onSuccess) =>
        webClient.request.game.moveCard(gameId, params, undefined, { onSuccess }),
    };
  }, [gameId, webClient]);
}
