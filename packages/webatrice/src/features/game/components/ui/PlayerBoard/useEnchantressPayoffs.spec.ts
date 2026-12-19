import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type {
  BattlefieldCardViewModel,
  PlayerCardCommands,
  PlayerTargetCommands,
} from './playerBoard.types';
import { useEnchantressPayoffs, type UseEnchantressPayoffsArgs } from './useEnchantressPayoffs';
import type { SeatCardMeta } from './useSeatCardMetadata';

function makeCard(id: string, name: string): BattlefieldCardViewModel {
  return {
    id,
    name,
    scryfallId: '',
    ownerPlayerId: 1,
    slot: { row: 1, col: 0 },
    subSlot: 0,
    tapped: false,
    counters: [],
  };
}

describe('useEnchantressPayoffs', () => {
  const cardMetaByName = new Map<string, SeatCardMeta>([
    ['Forest', { typeLine: 'Basic Land — Forest', cmc: 0 }],
  ]);

  function makeCommands() {
    return {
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
