import { renderHook } from '@testing-library/react';
import { ZoneName } from '@autotrice/sockatrice';

import type { SeatSelection } from '../../../hooks/useSeatSelection';
import type {
  BattlefieldCardViewModel,
  PlayerCardCommands,
  PlayerCounterCommands,
  PlayerTargetCommands,
  PlayerZoneCommands,
} from './playerBoard.types';
import { useBattlefieldCardOps, type UseBattlefieldCardOpsArgs } from './useBattlefieldCardOps';
import { MAX_TOKEN_COUNT, takeTokenBudget } from '../../../hooks/dialogs/tokenSendBudget';

const notice = vi.hoisted(() => vi.fn());
vi.mock('../../../hooks/dialogs/useTokenShortfallNotice', () => ({ useTokenShortfallNotice: () => notice }));

const bf = (id: string, extra: Partial<BattlefieldCardViewModel> = {}): BattlefieldCardViewModel => ({
  id,
  name: `Card ${id}`,
  scryfallId: `p${id}`,
  slot: { row: 0, col: Number(id) || 0 },
  subSlot: 0,
  tapped: false,
  ...extra,
});

const BOARD = [
  bf('10', { pt: '3/3', tapped: true, annotation: 'big', counters: [{ id: 1, value: 4 }] }),
  bf('11', { faceDown: true }),
  bf('12', { slot: { row: 2, col: 10 }, doesntUntap: true }),
];

function ports<T extends object>(): T {
  const spies = new Map<PropertyKey, ReturnType<typeof vi.fn>>();
  return new Proxy({} as T, {
    get: (_target, key) => {
      if (!spies.has(key)) {
        spies.set(key, vi.fn());
      }
      return spies.get(key);
    },
  });
}

const battlefield = (...ids: string[]): SeatSelection => ({ zone: 'battlefield', ids: new Set(ids) });

function setup(args: Partial<UseBattlefieldCardOpsArgs> = {}) {
  const props: UseBattlefieldCardOpsArgs = {
    playerId: 1,
    cards: BOARD,
    selection: battlefield('10', '11'),
    setSelection: vi.fn(),
    cardMetaByName: new Map([['Card 11', { typeLine: 'Creature', pt: '2/2' }]]),
    tokenMetaByName: new Map(),
    deckCount: 33,
    lifeControl: { value: 20, onDelta: vi.fn(), onSet: vi.fn() },
    cardCommands: ports<PlayerCardCommands>(),
    counterCommands: ports<PlayerCounterCommands>(),
    targetCommands: ports<PlayerTargetCommands>(),
    zoneCommands: ports<PlayerZoneCommands>(),
    prompts: {
      openAnnotationPrompt: vi.fn(),
      openPTPrompt: vi.fn(),
      openCardCounterPrompt: vi.fn(),
      openAddCountersPrompt: vi.fn(),
      openMoveXFromTopPrompt: vi.fn(),
      openTokenCountPrompt: vi.fn(),
    },
    setLastToken: vi.fn(),
    startAttach: vi.fn(),
    startArrow: vi.fn(),
    ...args,
  };
  const { result } = renderHook(() => useBattlefieldCardOps(props));
  return { ops: result.current, props };
}

