import { create } from '@bufbuild/protobuf';
import {
  Event_DumpZoneSchema,
  Event_GameLogNotice_NoticeType,
  Event_RollDieSchema,
  Event_ShuffleSchema,
} from '@autotrice/sockatrice/generated';

import {
  makeCard,
  makeGameEntry,
  makePlayerEntry,
  makePlayerProperties,
  makeState,
  makeZoneEntry,
} from '../../testing/fixtures/games';
import { Actions } from './game.actions';
import { gamesReducer } from './game.reducer';
import { GamesState } from './game.interfaces';
import { MAX_GAME_MESSAGES, MAX_GAME_REFUSALS } from './game.reducer.helpers';
import * as messageLog from './messageLog';
import { renderedFormatters } from './renderedLog.fixture';
import { lineText } from './renderedLog.fixture';

const { formatCardResolved, formatOffersMerged, formatPhaseStop, formatUndoDrawFailed } = renderedFormatters(messageLog);

function baseState(overrides: Parameters<typeof makeGameEntry>[0] = {}): GamesState {
  return makeState({
    games: {
      1: makeGameEntry({
        localPlayerId: 1,
        started: true,
        players: {
          1: makePlayerEntry({
            properties: makePlayerProperties({ playerId: 1, userInfo: { name: 'Alice' } }),
            zones: {
              table: makeZoneEntry({ name: 'table', cards: [makeCard({ id: 10, name: 'Grizzly Bears' })], cardCount: 1 }),
              hand: makeZoneEntry({ name: 'hand' }),
            },
          }),
          2: makePlayerEntry({ properties: makePlayerProperties({ playerId: 2, userInfo: { name: 'Bob' } }) }),
        },
        ...overrides,
      }),
    },
  });
}

const lastMessage = (state: GamesState) => state.games[1].messages.at(-1);

interface NoticeDetails {
  cardId?: number;
  cardName?: string;
  zoneName?: string;
  value?: number;
  reason?: string;
  remaining?: number;
  limit?: number;
  resolvedByPlayerId?: number;
  revealedCards?: { id: number; name: string; providerId: string }[];
}

function details(overrides: NoticeDetails = {}) {
  return {
    cardId: 10, cardName: 'Grizzly Bears', zoneName: 'table', value: 1, reason: 'because',
    ...overrides,
  };
}

function notice(
  noticeType: Event_GameLogNotice_NoticeType,
  overrides?: NoticeDetails,
  playerId = 1,
) {
  return Actions.gameLogNotice({
    gameId: 1,
    playerId,
    noticeType,
    ...(overrides ? { details: details(overrides) } : {}),
    timeReceived: 1000,
  });
}

describe('gameSay', () => {
  it('appends messages in order with sender and receipt time', () => {
    let state = baseState();
    state = gamesReducer(state, Actions.gameSay({ gameId: 1, playerId: 1, message: 'first', timeReceived: 100 }));
    state = gamesReducer(state, Actions.gameSay({ gameId: 1, playerId: 2, message: 'second', timeReceived: 200 }));

    expect(state.games[1].messages.map((m) => [lineText(m), m.playerId, m.senderName, m.timeReceived, m.kind])).toEqual([
      ['first', 1, 'Alice', 100, 'chat'],
      ['second', 2, 'Bob', 200, 'chat'],
    ]);
  });

  it(`caps the log at MAX_GAME_MESSAGES (${MAX_GAME_MESSAGES}) and evicts the oldest`, () => {
    const filled = Array.from({ length: MAX_GAME_MESSAGES }, (_, i) => ({
      playerId: 1, message: `m${i}`, timeReceived: i, kind: 'chat' as const,
    }));
    const state = baseState({ messages: filled });

    const result = gamesReducer(state, Actions.gameSay({ gameId: 1, playerId: 1, message: 'overflow', timeReceived: 9999 }));

    expect(result.games[1].messages).toHaveLength(MAX_GAME_MESSAGES);
    expect(lineText(result.games[1].messages[0])).toBe('m1');
    expect(lineText(result.games[1].messages.at(-1))).toBe('overflow');
  });

  it('ignores an unknown game', () => {
    const state = baseState();
    expect(gamesReducer(state, Actions.gameSay({ gameId: 9, playerId: 1, message: 'x', timeReceived: 1 }))).toBe(state);
  });
});

