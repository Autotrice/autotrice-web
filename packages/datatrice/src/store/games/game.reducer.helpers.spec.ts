import { create, isFieldSet } from '@bufbuild/protobuf';
import {
  CardAttribute,
  Event_AttachCardSchema,
  Event_CreateTokenSchema,
  Event_GameStateChangedSchema,
  Event_SetCardAttrSchema,
  ServerInfo_CardCounterSchema,
  ServerInfo_CardSchema,
  ServerInfo_EotSummarySchema,
  ServerInfo_PlayerSchema,
  ServerInfo_ResolveHistoryEntrySchema,
  ServerInfo_UserSchema,
} from '@autotrice/sockatrice/generated';
import {
  buildTokenCard,
  cardAttachFields,
  cardAttrFields,
  carryForwardResyncState,
  gameInfoUpdateFrom,
  gameSecondsNow,
  hasNoticeStateSnapshot,
  isFullStateEvent,
  MAX_GAME_MESSAGES,
  mergeCardCounter,
  normalizePlayers,
  pushEventMessage,
  resetCardState,
  resolveHistoryFrom,
} from './game.reducer.helpers';
import { makeCard, makeGameEntry, makePlayerEntry, makePlayerProperties, makeZoneEntry } from '../../testing/fixtures/games';
import { lineText } from './renderedLog.fixture';

describe('pushEventMessage', () => {
  it('stamps the event and its game seconds with the given time, not the wall clock', () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(99_000);
    try {
      const game = makeGameEntry({ secondsElapsed: 42, secondsElapsedAt: 5_000, messages: [] });

      pushEventMessage(game, 7, 'A recorded event.', 8_900);

      expect(game.messages).toEqual([{
        playerId: 7,
        message: 'A recorded event.',
        timeReceived: 8_900,
        gameSeconds: 45,
        kind: 'event',
      }]);
      expect(now.mock.calls).toEqual([]);
    } finally {
      now.mockRestore();
    }
  });

  it('no-ops when the message is null or empty', () => {
    const game = makeGameEntry({ messages: [] });
    pushEventMessage(game, 1, null, 1234);
    pushEventMessage(game, 1, undefined, 1234);
    pushEventMessage(game, 1, '', 1234);
    expect(game.messages).toHaveLength(0);
  });

  it('no-ops when a descriptor renders nothing', () => {
    const game = makeGameEntry({ messages: [] });
    const nobody = { actor: { id: 1, name: 'Alice' }, target: null, lend: false, mode: 'top', zoneName: 'deck', count: 0 };
    pushEventMessage(game, 1, { kind: 'cardsRevealed', params: nobody as never }, 1234);
    pushEventMessage(game, 1, {
      kind: 'cardAttrChanged', params: { actor: { id: 1, name: 'Alice' }, cardName: 'Bolt', attribute: 999 as never, value: '1' },
    }, 1234);
    expect(game.messages).toHaveLength(0);
  });

  it('stores only the descriptor of a structured event', () => {
    const game = makeGameEntry({ messages: [] });
    const descriptor = { kind: 'cardDestroyed', params: { actor: { id: 2, name: 'Alice' }, cardName: 'Bolt' } } as const;
    pushEventMessage(game, 2, descriptor, 1234);
    expect(game.messages).toEqual([{ playerId: 2, descriptor, timeReceived: 1234, gameSeconds: expect.any(Number), kind: 'event' }]);
    expect(lineText(game.messages[0])).toBe('Alice destroys Bolt.');
  });

  it('appends an event message with playerId, kind and a timestamp', () => {
    const game = makeGameEntry({ messages: [] });
    pushEventMessage(game, 3, 'Alice plays Bolt.', 1234);
    expect(game.messages).toHaveLength(1);
    expect(lineText(game.messages[0])).toBe('Alice plays Bolt.');
    expect(game.messages[0].playerId).toBe(3);
    expect(game.messages[0].kind).toBe('event');
    expect(typeof game.messages[0].timeReceived).toBe('number');
  });

  it(`caps the log at MAX_GAME_MESSAGES (${MAX_GAME_MESSAGES})`, () => {
    const messages = Array.from({ length: MAX_GAME_MESSAGES }, (_, i) => ({
      playerId: 1,
      message: `msg-${i}`,
      timeReceived: i,
      kind: 'event' as const,
    }));
    const game = makeGameEntry({ messages });
    pushEventMessage(game, 1, 'overflow', 1234);
    expect(game.messages).toHaveLength(MAX_GAME_MESSAGES);
    expect(lineText(game.messages[MAX_GAME_MESSAGES - 1])).toBe('overflow');
    expect(lineText(game.messages[0])).not.toBe('msg-0');
  });
});

