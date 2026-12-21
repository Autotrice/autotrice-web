import { renderHook } from '@testing-library/react';
import type { CardAbility } from '@autotrice/sockatrice';
import { ZoneName } from '@autotrice/sockatrice';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { BattlefieldCardViewModel } from '../../PlayerBoard/playerBoard.types';
import type { RadialSource } from '../activation/radialSources';
import type { AbilityRadialOption } from './abilityRadialOptions';

const h = vi.hoisted(() => ({
  source: null as unknown,
  query: vi.fn(),
  activateAbility: vi.fn(),
  openPrompt: vi.fn(),
  game: { info: { automateCardEffects: true, rulesCapabilities: undefined as unknown } } as unknown,
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, values?: Record<string, string>) => (values ? `${key}|${Object.values(values).join('|')}` : key),
  }),
}));
vi.mock('@app/store', () => ({ useAppSelector: (select: (state: unknown) => unknown) => select({}) }));
vi.mock('@app/components', () => ({ usePushToast: () => vi.fn() }));
vi.mock('@autotrice/data', () => ({ games: { Selectors: { getGame: () => h.game } } }));
vi.mock('../../../CardPreviewPane/CardSupportBadge', () => ({ supportsCardSupportQuery: () => true }));
vi.mock('../../GameBoardCell/useCardSupportCommands', () => ({ useCardSupportQuery: () => h.query }));
vi.mock('../../GameBoardCell/useActivateAbilityCommands', () => ({
  useActivateAbilityCommands: () => ({ activateAbility: h.activateAbility }),
}));
vi.mock('../../GameDialogsContext', () => ({ useGameDialogsContext: () => ({ openPrompt: h.openPrompt }) }));
vi.mock('../../GameIdContext', () => ({ useGameId: () => 7 }));
vi.mock('../../GameReadOnlyContext', () => ({ useGameReadOnly: () => false }));
vi.mock('../activation/RadialGestureContext', () => ({
  useRegisterRadialSource: (source: unknown) => {
    h.source = source;
  },
}));
vi.mock('../../../../hooks/dialogs/seatPrompts', () => ({ xCostPrompt: (_t: unknown, args: unknown) => ({ xPrompt: args }) }));

import { useAbilityRadialSource } from './useAbilityRadialSource';

const ability = (over: Partial<CardAbility>): CardAbility => ({
  index: 0, text: 'Draw a card.', cost: '2 T', isManaAbility: false, isCycling: false, zone: 'table', abilityKey: '',
  automated: true, reason: '', ...over,
});
const card = (id: string, extra: Partial<BattlefieldCardViewModel> = {}): BattlefieldCardViewModel =>
  ({ id, name: `Card ${id}`, scryfallId: '', slot: { row: 0, col: 0 }, subSlot: 0, tapped: false, ...extra });
const ref = (cardId: number, playerId = 1) => ({ playerId, zone: ZoneName.TABLE, cardId });

function setup(enabled = true) {
  renderHook(() => useAbilityRadialSource({
    playerId: 1,
    enabled,
    battlefield: [card('5'), card('6', { faceDown: true }), card('7', { ownerPlayerId: 2 })],
  }));
  return h.source as RadialSource | null;
}

beforeEach(() => {
  vi.clearAllMocks();
  h.source = null;
});

describe('useAbilityRadialSource', () => {
  it('offers nothing when the player may not act', () => {
    expect(setup(false)).toBeNull();
  });

  it('applies to own face-up permanents only, without asking the server', () => {
    const deferred = setup()!.deferred!;
    expect(deferred.applies(ref(5))).toBe(true);
    expect(deferred.applies(ref(6))).toBe(false);
    expect(deferred.applies(ref(7))).toBe(false);
    expect(deferred.applies(ref(5, 2))).toBe(false);
    expect(deferred.applies({ playerId: 1, zone: ZoneName.HAND, cardId: 5 })).toBe(false);
    expect(h.query).not.toHaveBeenCalled();
  });

  it('loads one text chip per non-mana ability, disabled with the reason when not automated', async () => {
    h.query.mockResolvedValue({ abilities: [
      ability({ index: 0 }),
      ability({ index: 1, isManaAbility: true }),
      ability({ index: 2, isCycling: true }),
      ability({ index: 3, zone: 'hand' }),
      ability({ index: 4, automated: false, reason: 'Too complex' }),
    ], faceNames: [] });
    const offer = await setup()!.deferred!.load(ref(5));
    expect(h.query).toHaveBeenCalledExactlyOnceWith(7, { cardName: 'Card 5', cardId: 5 });
    const options = offer as AbilityRadialOption[];
    expect(options.map((o) => o.ability.index)).toEqual([0, 4]);
    expect(options.every((o) => o.chip)).toBe(true);
    expect(options[0].label).toContain('Draw a card.');
    expect(options[0].disabled).toBeUndefined();
    expect(options[1]).toMatchObject({ disabled: true, disabledReason: 'Too complex' });
  });

  it('has nothing for a card with no abilities', async () => {
    h.query.mockResolvedValue({ abilities: [], faceNames: [] });
    expect(await setup()!.deferred!.load(ref(5))).toBeNull();
  });

  it('commits with the same activateAbility command as the context menu', async () => {
    h.query.mockResolvedValue({ abilities: [
      ability({ index: 0, cost: 'T' }),
      ability({ index: 1, cost: '2 G', abilityKey: 'k' }),
      ability({ index: 2, cost: 'X T' }),
    ], faceNames: [] });
    const deferred = setup()!.deferred!;
    const [tap, paid, withX] = (await deferred.load(ref(5))) as AbilityRadialOption[];
    deferred.onCommit(ref(5), tap);
    expect(h.activateAbility.mock.calls[0][0]).toEqual({ cardId: 5, abilityIndex: 0 });
    deferred.onCommit(ref(5), paid);
    expect(h.activateAbility.mock.calls[1][0]).toEqual({ cardId: 5, abilityIndex: 1, abilityKey: 'k', payCost: true });
    // An X in the cost goes through the existing X prompt, and nothing is sent until it is answered.
    deferred.onCommit(ref(5), withX);
    expect(h.activateAbility).toHaveBeenCalledTimes(2);
    const prompt = h.openPrompt.mock.calls[0][0] as { xPrompt: { onSubmit: (x: number) => void } };
    prompt.xPrompt.onSubmit(3);
    expect(h.activateAbility.mock.calls[2][0]).toEqual({ cardId: 5, abilityIndex: 2, payCost: true, x: 3 });
  });
});
