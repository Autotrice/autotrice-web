import { act, fireEvent, screen } from '@testing-library/react';
import { clone, create } from '@bufbuild/protobuf';
import { Phase, games } from '@autotrice/data';
import {
  ServerInfo_PlayerPropertiesSchema,
  ServerInfo_PlayStateSchema,
  ServerInfo_CombatSchema,
  ServerInfo_Combat_AttackSchema,
  ServerInfo_PromptSchema,
  type ServerInfo_Card,
  type ServerInfo_PlayState,
} from '@autotrice/sockatrice/generated';
import { makeCard } from '@autotrice/data/testing';

import { createMockWebClient, renderWithProviders } from '../../../../__test-utils__';
import { buildSeatGameState } from '../../__test-utils__/seatFixtures';
import { GameReadOnlyProvider } from '../ui/GameReadOnlyContext';
import TurnBar from './TurnBar';

function makePlayState(landsPlayed: number, maxLandPlays?: number): ServerInfo_PlayState {
  return create(ServerInfo_PlayStateSchema, {
    landsPlayed,
    ...(maxLandPlays === undefined ? {} : { maxLandPlays }),
  });
}

function renderTurnBar({
  activePlayerId = 1,
  activePhase = Phase.FirstMain,
  extraPhases = [] as number[],
  turnNumber,
  playState,
  promptResponderId,
  promptCardName,
  combat,
  automate = true,
  started = true,
  spectator = false,
  extraSeats = [],
  stack,
  readOnly = false,
  kept = {},
  rulesCapabilities,
}: {
  activePlayerId?: number;
  activePhase?: Phase;
  extraPhases?: number[];
  turnNumber?: number;
  playState?: ServerInfo_PlayState;
  /** Set a pending server prompt answered by this player. */
  promptResponderId?: number;
  promptCardName?: string;
  /** Server combat state: attackers declared against these defenders. */
  combat?: {
    attackerId: number;
    defenderIds: number[];
    attackersConfirmed?: boolean;
    blockersConfirmed?: boolean;
    confirmedIds?: number[];
    damageStep?: number;
  };
  automate?: boolean;
  started?: boolean;
  spectator?: boolean;
  /** Further seats (ids 3, 4, ...) after Alice and Bob. */
  extraSeats?: string[];
  /** Cards on the first seat's stack. */
  stack?: ServerInfo_Card[];
  readOnly?: boolean;
  /** `kept_opening_hand` by player id; a player left out has none, as from an older server. */
  kept?: Record<number, boolean>;
  /** Set on Autotrice servers; absent on stock Cockatrice. */
  rulesCapabilities?: bigint;
} = {}) {
  const preloadedState = buildSeatGameState({
    localPlayerId: 1,
    activePlayerId,
    automateCardEffects: automate,
    rulesCapabilities,
    started,
    spectator,
    seats: [
      { playerId: 1, name: 'Alice', stack },
      { playerId: 2, name: 'Bob' },
      ...extraSeats.map((name, i) => ({ playerId: 3 + i, name })),
    ],
  });
  const game = preloadedState.games!.games![1]!;
  preloadedState.games!.pings = { 1: {} };
  game.activePhase = activePhase;
  game.turnNumber = turnNumber;
  for (const [playerId, value] of Object.entries(kept)) {
    game.players![Number(playerId)]!.properties.keptOpeningHand = value;
  }
  if (extraPhases.length > 0) {
    game.extraPhases = extraPhases;
  }
  if (playState !== undefined) {
    game.players![activePlayerId]!.properties.playState = playState;
  }
  if (promptResponderId !== undefined) {
    game.serverPrompt = {
      prompt: create(ServerInfo_PromptSchema, {
        promptId: 7,
        casterPlayerId: 1,
        responderPlayerId: promptResponderId,
        ...(promptCardName ? { sourceCardName: promptCardName } : {}),
      }),
      timeReceived: Date.now(),
    };
  }
  if (combat) {
    game.combat = create(ServerInfo_CombatSchema, {
      attack: combat.defenderIds.map((defenderPlayerId, i) =>
        create(ServerInfo_Combat_AttackSchema, { attackerPlayerId: combat.attackerId, attackerCardId: 10 + i, defenderPlayerId }),
      ),
      attackersConfirmed: combat.attackersConfirmed ?? false,
      blockersConfirmed: combat.blockersConfirmed ?? false,
      blockersConfirmedPlayerId: combat.confirmedIds ?? [],
      damageStep: combat.damageStep ?? 0,
    });
  }
  const webClient = createMockWebClient();
  const utils = renderWithProviders(
    readOnly ? (
      <GameReadOnlyProvider value>
        <TurnBar />
      </GameReadOnlyProvider>
    ) : (
      <TurnBar />
    ),
    { preloadedState, webClient },
  );
  return { ...utils, game: webClient.request.game };
}

