vi.mock('../../WebClient');

import { isFieldSet } from '@bufbuild/protobuf';
import { WebClient } from '../../WebClient';
import {
  Command_AttachCard_ext,
  Command_ChangeZoneProperties_ext,
  Command_Concede_ext,
  Command_CreateArrow_ext,
  Command_CreateCounter_ext,
  Command_CreateToken_ext,
  Command_DeckSelect_ext,
  Command_DelCounter_ext,
  Command_DeleteArrow_ext,
  Command_DrawCards_ext,
  Command_DumpZone_ext,
  Command_FlipCard_ext,
  Command_GameSay_ext,
  Command_IncCardCounter_ext,
  Command_IncCounter_ext,
  Command_KickFromGame_ext,
  Command_LeaveGame_ext,
  Command_MoveCard_ext,
  Command_Mulligan_ext,
  Command_NextTurn_ext,
  Command_ReadyStart_ext,
  Command_RevealCards_ext,
  Command_ReverseTurn_ext,
  Command_RollDie_ext,
  Command_SetActivePhase_ext,
  Command_SetCardAttr_ext,
  Command_SetCardPrinting_ext,
  Command_SetCardCounter_ext,
  Command_SetCounter_ext,
  Command_SetSideboardLock_ext,
  Command_SetFreeformBattlefield_ext,
  Command_SetSideboardPlan_ext,
  Command_Shuffle_ext,
  Command_UndoDraw_ext,
  Command_Unconcede_ext,
  Command_SetPlaymat_ext,
  Command_ResolveCard_ext,
  Command_KeepHand_ext,
  Command_KeepHandSize_ext,
  Command_UndoResolve_ext,
  Command_UndoResolveSchema,
  type Command_UndoResolve,
  Command_DeclareAttacker_ext,
  Command_DeclareBlocker_ext,
  Command_ConfirmCombat_ext,
  Command_ConfirmCombat_Step,
  Command_DealCombatDamage_ext,
  Response_CombatDamagePlan_ext,
  Command_PromptResponse_ext,
  Command_SetDesignation_ext,
  Command_CommanderParty_ext,
  Response_DeckDownload_ext,
  Response_ResponseCode,
} from '../../generated';
import { CommandFailure } from '../../types/CommandFailure';

import { attachCard } from './attachCard';
import { changeZoneProperties } from './changeZoneProperties';
import { concede } from './concede';
import { createArrow } from './createArrow';
import { createCounter } from './createCounter';
import { createToken } from './createToken';
import { deckSelect } from './deckSelect';
import { delCounter } from './delCounter';
import { deleteArrow } from './deleteArrow';
import { drawCards } from './drawCards';
import { dumpZone } from './dumpZone';
import { flipCard } from './flipCard';
import { gameSay } from './gameSay';
import { incCardCounter } from './incCardCounter';
import { incCounter } from './incCounter';
import { kickFromGame } from './kickFromGame';
import { leaveGame } from './leaveGame';
import { moveCard } from './moveCard';
import { mulligan } from './mulligan';
import { nextTurn } from './nextTurn';
import { readyStart } from './readyStart';
import { revealCards } from './revealCards';
import { reverseTurn } from './reverseTurn';
import { rollDie } from './rollDie';
import { setActivePhase } from './setActivePhase';
import { setCardAttr } from './setCardAttr';
import { setCardPrinting } from './setCardPrinting';
import { setCardCounter } from './setCardCounter';
import { setCounter } from './setCounter';
import { resolveCard } from './resolveCard';
import { undoResolve } from './undoResolve';
import { keepHand } from './keepHand';
import { keepHandSize } from './keepHandSize';
import { declareAttacker } from './declareAttacker';
import { declareBlocker } from './declareBlocker';
import { confirmCombat } from './confirmCombat';
import { dealCombatDamage } from './dealCombatDamage';
import { promptResponse } from './promptResponse';
import { setDesignation } from './setDesignation';
import { commanderParty } from './commanderParty';
import { setPlaymat } from './setPlaymat';
import { setSideboardLock } from './setSideboardLock';
import { setFreeformBattlefield } from './setFreeformBattlefield';
import { setSideboardPlan } from './setSideboardPlan';
import { shuffle } from './shuffle';
import { moveCardAndShuffle } from './moveCardAndShuffle';
import { undoDraw } from './undoDraw';
import { unconcede } from './unconcede';

const gameId = 1;

