import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { create } from '@bufbuild/protobuf';
import { describe, expect, it, vi } from 'vitest';

import { games } from '@autotrice/data';
import { makeCard, makeCounter, makeZoneEntry } from '@autotrice/data/testing';
import { ZoneName, type CardAltCost, type GameCommands } from '@autotrice/sockatrice';
import {
  Command_MoveCard_Intent,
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
  CAST_REFUSAL_FALLBACK_MS,
  ManaCastGateProvider,
  useManaCastGate,
  useManaCastGateController,
  type ManaCastGate,
  type MoveCommitCallbacks,
} from './ManaCastGateContext';
import { usePlayerZoneCommands } from './GameBoardCell/usePlayerZoneCommands';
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
  ['Mosswood Dreadknight', {
    typeLine: 'Creature — Human Knight // Sorcery — Adventure',
    manaCost: '{1}{B}',
    layout: 'adventure',
    faces: [
      { name: 'Mosswood Dreadknight', manaCost: '{1}{B}', typeLine: 'Creature — Human Knight' },
      { name: 'Dread Whispers', manaCost: '{1}{B}', typeLine: 'Sorcery — Adventure' },
    ],
  }],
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
          makeCard({ id: 26, name: 'Mosswood Dreadknight' }),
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
  let zoneCommands: ReturnType<typeof usePlayerZoneCommands>;
  function Probe() {
    exposedGate = useManaCastGate();
    zoneCommands = usePlayerZoneCommands(1);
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
    zoneCommands: () => zoneCommands!,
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

  it('asks for no payment when a commander is put onto the battlefield, not cast', () => {
    const { zoneCommands, moveCard, payCost } = setup({ commandZoneCards: [{ id: 99, name: 'Tom Bombadil' }], commanderTax: 2 });

    act(() => zoneCommands().moveCards('command', [99], { zone: ZoneName.TABLE, index: 'end' }));
    expect(screen.getByTestId('cast-mana-dialog')).toBeInTheDocument();
    expect(moveCard).not.toHaveBeenCalled();

    act(() => zoneCommands().moveCards('command', [99], { zone: ZoneName.TABLE, index: 'end', notCast: true }));
    expect(moveCard).toHaveBeenCalledOnce();
    expect(moveCard.mock.calls[0][1]).not.toHaveProperty('intent');
    expect(payCost).not.toHaveBeenCalled();
  });

  it.each([true, false])(
    'a commander played straight onto the battlefield is cast, one put there is not (automated card effects: %s)',
    (automateCardEffects) => {
      const { zoneCommands, moveCard } = setup({
        automateCardEffects,
        mana: { w: 1, u: 1, b: 1, r: 1, g: 1 },
        commandZoneCards: [{ id: 99, name: 'Tom Bombadil' }],
      });

      act(() => zoneCommands().move(move({
        startZone: 'command', cardsToMove: { card: [{ cardId: 99 }] }, targetPlayerId: 1, targetZone: ZoneName.TABLE,
      })));
      expect(moveCard).toHaveBeenCalledOnce();
      expect(moveCard.mock.calls[0][1]).toMatchObject({ targetZone: ZoneName.TABLE, intent: Command_MoveCard_Intent.CAST });

      act(() => zoneCommands().moveCards('command', [99], { zone: ZoneName.TABLE, index: 'end', notCast: true }));
      expect(moveCard).toHaveBeenCalledTimes(2);
      expect(moveCard.mock.calls[1][1]).not.toHaveProperty('intent');
    },
  );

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

  it.each([
    ['Dread Whispers', { activeFace: 'Dread Whispers', asLand: false, asSpell: true }],
    ['Mosswood Dreadknight', { activeFace: 'Mosswood Dreadknight', asLand: false }],
  ])('marks %s picked for a play aimed at the battlefield with the zone it belongs in (autotrice#2585)', (face, play) => {
    const { gate } = setup({ mana: { b: 2 } });
    const commit = vi.fn();
    act(() => gate().gateMove(move({ cardsToMove: { card: [{ cardId: 26 }] }, targetZone: ZoneName.TABLE }), commit));
    fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${face}`) }));
    fireEvent.click(screen.getByRole('button', { name: 'CastManaDialog.castFree' }));
    expect(commit.mock.calls[0][1]).toEqual(play);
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

  /** The server's CAST_RESTRICTED notice: posted under the caster's id and naming the spell on the stack. */
  function castRestricted(cardName: string, cardId: number, playerId = 1) {
    return games.Actions.gameLogNotice({
      gameId: 1,
      playerId,
      noticeType: Event_GameLogNotice_NoticeType.CAST_RESTRICTED,
      details: { cardId, cardName, zoneName: '', value: 0, reason: REASON },
    });
  }

  /** A commit that moves the card onto the stack and, like the server, posts @p notices before answering. */
  function commitWith(
    ctx: ReturnType<typeof setup>,
    { from, fromZone = ZoneName.HAND, stackCardId, name, faceDown = false, notices = [], extra }: {
      from: number;
      fromZone?: string;
      stackCardId: number;
      name: string;
      faceDown?: boolean;
      notices?: ReturnType<typeof castRestricted>[];
      extra?: () => void;
    },
  ) {
    return vi.fn((callbacks?: MoveCommitCallbacks) => {
      ctx.store.dispatch(games.Actions.cardMovedBetweenZones({
        gameId: 1,
        fromPlayerId: 1,
        fromZone,
        fromCardId: from,
        toPlayerId: 1,
        toZone: ZoneName.STACK,
        card: makeCard({ id: stackCardId, name, faceDown }),
      }));
      extra?.();
      for (const notice of notices) {
        ctx.store.dispatch(notice);
      }
      callbacks?.onSuccess?.();
    });
  }

  const sendBack = () => fireEvent.click(screen.getByRole('button', { name: 'PayCostDialog.castRefusedReturn' }));
  const keep = () => fireEvent.click(screen.getAllByRole('button', { name: 'PayCostDialog.castRefusedKeep' })[1]);

  it('pays nothing when the move posts CAST_RESTRICTED, and sends the spell back when asked', () => {
    const ctx = setup({ mana: { g: 2 } });
    const commit = commitWith(ctx, {
      from: 11, stackCardId: 205, name: 'Llanowar Elves', notices: [castRestricted('Llanowar Elves', 205)],
    });

    act(() => ctx.gate().gateMove(move({ cardsToMove: { card: [{ cardId: 11 }] } }), commit));

    expect(commit).toHaveBeenCalledOnce();
    expect(ctx.payCost.mock.calls.filter(([, p]) => !p.preview)).toHaveLength(0);
    expect(ctx.incCounter).not.toHaveBeenCalled();
    expect(screen.getByTestId('cast-refused-reason')).toHaveTextContent(REASON);
    expect(ctx.moveCard).not.toHaveBeenCalled();

    sendBack();

    expect(ctx.moveCard).toHaveBeenCalledWith(1, expect.objectContaining({
      startPlayerId: 1,
      startZone: ZoneName.STACK,
      cardsToMove: { card: [{ cardId: 205 }] },
      targetPlayerId: 1,
      targetZone: ZoneName.HAND,
      x: -1,
    }), undefined, expect.any(Object));
    expect(screen.queryByTestId('cast-refused-panel')).not.toBeInTheDocument();
  });

  it('keeps the spell on the stack when the caster chooses to', () => {
    const ctx = setup({ mana: { g: 2 } });
    const commit = commitWith(ctx, {
      from: 11, stackCardId: 205, name: 'Llanowar Elves', notices: [castRestricted('Llanowar Elves', 205)],
    });

    act(() => ctx.gate().gateMove(move({ cardsToMove: { card: [{ cardId: 11 }] } }), commit));
    keep();

    expect(ctx.moveCard).not.toHaveBeenCalled();
    expect(ctx.incCounter).not.toHaveBeenCalled();
    expect(screen.queryByTestId('cast-refused-panel')).not.toBeInTheDocument();
  });

  it('ignores a notice about another card or another player', () => {
    const ctx = setup({ mana: { g: 2 } });
    const commit = commitWith(ctx, {
      from: 11,
      stackCardId: 205,
      name: 'Llanowar Elves',
      notices: [castRestricted('Llanowar Elves', 999), castRestricted('Llanowar Elves', 205, 2)],
    });

    act(() => ctx.gate().gateMove(move({ cardsToMove: { card: [{ cardId: 11 }] } }), commit));

    expect(screen.queryByTestId('cast-refused-panel')).not.toBeInTheDocument();
    expect(ctx.moveCard).not.toHaveBeenCalled();
  });

  it('never refuses a face-down cast over a notice', () => {
    const ctx = setup({ mana: { w: 3 } });
    const commit = commitWith(ctx, {
      from: 16, stackCardId: 216, name: 'Exalted Angel', faceDown: true,
      notices: [castRestricted('Exalted Angel', 216)],
    });

    act(() => ctx.gate().gateMove(move({ cardsToMove: { card: [{ cardId: 16, faceDown: true }] } }), commit));

    expect(commit).toHaveBeenCalledOnce();
    expect(screen.queryByTestId('cast-refused-panel')).not.toBeInTheDocument();
    expect(ctx.moveCard).not.toHaveBeenCalled();
  });

  it('pays nothing when the automatic payment is refused with a notice, and leaves the choice to the caster', async () => {
    let dispatchNotice: () => void = () => {};
    const ctx = setup({
      mana: { g: 2 },
      payCostImpl: (_gameId, params, onResult) => {
        if (params.preview) {
          onResult({ status: 'plan', plan: makePayCostPlan({ paid: false }) });
          return;
        }
        // A timing refusal: the notice arrives before the refused answer.
        dispatchNotice();
        onResult({ status: 'refused' });
      },
    });
    dispatchNotice = () => ctx.store.dispatch(castRestricted('Llanowar Elves', 205));
    const commit = ctx.commitToStack(11, 205, 'Llanowar Elves');

    act(() => ctx.gate().gateMove(move({ cardsToMove: { card: [{ cardId: 11 }] } }), commit));

    await waitFor(() => expect(screen.getByTestId('cast-refused-reason')).toHaveTextContent(REASON));
    expect(ctx.incCounter).not.toHaveBeenCalled();
    // Never sent back on its own: a timing refusal must not bounce the spell.
    expect(ctx.moveCard).not.toHaveBeenCalled();
    keep();
    expect(ctx.moveCard).not.toHaveBeenCalled();
  });

  it('deducts nothing when the chosen payment is refused with a notice', () => {
    let dispatchNotice: () => void = () => {};
    const ctx = setup({
      mana: { g: 2 },
      payCostsAutomatically: false,
      payCostImpl: (_gameId, params, onResult) => {
        if (params.preview) {
          onResult({ status: 'plan', plan: makePayCostPlan({ paid: false }) });
          return;
        }
        dispatchNotice();
        onResult({ status: 'refused' });
      },
    });
    dispatchNotice = () => ctx.store.dispatch(castRestricted('Llanowar Elves', 205));
    const commit = ctx.commitToStack(11, 205, 'Llanowar Elves');

    act(() => ctx.gate().gateMove(move({ cardsToMove: { card: [{ cardId: 11 }] } }), commit));
    fireEvent.click(screen.getByRole('button', { name: 'CastManaDialog.payAndCast' }));

    expect(commit).toHaveBeenCalledOnce();
    expect(ctx.incCounter).not.toHaveBeenCalled();
    expect(screen.getByTestId('cast-refused-reason')).toHaveTextContent(REASON);
    sendBack();
    expect(ctx.moveCard).toHaveBeenCalledWith(1, expect.objectContaining({
      cardsToMove: { card: [{ cardId: 205 }] },
      targetZone: ZoneName.HAND,
    }), undefined, expect.any(Object));
  });

  it('still deducts a refused chosen payment when no notice came with it, even after an older notice', () => {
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
      ctx.store.dispatch(castRestricted('Llanowar Elves', 205));
    });
    const commit = ctx.commitToStack(11, 205, 'Llanowar Elves');

    act(() => ctx.gate().gateMove(move({ cardsToMove: { card: [{ cardId: 11 }] } }), commit));
    fireEvent.click(screen.getByRole('button', { name: 'CastManaDialog.payAndCast' }));

    expect(ctx.incCounter).toHaveBeenCalled();
    expect(screen.queryByTestId('cast-refused-panel')).not.toBeInTheDocument();
  });

  /** A refused Tom Bombadil cast from the command zone; the move raises the tax from 2 to 4 as the server does. */
  function refusedCommanderCast() {
    const ctx = setup({
      mana: { w: 1, u: 1, b: 1, r: 1, g: 3 },
      commandZoneCards: [{ id: 40, name: 'Tom Bombadil' }],
      commanderTax: 2,
    });
    const commit = commitWith(ctx, {
      from: 40,
      fromZone: 'command',
      stackCardId: 240,
      name: 'Tom Bombadil',
      notices: [castRestricted('Tom Bombadil', 240)],
      extra: () => ctx.store.dispatch(games.Actions.counterSet({
        gameId: 1,
        playerId: 1,
        data: create(Event_SetCounterSchema, { counterId: 21, value: 4 }),
      })),
    });
    act(() => ctx.gate().gateMove(move({ startZone: 'command', cardsToMove: { card: [{ cardId: 40 }] } }), commit));
    return ctx;
  }

  it('sends a refused commander back to the command zone and takes back the tax once the move succeeded', () => {
    const ctx = refusedCommanderCast();
    let succeed: (() => void) | undefined;
    ctx.moveCard.mockImplementation((_gameId, _params, _judge, options) => {
      succeed = options?.onSuccess as (() => void) | undefined;
    });

    sendBack();

    expect(ctx.moveCard).toHaveBeenCalledWith(1, expect.objectContaining({
      startZone: ZoneName.STACK,
      cardsToMove: { card: [{ cardId: 240 }] },
      targetZone: 'command',
    }), undefined, expect.any(Object));
    // Not before the server took the move.
    expect(ctx.incCounter).not.toHaveBeenCalled();
    act(() => succeed?.());
    expect(ctx.incCounter).toHaveBeenCalledOnce();
    expect(ctx.incCounter).toHaveBeenCalledWith(1, { counterId: 21, delta: -2 }, expect.any(Object));
  });

  it('keeps the commander tax when the move back fails', () => {
    const ctx = refusedCommanderCast();
    ctx.moveCard.mockImplementation((_gameId, _params, _judge, options) => {
      (options?.onError as ((code: number) => void) | undefined)?.(0);
    });

    sendBack();

    expect(ctx.moveCard).toHaveBeenCalledOnce();
    expect(ctx.incCounter).not.toHaveBeenCalled();
  });

  it('leaves a spell that already left the stack alone, tax included', () => {
    const ctx = refusedCommanderCast();
    // Countered (or resolved) while the panel was open.
    act(() => {
      ctx.store.dispatch(games.Actions.cardMovedBetweenZones({
        gameId: 1,
        fromPlayerId: 1,
        fromZone: ZoneName.STACK,
        fromCardId: 240,
        toPlayerId: 1,
        toZone: ZoneName.GRAVE,
        card: makeCard({ id: 241, name: 'Tom Bombadil' }),
      }));
    });

    sendBack();

    expect(ctx.moveCard).not.toHaveBeenCalled();
    expect(ctx.incCounter).not.toHaveBeenCalled();
    expect(screen.queryByTestId('cast-refused-panel')).not.toBeInTheDocument();
  });

  it('queues a second refusal behind the first', () => {
    const ctx = setup({ mana: { g: 5 } });
    const first = commitWith(ctx, {
      from: 11, stackCardId: 205, name: 'Llanowar Elves', notices: [castRestricted('Llanowar Elves', 205)],
    });
    const second = commitWith(ctx, {
      from: 12, stackCardId: 301, name: 'Cultivate', notices: [castRestricted('Cultivate', 301)],
    });

    act(() => ctx.gate().gateMove(move({ cardsToMove: { card: [{ cardId: 11 }] } }), first));
    act(() => ctx.gate().gateMove(move({ cardsToMove: { card: [{ cardId: 12 }] } }), second));

    sendBack();
    expect(ctx.moveCard).toHaveBeenLastCalledWith(1, expect.objectContaining({
      cardsToMove: { card: [{ cardId: 205 }] },
    }), undefined, expect.any(Object));
    expect(screen.getByTestId('cast-refused-panel')).toBeInTheDocument();

    sendBack();
    expect(ctx.moveCard).toHaveBeenLastCalledWith(1, expect.objectContaining({
      cardsToMove: { card: [{ cardId: 301 }] },
    }), undefined, expect.any(Object));
    expect(screen.queryByTestId('cast-refused-panel')).not.toBeInTheDocument();
  });

  it('offers to send back a forbidden zero-cost spell', () => {
    const ctx = setup({ mana: { g: 1 } });
    const commit = commitWith(ctx, {
      from: 25, stackCardId: 225, name: 'Ornithopter', notices: [castRestricted('Ornithopter', 225)],
    });

    act(() => ctx.gate().gateMove(move({ cardsToMove: { card: [{ cardId: 25 }] } }), commit));
    sendBack();

    expect(ctx.incCounter).not.toHaveBeenCalled();
    expect(ctx.moveCard).toHaveBeenCalledWith(1, expect.objectContaining({
      cardsToMove: { card: [{ cardId: 225 }] },
      targetZone: ZoneName.HAND,
    }), undefined, expect.any(Object));
  });

  it('offers to send back a forbidden spell cast without paying', () => {
    const ctx = setup({ mana: { u: 2 } });
    const commit = commitWith(ctx, {
      from: 11, stackCardId: 211, name: 'Llanowar Elves', notices: [castRestricted('Llanowar Elves', 211)],
    });

    act(() => ctx.gate().gateMove(move({ cardsToMove: { card: [{ cardId: 11 }] } }), commit));
    fireEvent.click(screen.getByRole('button', { name: 'CastManaDialog.castFree' }));
    sendBack();

    expect(commit).toHaveBeenCalledOnce();
    expect(ctx.moveCard).toHaveBeenCalledWith(1, expect.objectContaining({
      cardsToMove: { card: [{ cardId: 211 }] },
      targetZone: ZoneName.HAND,
    }), undefined, expect.any(Object));
  });

  it('leaves a zero-cost spell alone when no restriction was posted', () => {
    const ctx = setup({ mana: { g: 1 } });
    const commit = ctx.commitToStack(25, 225, 'Ornithopter');

    act(() => ctx.gate().gateMove(move({ cardsToMove: { card: [{ cardId: 25 }] } }), commit));

    expect(commit).toHaveBeenCalledOnce();
    expect(screen.queryByTestId('cast-refused-panel')).not.toBeInTheDocument();
  });

  it('closes only this spell\'s PayCostDialog when its payment is refused with a notice', async () => {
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
          dispatchNotice();
          onResult({ status: 'refused' });
          return;
        }
        onResult({ status: 'plan', plan: needsChoice });
      },
    });
    dispatchNotice = () => ctx.store.dispatch(castRestricted('Cultivate', 301));
    const commit = ctx.commitToStack(12, 301, 'Cultivate');

    act(() => ctx.gate().gateMove(move({ cardsToMove: { card: [{ cardId: 12 }] } }), commit));
    await waitFor(() => expect(screen.getByTestId('pay-cost-dialog')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: 'PayCostDialog.confirmAnyway' }));

    expect(ctx.incCounter).not.toHaveBeenCalled();
    expect(screen.queryByTestId('pay-cost-dialog')).not.toBeInTheDocument();
    expect(screen.getByTestId('cast-refused-reason')).toHaveTextContent(REASON);
    sendBack();
    expect(ctx.moveCard).toHaveBeenCalledWith(1, expect.objectContaining({
      cardsToMove: { card: [{ cardId: 301 }] },
      targetZone: ZoneName.HAND,
    }), undefined, expect.any(Object));
  });

  it('keeps the PayCostDialog refusal message when no notice came with it', async () => {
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

  /** Lets the fallback's grace period run out. */
  async function afterGrace() {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, CAST_REFUSAL_FALLBACK_MS + 50));
    });
  }

  /** A cast that never went through the gate: the card lands on the stack and the server posts @p notices. */
  function castAroundGate(
    ctx: ReturnType<typeof setup>,
    { from, stackCardId, name, faceDown = false, notices }: {
      from: number; stackCardId: number; name: string; faceDown?: boolean; notices: ReturnType<typeof castRestricted>[];
    },
  ) {
    act(() => {
      ctx.store.dispatch(games.Actions.cardMovedBetweenZones({
        gameId: 1,
        fromPlayerId: 1,
        fromZone: ZoneName.HAND,
        fromCardId: from,
        toPlayerId: 1,
        toZone: ZoneName.STACK,
        card: makeCard({ id: stackCardId, name, faceDown }),
      }));
      for (const notice of notices) {
        ctx.store.dispatch(notice);
      }
    });
  }

  it('opens the refusal panel for a cast that went around the gate, without a send-back it cannot place', async () => {
    const ctx = setup({ mana: { g: 2 } });
    castAroundGate(ctx, { from: 11, stackCardId: 205, name: 'Llanowar Elves', notices: [castRestricted('Llanowar Elves', 205)] });

    expect(screen.queryByTestId('cast-refused-panel')).not.toBeInTheDocument();
    await afterGrace();

    expect(screen.getByTestId('cast-refused-reason')).toHaveTextContent(REASON);
    expect(screen.getByTestId('cast-refused-panel')).toHaveTextContent('PayCostDialog.castRefusedUnwatchedHint');
    expect(screen.queryByRole('button', { name: 'PayCostDialog.castRefusedReturn' })).not.toBeInTheDocument();

    fireEvent.click(within(screen.getByTestId('cast-refused-panel')).getAllByRole('button', { name: 'PayCostDialog.castRefusedOk' })[1]);

    expect(screen.queryByTestId('cast-refused-panel')).not.toBeInTheDocument();
    expect(ctx.moveCard).not.toHaveBeenCalled();
    expect(ctx.incCounter).not.toHaveBeenCalled();
  });

  it('closes an unwatched refusal once the spell has left the stack', async () => {
    const ctx = setup({ mana: { g: 2 } });
    castAroundGate(ctx, { from: 11, stackCardId: 205, name: 'Llanowar Elves', notices: [castRestricted('Llanowar Elves', 205)] });
    await afterGrace();
    expect(screen.getByTestId('cast-refused-panel')).toBeInTheDocument();

    act(() => {
      ctx.store.dispatch(games.Actions.cardMovedBetweenZones({
        gameId: 1,
        fromPlayerId: 1,
        fromZone: ZoneName.STACK,
        fromCardId: 205,
        toPlayerId: 1,
        toZone: ZoneName.HAND,
        card: makeCard({ id: 230, name: 'Llanowar Elves' }),
      }));
    });

    expect(screen.queryByTestId('cast-refused-panel')).not.toBeInTheDocument();
  });

  it('does not open a second panel for a cast the gate already answered', async () => {
    const ctx = setup({ mana: { g: 2 } });
    const commit = commitWith(ctx, {
      from: 11, stackCardId: 205, name: 'Llanowar Elves', notices: [castRestricted('Llanowar Elves', 205)],
    });

    act(() => ctx.gate().gateMove(move({ cardsToMove: { card: [{ cardId: 11 }] } }), commit));
    expect(screen.getAllByTestId('cast-refused-panel')).toHaveLength(1);
    keep();
    await afterGrace();

    expect(screen.queryByTestId('cast-refused-panel')).not.toBeInTheDocument();
  });

  it('leaves notices about other players, face-down spells and cards off the stack in the log', async () => {
    const ctx = setup({ mana: { g: 2 } });
    castAroundGate(ctx, {
      from: 16,
      stackCardId: 216,
      name: 'Exalted Angel',
      faceDown: true,
      notices: [
        castRestricted('Exalted Angel', 216),
        castRestricted('Llanowar Elves', 999),
      ],
    });
    // Another player's notice about a card that is on the local stack.
    castAroundGate(ctx, { from: 11, stackCardId: 205, name: 'Llanowar Elves', notices: [castRestricted('Llanowar Elves', 205, 2)] });
    await afterGrace();

    expect(screen.queryByTestId('cast-refused-panel')).not.toBeInTheDocument();
  });

  describe('auto-tap integration', () => {
    const autoTapPlan = (
      steps: GameCommands.PayCostAutoTapStep[],
    ): GameCommands.PayCostAutoTapPlan => ({
      feasible: true,
      steps,
      spend: { w: 0, u: 0, b: 0, r: 0, g: 1, c: 2 },
      life: 0,
      tapLifeLoss: 0,
      excess: { w: 0, u: 0, b: 0, r: 0, g: 0, c: 0 },
      warnings: [],
      hasManualOnlySources: false,
    });

    it('autoTapAndCast sends sources + payment in Command_PayCost and re-fires preview on excludedSourceIds', async () => {
      const firstPlan = makePayCostPlan({
        status: 'insufficient',
        paid: false,
        cost: '2 G',
        baseCost: '2 G',
        pool: { w: 0, u: 0, b: 0, r: 0, g: 0, c: 0 },
        spend: { w: 0, u: 0, b: 0, r: 0, g: 0, c: 0 },
        shortfall: 3,
        autoTap: autoTapPlan([
          { cardId: 101, cardName: 'Forest', abilityIndex: 0, choice: [], produced: 'G', lifeLoss: 0, restricted: false },
          { cardId: 102, cardName: 'Sol Ring', abilityIndex: 0, choice: [], produced: 'C C', lifeLoss: 0, restricted: false },
        ]),
      });
      const excludedPlan = makePayCostPlan({
        status: 'insufficient',
        paid: false,
        cost: '2 G',
        baseCost: '2 G',
        pool: { w: 0, u: 0, b: 0, r: 0, g: 0, c: 0 },
        spend: { w: 0, u: 0, b: 0, r: 0, g: 0, c: 0 },
        shortfall: 3,
        autoTap: autoTapPlan([
          { cardId: 101, cardName: 'Forest', abilityIndex: 0, choice: [], produced: 'G', lifeLoss: 0, restricted: false },
          { cardId: 103, cardName: 'Wastes', abilityIndex: 0, choice: [], produced: 'C', lifeLoss: 0, restricted: false },
          { cardId: 104, cardName: 'Wastes', abilityIndex: 0, choice: [], produced: 'C', lifeLoss: 0, restricted: false },
        ]),
      });

      const ctx = setup({
        mana: {},
        payCostImpl: (_gameId, params, onResult) => {
          if (params.preview) {
            const hasExcluded = (params.excludedSourceIds ?? []).includes(102);
            onResult({ status: 'plan', plan: hasExcluded ? excludedPlan : firstPlan });
            return;
          }
          onResult({ status: 'plan', plan: makePayCostPlan({ paid: true }) });
        },
      });
      const commit = ctx.commitToStack(12, 301, 'Cultivate');

      act(() => ctx.gate().gateMove(move({ cardsToMove: { card: [{ cardId: 12 }] } }), commit));
      await waitFor(() => expect(screen.getByTestId('cast-mana-auto-tap')).toBeInTheDocument());
      expect(screen.getByTestId('cost-panel-auto-tap')).toHaveTextContent('Sol Ring');

      // Exclude Sol Ring (102) -> preview re-fires with excludedSourceIds: [102]
      fireEvent.click(screen.getByTestId('auto-tap-exclude-102'));
      await waitFor(() => {
        expect(ctx.payCost).toHaveBeenCalledWith(
          1,
          expect.objectContaining({ cardId: 12, preview: true, excludedSourceIds: [102] }),
          expect.any(Function),
        );
      });
      await waitFor(() => expect(screen.getByTestId('cost-panel-auto-tap')).toHaveTextContent('Wastes'));

      // Click Auto-tap & Cast -> commits move and sends sources + payment
      fireEvent.click(screen.getByTestId('cast-mana-auto-tap'));
      expect(commit).toHaveBeenCalledOnce();
      expect(ctx.payCost).toHaveBeenCalledWith(
        1,
        expect.objectContaining({
          cardId: 301,
          payment: { w: 0, u: 0, b: 0, r: 0, g: 1, c: 2 },
          sources: [
            { cardId: 101, abilityIndex: 0, choice: [] },
            { cardId: 103, abilityIndex: 0, choice: [] },
            { cardId: 104, abilityIndex: 0, choice: [] },
          ],
        }),
        expect.any(Function),
      );
    });

    it('hides auto-tap UI when autoTapMode is off', async () => {
      const settings = settingsStore.peek() ?? new SettingDTO('*app');
      settingsStore.setValue(Object.assign(settings, { autoTapMode: 'off' }));
      try {
        const planWithAutoTap = makePayCostPlan({
          status: 'insufficient',
          paid: false,
          cost: '2 G',
          baseCost: '2 G',
          pool: { w: 0, u: 0, b: 0, r: 0, g: 0, c: 0 },
          spend: { w: 0, u: 0, b: 0, r: 0, g: 0, c: 0 },
          shortfall: 3,
          autoTap: autoTapPlan([
            { cardId: 101, cardName: 'Forest', abilityIndex: 0, choice: [], produced: 'G', lifeLoss: 0, restricted: false },
          ]),
        });
        const ctx = setup({
          mana: {},
          payCostImpl: (_gameId, _params, onResult) => onResult({ status: 'plan', plan: planWithAutoTap }),
        });
        const commit = ctx.commitToStack(12, 301, 'Cultivate');

        act(() => ctx.gate().gateMove(move({ cardsToMove: { card: [{ cardId: 12 }] } }), commit));
        await waitFor(() => expect(screen.getByTestId('cast-mana-dialog')).toBeInTheDocument());
        expect(screen.queryByTestId('cost-panel-auto-tap')).not.toBeInTheDocument();
        expect(screen.queryByTestId('cast-mana-auto-tap')).not.toBeInTheDocument();
      } finally {
        const resetSettings = settingsStore.peek();
        if (resetSettings) {
          settingsStore.setValue(Object.assign(resetSettings, { autoTapMode: 'ask' }));
        }
      }
    });

    it('opens PayCostDialog without deducting client counters when autoTapAndCast is unpaid or refused', async () => {
      const firstPlan = makePayCostPlan({
        status: 'insufficient',
        paid: false,
        cost: '2 G',
        baseCost: '2 G',
        pool: { w: 0, u: 0, b: 0, r: 0, g: 0, c: 0 },
        spend: { w: 0, u: 0, b: 0, r: 0, g: 0, c: 0 },
        shortfall: 3,
        autoTap: autoTapPlan([
          { cardId: 101, cardName: 'Forest', abilityIndex: 0, choice: [], produced: 'G', lifeLoss: 0, restricted: false },
          { cardId: 102, cardName: 'Sol Ring', abilityIndex: 0, choice: [], produced: 'C C', lifeLoss: 0, restricted: false },
        ]),
      });
      const refreshedPlan = makePayCostPlan({
        status: 'insufficient',
        paid: false,
        cost: '2 G',
        baseCost: '2 G',
        pool: { w: 0, u: 0, b: 0, r: 0, g: 0, c: 0 },
        spend: { w: 0, u: 0, b: 0, r: 0, g: 0, c: 0 },
        shortfall: 3,
      });

      const ctx = setup({
        mana: {},
        payCostImpl: (_gameId, params, onResult) => {
          if (params.preview) {
            onResult({ status: 'plan', plan: params.zone ? firstPlan : refreshedPlan });
            return;
          }
          onResult({ status: 'refused' });
        },
      });
      const { unmount } = ctx;
      const commit = ctx.commitToStack(12, 301, 'Cultivate');

      act(() => ctx.gate().gateMove(move({ cardsToMove: { card: [{ cardId: 12 }] } }), commit));
      await waitFor(() => expect(screen.getByTestId('cast-mana-auto-tap')).toBeInTheDocument());

      fireEvent.click(screen.getByTestId('cast-mana-auto-tap'));
      await waitFor(() => expect(screen.getByTestId('pay-cost-dialog')).toBeInTheDocument());
      expect(ctx.incCounter).not.toHaveBeenCalled();

      // Also verify unpaid plan response (paid: false without restrictionRefusals) opens PayCostDialog instead of deducting.
      unmount();
      const ctxUnpaid = setup({
        mana: {},
        payCostImpl: (_gameId, params, onResult) => {
          if (params.preview) {
            onResult({ status: 'plan', plan: firstPlan });
            return;
          }
          onResult({ status: 'plan', plan: refreshedPlan });
        },
      });
      const commitUnpaid = ctxUnpaid.commitToStack(12, 302, 'Cultivate');
      act(() => ctxUnpaid.gate().gateMove(move({ cardsToMove: { card: [{ cardId: 12 }] } }), commitUnpaid));
      await waitFor(() => expect(screen.getByTestId('cast-mana-auto-tap')).toBeInTheDocument());

      fireEvent.click(screen.getByTestId('cast-mana-auto-tap'));
      await waitFor(() => expect(screen.getByTestId('pay-cost-dialog')).toBeInTheDocument());
      expect(ctxUnpaid.incCounter).not.toHaveBeenCalled();
    });

    it('clears battlefield highlight when switching to an MDFC land face and skips spell preview', async () => {
      const planWithAutoTap = makePayCostPlan({
        status: 'insufficient',
        paid: false,
        cost: '1 R',
        baseCost: '1 R',
        pool: { w: 0, u: 0, b: 0, r: 0, g: 0, c: 0 },
        spend: { w: 0, u: 0, b: 0, r: 0, g: 0, c: 0 },
        shortfall: 2,
        autoTap: autoTapPlan([
          { cardId: 101, cardName: 'Mountain', abilityIndex: 0, choice: [], produced: 'R', lifeLoss: 0, restricted: false },
        ]),
      });
      const ctx = setup({
        mana: {},
        payCostImpl: (_gameId, _params, onResult) => onResult({ status: 'plan', plan: planWithAutoTap }),
      });
      const commit = ctx.commitToStack(15, 350, 'Test Monk');

      act(() => ctx.gate().gateMove(move({ cardsToMove: { card: [{ cardId: 15 }] } }), commit));
      await waitFor(() => expect(screen.getByTestId('cast-mana-auto-tap')).toBeInTheDocument());

      const callsBeforeLand = ctx.payCost.mock.calls.length;
      fireEvent.click(screen.getByRole('button', { name: /Test Peak/ }));

      await waitFor(() => expect(screen.queryByTestId('cast-mana-auto-tap')).not.toBeInTheDocument());
      expect(ctx.payCost.mock.calls.length).toBe(callsBeforeLand);
    });

    it('clears auto-tap UI when Phyrexian life adjustment completes payment', async () => {
      const planWithAutoTap = makePayCostPlan({
        status: 'insufficient',
        paid: false,
        cost: 'U/P',
        baseCost: 'U/P',
        pool: { w: 0, u: 0, b: 0, r: 0, g: 0, c: 0 },
        spend: { w: 0, u: 0, b: 0, r: 0, g: 0, c: 0 },
        shortfall: 1,
        autoTap: autoTapPlan([
          { cardId: 101, cardName: 'Island', abilityIndex: 0, choice: [], produced: 'U', lifeLoss: 0, restricted: false },
        ]),
      });
      const ctx = setup({
        mana: {},
        payCostImpl: (_gameId, _params, onResult) => onResult({ status: 'plan', plan: planWithAutoTap }),
      });
      // Inject a Phyrexian spell into hand and metadata cache.
      ctx.store.dispatch(games.Actions.cardMovedBetweenZones({
        gameId: 1,
        fromPlayerId: 1,
        fromZone: ZoneName.DECK,
        fromCardId: -1,
        toPlayerId: 1,
        toZone: ZoneName.HAND,
        card: makeCard({ id: 51, name: 'Gitaxian Test' }),
      }));
      ctx.store.dispatch(games.Actions.counterSet({
        gameId: 1,
        playerId: 1,
        data: create(Event_SetCounterSchema, { counterId: 1, value: 20 }),
      }));
      ctx.gate().registerCardMeta(new Map([['Gitaxian Test', { manaCost: '{U/P}', typeLine: 'Sorcery' }]]));
      const commit = ctx.commitToStack(51, 351, 'Gitaxian Test');

      act(() => ctx.gate().gateMove(move({ cardsToMove: { card: [{ cardId: 51 }] } }), commit));
      await waitFor(() => expect(screen.getByTestId('cast-mana-auto-tap')).toBeInTheDocument());

      // Adjust Phyrexian life from 0 to 2 (completes payment manually) -> hides auto-tap.
      fireEvent.click(screen.getByRole('button', { name: 'CastManaDialog.increaseLife' }));
      await waitFor(() => expect(screen.queryByTestId('cast-mana-auto-tap')).not.toBeInTheDocument());
    });

    it('ignores out-of-order serverPayCost exclusion preview responses', async () => {
      const callbacks: Array<(r: GameCommands.PayCostResult) => void> = [];
      const firstPlan = makePayCostPlan({
        status: 'insufficient',
        paid: false,
        cost: '2 G',
        baseCost: '2 G',
        shortfall: 3,
        autoTap: autoTapPlan([
          { cardId: 101, cardName: 'Forest', abilityIndex: 0, choice: [], produced: 'G', lifeLoss: 0, restricted: false },
          { cardId: 102, cardName: 'Sol Ring', abilityIndex: 0, choice: [], produced: 'C C', lifeLoss: 0, restricted: false },
        ]),
      });
      const stalePlan = makePayCostPlan({
        status: 'insufficient',
        paid: false,
        cost: '2 G',
        baseCost: '2 G',
        shortfall: 3,
        autoTap: autoTapPlan([
          { cardId: 999, cardName: 'Stale Land', abilityIndex: 0, choice: [], produced: 'G', lifeLoss: 0, restricted: false },
        ]),
      });
      const latestPlan = makePayCostPlan({
        status: 'insufficient',
        paid: false,
        cost: '2 G',
        baseCost: '2 G',
        shortfall: 3,
        autoTap: autoTapPlan([
          { cardId: 888, cardName: 'Latest Land', abilityIndex: 0, choice: [], produced: 'G', lifeLoss: 0, restricted: false },
        ]),
      });

      const ctx = setup({
        mana: { g: 3 },
        payCostImpl: (_gameId, params, onResult) => {
          if (params.preview) {
            callbacks.push(onResult);
            return;
          }
          onResult({ status: 'plan', plan: firstPlan });
        },
      });
      const commit = ctx.commitToStack(12, 301, 'Cultivate');

      act(() => ctx.gate().gateMove(move({ cardsToMove: { card: [{ cardId: 12 }] } }), commit));
      await waitFor(() => expect(screen.getByTestId('pay-cost-dialog')).toBeInTheDocument());
      fireEvent.click(screen.getByTestId('auto-tap-exclude-101'));
      expect(callbacks).toHaveLength(1);
      // Trigger a second exclusion preview via pool change while first preview is in flight.
      act(() => {
        ctx.store.dispatch(games.Actions.counterSet({
          gameId: 1,
          playerId: 1,
          data: create(Event_SetCounterSchema, { counterId: MANA_COUNTER_IDS.g, value: 4 }),
        }));
      });
      await waitFor(() => expect(callbacks).toHaveLength(2));

      act(() => {
        callbacks[1]({ status: 'plan', plan: latestPlan });
      });
      await waitFor(() => expect(screen.getByTestId('cost-panel-auto-tap')).toHaveTextContent('Latest Land'));

      act(() => {
        callbacks[0]({ status: 'plan', plan: stalePlan });
      });
      expect(screen.getByTestId('cost-panel-auto-tap')).toHaveTextContent('Latest Land');
      expect(screen.getByTestId('cost-panel-auto-tap')).not.toHaveTextContent('Stale Land');
    });
  });
});
