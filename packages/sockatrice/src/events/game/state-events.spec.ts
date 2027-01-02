vi.mock('../../WebClient');
import { create, fromBinary, setExtension, toBinary } from '@bufbuild/protobuf';
import type { MessageInitShape } from '@bufbuild/protobuf';
import {
  Context_DeckSelect_ext,
  Context_DeckSelectSchema,
  Context_UndoDraw_ext,
  Context_UndoDrawSchema,
  Event_GameLogNotice_NoticeType,
  Event_GameLogNoticeSchema,
  Event_GameStateChangedSchema,
  Event_CombatChangedSchema,
  Event_CardEffectsChanged_ext,
  Event_CardEffectsChangedSchema,
  Event_EffectsChangedSchema,
  EffectStaticInfo_Kind,
  EffectStaticInfoSchema,
  Event_PromptClosed_Reason,
  Event_PromptClosedSchema,
  Event_PromptRequestSchema,
  ServerInfo_Prompt_Kind,
  ServerInfo_PromptSchema,
  GameEventContextSchema,
  ServerInfo_PlayerPropertiesSchema,
} from '../../generated';
import { WebClient } from '../../WebClient';
import { GameEvents } from './index';
import { gameLogNotice } from './gameLogNotice';
import { combatChanged } from './combatChanged';
import { cardEffectsChanged } from './cardEffectsChanged';
import { effectsChanged } from './effectsChanged';
import { gameStateChanged } from './gameStateChanged';
import { promptClosed } from './promptClosed';
import { promptRequest } from './promptRequest';
import { playerPropertiesChanged } from './playerPropertiesChanged';

const meta = { gameId: 5, playerId: 2, context: null, secondsElapsed: 0, forcedByJudge: 0 };

describe('gameStateChanged event', () => {
  it('delegates to WebClient.instance.response.game.gameStateChanged with gameId and full data', () => {
    const data = create(Event_GameStateChangedSchema, { playerList: [] });
    gameStateChanged(data, meta);
    expect(WebClient.instance.response.game.gameStateChanged).toHaveBeenCalledWith(5, data);
  });

  it('forwards an empty Event_GameStateChanged payload without crashing', () => {
    const data = create(Event_GameStateChangedSchema, {});
    gameStateChanged(data, meta);
    expect(WebClient.instance.response.game.gameStateChanged).toHaveBeenCalledWith(5, data);
  });

  it('preserves a negative gameId in meta (malformed but still forwarded)', () => {
    const data = create(Event_GameStateChangedSchema, { playerList: [] });
    const badMeta = { ...meta, gameId: -1 };
    gameStateChanged(data, badMeta);
    expect(WebClient.instance.response.game.gameStateChanged).toHaveBeenCalledWith(-1, data);
  });
});

describe('playerPropertiesChanged event', () => {
  it('delegates to WebClient.instance.response.game.playerPropertiesChanged with gameId, playerId, properties', () => {
    const playerProperties = create(ServerInfo_PlayerPropertiesSchema, { playerId: 2 });
    const data = { playerProperties };
    playerPropertiesChanged(data, meta);
    expect(WebClient.instance.response.game.playerPropertiesChanged).toHaveBeenCalledWith(5, 2, playerProperties, false);
  });

  it('forwards undefined playerProperties when payload is malformed', () => {
    const data = { playerProperties: undefined as unknown as ReturnType<typeof create<typeof ServerInfo_PlayerPropertiesSchema>> };
    playerPropertiesChanged(data, meta);
    expect(WebClient.instance.response.game.playerPropertiesChanged).toHaveBeenCalledWith(5, 2, undefined, false);
  });

  it('identifies every explicit deck selection even when the properties are unchanged', () => {
    const context = create(GameEventContextSchema);
    setExtension(context, Context_DeckSelect_ext, create(Context_DeckSelectSchema, { deckHash: 'same-deck' }));
    const playerProperties = create(ServerInfo_PlayerPropertiesSchema, {
      deckHash: 'same-deck', playmatParams: { cardName: 'Forest' },
    });
    playerPropertiesChanged({ playerProperties }, { ...meta, context });
    playerPropertiesChanged({ playerProperties }, { ...meta, context });
    expect(WebClient.instance.response.game.playerPropertiesChanged).toHaveBeenNthCalledWith(1, 5, 2, playerProperties, true);
    expect(WebClient.instance.response.game.playerPropertiesChanged).toHaveBeenNthCalledWith(2, 5, 2, playerProperties, true);
  });

  it('does not identify an unrelated context as a deck selection', () => {
    const context = create(GameEventContextSchema);
    setExtension(context, Context_UndoDraw_ext, create(Context_UndoDrawSchema));
    const playerProperties = create(ServerInfo_PlayerPropertiesSchema, { playmatParams: { cardName: 'Forest' } });
    playerPropertiesChanged({ playerProperties }, { ...meta, context });
    expect(WebClient.instance.response.game.playerPropertiesChanged).toHaveBeenCalledWith(5, 2, playerProperties, false);
  });
});

