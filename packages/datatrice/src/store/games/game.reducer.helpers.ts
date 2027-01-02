import { create, isFieldSet } from '@bufbuild/protobuf';
import { Enriched } from '../../types';
import { ZoneName } from '@autotrice/sockatrice';
import {
  CardAttribute,
  CommanderReturnOfferSchema,
  type EffectStaticInfo,
  Event_AttachCard,
  Event_CreateToken,
  Event_CreateTokenSchema,
  Event_GameStateChanged,
  Event_GameStateChangedSchema,
  Event_SetCardAttr,
  Event_SetCardAttrSchema,
  LethalAlert_Reason,
  ServerInfo_Arrow,
  ServerInfo_Card,
  ServerInfo_CardCounter,
  ServerInfo_CardCounterSchema,
  ServerInfo_CardSchema,
  ServerInfo_Combat,
  ServerInfo_CommanderParty,
  ServerInfo_Counter,
  ServerInfo_Player,
  ServerInfo_PlayerPropertiesSchema,
  ServerInfo_Prompt,
  ServerInfo_ResolveHistoryEntry,
  ServerInfo_ResolveHistoryEntry_Kind,
} from '@autotrice/sockatrice/generated';
import type { CaseReducer, PayloadAction } from '@reduxjs/toolkit';
import type { GamesState, IncomingReveal } from './game.interfaces';
import { cloneWith } from '../../common';
import { hasLogLine } from '../../common/gameLog/hasLogLine';
import type { LogDescriptor } from '../../types/gameLog';

export const MAX_GAME_MESSAGES = 1000;

export function gameSecondsNow(game: Enriched.GameEntry, now: number): number {
  if (game.secondsElapsedAt === undefined) {
    return game.secondsElapsed;
  }
  return game.secondsElapsed + Math.max(0, Math.floor((now - game.secondsElapsedAt) / 1000));
}

/**
 * Drops command-zone return offers that a change to `zoneName` makes stale. A library offer
 * holds a position, so any change to the owner's library drops it; elsewhere only the card's
 * own departure does.
 */
export function invalidateCommanderReturns(
  game: Enriched.GameEntry, playerId: number, zoneName: string, cardId?: number,
): void {
  if (!game.commanderReturns?.length || playerId !== game.localPlayerId) {
    return;
  }
  game.commanderReturns = game.commanderReturns.filter((offer) => offer.zoneName !== zoneName
    || (zoneName !== ZoneName.DECK && (cardId == null || offer.cardId !== cardId)));
}

/** Drops a Saga sacrifice offer once its card leaves the battlefield. */
export function invalidateSagaSacrifices(
  game: Enriched.GameEntry, playerId: number, zoneName: string, cardId: number,
): void {
  if (!game.sagaSacrifices?.length || playerId !== game.localPlayerId || zoneName !== ZoneName.TABLE) {
    return;
  }
  game.sagaSacrifices = game.sagaSacrifices.filter((offer) => offer.cardId !== cardId);
}

export function openReveals(state: GamesState): IncomingReveal[] {
  return state.incomingReveal ? [state.incomingReveal, ...(state.waitingReveals ?? [])] : [];
}

/** The first one is the reveal on screen; the others wait behind it. */
export function setOpenReveals(state: GamesState, [shown, ...waiting]: IncomingReveal[]): void {
  state.incomingReveal = shown ?? null;
  if (waiting.length > 0) {
    state.waitingReveals = waiting;
  } else {
    delete state.waitingReveals;
  }
}

/** The reveal window keeps its own cards, so they have to go with their game or they would open over the next one. */
export function dropGameReveals(state: GamesState, gameId: number): void {
  const open = openReveals(state);
  const kept = open.filter((reveal) => reveal.gameId !== gameId);
  if (kept.length < open.length) {
    setOpenReveals(state, kept);
  }
}

export function isSameRevealZone(
  a: Pick<IncomingReveal, 'gameId' | 'sourceOwnerId' | 'zoneName'>,
  b: Pick<IncomingReveal, 'gameId' | 'sourceOwnerId' | 'zoneName'>,
): boolean {
  return a.gameId === b.gameId && a.sourceOwnerId === b.sourceOwnerId && a.zoneName === b.zoneName;
}

/** Plain copies of the server's stack entries. An unset resolver_player_id reads as -1 (or is missing). */
export function stackOrderFrom(entries: readonly Enriched.StackOrderRef[]): Enriched.StackOrderRef[] {
  return entries.map(({ playerId, cardId, resolverPlayerId }) => ({
    playerId,
    cardId,
    ...(resolverPlayerId != null && resolverPlayerId >= 0 ? { resolverPlayerId } : {}),
  }));
}

export function pushStackOrder(game: Enriched.GameEntry, playerId: number, cardId: number): void {
  const existing = (game.stackOrder ?? []).filter((entry) => entry.playerId !== playerId || entry.cardId !== cardId);
  existing.push({ playerId, cardId });
  game.stackOrder = existing;
}

export function removeStackOrder(game: Enriched.GameEntry, playerId: number, cardId?: number): void {
  if (!game.stackOrder?.length) {
    return;
  }
  const next = game.stackOrder.filter((entry) => entry.playerId !== playerId || (cardId != null && entry.cardId !== cardId));
  if (next.length === 0) {
    delete game.stackOrder;
  } else {
    game.stackOrder = next;
  }
}

