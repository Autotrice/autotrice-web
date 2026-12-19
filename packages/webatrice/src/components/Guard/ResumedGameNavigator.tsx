import { generatePath, useLocation, useNavigate } from 'react-router-dom';

import { games } from '@autotrice/data';
import type { Event_GameJoined } from '@autotrice/sockatrice/generated';
import { useReduxEffect } from '@app/hooks';
import { RouteEnum } from '@app/types';

/**
 * Routes the player straight back into a resumed game whenever the server sends
 * `Event_GameJoined(resuming = true)` (for example after a page refresh or re-login).
 */
export default function ResumedGameNavigator() {
  const navigate = useNavigate();
  const { pathname } = useLocation();

  useReduxEffect<{ data: Event_GameJoined }>((action) => {
    const { data } = action.payload;
    const gameId = data.gameInfo?.gameId;
    if (!data.resuming || gameId == null) {
      return;
    }
    const target = generatePath(RouteEnum.GAME, { gameId: gameId.toString() });
    if (pathname !== target) {
      navigate(target);
    }
  }, games.Types.GAME_JOINED, [navigate, pathname]);

  return null;
}