describe('gameSecondsNow', () => {
  it.each([
    { anchor: undefined, now: 8_900, expected: 42 },
    { anchor: 5_000, now: 8_900, expected: 45 },
    { anchor: 5_000, now: 4_000, expected: 42 },
    { anchor: 0, now: 1_900, expected: 43 },
  ])('returns $expected at $now with clock anchor $anchor', ({ anchor, now, expected }) => {
    const game = makeGameEntry({ secondsElapsed: 42, secondsElapsedAt: anchor });

    expect(gameSecondsNow(game, now)).toBe(expected);
  });
});

describe('normalizePlayers', () => {
  it('returns an empty map for an empty player list', () => {
    expect(normalizePlayers([])).toEqual({});
  });

  it('normalizes a player with empty zone/counter/arrow lists', () => {
    const player = create(ServerInfo_PlayerSchema, {
      properties: makePlayerProperties({ playerId: 5 }),
      deckList: '',
      zoneList: [],
      counterList: [],
      arrowList: [],
    });
    const result = normalizePlayers([player]);
    expect(result[5]).toBeDefined();
    expect(result[5].zones).toEqual({});
    expect(result[5].counters).toEqual({});
    expect(result[5].arrows).toEqual({});
  });

  it('normalizes a populated zone with an empty card list', () => {
    const player = create(ServerInfo_PlayerSchema, {
      properties: makePlayerProperties({ playerId: 2 }),
      deckList: '',
      zoneList: [
        {
          name: 'hand',
          type: 1,
          withCoords: false,
          cardCount: 0,
          cardList: [],
          alwaysRevealTopCard: false,
          alwaysLookAtTopCard: false,
        },
      ],
      counterList: [],
      arrowList: [],
    });
    const result = normalizePlayers([player]);
    expect(result[2].zones['hand'].order).toEqual([]);
    expect(result[2].zones['hand'].byId).toEqual({});
  });

  it('normalizes a zone with cards into order + byId maps', () => {
    const player = create(ServerInfo_PlayerSchema, {
      properties: makePlayerProperties({ playerId: 1 }),
      deckList: '',
      zoneList: [
        {
          name: 'table',
          type: 2,
          withCoords: true,
          cardCount: 2,
          cardList: [makeCard({ id: 10, name: 'Bolt' }), makeCard({ id: 11, name: 'Bear' })],
          alwaysRevealTopCard: false,
          alwaysLookAtTopCard: false,
        },
      ],
      counterList: [],
      arrowList: [],
    });
    const result = normalizePlayers([player]);
    expect(result[1].zones['table'].order).toEqual([10, 11]);
    expect(result[1].zones['table'].byId[10].name).toBe('Bolt');
  });
});