describe('gameLogNotice event', () => {
  it('forwards the notice type with the game and acting player', () => {
    const data = create(Event_GameLogNoticeSchema, { noticeType: Event_GameLogNotice_NoticeType.UNDO_DRAW_FAILED });
    gameLogNotice(data, meta);
    expect(WebClient.instance.response.game.gameLogNotice).toHaveBeenCalledWith(
      5, 2, Event_GameLogNotice_NoticeType.UNDO_DRAW_FAILED, expect.anything());
  });

  it('forwards the card, zone and value details', () => {
    const data = create(Event_GameLogNoticeSchema, {
      noticeType: Event_GameLogNotice_NoticeType.COMMANDER_ZONE_CHANGE, cardId: 7, cardName: 'Atraxa', zoneName: 'grave', value: 3,
    });
    gameLogNotice(data, meta);
    expect(WebClient.instance.response.game.gameLogNotice).toHaveBeenCalledWith(5, 2, Event_GameLogNotice_NoticeType.COMMANDER_ZONE_CHANGE,
      { cardId: 7, cardName: 'Atraxa', zoneName: 'grave', value: 3, reason: '', sourceCardId: -1, remaining: 0, limit: undefined });
  });

  it('forwards a set limit, including a real limit of 0, and nothing when it was not sent', () => {
    const type = Event_GameLogNotice_NoticeType.HAND_SIZE_EXCEEDED;
    gameLogNotice(create(Event_GameLogNoticeSchema, { noticeType: type, value: 2, limit: 0 }), meta);
    expect(WebClient.instance.response.game.gameLogNotice).toHaveBeenLastCalledWith(5, 2, type, expect.objectContaining({ limit: 0 }));
    gameLogNotice(create(Event_GameLogNoticeSchema, { noticeType: type, value: 2 }), meta);
    expect(WebClient.instance.response.game.gameLogNotice)
      .toHaveBeenLastCalledWith(5, 2, type, expect.objectContaining({ limit: undefined }));
  });

  it('forwards who resolved a trigger for its controller, and nothing when the controller did', () => {
    const type = Event_GameLogNotice_NoticeType.CARD_RESOLVED;
    const details = () => vi.mocked(WebClient.instance.response.game.gameLogNotice!).mock.lastCall?.[3];
    gameLogNotice(create(Event_GameLogNoticeSchema, { noticeType: type, resolvedByPlayerId: 0 }), meta);
    expect(details()).toMatchObject({ resolvedByPlayerId: 0 });
    gameLogNotice(create(Event_GameLogNoticeSchema, { noticeType: type }), meta);
    expect(details()).not.toHaveProperty('resolvedByPlayerId');
  });

  it('forwards the number of offers still grouped', () => {
    const data = create(Event_GameLogNoticeSchema, {
      noticeType: Event_GameLogNotice_NoticeType.OFFER_GROUP_STOPPED, value: 2, remaining: 3,
    });
    gameLogNotice(data, meta);
    expect(WebClient.instance.response.game.gameLogNotice).toHaveBeenCalledWith(5, 2, Event_GameLogNotice_NoticeType.OFFER_GROUP_STOPPED,
      expect.objectContaining({ value: 2, remaining: 3 }));
  });

  it('forwards the reason of a refused resolve', () => {
    const data = create(Event_GameLogNoticeSchema, {
      noticeType: Event_GameLogNotice_NoticeType.RESOLVE_REFUSED, cardName: 'Bolt', reason: 'No target',
    });
    gameLogNotice(data, meta);
    expect(WebClient.instance.response.game.gameLogNotice).toHaveBeenCalledWith(5, 2, Event_GameLogNotice_NoticeType.RESOLVE_REFUSED,
      expect.objectContaining({ cardName: 'Bolt', reason: 'No target' }));
  });

  it('forwards notice types newer than this client unchanged (consumers drop unknown ones)', () => {
    const data = create(Event_GameLogNoticeSchema, { noticeType: 99 as Event_GameLogNotice_NoticeType });
    gameLogNotice(data, meta);
    expect(WebClient.instance.response.game.gameLogNotice).toHaveBeenCalledWith(5, 2, 99, expect.anything());
  });

  it('maps revealed cards to id/name/providerId when the notice reveals any', () => {
    const data = create(Event_GameLogNoticeSchema, {
      noticeType: Event_GameLogNotice_NoticeType.LIBRARY_LOOKED,
      revealedCards: [{ id: 4, name: 'Island', providerId: 'provider-1' }, { id: 5, name: 'Forest' }],
    });
    gameLogNotice(data, meta);
    expect(WebClient.instance.response.game.gameLogNotice).toHaveBeenCalledWith(
      5, 2, Event_GameLogNotice_NoticeType.LIBRARY_LOOKED,
      expect.objectContaining({
        revealedCards: [
          { id: 4, name: 'Island', providerId: 'provider-1' },
          { id: 5, name: 'Forest', providerId: '' },
        ],
      }),
    );
  });

  it('tolerates an empty notice payload', () => {
    expect(() => gameLogNotice(create(Event_GameLogNoticeSchema, {}), meta)).not.toThrow();
    expect(WebClient.instance.response.game.gameLogNotice).toHaveBeenCalledWith(
      5, 2, expect.any(Number), expect.objectContaining({ cardId: -1, reason: '', remaining: 0 }),
    );
  });
});

