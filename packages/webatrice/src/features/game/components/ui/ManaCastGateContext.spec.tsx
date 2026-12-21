import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { create } from '@bufbuild/protobuf';
import { describe, expect, it, vi } from 'vitest';

import { games } from '@autotrice/data';
import { makeCard, makeCounter, makeZoneEntry } from '@autotrice/data/testing';
import { ZoneName, type CardAltCost, type GameCommands } from '@autotrice/sockatrice';
import {
  Event_GameLogNotice_NoticeType,
  Event_SetCounterSchema,
  ServerInfo_Zone_ZoneType,
  type MoveCardParams,
} from '@autotrice/sockatrice/generated';
import { SettingDTO } from '@app/services';

import { createMockWebClient, renderWithProviders } from '../../../../__test-utils__';
import { settingsStore } from '../../../../hooks/useSettings';
import {
  MANA_COUNTER_IDS,
  buildSeatGameState,
  type SeatGameSpec,
} from '../../__test-utils__/seatFixtures';
import {
  ManaCastGateProvider,
  useManaCastGate,
  useManaCastGateController,
  type ManaCastGate,
  type MoveCommitCallbacks,
} from './ManaCastGateContext';
import type { SeatCardMeta } from './PlayerBoard/useSeatCardMetadata';

const META = new Map<string, SeatCardMeta>([
  ['Forest', { typeLine: 'Basic Land — Forest', manaCost: '' }],
  ['Llanowar Elves', { typeLine: 'Creature — Elf Druid', manaCost: '{G}' }],
  ['Cultivate', { typeLine: 'Sorcery', manaCost: '{2}{G}' }],
  ['Tom Bombadil', { typeLine: 'Legendary Creature — God Bard', manaCost: '{W}{U}{B}{R}{G}' }],
  ['Sol Ring', { typeLine: 'Artifact', manaCost: '{1}' }],
  ['Ornithopter', { typeLine: 'Artifact Creature — Thopter', manaCost: '{0}' }],
  ['Hungering Puppetbeast', { typeLine: 'Creature — Horror', manaCost: '3RG' }],
  ['Exalted Angel', { typeLine: 'Creature — Angel', manaCost: '{4}{W}{W}', text: 'Flying\nMorph {2}{W}{W}' }],
  ['Cyclonic Rift', {
    typeLine: 'Instant',
    manaCost: '{1}{U}',
    text: 'Return target nonland permanent you don\'t control to its owner\'s hand.\nOverload {6}{U}',
  }],
  ['Maddening Cacophony', { typeLine: 'Sorcery', manaCost: '{1}{U}', text: 'Kicker {3}{U}\nEach opponent mills eight cards.' }],
  ['Fierce Guardianship', {
    typeLine: 'Instant',
    manaCost: '{2}{U}',
    text: 'If you control a commander, you may cast this spell without paying its mana cost.\nCounter target noncreature spell.',
  }],
  ['Force of Will', {
    typeLine: 'Instant',
    manaCost: '{3}{U}{U}',
    text: 'You may pay 1 life and exile a blue card from your hand rather than pay this spell\'s mana cost.\nCounter target spell.',
  }],
  ['Goldvein Hydra', { typeLine: 'Creature — Hydra', manaCost: '{X}{G}' }],
  ['Genesis Hydra', { typeLine: 'Creature — Plant Hydra', manaCost: '{X}{G}{G}' }],
  // A modal DFC whose back face is a land (I-006).
  ['Test Monk', {
    typeLine: 'Creature — Human Monk // Land',
    manaCost: '{1}{R}',
    layout: 'modal_dfc',
    faces: [
      { name: 'Test Monk', manaCost: '{1}{R}', typeLine: 'Creature — Human Monk' },
      { name: 'Test Peak', manaCost: '', typeLine: 'Land' },
    ],
  }],
]);

function makePayCostPlan(overrides: Partial<GameCommands.PayCostPlan> = {}): GameCommands.PayCostPlan {
  return {
    status: 'forced',
    paid: true,
    cost: 'G',
    baseCost: 'G',
    commanderTax: 0,
    pool: { w: 0, u: 0, b: 0, r: 0, g: 2, c: 0 },
    spend: { w: 0, u: 0, b: 0, r: 0, g: 1, c: 0 },
    life: 0,
    shortfall: 0,
    reasons: [],
    issues: [],
    sources: [],
    needsTap: false,
    adjustments: [],
    ...overrides,
  };
}

function setup({
  automateCardEffects = true,
  mana = {} as Partial<Record<'w' | 'u' | 'b' | 'r' | 'g' | 'x', number>>,
  commandZoneCards = [] as Array<{ id: number; name: string }>,
  commanderTax = 0,
  payCostsAutomatically = true,
  payCostImpl,
  altCostsByCard,
}: {
  automateCardEffects?: boolean;
  mana?: Partial<Record<'w' | 'u' | 'b' | 'r' | 'g' | 'x', number>>;
  commandZoneCards?: Array<{ id: number; name: string }>;
  commanderTax?: number;
  payCostsAutomatically?: boolean;
  payCostImpl?: (
    gameId: number,
    params: GameCommands.PayCostParams,
    onResult: (result: GameCommands.PayCostResult) => void,
  ) => void;
  altCostsByCard?: Record<string, CardAltCost[]>;
} = {}) {
  const settings = settingsStore.peek() ?? new SettingDTO('*app');
  settingsStore.setValue(Object.assign(settings, { payCostsAutomatically }));
  const spec: SeatGameSpec = {
    localPlayerId: 1,
    automateCardEffects,
    seats: [
      {
        playerId: 1,
        name: 'Alice',
        hand: [
          makeCard({ id: 10, name: 'Forest' }),
          makeCard({ id: 11, name: 'Llanowar Elves' }),
          makeCard({ id: 12, name: 'Cultivate' }),
          makeCard({ id: 13, name: 'Sol Ring' }),
          makeCard({ id: 14, name: 'Hungering Puppetbeast' }),
          makeCard({ id: 15, name: 'Test Monk' }),
          makeCard({ id: 16, name: 'Exalted Angel' }),
          makeCard({ id: 17, name: 'Cyclonic Rift' }),
          makeCard({ id: 18, name: 'Maddening Cacophony' }),
          makeCard({ id: 19, name: 'Fierce Guardianship' }),
          makeCard({ id: 22, name: 'Force of Will' }),
          makeCard({ id: 23, name: 'Goldvein Hydra' }),
          makeCard({ id: 24, name: 'Genesis Hydra' }),
          makeCard({ id: 25, name: 'Ornithopter' }),
        ],
        stack: [makeCard({ id: 20, name: 'Cultivate' })],
        grave: [makeCard({ id: 21, name: 'Sol Ring' })],
      },
    ],
  };

  const preloadedState = buildSeatGameState(spec);
  const p1 = preloadedState.games.games[1].players[1];
  for (const [wireName, count] of Object.entries(mana)) {
    const id = MANA_COUNTER_IDS[wireName as keyof typeof MANA_COUNTER_IDS];
    if (id != null && p1.counters[id]) {
      p1.counters[id] = makeCounter({ id, name: wireName, count: count ?? 0 });
    }
  }
  if (commandZoneCards.length > 0) {
    p1.zones.command = makeZoneEntry({
      name: 'command',
      cards: commandZoneCards.map((c) => makeCard({ id: c.id, name: c.name })),
      cardCount: commandZoneCards.length,
      type: ServerInfo_Zone_ZoneType.PublicZone,
    });
  }
  if (commanderTax > 0) {
    p1.counters[21] = makeCounter({
      id: 21,
      name: 'Tax: Tom Bombadil',
      count: commanderTax,
    });
  }

  const webClient = createMockWebClient();
  const payCostMock = vi.mocked(webClient.request.game.payCost);
  payCostMock.mockImplementation(
    payCostImpl ?? ((_gameId, _params, onResult) => onResult({ status: 'plan', plan: makePayCostPlan({ paid: true }) })),
  );
  if (altCostsByCard) {
    vi.mocked(webClient.request.game.queryCardSupport).mockImplementation(async (_gameId, params) => ({
      status: 'automated',
      reasons: [],
      summary: '',
      abilities: [],
      faceNames: [params.cardName],
      altCosts: altCostsByCard[params.cardName] ?? [],
    }));
  }

  let exposedGate: ManaCastGate | null = null;
  function Probe() {
    exposedGate = useManaCastGate();
    return null;
  }

  function Harness() {
    const controller = useManaCastGateController({ gameId: 1, readOnly: false });
    return (
      <ManaCastGateProvider controller={controller}>
        <Probe />
      </ManaCastGateProvider>
    );
  }

  const utils = renderWithProviders(<Harness />, { preloadedState, webClient });
  act(() => {
    exposedGate!.registerCardMeta(META);
  });

  /** Simulates Command_MoveCard moving a card onto STACK with a fresh server cardId, then firing onSuccess. */
  const commitToStack = (fromCardId: number, serverStackCardId: number, name: string) =>
    vi.fn((callbacks?: MoveCommitCallbacks) => {
      utils.store.dispatch(games.Actions.cardMovedBetweenZones({
        gameId: 1,
        fromPlayerId: 1,
        fromZone: ZoneName.HAND,
        fromCardId,
        toPlayerId: 1,
        toZone: ZoneName.STACK,
        card: makeCard({ id: serverStackCardId, name }),
      }));
      callbacks?.onSuccess?.();
    });

  return {
    ...utils,
    gate: () => exposedGate!,
    incCounter: vi.mocked(webClient.request.game.incCounter),
    payCost: payCostMock,
    moveCard: vi.mocked(webClient.request.game.moveCard),
    commitToStack,
  };
}

