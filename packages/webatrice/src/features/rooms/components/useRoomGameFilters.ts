import { useCallback } from 'react';

import { rooms, type GameFilters } from '@autotrice/data';
import { useAppDispatch, useAppSelector } from '@app/store';

export interface RoomGameFilters {
  filters: GameFilters;
  isActive: boolean;
  counts: { visible: number; total: number };
  update: (patch: Partial<GameFilters>) => void;
  clear: () => void;
}

// `nowSeconds` is the room view's clock for the game-age filter, the same one the game list uses.
export function useRoomGameFilters(roomId: number, nowSeconds: number): RoomGameFilters {
  const dispatch = useAppDispatch();
  const filters = useAppSelector((state) => rooms.Selectors.getGameFilters(state, roomId));
  const isActive = useAppSelector((state) => rooms.Selectors.isGameFilterActive(state, roomId));
  const counts = useAppSelector((state) => rooms.Selectors.getRoomGameCounts(state, roomId, nowSeconds));

  const update = useCallback((patch: Partial<GameFilters>) => {
    dispatch(rooms.Actions.setGameFilters({ roomId, filters: { ...filters, ...patch } }));
  }, [dispatch, filters, roomId]);

  const clear = useCallback(() => {
    dispatch(rooms.Actions.clearGameFilters({ roomId }));
  }, [dispatch, roomId]);

  return { filters, isActive, counts, update, clear };
}