describe('combatChanged event', () => {
  it('forwards the combat snapshot with the game id', () => {
    const data = create(Event_CombatChangedSchema, { combat: { attackersConfirmed: true } });
    combatChanged(data, meta);
    expect(WebClient.instance.response.game.combatChanged).toHaveBeenCalledWith(5, data.combat);
  });

  it('forwards the declared attackers and blockers intact', () => {
    const data = create(Event_CombatChangedSchema, {
      combat: {
        attack: [{
          attackerPlayerId: 1,
          attackerCardId: 10,
          defenderPlayerId: 2,
          defenderCardId: 20,
          blocker: [{ playerId: 2, cardId: 21 }],
          blocked: true,
        }],
        attackersConfirmed: true,
        blockersConfirmed: true,
        blockersConfirmedPlayerId: [2],
        damageStep: 1,
      },
    });
    combatChanged(data, meta);
    expect(WebClient.instance.response.game.combatChanged).toHaveBeenCalledWith(5, data.combat);
    const forwarded = (WebClient.instance.response.game.combatChanged as ReturnType<typeof vi.fn>).mock.calls[0][1];
    expect(forwarded.attack[0]).toMatchObject({
      attackerPlayerId: 1, attackerCardId: 10, defenderPlayerId: 2, defenderCardId: 20, blocked: true,
    });
    expect(forwarded.attack[0].blocker).toEqual([expect.objectContaining({ playerId: 2, cardId: 21 })]);
    expect(forwarded.blockersConfirmedPlayerId).toEqual([2]);
    expect(forwarded.damageStep).toBe(1);
  });

  it('tolerates an event with no combat submessage and forwards it as undefined', () => {
    const data = create(Event_CombatChangedSchema, {});
    expect(() => combatChanged(data, meta)).not.toThrow();
    expect(WebClient.instance.response.game.combatChanged).toHaveBeenCalledWith(5, undefined);
  });

  it('keeps meta.gameId for a judge-forced event (forcedByJudge is not part of the payload)', () => {
    const data = create(Event_CombatChangedSchema, { combat: { attackersConfirmed: true } });
    combatChanged(data, { ...meta, gameId: 9, forcedByJudge: 1 });
    expect(WebClient.instance.response.game.combatChanged).toHaveBeenCalledWith(9, data.combat);
  });

  it('does nothing when the response has no combatChanged handler', () => {
    const game = WebClient.instance.response.game as unknown as Record<string, unknown>;
    const handler = game.combatChanged;
    game.combatChanged = undefined;
    try {
      expect(() => combatChanged(create(Event_CombatChangedSchema, {}), meta)).not.toThrow();
    } finally {
      game.combatChanged = handler;
    }
  });
});