describe('resetCardState', () => {
  it('wipes every battlefield-only attribute (CardItem::resetState parity)', () => {
    const card = makeCard({
      id: 10,
      tapped: true,
      attacking: true,
      doesntUntap: true,
      pt: '5/5',
      color: 'r',
      annotation: 'Owner: Bob\n\nnote',
      annotationText: 'note',
      ownerPlayerId: 2,
      counterList: [create(ServerInfo_CardCounterSchema, { id: 1, value: 3 })],
      eotBuffs: '+2/+2',
      eotSummary: create(ServerInfo_EotSummarySchema, { power: 2, toughness: 2 }),
      grantedKeywords: ['Flying'],
      goadedBy: ['Alice'],
      goadedByPlayerIds: [1],
      mustAttack: true,
    });

    const result = resetCardState(card);

    expect(result.tapped).toBe(false);
    expect(result.attacking).toBe(false);
    expect(result.doesntUntap).toBe(false);
    expect(result.pt).toBe('');
    expect(result.color).toBe('');
    expect(result.annotation).toBe('');
    expect(isFieldSet(result, ServerInfo_CardSchema.field.annotationText)).toBe(false);
    expect(isFieldSet(result, ServerInfo_CardSchema.field.ownerPlayerId)).toBe(false);
    expect(result.eotSummary).toBeUndefined();
    expect(result.counterList).toEqual([]);
    expect(result.eotBuffs).toBe('');
    expect(result.grantedKeywords).toEqual([]);
    expect(result.goadedBy).toEqual([]);
    expect(result.goadedByPlayerIds).toEqual([]);
    expect(result.mustAttack).toBe(false);
  });

  it('keeps annotation, annotationText, and ownerPlayerId when keepAnnotations is true, while still clearing eotSummary', () => {
    const card = makeCard({
      id: 10,
      annotation: 'Owner: Bob\n\nnote',
      annotationText: 'note',
      ownerPlayerId: 2,
      eotSummary: create(ServerInfo_EotSummarySchema, { power: 2, toughness: 2 }),
    });

    const result = resetCardState(card, true);

    expect(result.annotation).toBe('Owner: Bob\n\nnote');
    expect(result.annotationText).toBe('note');
    expect(result.ownerPlayerId).toBe(2);
    expect(result.eotSummary).toBeUndefined();
  });

  it('preserves identity/location fields and returns a fresh object', () => {
    const card = makeCard({
      id: 10,
      name: 'Grizzly Bears',
      x: 3,
      y: 2,
      faceDown: true,
      providerId: 'abc',
      tapped: true,
    });

    const result = resetCardState(card);

    expect(result).not.toBe(card);
    expect(result.id).toBe(10);
    expect(result.name).toBe('Grizzly Bears');
    expect(result.x).toBe(3);
    expect(result.y).toBe(2);
    expect(result.faceDown).toBe(true);
    expect(result.providerId).toBe('abc');
  });
});

