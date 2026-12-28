import type { TFunction } from 'i18next';
import { describe, expect, it, vi } from 'vitest';
import { ZoneName } from '@autotrice/sockatrice';

import type { BattlefieldCardViewModel } from '../../PlayerBoard/playerBoard.types';
import type { RadialCardRef } from '../activation/radialSources';
import { asRadialStep } from '../radialPaging';
import type { RadialOffer, RadialOption } from '../radialMenu.types';
import { createManaRadialSource, UNDO_MANA_OPTION_ID, type ManaRadialSourceArgs } from './manaRadialSource';

const t = ((key: string, values?: Record<string, unknown>) => (values ? `${key}${JSON.stringify(values)}` : key)) as unknown as TFunction;

// Tapped: the server just tapped them for mana.
const card = (id: string, name: string, tapped = true): BattlefieldCardViewModel =>
  ({ id, name, scryfallId: '', slot: { row: 2, col: 0 }, subSlot: 0, tapped });
const forest = card('4', 'Forest');
const ring = card('5', 'Sol Ring');
const plains = card('6', 'Plains', false);
const board = [forest, ring, plains];
const ref = (cardId: number): RadialCardRef => ({ playerId: 1, zone: ZoneName.TABLE, cardId });
/** The options of an offer, whether it is a plain list or a step. */
const optionsOf = (offer: RadialOffer | null) => (offer ? asRadialStep(offer).options : null);
const orbs: RadialOption[] = [
  { id: 'G', label: 'Add G', icon: 'G' },
  { id: 'C', label: 'Add C', icon: 'C' },
];

function setup(extra: Partial<ManaRadialSourceArgs> = {}) {
  const undoServerMana = vi.fn();
  const provider = vi.fn((c: BattlefieldCardViewModel) => (c.id === '4' ? orbs : null));
  const step = vi.fn((c: BattlefieldCardViewModel) => (c.id === '4' ? { options: orbs, caption: 'pick' } : null));
  const landOnCommit = vi.fn();
  const source = createManaRadialSource({
    cardFor: (r) => board.find((c) => Number(c.id) === r.cardId),
    landRadialMana: { provider, step, sole: () => null, onCommit: landOnCommit },
    lastServerMana: { cardId: '5', cardName: 'Sol Ring' },
    undoServerMana,
    canUndo: true,
    t,
    ...extra,
  });
  return { source, undoServerMana, provider, landOnCommit };
}

describe('createManaRadialSource', () => {
  it('offers Undo as a chip on the card whose mana can be undone, with the pill\'s wording', () => {
    const { source } = setup();
    expect(optionsOf(source.options(ref(5)))).toEqual([
      expect.objectContaining({ id: UNDO_MANA_OPTION_ID, chip: true, label: 'PlayerBoard.undoMana{"card":"Sol Ring"}' }),
    ]);
  });

  it('offers nothing on other cards (each card undoes only its own mana)', () => {
    const { source } = setup();
    expect(source.options(ref(4))).toEqual({ options: orbs, caption: 'pick' });
    expect(source.options(ref(99))).toBeNull();
  });

  it('offers no Undo when the server holds none, or the seat cannot act', () => {
    expect(setup({ lastServerMana: null }).source.options(ref(5))).toBeNull();
    expect(setup({ canUndo: false }).source.options(ref(5))).toBeNull();
  });

  it('shows colour orbs and Undo together on one card', () => {
    const { source } = setup({ lastServerMana: { cardId: '4', cardName: 'Forest' } });
    const options = optionsOf(source.options(ref(4)));
    expect(options?.map((o) => o.id)).toEqual(['G', 'C', UNDO_MANA_OPTION_ID]);
    expect(options?.filter((o) => o.chip).map((o) => o.id)).toEqual([UNDO_MANA_OPTION_ID]);
  });

  it('commits Undo with the same undo command the pill runs, and colours to the land commit', () => {
    const { source, undoServerMana, landOnCommit } = setup({ lastServerMana: { cardId: '4', cardName: 'Forest' } });
    const [green, , undo] = optionsOf(source.options(ref(4)))!;
    source.onCommit(ref(4), undo);
    expect(undoServerMana).toHaveBeenCalledTimes(1);
    expect(landOnCommit).not.toHaveBeenCalled();
    source.onCommit(ref(4), green);
    expect(landOnCommit).toHaveBeenCalledWith(forest, green);
    expect(undoServerMana).toHaveBeenCalledTimes(1);
  });

  it('keeps Undo on a source that never tapped (Ashnod\'s Altar), as long as the server holds the record', () => {
    // The hook drops the record when a tapped card untaps, so a record on an untapped card is a source that does not tap.
    const { source } = setup({ lastServerMana: { cardId: '6', cardName: 'Ashnod\'s Altar' } });
    expect(optionsOf(source.options(ref(6)))?.map((o) => o.id)).toEqual([UNDO_MANA_OPTION_ID]);
  });

  it('keeps Undo out of the way of a tap request only while its card is untapped', () => {
    const { source } = setup({ lastServerMana: { cardId: '6', cardName: 'Plains' } });
    const undo: RadialOption = { id: UNDO_MANA_OPTION_ID, label: '', icon: null };
    expect(source.asideFromTap?.(ref(6), undo)).toBe(true);
    expect(source.asideFromTap?.(ref(5), undo)).toBe(false);
    expect(source.asideFromTap?.(ref(6), orbs[0])).toBe(false);
  });

  it('keeps the first step\'s caption next to the Undo chip, and hands back the next step a pick asks', () => {
    const next = { options: [{ id: 'x', label: 'X', icon: null }] };
    const { source, landOnCommit } = setup({ lastServerMana: { cardId: '4', cardName: 'Forest' } });
    expect(source.options(ref(4))).toMatchObject({ caption: 'pick' });
    landOnCommit.mockReturnValueOnce(next);
    expect(source.onCommit(ref(4), orbs[0])).toBe(next);
  });

  it('marks only the undo option as confirm-only', () => {
    const { source } = setup();
    expect(source.confirmOption?.({ id: UNDO_MANA_OPTION_ID, label: '', icon: null })).toBe(true);
    expect(source.confirmOption?.(orbs[0])).toBe(false);
  });
});