describe('effectsChanged event', () => {
  it('forwards the whole list of effect lines with the game id', () => {
    const data = create(Event_EffectsChangedSchema, { effects: ['Emblem — A: one.', 'B: two.'] });
    effectsChanged(data, meta);
    expect(WebClient.instance.response.game.effectsChanged).toHaveBeenCalledWith(5, ['Emblem — A: one.', 'B: two.']);
  });

  it('forwards effect_static_details when provided alongside effects', () => {
    const detail = create(EffectStaticInfoSchema, {
      kind: EffectStaticInfo_Kind.EMBLEM,
      sourceCardName: 'Elspeth',
      cardText: 'Creatures you control get +2/+2.',
    });
    const data = create(Event_EffectsChangedSchema, {
      effects: ['Emblem — Elspeth: Creatures you control get +2/+2.'],
      effectStaticDetails: [detail],
    });
    effectsChanged(data, meta);
    expect(WebClient.instance.response.game.effectsChanged).toHaveBeenCalledWith(
      5,
      ['Emblem — Elspeth: Creatures you control get +2/+2.'],
      [detail],
    );
  });

  it('tolerates an empty effects list', () => {
    expect(() => effectsChanged(create(Event_EffectsChangedSchema, {}), meta)).not.toThrow();
    expect(WebClient.instance.response.game.effectsChanged).toHaveBeenCalledWith(5, []);
  });
});

describe('cardEffectsChanged event', () => {
  it('forwards the whole new values of every listed card with the game id', () => {
    // Over the wire: a card with nothing left on it omits both values.
    const sent = create(Event_CardEffectsChangedSchema, {
      cards: [
        {
          playerId: 0, cardId: 0, eotBuffs: '+2/+2', grantedKeywords: ['Flying', 'Trample'],
          goadedBy: ['Alice'], goadedByPlayerIds: [1], mustAttack: true,
        },
        { playerId: 2, cardId: 9 },
      ],
    });
    cardEffectsChanged(fromBinary(Event_CardEffectsChangedSchema, toBinary(Event_CardEffectsChangedSchema, sent)), meta);
    expect(WebClient.instance.response.game.cardEffectsChanged).toHaveBeenCalledWith(5, [
      {
        playerId: 0, cardId: 0, eotBuffs: '+2/+2', grantedKeywords: ['Flying', 'Trample'],
        goadedBy: ['Alice'], goadedByPlayerIds: [1], mustAttack: true,
      },
      { playerId: 2, cardId: 9, eotBuffs: '', grantedKeywords: [], goadedBy: [], goadedByPlayerIds: [], mustAttack: false },
    ]);
  });

  it('forwards the mana summary over the wire, and leaves it absent when the server clears it', () => {
    const sent = create(Event_CardEffectsChangedSchema, {
      cards: [
        { playerId: 1, cardId: 4, mana: { abilities: [{ abilityKey: 'a', produces: 'G' }] } },
        { playerId: 1, cardId: 5 },
      ],
    });
    cardEffectsChanged(fromBinary(Event_CardEffectsChangedSchema, toBinary(Event_CardEffectsChangedSchema, sent)), meta);
    const [, cards] = vi.mocked(WebClient.instance.response.game.cardEffectsChanged!).mock.calls.at(-1)!;
    expect(cards[0].mana?.abilities[0]).toMatchObject({ abilityKey: 'a', produces: 'G' });
    expect(cards[1]).not.toHaveProperty('mana');
  });

  it('is in the game event registry', () => {
    expect(GameEvents.map(([ext]) => ext)).toContain(Event_CardEffectsChanged_ext);
  });
});