describe('cardAttrFields', () => {
  const attr = (
    attribute: CardAttribute,
    attrValue: string,
    extra: Partial<Parameters<typeof create<typeof Event_SetCardAttrSchema>>[1]> = {},
  ) => create(Event_SetCardAttrSchema, { attribute, attrValue, ...extra });

  it.each([
    [CardAttribute.AttrTapped, '1', { tapped: true }],
    [CardAttribute.AttrTapped, '0', { tapped: false }],
    [CardAttribute.AttrAttacking, '1', { attacking: true }],
    [CardAttribute.AttrFaceDown, '1', { faceDown: true }],
    [CardAttribute.AttrColor, 'r', { color: 'r' }],
    [CardAttribute.AttrPT, '3/3', { pt: '3/3' }],
    [CardAttribute.AttrAnnotation, 'note', { annotation: 'note', annotationText: undefined }],
    [CardAttribute.AttrDoesntUntap, '1', { doesntUntap: true }],
    [CardAttribute.AttrActiveFace, 'Back Face', { activeFace: 'Back Face' }],
    [CardAttribute.AttrDamage, '3', { damage: 3 }],
    [CardAttribute.AttrDamage, '0', { damage: 0 }],
    [CardAttribute.AttrDamage, 'x', { damage: 0 }],
    [CardAttribute.AttrSummoningSick, '1', { summoningSick: true }],
    [CardAttribute.AttrSummoningSick, '0', { summoningSick: false }],
    [CardAttribute.AttrHasHaste, '1', { hasHaste: true }],
    [CardAttribute.AttrHasHaste, '0', { hasHaste: false }],
    [CardAttribute.AttrPhasedOut, '1', { phasedOut: true }],
    [CardAttribute.AttrPhasedOut, '0', { phasedOut: false }],
  ])('maps attribute %s = %j to %o', (attribute, value, fields) => {
    expect(cardAttrFields(attr(attribute, value))).toEqual(fields);
  });

  it('returns undefined for an unknown attribute', () => {
    expect(cardAttrFields(attr(99 as CardAttribute, '1'))).toBeUndefined();
  });

  it('reads typed exiled-by fields when set, and falls back to parsing attr_value for legacy events', () => {
    expect(cardAttrFields(attr(CardAttribute.AttrExiledBy, 'ignored', {
      exiledByPlayerId: 2,
      exiledByCardId: 7,
      exiledUntilLeaves: true,
    }))).toEqual({ exiledByPlayerId: 2, exiledByCardId: 7, exiledUntilLeaves: true });
    expect(cardAttrFields(attr(CardAttribute.AttrExiledBy, '2:7:1', {
      exiledByPlayerId: -1,
      exiledByCardId: -1,
      exiledUntilLeaves: false,
    }))).toEqual({ exiledByPlayerId: -1, exiledByCardId: -1, exiledUntilLeaves: false });
    // Pre-#4876 replays and older servers omit the typed fields and encode the link in attr_value.
    expect(cardAttrFields(attr(CardAttribute.AttrExiledBy, '2:7:1'))).toEqual({
      exiledByPlayerId: 2,
      exiledByCardId: 7,
      exiledUntilLeaves: true,
    });
    expect(cardAttrFields(attr(CardAttribute.AttrExiledBy, ''))).toEqual({
      exiledByPlayerId: -1,
      exiledByCardId: -1,
      exiledUntilLeaves: false,
    });
  });

  it('reads typed offer_count, owner_player_id, and annotation_text on AttrAnnotation, falling back to " xN" when unset', () => {
    expect(cardAttrFields(attr(CardAttribute.AttrAnnotation, 'Owner: Alice\n\nTrigger: Draw x3', {
      offerCount: 3,
      ownerPlayerId: 1,
      annotationText: 'Trigger: Draw',
    }))).toEqual({
      annotation: 'Owner: Alice\n\nTrigger: Draw x3',
      offerCount: 3,
      ownerPlayerId: 1,
      annotationText: 'Trigger: Draw',
    });
    // Typed offer_count wins even when it differs from the legacy suffix.
    expect(cardAttrFields(attr(CardAttribute.AttrAnnotation, 'Trigger: Draw x9', { offerCount: 2 }))).toEqual({
      annotation: 'Trigger: Draw x9',
      offerCount: 2,
      annotationText: undefined,
    });
    // Pre-#4876 replays and older servers omit offer_count.
    expect(cardAttrFields(attr(CardAttribute.AttrAnnotation, 'Trigger: Draw x3'))).toEqual({
      annotation: 'Trigger: Draw x3',
      offerCount: 3,
      annotationText: undefined,
    });
    expect(cardAttrFields(attr(CardAttribute.AttrAnnotation, 'Trigger: Draw'))).toEqual({
      annotation: 'Trigger: Draw',
      offerCount: 1,
      annotationText: undefined,
    });
  });
});

describe('mergeCardCounter', () => {
  const counter = (id: number, value: number) => create(ServerInfo_CardCounterSchema, { id, value });
  const list = [counter(1, 2), counter(3, 1)];

  it.each([
    ['updates an existing counter in place', 1, 5, [[1, 5], [3, 1]]],
    ['appends a new counter', 2, 4, [[1, 2], [3, 1], [2, 4]]],
    ['removes a counter set to zero', 1, 0, [[3, 1]]],
    ['removes a counter set below zero', 3, -1, [[1, 2]]],
    ['ignores the removal of an absent counter', 2, 0, [[1, 2], [3, 1]]],
  ])('%s', (_label, counterId, value, expected) => {
    expect(mergeCardCounter(list, counterId, value).map((c) => [c.id, c.value])).toEqual(expected);
  });

  it('leaves the input list untouched', () => {
    mergeCardCounter(list, 1, 9);
    expect(list.map((c) => c.value)).toEqual([2, 1]);
  });

  it('stores the counter type of a new named counter', () => {
    expect(mergeCardCounter(list, 4, 1, 'Oil').find((c) => c.id === 4)?.counterType).toBe('Oil');
  });

  it('keeps a stored counter type when the event leaves it empty', () => {
    const named = [create(ServerInfo_CardCounterSchema, { id: 4, value: 1, counterType: 'Oil' })];
    expect(mergeCardCounter(named, 4, 2, '')[0].counterType).toBe('Oil');
  });
});