describe('gameLogNotice formats through the message-log helpers', () => {
  it('UNDO_DRAW_FAILED', () => {
    const state = baseState();
    const result = gamesReducer(state, notice(Event_GameLogNotice_NoticeType.UNDO_DRAW_FAILED));

    expect(lineText(lastMessage(result))).toBe(formatUndoDrawFailed(state.games[1], 1).text);
    expect(lastMessage(result)?.descriptor?.kind).toBe('undoDrawFailed');
  });

  it('CARD_RESOLVED', () => {
    const state = baseState();
    const result = gamesReducer(state, notice(Event_GameLogNotice_NoticeType.CARD_RESOLVED, { cardName: 'Lightning Bolt' }));

    expect(lineText(lastMessage(result))).toBe(formatCardResolved(state.games[1], 1, 'Lightning Bolt').text);
    expect(lastMessage(result)?.descriptor?.kind).toBe('cardResolved');
    expect(result.games[1].lastResolve).toEqual({ cardName: 'Lightning Bolt', playerId: 1 });
  });

  it.each([
    ['CARD_RESOLVED', Event_GameLogNotice_NoticeType.CARD_RESOLVED],
    ['CARD_PARTIALLY_RESOLVED', Event_GameLogNotice_NoticeType.CARD_PARTIALLY_RESOLVED],
  ])('%s names the opponent who resolved it, and the controller when they did it themselves', (_name, type) => {
    const byBob = gamesReducer(baseState(), notice(type, { resolvedByPlayerId: 2 }));
    expect(lineText(lastMessage(byBob))).toMatch(/Bob/);
    expect(lineText(lastMessage(byBob))).not.toMatch(/Alice/);
    expect(lastMessage(byBob)?.playerId).toBe(2);
    const byAlice = gamesReducer(baseState(), notice(type));
    expect(lineText(lastMessage(byAlice))).toMatch(/Alice/);
  });

  // These two lines name the card only; the player goes with the line.
  it.each([
    ['RESOLVE_REFUSED', Event_GameLogNotice_NoticeType.RESOLVE_REFUSED],
    ['OFFER_GROUP_STOPPED', Event_GameLogNotice_NoticeType.OFFER_GROUP_STOPPED],
  ])('%s belongs to the opponent who resolved it, else to the controller', (_name, type) => {
    expect(lastMessage(gamesReducer(baseState(), notice(type, { resolvedByPlayerId: 2 })))?.playerId).toBe(2);
    expect(lastMessage(gamesReducer(baseState(), notice(type)))?.playerId).toBe(1);
  });

  it('keeps the undo banner and the reminder with the controller when the opponent resolved it', () => {
    const type = Event_GameLogNotice_NoticeType.CARD_PARTIALLY_RESOLVED;
    const result = gamesReducer(baseState(), notice(type, { resolvedByPlayerId: 2 }));
    expect(result.games[1].lastResolve?.playerId).toBe(1);
    expect(result.games[1].partialReminder?.playerId).toBe(1);
  });

  it('PHASE_STOP', () => {
    const state = baseState();
    const result = gamesReducer(state, notice(Event_GameLogNotice_NoticeType.PHASE_STOP, { value: 3 }));

    expect(lineText(lastMessage(result))).toBe(formatPhaseStop(state.games[1], 1, 3).text);
    expect(lastMessage(result)?.descriptor?.kind).toBe('phaseStop');
  });

  it('OFFERS_MERGED', () => {
    const state = baseState();
    const result = gamesReducer(state, notice(Event_GameLogNotice_NoticeType.OFFERS_MERGED, {
      cardName: 'Watcher', value: 2, remaining: 3,
    }));

    expect(result.games[1].messages).toHaveLength(1);
    expect(lineText(lastMessage(result))).toBe(formatOffersMerged(state.games[1], 1, 'Watcher', 2, 3).text);
    expect(lastMessage(result)?.descriptor).toMatchObject({
      kind: 'offersMerged',
      params: { cardName: 'Watcher', merged: 2, remaining: 3 },
    });
  });

  it('drops an unrelated notice that has nothing to log', () => {
    const state = baseState();
    expect(gamesReducer(state, notice(Event_GameLogNotice_NoticeType.DIG_UNTIL)).games[1].messages).toHaveLength(0);
  });
});