function move(overrides: Partial<MoveCardParams> = {}): MoveCardParams {
  return {
    startPlayerId: 1,
    startZone: ZoneName.HAND,
    cardsToMove: { card: [{ cardId: 11 }] },
    targetPlayerId: 1,
    targetZone: ZoneName.STACK,
    x: -1,
    y: 0,
    ...overrides,
  } as MoveCardParams;
}

describe('ManaCastGateContext', () => {
  it('passes through without gating when automateCardEffects is off', () => {
    const { gate, incCounter, payCost } = setup({ automateCardEffects: false });
    const commit = vi.fn();

    act(() => gate().gateMove(move({ cardsToMove: { card: [{ cardId: 11 }] } }), commit));

    expect(commit).toHaveBeenCalledOnce();
    expect(incCounter).not.toHaveBeenCalled();
    expect(payCost).not.toHaveBeenCalled();
    expect(screen.queryByTestId('cast-mana-dialog')).not.toBeInTheDocument();
  });

  it('passes lands, stack resolutions, graveyard moves, and face-down plays through without charging mana', () => {
    const { gate, incCounter, payCost } = setup({ automateCardEffects: true });
    const commit = vi.fn();

    act(() => {
      gate().gateMove(move({ cardsToMove: { card: [{ cardId: 10 }] }, targetZone: ZoneName.TABLE }), commit);
      gate().gateMove(move({ startZone: ZoneName.STACK, cardsToMove: { card: [{ cardId: 20 }] }, targetZone: ZoneName.TABLE }), commit);
      gate().gateMove(move({ startZone: ZoneName.GRAVE, cardsToMove: { card: [{ cardId: 21 }] }, targetZone: ZoneName.TABLE }), commit);
      gate().gateMove(move({ cardsToMove: { card: [{ cardId: 11, faceDown: true }] }, targetZone: ZoneName.TABLE }), commit);
    });

    expect(commit).toHaveBeenCalledTimes(4);
    expect(incCounter).not.toHaveBeenCalled();
    expect(payCost).not.toHaveBeenCalled();
    expect(screen.queryByTestId('cast-mana-dialog')).not.toBeInTheDocument();
  });

  it('delegates unambiguous stack casts to server Command_PayCost using the server stack cardId', async () => {
    const { gate, incCounter, payCost, commitToStack } = setup({ mana: { g: 2, u: 1 } });
    const commit = commitToStack(11, 205, 'Llanowar Elves');

    act(() => gate().gateMove(move({ cardsToMove: { card: [{ cardId: 11 }] } }), commit));

    expect(commit).toHaveBeenCalledOnce();
    // The server's alternative-cost list is asked first, so the payment follows asynchronously.
    await waitFor(() => expect(payCost).toHaveBeenCalledWith(1, { cardId: 205 }, expect.any(Function)));
    // Server handles deduction & Command_UndoMana history — no duplicate client incCounter!
    expect(incCounter).not.toHaveBeenCalled();
    expect(screen.queryByTestId('cast-mana-dialog')).not.toBeInTheDocument();
  });

  it('pays nothing automatically when the preference is off, and the cast dialog pays on request', () => {
    const { gate, payCost, commitToStack } = setup({ mana: { g: 2 }, payCostsAutomatically: false });
    const commit = commitToStack(11, 205, 'Llanowar Elves');

    act(() => gate().gateMove(move({ cardsToMove: { card: [{ cardId: 11 }] } }), commit));

    expect(commit).not.toHaveBeenCalled();
    expect(screen.getByTestId('cast-mana-dialog')).toBeInTheDocument();
    expect(payCost.mock.calls.filter(([, p]) => !p.preview)).toHaveLength(0);

    fireEvent.click(screen.getByRole('button', { name: 'CastManaDialog.payAndCast' }));

    expect(commit).toHaveBeenCalledOnce();
    expect(payCost).toHaveBeenCalledWith(
      1,
      expect.objectContaining({ cardId: 205, payment: expect.any(Object) }),
      expect.any(Function),
    );
  });

  it('opens server PayCostDialog when server declines auto-pay (e.g. cost modifier static on board)', async () => {
    const adjustedPlan = makePayCostPlan({
      status: 'needsChoice',
      paid: false,
      cost: '1 G',
      baseCost: '2 G',
      pool: { w: 0, u: 0, b: 0, r: 0, g: 3, c: 0 },
      spend: { w: 0, u: 0, b: 0, r: 0, g: 2, c: 0 },
      adjustments: [{ cardId: 77, cardName: 'Helm of Awakening', raise: false }],
    });
    const { gate, payCost, commitToStack } = setup({
      mana: { g: 3 },
      payCostImpl: (_gameId, params, onResult) => {
        if (params.payment) {
          onResult({ status: 'plan', plan: { ...adjustedPlan, paid: true } });
        } else {
          onResult({ status: 'plan', plan: adjustedPlan });
        }
      },
    });
    const commit = commitToStack(12, 301, 'Cultivate');

    act(() => gate().gateMove(move({ cardsToMove: { card: [{ cardId: 12 }] } }), commit));

    // The server's alternative-cost list is asked first, so the payment follows asynchronously.
    await waitFor(() => expect(payCost).toHaveBeenCalledWith(1, { cardId: 301 }, expect.any(Function)));
    expect(screen.getByTestId('pay-cost-cost')).toHaveTextContent('1 G');

    fireEvent.click(screen.getByRole('button', { name: 'PayCostDialog.confirmAnyway' }));
    expect(payCost).toHaveBeenLastCalledWith(
      1,
      { cardId: 301, payment: { w: 0, u: 0, b: 0, r: 0, g: 2, c: 0 } },
      expect.any(Function),
    );
    expect(screen.queryByTestId('pay-cost-cost')).not.toBeInTheDocument();
  });

  it('falls back to incCounter when casting directly to TABLE or when server lacks Command_PayCost', async () => {
    const direct = setup({ mana: { g: 2 } });
    const directCommit = vi.fn();
    act(() => direct.gate().gateMove(move({ cardsToMove: { card: [{ cardId: 11 }] }, targetZone: ZoneName.TABLE }), directCommit));
    expect(directCommit).toHaveBeenCalledOnce();
    expect(direct.payCost).not.toHaveBeenCalled();
    expect(direct.incCounter).toHaveBeenCalledWith(1, { counterId: MANA_COUNTER_IDS.g, delta: -1 }, expect.any(Object));

    const legacy = setup({
      mana: { g: 2 },
      payCostImpl: (_gameId, _params, onResult) => onResult({ status: 'unsupported' }),
    });
    const legacyCommit = legacy.commitToStack(11, 206, 'Llanowar Elves');
    act(() => legacy.gate().gateMove(move({ cardsToMove: { card: [{ cardId: 11 }] } }), legacyCommit));
    // The server's alternative-cost list is asked first, so the payment follows asynchronously.
    await waitFor(() => expect(legacy.payCost).toHaveBeenCalledWith(1, { cardId: 206 }, expect.any(Function)));
    expect(legacy.incCounter).toHaveBeenCalledWith(1, { counterId: MANA_COUNTER_IDS.g, delta: -1 }, expect.any(Object));
  });

  it('blocks insufficient mana, supports Cancel and Cast anyway (Free) override', () => {
    const { gate, incCounter, payCost } = setup({ mana: { u: 2 } });
    const commit = vi.fn();

    act(() => gate().gateMove(move({ cardsToMove: { card: [{ cardId: 11 }] } }), commit));

    expect(commit).not.toHaveBeenCalled();
    expect(screen.getByTestId('cast-mana-dialog')).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole('button', { name: 'CastManaDialog.cancel' })[0]);
    expect(commit).not.toHaveBeenCalled();
    expect(screen.queryByTestId('cast-mana-dialog')).not.toBeInTheDocument();

    act(() => gate().gateMove(move({ cardsToMove: { card: [{ cardId: 11 }] } }), commit));
    fireEvent.click(screen.getByRole('button', { name: 'CastManaDialog.castFree' }));
    expect(commit).toHaveBeenCalledOnce();
    expect(incCounter).not.toHaveBeenCalled();
    expect(payCost.mock.calls.filter(([, p]) => !p.preview)).toHaveLength(0);
  });

  it('opens CastManaDialog for ambiguous generic mana and sends chosen payment via Command_PayCost', () => {
    const { gate, incCounter, payCost, commitToStack } = setup({ mana: { g: 2, w: 1, u: 1 } });
    const commit = commitToStack(12, 210, 'Cultivate');

    act(() => gate().gateMove(move({ cardsToMove: { card: [{ cardId: 12 }] } }), commit));

    expect(commit).not.toHaveBeenCalled();
    expect(screen.getByTestId('cast-mana-dialog')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'CastManaDialog.payAndCast' }));

    expect(commit).toHaveBeenCalledOnce();
    expect(payCost).toHaveBeenCalledWith(
      1,
      expect.objectContaining({
        cardId: 210,
        payment: expect.objectContaining({ g: expect.any(Number) }),
      }),
      expect.any(Function),
    );
    const sentPayment = payCost.mock.calls.filter(([, p]) => !p.preview)[0][1].payment!;
    expect((sentPayment.g ?? 0) + (sentPayment.w ?? 0) + (sentPayment.u ?? 0)).toBe(3);
    expect(incCounter).not.toHaveBeenCalled();
  });

  describe('restricted mana refusal on a chosen payment', () => {
    const refusal = () => makePayCostPlan({
      status: 'needsChoice',
      paid: false,
      cost: '2 G',
      baseCost: '2 G',
      pool: { w: 0, u: 0, b: 0, r: 0, g: 1, c: 0 },
      spend: { w: 0, u: 0, b: 0, r: 0, g: 3, c: 0 },
      restrictedPool: { w: 0, u: 0, b: 0, r: 0, g: 2, c: 0 },
      restrictionRefusals: ['2 G from Ancient Ziggurat pay only for creature spells', '1 G from Cavern only for Dragons'],
    });

    function castRefused() {
      const ctx = setup({
        mana: { g: 3, w: 1, u: 1 },
        payCostImpl: (_gameId, params, onResult) => {
          onResult({ status: 'plan', plan: params.force ? { ...refusal(), paid: true } : refusal() });
        },
      });
      const commit = ctx.commitToStack(12, 212, 'Cultivate');
      act(() => ctx.gate().gateMove(move({ cardsToMove: { card: [{ cardId: 12 }] } }), commit));
      fireEvent.click(screen.getByRole('button', { name: 'CastManaDialog.payAndCast' }));
      return ctx;
    }

    it('opens PayCostDialog with every reason and deducts nothing itself', () => {
      const { incCounter } = castRefused();
      expect(screen.getByText('2 G from Ancient Ziggurat pay only for creature spells')).toBeInTheDocument();
      expect(screen.getByText('1 G from Cavern only for Dragons')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'PayCostDialog.overrideRestriction' })).not.toHaveFocus();
      expect(incCounter).not.toHaveBeenCalled();
    });

    it('cancel changes nothing', () => {
      const { incCounter, payCost } = castRefused();
      const calls = payCost.mock.calls.length;
      fireEvent.click(screen.getByRole('button', { name: 'PayCostDialog.cancel' }));
      expect(screen.queryByTestId('pay-cost-cost')).not.toBeInTheDocument();
      expect(incCounter).not.toHaveBeenCalled();
      expect(payCost.mock.calls.length).toBe(calls);
    });

    it('a click on the override resends the chosen payment with force', () => {
      const { incCounter, payCost } = castRefused();
      expect(payCost.mock.calls.every(([, params]) => !params.force)).toBe(true);
      fireEvent.click(screen.getByRole('button', { name: 'PayCostDialog.overrideRestriction' }));
      expect(payCost).toHaveBeenLastCalledWith(
        1,
        { cardId: 212, payment: { w: 0, u: 0, b: 0, r: 0, g: 3, c: 0 }, force: true },
        expect.any(Function),
      );
      expect(incCounter).not.toHaveBeenCalled();
      expect(screen.queryByTestId('pay-cost-cost')).not.toBeInTheDocument();
    });
  });

  it('updates live when mana counters increase while CastManaDialog is open', () => {
    const { gate, store, payCost, commitToStack } = setup({ mana: { g: 1 } });
    const commit = commitToStack(12, 211, 'Cultivate');

    act(() => gate().gateMove(move({ cardsToMove: { card: [{ cardId: 12 }] } }), commit));
    expect(within(screen.getByTestId('cast-mana-dialog')).getByRole('status')).toHaveTextContent(
      'CastManaDialog.insufficientShortfall',
    );

    act(() => {
      store.dispatch(games.Actions.counterSet({
        gameId: 1,
        playerId: 1,
        data: create(Event_SetCounterSchema, { counterId: MANA_COUNTER_IDS.g, value: 3 }),
      }));
    });

    expect(within(screen.getByTestId('cast-mana-dialog')).getByRole('status')).toHaveTextContent('CastManaDialog.ready');
    fireEvent.click(screen.getByRole('button', { name: 'CastManaDialog.payAndCast' }));
    expect(commit).toHaveBeenCalledOnce();
    expect(payCost).toHaveBeenCalledWith(
      1,
      { cardId: 211, payment: { w: 0, u: 0, b: 0, r: 0, g: 3, c: 0 } },
      expect.any(Function),
    );
  });

  it('applies commander tax when casting from a custom command zone', () => {
    const { gate } = setup({
      mana: { w: 1, u: 1, b: 1, r: 1, g: 1 },
      commandZoneCards: [{ id: 99, name: 'Tom Bombadil' }],
      commanderTax: 2,
    });
    const commit = vi.fn();

    act(() => {
      gate().gateMove(
        move({ startZone: 'command', cardsToMove: { card: [{ cardId: 99 }] }, targetZone: ZoneName.STACK }),
        commit,
      );
    });

    expect(commit).not.toHaveBeenCalled();
    expect(screen.getByTestId('cast-mana-dialog')).toBeInTheDocument();
    expect(screen.getByText('CastManaDialog.commanderTax')).toBeInTheDocument();
  });

  it('prompts CastManaDialog for unbraced XML mana costs and deducts chosen reduced spend when server declines auto-pay', () => {
    const { gate, incCounter, payCost, commitToStack } = setup({
      mana: { g: 2 },
      payCostImpl: (_gameId, _params, onResult) =>
        onResult({
          status: 'plan',
          plan: makePayCostPlan({ status: 'insufficient', paid: false, cost: '3RG', shortfall: 3 }),
        }),
    });
    const commit = commitToStack(14, 214, 'Hungering Puppetbeast');

    act(() => gate().gateMove(move({ cardsToMove: { card: [{ cardId: 14 }] } }), commit));

    expect(commit).not.toHaveBeenCalled();
    expect(screen.getByTestId('cast-mana-dialog')).toBeInTheDocument();
    expect(within(screen.getByTestId('cast-mana-dialog')).getByRole('status')).toHaveTextContent(
      'CastManaDialog.insufficientMissingColors',
    );

    fireEvent.click(screen.getByRole('button', { name: 'CastManaDialog.payReducedAndCast' }));

    expect(commit).toHaveBeenCalledOnce();
    expect(payCost).toHaveBeenCalledWith(
      1,
      { cardId: 214, payment: { w: 0, u: 0, b: 0, r: 0, g: 2, c: 0 } },
      expect.any(Function),
    );
    expect(incCounter).toHaveBeenCalledWith(1, { counterId: MANA_COUNTER_IDS.g, delta: -2 }, expect.any(Object));
  });

  describe('modal card played as its land face (I-006)', () => {
    it('plays a move that names the land face with no cost and no dialog', () => {
      const { gate, incCounter, payCost } = setup({ mana: { r: 2 } });
      const commit = vi.fn();

      act(() => gate().gateMove(
        move({ cardsToMove: { card: [{ cardId: 15, activeFace: 'Test Peak' }] }, targetZone: ZoneName.TABLE }),
        commit,
      ));

      expect(commit).toHaveBeenCalledOnce();
      expect(commit.mock.calls[0][1]).toBeUndefined();
      expect(screen.queryByTestId('cast-mana-dialog')).not.toBeInTheDocument();
      expect(payCost).not.toHaveBeenCalled();
      expect(incCounter).not.toHaveBeenCalled();
    });

    it('sends a land face aimed at the stack to the battlefield instead', () => {
      const { gate, payCost } = setup({ mana: { r: 2 } });
      const commit = vi.fn();

      act(() => gate().gateMove(move({ cardsToMove: { card: [{ cardId: 15, activeFace: 'Test Peak' }] } }), commit));

      expect(commit).toHaveBeenCalledWith(undefined, { activeFace: 'Test Peak', asLand: true });
      expect(payCost).not.toHaveBeenCalled();
    });

    it('prices only the named spell face', async () => {
      const { gate, payCost, commitToStack } = setup({ mana: { r: 2 } });
      const commit = commitToStack(15, 215, 'Test Monk');

      act(() => gate().gateMove(move({ cardsToMove: { card: [{ cardId: 15, activeFace: 'Test Monk' }] } }), commit));

      expect(screen.queryByTestId('cast-mana-dialog')).not.toBeInTheDocument();
      expect(commit).toHaveBeenCalledOnce();
      // The server's alternative-cost list is asked first, so the payment follows asynchronously.
      await waitFor(() => expect(payCost).toHaveBeenCalledWith(1, expect.objectContaining({ cardId: 215 }), expect.any(Function)));
    });

    it('plays the land face picked in the dialog as that face, with nothing paid', () => {
      const { gate, incCounter, payCost } = setup({ mana: { r: 2 } });
      const commit = vi.fn();

      act(() => gate().gateMove(move({ cardsToMove: { card: [{ cardId: 15 }] } }), commit));
      expect(screen.getByTestId('cast-mana-dialog')).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: /^Test Peak/ }));
      fireEvent.click(screen.getByRole('button', { name: 'CastManaDialog.playLand' }));

      expect(commit).toHaveBeenCalledWith(undefined, { activeFace: 'Test Peak', asLand: true });
      expect(payCost.mock.calls.filter(([, p]) => !p.preview)).toHaveLength(0);
      expect(incCounter).not.toHaveBeenCalled();
    });
  });

  describe('face-down Morph/Disguise cast to stack', () => {
    it('prices a face-down Morph cast to the stack at {3} via server Command_PayCost', async () => {
      const { gate, payCost, commitToStack } = setup({ mana: { x: 3 } });
      const commit = commitToStack(16, 216, 'Exalted Angel');

      act(() => gate().gateMove(
        move({ cardsToMove: { card: [{ cardId: 16, faceDown: true }] }, targetZone: ZoneName.STACK }),
        commit,
      ));

      expect(commit).toHaveBeenCalledOnce();
      await waitFor(() => expect(payCost).toHaveBeenCalledWith(1, { cardId: 216 }, expect.any(Function)));
      expect(screen.queryByTestId('cast-mana-dialog')).not.toBeInTheDocument();
    });

    it('prompts for {3} instead of the front mana cost when mana is insufficient', () => {
      const { gate } = setup({ mana: { w: 1 } });
      const commit = vi.fn();

      act(() => gate().gateMove(
        move({ cardsToMove: { card: [{ cardId: 16, faceDown: true }] }, targetZone: ZoneName.STACK }),
        commit,
      ));

      expect(commit).not.toHaveBeenCalled();
      expect(screen.getByTestId('cast-mana-cost')).toHaveTextContent('3');
    });
  });

  describe('alternative cost and kicker in CastManaDialog and PayCostDialog', () => {
    it('shows Cyclonic Rift Overload in CastManaDialog, reprices to 6 U, and sends altCost: true', async () => {
      const { gate, payCost, commitToStack } = setup({
        mana: { u: 1, w: 1, g: 5 },
        altCostsByCard: {
          'Cyclonic Rift': [{ index: 0, text: 'Alternative cost: 6 U', cost: '6 U', automated: true, reason: '' }],
        },
      });
      const commit = commitToStack(17, 217, 'Cyclonic Rift');

      act(() => gate().gateMove(move({ cardsToMove: { card: [{ cardId: 17 }] } }), commit));

      expect(screen.getByTestId('cast-mana-dialog')).toBeInTheDocument();
      const altToggle = await screen.findByLabelText('PayCostDialog.altCost');
      expect(screen.getByTestId('cast-mana-alt-label')).toHaveTextContent('Alternative cost: 6 U');

      fireEvent.click(altToggle);
      expect(within(screen.getByTestId('cast-mana-dialog')).getByRole('status')).toHaveTextContent('CastManaDialog.ready');

      fireEvent.click(screen.getByRole('button', { name: 'CastManaDialog.payAndCast' }));
      expect(commit).toHaveBeenCalledOnce();
      expect(payCost).toHaveBeenCalledWith(
        1,
        {
          cardId: 217,
          payment: { w: 1, u: 1, b: 0, r: 0, g: 5, c: 0 },
          altCost: true,
        },
        expect.any(Function),
      );
    });

    it('shows Maddening Cacophony Kicker in CastManaDialog, reprices to 4UU, and sends kicks: 1', () => {
      const { gate, payCost, commitToStack } = setup({ mana: { u: 2, w: 4 } });
      const commit = commitToStack(18, 218, 'Maddening Cacophony');

      act(() => gate().gateMove(move({ cardsToMove: { card: [{ cardId: 18 }] } }), commit));

      fireEvent.click(screen.getByLabelText('PayCostDialog.kick'));
      expect(within(screen.getByTestId('cast-mana-dialog')).getByRole('status')).toHaveTextContent('CastManaDialog.ready');

      fireEvent.click(screen.getByRole('button', { name: 'CastManaDialog.payAndCast' }));
      expect(commit).toHaveBeenCalledOnce();
      expect(payCost).toHaveBeenCalledWith(
        1,
        {
          cardId: 218,
          payment: { w: 4, u: 2, b: 0, r: 0, g: 0, c: 0 },
          kicks: 1,
        },
        expect.any(Function),
      );
    });

    it('handles free altCost in CastManaDialog and opens PayCostDialog with altCostRefused when server refuses', async () => {
      const refusedCtx = setup({
        mana: { u: 0 },
        altCostsByCard: {
          'Fierce Guardianship': [{ index: 0, text: '0 (if you control a commander)', cost: '0', automated: true, reason: '' }],
        },
        payCostImpl: (_gameId, params, onResult) => {
          if (params.altCost) {
            onResult({ status: 'refused' });
            return;
          }
          onResult({
            status: 'plan',
            plan: makePayCostPlan({
              status: 'insufficient',
              paid: false,
              cost: '2 U',
              baseCost: '2 U',
              shortfall: 3,
              spend: { w: 0, u: 0, b: 0, r: 0, g: 0, c: 0 },
            }),
          });
        },
      });
      const commit = refusedCtx.commitToStack(19, 219, 'Fierce Guardianship');

      act(() => refusedCtx.gate().gateMove(move({ cardsToMove: { card: [{ cardId: 19 }] } }), commit));
      fireEvent.click(await screen.findByLabelText('PayCostDialog.altCost'));
      fireEvent.click(screen.getByRole('button', { name: 'CastManaDialog.payAndCast' }));

      await waitFor(() => expect(screen.getByTestId('pay-cost-alt-refused')).toBeInTheDocument());
      expect(screen.getByTestId('pay-cost-cost')).toHaveTextContent('2 U');
    });

    it('hands off non-mana alternative cost to PayCostDialog with altCost preview', async () => {
      const { gate, payCost, commitToStack } = setup({
        mana: { u: 0 },
        altCostsByCard: {
          'Force of Will': [{
            index: 0,
            text: 'Pay 1 life and exile a blue card.',
            cost: 'PayLife<1> ExileFromHand<1/Card.Blue>',
            automated: true,
            reason: '',
          }],
        },
        payCostImpl: (_gameId, _params, onResult) => {
          onResult({
            status: 'plan',
            plan: makePayCostPlan({
              status: 'needsChoice',
              paid: false,
              cost: 'Pay 1 life',
              baseCost: '3 U U',
              altCostPaid: true,
              life: 1,
              spend: { w: 0, u: 0, b: 0, r: 0, g: 0, c: 0 },
            }),
          });
        },
      });
      const commit = commitToStack(22, 222, 'Force of Will');

      act(() => gate().gateMove(move({ cardsToMove: { card: [{ cardId: 22 }] } }), commit));
      fireEvent.click(await screen.findByLabelText('PayCostDialog.altCost'));
      fireEvent.click(screen.getByRole('button', { name: 'CastManaDialog.payAndCast' }));

      expect(payCost).toHaveBeenCalledWith(1, { cardId: 222, preview: true, altCost: true }, expect.any(Function));
      expect(screen.getByTestId('pay-cost-alt-paid')).toBeInTheDocument();
    });

    it('refreshes PayCostDialog preview live when mana counters change on the board', async () => {
      let currentG = 3;
      const { gate, store, payCost, commitToStack } = setup({
        mana: { g: 3 },
        payCostImpl: (_gameId, _params, onResult) => {
          onResult({
            status: 'plan',
            plan: makePayCostPlan({
              status: currentG >= 4 ? 'forced' : 'needsChoice',
              paid: false,
              cost: '2 G',
              baseCost: '2 G',
              pool: { w: 0, u: 0, b: 0, r: 0, g: currentG, c: 0 },
              spend: { w: 0, u: 0, b: 0, r: 0, g: 3, c: 0 },
              shortfall: 0,
            }),
          });
        },
      });
      const commit = commitToStack(12, 320, 'Cultivate');

      act(() => gate().gateMove(move({ cardsToMove: { card: [{ cardId: 12 }] } }), commit));
      await waitFor(() => expect(screen.getByTestId('pay-cost-cost')).toHaveTextContent('2 G'));
      expect(within(screen.getByRole('dialog')).getByRole('status')).toHaveTextContent('PayCostDialog.needsChoice');

      currentG = 4;
      const callsBefore = payCost.mock.calls.length;
      act(() => {
        store.dispatch(games.Actions.counterSet({
          gameId: 1,
          playerId: 1,
          data: create(Event_SetCounterSchema, { counterId: MANA_COUNTER_IDS.g, value: 4 }),
        }));
      });

      await waitFor(() => expect(payCost.mock.calls.length).toBeGreaterThan(callsBefore));
      expect(within(screen.getByRole('dialog')).getByRole('status')).toHaveTextContent('PayCostDialog.forced');
    });

    it('forwards chosen X from CastManaDialog to Command_PayCost when casting an X spell', async () => {
      const { gate, payCost, commitToStack } = setup({ mana: { g: 1, u: 3 } });
      const commit = commitToStack(23, 223, 'Goldvein Hydra');

      act(() => gate().gateMove(move({ cardsToMove: { card: [{ cardId: 23 }] } }), commit));
      fireEvent.change(screen.getByLabelText('CastManaDialog.xLabel'), { target: { value: '3' } });
      fireEvent.click(screen.getByRole('button', { name: 'CastManaDialog.payAndCast' }));

      await waitFor(() => expect(payCost).toHaveBeenCalledWith(
        1,
        expect.objectContaining({
          cardId: 223,
          x: 3,
          payment: { w: 0, u: 3, b: 0, r: 0, g: 1, c: 0 },
        }),
        expect.any(Function),
      ));
    });

    it('displays live server cost reduction preview in CastManaDialog and submits the reduced payment', async () => {
      const { gate, payCost, commitToStack } = setup({
        mana: { u: 1, g: 1 },
        payCostImpl: (_gameId, params, onResult) => {
          if (params.preview) {
            onResult({
              status: 'plan',
              plan: makePayCostPlan({
                status: 'forced',
                paid: false,
                cost: '1 U',
                baseCost: '2 U',
                pool: { w: 0, u: 1, b: 0, r: 0, g: 1, c: 0 },
                spend: { w: 0, u: 1, b: 0, r: 0, g: 1, c: 0 },
                adjustments: [{ cardId: 90, cardName: 'Goblin Electromancer', raise: false }],
              }),
            });
            return;
          }
          onResult({ status: 'plan', plan: makePayCostPlan({ paid: true }) });
        },
      });
      const commit = commitToStack(19, 219, 'Fierce Guardianship');

      act(() => gate().gateMove(move({ cardsToMove: { card: [{ cardId: 19 }] } }), commit));

      await waitFor(() => expect(payCost).toHaveBeenCalledWith(
        1,
        expect.objectContaining({ cardId: 19, zone: 'hand', preview: true }),
        expect.any(Function),
      ));
      await waitFor(() => expect(screen.getByTestId('cast-mana-base-cost')).toBeInTheDocument());
      expect(screen.getByTestId('cast-mana-adjustments')).toHaveTextContent('CastManaDialog.reducedBy');

      fireEvent.click(screen.getByRole('button', { name: 'CastManaDialog.payAndCast' }));
      await waitFor(() => expect(payCost).toHaveBeenCalledWith(
        1,
        expect.objectContaining({
          cardId: 219,
          payment: { w: 0, u: 1, b: 0, r: 0, g: 1, c: 0 },
        }),
        expect.any(Function),
      ));
    });

    it('re-queries server preview with x when X changes in CastManaDialog and submits reduced cost + x', async () => {
      const { gate, payCost, commitToStack } = setup({
        mana: { g: 1, u: 2 },
        payCostImpl: (_gameId, params, onResult) => {
          if (params.preview) {
            const xVal = params.x ?? 0;
            const totalGeneric = Math.max(0, xVal - 1);
            onResult({
              status: 'plan',
              plan: makePayCostPlan({
                status: totalGeneric <= 2 ? 'forced' : 'insufficient',
                paid: false,
                cost: totalGeneric > 0 ? `${totalGeneric} G` : 'G',
                baseCost: xVal > 0 ? `${xVal} G` : 'X G',
                xPaid: params.x,
                pool: { w: 0, u: 2, b: 0, r: 0, g: 1, c: 0 },
                spend: { w: 0, u: Math.min(2, totalGeneric), b: 0, r: 0, g: 1, c: 0 },
                shortfall: Math.max(0, totalGeneric - 2),
                adjustments: [{ cardId: 91, cardName: 'Gargos, Vicious Watcher', raise: false }],
              }),
            });
            return;
          }
          onResult({ status: 'plan', plan: makePayCostPlan({ paid: true }) });
        },
      });
      const commit = commitToStack(23, 323, 'Goldvein Hydra');

      act(() => gate().gateMove(move({ cardsToMove: { card: [{ cardId: 23 }] } }), commit));
      await waitFor(() => expect(screen.getByTestId('cast-mana-adjustments')).toHaveTextContent('CastManaDialog.reducedBy'));

      fireEvent.change(screen.getByLabelText('CastManaDialog.xLabel'), { target: { value: '3' } });
      await waitFor(() => expect(payCost).toHaveBeenCalledWith(
        1,
        expect.objectContaining({ cardId: 23, zone: 'hand', preview: true, x: 3 }),
        expect.any(Function),
      ));
      await waitFor(() =>
        expect(within(screen.getByTestId('cast-mana-dialog')).getByRole('status')).toHaveTextContent(
          'CastManaDialog.readyWithX',
        ));

      fireEvent.click(screen.getByRole('button', { name: 'CastManaDialog.payAndCast' }));
      await waitFor(() => expect(payCost).toHaveBeenCalledWith(
        1,
        expect.objectContaining({
          cardId: 323,
          x: 3,
          payment: { w: 0, u: 2, b: 0, r: 0, g: 1, c: 0 },
        }),
        expect.any(Function),
      ));
    });

    it('opens CastManaDialog for an X spell even when pool matches fixed pips exactly and forwards x', async () => {
      const { gate, payCost, commitToStack } = setup({ mana: { g: 1 } });
      const commit = commitToStack(23, 423, 'Goldvein Hydra');

      act(() => gate().gateMove(move({ cardsToMove: { card: [{ cardId: 23 }] } }), commit));

      expect(screen.getByTestId('cast-mana-dialog')).toBeInTheDocument();
      expect(payCost.mock.calls.filter(([, p]) => !p.preview)).toHaveLength(0);

      fireEvent.click(screen.getByRole('button', { name: 'CastManaDialog.payAndCast' }));
      await waitFor(() => expect(payCost).toHaveBeenCalledWith(
        1,
        expect.objectContaining({
          cardId: 423,
          x: 0,
          payment: { w: 0, u: 0, b: 0, r: 0, g: 1, c: 0 },
        }),
        expect.any(Function),
      ));
    });

    it('pre-fills a valid reduced spend when server preview returns needsChoice with zero spend', async () => {
      const { gate, payCost, commitToStack } = setup({
        mana: { w: 1, u: 1, g: 1, r: 1 },
        payCostImpl: (_gameId, params, onResult) => {
          if (params.preview) {
            onResult({
              status: 'plan',
              plan: makePayCostPlan({
                status: 'needsChoice',
                paid: false,
                cost: '1 U',
                baseCost: '2 U',
                pool: { w: 1, u: 1, b: 0, r: 1, g: 1, c: 0 },
                spend: { w: 0, u: 0, b: 0, r: 0, g: 0, c: 0 },
                adjustments: [{ cardId: 90, cardName: 'Goblin Electromancer', raise: false }],
              }),
            });
            return;
          }
          onResult({ status: 'plan', plan: makePayCostPlan({ paid: true }) });
        },
      });
      const commit = commitToStack(19, 419, 'Fierce Guardianship');

      act(() => gate().gateMove(move({ cardsToMove: { card: [{ cardId: 19 }] } }), commit));

      await waitFor(() => expect(screen.getByTestId('cast-mana-adjustments')).toHaveTextContent('CastManaDialog.reducedBy'));
      expect(within(screen.getByTestId('cast-mana-dialog')).getByRole('status')).toHaveTextContent('CastManaDialog.ready');

      fireEvent.click(screen.getByRole('button', { name: 'CastManaDialog.payAndCast' }));
      await waitFor(() => {
        const submitCall = payCost.mock.calls.find(([, p]) => !p.preview && p.cardId === 419);
        expect(submitCall).toBeDefined();
        const payment = submitCall![1].payment!;
        expect(payment.u).toBe(1);
        expect((payment.w ?? 0) + (payment.u ?? 0) + (payment.b ?? 0) + (payment.r ?? 0) + (payment.g ?? 0) + (payment.c ?? 0)).toBe(2);
      });
    });

    it('targets the cast spell (not a same-named SpellCast trigger token above it) when sending Command_PayCost', async () => {
      const { gate, payCost, store } = setup({ mana: { g: 2, u: 3 } });

      const commitWithSelfTrigger = vi.fn((callbacks?: MoveCommitCallbacks) => {
        store.dispatch(games.Actions.cardMovedBetweenZones({
          gameId: 1,
          fromPlayerId: 1,
          fromZone: ZoneName.HAND,
          fromCardId: 24,
          toPlayerId: 1,
          toZone: ZoneName.STACK,
          card: makeCard({ id: 524, name: 'Genesis Hydra', destroyOnZoneChange: false }),
        }));
        // Servatrice fires Genesis Hydra's SpellCast trigger during Command_MoveCard, putting a
        // same-named trigger offer token on top of the stack above the spell itself.
        store.dispatch(games.Actions.tokenCreated({
          gameId: 1,
          playerId: 1,
          data: {
            zoneName: ZoneName.STACK,
            cardId: 525,
            cardName: 'Genesis Hydra',
            x: -1,
            y: 0,
            faceDown: false,
            color: '',
            pt: '',
            annotation: 'When you cast...',
            destroyOnZoneChange: true,
            cardProviderId: '',
            abilityToken: true,
            abilitySourceId: 524,
            abilityIndex: -1,
          } as never,
        }));
        callbacks?.onSuccess?.();
      });

      act(() => gate().gateMove(move({ cardsToMove: { card: [{ cardId: 24 }] } }), commitWithSelfTrigger));
      fireEvent.change(screen.getByLabelText('CastManaDialog.xLabel'), { target: { value: '3' } });
      fireEvent.click(screen.getByRole('button', { name: 'CastManaDialog.payAndCast' }));

      await waitFor(() => expect(payCost).toHaveBeenCalledWith(
        1,
        expect.objectContaining({
          cardId: 524,
          x: 3,
          payment: { w: 0, u: 3, b: 0, r: 0, g: 2, c: 0 },
        }),
        expect.any(Function),
      ));
      expect(payCost.mock.calls.filter(([, p]) => !p.preview && p.cardId === 525)).toHaveLength(0);
    });
  });

  describe('one shared cost panel', () => {
    it('hands the cast panel over to the server plan in place, keeping the chosen X', async () => {
      const { gate, payCost, commitToStack } = setup({
        mana: { g: 1, u: 3 },
        payCostImpl: (_gameId, params, onResult) => {
          if (params.payment) {
            onResult({
              status: 'plan',
              plan: makePayCostPlan({
                status: 'needsChoice',
                paid: false,
                cost: '2 G',
                baseCost: 'X G',
                xPaid: 3,
                pool: { w: 0, u: 3, b: 0, r: 0, g: 1, c: 0 },
                spend: { w: 0, u: 3, b: 0, r: 0, g: 1, c: 0 },
                restrictedPool: { w: 0, u: 0, b: 0, r: 0, g: 2, c: 0 },
                restrictionRefusals: ['2 G from Ancient Ziggurat pay only for creature spells'],
              }),
            });
            return;
          }
          onResult({
            status: 'plan',
            plan: makePayCostPlan({ status: 'needsChoice', paid: false, cost: '1 G', baseCost: 'X G' }),
          });
        },
      });
      const commit = commitToStack(23, 223, 'Goldvein Hydra');

      act(() => gate().gateMove(move({ cardsToMove: { card: [{ cardId: 23 }] } }), commit));
      expect(screen.getByTestId('cast-mana-dialog')).toHaveAttribute('data-cost-panel');

      fireEvent.change(screen.getByLabelText('CastManaDialog.xLabel'), { target: { value: '3' } });
      fireEvent.click(screen.getByRole('button', { name: 'CastManaDialog.payAndCast' }));

      await waitFor(() => expect(screen.getByTestId('pay-cost-dialog')).toBeInTheDocument());
      expect(screen.queryByTestId('cast-mana-dialog')).not.toBeInTheDocument();
      expect(document.querySelectorAll('[data-cost-panel]')).toHaveLength(1);
      expect(screen.getByRole('spinbutton')).toHaveValue(3);
      expect(payCost).toHaveBeenCalledWith(
        1,
        expect.objectContaining({ cardId: 223, x: 3 }),
        expect.any(Function),
      );
    });
  });
});