describe('cardAttachFields', () => {
  it.each([
    ['an attach', { targetPlayerId: 2, targetZone: 'table', targetCardId: 30 },
      { attachPlayerId: 2, attachZone: 'table', attachCardId: 30 }],
    ['an unattach (empty target zone)', { targetPlayerId: 0, targetCardId: 0 },
      { attachPlayerId: -1, attachZone: '', attachCardId: -1 }],
  ])('writes %s', (_label, init, fields) => {
    expect(cardAttachFields(create(Event_AttachCardSchema, { startZone: 'table', cardId: 11, ...init }))).toEqual(fields);
  });
});

describe('buildTokenCard', () => {
  it('builds a detached, untapped token from the event', () => {
    const token = buildTokenCard(create(Event_CreateTokenSchema, {
      zoneName: 'table', cardId: 60, cardName: 'Soldier', color: 'w', pt: '1/1', annotation: 'note',
      destroyOnZoneChange: true, x: 9, y: 1, cardProviderId: 'soldier-1', faceDown: false,
    }));
    expect(token).toMatchObject({
      id: 60, name: 'Soldier', color: 'w', pt: '1/1', annotation: 'note', destroyOnZoneChange: true,
      x: 9, y: 1, providerId: 'soldier-1', tapped: false, attacking: false, doesntUntap: false,
      counterList: [], attachPlayerId: -1, attachZone: '', attachCardId: -1,
    });
  });
});

describe('buildTokenCard identity', () => {
  const base = { zoneName: 'table', cardId: 61, cardName: 'Plant Token', pt: '0/2', color: 'g' };

  it('carries the token script and types from the event', () => {
    const token = buildTokenCard(create(Event_CreateTokenSchema, {
      ...base, tokenScript: 'g_0_2_plant_defender', types: 'Creature Plant Defender',
    }));
    expect(token).toMatchObject({ tokenScript: 'g_0_2_plant_defender', types: 'Creature Plant Defender' });
  });

  it('leaves them unset for an older server, and for a face-down token', () => {
    const plain = buildTokenCard(create(Event_CreateTokenSchema, base));
    expect(plain.tokenScript || '').toBe('');
    expect(plain.types || '').toBe('');
    const hidden = buildTokenCard(create(Event_CreateTokenSchema, {
      ...base, faceDown: true, tokenScript: 'g_0_2_plant_defender', types: 'Creature Plant Defender',
    }));
    expect(hidden.tokenScript || '').toBe('');
    expect(hidden.types || '').toBe('');
  });

  it('prefers typed offer_count and owner_player_id when set, and leaves them for fallback when omitted', () => {
    const typed = buildTokenCard(create(Event_CreateTokenSchema, {
      ...base,
      annotation: 'Trigger: draw a card. x2',
      abilityToken: true,
      offerCount: 5,
      ownerPlayerId: 2,
    }));
    expect(isFieldSet(typed, ServerInfo_CardSchema.field.offerCount)).toBe(true);
    expect(typed.offerCount).toBe(5);
    expect(isFieldSet(typed, ServerInfo_CardSchema.field.ownerPlayerId)).toBe(true);
    expect(typed.ownerPlayerId).toBe(2);

    const explicitZeroAndNone = buildTokenCard(create(Event_CreateTokenSchema, {
      ...base,
      annotation: 'Trigger: draw a card. x3; Owner: Bob',
      offerCount: 0,
      ownerPlayerId: -1,
    }));
    expect(explicitZeroAndNone.offerCount).toBe(0);
    expect(isFieldSet(explicitZeroAndNone, ServerInfo_CardSchema.field.ownerPlayerId)).toBe(true);
    expect(explicitZeroAndNone.ownerPlayerId).toBe(-1);

    const legacy = buildTokenCard(create(Event_CreateTokenSchema, {
      ...base,
      annotation: 'Trigger: draw a card. x4',
    }));
    expect(legacy.offerCount).toBe(4);
    expect(isFieldSet(legacy, ServerInfo_CardSchema.field.ownerPlayerId)).toBe(false);
  });
});