describe('gameLogNotice side effects', () => {
  it('tracks hand size, game-end effects and lethal alerts', () => {
    let state = baseState();
    state = gamesReducer(state, notice(Event_GameLogNotice_NoticeType.HAND_SIZE_EXCEEDED, { value: 9, limit: 7 }));
    expect(state.games[1].handSizeAlert).toMatchObject({ playerId: 1, count: 9, limit: 7, timeReceived: 1000 });

    state = gamesReducer(state, notice(Event_GameLogNotice_NoticeType.GAME_END_EFFECT, { cardName: 'Approach', reason: 'wins' }));
    expect(state.games[1].gameEndEffects?.[0]).toMatchObject({ cardName: 'Approach', outcome: 'wins' });
    state = gamesReducer(state, notice(Event_GameLogNotice_NoticeType.GAME_END_EFFECT, { cardName: 'Approach', reason: 'loses' }));
    expect(state.games[1].gameEndEffects).toHaveLength(1);
    expect(state.games[1].gameEndEffects?.[0].outcome).toBe('loses');

    for (const type of [
      Event_GameLogNotice_NoticeType.LIFE_LETHAL,
      Event_GameLogNotice_NoticeType.POISON_LETHAL,
      Event_GameLogNotice_NoticeType.COMMANDER_DAMAGE_LETHAL,
      Event_GameLogNotice_NoticeType.EMPTY_LIBRARY_DRAW,
    ]) {
      state = gamesReducer(state, notice(type));
    }
    expect(state.games[1].lethalAlerts?.map((a) => a.reason).sort()).toEqual(
      ['commanderDamage', 'emptyLibrary', 'life', 'poison'],
    );
  });

  it('offers a saga sacrifice and a commander return to the local player', () => {
    let state = baseState();
    state = gamesReducer(state, notice(Event_GameLogNotice_NoticeType.SBA_SAGA_SACRIFICE, { cardId: 10, cardName: 'Saga', value: 3 }));
    expect(state.games[1].sagaSacrifices).toEqual([{ cardId: 10, cardName: 'Saga', chapters: 3 }]);
    // The same card is offered once.
    state = gamesReducer(state, notice(Event_GameLogNotice_NoticeType.SBA_SAGA_SACRIFICE, { cardId: 10, cardName: 'Saga', value: 3 }));
    expect(state.games[1].sagaSacrifices).toHaveLength(1);

    state = gamesReducer(state, notice(Event_GameLogNotice_NoticeType.COMMANDER_ZONE_CHANGE, {
      cardId: 11, cardName: 'Commander', zoneName: 'grave', value: 2,
    }));
    expect(state.games[1].commanderReturns).toEqual([
      { zoneName: 'grave', cardId: 11, position: 2, cardName: 'Commander' },
    ]);
    // Not the local player: no offer.
    state = gamesReducer(state, notice(Event_GameLogNotice_NoticeType.COMMANDER_ZONE_CHANGE, {
      cardId: 12, cardName: 'Other', zoneName: 'grave',
    }, 2));
    expect(state.games[1].commanderReturns).toHaveLength(1);
  });

  it('tracks partial resolutions and resolve refusals, clearing them on undo', () => {
    let state = baseState();
    state = gamesReducer(state, notice(Event_GameLogNotice_NoticeType.CARD_PARTIALLY_RESOLVED, {
      cardName: 'Opt', reason: '  finish by hand: Scry  ',
    }));
    expect(state.games[1].partialReminder).toEqual({ cardName: 'Opt', playerId: 1, warning: 'finish by hand: Scry' });

    state = gamesReducer(state, notice(Event_GameLogNotice_NoticeType.RESOLVE_REFUSED, { cardId: 10, cardName: 'Opt', reason: 'targets' }));
    expect(state.games[1].resolveRefusals?.['1:10']).toEqual({ playerId: 1, cardName: 'Opt', reason: 'targets' });

    state = gamesReducer(state, notice(Event_GameLogNotice_NoticeType.RESOLVE_UNDONE, { cardName: 'Opt' }));
    expect(state.games[1].partialReminder).toBeUndefined();
    expect(state.games[1].lastResolve).toBeUndefined();
  });

  it('a partial resolve with a blank reason keeps no reminder', () => {
    const state = gamesReducer(baseState(), notice(Event_GameLogNotice_NoticeType.CARD_PARTIALLY_RESOLVED, {
      cardName: 'Opt', reason: '   ',
    }));
    expect(state.games[1].partialReminder).toBeUndefined();
    // The raw (untrimmed) reason is what lastResolve records; the reminder is the trimmed one.
    expect(state.games[1].lastResolve?.partialWarning).toBe('   ');
  });

  it('marks an entering attacker that is already on the table', () => {
    const state = gamesReducer(baseState(), notice(Event_GameLogNotice_NoticeType.ENTERED_ATTACKING, { cardId: 10 }));
    expect(state.games[1].players[1].zones.table.byId[10].attacking).toBe(true);
  });

  it('marks an entering attacker with a fresh clone, leaving the stored card untouched', () => {
    const state = baseState();
    const before = state.games[1].players[1].zones.table.byId[10];
    const next = gamesReducer(state, notice(Event_GameLogNotice_NoticeType.ENTERED_ATTACKING, { cardId: 10 }));
    const after = next.games[1].players[1].zones.table.byId[10];
    expect(after).not.toBe(before);
    expect(after.attacking).toBe(true);
    expect(before.attacking).toBe(false);
    expect(next.games[1].players[1].zones.table).not.toBe(state.games[1].players[1].zones.table);
  });

  it('marks an entering attacker whose stored card is frozen, as the dev store freezes it', () => {
    const state = baseState();
    Object.freeze(state.games[1].players[1].zones.table.byId[10]);
    const next = gamesReducer(state, notice(Event_GameLogNotice_NoticeType.ENTERED_ATTACKING, { cardId: 10 }));
    expect(next.games[1].players[1].zones.table.byId[10].attacking).toBe(true);
  });

  it('keeps dig reveals only when the server sent cards', () => {
    const revealedCards = [{ id: 1, name: 'Opt', providerId: '' }];
    const withCards = gamesReducer(baseState(), notice(Event_GameLogNotice_NoticeType.DIG_UNTIL, { revealedCards }));
    expect(withCards.games[1].digReveal).toMatchObject({ playerId: 1, cards: revealedCards });

    const state = baseState();
    expect(gamesReducer(state, notice(Event_GameLogNotice_NoticeType.DIG_UNTIL))).toBe(state);
  });

  it('drops an unknown notice type and a commander zone change without details', () => {
    const state = baseState();
    expect(gamesReducer(state, notice(9999 as Event_GameLogNotice_NoticeType))).toBe(state);
    expect(gamesReducer(state, notice(Event_GameLogNotice_NoticeType.COMMANDER_ZONE_CHANGE))).toBe(state);
  });
});

