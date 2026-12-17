import { act, renderHook } from '@testing-library/react';
import { Phase } from '@cockatrice/datatrice';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { configureClientRules, recordCardSupport, resetClientRules } from '../SeatCard/clientCardRules';
import { TOM_PROTECTED_TAG } from '../SeatCard/enchantressRules';
import { LORE_COUNTER_ID, NAMED_LORE_COUNTER_ID } from '../SeatCard/sagaRules';
import type {
  BattlefieldCardViewModel,
  PlayerCardCommands,
  PlayerCounterCommands,
  PlayerZoneCommands,
} from './playerBoard.types';
import { useEnchantressPayoffs, type UseEnchantressPayoffsArgs } from './useEnchantressPayoffs';
import type { SeatCardMeta } from './useSeatCardMetadata';

const GAME_ID = 7;
const TOM_ID = '1';
const META = new Map<string, SeatCardMeta>([
  ['Tom Bombadil', { typeLine: 'Legendary Creature — God Bard', cmc: 5, pt: '4/4' }],
  ['The Eldest Reborn', { typeLine: 'Enchantment — Saga', cmc: 5, text: 'I — A.\nII — B.\nIII — C.' }],
  ['The Bath Song', { typeLine: 'Enchantment — Saga', cmc: 4, text: 'I — A.\nII — B.\nIII — C.' }],
]);

function makeCard(id: string, name: string, lore = 0, counterId = LORE_COUNTER_ID): BattlefieldCardViewModel {
  return {
    id,
    name,
    scryfallId: '',
    ownerPlayerId: 1,
    slot: { row: 1, col: 0 },
    subSlot: 0,
    tapped: false,
    counters: lore > 0 ? [{ id: counterId, value: lore }] : [],
  };
}

const eldest = (lore: number, counterId?: number) => makeCard('10', 'The Eldest Reborn', lore, counterId);
const bathSong = (lore: number, counterId?: number) => makeCard('11', 'The Bath Song', lore, counterId);

/** A seat whose annotation commands are echoed back onto Tom, as the server does. */
function seat(initialAnnotation: string | undefined, initialSagas: BattlefieldCardViewModel[]) {
  let annotation = initialAnnotation;
  const setAnnotation = vi.fn((_id: number, value: string) => {
    annotation = value;
  });
  const commands = {
    counterCommands: {} as PlayerCounterCommands,
    zoneCommands: {} as PlayerZoneCommands,
    cardCommands: { setAnnotation } as unknown as PlayerCardCommands,
  };
  const props = (sagas: BattlefieldCardViewModel[]): UseEnchantressPayoffsArgs => ({
    isSelf: true,
    hydrated: true,
    isActive: true,
    activePhase: Phase.FirstMain,
    playerId: 1,
    battlefieldCards: [{ ...makeCard(TOM_ID, 'Tom Bombadil'), annotation }, ...sagas],
    cardMetaByName: META,
    ...commands,
  });
  const { rerender } = renderHook((p: UseEnchantressPayoffsArgs) => useEnchantressPayoffs(p), {
    initialProps: props(initialSagas),
  });
  return {
    /** Draws the board with these Sagas, then once more so the echoed annotation settles. */
    show(sagas: BattlefieldCardViewModel[]) {
      rerender(props(sagas));
      rerender(props(sagas));
    },
    tag: () => annotation ?? '',
    setAnnotation,
  };
}

/** Automation on, with the server's verdict on Tom still in flight. */
function verdictPending() {
  configureClientRules({ gameId: GAME_ID, automateCardEffects: true, query: () => new Promise(() => {}) });
}

function serverSays(supported: boolean) {
  act(() => recordCardSupport(GAME_ID, 'Tom Bombadil', supported));
}

afterEach(() => resetClientRules());

describe('Tom Bombadil\'s "Hexproof, indestructible" tag (autotrice-web#372)', () => {
  describe('while the client rule applies (the server does not automate Tom)', () => {
    it('drops when a Saga leaves and fewer than 4 lore counters remain', () => {
      verdictPending();
      serverSays(false);
      const s = seat(undefined, [eldest(2), bathSong(2)]);
      expect(s.tag()).toBe(TOM_PROTECTED_TAG);
      s.show([bathSong(2)]);
      expect(s.tag()).toBe('');
    });

    it('drops when the last Saga leaves', () => {
      verdictPending();
      serverSays(false);
      const s = seat(undefined, [eldest(4)]);
      expect(s.tag()).toBe(TOM_PROTECTED_TAG);
      s.show([]);
      expect(s.tag()).toBe('');
    });

    it('stays when a Saga leaves but 4 lore counters remain', () => {
      verdictPending();
      serverSays(false);
      const s = seat(undefined, [eldest(4), bathSong(2)]);
      s.show([eldest(4)]);
      expect(s.tag()).toBe(TOM_PROTECTED_TAG);
    });

    it('counts the server\'s named lore counters, and comes back at 4 again', () => {
      verdictPending();
      serverSays(false);
      const s = seat('Commander', [eldest(2, NAMED_LORE_COUNTER_ID), bathSong(2, NAMED_LORE_COUNTER_ID)]);
      expect(s.tag()).toBe(`Commander; ${TOM_PROTECTED_TAG}`);
      s.show([eldest(1, NAMED_LORE_COUNTER_ID), bathSong(2, NAMED_LORE_COUNTER_ID)]);
      expect(s.tag()).toBe('Commander');
      s.show([eldest(2, NAMED_LORE_COUNTER_ID), bathSong(2, NAMED_LORE_COUNTER_ID)]);
      expect(s.tag()).toBe(`Commander; ${TOM_PROTECTED_TAG}`);
    });
  });

  describe('when the server automates Tom', () => {
    it('never adds the tag once the server has answered', () => {
      verdictPending();
      serverSays(true);
      const s = seat(undefined, [eldest(4)]);
      s.show([eldest(4), bathSong(1)]);
      expect(s.setAnnotation).not.toHaveBeenCalled();
    });

    it('drops a tag added before the server answered, once the Sagas leave', () => {
      verdictPending();
      const s = seat(undefined, [eldest(2), bathSong(2)]);
      serverSays(true);
      s.show([bathSong(2)]);
      expect(s.tag()).toBe('');
    });

    it('drops a tag already on Tom when the page is reloaded, once the Sagas leave', () => {
      verdictPending();
      serverSays(true);
      const s = seat(`Commander; ${TOM_PROTECTED_TAG}`, [eldest(4)]);
      s.show([]);
      expect(s.tag()).toBe('Commander');
    });
  });
});
