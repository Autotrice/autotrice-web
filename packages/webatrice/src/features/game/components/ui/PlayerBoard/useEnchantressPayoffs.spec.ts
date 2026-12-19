import { act, renderHook } from '@testing-library/react';
import { ZoneName } from '@cockatrice/sockatrice';
import { describe, expect, it, vi } from 'vitest';

import { LORE_COUNTER_ID } from '../SeatCard/sagaRules';
import type {
  BattlefieldCardViewModel,
  PlayerCardCommands,
  PlayerCounterCommands,
  PlayerTargetCommands,
  PlayerZoneCommands,
} from './playerBoard.types';
import { useEnchantressPayoffs, type UseEnchantressPayoffsArgs } from './useEnchantressPayoffs';
import type { SeatCardMeta } from './useSeatCardMetadata';

function makeCard(id: string, name: string, lore = 0, pt?: string): BattlefieldCardViewModel {
  return {
    id,
    name,
    scryfallId: '',
    ownerPlayerId: 1,
    slot: { row: 1, col: 0 },
    subSlot: 0,
    tapped: false,
    counters: lore > 0 ? [{ id: LORE_COUNTER_ID, value: lore }] : [],
    ...(pt ? { pt } : {}),
  };
}

describe('useEnchantressPayoffs', () => {
  const cardMetaByName = new Map<string, SeatCardMeta>([
    ['Narci, Fable Singer', { typeLine: 'Legendary Creature — Human Bard', cmc: 4, pt: '3/3' }],
    ['Eivor, Wolf-Kissed', { typeLine: 'Legendary Creature — Human Assassin Warrior', cmc: 6, pt: '7/6' }],
    ['The Eldest Reborn', { typeLine: 'Enchantment — Saga', cmc: 5, text: 'I — A.\nII — B.\nIII — C.' }],
    ['Sol Ring', { typeLine: 'Artifact', cmc: 1 }],
    ['Forest', { typeLine: 'Basic Land — Forest', cmc: 0 }],
  ]);

  function makeCommands() {
    return {
      counterCommands: {
        increment: vi.fn(),
        set: vi.fn(),
        setCardCounters: vi.fn(),
        flipCoin: vi.fn(),
      } as unknown as PlayerCounterCommands,
      zoneCommands: {
        move: vi.fn(),
        moveCards: vi.fn(),
        draw: vi.fn(),
      } as unknown as PlayerZoneCommands,
      cardCommands: {
        setPT: vi.fn(),
        setAnnotation: vi.fn(),
      } as unknown as PlayerCardCommands,
      targetCommands: {
        attach: vi.fn(),
        unattach: vi.fn(),
      } as unknown as PlayerTargetCommands,
    };
  }

  it('offers Narci\'s drain on a final chapter and her draw when an enchantment is sacrificed', () => {
    const cmds = makeCommands();
    const onSay = vi.fn();
    const narci = makeCard('5', 'Narci, Fable Singer');
    const baseProps: UseEnchantressPayoffsArgs = {
      isSelf: true,
      hydrated: true,
      playerId: 1,
      battlefieldCards: [narci, makeCard('10', 'The Eldest Reborn', 2)],
      lifeCounter: { id: 0, value: 40 },
      cardMetaByName,
      onSay,
      ...cmds,
    };
    const { result, rerender } = renderHook(
      (props: UseEnchantressPayoffsArgs) => useEnchantressPayoffs(props),
      { initialProps: baseProps },
    );

    rerender({ ...baseProps, battlefieldCards: [narci, makeCard('10', 'The Eldest Reborn', 3)] });
    expect(result.current.activePrompt).toEqual({
      kind: 'narci_final_chapter', sagaName: 'The Eldest Reborn', sagaManaValue: 5,
    });
    act(() => {
      if (result.current.activePrompt?.kind === 'narci_final_chapter') {
        result.current.resolveNarciFinalChapter(result.current.activePrompt);
      }
    });
    expect(cmds.counterCommands.increment).toHaveBeenCalledWith(0, 5);
    expect(result.current.activePrompt).toBeNull();

    rerender({
      ...baseProps,
      battlefieldCards: [narci],
      graveyardCards: [{ id: '10', name: 'The Eldest Reborn', scryfallId: '' }],
    });
    expect(result.current.activePrompt).toEqual({ kind: 'narci_sacrifice', sacrificedName: 'The Eldest Reborn' });
    act(() => result.current.resolveNarciSacrifice());
    expect(cmds.zoneCommands.draw).toHaveBeenCalledWith(1);
  });

  it('offers nothing on a final chapter without Narci', () => {
    const cmds = makeCommands();
    const baseProps: UseEnchantressPayoffsArgs = {
      isSelf: true,
      hydrated: true,
      playerId: 1,
      battlefieldCards: [makeCard('1', 'Tom Bombadil'), makeCard('10', 'The Eldest Reborn', 2)],
      cardMetaByName,
      ...cmds,
    };
    const { result, rerender } = renderHook(
      (props: UseEnchantressPayoffsArgs) => useEnchantressPayoffs(props),
      { initialProps: baseProps },
    );
    rerender({ ...baseProps, battlefieldCards: [makeCard('1', 'Tom Bombadil'), makeCard('10', 'The Eldest Reborn', 3)] });
    expect(result.current.activePrompt).toBeNull();
  });

  it('mills for Eivor and puts the picked Saga and land onto the battlefield', () => {
    const cmds = makeCommands();
    const eivor = makeCard('7', 'Eivor, Wolf-Kissed', 0, '7/6');
    const props: UseEnchantressPayoffsArgs = {
      isSelf: true,
      hydrated: true,
      playerId: 1,
      battlefieldCards: [eivor],
      graveyardCards: [{ id: '301', name: 'Sol Ring', scryfallId: '' }],
      deckCount: 30,
      cardMetaByName,
      ...cmds,
    };
    const { result } = renderHook(() => useEnchantressPayoffs(props));

    act(() => result.current.activateEnchantressAbility(eivor, 'eivor_combat_damage'));
    expect(result.current.activePrompt).toEqual({ kind: 'eivor_damage', sourceCardId: '7', defaultDamage: 7 });
    act(() => result.current.startEivorMill(3));
    expect(cmds.zoneCommands.moveCards).toHaveBeenCalledWith(ZoneName.DECK, [2, 1, 0], { zone: ZoneName.GRAVE });
    expect(result.current.activePrompt).toEqual({ kind: 'eivor_pick', excludeIds: ['301'] });
    act(() => result.current.confirmEivorPick('302', '303'));
    expect(cmds.zoneCommands.moveCards).toHaveBeenCalledWith(ZoneName.GRAVE, [302], { zone: ZoneName.TABLE, index: 'end', row: 1 });
    expect(cmds.zoneCommands.moveCards).toHaveBeenCalledWith(ZoneName.GRAVE, [303], { zone: ZoneName.TABLE, index: 'end', row: 2 });
    expect(result.current.activePrompt).toBeNull();
  });

  it('prompts Utopia Sprawl Forest attachment and color choice on ETB', () => {
    const cmds = makeCommands();
    const onSay = vi.fn();
    const forest = makeCard('10', 'Forest');
    const sprawl = makeCard('11', 'Utopia Sprawl');
    const extendedMeta = new Map(cardMetaByName);
    extendedMeta.set('Utopia Sprawl', { typeLine: 'Enchantment — Aura', cmc: 1 });

    const baseProps: UseEnchantressPayoffsArgs = {
      isSelf: true,
      hydrated: true,
      playerId: 1,
      battlefieldCards: [forest],
      cardMetaByName: extendedMeta,
      ...cmds,
      onSay,
    };

    const { result, rerender } = renderHook(
      (props: UseEnchantressPayoffsArgs) => useEnchantressPayoffs(props),
      { initialProps: baseProps },
    );

    rerender({
      ...baseProps,
      battlefieldCards: [forest, sprawl],
    });
    expect(result.current.activePrompt).toEqual({ kind: 'utopia_sprawl_setup', sourceCardId: '11' });

    act(() => result.current.confirmUtopiaSprawl('11', '10', 'U'));
    expect(cmds.targetCommands.attach).toHaveBeenCalledWith(11, { playerId: 1, cardId: 10 });
    expect(cmds.cardCommands.setAnnotation).toHaveBeenCalledWith(11, 'Blue');
    expect(onSay).toHaveBeenCalledWith('Utopia Sprawl: Enchanted Forest — chosen color: Blue.');
    expect(result.current.activePrompt).toBeNull();
  });

  it('drops the client Utopia Sprawl prompt while the server prompt for the same card is open', () => {
    const cmds = makeCommands();
    const forest = makeCard('10', 'Forest');
    const sprawl = makeCard('11', 'Utopia Sprawl');
    const extendedMeta = new Map(cardMetaByName);
    extendedMeta.set('Utopia Sprawl', { typeLine: 'Enchantment — Aura', cmc: 1 });
    const baseProps: UseEnchantressPayoffsArgs = {
      isSelf: true,
      hydrated: true,
      playerId: 1,
      battlefieldCards: [forest],
      cardMetaByName: extendedMeta,
      ...cmds,
    };
    const { result, rerender } = renderHook(
      (props: UseEnchantressPayoffsArgs) => useEnchantressPayoffs(props),
      { initialProps: baseProps },
    );

    rerender({ ...baseProps, battlefieldCards: [forest, sprawl], serverPromptCardName: 'Utopia Sprawl' });
    expect(result.current.activePrompt).toBeNull();

    // The server prompt closing does not bring the client prompt back.
    rerender({ ...baseProps, battlefieldCards: [forest, sprawl], serverPromptCardName: null });
    expect(result.current.activePrompt).toBeNull();
  });

  it('keeps the client prompt when the server prompt is for another card', () => {
    const cmds = makeCommands();
    const forest = makeCard('10', 'Forest');
    const sprawl = makeCard('11', 'Utopia Sprawl');
    const extendedMeta = new Map(cardMetaByName);
    extendedMeta.set('Utopia Sprawl', { typeLine: 'Enchantment — Aura', cmc: 1 });
    const baseProps: UseEnchantressPayoffsArgs = {
      isSelf: true,
      hydrated: true,
      playerId: 1,
      battlefieldCards: [forest],
      cardMetaByName: extendedMeta,
      serverPromptCardName: 'Some Other Card',
      ...cmds,
    };
    const { result, rerender } = renderHook(
      (props: UseEnchantressPayoffsArgs) => useEnchantressPayoffs(props),
      { initialProps: baseProps },
    );
    rerender({ ...baseProps, battlefieldCards: [forest, sprawl] });
    expect(result.current.activePrompt).toEqual({ kind: 'utopia_sprawl_setup', sourceCardId: '11' });
  });
});
