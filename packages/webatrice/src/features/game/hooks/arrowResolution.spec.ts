import { ZoneName, type ZoneNameValue } from '@autotrice/sockatrice';
import { ArrowColor } from '@app/types';

import type { ArrowTarget, PlayerTargetCommands } from '../components/ui/PlayerBoard/playerBoard.types';
import { arrowColorForModifiers, planArrow, planAttach, planDragGesture, sendArrowPlan, type ArrowSource } from './arrowResolution';

const TABLE_CARD: ArrowSource = { playerId: 1, zone: ZoneName.TABLE, cardId: 10 };
const HAND_CARD: ArrowSource = { playerId: 1, zone: ZoneName.HAND, cardId: 30 };
const card = (playerId: number, zone: ZoneNameValue, cardId: number): ArrowTarget => ({ kind: 'card', playerId, zone, cardId });
const player = (playerId: number): ArrowTarget => ({ kind: 'player', playerId });

describe('planArrow', () => {
  it.each([
    ['a battlefield card to a card', TABLE_CARD, card(2, ZoneName.STACK, 21), 'arrow'],
    ['a battlefield card to a player', TABLE_CARD, player(2), 'arrow'],
    ['the source card onto itself', TABLE_CARD, card(1, ZoneName.TABLE, 10), 'none'],
    ['the same id in another zone', TABLE_CARD, card(1, ZoneName.GRAVE, 10), 'arrow'],
    ['a local hand card to a battlefield card', HAND_CARD, card(2, ZoneName.TABLE, 20), 'playThenArrow'],
    ['a local hand card to a player', HAND_CARD, player(2), 'playThenArrow'],
    ['a local hand card to another hand card', HAND_CARD, card(1, ZoneName.HAND, 31), 'arrow'],
    ['another player\'s hand card', { ...HAND_CARD, playerId: 2 }, card(1, ZoneName.TABLE, 10), 'arrow'],
  ])('%s: %s', (_, source, target, kind) => {
    expect(planArrow(source, target, 1).kind).toBe(kind);
  });

  it('keeps the source and target it was given', () => {
    expect(planArrow(TABLE_CARD, player(2), 1)).toEqual({ kind: 'arrow', source: TABLE_CARD, target: player(2) });
  });
});

describe('planAttach', () => {
  it('attaches every source to a card, and cancels on a source or a player', () => {
    expect(planAttach(1, [10, 11], card(1, ZoneName.TABLE, 12))).toEqual({
      kind: 'attach', sourcePlayerId: 1, sourceCardIds: [10, 11], target: { playerId: 1, cardId: 12 },
    });
    expect(planAttach(1, [10, 11], card(1, ZoneName.TABLE, 11)).kind).toBe('none');
    expect(planAttach(1, [10, 11], card(2, ZoneName.TABLE, 11)).kind).toBe('attach');
    expect(planAttach(1, [10], player(2)).kind).toBe('none');
  });

  it('cancels on a card that is attached itself (desktop ArrowAttachItem::attachCards)', () => {
    expect(planAttach(1, [10], { kind: 'card', playerId: 2, zone: ZoneName.TABLE, cardId: 12, attached: true }).kind).toBe('none');
    expect(planAttach(1, [10], { kind: 'card', playerId: 2, zone: ZoneName.TABLE, cardId: 12, attached: false }).kind).toBe('attach');
  });

  it('cancels on a card outside the battlefield', () => {
    expect(planAttach(1, [10], card(2, ZoneName.STACK, 21)).kind).toBe('none');
    expect(planAttach(1, [10], card(1, ZoneName.GRAVE, 12)).kind).toBe('none');
  });
});

describe('arrowColorForModifiers', () => {
  it.each([
    [{ ctrlKey: false, altKey: false, shiftKey: false }, ArrowColor.RED],
    [{ ctrlKey: true, altKey: true, shiftKey: true }, ArrowColor.YELLOW],
    [{ ctrlKey: false, altKey: true, shiftKey: true }, ArrowColor.BLUE],
    [{ ctrlKey: false, altKey: false, shiftKey: true }, ArrowColor.GREEN],
  ])('%o draws %o', (modifiers, color) => {
    expect(arrowColorForModifiers(modifiers)).toEqual(color);
  });
});