describe('carryForwardResyncState', () => {
  const alice = create(ServerInfo_UserSchema, { name: 'Alice' });
  const opt = makeCard({ id: 100, name: 'Opt' });

  function previous() {
    return {
      1: makePlayerEntry({
        properties: makePlayerProperties({ playerId: 1, userInfo: alice }),
        zones: { deck: makeZoneEntry({ name: 'deck', revealedCards: [opt] }), hand: makeZoneEntry({ name: 'hand' }) },
      }),
    };
  }

  it('keeps the known userInfo and open zone views of a resynced player', () => {
    const next = { 1: makePlayerEntry({ properties: makePlayerProperties({ playerId: 1 }) }) };
    carryForwardResyncState(previous(), next);
    expect(next[1].properties.userInfo).toBe(alice);
    expect(next[1].zones.deck.revealedCards).toEqual([opt]);
    expect(next[1].zones.hand.revealedCards).toBeUndefined();
  });

  it('keeps userInfo the resync does carry', () => {
    const bob = create(ServerInfo_UserSchema, { name: 'Bob' });
    const next = { 1: makePlayerEntry({ properties: makePlayerProperties({ playerId: 1, userInfo: bob }) }) };
    carryForwardResyncState(previous(), next);
    expect(next[1].properties.userInfo).toBe(bob);
  });

  it('leaves a newly seen player as the wire sent it', () => {
    const next = { 2: makePlayerEntry({ properties: makePlayerProperties({ playerId: 2 }) }) };
    carryForwardResyncState(previous(), next);
    expect(next[2].properties.userInfo).toBeUndefined();
    expect(next[2].zones.deck.revealedCards).toBeUndefined();
  });
});

describe('gameInfoUpdateFrom', () => {
  it.each([
    ['nothing set', {}, null],
    ['a game start', { gameStarted: true }, { gameStarted: true }],
    ['a game stop (false is set, not default)', { gameStarted: false }, { gameStarted: false }],
    ['player 0 becoming active', { activePlayerId: 0 }, { activePlayerId: 0 }],
    ['every field', { gameStarted: true, activePlayerId: 2, activePhase: 3, secondsElapsed: 90 },
      { gameStarted: true, activePlayerId: 2, activePhase: 3, secondsElapsed: 90 }],
  ])('reads %s', (_label, init, update) => {
    expect(gameInfoUpdateFrom(create(Event_GameStateChangedSchema, init))).toEqual(update);
  });
});

describe('isFullStateEvent and hasNoticeStateSnapshot', () => {
  const player = create(ServerInfo_PlayerSchema, {});

  it.each([
    ['explicit is_full_state = true without playerList', { isFullState: true }, true, true],
    ['explicit is_full_state = false even with playerList', { isFullState: false, playerList: [player] }, false, false],
    ['legacy pre-#4876 snapshot with playerList and unset is_full_state', { playerList: [player] }, true, false],
    ['partial event without is_full_state or playerList', { activePhase: 3 }, false, false],
    ['extraPhasesDirty partial event with is_full_state = false', { isFullState: false, turnOrderReversed: false }, false, false],
  ])('%s → full=%s, noticeState=%s', (_label, init, expectedFull, expectedNoticeState) => {
    const event = create(Event_GameStateChangedSchema, init);
    expect(isFullStateEvent(event)).toBe(expectedFull);
    expect(hasNoticeStateSnapshot(event)).toBe(expectedNoticeState);
  });

  it('syncs turn/phase queues on extraPhasesDirty partial events with is_full_state = false', () => {
    const update = gameInfoUpdateFrom(create(Event_GameStateChangedSchema, {
      isFullState: false,
      turnOrderReversed: false,
      extraTurnPlayers: [2],
    }));
    expect(update).toEqual({
      reversed: false,
      extraTurnPlayers: [2],
      skipTurnPlayers: [],
      extraPhases: [],
    });
  });
});

describe('resolveHistoryFrom', () => {
  it('carries who resolved an entry only when it was not the controller', () => {
    const [byOther, byController] = resolveHistoryFrom([
      create(ServerInfo_ResolveHistoryEntrySchema, { id: 1, controllerPlayerId: 2, resolvedByPlayerId: 0 }),
      create(ServerInfo_ResolveHistoryEntrySchema, { id: 2, controllerPlayerId: 2 }),
    ]);
    expect(byOther.resolvedByPlayerId).toBe(0);
    expect(byController.resolvedByPlayerId).toBeUndefined();
  });
});