describe('useBattlefieldCardOps', () => {
  it('targets the selection from a selected card, or the clicked card alone', () => {
    const { ops, props } = setup();
    ops.forCard('11')!.move({ zone: ZoneName.GRAVE });
    ops.forCard('12')!.move({ zone: ZoneName.DECK, reversed: true });
    expect(vi.mocked(props.zoneCommands.moveCards).mock.calls).toEqual([
      [ZoneName.TABLE, [10, 11], { zone: ZoneName.GRAVE, reversed: false }],
      [ZoneName.TABLE, [12], { zone: ZoneName.DECK, reversed: true }],
    ]);
    expect(ops.forCard('99')).toBeNull();
  });

  it('flips each target\'s tapped state, whichever card the action starts from', () => {
    const { ops, props } = setup();
    ops.forCard('11')!.toggleTapped();
    ops.forSelection()!.toggleTapped();
    ops.forCard('12')!.toggleTapped();
    expect(vi.mocked(props.cardCommands.setTapped).mock.calls).toEqual([
      [[11], true], [[10], false],
      [[11], true], [[10], false],
      [[12], true],
    ]);
  });

  it('taps only the untapped targets without asking for their mana', () => {
    const onTapCards = vi.fn(() => ['11', '12']);
    const { ops, props } = setup({ onTapCards });
    ops.forCard('11')!.tapWithoutMana();
    expect(vi.mocked(props.cardCommands.setTapped).mock.calls).toEqual([[[11], true]]);
    expect(onTapCards).not.toHaveBeenCalled();
  });

  describe('with another player\'s card attached here that has the id of an own card', () => {
    const theirs = bf('12', { ownerPlayerId: 2, name: 'Their Aura' });
    const cards = [...BOARD, theirs];

    it('never moves or taps the own card for theirs', () => {
      const { ops, props } = setup({ cards, selection: battlefield('10', '2:12') });
      ops.forCard('2:12')!.move({ zone: ZoneName.GRAVE });
      ops.forSelection()!.toggleTapped();
      expect(vi.mocked(props.zoneCommands.moveCards).mock.calls).toEqual([
        [ZoneName.TABLE, [10], { zone: ZoneName.GRAVE, reversed: false }],
      ]);
      expect(vi.mocked(props.cardCommands.setTapped).mock.calls).toEqual([[[10], false]]);
    });

    it('clones their card, and draws an arrow from it as theirs', () => {
      const { ops, props } = setup({ cards, selection: null });
      ops.forCard('2:12')!.clone();
      ops.forCard('2:12')!.drawArrow();
      expect(props.cardCommands.clone).toHaveBeenCalledWith(expect.objectContaining({ name: 'Their Aura' }));
      expect(props.startArrow).toHaveBeenCalledWith(12, 'Their Aura', 2);
    });

    it('selects both cards when selecting all', () => {
      const { ops, props } = setup({ cards });
      ops.selectAll();
      expect(props.setSelection).toHaveBeenCalledWith({ zone: 'battlefield', ids: new Set(['10', '11', '12', '2:12']) });
    });
  });

  it('leaves the cards the server taps for mana out of setTapped', () => {
    const onTapCards = vi.fn(() => ['11']);
    const { ops, props } = setup({ onTapCards });
    ops.forSelection()!.toggleTapped();
    expect(onTapCards).toHaveBeenCalledWith([expect.objectContaining({ id: '11' })]);
    expect(vi.mocked(props.cardCommands.setTapped).mock.calls).toEqual([[[10], false]]);
  });

  it('taps every card by hand when onTapCards hands nothing to the server', () => {
    const { ops, props } = setup({ onTapCards: vi.fn() });
    ops.forCard('12')!.toggleTapped();
    expect(vi.mocked(props.cardCommands.setTapped).mock.calls).toEqual([[[12], true]]);
  });

  it('drives the other toggles from the clicked card, or from the first selected card for a shortcut', () => {
    const { ops, props } = setup();
    ops.forCard('11')!.toggleFaceDown();
    ops.forSelection()!.toggleFaceDown();
    ops.forCard('12')!.toggleDoesntUntap();
    expect(vi.mocked(props.cardCommands.flip).mock.calls).toEqual([[10, false], [11, false], [10, true], [11, true]]);
    expect(vi.mocked(props.cardCommands.setDoesntUntap).mock.calls).toEqual([[12, false]]);
  });

  it('has no shortcut target without a battlefield selection', () => {
    expect(setup({ selection: null }).ops.forSelection()).toBeNull();
    expect(setup({ selection: { zone: 'hand', ids: new Set(['10']) } }).ops.forSelection()).toBeNull();
  });

  it('sends one batch for P/T and counter changes, skipping empty ones', () => {
    const { ops, props } = setup();
    const selected = ops.forSelection()!;
    selected.changePT(1, 1);
    selected.resetPT();
    selected.stepCounter(1, -1);
    ops.forCard('12')!.stepCounter(1, -1);
    expect(vi.mocked(props.cardCommands.setPT).mock.calls).toEqual([
      [[{ cardId: 10, pt: '4/4' }, { cardId: 11, pt: '3/3' }]],
      [[{ cardId: 10, pt: '' }]],
    ]);
    expect(vi.mocked(props.counterCommands.setCardCounters).mock.calls).toEqual([[[{ cardId: 10, counterId: 1, value: 3 }]]]);
  });

  it('peeks only at face-down targets, and only where the seat can peek', () => {
    const { ops, props } = setup();
    ops.forSelection()!.peek();
    ops.forCard('12')!.peek();
    expect(vi.mocked(props.cardCommands.peek!).mock.calls).toEqual([[[11]]]);

    const noPeek = { ...ports<PlayerCardCommands>(), peek: undefined };
    expect(() => setup({ cardCommands: noPeek }).ops.forSelection()!.peek()).not.toThrow();
  });

  it('opens the prompts on a snapshot of the targets, prefilled from the anchor', () => {
    const { ops, props } = setup();
    const selected = ops.forSelection()!;
    selected.promptPT();
    selected.promptAnnotation();
    selected.promptCounter(1);
    ops.forCard('11')!.promptPT();
    ops.forCard('11')!.promptMoveXFromTop();
    expect(vi.mocked(props.prompts.openPTPrompt).mock.calls).toEqual([
      [{ targetIds: [10, 11], cardName: 'Card 10', current: '3/3' }],
      [{ targetIds: [10, 11], cardName: 'Card 11', current: '2/2' }],
    ]);
    expect(props.prompts.openAnnotationPrompt).toHaveBeenCalledWith({ targetIds: [10, 11], cardName: 'Card 10', current: 'big' });
    expect(props.prompts.openCardCounterPrompt).toHaveBeenCalledWith({
      targetIds: [10, 11], cardName: 'Card 10', counterId: 1, currentValue: 4,
    });
    expect(props.prompts.openMoveXFromTopPrompt).toHaveBeenCalledWith({ cardIds: [11], cardName: 'Card 11', deckSize: 33 });
  });

  it('adds several counters of one type to every target at once (cockatrice-commander#742)', () => {
    const { ops, props } = setup();
    ops.forCard('10')!.promptAddCounters(1, '+1/+1');
    const [[request]] = vi.mocked(props.prompts.openAddCountersPrompt).mock.calls;
    expect(request).toMatchObject({ targetIds: [10, 11], cardName: 'Card 10', counterName: '+1/+1' });
    request.onSubmit(3);
    expect(props.counterCommands.setCardCounters).toHaveBeenCalledWith(
      expect.arrayContaining([{ cardId: 10, counterId: 1, value: 7 }]),
    );
  });

  it('starts an attach from every target with the anchor first, and an arrow from the anchor', () => {
    const { ops, props } = setup();
    ops.forCard('11')!.attach();
    ops.forSelection()!.drawArrow();
    expect(props.startAttach).toHaveBeenCalledWith([11, 10], 'Card 11');
    expect(props.startArrow).toHaveBeenCalledWith(10, 'Card 10');

    const optimistic = setup({ cards: [bf('mock-1')], selection: null });
    optimistic.ops.forCard('mock-1')!.attach();
    optimistic.ops.forCard('mock-1')!.drawArrow();
    expect(optimistic.props.startAttach).not.toHaveBeenCalled();
    expect(optimistic.props.startArrow).not.toHaveBeenCalled();
  });

  it('anchors a shortcut attach on the first selected card with a server id', () => {
    const { ops, props } = setup({ cards: [bf('mock-1'), ...BOARD], selection: battlefield('mock-1', '11', '12') });
    ops.forSelection()!.attach();
    expect(props.startAttach).toHaveBeenCalledWith([11, 12], 'Card 11');
  });

  it('unattaches, clones and lowers life over every target', () => {
    const { ops, props } = setup();
    const selected = ops.forSelection()!;
    selected.unattach();
    selected.clone();
    selected.reduceLifeByPower();
    expect(vi.mocked(props.targetCommands.unattach).mock.calls).toEqual([[10], [11]]);
    expect(vi.mocked(props.cardCommands.clone).mock.calls.map(([source]) => source.name)).toEqual(['Card 10', '']);
    expect(props.lifeControl!.onDelta).toHaveBeenCalledWith(-3);
  });

  it.each(['copy', 'clone'] as const)('%s on a face-down card makes a nameless face-down 2/2, never the hidden card (#644)', (op) => {
    const { ops, props } = setup({ selection: battlefield() });
    ops.forCard('11')![op]();
    expect(vi.mocked(props.cardCommands.clone).mock.calls).toEqual([[
      { name: '', providerId: '', color: '', pt: '2/2', annotation: '', y: 0, faceDown: true },
    ]]);
    expect(JSON.stringify(vi.mocked(props.cardCommands.clone).mock.calls)).not.toMatch(/Card 11|p11/);
  });

  it('copies a mixed selection, masking the face-down card and keeping the face-up one\'s meta', () => {
    const { ops, props } = setup({
      selection: battlefield('10', '11'),
      cardMetaByName: new Map([
        ['Card 10', { typeLine: 'Creature', pt: '5/5', colors: ['r', 'g'] }],
        ['Card 11', { typeLine: 'Creature', pt: '2/2', colors: ['u'] }],
      ]),
    });
    ops.forSelection()!.copy();
    expect(vi.mocked(props.cardCommands.clone).mock.calls).toEqual([
      [{ name: 'Card 10', providerId: 'p10', color: 'rg', pt: '5/5', annotation: '', y: 0 }],
      [{ name: '', providerId: '', color: '', pt: '2/2', annotation: '', y: 0, faceDown: true }],
    ]);
  });

  it('copies a face-up card by name, art and printed P/T', () => {
    const { ops, props } = setup({
      cards: [bf('13', { annotation: 'note' })],
      selection: battlefield(),
      cardMetaByName: new Map([['Card 13', { typeLine: 'Creature', pt: '4/4', colors: ['g'] }]]),
    });
    ops.forCard('13')!.copy();
    expect(vi.mocked(props.cardCommands.clone).mock.calls).toEqual([[
      { name: 'Card 13', providerId: 'p13', color: 'g', pt: '4/4', annotation: '', y: 0 },
    ]]);
  });

  it('selects all, a row or a column of the battlefield', () => {
    const { ops, props } = setup();
    ops.selectAll();
    ops.forCard('10')!.selectRow();
    ops.forCard('12')!.selectColumn();
    expect(vi.mocked(props.setSelection).mock.calls).toEqual([
      [battlefield('10', '11', '12')],
      [battlefield('10', '11')],
      [battlefield('10', '12')],
    ]);
  });

  it('selects every card with the anchor\'s name, or every tapped card, and keeps the selection when nothing matches', () => {
    const board = [
      bf('20', { name: 'Grizzly Bears' }),
      bf('21', { name: 'Grizzly Bears', tapped: true }),
      bf('22', { name: 'Elf' }),
    ];
    const { ops, props } = setup({ cards: board, selection: battlefield('22') });
    ops.forCard('20')!.selectSameName();
    ops.forCard('22')!.selectAllTapped();
    expect(vi.mocked(props.setSelection).mock.calls).toEqual([
      [battlefield('20', '21')],
      [battlefield('21')],
    ]);

    const none = setup({ cards: board.map((c) => ({ ...c, tapped: false })), selection: battlefield('22') });
    none.ops.forCard('20')!.selectAllTapped();
    expect(none.props.setSelection).not.toHaveBeenCalled();
  });

  it('increments every existing counter on the selection, or on the whole battlefield', () => {
    const all = setup({ selection: null });
    all.ops.incrementAllCounters();
    expect(all.props.counterCommands.setCardCounters).toHaveBeenCalledWith([{ cardId: 10, counterId: 1, value: 5 }]);

    const some = setup({ selection: battlefield('11') });
    some.ops.incrementAllCounters();
    expect(some.props.counterCommands.setCardCounters).not.toHaveBeenCalled();
  });

  it('creates the anchor\'s related tokens, as desktop\'s create-all does', () => {
    const { ops, props } = setup({
      cardMetaByName: new Map([['Card 10', {
        typeLine: 'Creature',
        related: [
          { name: 'Soldier', count: '2', origin: 'related' },
          { name: 'Treasure', count: 'x', origin: 'related' },
          { name: 'Equipment', attach: 'attach', origin: 'related' },
        ],
      }]]),
    });
    ops.forSelection()!.createRelatedTokens();
    expect(vi.mocked(props.cardCommands.createToken).mock.calls.map(([r]) => r.name)).toEqual(['Soldier', 'Soldier']);
    expect(props.prompts.openTokenCountPrompt).not.toHaveBeenCalled();
    expect(props.setLastToken).toHaveBeenCalledWith(expect.objectContaining({ name: 'Soldier' }));
  });

  it('sends create-all\'s tokens only within the shared flood-safe budget (#645)', () => {
    notice.mockClear();
    takeTokenBudget(MAX_TOKEN_COUNT - 1);
    const { ops, props } = setup({
      cardMetaByName: new Map([['Card 10', { typeLine: 'Creature', related: [{ name: 'Soldier', count: '4', origin: 'related' }] }]]),
    });
    ops.forSelection()!.createRelatedTokens();
    expect(vi.mocked(props.cardCommands.createToken).mock.calls.map(([r]) => r.name)).toEqual(['Soldier']);
    expect(notice).toHaveBeenCalledExactlyOnceWith(3);
  });

  it('asks for the count of the one related token create-all runs when it is "x"', () => {
    const { ops, props } = setup({
      cardMetaByName: new Map([['Card 10', {
        typeLine: 'Creature',
        related: [
          { name: 'Soldier', count: '2', exclude: 'exclude', origin: 'related' },
          { name: 'Treasure', count: 'x=2', origin: 'related' },
        ],
      }]]),
    });
    ops.forSelection()!.createRelatedTokens();
    expect(props.cardCommands.createToken).not.toHaveBeenCalled();
    expect(props.prompts.openTokenCountPrompt).toHaveBeenCalledWith({
      request: expect.objectContaining({ name: 'Treasure' }),
      initial: 2,
    });
    expect(props.setLastToken).toHaveBeenCalledWith(expect.objectContaining({ name: 'Treasure' }));
  });

  it('remembers no token after create-all runs only a transform', () => {
    const faces = [{ name: 'Card 10' }, { name: 'Back' }];
    const { ops, props } = setup({ cardMetaByName: new Map([['Card 10', { typeLine: 'Creature', layout: 'transform', faces }]]) });
    ops.forSelection()!.createRelatedTokens();
    expect(props.cardCommands.createToken).toHaveBeenCalledWith(expect.objectContaining({ name: 'Back', targetMode: 'transform_into' }));
    expect(props.setLastToken).not.toHaveBeenCalled();
  });
});