describe('sendArrowPlan', () => {
  function ports() {
    const commands = {
      attach: vi.fn(),
      unattach: vi.fn(),
      createArrow: vi.fn(),
      deleteArrow: vi.fn(),
      playAndCreateArrow: vi.fn(),
      clearOwnArrows: vi.fn(),
    } satisfies PlayerTargetCommands;
    const commandsFor = vi.fn(() => commands);
    return { commands, commandsFor };
  }

  it('sends through the source owner\'s commands, in the given colour', () => {
    const { commands, commandsFor } = ports();
    sendArrowPlan(planArrow({ ...TABLE_CARD, playerId: 2 }, player(1), 1), commandsFor, ArrowColor.BLUE);
    sendArrowPlan(planArrow(HAND_CARD, player(2), 1), commandsFor);
    sendArrowPlan(planAttach(1, [10, 11], card(2, ZoneName.TABLE, 20)), commandsFor);
    sendArrowPlan({ kind: 'none' }, commandsFor);

    expect(commandsFor.mock.calls).toEqual([[2], [1], [1]]);
    expect(commands.createArrow).toHaveBeenCalledWith(10, ZoneName.TABLE, player(1), ArrowColor.BLUE);
    expect(commands.playAndCreateArrow).toHaveBeenCalledWith(30, player(2), ArrowColor.RED);
    expect(commands.attach.mock.calls).toEqual([[10, { playerId: 2, cardId: 20 }], [11, { playerId: 2, cardId: 20 }]]);
  });
});

describe('attack plans', () => {
  it('an own battlefield card dropped on an opponent seat declares an attack while attacks can be declared', () => {
    expect(planArrow(TABLE_CARD, player(2), 1, true)).toEqual({ kind: 'attack', cardId: 10, defenderPlayerId: 2 });
  });

  it.each([
    ['attacks cannot be declared', TABLE_CARD, player(2), false],
    ['the target is the local seat', TABLE_CARD, player(1), true],
    ['the target is a card', TABLE_CARD, card(2, ZoneName.TABLE, 20), true],
    ['the source is a hand card', HAND_CARD, player(2), true],
    ['the source belongs to another player', { ...TABLE_CARD, playerId: 2 }, player(3), true],
  ])('stays an ordinary arrow when %s', (_, source, target, canAttack) => {
    expect(planArrow(source, target, 1, canAttack).kind).not.toBe('attack');
  });

  it('sendArrowPlan hands an attack to the declare callback', () => {
    const declare = vi.fn();
    const commandsFor = vi.fn();
    sendArrowPlan(planArrow(TABLE_CARD, player(2), 1, true), commandsFor, ArrowColor.RED, declare);
    expect(declare).toHaveBeenCalledWith(10, 2);
    expect(commandsFor).not.toHaveBeenCalled();
  });

  it('an own battlefield card dropped on an attackable opponent planeswalker declares an attack with defenderCardId', () => {
    const walker = card(2, ZoneName.TABLE, 25);
    const attackableCard = (playerId: number, cardId: number) => playerId === 2 && cardId === 25;
    expect(planArrow(TABLE_CARD, walker, 1, true, undefined, attackableCard)).toEqual({
      kind: 'attack',
      cardId: 10,
      defenderPlayerId: 2,
      defenderCardId: 25,
    });
    expect(planArrow(TABLE_CARD, card(2, ZoneName.TABLE, 26), 1, true, undefined, attackableCard).kind).toBe('arrow');

    const declare = vi.fn();
    const commandsFor = vi.fn();
    sendArrowPlan(planArrow(TABLE_CARD, walker, 1, true, undefined, attackableCard), commandsFor, ArrowColor.RED, declare);
    expect(declare).toHaveBeenCalledWith(10, 2, 25);
    expect(commandsFor).not.toHaveBeenCalled();
  });
});

describe('block plans', () => {
  const attacker = card(2, ZoneName.TABLE, 20);
  const blockable = (playerId: number, cardId: number) => playerId === 2 && cardId === 20;

  it('an own battlefield card dropped on an attacker aimed at the local player declares a block', () => {
    expect(planArrow(TABLE_CARD, attacker, 1, false, blockable))
      .toEqual({ kind: 'block', cardId: 10, attackerPlayerId: 2, attackerCardId: 20 });
  });

  it.each([
    ['blocks cannot be declared', TABLE_CARD, attacker, undefined],
    ['the target is not a blockable attacker', TABLE_CARD, card(2, ZoneName.TABLE, 21), blockable],
    ['the target is a seat', TABLE_CARD, player(2), blockable],
    ['the source is a hand card', HAND_CARD, attacker, blockable],
    ['the source belongs to another player', { ...TABLE_CARD, playerId: 3 }, attacker, blockable],
  ])('stays an ordinary arrow when %s', (_, source, target, canBlock) => {
    expect(planArrow(source, target, 1, false, canBlock).kind).not.toBe('block');
  });

  it('sendArrowPlan hands a block to the block callback', () => {
    const declareBlock = vi.fn();
    const commandsFor = vi.fn();
    sendArrowPlan(planArrow(TABLE_CARD, attacker, 1, false, blockable), commandsFor, ArrowColor.RED, undefined, declareBlock);
    expect(declareBlock).toHaveBeenCalledWith(10, 2, 20);
    expect(commandsFor).not.toHaveBeenCalled();
  });
});