describe('gameLogNotice appends a line for every known notice', () => {
  const cases: [string, Event_GameLogNotice_NoticeType, NoticeDetails | undefined][] = [
    ['COMMANDER_DAMAGE_LETHAL', Event_GameLogNotice_NoticeType.COMMANDER_DAMAGE_LETHAL, {}],
    ['MONARCH_DRAW', Event_GameLogNotice_NoticeType.MONARCH_DRAW, {}],
    ['TRIGGER_OFFERED', Event_GameLogNotice_NoticeType.TRIGGER_OFFERED, {}],
    ['ABILITY_ACTIVATED', Event_GameLogNotice_NoticeType.ABILITY_ACTIVATED, {}],
    ['LETHAL_DAMAGE', Event_GameLogNotice_NoticeType.LETHAL_DAMAGE, {}],
    ['LOYALTY_ZERO', Event_GameLogNotice_NoticeType.LOYALTY_ZERO, {}],
    ['SBA_LEGEND_RULE', Event_GameLogNotice_NoticeType.SBA_LEGEND_RULE, { value: 2 }],
    ['SBA_LEGEND_RULE without details', Event_GameLogNotice_NoticeType.SBA_LEGEND_RULE, undefined],
    ['SBA_ZERO_TOUGHNESS', Event_GameLogNotice_NoticeType.SBA_ZERO_TOUGHNESS, {}],
    ['SBA_UNATTACHED_AURA', Event_GameLogNotice_NoticeType.SBA_UNATTACHED_AURA, {}],
    ['ZONE_ALL_CAPPED', Event_GameLogNotice_NoticeType.ZONE_ALL_CAPPED, {}],
    ['GRAVEYARD_CARD_MOVED', Event_GameLogNotice_NoticeType.GRAVEYARD_CARD_MOVED, { zoneName: 'grave' }],
    ['GRAVEYARD_REDIRECTED', Event_GameLogNotice_NoticeType.GRAVEYARD_REDIRECTED, { zoneName: 'grave' }],
    ['REGENERATED', Event_GameLogNotice_NoticeType.REGENERATED, {}],
    ['DAMAGE_PREVENTED', Event_GameLogNotice_NoticeType.DAMAGE_PREVENTED, {}],
    ['ALT_CAST_EXILED', Event_GameLogNotice_NoticeType.ALT_CAST_EXILED, {}],
    ['SPELL_LEFT_STACK', Event_GameLogNotice_NoticeType.SPELL_LEFT_STACK, {}],
    ['CAST_RESTRICTED', Event_GameLogNotice_NoticeType.CAST_RESTRICTED, {}],
    ['LIBRARY_LOOKED', Event_GameLogNotice_NoticeType.LIBRARY_LOOKED, {}],
    ['AURA_ATTACHED', Event_GameLogNotice_NoticeType.AURA_ATTACHED, {}],
    ['OFFER_GROUP_STOPPED', Event_GameLogNotice_NoticeType.OFFER_GROUP_STOPPED, { remaining: 2 }],
    ['OFFERS_MERGED', Event_GameLogNotice_NoticeType.OFFERS_MERGED, { value: 2, remaining: 3 }],
    ['SHORTCUT_DONE', Event_GameLogNotice_NoticeType.SHORTCUT_DONE, {}],
    ['SHORTCUT_REFUSED', Event_GameLogNotice_NoticeType.SHORTCUT_REFUSED, {}],
    ['UNDO_RESOLVE_FAILED', Event_GameLogNotice_NoticeType.UNDO_RESOLVE_FAILED, {}],
    ['TRIGGER_FLOOD_CAPPED', Event_GameLogNotice_NoticeType.TRIGGER_FLOOD_CAPPED, { value: 5 }],
    ['EOT_BUFFS_CLEARED', Event_GameLogNotice_NoticeType.EOT_BUFFS_CLEARED, { value: 2 }],
    ['EFFECT_STATICS_ENDED', Event_GameLogNotice_NoticeType.EFFECT_STATICS_ENDED, { value: 1 }],
    ['LAND_PLAY_LIMIT', Event_GameLogNotice_NoticeType.LAND_PLAY_LIMIT, {}],
    ['CONTROL_CHANGED', Event_GameLogNotice_NoticeType.CONTROL_CHANGED, {}],
    ['SPELL_COUNTERED', Event_GameLogNotice_NoticeType.SPELL_COUNTERED, {}],
    ['ENTERED_ATTACKING without a token', Event_GameLogNotice_NoticeType.ENTERED_ATTACKING, { cardId: -1 }],
    ['PHASED_OUT', Event_GameLogNotice_NoticeType.PHASED_OUT, {}],
    ['PHASED_IN', Event_GameLogNotice_NoticeType.PHASED_IN, {}],
    ['ENTERED_TAPPED', Event_GameLogNotice_NoticeType.ENTERED_TAPPED, {}],
    ['MANA_ADDED', Event_GameLogNotice_NoticeType.MANA_ADDED, {}],
    ['ALT_COST_PAID', Event_GameLogNotice_NoticeType.ALT_COST_PAID, {}],
    ['COST_PAID', Event_GameLogNotice_NoticeType.COST_PAID, {}],
    ['CYCLED', Event_GameLogNotice_NoticeType.CYCLED, {}],
    ['MANA_REFUSED', Event_GameLogNotice_NoticeType.MANA_REFUSED, {}],
    ['MANA_UNDONE', Event_GameLogNotice_NoticeType.MANA_UNDONE, {}],
    ['UNDO_MANA_FAILED', Event_GameLogNotice_NoticeType.UNDO_MANA_FAILED, {}],
    ['COMBAT_REFUSED', Event_GameLogNotice_NoticeType.COMBAT_REFUSED, {}],
    ['LIBRARY_SEARCHED found', Event_GameLogNotice_NoticeType.LIBRARY_SEARCHED, { value: 1 }],
    ['LIBRARY_SEARCHED empty', Event_GameLogNotice_NoticeType.LIBRARY_SEARCHED, { value: 0 }],
    ['COMBAT_DAMAGE_DEALT', Event_GameLogNotice_NoticeType.COMBAT_DAMAGE_DEALT, {}],
    ['COMBAT_DAMAGE_UNDONE', Event_GameLogNotice_NoticeType.COMBAT_DAMAGE_UNDONE, {}],
    ['COMMANDER_PAIRING', Event_GameLogNotice_NoticeType.COMMANDER_PAIRING, {}],
    ['RESOLVE_REFUSED without details', Event_GameLogNotice_NoticeType.RESOLVE_REFUSED, undefined],
    ['SBA_SAGA_SACRIFICE without details', Event_GameLogNotice_NoticeType.SBA_SAGA_SACRIFICE, undefined],
    ['HAND_SIZE_EXCEEDED without a count', Event_GameLogNotice_NoticeType.HAND_SIZE_EXCEEDED, undefined],
    ['GAME_END_EFFECT without a name', Event_GameLogNotice_NoticeType.GAME_END_EFFECT, undefined],
  ];

  it.each(cases)('%s', (_label, type, overrides) => {
    const state = baseState();
    const result = gamesReducer(state, notice(type, overrides));

    expect(result.games[1].messages).toHaveLength(1);
    expect(lineText(result.games[1].messages[0]).length).toBeGreaterThan(0);
    expect(result.games[1].messages[0].kind).toBe('event');
  });
});