describe('a cast the rules forbid (autotrice#2106)', () => {
  const REASON = 'Archon of Valor\'s Reach: spells of the chosen type (enchantment) can\'t be cast';

  function castRestricted(cardName: string) {
    return games.Actions.gameLogNotice({
      gameId: 1,
      playerId: 1,
      noticeType: Event_GameLogNotice_NoticeType.CAST_RESTRICTED,
      details: { cardId: 1, cardName, zoneName: '', value: 0, reason: REASON },
    });
  }

  it('sends the spell back and pays nothing when the move to the stack posts CAST_RESTRICTED', () => {
    const ctx = setup({ mana: { g: 2 } });
    // The server posts the notice with the move, before the move's answer.
    const commit = vi.fn((callbacks?: MoveCommitCallbacks) => {
      ctx.store.dispatch(games.Actions.cardMovedBetweenZones({
        gameId: 1,
        fromPlayerId: 1,
        fromZone: ZoneName.HAND,
        fromCardId: 11,
        toPlayerId: 1,
        toZone: ZoneName.STACK,
        card: makeCard({ id: 205, name: 'Llanowar Elves' }),
      }));
      ctx.store.dispatch(castRestricted('Llanowar Elves'));
      callbacks?.onSuccess?.();
    });

    act(() => ctx.gate().gateMove(move({ cardsToMove: { card: [{ cardId: 11 }] } }), commit));

    expect(commit).toHaveBeenCalledOnce();
    expect(ctx.payCost.mock.calls.filter(([, p]) => !p.preview)).toHaveLength(0);
    expect(ctx.incCounter).not.toHaveBeenCalled();
    expect(ctx.moveCard).toHaveBeenCalledWith(1, expect.objectContaining({
      startPlayerId: 1,
      startZone: ZoneName.STACK,
      cardsToMove: { card: [{ cardId: 205 }] },
      targetPlayerId: 1,
      targetZone: ZoneName.HAND,
    }));
    expect(screen.getByTestId('cast-refused-reason')).toHaveTextContent(REASON);

    // The header's close and the footer's OK both dismiss it.
    fireEvent.click(screen.getAllByRole('button', { name: 'PayCostDialog.castRefusedClose' })[1]);
    expect(screen.queryByTestId('cast-refused-panel')).not.toBeInTheDocument();
  });

  it('sends the spell back and deducts nothing when the server refuses the chosen payment and says why', () => {
    let dispatchNotice: () => void = () => {};
    const ctx = setup({
      mana: { g: 2 },
      payCostsAutomatically: false,
      payCostImpl: (_gameId, params, onResult) => {
        if (params.preview) {
          onResult({ status: 'plan', plan: makePayCostPlan({ paid: false }) });
          return;
        }
        // The refusal's CAST_RESTRICTED notice arrives before the refused answer.
        dispatchNotice();
        onResult({ status: 'refused' });
      },
    });
    dispatchNotice = () => ctx.store.dispatch(castRestricted('Llanowar Elves'));
    const commit = ctx.commitToStack(11, 205, 'Llanowar Elves');

    act(() => ctx.gate().gateMove(move({ cardsToMove: { card: [{ cardId: 11 }] } }), commit));
    fireEvent.click(screen.getByRole('button', { name: 'CastManaDialog.payAndCast' }));

    expect(commit).toHaveBeenCalledOnce();
    expect(ctx.incCounter).not.toHaveBeenCalled();
    expect(ctx.moveCard).toHaveBeenCalledWith(1, expect.objectContaining({
      startZone: ZoneName.STACK,
      cardsToMove: { card: [{ cardId: 205 }] },
      targetZone: ZoneName.HAND,
    }));
    expect(screen.getByTestId('cast-refused-reason')).toHaveTextContent(REASON);
  });

  it('returns a refused commander cast to the command zone', () => {
    const ctx = setup({
      mana: { w: 1, u: 1, b: 1, r: 1, g: 1 },
      commandZoneCards: [{ id: 40, name: 'Tom Bombadil' }],
    });
    const commit = vi.fn((callbacks?: MoveCommitCallbacks) => {
      ctx.store.dispatch(games.Actions.cardMovedBetweenZones({
        gameId: 1,
        fromPlayerId: 1,
        fromZone: 'command',
        fromCardId: 40,
        toPlayerId: 1,
        toZone: ZoneName.STACK,
        card: makeCard({ id: 240, name: 'Tom Bombadil' }),
      }));
      ctx.store.dispatch(castRestricted('Tom Bombadil'));
      callbacks?.onSuccess?.();
    });

    act(() => ctx.gate().gateMove(move({ startZone: 'command', cardsToMove: { card: [{ cardId: 40 }] } }), commit));

    expect(commit).toHaveBeenCalledOnce();
    expect(ctx.moveCard).toHaveBeenCalledWith(1, expect.objectContaining({
      startZone: ZoneName.STACK,
      cardsToMove: { card: [{ cardId: 240 }] },
      targetZone: 'command',
    }));
  });

  it('ignores a CAST_RESTRICTED notice from before the cast and still deducts a refused chosen payment', () => {
    const ctx = setup({
      mana: { g: 2 },
      payCostsAutomatically: false,
      payCostImpl: (_gameId, params, onResult) => {
        if (params.preview) {
          onResult({ status: 'plan', plan: makePayCostPlan({ paid: false }) });
          return;
        }
        onResult({ status: 'refused' });
      },
    });
    act(() => {
      ctx.store.dispatch(castRestricted('Llanowar Elves'));
    });
    const commit = ctx.commitToStack(11, 205, 'Llanowar Elves');

    act(() => ctx.gate().gateMove(move({ cardsToMove: { card: [{ cardId: 11 }] } }), commit));
    fireEvent.click(screen.getByRole('button', { name: 'CastManaDialog.payAndCast' }));

    expect(ctx.moveCard).not.toHaveBeenCalled();
    expect(ctx.incCounter).toHaveBeenCalled();
    expect(screen.queryByTestId('cast-refused-panel')).not.toBeInTheDocument();
  });
  /** A commit that moves the card onto the stack and, like the server, posts CAST_RESTRICTED before answering. */
  function commitRestricted(
    ctx: ReturnType<typeof setup>,
    fromCardId: number,
    stackCardId: number,
    name: string,
  ) {
    return vi.fn((callbacks?: MoveCommitCallbacks) => {
      ctx.store.dispatch(games.Actions.cardMovedBetweenZones({
        gameId: 1,
        fromPlayerId: 1,
        fromZone: ZoneName.HAND,
        fromCardId,
        toPlayerId: 1,
        toZone: ZoneName.STACK,
        card: makeCard({ id: stackCardId, name }),
      }));
      ctx.store.dispatch(castRestricted(name));
      callbacks?.onSuccess?.();
    });
  }

  it('sends a forbidden zero-cost spell back too', () => {
    const ctx = setup({ mana: { g: 1 } });
    const commit = commitRestricted(ctx, 25, 225, 'Ornithopter');

    act(() => ctx.gate().gateMove(move({ cardsToMove: { card: [{ cardId: 25 }] } }), commit));

    expect(commit).toHaveBeenCalledOnce();
    expect(ctx.incCounter).not.toHaveBeenCalled();
    expect(ctx.moveCard).toHaveBeenCalledWith(1, expect.objectContaining({
      startZone: ZoneName.STACK,
      cardsToMove: { card: [{ cardId: 225 }] },
      targetZone: ZoneName.HAND,
    }));
    expect(screen.getByTestId('cast-refused-reason')).toHaveTextContent(REASON);
  });

  it('sends a forbidden spell cast without paying back', () => {
    const ctx = setup({ mana: { u: 2 } });
    const commit = commitRestricted(ctx, 11, 211, 'Llanowar Elves');

    act(() => ctx.gate().gateMove(move({ cardsToMove: { card: [{ cardId: 11 }] } }), commit));
    fireEvent.click(screen.getByRole('button', { name: 'CastManaDialog.castFree' }));

    expect(commit).toHaveBeenCalledOnce();
    expect(ctx.moveCard).toHaveBeenCalledWith(1, expect.objectContaining({
      startZone: ZoneName.STACK,
      cardsToMove: { card: [{ cardId: 211 }] },
      targetZone: ZoneName.HAND,
    }));
    expect(screen.getByTestId('cast-refused-reason')).toHaveTextContent(REASON);
  });

  it('leaves a zero-cost spell on the stack when no restriction was posted', () => {
    const ctx = setup({ mana: { g: 1 } });
    const commit = ctx.commitToStack(25, 225, 'Ornithopter');

    act(() => ctx.gate().gateMove(move({ cardsToMove: { card: [{ cardId: 25 }] } }), commit));

    expect(commit).toHaveBeenCalledOnce();
    expect(ctx.moveCard).not.toHaveBeenCalled();
    expect(screen.queryByTestId('cast-refused-panel')).not.toBeInTheDocument();
  });

  it('sends the spell back when the PayCostDialog payment is refused with a CAST_RESTRICTED notice', async () => {
    let dispatchNotice: () => void = () => {};
    const needsChoice = makePayCostPlan({
      status: 'needsChoice',
      paid: false,
      cost: '2 G',
      baseCost: '2 G',
      pool: { w: 0, u: 0, b: 0, r: 0, g: 3, c: 0 },
      spend: { w: 0, u: 0, b: 0, r: 0, g: 3, c: 0 },
    });
    const ctx = setup({
      mana: { g: 3 },
      payCostImpl: (_gameId, params, onResult) => {
        if (params.payment) {
          // A timing refusal: the notice arrives before the refused answer.
          dispatchNotice();
          onResult({ status: 'refused' });
          return;
        }
        onResult({ status: 'plan', plan: needsChoice });
      },
    });
    dispatchNotice = () => ctx.store.dispatch(castRestricted('Cultivate'));
    const commit = ctx.commitToStack(12, 301, 'Cultivate');

    act(() => ctx.gate().gateMove(move({ cardsToMove: { card: [{ cardId: 12 }] } }), commit));
    await waitFor(() => expect(screen.getByTestId('pay-cost-dialog')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: 'PayCostDialog.confirmAnyway' }));

    expect(ctx.incCounter).not.toHaveBeenCalled();
    expect(ctx.moveCard).toHaveBeenCalledWith(1, expect.objectContaining({
      startZone: ZoneName.STACK,
      cardsToMove: { card: [{ cardId: 301 }] },
      targetZone: ZoneName.HAND,
    }));
    expect(screen.getByTestId('cast-refused-reason')).toHaveTextContent(REASON);
  });

  it('keeps the PayCostDialog refusal message when no CAST_RESTRICTED notice came with it', async () => {
    const needsChoice = makePayCostPlan({ status: 'needsChoice', paid: false, cost: '2 G', baseCost: '2 G' });
    const ctx = setup({
      mana: { g: 3 },
      payCostImpl: (_gameId, params, onResult) => {
        onResult(params.payment ? { status: 'refused' } : { status: 'plan', plan: needsChoice });
      },
    });
    const commit = ctx.commitToStack(12, 301, 'Cultivate');

    act(() => ctx.gate().gateMove(move({ cardsToMove: { card: [{ cardId: 12 }] } }), commit));
    await waitFor(() => expect(screen.getByTestId('pay-cost-dialog')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: 'PayCostDialog.confirmAnyway' }));

    expect(ctx.moveCard).not.toHaveBeenCalled();
    expect(screen.getByTestId('pay-cost-dialog')).toHaveTextContent('PayCostDialog.refused');
  });
});