describe('planDragGesture', () => {
  const base = { localPlayerId: 1, automateCardEffects: true, annotation: false, pending: null };

  it.each([
    ['a battlefield card to a card', TABLE_CARD, card(2, ZoneName.STACK, 21)],
    ['a battlefield card to a player', TABLE_CARD, player(2)],
    ['the source card onto itself', TABLE_CARD, card(1, ZoneName.TABLE, 10)],
    ['the same id in another zone', TABLE_CARD, card(1, ZoneName.GRAVE, 10)],
    ['a local hand card to a battlefield card', HAND_CARD, card(2, ZoneName.TABLE, 20)],
    ['a local hand card to a player', HAND_CARD, player(2)],
    ['a local hand card to another hand card', HAND_CARD, card(1, ZoneName.HAND, 31)],
    ['another player\'s hand card', { ...HAND_CARD, playerId: 2 }, card(1, ZoneName.TABLE, 10)],
  ])('automation off reproduces planArrow: %s', (_, source, target) => {
    for (const annotation of [false, true]) {
      for (const pending of [null, 'arrow', 'attach'] as const) {
        const expected = planArrow(source, target, 1);
        const blockedPlay = pending === 'arrow' && expected.kind === 'playThenArrow';
        expect(planDragGesture({ ...base, source, target, automateCardEffects: false, annotation, pending }))
          .toEqual(blockedPlay ? { kind: 'suppressed' } : expected);
      }
    }
  });

  it.each([
    ['an attack on an opponent seat during attackers', TABLE_CARD, player(2), true, undefined],
    ['a block on a blockable attacker', TABLE_CARD, card(2, ZoneName.TABLE, 20), false,
      (playerId: number, cardId: number) => playerId === 2 && cardId === 20],
  ])('automation off reproduces planArrow for combat: %s', (_, source, target, canAttack, canBlockAttacker) => {
    expect(planDragGesture({ ...base, source, target, canAttack, canBlockAttacker, automateCardEffects: false }))
      .toEqual(planArrow(source, target, 1, canAttack, canBlockAttacker));
  });

  it('suppresses a plain battlefield arrow and a hand playThenArrow', () => {
    expect(planDragGesture({ ...base, source: TABLE_CARD, target: card(2, ZoneName.TABLE, 20) }))
      .toEqual({ kind: 'suppressed' });
    expect(planDragGesture({ ...base, source: HAND_CARD, target: player(2) }))
      .toEqual({ kind: 'suppressed' });
  });

  it('still declares an attack on an opponent seat during attackers', () => {
    expect(planDragGesture({ ...base, source: TABLE_CARD, target: player(2), canAttack: true }))
      .toEqual({ kind: 'attack', cardId: 10, defenderPlayerId: 2 });
  });

  it('still declares a block on a blockable attacker', () => {
    const blockable = (playerId: number, cardId: number) => playerId === 2 && cardId === 20;
    expect(planDragGesture({ ...base, source: TABLE_CARD, target: card(2, ZoneName.TABLE, 20), canBlockAttacker: blockable }))
      .toEqual({ kind: 'block', cardId: 10, attackerPlayerId: 2, attackerCardId: 20 });
  });

  it.each(['ctrl', 'alt', 'shift'])('keeps a %s drag as an annotation arrow even during combat', () => {
    expect(planDragGesture({ ...base, source: TABLE_CARD, target: player(2), canAttack: true, annotation: true }))
      .toEqual({ kind: 'arrow', source: TABLE_CARD, target: player(2) });
  });

  it.each(['arrow', 'attach'] as const)('resolves a pending %s pick instead of drawing', (pending) => {
    expect(planDragGesture({ ...base, source: TABLE_CARD, target: card(2, ZoneName.TABLE, 20), pending }))
      .toEqual({ kind: 'resolvesPick' });
  });

  it('suppresses playThenArrow from hand while pending is arrow regardless of automation', () => {
    for (const automateCardEffects of [false, true]) {
      expect(planDragGesture({
        ...base,
        source: HAND_CARD,
        target: player(2),
        automateCardEffects,
        pending: 'arrow',
      })).toEqual({ kind: 'suppressed' });
      expect(planDragGesture({
        ...base,
        source: HAND_CARD,
        target: card(2, ZoneName.TABLE, 20),
        automateCardEffects,
        pending: 'arrow',
      })).toEqual({ kind: 'suppressed' });
    }
  });

  it('returns none for the source card itself in every combination', () => {
    for (const automateCardEffects of [false, true]) {
      for (const annotation of [false, true]) {
        for (const pending of [null, 'arrow', 'attach'] as const) {
          expect(planDragGesture({
            ...base,
            source: TABLE_CARD,
            target: card(1, ZoneName.TABLE, 10),
            automateCardEffects,
            annotation,
            pending,
          })).toEqual({ kind: 'none' });
        }
      }
    }
  });
});