describe('zone events', () => {
  it('zoneShuffled logs the shuffle and clears a hidden zone’s known cards', () => {
    const state = baseState({
      players: {
        1: makePlayerEntry({
          properties: makePlayerProperties({ playerId: 1, userInfo: { name: 'Alice' } }),
          zones: { deck: makeZoneEntry({ name: 'deck', type: 2, cards: [makeCard({ id: 10 })], cardCount: 30 }) },
        }),
      },
    });

    const result = gamesReducer(state, Actions.zoneShuffled({
      gameId: 1, playerId: 1, data: create(Event_ShuffleSchema, { zoneName: 'deck' }), timeReceived: 1000,
    }));

    expect(result.games[1].players[1].zones.deck.order).toEqual([]);
    expect(result.games[1].players[1].zones.deck.byId).toEqual({});
    expect(lineText(lastMessage(result))).toBe('Alice shuffles their library.');
  });

  it('zoneDumped logs how many cards were seen', () => {
    const result = gamesReducer(baseState(), Actions.zoneDumped({
      gameId: 1, playerId: 1,
      data: create(Event_DumpZoneSchema, { zoneOwnerId: 1, zoneName: 'hand', numberCards: 3 }),
      timeReceived: 1000,
    }));
    expect(lineText(lastMessage(result))).toContain('3');
  });

  it('dieRolled logs every die and records only d20 rolls on an open roll-off', () => {
    let state = baseState({ rollOff: { rolls: [] } });
    state = gamesReducer(state, Actions.dieRolled({
      gameId: 1, playerId: 1, data: create(Event_RollDieSchema, { sides: 20, value: 17, values: [17] }), timeReceived: 1000,
    }));
    expect(state.games[1].rollOff?.rolls).toEqual([{ playerId: 1, value: 17 }]);
    expect(lineText(lastMessage(state))).toContain('17');

    state = gamesReducer(state, Actions.dieRolled({
      gameId: 1, playerId: 2, data: create(Event_RollDieSchema, { sides: 6, value: 4, values: [4] }), timeReceived: 1001,
    }));
    expect(state.games[1].rollOff?.rolls).toEqual([{ playerId: 1, value: 17 }]);

    state = gamesReducer(state, Actions.dieRolled({
      gameId: 1, playerId: 2, data: create(Event_RollDieSchema, { sides: 20, value: 5, values: [5] }), timeReceived: 1002,
    }));
    expect(state.games[1].rollOff?.rolls).toHaveLength(2);

    // A resolved roll-off no longer collects rolls (Immer freezes state, so start fresh).
    const resolved = baseState({ rollOff: { rolls: [{ playerId: 1, value: 17 }], winnerId: 1 } });
    state = gamesReducer(resolved, Actions.dieRolled({
      gameId: 1, playerId: 2, data: create(Event_RollDieSchema, { sides: 20, value: 9, values: [9] }), timeReceived: 1003,
    }));
    expect(state.games[1].rollOff?.rolls).toHaveLength(1);
  });

  it('unknown games are no-ops', () => {
    const state = baseState();
    expect(gamesReducer(state, Actions.zoneShuffled({ gameId: 9, playerId: 1, data: {} }))).toBe(state);
    expect(gamesReducer(state, Actions.zoneDumped({ gameId: 9, playerId: 1, data: {} }))).toBe(state);
    expect(gamesReducer(state, Actions.dieRolled({ gameId: 9, playerId: 1, data: {} }))).toBe(state);
  });
});

describe('hand size hold', () => {
  it('HAND_SIZE_KEPT logs the override and clears the hold', () => {
    let state = gamesReducer(baseState(), notice(Event_GameLogNotice_NoticeType.HAND_SIZE_EXCEEDED, { value: 9, limit: 7 }));
    state = gamesReducer(state, notice(Event_GameLogNotice_NoticeType.HAND_SIZE_KEPT, { value: 9, limit: 7 }));
    expect(state.games[1].handSizeAlert).toBeUndefined();
    expect(lastMessage(state)?.descriptor).toMatchObject({ kind: 'handSizeKept', params: { count: 9, limit: 7 } });
  });

  it('the snapshot sets the hold from hand_size_hold and clears it when the hold is absent', () => {
    let state = gamesReducer(baseState(), Actions.handSizeHoldSnapshot({
      gameId: 1, hold: { playerId: 1, handSize: 10, limit: 7 }, timeReceived: 5,
    }));
    expect(state.games[1].handSizeAlert).toEqual({ playerId: 1, count: 10, limit: 7, timeReceived: 5 });
    state = gamesReducer(state, Actions.handSizeHoldSnapshot({ gameId: 1, hold: undefined, timeReceived: 6 }));
    expect(state.games[1].handSizeAlert).toBeUndefined();
  });
});

describe('hand size hold without a limit', () => {
  it('stores no limit when the server did not send one, and words the log without a number', () => {
    let state = gamesReducer(baseState(), notice(Event_GameLogNotice_NoticeType.HAND_SIZE_EXCEEDED, { value: 9 }));
    expect(state.games[1].handSizeAlert?.limit).toBeUndefined();
    expect(lineText(lastMessage(state))).toBe('Alice ends the turn with 9 cards in hand and must discard down.');
    state = gamesReducer(state, notice(Event_GameLogNotice_NoticeType.HAND_SIZE_KEPT, { value: 9 }));
    expect(lineText(lastMessage(state))).toBe('Alice keeps 9 cards in hand.');
  });

  it('does not reconcile an unknown limit as 0: the hold survives a hand count change', () => {
    let state = gamesReducer(baseState(), notice(Event_GameLogNotice_NoticeType.HAND_SIZE_EXCEEDED, { value: 9 }));
    state = gamesReducer(state, Actions.zoneCardCountAdjusted({ gameId: 1, playerId: 1, zoneName: 'hand', delta: -1 }));
    expect(state.games[1].handSizeAlert).toBeDefined();
  });
});