describe('prompt events', () => {
  it('promptRequest forwards the prompt with the game id', () => {
    const data = create(Event_PromptRequestSchema, {
      prompt: { promptId: 3, kind: ServerInfo_Prompt_Kind.CONFIRM, text: 'Pay?' },
    });
    promptRequest(data, meta);
    expect(WebClient.instance.response.game.promptRequest).toHaveBeenCalledWith(5, data.prompt);
  });

  it('promptRequest ignores an event with no prompt', () => {
    promptRequest(create(Event_PromptRequestSchema, {}), meta);
    expect(WebClient.instance.response.game.promptRequest).not.toHaveBeenCalled();
  });

  it('promptClosed forwards the prompt id and reason', () => {
    const data = create(Event_PromptClosedSchema, { promptId: 3, reason: Event_PromptClosed_Reason.TIMEOUT });
    promptClosed(data, meta);
    expect(WebClient.instance.response.game.promptClosed).toHaveBeenCalledWith(5, 3, Event_PromptClosed_Reason.TIMEOUT);
  });

  it('promptClosed tolerates an empty payload', () => {
    expect(() => promptClosed(create(Event_PromptClosedSchema, {}), meta)).not.toThrow();
    expect(WebClient.instance.response.game.promptClosed).toHaveBeenCalledWith(5, 0, 0);
  });

  it('promptRequest does nothing when the response has no promptRequest handler', () => {
    const game = WebClient.instance.response.game as unknown as Record<string, unknown>;
    const handler = game.promptRequest;
    game.promptRequest = undefined;
    try {
      expect(() => promptRequest(create(Event_PromptRequestSchema, { prompt: { promptId: 1 } }), meta)).not.toThrow();
    } finally {
      game.promptRequest = handler;
    }
  });
});

describe('promptRequest prompt kinds', () => {
  const promptCases: Array<[string, MessageInitShape<typeof ServerInfo_PromptSchema>]> = [
    ['PICK_CARDS with options', {
      kind: ServerInfo_Prompt_Kind.PICK_CARDS,
      options: [{ label: 'Bolt', cardId: 7 }, { label: 'Island', cardId: 8 }],
    }],
    ['PICK_TEXT without options', { kind: ServerInfo_Prompt_Kind.PICK_TEXT, text: 'Name a card' }],
    ['DIVIDE', {
      kind: ServerInfo_Prompt_Kind.DIVIDE, total: 3, min: 1,
      options: [{ label: 'A', suggested: 1 }, { label: 'B', suggested: 2 }],
    }],
    ['ORDER_CARDS', {
      kind: ServerInfo_Prompt_Kind.ORDER_CARDS,
      options: [{ label: 'A', cardId: 7 }, { label: 'B', cardId: 8 }],
    }],
    ['UNLESS_PAY', { kind: ServerInfo_Prompt_Kind.UNLESS_PAY, text: 'Pay 2?' }],
    ['PICK_AMOUNTS', {
      kind: ServerInfo_Prompt_Kind.PICK_AMOUNTS, min: 0, max: 3,
      options: [{ label: 'A', suggested: 1, max: 2 }],
    }],
  ];

  it.each(promptCases)('forwards a %s prompt', (_label, prompt) => {
    const data = create(Event_PromptRequestSchema, { prompt: { promptId: 3, ...prompt } });
    promptRequest(data, meta);
    expect(WebClient.instance.response.game.promptRequest).toHaveBeenCalledWith(5, data.prompt);
  });

  it('forwards an unknown prompt kind unchanged (consumers drop what they do not know)', () => {
    const data = create(Event_PromptRequestSchema, {
      prompt: { promptId: 3, kind: 99 as ServerInfo_Prompt_Kind },
    });
    promptRequest(data, meta);
    expect(WebClient.instance.response.game.promptRequest).toHaveBeenCalledWith(5, data.prompt);
  });
});