const POISON_LETHAL_THRESHOLD = 10;
const COMMANDER_DAMAGE_LETHAL_THRESHOLD = 21;
const COMMANDER_DAMAGE_PREFIX = 'Cmdr dmg: ';

export function upsertLethalAlert(
  game: Enriched.GameEntry,
  playerId: number,
  reason: Enriched.LethalReason,
  timeReceived: number,
): void {
  const id = `${playerId}:${reason}`;
  clearNoticeDismissed(game, 'lethalAlerts', id);
  const next: Enriched.LethalAlert = { id, playerId, reason, timeReceived };
  const existing = game.lethalAlerts ?? [];
  const filtered = existing.filter((alert) => alert.id !== id);
  filtered.push(next);
  game.lethalAlerts = filtered;
}

/** One effect per player and source card: a repeat from the same card replaces it, another card adds one. */
export function upsertGameEndEffect(
  game: Enriched.GameEntry,
  playerId: number,
  cardName: string,
  outcome: Enriched.GameEndEffectOutcome,
  timeReceived: number,
): void {
  const id = `${playerId}:${cardName}`;
  clearNoticeDismissed(game, 'gameEndEffects', id);
  const next: Enriched.GameEndEffect = { id, playerId, cardName, outcome, timeReceived };
  const existing = game.gameEndEffects ?? [];
  const filtered = existing.filter((effect) => effect.id !== id);
  filtered.push(next);
  game.gameEndEffects = filtered;
}

type DismissedNoticeListKey = Exclude<keyof Enriched.DismissedNotices, 'partialReminder'>;

export function commanderReturnKey(zoneName: string, cardId: number): string {
  return `${zoneName}:${cardId}`;
}

export function partialReminderKey(reminder: Enriched.PartialResolveReminder): string {
  return `${reminder.playerId}:${reminder.cardName}:${reminder.warning}`;
}

export function markNoticeDismissed(
  game: Enriched.GameEntry,
  kind: 'partialReminder',
  id: string,
): void;
export function markNoticeDismissed(
  game: Enriched.GameEntry,
  kind: DismissedNoticeListKey,
  id: string,
): void;
export function markNoticeDismissed(
  game: Enriched.GameEntry,
  kind: keyof Enriched.DismissedNotices,
  id: string,
): void {
  if (!game.dismissedNotices) {
    game.dismissedNotices = {};
  }
  if (kind === 'partialReminder') {
    game.dismissedNotices.partialReminder = id;
    return;
  }
  const existing = game.dismissedNotices[kind] ?? [];
  if (!existing.includes(id)) {
    game.dismissedNotices[kind] = [...existing, id];
  }
}

export function clearNoticeDismissed(
  game: Enriched.GameEntry,
  kind: 'partialReminder',
): void;
export function clearNoticeDismissed(
  game: Enriched.GameEntry,
  kind: DismissedNoticeListKey,
  id: string,
): void;
export function clearNoticeDismissed(
  game: Enriched.GameEntry,
  kind: keyof Enriched.DismissedNotices,
  id?: string,
): void {
  const dismissed = game.dismissedNotices;
  if (!dismissed) {
    return;
  }
  if (kind === 'partialReminder') {
    delete dismissed.partialReminder;
  } else if (id !== undefined && dismissed[kind]) {
    const remaining = dismissed[kind].filter((entry) => entry !== id);
    if (remaining.length > 0) {
      dismissed[kind] = remaining;
    } else {
      delete dismissed[kind];
    }
  }
  if (Object.keys(dismissed).length === 0) {
    delete game.dismissedNotices;
  }
}

export function clearPlayerAlerts(game: Enriched.GameEntry, playerId: number): void {
  if (game.lethalAlerts?.length) {
    const remaining = game.lethalAlerts.filter((alert) => alert.playerId !== playerId);
    if (remaining.length > 0) {
      game.lethalAlerts = remaining;
    } else {
      delete game.lethalAlerts;
    }
  }
  if (game.gameEndEffects?.length) {
    const remaining = game.gameEndEffects.filter((effect) => effect.playerId !== playerId);
    if (remaining.length > 0) {
      game.gameEndEffects = remaining;
    } else {
      delete game.gameEndEffects;
    }
  }
  if (game.handSizeAlert?.playerId === playerId) {
    delete game.handSizeAlert;
  }
}

export function reconcileLethalAlertsForPlayer(game: Enriched.GameEntry, playerId: number): void {
  if (!game.lethalAlerts?.length) {
    return;
  }
  const player = game.players[playerId];
  if (!player) {
    clearPlayerAlerts(game, playerId);
    return;
  }
  const counters = Object.values(player.counters);
  const life = counters.find((c) => c.name.trim().toLowerCase() === 'life');
  const poison = counters.find((c) => c.name === 'poison');
  const maxCmdrDmg = counters.reduce(
    (max, c) => (c.name.startsWith(COMMANDER_DAMAGE_PREFIX) ? Math.max(max, c.count) : max),
    0,
  );
  const remaining = game.lethalAlerts.filter((alert) => {
    if (alert.playerId !== playerId) {
      return true;
    }
    if (alert.reason === 'life' && life && life.count > 0) {
      return false;
    }
    if (alert.reason === 'poison' && poison && poison.count < POISON_LETHAL_THRESHOLD) {
      return false;
    }
    if (alert.reason === 'commanderDamage' && maxCmdrDmg < COMMANDER_DAMAGE_LETHAL_THRESHOLD) {
      return false;
    }
    return true;
  });
  if (remaining.length > 0) {
    game.lethalAlerts = remaining;
  } else {
    delete game.lethalAlerts;
  }
}