describe('hand size hold with a limit of 0', () => {
  it('keeps a real limit of 0 from the notice and the snapshot, and clears when the hand is empty', () => {
    let state = gamesReducer(baseState(), notice(Event_GameLogNotice_NoticeType.HAND_SIZE_EXCEEDED, { value: 2, limit: 0 }));
    expect(state.games[1].handSizeAlert?.limit).toBe(0);
    expect(lineText(lastMessage(state))).toContain('must discard down to 0.');
    state = gamesReducer(state, Actions.handSizeHoldSnapshot({
      gameId: 1, hold: { playerId: 1, handSize: 2, limit: 0 }, timeReceived: 5,
    }));
    expect(state.games[1].handSizeAlert).toEqual({ playerId: 1, count: 2, limit: 0, timeReceived: 5 });

    state = gamesReducer(state, Actions.zoneCardCountAdjusted({ gameId: 1, playerId: 1, zoneName: 'hand', delta: 2 }));
    state = gamesReducer(state, Actions.zoneCardCountAdjusted({ gameId: 1, playerId: 1, zoneName: 'hand', delta: -1 }));
    expect(state.games[1].handSizeAlert).toMatchObject({ count: 1, limit: 0 });
    state = gamesReducer(state, Actions.zoneCardCountAdjusted({ gameId: 1, playerId: 1, zoneName: 'hand', delta: -1 }));
    expect(state.games[1].handSizeAlert).toBeUndefined();
  });
});

describe('alert and offer dismissers', () => {
  it('dismisses saga sacrifices, commander returns and dig reveals', () => {
    let state = baseState({
      sagaSacrifices: [{ cardId: 1, cardName: 'A', chapters: 1 }, { cardId: 2, cardName: 'B', chapters: 2 }],
      commanderReturns: [{ zoneName: 'grave', cardId: 1, position: 0, cardName: 'A' }],
      digReveal: { playerId: 1, cards: [], foundId: 0, foundZone: '', timeReceived: 0 },
    });

    state = gamesReducer(state, Actions.sagaSacrificeDismissed({ gameId: 1, cardId: 1 }));
    expect(state.games[1].sagaSacrifices?.map((o) => o.cardId)).toEqual([2]);

    state = gamesReducer(state, Actions.commanderReturnDismissed({ gameId: 1, zoneName: 'grave', cardId: 1 }));
    expect(state.games[1].commanderReturns).toEqual([]);

    state = gamesReducer(state, Actions.digRevealDismissed({ gameId: 1 }));
    expect(state.games[1].digReveal).toBeUndefined();
  });

  it('ignores dismissals when nothing is pending', () => {
    const state = baseState();
    expect(gamesReducer(state, Actions.sagaSacrificeDismissed({ gameId: 1, cardId: 1 }))).toBe(state);
    expect(gamesReducer(state, Actions.commanderReturnDismissed({ gameId: 1, zoneName: 'grave', cardId: 1 }))).toBe(state);
    expect(gamesReducer(state, Actions.lethalAlertDismissed({ gameId: 1, id: 'x' }))).toBe(state);
    expect(gamesReducer(state, Actions.gameEndEffectDismissed({ gameId: 1, id: 'x' }))).toBe(state);
    expect(gamesReducer(state, Actions.partialReminderDismissed({ gameId: 1 }))).toBe(state);
    expect(gamesReducer(state, Actions.digRevealDismissed({ gameId: 1 }))).toBe(state);
    expect(gamesReducer(state, Actions.lastResolveDismissed({ gameId: 1 }))).toBe(state);
  });

  it('keeps one lethal alert and one game-end effect until the last is dismissed', () => {
    let state = baseState({
      lethalAlerts: [
        { id: 'a', reason: 'life', playerId: 1, timeReceived: 0 },
        { id: 'b', reason: 'poison', playerId: 1, timeReceived: 0 },
      ],
      gameEndEffects: [
        { id: 'a', playerId: 1, cardName: 'X', outcome: 'wins', timeReceived: 0 },
        { id: 'b', playerId: 1, cardName: 'Y', outcome: 'loses', timeReceived: 0 },
      ],
    });

    state = gamesReducer(state, Actions.lethalAlertDismissed({ gameId: 1, id: 'a' }));
    expect(state.games[1].lethalAlerts?.map((a) => a.id)).toEqual(['b']);
    state = gamesReducer(state, Actions.lethalAlertDismissed({ gameId: 1, id: 'b' }));
    expect(state.games[1].lethalAlerts).toBeUndefined();

    state = gamesReducer(state, Actions.gameEndEffectDismissed({ gameId: 1, id: 'a' }));
    expect(state.games[1].gameEndEffects?.map((a) => a.id)).toEqual(['b']);
    state = gamesReducer(state, Actions.gameEndEffectDismissed({ gameId: 1, id: 'b' }));
    expect(state.games[1].gameEndEffects).toBeUndefined();
  });

  it('lastResolveDismissed leaves the partial reminder, and partialReminderDismissed leaves lastResolve', () => {
    const state = baseState({
      lastResolve: { cardName: 'Opt', playerId: 1, partialWarning: 'finish by hand' },
      partialReminder: { cardName: 'Opt', playerId: 1, warning: 'finish by hand' },
    });

    const result = gamesReducer(state, Actions.lastResolveDismissed({ gameId: 1 }));

    expect(result.games[1].lastResolve).toBeUndefined();
    expect(result.games[1].partialReminder).toEqual({ cardName: 'Opt', playerId: 1, warning: 'finish by hand' });

    const other = gamesReducer(state, Actions.partialReminderDismissed({ gameId: 1 }));
    expect(other.games[1].partialReminder).toBeUndefined();
    expect(other.games[1].lastResolve).toEqual(state.games[1].lastResolve);
  });

  it('ignores dismissals for an unknown game', () => {
    const state = baseState();
    for (const action of [
      Actions.sagaSacrificeDismissed({ gameId: 9, cardId: 1 }),
      Actions.commanderReturnDismissed({ gameId: 9, zoneName: 'grave', cardId: 1 }),
      Actions.lethalAlertDismissed({ gameId: 9, id: 'x' }),
      Actions.gameEndEffectDismissed({ gameId: 9, id: 'x' }),
      Actions.partialReminderDismissed({ gameId: 9 }),
      Actions.digRevealDismissed({ gameId: 9 }),
      Actions.lastResolveDismissed({ gameId: 9 }),
    ]) {
      expect(gamesReducer(state, action)).toBe(state);
    }
  });
});

