vi.mock('../../WebClient');
import { create, setExtension } from '@bufbuild/protobuf';
import {
  Context_DeckSelect_ext,
  Context_DeckSelectSchema,
  Context_UndoDraw_ext,
  Context_UndoDrawSchema,
  Event_GameLogNotice_NoticeType,
  Event_GameLogNoticeSchema,
  Event_GameStateChangedSchema,
  Event_CombatChangedSchema,
  Event_EffectsChangedSchema,
  Event_PromptClosed_Reason,
  Event_PromptClosedSchema,
  Event_PromptRequestSchema,
  ServerInfo_Prompt_Kind,
  GameEventContextSchema,
  ServerInfo_PlayerPropertiesSchema,
} from '../../generated';
import { WebClient } from '../../WebClient';
import { gameLogNotice } from './gameLogNotice';
import { combatChanged } from './combatChanged';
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
      { cardId: 7, cardName: 'Atraxa', zoneName: 'grave', value: 3, reason: '', sourceCardId: -1, remaining: 0 });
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
});

describe('combatChanged event', () => {
  it('forwards the combat snapshot with the game id', () => {
    const data = create(Event_CombatChangedSchema, { combat: { attackersConfirmed: true } });
    combatChanged(data, meta);
    expect(WebClient.instance.response.game.combatChanged).toHaveBeenCalledWith(5, data.combat);
  });
});

describe('effectsChanged event', () => {
  it('forwards the whole list of effect lines with the game id', () => {
    const data = create(Event_EffectsChangedSchema, { effects: ['Emblem — A: one.', 'B: two.'] });
    effectsChanged(data, meta);
    expect(WebClient.instance.response.game.effectsChanged).toHaveBeenCalledWith(5, ['Emblem — A: one.', 'B: two.']);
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
});