export function reconcileHandSizeAlert(game: Enriched.GameEntry, playerId: number): void {
  if (game.handSizeAlert?.playerId !== playerId) {
    return;
  }
  const hand = game.players[playerId]?.zones[ZoneName.HAND];
  if (!hand || (game.handSizeAlert.limit != null && hand.cardCount <= game.handSizeAlert.limit)) {
    delete game.handSizeAlert;
  } else {
    game.handSizeAlert = { ...game.handSizeAlert, count: hand.cardCount };
  }
}

/**
 * Push a game event onto the log. The `formatX(...)` helpers hand over a descriptor, which readers
 * render with `formatLogDescriptor`; a plain string is for ad-hoc system messages.
 */
export const MAX_GAME_REFUSALS = 20;

export function pushRefusal(game: Enriched.GameEntry, refusal: Omit<Enriched.RefusalEntry, 'seq'>): void {
  const seq = (game.refusalSeq ?? 0) + 1;
  game.refusalSeq = seq;
  game.refusals = [...(game.refusals ?? []), { ...refusal, seq }].slice(-MAX_GAME_REFUSALS);
}

export function pushEventMessage(
  game: Enriched.GameEntry,
  playerId: number,
  message: string | LogDescriptor | null | undefined,
  timeReceived: number,
): void {
  // A descriptor that renders nothing (an unknown card attribute, say) makes no line.
  if (!message || (typeof message !== 'string' && !hasLogLine(message))) {
    return;
  }
  if (game.messages.length >= MAX_GAME_MESSAGES) {
    game.messages = game.messages.slice(game.messages.length - MAX_GAME_MESSAGES + 1);
  }
  game.messages.push({
    playerId,
    ...(typeof message === 'string' ? { message } : { descriptor: message }),
    timeReceived,
    gameSeconds: gameSecondsNow(game, timeReceived),
    kind: 'event',
  });
}

export function normalizePlayers(playerList: ServerInfo_Player[]): { [playerId: number]: Enriched.PlayerEntry } {
  const players: { [playerId: number]: Enriched.PlayerEntry } = {};
  for (const player of playerList) {
    const playerId = player.properties.playerId;

    const zones: { [zoneName: string]: Enriched.ZoneEntry } = {};
    for (const zone of player.zoneList) {
      const order: number[] = [];
      const byId: { [id: number]: ServerInfo_Card } = {};
      for (const card of zone.cardList) {
        order.push(card.id);
        byId[card.id] = card;
      }
      zones[zone.name] = {
        name: zone.name,
        type: zone.type,
        withCoords: zone.withCoords,
        cardCount: zone.cardCount,
        order,
        byId,
        alwaysRevealTopCard: zone.alwaysRevealTopCard,
        alwaysLookAtTopCard: zone.alwaysLookAtTopCard,
      };
    }

    const counters: { [counterId: number]: ServerInfo_Counter } = {};
    for (const counter of player.counterList) {
      counters[counter.id] = counter;
    }

    const arrows: { [arrowId: number]: ServerInfo_Arrow } = {};
    for (const arrow of player.arrowList) {
      arrows[arrow.id] = arrow;
    }

    players[playerId] = {
      properties: player.properties,
      deckList: player.deckList,
      zones,
      counters,
      arrows,
      drawSeq: 0,
      lastDrawCount: 0,
    };
  }
  return players;
}

export function buildEmptyCard(
  id: number,
  name: string,
  x: number,
  y: number,
  faceDown: boolean,
  providerId: string
): ServerInfo_Card {
  return create(ServerInfo_CardSchema, {
    id, name, x, y, faceDown,
    tapped: false, attacking: false, color: '', pt: '', annotation: '',
    destroyOnZoneChange: false, doesntUntap: false, damage: 0, counterList: [],
    attachPlayerId: -1, attachZone: '', attachCardId: -1, providerId,
  });
}

// Port of Cockatrice's `Server_Card::resetState(bool keepAnnotations)`
// (server_card.cpp:51-61). Wipes battlefield-only transient state when
// a card leaves the table. Servatrice keeps annotations ONLY when the
// target zone is the STACK — `keepAnnotations = (targetzone->getName()
// == ZoneNames::STACK)` at the call site in
// server_abstract_player.cpp:429. Every other non-battlefield target
// (hand, deck, graveyard, exile) clears them.
export function resetCardState(
  card: ServerInfo_Card,
  keepAnnotations: boolean = false,
): ServerInfo_Card {
  const next = cloneWith(ServerInfo_CardSchema, card, {
    tapped: false,
    attacking: false,
    doesntUntap: false,
    damage: 0,
    pt: '',
    color: '',
    annotation: keepAnnotations ? card.annotation : '',
    counterList: [],
    // The server sends nothing for a card that left: a new object starts with no effects on it.
    eotBuffs: '',
    grantedKeywords: [],
    goadedBy: [],
    goadedByPlayerIds: [],
    mustAttack: false,
  });
  if (!keepAnnotations) {
    delete next.annotationText;
    delete next.ownerPlayerId;
  }
  delete next.eotSummary;
  delete next.mana;
  return next;
}