describe('gameLogNotice without details falls back to defaults', () => {
  // Every notice that always logs a line, so the bare event exercises each `details?.x ?? default`.
  const types: [string, Event_GameLogNotice_NoticeType][] = [
    ['COMMANDER_DAMAGE_LETHAL', Event_GameLogNotice_NoticeType.COMMANDER_DAMAGE_LETHAL],
    ['LIFE_LETHAL', Event_GameLogNotice_NoticeType.LIFE_LETHAL],
    ['POISON_LETHAL', Event_GameLogNotice_NoticeType.POISON_LETHAL],
    ['EMPTY_LIBRARY_DRAW', Event_GameLogNotice_NoticeType.EMPTY_LIBRARY_DRAW],
    ['HAND_SIZE_EXCEEDED', Event_GameLogNotice_NoticeType.HAND_SIZE_EXCEEDED],
    ['GAME_END_EFFECT', Event_GameLogNotice_NoticeType.GAME_END_EFFECT],
    ['MONARCH_DRAW', Event_GameLogNotice_NoticeType.MONARCH_DRAW],
    ['CARD_RESOLVED', Event_GameLogNotice_NoticeType.CARD_RESOLVED],
    ['CARD_PARTIALLY_RESOLVED', Event_GameLogNotice_NoticeType.CARD_PARTIALLY_RESOLVED],
    ['RESOLVE_REFUSED', Event_GameLogNotice_NoticeType.RESOLVE_REFUSED],
    ['TRIGGER_OFFERED', Event_GameLogNotice_NoticeType.TRIGGER_OFFERED],
    ['ABILITY_ACTIVATED', Event_GameLogNotice_NoticeType.ABILITY_ACTIVATED],
    ['RESOLVE_UNDONE', Event_GameLogNotice_NoticeType.RESOLVE_UNDONE],
    ['LETHAL_DAMAGE', Event_GameLogNotice_NoticeType.LETHAL_DAMAGE],
    ['LOYALTY_ZERO', Event_GameLogNotice_NoticeType.LOYALTY_ZERO],
    ['SBA_SAGA_SACRIFICE', Event_GameLogNotice_NoticeType.SBA_SAGA_SACRIFICE],
    ['SBA_LEGEND_RULE', Event_GameLogNotice_NoticeType.SBA_LEGEND_RULE],
    ['SBA_ZERO_TOUGHNESS', Event_GameLogNotice_NoticeType.SBA_ZERO_TOUGHNESS],
    ['SBA_UNATTACHED_AURA', Event_GameLogNotice_NoticeType.SBA_UNATTACHED_AURA],
    ['ZONE_ALL_CAPPED', Event_GameLogNotice_NoticeType.ZONE_ALL_CAPPED],
    ['GRAVEYARD_CARD_MOVED', Event_GameLogNotice_NoticeType.GRAVEYARD_CARD_MOVED],
    ['GRAVEYARD_REDIRECTED', Event_GameLogNotice_NoticeType.GRAVEYARD_REDIRECTED],
    ['REGENERATED', Event_GameLogNotice_NoticeType.REGENERATED],
    ['DAMAGE_PREVENTED', Event_GameLogNotice_NoticeType.DAMAGE_PREVENTED],
    ['ALT_CAST_EXILED', Event_GameLogNotice_NoticeType.ALT_CAST_EXILED],
    ['SPELL_LEFT_STACK', Event_GameLogNotice_NoticeType.SPELL_LEFT_STACK],
    ['CAST_RESTRICTED', Event_GameLogNotice_NoticeType.CAST_RESTRICTED],
    ['LIBRARY_LOOKED', Event_GameLogNotice_NoticeType.LIBRARY_LOOKED],
    ['AURA_ATTACHED', Event_GameLogNotice_NoticeType.AURA_ATTACHED],
    ['PHASE_STOP', Event_GameLogNotice_NoticeType.PHASE_STOP],
    ['OFFER_GROUP_STOPPED', Event_GameLogNotice_NoticeType.OFFER_GROUP_STOPPED],
    ['SHORTCUT_DONE', Event_GameLogNotice_NoticeType.SHORTCUT_DONE],
    ['SHORTCUT_REFUSED', Event_GameLogNotice_NoticeType.SHORTCUT_REFUSED],
    ['UNDO_RESOLVE_FAILED', Event_GameLogNotice_NoticeType.UNDO_RESOLVE_FAILED],
    ['TRIGGER_FLOOD_CAPPED', Event_GameLogNotice_NoticeType.TRIGGER_FLOOD_CAPPED],
    ['EOT_BUFFS_CLEARED', Event_GameLogNotice_NoticeType.EOT_BUFFS_CLEARED],
    ['EFFECT_STATICS_ENDED', Event_GameLogNotice_NoticeType.EFFECT_STATICS_ENDED],
    ['LAND_PLAY_LIMIT', Event_GameLogNotice_NoticeType.LAND_PLAY_LIMIT],
    ['CONTROL_CHANGED', Event_GameLogNotice_NoticeType.CONTROL_CHANGED],
    ['SPELL_COUNTERED', Event_GameLogNotice_NoticeType.SPELL_COUNTERED],
    ['ENTERED_ATTACKING', Event_GameLogNotice_NoticeType.ENTERED_ATTACKING],
    ['PHASED_OUT', Event_GameLogNotice_NoticeType.PHASED_OUT],
    ['PHASED_IN', Event_GameLogNotice_NoticeType.PHASED_IN],
    ['ENTERED_TAPPED', Event_GameLogNotice_NoticeType.ENTERED_TAPPED],
    ['MANA_ADDED', Event_GameLogNotice_NoticeType.MANA_ADDED],
    ['ALT_COST_PAID', Event_GameLogNotice_NoticeType.ALT_COST_PAID],
    ['COST_PAID', Event_GameLogNotice_NoticeType.COST_PAID],
    ['CYCLED', Event_GameLogNotice_NoticeType.CYCLED],
    ['MANA_REFUSED', Event_GameLogNotice_NoticeType.MANA_REFUSED],
    ['MANA_UNDONE', Event_GameLogNotice_NoticeType.MANA_UNDONE],
    ['UNDO_MANA_FAILED', Event_GameLogNotice_NoticeType.UNDO_MANA_FAILED],
    ['COMBAT_REFUSED', Event_GameLogNotice_NoticeType.COMBAT_REFUSED],
    ['LIBRARY_SEARCHED', Event_GameLogNotice_NoticeType.LIBRARY_SEARCHED],
    ['COMBAT_DAMAGE_DEALT', Event_GameLogNotice_NoticeType.COMBAT_DAMAGE_DEALT],
    ['COMBAT_DAMAGE_UNDONE', Event_GameLogNotice_NoticeType.COMBAT_DAMAGE_UNDONE],
    ['COMMANDER_PAIRING', Event_GameLogNotice_NoticeType.COMMANDER_PAIRING],
    ['UNDO_DRAW_FAILED', Event_GameLogNotice_NoticeType.UNDO_DRAW_FAILED],
  ];

  it.each(types)('%s logs a line', (_label, type) => {
    const state = baseState();
    const result = gamesReducer(state, notice(type));

    expect(result.games[1].messages).toHaveLength(1);
    expect(lineText(result.games[1].messages[0]).length).toBeGreaterThan(0);
  });

  it('drops the card name when the server marks the card as not visible', () => {
    const state = gamesReducer(
      baseState(),
      notice(Event_GameLogNotice_NoticeType.SBA_LEGEND_RULE, { cardId: -1, cardName: 'Hidden' }),
    );
    expect(lineText(state.games[1].messages[0])).not.toContain('Hidden');
  });

  it('drops a resolve refusal once the card resolves', () => {
    const state = baseState({ resolveRefusals: { '1:10': { playerId: 1, cardName: 'Opt', reason: 'targets' } } });
    const result = gamesReducer(state, notice(Event_GameLogNotice_NoticeType.CARD_RESOLVED, { cardId: 10, cardName: 'Opt' }));
    expect(result.games[1].resolveRefusals).toBeUndefined();
  });

  it('caps the event log at MAX_GAME_MESSAGES', () => {
    const filled = Array.from({ length: MAX_GAME_MESSAGES }, (_, i) => ({
      playerId: 1, message: `m${i}`, timeReceived: i, kind: 'event' as const,
    }));
    const result = gamesReducer(
      baseState({ messages: filled }),
      notice(Event_GameLogNotice_NoticeType.MONARCH_DRAW),
    );
    expect(result.games[1].messages).toHaveLength(MAX_GAME_MESSAGES);
    expect(lineText(result.games[1].messages.at(-1))).not.toBe('m0');
  });
});

