import type { PlayerCardViewModel, PlayerSeatViewModel } from '../PlayerBoard/playerBoard.types';

export type UndercityRoomId = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;

export interface UndercityRoomSpec {
  id: UndercityRoomId;
  key: string;
  defaultName: string;
  tier: 0 | 1 | 2 | 3 | 4;
  col: 0 | 1 | 2;
  next: readonly UndercityRoomId[];
}

export const UNDERCITY_CARD_NAME = 'Undercity';
export const UNDERCITY_OPTION_GROUP = 'dungeon:undercity';

export const UNDERCITY_ROOMS: readonly UndercityRoomSpec[] = [
  { id: 1, key: 'Entrance', defaultName: 'Secret Entrance', tier: 0, col: 1, next: [2, 3] },
  { id: 2, key: 'Forge', defaultName: 'Forge', tier: 1, col: 0, next: [4, 5] },
  { id: 3, key: 'Well', defaultName: 'Lost Well', tier: 1, col: 2, next: [5, 6] },
  { id: 4, key: 'Trap', defaultName: 'Trap!', tier: 2, col: 0, next: [7] },
  { id: 5, key: 'Arena', defaultName: 'Arena', tier: 2, col: 1, next: [7, 8] },
  { id: 6, key: 'Stash', defaultName: 'Stash', tier: 2, col: 2, next: [8] },
  { id: 7, key: 'Archives', defaultName: 'Archive', tier: 3, col: 0, next: [9] },
  { id: 8, key: 'Catacombs', defaultName: 'Catacombs', tier: 3, col: 2, next: [9] },
  { id: 9, key: 'Throne', defaultName: 'Throne of the Dead Three', tier: 4, col: 1, next: [] },
];

export const UNDERCITY_ROOM_NAME_KEYS: Record<UndercityRoomId, string> = {
  1: 'Undercity.rooms.1.name',
  2: 'Undercity.rooms.2.name',
  3: 'Undercity.rooms.3.name',
  4: 'Undercity.rooms.4.name',
  5: 'Undercity.rooms.5.name',
  6: 'Undercity.rooms.6.name',
  7: 'Undercity.rooms.7.name',
  8: 'Undercity.rooms.8.name',
  9: 'Undercity.rooms.9.name',
} as const;

export const UNDERCITY_ROOM_EFFECT_KEYS: Record<UndercityRoomId, string> = {
  1: 'Undercity.rooms.1.effect',
  2: 'Undercity.rooms.2.effect',
  3: 'Undercity.rooms.3.effect',
  4: 'Undercity.rooms.4.effect',
  5: 'Undercity.rooms.5.effect',
  6: 'Undercity.rooms.6.effect',
  7: 'Undercity.rooms.7.effect',
  8: 'Undercity.rooms.8.effect',
  9: 'Undercity.rooms.9.effect',
} as const;

const ROOM_BY_ID = new Map<number, UndercityRoomSpec>(UNDERCITY_ROOMS.map((r) => [r.id, r]));

export function isDungeonCommandCard(card: Pick<PlayerCardViewModel, 'name' | 'annotation'>): boolean {
  if (card.name === UNDERCITY_CARD_NAME) {
    return true;
  }
  return typeof card.annotation === 'string' && card.annotation.startsWith('Room:');
}

export function isUndercityCommandCard(card: Pick<PlayerCardViewModel, 'name'>): boolean {
  return card.name === UNDERCITY_CARD_NAME;
}

export function roomIdFromName(name: string): UndercityRoomId | null {
  const clean = name.trim().toLowerCase();
  for (const room of UNDERCITY_ROOMS) {
    if (room.defaultName.toLowerCase() === clean || room.key.toLowerCase() === clean) {
      return room.id;
    }
  }
  return null;
}

export function getCurrentUndercityRoom(
  card: Pick<PlayerCardViewModel, 'counters' | 'annotation'> | undefined,
): UndercityRoomId | null {
  if (!card) {
    return null;
  }
  const roomCounter = card.counters?.find((c) => c.counterType === 'room');
  if (roomCounter && roomCounter.value >= 1 && roomCounter.value <= 9) {
    return roomCounter.value as UndercityRoomId;
  }
  if (typeof card.annotation === 'string') {
    const match = /^Room:\s*(.+)$/i.exec(card.annotation.trim());
    if (match) {
      return roomIdFromName(match[1]);
    }
  }
  return null;
}

/** Set of rooms reachable from @p start (including @p start itself). */
export function getReachableRooms(start: UndercityRoomId): Set<UndercityRoomId> {
  const reached = new Set<UndercityRoomId>([start]);
  const queue: UndercityRoomId[] = [start];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    const spec = ROOM_BY_ID.get(cur);
    if (!spec) {
      continue;
    }
    for (const nextId of spec.next) {
      if (!reached.has(nextId)) {
        reached.add(nextId);
        queue.push(nextId);
      }
    }
  }
  return reached;
}

/** Parses server option label `<Room Name> — <Description>` (or plain `<Room Name>`). */
export function parseDungeonOptionLabel(label: string): { roomName: string; description?: string } {
  const emIdx = label.indexOf(' \u2014 ');
  if (emIdx >= 0) {
    return {
      roomName: label.slice(0, emIdx).trim(),
      description: label.slice(emIdx + 3).trim() || undefined,
    };
  }
  return { roomName: label.trim() };
}

export interface PlayerUndercityState {
  visible: boolean;
  activeRoom: UndercityRoomId | null;
  hasInitiative: boolean;
  completedCount: number;
  undercityCompletions: number;
  activeCard: PlayerCardViewModel | undefined;
}

/**
 * Computes per-player Undercity tracker visibility and room state.
 * Returns `visible: false` for any player who currently has no Undercity in their command zone,
 * does not hold the initiative, and has never completed a dungeon.
 */
export function getPlayerUndercityState(
  commandCards: readonly PlayerCardViewModel[],
  seat: Pick<PlayerSeatViewModel, 'initiative' | 'dungeonsCompletedCount' | 'completedDungeons'>,
): PlayerUndercityState {
  const activeCard = commandCards.find(isUndercityCommandCard);
  const activeRoom = getCurrentUndercityRoom(activeCard);
  const hasInitiative = Boolean(seat.initiative);
  const undercityCompletions = seat.completedDungeons?.filter((name) => name === UNDERCITY_CARD_NAME).length ?? 0;
  const completedCount = seat.dungeonsCompletedCount ?? undercityCompletions;
  const visible = activeRoom !== null || activeCard !== undefined || hasInitiative || completedCount > 0;
  return {
    visible,
    activeRoom,
    hasInitiative,
    completedCount,
    undercityCompletions,
    activeCard,
  };
}
