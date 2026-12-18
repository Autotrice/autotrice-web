import { act, renderHook } from '@testing-library/react';
import { Phase } from '@cockatrice/datatrice';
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
    ['Tom Bombadil', { typeLine: 'Legendary Creature — God Bard', cmc: 5, pt: '4/4' }],
    ['Eidolon of Blossoms', { typeLine: 'Enchantment Creature — Spirit', cmc: 4, pt: '2/2' }],
    ['Entity Tracker', { typeLine: 'Creature — Human Scout', cmc: 3, pt: '2/3' }],
    ['Setessan Champion', { typeLine: 'Creature — Human Warrior', cmc: 3, pt: '1/3' }],
    ['Historian\'s Boon', { typeLine: 'Enchantment', cmc: 4 }],
    ['Narci, Fable Singer', { typeLine: 'Legendary Creature — Human Bard', cmc: 4, pt: '3/3' }],
    ['Smothering Tithe', { typeLine: 'Enchantment', cmc: 4 }],
    ['Eivor, Wolf-Kissed', { typeLine: 'Legendary Creature — Human Assassin Warrior', cmc: 6, pt: '7/6' }],
    ['Terra, Magical Adept', { typeLine: 'Legendary Creature — Human Wizard Warrior', cmc: 3, pt: '4/2' }],
    ['The Eldest Reborn', { typeLine: 'Enchantment — Saga', cmc: 5, text: 'I — A.\nII — B.\nIII — C.' }],
    ['The Bath Song', { typeLine: 'Enchantment — Saga', cmc: 4, text: 'I — A.\nII — B.\nIII — C.' }],
    ['Sol Ring', { typeLine: 'Artifact', cmc: 1 }],
    ['Forest', { typeLine: 'Basic Land — Forest', cmc: 0 }],
    ['Replenish', { typeLine: 'Sorcery', cmc: 4 }],
    ['Resurgent Belief', { typeLine: 'Sorcery', cmc: 0 }],
    ['Dance of the Manse', { typeLine: 'Sorcery', cmc: 2 }],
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
        shuffleLibrary: vi.fn(),
        reveal: vi.fn(),
        dumpLibrary: vi.fn(),
        clearLibraryDump: vi.fn(),
      } as unknown as PlayerZoneCommands,
      cardCommands: {
        setPT: vi.fn(),
        setAnnotation: vi.fn(),
        createToken: vi.fn(),
      } as unknown as PlayerCardCommands,
      targetCommands: {
        attach: vi.fn(),
        unattach: vi.fn(),
      } as unknown as PlayerTargetCommands,
    };
  }

  it('bundles Enchantment ETBs, triggers Saga final payoffs (Narci + Boon + Tom Bombadil cascade), and Narci sacrifice', () => {
    const cmds = makeCommands();
    const onSay = vi.fn();
    const baseProps: UseEnchantressPayoffsArgs = {
      isSelf: true,
      hydrated: true,
      isActive: true,
      activePhase: Phase.FirstMain,
      playerId: 1,
      battlefieldCards: [
        makeCard('1', 'Tom Bombadil'),
        makeCard('2', 'Eidolon of Blossoms'),
        makeCard('3', 'Setessan Champion', 0, '1/3'),
        makeCard('4', 'Historian\'s Boon'),
        makeCard('5', 'Narci, Fable Singer'),
        makeCard('10', 'The Eldest Reborn', 2),
      ],
      revealedLibraryCards: [
        { id: '0', name: 'Forest', scryfallId: '' },
        { id: '1', name: 'Sol Ring', scryfallId: '' },
        { id: '2', name: 'The Bath Song', scryfallId: '' },
      ],
      deckCount: 30,
      lifeCounter: { id: 0, value: 40 },
      cardMetaByName,
      onSay,
      ...cmds,
    };

    const { result, rerender } = renderHook(
      (props: UseEnchantressPayoffsArgs) => useEnchantressPayoffs(props),
      { initialProps: baseProps },
    );

    // Enchantment ETB payoffs (Eidolon, Setessan Champion, Boon) are the server's trigger offers now: no client prompt.
    rerender({
      ...baseProps,
      battlefieldCards: [...baseProps.battlefieldCards, makeCard('20', 'Smothering Tithe')],
    });
    expect(result.current.activePrompt).toBeNull();

    // 2. The Eldest Reborn reaches chapter III -> triggers Narci (5 life drain) + Boon (4/4 Angel) + Tom cascade
    rerender({
      ...baseProps,
      battlefieldCards: [
        ...baseProps.battlefieldCards.slice(0, 5),
        makeCard('10', 'The Eldest Reborn', 3),
      ],
    });
    expect(result.current.activePrompt).toMatchObject({
      kind: 'saga_final_payoffs',
      sagaManaValue: 5,
      hasTomBombadil: true,
      hasNarci: true,
      hasHistoriansBoon: true,
    });
    act(() => {
      if (result.current.activePrompt?.kind === 'saga_final_payoffs') {
        result.current.resolveSagaFinalPayoffs(result.current.activePrompt);
      }
    });
    expect(cmds.counterCommands.increment).toHaveBeenCalledWith(0, 5);
    expect(cmds.cardCommands.createToken).toHaveBeenCalledWith(expect.objectContaining({ name: 'Angel', pt: '4/4' }));
    expect(cmds.zoneCommands.dumpLibrary).toHaveBeenCalled();
    expect(result.current.activePrompt).toMatchObject({ kind: 'tom_bombadil_cascade', libraryDumped: true });

    // Execute Tom Bombadil cascade -> reveals top 3, puts index 2 (The Bath Song) onto table, shuffles 1,0 to bottom
    act(() => result.current.executeTomCascade());
    expect(cmds.zoneCommands.reveal).toHaveBeenCalledWith(ZoneName.DECK, 'all', { top: 3 });
    expect(cmds.zoneCommands.moveCards).toHaveBeenCalledWith(ZoneName.DECK, [2], {
      zone: ZoneName.TABLE,
      index: 'end',
      row: 1,
    });
    expect(cmds.zoneCommands.moveCards).toHaveBeenCalledWith(ZoneName.DECK, [1, 0], {
      zone: ZoneName.DECK,
      reversed: true,
      shuffleMoved: true,
    });
  });

  it('handles Terra ETB + Trance, Eivor mill, Replenish, Resurgent Belief Suspend 2, and Dance of the Manse X>=6', () => {
    const cmds = makeCommands();
    const baseProps: UseEnchantressPayoffsArgs = {
      isSelf: true,
      hydrated: true,
      isActive: true,
      activePhase: Phase.FirstMain,
      playerId: 1,
      battlefieldCards: [makeCard('7', 'Eivor, Wolf-Kissed', 0, '7/6')],
      graveyardCards: [
        { id: '301', name: 'Sol Ring', scryfallId: '' },
        { id: '302', name: 'The Eldest Reborn', scryfallId: '' },
      ],
      deckCount: 30,
      cardMetaByName,
      ...cmds,
    };

    const { result, rerender } = renderHook(
      (props: UseEnchantressPayoffsArgs) => useEnchantressPayoffs(props),
      { initialProps: baseProps },
    );

    // 1. Terra enters -> offers Mill 5 -> returns milled enchantment to hand
    rerender({
      ...baseProps,
      battlefieldCards: [...baseProps.battlefieldCards, makeCard('8', 'Terra, Magical Adept')],
    });
    expect(result.current.activePrompt).toMatchObject({ kind: 'terra_etb' });
    act(() => result.current.startTerraMill());
    expect(cmds.zoneCommands.moveCards).toHaveBeenCalledWith(ZoneName.DECK, [4, 3, 2, 1, 0], { zone: ZoneName.GRAVE });
    act(() => result.current.confirmTerraPick('302'));
    expect(cmds.zoneCommands.moveCards).toHaveBeenCalledWith(ZoneName.GRAVE, [302], { zone: ZoneName.HAND, index: 'end' });

    // Trance -> transforms Terra into Esper Terra
    act(() => result.current.activateEnchantressAbility(makeCard('8', 'Terra, Magical Adept'), 'terra_trance'));
    expect(cmds.cardCommands.createToken).toHaveBeenCalledWith(expect.objectContaining({
      name: 'Esper Terra',
      pt: '6/6',
      targetCardId: 8,
      targetMode: 'transform_into',
    }));

    // 2. Dance of the Manse (X=6) -> animates returned cards as 4/4 creatures
    rerender({
      ...baseProps,
      stackCards: [{ id: '90', name: 'Dance of the Manse', scryfallId: '' }],
    });
    expect(result.current.activePrompt).toMatchObject({ kind: 'dance_of_the_manse', stackCardId: '90' });
    act(() => result.current.confirmDanceOfTheManse('90', 6, ['301', '302']));
    expect(cmds.zoneCommands.moveCards).toHaveBeenCalledWith(
      ZoneName.GRAVE,
      [{ id: 301, pt: '4/4' }, { id: 302, pt: '4/4' }],
      { zone: ZoneName.TABLE, index: 'end', row: 0 },
    );
    expect(cmds.zoneCommands.moveCards).toHaveBeenCalledWith(ZoneName.STACK, [90], { zone: ZoneName.GRAVE });

    // 3. Resurgent Belief suspended in Exile -> 2 upkeeps -> casts from Exile
    rerender({
      ...baseProps,
      activePhase: Phase.FirstMain,
      exileCards: [{ id: '95', name: 'Resurgent Belief', scryfallId: '' }],
    });
    expect(result.current.suspendedResurgent).toEqual({ cardId: '95', timeCounters: 2 });

    rerender({
      ...baseProps,
      activePhase: Phase.Upkeep,
      exileCards: [{ id: '95', name: 'Resurgent Belief', scryfallId: '' }],
    });
    expect(result.current.suspendedResurgent).toEqual({ cardId: '95', timeCounters: 1 });

    rerender({
      ...baseProps,
      activePhase: Phase.Draw,
      exileCards: [{ id: '95', name: 'Resurgent Belief', scryfallId: '' }],
    });
    rerender({
      ...baseProps,
      activePhase: Phase.Upkeep,
      exileCards: [{ id: '95', name: 'Resurgent Belief', scryfallId: '' }],
    });
    expect(result.current.activePrompt).toMatchObject({ kind: 'resurgent_suspend_cast', exileCardId: '95' });
    act(() => result.current.castSuspendedResurgent('95'));
    expect(cmds.zoneCommands.moveCards).toHaveBeenCalledWith(ZoneName.EXILE, [95], { zone: ZoneName.STACK, index: 'end' });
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
      isActive: true,
      activePhase: Phase.FirstMain,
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
      isActive: true,
      activePhase: Phase.FirstMain,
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
      isActive: true,
      activePhase: Phase.FirstMain,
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

  it('offers Terra Trance confirmation when tapping Terra, Magical Adept', () => {
    const cmds = makeCommands();
    const terra = makeCard('8', 'Terra, Magical Adept');
    const props: UseEnchantressPayoffsArgs = {
      isSelf: true,
      hydrated: true,
      isActive: true,
      activePhase: Phase.FirstMain,
      playerId: 1,
      battlefieldCards: [terra],
      cardMetaByName,
      ...cmds,
    };

    const { result } = renderHook(() => useEnchantressPayoffs(props));

    act(() => result.current.onTapCards([terra]));
    act(() => result.current.onTapCards([terra]));
    expect(result.current.activePrompt).toEqual({ kind: 'terra_trance', sourceCardId: '8' });

    act(() => result.current.confirmTerraTrance('8'));
    expect(cmds.cardCommands.createToken).toHaveBeenCalledWith(expect.objectContaining({
      name: 'Esper Terra',
      pt: '6/6',
      targetCardId: 8,
      targetMode: 'transform_into',
    }));
    expect(result.current.activePrompt).toBeNull();
  });
});