describe('refusal slice', () => {
  const T = Event_GameLogNotice_NoticeType;
  const refused = { cardId: 10, cardName: 'Grizzly Bears', reason: 'timing' };
  const apply = (state: GamesState, noticeType: Event_GameLogNotice_NoticeType) =>
    gamesReducer(state, notice(noticeType, refused));

  const refusalNotices = [T.CAST_RESTRICTED, T.RESOLVE_REFUSED, T.UNDO_RESOLVE_FAILED, T.COMBAT_REFUSED];
  it.each(refusalNotices)('records refusal notice %s with its seq', (noticeType) => {
    const result = apply(baseState(), noticeType);
    expect(result.games[1].refusalSeq).toBe(1);
    expect(result.games[1].refusals).toEqual([{ seq: 1, noticeType, playerId: 1, timeReceived: 1000, ...refused }]);
  });

  it('records no refusal for any other notice', () => {
    const result = apply(baseState(), T.MONARCH_DRAW);
    expect(result.games[1].refusals).toBeUndefined();
    expect(result.games[1].refusalSeq).toBeUndefined();
  });

  it('keeps the newest MAX_GAME_REFUSALS while the seq keeps rising', () => {
    let state = baseState();
    for (let i = 0; i < MAX_GAME_REFUSALS + 3; i++) {
      state = apply(state, T.RESOLVE_REFUSED);
    }
    const { refusals, refusalSeq } = state.games[1];
    expect(refusalSeq).toBe(MAX_GAME_REFUSALS + 3);
    expect(refusals).toHaveLength(MAX_GAME_REFUSALS);
    expect(refusals?.[0].seq).toBe(4);
    expect(refusals?.at(-1)?.seq).toBe(MAX_GAME_REFUSALS + 3);
  });
});