describe('Game commands — delegate to WebClient.instance.protobuf.sendGameCommand', () => {
  it('attachCard sends Command_AttachCard', () => {
    attachCard(gameId, { cardId: 10, startZone: 'hand' });
    expect(WebClient.instance.protobuf.sendGameCommand).toHaveBeenCalledWith(
      gameId, Command_AttachCard_ext, expect.objectContaining({ cardId: 10, startZone: 'hand' }), { judgeTargetId: undefined }
    );
  });

  it('changeZoneProperties sends Command_ChangeZoneProperties', () => {
    changeZoneProperties(gameId, { zoneName: 'side' });
    expect(WebClient.instance.protobuf.sendGameCommand).toHaveBeenCalledWith(
      gameId, Command_ChangeZoneProperties_ext, expect.objectContaining({ zoneName: 'side' })
    );
  });

  it('concede sends Command_Concede with empty object', () => {
    concede(gameId);
    expect(WebClient.instance.protobuf.sendGameCommand).toHaveBeenCalledWith(gameId, Command_Concede_ext, expect.any(Object));
  });

  it('createArrow sends Command_CreateArrow', () => {
    createArrow(gameId, { startPlayerId: 1, startZone: 'hand' });
    expect(WebClient.instance.protobuf.sendGameCommand).toHaveBeenCalledWith(
      gameId, Command_CreateArrow_ext, expect.objectContaining({ startPlayerId: 1, startZone: 'hand' }), undefined
    );
  });

  it('createCounter sends Command_CreateCounter', () => {
    createCounter(gameId, { counterName: 'life' });
    expect(WebClient.instance.protobuf.sendGameCommand).toHaveBeenCalledWith(
      gameId, Command_CreateCounter_ext, expect.objectContaining({ counterName: 'life' })
    );
  });

  it('createToken sends Command_CreateToken', () => {
    createToken(gameId, { cardName: 'Goblin', zone: 'play' });
    expect(WebClient.instance.protobuf.sendGameCommand).toHaveBeenCalledWith(
      gameId, Command_CreateToken_ext, expect.objectContaining({ cardName: 'Goblin', zone: 'play' })
    );
  });

  it('deckSelect sends Command_DeckSelect with a Response_DeckDownload handler', () => {
    deckSelect(gameId, { deckId: 5 });
    expect(WebClient.instance.protobuf.sendGameCommand).toHaveBeenCalledWith(
      gameId,
      Command_DeckSelect_ext,
      expect.objectContaining({ deckId: 5 }),
      expect.objectContaining({ responseExt: Response_DeckDownload_ext, onSuccess: expect.any(Function) }),
    );
  });

  it('deckSelect onSuccess routes the server deck list to response.game.deckSelected', () => {
    deckSelect(gameId, { deck: '<cockatrice_deck/>' });
    const calls = vi.mocked(WebClient.instance.protobuf.sendGameCommand).mock.calls;
    const options = calls[calls.length - 1][3] as { onSuccess: (resp: unknown) => void };
    options.onSuccess({ deck: '<cockatrice_deck version="1"/>' });
    expect(WebClient.instance.response.game.deckSelected).toHaveBeenCalledWith(gameId, '<cockatrice_deck version="1"/>');
  });

  it('deckSelect onError reports the failure with gameId, code and transport reason', () => {
    deckSelect(gameId, { deckId: 5 });
    const calls = vi.mocked(WebClient.instance.protobuf.sendGameCommand).mock.calls;
    const options = calls[calls.length - 1][3] as {
      onError: (responseCode: number, raw: unknown, failure?: CommandFailure) => void;
    };
    options.onError(Response_ResponseCode.RespNotConnected, {}, CommandFailure.Timeout);
    expect(WebClient.instance.response.game.deckSelectFailed).toHaveBeenCalledWith(
      gameId, Response_ResponseCode.RespNotConnected, CommandFailure.Timeout,
    );
  });

  it('delCounter sends Command_DelCounter', () => {
    delCounter(gameId, { counterId: 3 });
    expect(WebClient.instance.protobuf.sendGameCommand).toHaveBeenCalledWith(
      gameId, Command_DelCounter_ext, expect.objectContaining({ counterId: 3 })
    );
  });

  it('deleteArrow sends Command_DeleteArrow', () => {
    deleteArrow(gameId, { arrowId: 2 });
    expect(WebClient.instance.protobuf.sendGameCommand).toHaveBeenCalledWith(
      gameId, Command_DeleteArrow_ext, expect.objectContaining({ arrowId: 2 })
    );
  });

  it('drawCards sends Command_DrawCards', () => {
    drawCards(gameId, { number: 3 });
    expect(WebClient.instance.protobuf.sendGameCommand).toHaveBeenCalledWith(
      gameId, Command_DrawCards_ext, expect.objectContaining({ number: 3 })
    );
  });

  it('drawCards forwards command options when given', () => {
    const onError = vi.fn();
    drawCards(gameId, { number: 3 }, { onError });
    expect(WebClient.instance.protobuf.sendGameCommand).toHaveBeenCalledWith(
      gameId, Command_DrawCards_ext, expect.objectContaining({ number: 3 }), { onError }
    );
  });

  it('dumpZone sends Command_DumpZone with a Response_DumpZone handler', () => {
    dumpZone(gameId, { playerId: 2, zoneName: 'library' });
    expect(WebClient.instance.protobuf.sendGameCommand).toHaveBeenCalledWith(
      gameId,
      Command_DumpZone_ext,
      expect.objectContaining({ playerId: 2, zoneName: 'library' }),
      expect.objectContaining({ onSuccess: expect.any(Function) }),
    );
  });

  it('dumpZone onSuccess routes the revealed cards to response.game.zoneViewRevealed', () => {
    dumpZone(gameId, { playerId: 2, zoneName: 'deck' });
    const calls = vi.mocked(WebClient.instance.protobuf.sendGameCommand).mock.calls;
    const options = calls[calls.length - 1][3] as { onSuccess: (resp: unknown) => void };
    const cards = [{ id: 0, name: 'Forest' }];
    options.onSuccess({ zoneInfo: { cardList: cards } });
    // dumpZone now forwards the isReversed flag from params (defaults to false)
    // as the 5th arg to preserve view order when the sender flipped the pile.
    expect(WebClient.instance.response.game.zoneViewRevealed).toHaveBeenCalledWith(gameId, 2, 'deck', cards, false);
  });

  it('flipCard sends Command_FlipCard', () => {
    flipCard(gameId, { cardId: 7, faceDown: false });
    expect(WebClient.instance.protobuf.sendGameCommand).toHaveBeenCalledWith(
      gameId, Command_FlipCard_ext, expect.objectContaining({ cardId: 7, faceDown: false }), { judgeTargetId: undefined }
    );
  });

  it('flipCard forwards payCost when turning a face-down permanent face up for its cost', () => {
    flipCard(gameId, { zone: 'table', cardId: 7, faceDown: false, payCost: true });
    expect(WebClient.instance.protobuf.sendGameCommand).toHaveBeenCalledWith(
      gameId,
      Command_FlipCard_ext,
      expect.objectContaining({ zone: 'table', cardId: 7, faceDown: false, payCost: true }),
      { judgeTargetId: undefined },
    );
  });

  it('gameSay sends Command_GameSay', () => {
    gameSay(gameId, { message: 'hello' });
    expect(WebClient.instance.protobuf.sendGameCommand).toHaveBeenCalledWith(
      gameId, Command_GameSay_ext, expect.objectContaining({ message: 'hello' })
    );
  });

  it('incCardCounter sends Command_IncCardCounter', () => {
    incCardCounter(gameId, { cardId: 5, counterId: 1 });
    expect(WebClient.instance.protobuf.sendGameCommand).toHaveBeenCalledWith(
      gameId, Command_IncCardCounter_ext, expect.objectContaining({ cardId: 5, counterId: 1 }), { judgeTargetId: undefined }
    );
  });

  it('incCounter sends Command_IncCounter', () => {
    incCounter(gameId, { counterId: 1, delta: 5 });
    expect(WebClient.instance.protobuf.sendGameCommand).toHaveBeenCalledWith(
      gameId, Command_IncCounter_ext, expect.objectContaining({ counterId: 1, delta: 5 }), undefined
    );
  });

  it('kickFromGame sends Command_KickFromGame', () => {
    kickFromGame(gameId, { playerId: 2 });
    expect(WebClient.instance.protobuf.sendGameCommand).toHaveBeenCalledWith(
      gameId, Command_KickFromGame_ext, expect.objectContaining({ playerId: 2 })
    );
  });

  it('leaveGame sends Command_LeaveGame with empty object', () => {
    leaveGame(gameId);
    expect(WebClient.instance.protobuf.sendGameCommand).toHaveBeenCalledWith(gameId, Command_LeaveGame_ext, expect.any(Object));
  });

  it('leaveGame forgets the left game\'s seats (own, acting and turn-controlled)', () => {
    leaveGame(gameId);
    expect(WebClient.instance.protobuf.clearGameSeats).toHaveBeenCalledWith(gameId);
  });

  it('moveCard sends Command_MoveCard', () => {
    moveCard(gameId, { startZone: 'hand', targetZone: 'graveyard' });
    expect(WebClient.instance.protobuf.sendGameCommand).toHaveBeenCalledWith(
      gameId, Command_MoveCard_ext,
      expect.objectContaining({ startZone: 'hand', targetZone: 'graveyard' }), { judgeTargetId: undefined }
    );
  });

  it('mulligan sends Command_Mulligan', () => {
    mulligan(gameId, { number: 7 });
    expect(WebClient.instance.protobuf.sendGameCommand).toHaveBeenCalledWith(
      gameId, Command_Mulligan_ext, expect.objectContaining({ number: 7 })
    );
  });

  it('mulligan forwards command options when given', () => {
    const onError = vi.fn();
    mulligan(gameId, { number: 7 }, { onError });
    expect(WebClient.instance.protobuf.sendGameCommand).toHaveBeenCalledWith(
      gameId, Command_Mulligan_ext, expect.objectContaining({ number: 7 }), { onError }
    );
  });

  it('nextTurn sends Command_NextTurn with empty object', () => {
    nextTurn(gameId);
    expect(WebClient.instance.protobuf.sendGameCommand).toHaveBeenCalledWith(
      gameId, Command_NextTurn_ext, expect.any(Object),
      expect.objectContaining({ onSuccess: expect.any(Function), onError: expect.any(Function) }),
    );
  });

  it('readyStart sends Command_ReadyStart', () => {
    readyStart(gameId, { ready: true });
    expect(WebClient.instance.protobuf.sendGameCommand).toHaveBeenCalledWith(
      gameId, Command_ReadyStart_ext, expect.objectContaining({ ready: true })
    );
  });

  it('readyStart carries force_start alongside ready (desktop DeckViewContainer::forceStart)', () => {
    readyStart(gameId, { ready: true, forceStart: true });
    expect(WebClient.instance.protobuf.sendGameCommand).toHaveBeenCalledWith(
      gameId, Command_ReadyStart_ext, expect.objectContaining({ ready: true, forceStart: true })
    );
  });

  it('revealCards sends Command_RevealCards', () => {
    revealCards(gameId, { zoneName: 'hand', cardId: [1, 2] });
    expect(WebClient.instance.protobuf.sendGameCommand).toHaveBeenCalledWith(
      gameId, Command_RevealCards_ext, expect.objectContaining({ zoneName: 'hand', cardId: [1, 2] }), { judgeTargetId: undefined }
    );
  });

  it('reverseTurn sends Command_ReverseTurn with empty object', () => {
    reverseTurn(gameId);
    expect(WebClient.instance.protobuf.sendGameCommand).toHaveBeenCalledWith(gameId, Command_ReverseTurn_ext, expect.any(Object));
  });

  it('setActivePhase sends Command_SetActivePhase', () => {
    setActivePhase(gameId, { phase: 2 });
    expect(WebClient.instance.protobuf.sendGameCommand).toHaveBeenCalledWith(
      gameId, Command_SetActivePhase_ext, expect.objectContaining({ phase: 2 }), undefined
    );
  });

  it('setCardAttr sends Command_SetCardAttr', () => {
    setCardAttr(gameId, { zone: 'play', cardId: 5, attrValue: '2' });
    expect(WebClient.instance.protobuf.sendGameCommand).toHaveBeenCalledWith(
      gameId, Command_SetCardAttr_ext,
      expect.objectContaining({ zone: 'play', cardId: 5, attrValue: '2' }), { judgeTargetId: undefined }
    );
  });

  it('setCardPrinting sends Command_SetCardPrinting with a trimmed id and no judge target', () => {
    setCardPrinting(gameId, { zone: 'table', cardId: 5, providerId: ' abc ' });
    expect(WebClient.instance.protobuf.sendGameCommand).toHaveBeenCalledWith(
      gameId, Command_SetCardPrinting_ext, expect.objectContaining({ zone: 'table', cardId: 5, providerId: 'abc' }), {}
    );
  });

  it('setCardCounter sends Command_SetCardCounter', () => {
    setCardCounter(gameId, { cardId: 5, counterId: 1 });
    expect(WebClient.instance.protobuf.sendGameCommand).toHaveBeenCalledWith(
      gameId, Command_SetCardCounter_ext, expect.objectContaining({ cardId: 5, counterId: 1 }), { judgeTargetId: undefined }
    );
  });

  it('setCounter sends Command_SetCounter', () => {
    setCounter(gameId, { counterId: 1, value: 10 });
    expect(WebClient.instance.protobuf.sendGameCommand).toHaveBeenCalledWith(
      gameId, Command_SetCounter_ext, expect.objectContaining({ counterId: 1, value: 10 }), undefined
    );
  });

  it('setPlaymat sends Command_SetPlaymat with the playmat params', () => {
    setPlaymat(gameId, { playmatParams: { cardName: 'Island', cardProviderId: 'abc', zoom: 1.5 } });
    expect(WebClient.instance.protobuf.sendGameCommand).toHaveBeenCalledWith(
      gameId,
      Command_SetPlaymat_ext,
      expect.objectContaining({ playmatParams: expect.objectContaining({ cardName: 'Island', cardProviderId: 'abc', zoom: 1.5 }) })
    );
  });

  it('resolveCard sends Command_ResolveCard', () => {
    resolveCard(gameId, { cardId: 9 });
    expect(WebClient.instance.protobuf.sendGameCommand).toHaveBeenCalledWith(
      gameId, Command_ResolveCard_ext, expect.objectContaining({ cardId: 9 }), undefined
    );
  });

  it('resolveCard passes its callbacks on', () => {
    const options = { onSuccess: vi.fn(), onError: vi.fn() };
    resolveCard(gameId, { cardId: 9, count: 0 }, options);
    expect(WebClient.instance.protobuf.sendGameCommand).toHaveBeenCalledWith(
      gameId, Command_ResolveCard_ext, expect.objectContaining({ cardId: 9, count: 0 }), options
    );
  });

  it('setDesignation sends Command_SetDesignation', () => {
    setDesignation(gameId, { designation: 1, playerId: 2 });
    expect(WebClient.instance.protobuf.sendGameCommand).toHaveBeenCalledWith(
      gameId, Command_SetDesignation_ext, expect.objectContaining({ designation: 1, playerId: 2 })
    );
  });

  it('setDesignation sends CITYS_BLESSING with clear flag', () => {
    setDesignation(gameId, { designation: 3, playerId: 1, clear: true });
    expect(WebClient.instance.protobuf.sendGameCommand).toHaveBeenCalledWith(
      gameId, Command_SetDesignation_ext, expect.objectContaining({ designation: 3, playerId: 1, clear: true })
    );
  });

  it('commanderParty sends Command_CommanderParty', () => {
    commanderParty(gameId, { action: 3, amount: 1 });
    expect(WebClient.instance.protobuf.sendGameCommand).toHaveBeenCalledWith(
      gameId, Command_CommanderParty_ext, expect.objectContaining({ action: 3, amount: 1 })
    );
  });

  it('setSideboardLock sends Command_SetSideboardLock', () => {
    setSideboardLock(gameId, { locked: true });
    expect(WebClient.instance.protobuf.sendGameCommand).toHaveBeenCalledWith(
      gameId, Command_SetSideboardLock_ext, expect.objectContaining({ locked: true })
    );
  });

  it('setFreeformBattlefield sends Command_SetFreeformBattlefield', () => {
    setFreeformBattlefield(gameId, { enabled: true });
    expect(WebClient.instance.protobuf.sendGameCommand).toHaveBeenCalledWith(
      gameId, Command_SetFreeformBattlefield_ext, expect.objectContaining({ enabled: true })
    );
  });

  it('setSideboardPlan sends Command_SetSideboardPlan', () => {
    setSideboardPlan(gameId, { moveList: [] });
    expect(WebClient.instance.protobuf.sendGameCommand).toHaveBeenCalledWith(
      gameId, Command_SetSideboardPlan_ext, expect.objectContaining({ moveList: expect.any(Array) })
    );
  });

  it('shuffle sends Command_Shuffle', () => {
    shuffle(gameId, { zoneName: 'hand' });
    expect(WebClient.instance.protobuf.sendGameCommand).toHaveBeenCalledWith(
      gameId, Command_Shuffle_ext, expect.objectContaining({ zoneName: 'hand' })
    );
  });

  it('shuffle forwards command options when given', () => {
    const onError = vi.fn();
    shuffle(gameId, { zoneName: 'hand' }, { onError });
    expect(WebClient.instance.protobuf.sendGameCommand).toHaveBeenCalledWith(
      gameId, Command_Shuffle_ext, expect.objectContaining({ zoneName: 'hand' }), { onError }
    );
  });

  it('moveCardAndShuffle sends Command_Shuffle then Command_MoveCard in one container', () => {
    moveCardAndShuffle(
      gameId,
      {
        startPlayerId: 1,
        startZone: 'hand',
        cardsToMove: { card: [{ cardId: 4 }, { cardId: 9 }] },
        targetPlayerId: 1,
        targetZone: 'deck',
        x: 0,
        y: 0,
      },
      { zoneName: 'deck', start: 0, end: 1 },
    );
    expect(WebClient.instance.protobuf.sendGameCommands).toHaveBeenCalledTimes(1);
    const [sentGameId, entries] = vi.mocked(WebClient.instance.protobuf.sendGameCommands).mock.calls[0];
    expect(sentGameId).toBe(gameId);
    expect(entries.map((e) => e.ext)).toEqual([Command_Shuffle_ext, Command_MoveCard_ext]);
    expect(entries[0].value).toEqual(expect.objectContaining({ zoneName: 'deck', start: 0, end: 1 }));
    expect(entries[1].value).toEqual(expect.objectContaining({ startZone: 'hand', targetZone: 'deck', x: 0 }));
    expect(entries.every((e) => e.judgeTargetId === undefined)).toBe(true);
  });

  it('undoDraw sends Command_UndoDraw with empty object', () => {
    undoDraw(gameId);
    expect(WebClient.instance.protobuf.sendGameCommand).toHaveBeenCalledWith(gameId, Command_UndoDraw_ext, expect.any(Object));
  });

  it('undoDraw forwards command options when given', () => {
    const onError = vi.fn();
    undoDraw(gameId, { onError });
    expect(WebClient.instance.protobuf.sendGameCommand).toHaveBeenCalledWith(
      gameId, Command_UndoDraw_ext, expect.any(Object), { onError }
    );
  });

  it('declareAttacker sends the attacker, defender and flags', () => {
    declareAttacker(gameId, { cardId: 4, defenderPlayerId: 2, defenderCardId: -1, force: true });
    expect(WebClient.instance.protobuf.sendGameCommand).toHaveBeenCalledWith(
      gameId, Command_DeclareAttacker_ext, expect.objectContaining({ cardId: 4, defenderPlayerId: 2, force: true })
    );
  });

  it('confirmCombat sends the step and unconfirm flag', () => {
    confirmCombat(gameId, { step: Command_ConfirmCombat_Step.ATTACKERS, unconfirm: true });
    expect(WebClient.instance.protobuf.sendGameCommand).toHaveBeenCalledWith(
      gameId, Command_ConfirmCombat_ext, expect.objectContaining({ unconfirm: true })
    );
  });

  it('dealCombatDamage previews with a plan handler that gets the plan only for previews', () => {
    const onPlan = vi.fn();
    dealCombatDamage(gameId, { preview: true }, { onPlan });
    const call = vi.mocked(WebClient.instance.protobuf.sendGameCommand).mock.calls.at(-1)!;
    expect(call[1]).toBe(Command_DealCombatDamage_ext);
    expect(call[2]).toEqual(expect.objectContaining({ preview: true }));
    const options = call[3] as { responseExt: unknown; onSuccess: (p: unknown) => void };
    expect(options.responseExt).toBe(Response_CombatDamagePlan_ext);
    const plan = { canDeal: true };
    options.onSuccess(plan);
    expect(onPlan).toHaveBeenCalledWith(plan);
  });

  it('dealCombatDamage without preview sends the deal and ignores the echoed plan', () => {
    const onPlan = vi.fn();
    const onError = vi.fn();
    dealCombatDamage(gameId, { preview: false }, { onPlan, onError });
    const call = vi.mocked(WebClient.instance.protobuf.sendGameCommand).mock.calls.at(-1)!;
    expect(call[2]).toEqual(expect.objectContaining({ preview: false }));
    const options = call[3] as { onSuccess: (p: unknown) => void; onError: (c: number) => void };
    options.onSuccess({ canDeal: true });
    expect(onPlan).not.toHaveBeenCalled();
    options.onError(7);
    expect(onError).toHaveBeenCalledWith(7);
  });

  it('declareBlocker sends the blocker, the attacker and flags', () => {
    declareBlocker(gameId, { cardId: 5, attackerPlayerId: 1, attackerCardId: 4, force: true });
    expect(WebClient.instance.protobuf.sendGameCommand).toHaveBeenCalledWith(
      gameId,
      Command_DeclareBlocker_ext,
      expect.objectContaining({ cardId: 5, attackerPlayerId: 1, attackerCardId: 4, force: true })
    );
  });

  it('declareBlocker, declareAttacker and confirmCombat forward command options when given', () => {
    const onSuccess = vi.fn();
    declareBlocker(gameId, { cardId: 5, attackerPlayerId: 1, attackerCardId: 4 }, { onSuccess });
    expect(WebClient.instance.protobuf.sendGameCommand).toHaveBeenLastCalledWith(
      gameId, Command_DeclareBlocker_ext, expect.any(Object), { onSuccess }
    );
    declareAttacker(gameId, { cardId: 4, defenderPlayerId: 2, defenderCardId: -1 }, { onSuccess });
    expect(WebClient.instance.protobuf.sendGameCommand).toHaveBeenLastCalledWith(
      gameId, Command_DeclareAttacker_ext, expect.any(Object), { onSuccess }
    );
    confirmCombat(gameId, { step: Command_ConfirmCombat_Step.BLOCKERS }, { onSuccess });
    expect(WebClient.instance.protobuf.sendGameCommand).toHaveBeenLastCalledWith(
      gameId, Command_ConfirmCombat_ext, expect.any(Object), { onSuccess }
    );
  });

  it('confirmCombat sends the blockers step and force flag', () => {
    confirmCombat(gameId, { step: Command_ConfirmCombat_Step.BLOCKERS, force: true });
    expect(WebClient.instance.protobuf.sendGameCommand).toHaveBeenCalledWith(
      gameId, Command_ConfirmCombat_ext, expect.objectContaining({ step: Command_ConfirmCombat_Step.BLOCKERS, force: true })
    );
  });

  it('promptResponse sends the prompt id, chosen options and amounts', () => {
    promptResponse(gameId, { promptId: 4, option: [1, 2], amount: [3] });
    expect(WebClient.instance.protobuf.sendGameCommand).toHaveBeenCalledWith(
      gameId, Command_PromptResponse_ext, expect.objectContaining({ promptId: 4, option: [1, 2], amount: [3] })
    );
  });

  it('promptResponse can cancel', () => {
    promptResponse(gameId, { promptId: 4, cancel: true });
    expect(WebClient.instance.protobuf.sendGameCommand).toHaveBeenCalledWith(
      gameId, Command_PromptResponse_ext, expect.objectContaining({ promptId: 4, cancel: true })
    );
  });

  it('promptResponse answers as the seat it names (Autotrice/autotrice#2325)', () => {
    promptResponse(gameId, { promptId: 4, option: [0] }, undefined, 3);
    expect(WebClient.instance.protobuf.sendGameCommand).toHaveBeenCalledWith(
      gameId, Command_PromptResponse_ext, expect.objectContaining({ promptId: 4 }), { actingPlayerId: 3 },
    );
  });

  it('promptResponse sends a typed answer and reports a refusal', () => {
    const onRefused = vi.fn();
    promptResponse(gameId, { promptId: 4, text: 'Sol Ring' }, { onRefused });
    expect(WebClient.instance.protobuf.sendGameCommand).toHaveBeenCalledWith(
      gameId, Command_PromptResponse_ext, expect.objectContaining({ promptId: 4, text: 'Sol Ring' }), expect.any(Object)
    );
    const options = vi.mocked(WebClient.instance.protobuf.sendGameCommand).mock.calls.at(-1)![3] as {
      onError: (code: number) => void;
    };
    options.onError(5);
    expect(onRefused).toHaveBeenCalledWith(5);
  });

  it('keepHand sends Command_KeepHand and forwards options', () => {
    const onError = vi.fn();
    keepHand(gameId, { onError });
    const call = vi.mocked(WebClient.instance.protobuf.sendGameCommand).mock.calls.at(-1)!;
    expect(call[0]).toBe(gameId);
    expect(call[1]).toBe(Command_KeepHand_ext);
    expect(call[3]).toEqual({ onError });
  });

  it('keepHandSize sends Command_KeepHandSize and forwards options', () => {
    const onSuccess = vi.fn();
    keepHandSize(gameId, { onSuccess });
    const call = vi.mocked(WebClient.instance.protobuf.sendGameCommand).mock.calls.at(-1)!;
    expect(call[0]).toBe(gameId);
    expect(call[1]).toBe(Command_KeepHandSize_ext);
    expect(call[3]).toEqual({ onSuccess });
  });

  it('undoResolve sends Command_UndoResolve with empty object', () => {
    undoResolve(gameId);
    const call = vi.mocked(WebClient.instance.protobuf.sendGameCommand).mock.calls.at(-1)!;
    expect(call[0]).toBe(gameId);
    expect(call[1]).toBe(Command_UndoResolve_ext);
    expect(isFieldSet(call[2] as Command_UndoResolve, Command_UndoResolveSchema.field.toRecordId)).toBe(false);
  });

  it('undoResolve with a record id sends to_record_id and forwards options', () => {
    const onSuccess = vi.fn();
    undoResolve(gameId, 7, { onSuccess });
    const call = vi.mocked(WebClient.instance.protobuf.sendGameCommand).mock.calls.at(-1)!;
    expect(isFieldSet(call[2] as Command_UndoResolve, Command_UndoResolveSchema.field.toRecordId)).toBe(true);
    expect((call[2] as Command_UndoResolve).toRecordId).toBe(7);
    expect(call[3]).toEqual({ onSuccess });
  });

  it('unconcede sends Command_Unconcede with empty object', () => {
    unconcede(gameId);
    expect(WebClient.instance.protobuf.sendGameCommand).toHaveBeenCalledWith(gameId, Command_Unconcede_ext, expect.any(Object));
  });

  it('rollDie sends Command_RollDie', () => {
    rollDie(gameId, { sides: 6, count: 2 });
    expect(WebClient.instance.protobuf.sendGameCommand).toHaveBeenCalledWith(
      gameId, Command_RollDie_ext, expect.objectContaining({ sides: 6, count: 2 })
    );
  });

  it('setCardAttr forwards judgeTargetId via options (judge acting on a foreign card)', () => {
    setCardAttr(gameId, { zone: 'play', cardId: 5, attrValue: '1' }, 3);
    expect(WebClient.instance.protobuf.sendGameCommand).toHaveBeenCalledWith(
      gameId,
      Command_SetCardAttr_ext,
      expect.objectContaining({ zone: 'play', cardId: 5 }),
      { judgeTargetId: 3 },
    );
  });

  it('moveCard forwards judgeTargetId via options', () => {
    moveCard(gameId, { startZone: 'grave', targetZone: 'hand' }, 4);
    expect(WebClient.instance.protobuf.sendGameCommand).toHaveBeenCalledWith(
      gameId,
      Command_MoveCard_ext,
      expect.objectContaining({ startZone: 'grave', targetZone: 'hand' }),
      { judgeTargetId: 4 },
    );
  });

  it('drawCards sends the requested count as the only payload field', () => {
    drawCards(gameId, { number: 5 });
    const command = vi.mocked(WebClient.instance.protobuf.sendGameCommand).mock.calls.at(-1)![2] as {
      number: number;
    };
    expect(command.number).toBe(5);
  });

  it('drawCards hands the mapped CommandFailure to the caller on error', () => {
    const onError = vi.fn();
    drawCards(gameId, { number: 1 }, { onError });
    const options = vi.mocked(WebClient.instance.protobuf.sendGameCommand).mock.calls.at(-1)![3] as {
      onError: (code: number, raw: unknown, failure?: CommandFailure) => void;
    };
    options.onError(Response_ResponseCode.RespNotConnected, {}, CommandFailure.Timeout);
    expect(onError).toHaveBeenCalledWith(Response_ResponseCode.RespNotConnected, {}, CommandFailure.Timeout);
  });

  it('moveCard sends the card list in selection order', () => {
    moveCard(gameId, {
      startZone: 'hand',
      targetZone: 'table',
      cardsToMove: { card: [{ cardId: 9 }, { cardId: 4 }] },
    });
    const command = vi.mocked(WebClient.instance.protobuf.sendGameCommand).mock.calls.at(-1)![2] as {
      cardsToMove: { card: Array<{ cardId: number }> };
    };
    expect(command.cardsToMove.card.map((c) => c.cardId)).toEqual([9, 4]);
  });
});