describe('TurnBar Next phase button', () => {
  it('advances to the next phase when clicked on the local player turn', () => {
    const { game } = renderTurnBar({ activePlayerId: 1, activePhase: Phase.FirstMain });
    const nextBtn = screen.getByTestId('next-phase-button');
    expect(nextBtn).toBeEnabled();
    fireEvent.click(nextBtn);
    expect(game.setActivePhase).toHaveBeenCalledWith(1, { phase: Phase.BeginCombat }, expect.anything());
  });

  it('notes queued extra phases in its tooltip and disables when another player holds priority', () => {
    renderTurnBar({ activePlayerId: 1, activePhase: Phase.FirstMain, extraPhases: [Phase.BeginCombat] });
    expect(screen.getByTestId('next-phase-button')).toHaveAttribute(
      'title',
      'Advance to the next phase (1 extra phase queued)',
    );

    renderTurnBar({ activePlayerId: 2, activePhase: Phase.FirstMain });
    const buttons = screen.getAllByTestId('next-phase-button');
    expect(buttons[buttons.length - 1]).toBeDisabled();
  });
});

describe('TurnBar turn counter', () => {
  it('shows the turn number once the server sends one', () => {
    renderTurnBar({ turnNumber: 5 });
    expect(screen.getByTestId('turn-number')).toHaveTextContent('Turn 5');
  });

  it('shows nothing from a server that does not count turns', () => {
    renderTurnBar();
    expect(screen.queryByTestId('turn-number')).toBeNull();
  });
});

describe('TurnBar land plays', () => {
  it('shows the active player land drops with none used', () => {
    renderTurnBar({ activePlayerId: 1, playState: makePlayState(0, 1) });
    const chip = screen.getByTestId('land-plays');
    expect(chip).toHaveTextContent('Lands 0/1');
    expect(chip).not.toHaveAttribute('data-exhausted');
  });

  it('marks the chip exhausted when every land drop is used', () => {
    renderTurnBar({ activePlayerId: 1, playState: makePlayState(1, 1) });
    const chip = screen.getByTestId('land-plays');
    expect(chip).toHaveTextContent('Lands 1/1');
    expect(chip).toHaveAttribute('data-exhausted', 'true');
  });

  it('shows an unlimited allowance without exhausting it', () => {
    renderTurnBar({ activePlayerId: 1, playState: makePlayState(2, -1) });
    const chip = screen.getByTestId('land-plays');
    expect(chip).toHaveTextContent('Lands 2/∞');
    expect(chip).not.toHaveAttribute('data-exhausted');
  });

  it('renders nothing when the server sends no land allowance', () => {
    renderTurnBar({ activePlayerId: 1, playState: makePlayState(2) });
    expect(screen.queryByTestId('land-plays')).toBeNull();
  });

  it('renders nothing without a play state', () => {
    renderTurnBar({ activePlayerId: 1 });
    expect(screen.queryByTestId('land-plays')).toBeNull();
  });

  it('reads the active seat play state, not the local seat one', () => {
    renderTurnBar({ activePlayerId: 2, playState: makePlayState(2, 3) });
    expect(screen.getByTestId('land-plays')).toHaveTextContent('Lands 2/3');
  });

  it('updates when the server raises the land count', () => {
    const { store } = renderTurnBar({ activePlayerId: 1, playState: makePlayState(0, 1) });
    expect(screen.getByTestId('land-plays')).toHaveTextContent('Lands 0/1');

    const player = store.getState().games.games![1]!.players![1]!;
    const properties = clone(ServerInfo_PlayerPropertiesSchema, player.properties);
    properties.playState = makePlayState(1, 1);
    act(() => {
      store.dispatch(games.Actions.playerPropertiesChanged({ gameId: 1, playerId: 1, properties }));
    });

    expect(screen.getByTestId('land-plays')).toHaveTextContent('Lands 1/1');
  });
});

