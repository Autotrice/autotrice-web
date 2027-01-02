import type { Event_EffectsChanged } from '../../generated';
import type { GameEventMeta } from '../../types/WebSocketConfig';
import { WebClient } from '../../WebClient';

/** cockatrice-commander#1225: the lasting effects in force changed (emblems, until-end-of-turn effects). */
export function effectsChanged(data: Event_EffectsChanged, meta: GameEventMeta): void {
  if (data.effectStaticDetails.length > 0) {
    WebClient.instance.response.game.effectsChanged?.(meta.gameId, [...data.effects], [...data.effectStaticDetails]);
  } else {
    WebClient.instance.response.game.effectsChanged?.(meta.gameId, [...data.effects]);
  }
}
