import type { WebClient } from '@autotrice/sockatrice';
import type { GameEntry, PlayerEntry } from '@autotrice/data';

export interface GameDialogEnv {
  gameId: number | undefined;
  webClient: WebClient;
  readGame: () => GameEntry | undefined;
  readLocalPlayer: () => PlayerEntry | undefined;
  judgeTarget: (ownerPlayerId: number) => number | undefined;
}