describe('TurnBar waiting-on chip', () => {
  it('names the player who has to answer a prompt', () => {
    renderTurnBar({ promptResponderId: 2 });
    const chip = screen.getByTestId('waiting-on');
    expect(chip).toHaveTextContent('Waiting on Bob to answer a prompt');
    expect(chip).toHaveAttribute('data-waiting-kind', 'prompt');
    expect(chip).toHaveAttribute('data-local', 'false');
  });

  it('says you when the local player has to answer', () => {
    renderTurnBar({ promptResponderId: 1 });
    const chip = screen.getByTestId('waiting-on');
    expect(chip).toHaveTextContent('Waiting on you to answer a prompt');
    expect(chip).toHaveAttribute('data-local', 'true');
  });

  it('names the active player while the stack waits for priority', () => {
    renderTurnBar({ activePlayerId: 2, stack: [makeCard({ id: 50, name: 'Shock' })] });
    const chip = screen.getByTestId('waiting-on');
    expect(chip).toHaveTextContent('Waiting on Bob for priority');
    expect(chip).toHaveAttribute('data-waiting-kind', 'priority');
    expect(chip).toHaveAttribute('data-local', 'false');
  });

  it('says you when the local player holds priority', () => {
    renderTurnBar({ activePlayerId: 1, stack: [makeCard({ id: 50, name: 'Shock' })] });
    expect(screen.getByTestId('waiting-on')).toHaveTextContent('Waiting on you for priority');
  });

  it('names the card a prompt is about, to a viewer who is not the responder', () => {
    renderTurnBar({ promptResponderId: 2, promptCardName: 'Bolt' });
    expect(screen.getByTestId('waiting-on')).toHaveTextContent('Waiting on Bob to answer a prompt for Bolt');
  });

  it('names the card to the responder too', () => {
    renderTurnBar({ promptResponderId: 1, promptCardName: 'Bolt' });
    expect(screen.getByTestId('waiting-on')).toHaveTextContent('Waiting on you to answer a prompt for Bolt');
  });

  it('names the active player in the declare attackers step before any attacker is declared', () => {
    renderTurnBar({ activePlayerId: 2, activePhase: Phase.DeclareAttackers });
    expect(screen.getByTestId('waiting-on')).toHaveTextContent('Waiting on Bob to declare attackers');
  });

  it('does not tell a defender to declare blockers while attackers are unconfirmed', () => {
    renderTurnBar({
      activePlayerId: 2,
      activePhase: Phase.DeclareAttackers,
      automate: true,
      combat: { attackerId: 2, defenderIds: [1] },
    });
    expect(screen.getByTestId('waiting-on')).toHaveTextContent('Waiting on Bob to declare attackers');
  });

  it('shows no attackers wait when card automation is off, but keeps the stack wait', () => {
    const { unmount } = renderTurnBar({ activePlayerId: 2, activePhase: Phase.DeclareAttackers, automate: false });
    expect(screen.queryByTestId('waiting-on')).toBeNull();
    unmount();
    renderTurnBar({
      activePlayerId: 2,
      activePhase: Phase.DeclareAttackers,
      automate: false,
      stack: [makeCard({ id: 50, name: 'Shock' })],
    });
    expect(screen.getByTestId('waiting-on')).toHaveTextContent('Waiting on Bob for priority');
  });

  it('shows no attackers wait before the game has started', () => {
    renderTurnBar({ activePlayerId: 2, activePhase: Phase.DeclareAttackers, started: false });
    expect(screen.queryByTestId('waiting-on')).toBeNull();
  });

  it('names the active player to a spectator in an automated game', () => {
    renderTurnBar({ activePlayerId: 2, activePhase: Phase.DeclareAttackers, spectator: true });
    expect(screen.getByTestId('waiting-on')).toHaveTextContent('Waiting on Bob to declare attackers');
  });

  it('names a remote attacker who has not confirmed', () => {
    renderTurnBar({
      activePlayerId: 2,
      activePhase: Phase.DeclareAttackers,
      combat: { attackerId: 2, defenderIds: [1] },
    });
    const chip = screen.getByTestId('waiting-on');
    expect(chip).toHaveTextContent('Waiting on Bob to declare attackers');
    expect(chip).toHaveAttribute('data-local', 'false');
  });

  it('names one remote defender who has not locked blocks', () => {
    renderTurnBar({
      activePlayerId: 1,
      activePhase: Phase.DeclareBlockers,
      combat: { attackerId: 1, defenderIds: [2], attackersConfirmed: true },
    });
    expect(screen.getByTestId('waiting-on')).toHaveTextContent('Waiting on Bob to declare blockers');
  });

  it('names two pending defenders and shows lock progress', () => {
    renderTurnBar({
      activePlayerId: 1,
      activePhase: Phase.DeclareBlockers,
      extraSeats: ['Cara', 'Dan'],
      combat: { attackerId: 1, defenderIds: [2, 3, 4], attackersConfirmed: true, confirmedIds: [2] },
    });
    expect(screen.getByTestId('waiting-on')).toHaveTextContent('Waiting on Cara, Dan to declare blockers (1/3 locked)');
  });

  it('says why Pass turn is off, also when pressed: another player is active, or the user may not act (#877)', () => {
    const pass = () => screen.getByTestId('pass-turn-button');
    const { game, unmount } = renderTurnBar({ activePlayerId: 2, rulesCapabilities: 2n });
    const reason = 'Only the active player (Bob) can pass the turn';
    expect(pass()).toHaveAttribute('aria-disabled', 'true');
    expect(pass()).toHaveAttribute('title', reason);
    expect(pass()).toHaveAccessibleDescription(reason);
    // Tab reaches it, and a press sends nothing but shows the reason, once however often it is pressed.
    act(() => pass().focus());
    expect(pass()).toHaveFocus();
    fireEvent.click(pass());
    fireEvent.click(pass());
    expect(game.nextTurn).not.toHaveBeenCalled();
    expect(screen.getAllByText(reason)).toHaveLength(1);
    unmount();

    renderTurnBar({ activePlayerId: 2, spectator: true, rulesCapabilities: 2n });
    expect(pass()).toHaveAttribute('aria-disabled', 'true');
    expect(pass()).toHaveAttribute('title', 'You cannot pass the turn right now');
  });

  it('passes another player\'s turn on a server that does not send rules_capabilities (stock Cockatrice)', () => {
    const { game } = renderTurnBar({ activePlayerId: 2 });
    const pass = screen.getByTestId('pass-turn-button');
    expect(pass).not.toHaveAttribute('aria-disabled');
    fireEvent.click(pass);
    expect(game.nextTurn).toHaveBeenCalledTimes(1);
  });

  it('counts three pending defenders and lists them in the title', () => {
    renderTurnBar({
      activePlayerId: 1,
      activePhase: Phase.DeclareBlockers,
      extraSeats: ['Cara', 'Dan'],
      combat: { attackerId: 1, defenderIds: [2, 3, 4], attackersConfirmed: true },
    });
    const chip = screen.getByTestId('waiting-on');
    expect(chip).toHaveTextContent('Waiting on 3 players to declare blockers (0/3 locked)');
    expect(chip).toHaveAttribute('title', 'Waiting on Bob, Cara, Dan to declare blockers (0/3 locked)');
  });

  it('shows nothing once all blocks are locked or in the damage step', () => {
    const base = { activePlayerId: 1, activePhase: Phase.DeclareBlockers };
    const { unmount } = renderTurnBar({
      ...base,
      combat: { attackerId: 1, defenderIds: [2], attackersConfirmed: true, blockersConfirmed: true },
    });
    expect(screen.queryByTestId('waiting-on')).toBeNull();
    unmount();
    renderTurnBar({
      ...base,
      combat: { attackerId: 1, defenderIds: [2], attackersConfirmed: true, damageStep: 1 },
    });
    expect(screen.queryByTestId('waiting-on')).toBeNull();
  });

  it('keeps the local combat step ahead of a remote one', () => {
    renderTurnBar({
      activePlayerId: 1,
      activePhase: Phase.DeclareAttackers,
      automate: true,
      combat: { attackerId: 1, defenderIds: [2] },
    });
    expect(screen.getByTestId('waiting-on')).toHaveTextContent('Waiting on you to declare attackers');
  });

  it('names a player who still has to keep their opening hand until they do', () => {
    const { store } = renderTurnBar({ turnNumber: 1, kept: { 1: true, 2: false } });
    const chip = screen.getByTestId('waiting-on');
    expect(chip).toHaveTextContent('Waiting on Bob to keep or mulligan');
    expect(chip).toHaveAttribute('data-local', 'false');

    act(() => {
      store.dispatch(games.Actions.playerPropertiesChanged({
        gameId: 1, playerId: 2, properties: create(ServerInfo_PlayerPropertiesSchema, { keptOpeningHand: true }),
      }));
    });
    expect(screen.queryByTestId('waiting-on')).toBeNull();
  });

  it('shows a spectator everyone who still has to keep', () => {
    renderTurnBar({ turnNumber: 1, spectator: true, extraSeats: ['Carol'], kept: { 1: true, 2: false, 3: false } });
    expect(screen.getByTestId('waiting-on')).toHaveTextContent('Waiting on Bob, Carol to keep or mulligan');
  });

  it('says you while the local player still has to keep, and lists the others in the title', () => {
    renderTurnBar({ turnNumber: 1, kept: { 1: false, 2: false } });
    const chip = screen.getByTestId('waiting-on');
    expect(chip).toHaveTextContent('Waiting on you to keep or mulligan');
    expect(chip).toHaveAttribute('title', 'Waiting on Alice, Bob to keep or mulligan');
  });

  it.each([
    ['from a server that does not say who kept', { turnNumber: 1 }],
    ['after the first turn', { turnNumber: 2, kept: { 1: true, 2: false } }],
    ['before the game has started', { turnNumber: 1, started: false, kept: { 1: false, 2: false } }],
  ])('names nobody for an opening hand %s', (_case, options) => {
    renderTurnBar(options);
    expect(screen.queryByTestId('waiting-on')).toBeNull();
  });

  it('disappears in a read-only game', () => {
    renderTurnBar({ promptResponderId: 2, readOnly: true });
    expect(screen.queryByTestId('waiting-on')).toBeNull();
  });
});