// Drops a zone's known-card tracking — the revealed identities (`byId`/`order`), any open
// "View library" snapshot, and the auto-revealed top-card face — while preserving the
// authoritative `cardCount`. Used when a shuffle randomizes a hidden zone: any previously-
// known card positions are now meaningless, so the client must stop rendering a stale top
// card or leaking cards moved in before the shuffle. If auto-reveal is still on, Servatrice
// re-emits Event_RevealCards immediately after the shuffle (revealTopCardIfNeeded at
// server_abstract_player.cpp:329-333) and the cardsRevealed reducer re-populates
// topRevealedCard with the new top — so the pile briefly flashes blank and then repopulates.
export function clearZoneKnownCards(zone: Enriched.ZoneEntry): void {
  zone.order = [];
  zone.byId = {};
  delete zone.revealedCards;
  delete zone.topRevealedCard;
}

// Damage travels as integer text; anything unparseable or negative reads as none (server_card.cpp does the same).
export function parseDamage(attrValue: string): number {
  const n = Number.parseInt(attrValue, 10);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

export const NOT_EXILED_BY = { exiledByPlayerId: -1, exiledByCardId: -1, exiledUntilLeaves: false } as const;

// EXILED-BY travels as "<player id>:<card id>:<1 if it returns when that permanent leaves, else 0>"; empty (or
// anything unreadable) means no permanent holds the card any more. Used as a fallback when typed fields are unset
// (pre-#4876 replays and older servers).
export function parseExiledBy(attrValue: string): Pick<ServerInfo_Card, 'exiledByPlayerId' | 'exiledByCardId' | 'exiledUntilLeaves'> {
  const match = /^(\d+):(\d+):([01])$/.exec(attrValue);
  if (!match) {
    return { ...NOT_EXILED_BY };
  }
  return { exiledByPlayerId: Number(match[1]), exiledByCardId: Number(match[2]), exiledUntilLeaves: match[3] === '1' };
}

/**
 * How many triggers an offer stands for on legacy Event_CreateToken and Event_SetCardAttr(AttrAnnotation) events
 * without typed offer_count (pre-#4876 / pre-#4953 replays and older servers).
 */
function offerCountFields(annotation: string): Pick<ServerInfo_Card, 'offerCount'> | undefined {
  if (!/^Trigger:/i.test(annotation)) {
    return undefined;
  }
  return { offerCount: Number(/ x(\d+)$/.exec(annotation)?.[1] ?? 1) };
}

export function cardAttrFields(
  data: Pick<Event_SetCardAttr, 'attribute' | 'attrValue'> & Partial<Event_SetCardAttr>,
): Partial<ServerInfo_Card> | undefined {
  const { attribute, attrValue } = data;
  const { field } = Event_SetCardAttrSchema;
  switch (attribute) {
    case CardAttribute.AttrTapped:
      return { tapped: attrValue === '1' };
    case CardAttribute.AttrAttacking:
      return { attacking: attrValue === '1' };
    case CardAttribute.AttrFaceDown:
      return { faceDown: attrValue === '1' };
    case CardAttribute.AttrColor:
      return { color: attrValue };
    case CardAttribute.AttrPT:
      return { pt: attrValue };
    case CardAttribute.AttrAnnotation: {
      const msg = data as Event_SetCardAttr;
      const fields: Partial<ServerInfo_Card> = { annotation: attrValue };
      if (isFieldSet(msg, field.offerCount)) {
        fields.offerCount = data.offerCount;
      } else {
        Object.assign(fields, offerCountFields(attrValue));
      }
      if (isFieldSet(msg, field.ownerPlayerId)) {
        fields.ownerPlayerId = data.ownerPlayerId;
      }
      fields.annotationText = isFieldSet(msg, field.annotationText)
        ? data.annotationText
        : undefined;
      return fields;
    }
    case CardAttribute.AttrDoesntUntap:
      return { doesntUntap: attrValue === '1' };
    case CardAttribute.AttrActiveFace:
      return { activeFace: attrValue };
    case CardAttribute.AttrDamage:
      return { damage: parseDamage(attrValue) };
    case CardAttribute.AttrPhasedOut:
      return { phasedOut: attrValue === '1' };
    case CardAttribute.AttrSummoningSick:
      return { summoningSick: attrValue === '1' };
    case CardAttribute.AttrHasHaste:
      return { hasHaste: attrValue === '1' };
    case CardAttribute.AttrExiledBy: {
      const msg = data as Event_SetCardAttr;
      const hasTyped = isFieldSet(msg, field.exiledByPlayerId)
        || isFieldSet(msg, field.exiledByCardId)
        || isFieldSet(msg, field.exiledUntilLeaves);
      if (!hasTyped) {
        return parseExiledBy(attrValue);
      }
      return {
        exiledByPlayerId: isFieldSet(msg, field.exiledByPlayerId)
          ? data.exiledByPlayerId ?? -1
          : -1,
        exiledByCardId: isFieldSet(msg, field.exiledByCardId)
          ? data.exiledByCardId ?? -1
          : -1,
        exiledUntilLeaves: isFieldSet(msg, field.exiledUntilLeaves)
          && Boolean(data.exiledUntilLeaves),
      };
    }
    default:
      return undefined;
  }
}

export function mergeCardCounter(
  counterList: ServerInfo_CardCounter[],
  counterId: number,
  counterValue: number,
  counterType?: string,
): ServerInfo_CardCounter[] {
  if (counterValue <= 0) {
    return counterList.filter(c => c.id !== counterId);
  }
  // A named counter's type rides on the event; keep the stored one when the event leaves it empty.
  const typeField = counterType ? { counterType } : {};
  const idx = counterList.findIndex(c => c.id === counterId);
  if (idx < 0) {
    return [...counterList, create(ServerInfo_CardCounterSchema, { id: counterId, value: counterValue, ...typeField })];
  }
  return counterList.map((c, i) => (i === idx ? cloneWith(ServerInfo_CardCounterSchema, c, { value: counterValue, ...typeField }) : c));
}

// Unattach is an Event_AttachCard with an empty targetZone (proto3 can't tell the
// unset numerics from player 0 / card 0), written as the explicit -1 / '' / -1
// sentinels `isAttachedChild` checks for.
// See .github/instructions/datatrice-game.instructions.md#servatrice-game-event-quirks.
export function cardAttachFields(data: Event_AttachCard): Pick<ServerInfo_Card, 'attachPlayerId' | 'attachZone' | 'attachCardId'> {
  const { targetPlayerId, targetZone, targetCardId } = data;
  return targetZone
    ? { attachPlayerId: targetPlayerId, attachZone: targetZone, attachCardId: targetCardId }
    : { attachPlayerId: -1, attachZone: '', attachCardId: -1 };
}

export function buildTokenCard(data: Event_CreateToken): ServerInfo_Card {
  const {
    cardId, cardName, x, y, faceDown, color, pt, annotation, destroyOnZoneChange, cardProviderId,
    abilityToken, abilitySourceId, abilityIndex, tokenScript, types,
  } = data;
  const { field } = Event_CreateTokenSchema;
  const offerCount = isFieldSet(data, field.offerCount)
    ? { offerCount: data.offerCount }
    : offerCountFields(annotation);
  const ownerPlayerId = isFieldSet(data, field.ownerPlayerId)
    ? { ownerPlayerId: data.ownerPlayerId }
    : undefined;
  return create(ServerInfo_CardSchema, {
    id: cardId, name: cardName, x, y, faceDown,
    tapped: false, attacking: false, color, pt, annotation, destroyOnZoneChange,
    doesntUntap: false, damage: 0, counterList: [], ...offerCount, ...ownerPlayerId,
    attachPlayerId: -1, attachZone: '', attachCardId: -1, providerId: cardProviderId,
    ...(abilityToken ? { abilityToken, abilitySourceId, abilityIndex } : {}),
    // The server never sets these for a face-down token; drop them here too so none is ever kept.
    ...(!faceDown && tokenScript ? { tokenScript } : {}),
    ...(!faceDown && types ? { types } : {}),
  });
}

const OWNER_ANNOTATION_RE = /(?:^|[;\n])\s*Owner:\s*([^;\n]+)/i;

/**
 * Parse a legacy Cockatrice/Servatrice `"Owner: <name>"` annotation into the
 * matching player id, if any. Used as a fallback seed on full-state sync or
 * legacy annotation events; once recorded in `zone.cardOwners`, ownership is
 * tracked expressly and is immune to annotation changes or clears.
 */
export function parseOwnerAnnotation(
  annotation: string | undefined,
  players: Readonly<Record<number, Enriched.PlayerEntry>>,
): number | undefined {
  if (!annotation) {
    return undefined;
  }
  const match = OWNER_ANNOTATION_RE.exec(annotation);
  if (!match) {
    return undefined;
  }
  const target = match[1].trim().toLowerCase();
  if (!target) {
    return undefined;
  }
  for (const [idStr, player] of Object.entries(players)) {
    const name = player?.properties.userInfo?.name?.trim().toLowerCase();
    if (name && name === target) {
      return Number(idStr);
    }
  }
  return undefined;
}

export function setZoneCardOwner(
  zone: Enriched.ZoneEntry,
  zonePlayerId: number,
  cardId: number,
  ownerPlayerId: number | undefined,
): void {
  if (ownerPlayerId != null && ownerPlayerId !== zonePlayerId) {
    if (!zone.cardOwners) {
      zone.cardOwners = {};
    }
    zone.cardOwners[cardId] = ownerPlayerId;
  } else if (zone.cardOwners && cardId in zone.cardOwners) {
    delete zone.cardOwners[cardId];
    if (Object.keys(zone.cardOwners).length === 0) {
      delete zone.cardOwners;
    }
  }
}

export function clearZoneCardOwner(zone: Enriched.ZoneEntry, cardId: number): void {
  if (zone.cardOwners && cardId in zone.cardOwners) {
    delete zone.cardOwners[cardId];
    if (Object.keys(zone.cardOwners).length === 0) {
      delete zone.cardOwners;
    }
  }
}

// A gameStateChanged resync rebuilds every player from the wire, which omits two
// things the client already holds: `userInfo` (Servatrice resyncs with
// withUserInfo=false, server_game.cpp:280) and any open "View library" snapshot
// (`revealedCards` is local-only). Copies both from `previous` into the freshly
// normalized `next` (its entries and zones are fresh from normalizePlayers; its protobufs are the event's, so
// they are cloned, never written), so names, open zone views, and explicit card owners survive a mid-game resync.
// See .github/instructions/datatrice-game.instructions.md#servatrice-game-event-quirks.
export function carryForwardResyncState(
  previous: { [playerId: number]: Enriched.PlayerEntry },
  next: { [playerId: number]: Enriched.PlayerEntry },
): void {
  for (const idStr of Object.keys(next)) {
    const id = Number(idStr);
    const prevPlayer = previous[id];
    const prevUserInfo = prevPlayer?.properties.userInfo;
    if (prevUserInfo && !next[id].properties.userInfo) {
      // A clone: `properties` is the event's own message, which the action payload still holds.
      next[id].properties = cloneWith(ServerInfo_PlayerPropertiesSchema, next[id].properties, { userInfo: prevUserInfo });
    }
    if (prevPlayer) {
      for (const zoneName of Object.keys(next[id].zones)) {
        const prevZone = prevPlayer.zones[zoneName];
        const nextZone = next[id].zones[zoneName];
        const prevRevealed = prevZone?.revealedCards;
        if (prevRevealed) {
          nextZone.revealedCards = prevRevealed;
        }
        if (prevZone?.cardOwners) {
          for (const [cardIdStr, ownerId] of Object.entries(prevZone.cardOwners)) {
            const cardId = Number(cardIdStr);
            if (nextZone.byId[cardId]) {
              setZoneCardOwner(nextZone, id, cardId, ownerId);
            }
          }
        }
      }
    }
  }
  // Seed explicit owners from typed owner_player_id (falling back to legacy "Owner: <name>" when unset).
  for (const idStr of Object.keys(next)) {
    const zonePlayerId = Number(idStr);
    for (const zone of Object.values(next[zonePlayerId].zones)) {
      for (const [cardIdStr, card] of Object.entries(zone.byId)) {
        const cardId = Number(cardIdStr);
        if (zone.cardOwners?.[cardId] !== undefined) {
          continue;
        }
        const ownerId = isFieldSet(card, ServerInfo_CardSchema.field.ownerPlayerId)
          ? (card.ownerPlayerId >= 0 ? card.ownerPlayerId : undefined)
          : parseOwnerAnnotation(card.annotation, next);
        if (ownerId != null && ownerId !== zonePlayerId) {
          setZoneCardOwner(zone, zonePlayerId, cardId, ownerId);
        }
      }
    }
  }
}

/** Key identifying an open resolve refusal across players (card ids are only unique per player). */
export function resolveRefusalKey(playerId: number, cardId: number): string {
  return `${playerId}:${cardId}`;
}

/**
 * True when `Event_GameStateChanged` should be treated as a full state for clearing absent fields:
 * honors explicit `is_full_state` when set, otherwise falls back to `player_list` being present for
 * pre-#4876 replays and older servers.
 */
export function isFullStateEvent(data: Event_GameStateChanged): boolean {
  if (isFieldSet(data, Event_GameStateChangedSchema.field.isFullState)) {
    return data.isFullState;
  }
  return data.playerList.length > 0;
}

/**
 * True only when `Event_GameStateChanged` explicitly marks `is_full_state = true`.
 * Only those snapshots carry typed NoticeState fields (44-49); pre-#4876 replays and older servers do not.
 */
export function hasNoticeStateSnapshot(data: Event_GameStateChanged): boolean {
  return isFieldSet(data, Event_GameStateChangedSchema.field.isFullState) && data.isFullState;
}

const LETHAL_ALERT_REASONS: Record<LethalAlert_Reason, Enriched.LethalReason> = {
  [LethalAlert_Reason.LIFE]: 'life',
  [LethalAlert_Reason.POISON]: 'poison',
  [LethalAlert_Reason.COMMANDER_DAMAGE]: 'commanderDamage',
  [LethalAlert_Reason.EMPTY_LIBRARY]: 'emptyLibrary',
};

export interface NoticeStateSnapshot {
  lethalAlerts?: Enriched.LethalAlert[];
  gameEndEffects?: Enriched.GameEndEffect[];
  partialReminder?: Enriched.PartialResolveReminder;
  resolveRefusals?: { [key: string]: Enriched.ResolveRefusal };
  commanderReturns?: Enriched.CommanderReturnOffer[];
  sagaSacrifices?: Enriched.SagaSacrificeOffer[];
}

/** Converts typed NoticeState snapshot fields (44-49) on a full `Event_GameStateChanged` into store state. */
export function noticeStateSnapshotFrom(data: Event_GameStateChanged, timeReceived: number): NoticeStateSnapshot {
  const snapshot: NoticeStateSnapshot = {};
  if (data.lethalAlerts.length > 0) {
    snapshot.lethalAlerts = data.lethalAlerts.map((alert) => {
      const reason = LETHAL_ALERT_REASONS[alert.reason] ?? 'life';
      return { id: `${alert.playerId}:${reason}`, playerId: alert.playerId, reason, timeReceived };
    });
  }
  if (data.gameEndEffects.length > 0) {
    snapshot.gameEndEffects = data.gameEndEffects.map((effect) => ({
      id: `${effect.playerId}:${effect.cardName}`,
      playerId: effect.playerId,
      cardName: effect.cardName,
      outcome: effect.wins ? 'wins' : 'loses',
      timeReceived,
    }));
  }
  const warning = data.partialReminder?.warning?.trim() ?? '';
  if (data.partialReminder && warning) {
    snapshot.partialReminder = {
      cardName: data.partialReminder.cardName,
      playerId: data.partialReminder.playerId,
      warning,
    };
  }
  if (data.resolveRefusals.length > 0) {
    const refusals: { [key: string]: Enriched.ResolveRefusal } = {};
    for (const refusal of data.resolveRefusals) {
      if (refusal.cardId >= 0 && refusal.playerId >= 0) {
        refusals[resolveRefusalKey(refusal.playerId, refusal.cardId)] = {
          playerId: refusal.playerId,
          cardName: refusal.cardName,
          reason: refusal.reason,
        };
      }
    }
    if (Object.keys(refusals).length > 0) {
      snapshot.resolveRefusals = refusals;
    }
  }
  if (data.commanderReturns.length > 0) {
    snapshot.commanderReturns = data.commanderReturns.map((offer) => ({
      zoneName: offer.zoneName,
      cardId: offer.cardId,
      position: isFieldSet(offer, CommanderReturnOfferSchema.field.position) ? offer.position : -1,
      cardName: offer.cardName,
    }));
  }
  if (data.sagaSacrifices.length > 0) {
    snapshot.sagaSacrifices = data.sagaSacrifices.map((offer) => ({
      cardId: offer.cardId,
      cardName: offer.cardName,
      chapters: offer.chapters,
    }));
  }
  return snapshot;
}

export interface GameInfoUpdate {
  gameStarted?: boolean;
  activePlayerId?: number;
  activePhase?: number;
  secondsElapsed?: number;
  reversed?: boolean;
  /** TURN-NUMBER: turns the game has had, the current one included; 0 before the first. */
  turnNumber?: number;
  lastResolve?: Enriched.LastResolvedSpell | null;
  /** null = the server reports no combat (a full-state sync without combat). */
  combat?: ServerInfo_Combat | null;
  /** The lasting effects in force, one line each; [] = none (a full-state sync without effect_statics). */
  effects?: string[];
  /** Typed entries matching `effects` index for index (Event_GameStateChanged.effect_static_details). */
  effectStaticDetails?: EffectStaticInfo[];
  /** null = the server reports no pending prompt (a full-state sync without pending_prompt). */
  pendingPrompt?: ServerInfo_Prompt | null;
  /** The local player's phase stops bitmask; 0 = the server reports none (a full-state sync without phase_stops). */
  phaseStops?: number;
  /** EXTRA-TURNS: players of the extra turns still to come, next first; [] = none (every rules-state sync reports it). */
  extraTurnPlayers?: number[];
  /** EXTRA-TURNS: one entry per turn a player will skip; [] = none. */
  skipTurnPlayers?: number[];
  /** EXTRA-PHASES: additional queued startPhase numbers for the current turn; [] = none. */
  extraPhases?: number[];
  /** null = a full-state sync without a Commander Party snapshot. */
  commanderParty?: ServerInfo_CommanderParty | null;
  /** The game-wide stack order, bottom to top; [] = none (a full-state sync carries it whenever there is a stack). */
  stackOrder?: Enriched.StackOrderRef[];
  /** The undoable resolve history, oldest first; [] = none (every full-state sync reports it). */
  resolveHistory?: Enriched.ResolveHistoryEntry[];
}

export function gameInfoUpdateFrom(data: Event_GameStateChanged): GameInfoUpdate | null {
  const { field } = Event_GameStateChangedSchema;
  const isFullState = isFullStateEvent(data);
  const update: GameInfoUpdate = {};
  if (isFieldSet(data, field.gameStarted)) {
    update.gameStarted = data.gameStarted;
  }
  if (isFieldSet(data, field.activePlayerId)) {
    update.activePlayerId = data.activePlayerId;
  }
  if (isFieldSet(data, field.activePhase)) {
    update.activePhase = data.activePhase;
  }
  if (isFieldSet(data, field.secondsElapsed)) {
    update.secondsElapsed = data.secondsElapsed;
  }
  if (isFieldSet(data, field.turnOrderReversed)) {
    update.reversed = data.turnOrderReversed;
  }
  if (isFieldSet(data, field.turnNumber)) {
    update.turnNumber = data.turnNumber;
  }
  if (isFieldSet(data, field.lastResolveCardName) && data.lastResolveCardName) {
    update.lastResolve = {
      cardName: data.lastResolveCardName,
      playerId: data.lastResolvePlayerId,
    };
  } else if (isFullState) {
    update.lastResolve = null;
  }
  if (isFieldSet(data, field.combat) && data.combat) {
    update.combat = isCombatEmpty(data.combat) ? null : data.combat;
  } else if (isFullState) {
    // On a full snapshot, absent combat means there is none.
    update.combat = null;
  }
  if (data.effectStatics?.length > 0) {
    update.effects = [...data.effectStatics];
    update.effectStaticDetails = data.effectStaticDetails?.length > 0
      ? [...data.effectStaticDetails]
      : [];
  } else if (isFullState) {
    // On a full snapshot, absent effect_statics means none are in force.
    update.effects = [];
    update.effectStaticDetails = [];
  }
  if (isFieldSet(data, field.pendingPrompt) && data.pendingPrompt) {
    update.pendingPrompt = data.pendingPrompt;
  } else if (isFullState) {
    // On a full snapshot, absent pending_prompt means none is pending.
    update.pendingPrompt = null;
  }
  if (isFieldSet(data, field.phaseStops)) {
    update.phaseStops = data.phaseStops;
  } else if (isFullState) {
    // On a full snapshot, absent phase_stops means the recipient has none.
    update.phaseStops = 0;
  }
  // Full snapshots always include turn/phase queues; the server's extraPhasesDirty partial event also
  // carries turn_order_reversed alongside all three queues (autotrice#4953 sets is_full_state = false explicitly).
  const queueSync = isFullState || isFieldSet(data, field.turnOrderReversed);
  if (data.extraTurnPlayers?.length > 0 || queueSync) {
    update.extraTurnPlayers = [...(data.extraTurnPlayers ?? [])];
  }
  if (data.skipTurnPlayers?.length > 0 || queueSync) {
    update.skipTurnPlayers = [...(data.skipTurnPlayers ?? [])];
  }
  if (data.extraPhases?.length > 0 || queueSync) {
    update.extraPhases = [...(data.extraPhases ?? [])];
  }
  if (data.resolveHistory?.length > 0 || isFullState) {
    // On a full snapshot, absent resolve_history means the history is empty.
    update.resolveHistory = resolveHistoryFrom(data.resolveHistory ?? []);
  }
  if (isFieldSet(data, field.commanderParty) && data.commanderParty) {
    update.commanderParty = data.commanderParty;
  } else if (isFullState) {
    // On a full snapshot, absent commander_party means the game has none.
    update.commanderParty = null;
  }
  if (data.stackOrder?.length > 0) {
    update.stackOrder = stackOrderFrom(data.stackOrder);
  } else if (isFullState) {
    update.stackOrder = [];
  }
  return Object.keys(update).length > 0 ? update : null;
}

const RESOLVE_HISTORY_KINDS: Record<ServerInfo_ResolveHistoryEntry_Kind, Enriched.ResolveHistoryEntry['kind']> = {
  [ServerInfo_ResolveHistoryEntry_Kind.SPELL]: 'spell',
  [ServerInfo_ResolveHistoryEntry_Kind.COMBAT_DAMAGE]: 'combatDamage',
  [ServerInfo_ResolveHistoryEntry_Kind.STATE_BASED]: 'stateBased',
  [ServerInfo_ResolveHistoryEntry_Kind.ACTION]: 'action',
  [ServerInfo_ResolveHistoryEntry_Kind.STEP]: 'step',
};

/** Plain copies of the server's resolve-history entries, order kept (oldest first). */
export function resolveHistoryFrom(entries: readonly ServerInfo_ResolveHistoryEntry[]): Enriched.ResolveHistoryEntry[] {
  return entries.map((entry) => ({
    id: entry.id,
    label: entry.label,
    kind: RESOLVE_HISTORY_KINDS[entry.kind] ?? 'spell',
    controllerPlayerId: entry.controllerPlayerId,
    ...(entry.resolvedByPlayerId >= 0 ? { resolvedByPlayerId: entry.resolvedByPlayerId } : {}),
    turn: entry.turn,
    phase: entry.phase,
    activePlayerId: entry.activePlayerId,
    groupId: entry.groupId,
    groupSize: entry.groupSize,
    isStep: entry.isStep || entry.kind === ServerInfo_ResolveHistoryEntry_Kind.STEP,
    cardName: entry.cardName || undefined,
    cardProviderId: entry.cardProviderId || undefined,
  }));
}

/** The server sends an empty combat with nothing confirmed to say "no combat". */
export function isCombatEmpty(combat: ServerInfo_Combat): boolean {
  return combat.attack.length === 0
    && !combat.attackersConfirmed
    && !combat.blockersConfirmed
    && combat.blockersConfirmedPlayerId.length === 0
    && !combat.damageStep
    && combat.issue.length === 0;
}

/**
 * Runs an existing case reducer as one step of a larger event on the same draft, so the event
 * changes state once and subscribers are notified once (web#852).
 */
export function stepRunner(state: GamesState, type: string) {
  return <P>(reducer: CaseReducer<GamesState, PayloadAction<P>>, payload: P) => reducer(state, { type, payload });
}
