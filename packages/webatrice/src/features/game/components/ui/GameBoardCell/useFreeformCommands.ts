import { useMemo } from 'react';

import { useWebClient } from '@autotrice/data/react';

export interface FreeformCommands {
  setFreeformBattlefield(enabled: boolean): void;
}

/** Command port for announcing the local player's freeform battlefield flag (Command_SetFreeformBattlefield). */
export function useFreeformCommands(gameId: number | undefined): FreeformCommands | undefined {
  const webClient = useWebClient();
  return useMemo(() => {
    if (gameId == null) {
      return undefined;
    }
    return {
      setFreeformBattlefield: (enabled) => webClient.request.game.setFreeformBattlefield(gameId, { enabled }),
    };
  }, [gameId, webClient]);
}
