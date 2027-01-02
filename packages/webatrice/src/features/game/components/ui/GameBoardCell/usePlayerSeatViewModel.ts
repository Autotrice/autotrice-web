import type { FoilFinish } from '@app/types';
import { isFoilFinish } from '@app/utils';
import { useMemo } from 'react';
import { lruMemoize } from '@reduxjs/toolkit';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';

import { isFieldSet } from '@bufbuild/protobuf';
import { games, type PlayerEntry } from '@autotrice/data';
import { ZoneName, isBuiltinZone } from '@autotrice/sockatrice';
import { ServerInfo_CardSchema, type ServerInfo_Card } from '@autotrice/sockatrice/generated';
import { parseCod } from '@app/services';
import { useAppSelector } from '@app/store';

import type { BoardCell } from '../../../hooks/useGameBoardLayout';
import { avatarSrc } from '../../../utils/avatarSrc';
import { quickUndoTarget } from '../../UndoHistory/quickUndoTarget';
import { useGameId } from '../GameIdContext';
import { useCreatureGate } from './creatureGate';
import { COMMANDER_TAX_PREFIX, MANA_SYMBOL_BY_WIRE, isLifeCounter } from '../../../utils/wireMana';
import { isHiddenZone } from '../../../utils/zones';
import type {
  BattlefieldCardViewModel,
  CommanderCounterKind,
  CommanderCounterViewModel,
  HandPlacement,
  ManaSymbol,
  OpponentBoardCardRef,
  PlayerBoardModel,
  PlayerCardViewModel,
  PlayerCounterViewModel,
  PlayerNamedCounterViewModel,
  SeatDeckCard,
} from '../PlayerBoard/playerBoard.types';

const EMPTY_CARDS: PlayerCardViewModel[] = [];
const EMPTY_BATTLEFIELD_CARDS: BattlefieldCardViewModel[] = [];
const EMPTY_OPPONENT_CARDS: OpponentBoardCardRef[] = [];
const EMPTY_DECK: SeatDeckCard[] = [];

type ZoneCards = {
  order: number[];
  byId: Record<number, ServerInfo_Card>;
  cardOwners?: Record<number, number>;
};
type ForeignCard = { id: number; card: ServerInfo_Card; ownerPlayerId: number; originalOwnerName?: string };

/** DECK-FOIL: a face-up card's foil finish, as a view-model field (nothing for non-foil or face-down cards). */
function foilOf(card: { foil?: string; faceDown?: boolean } | undefined): { foil?: FoilFinish } {
  return card && !card.faceDown && isFoilFinish(card.foil) ? { foil: card.foil } : {};
}

export function stripDuplicateOwnerAnnotation(
  annotation: string | undefined,
  originalOwnerName: string | undefined,
): string | undefined {
  if (!annotation) {
    return undefined;
  }
  if (!originalOwnerName) {
    return annotation;
  }
  const target = `owner: ${originalOwnerName.trim().toLowerCase()}`;
  const remaining = annotation
    .split(';')
    .map((part) => part.trim())
    .filter((part) => part.length > 0 && part.toLowerCase() !== target);
  return remaining.length > 0 ? remaining.join('; ') : undefined;
}

function resolveZoneOwnerName(
  zone: ZoneCards | undefined,
  cardId: number,
  zonePlayerId: number,
  playerNamesById?: ReadonlyMap<number, string>,
): string | undefined {
  const ownerId = zone?.cardOwners?.[cardId];
  if (ownerId == null || ownerId === zonePlayerId) {
    return undefined;
  }
  return playerNamesById?.get(ownerId) ?? `Player ${ownerId}`;
}

function opponentBattlefieldCardsOf(
  playerId: number,
  allPlayers: Record<number, PlayerEntry> | undefined,
): OpponentBoardCardRef[] {
  const cards: OpponentBoardCardRef[] = [];
  for (const [ownerIdStr, otherPlayer] of Object.entries(allPlayers ?? {})) {
    const ownerPlayerId = Number(ownerIdStr);
    const table = otherPlayer.zones[ZoneName.TABLE];
    if (ownerPlayerId === playerId || !table) {
      continue;
    }
    for (const id of table.order) {
      const card = table.byId[id];
      if (card?.name) {
        cards.push({
          id: String(id),
          name: card.name,
          ownerPlayerId,
          activeFace: card.activeFace && !card.faceDown ? card.activeFace : undefined,
          annotation: card.annotation || undefined,
          faceDown: card.faceDown || undefined,
        });
      }
    }
  }
  return cards;
}

function createOpponentBattlefieldCardsSelector(playerId: number) {
  let lastOwnerIds: number[] | undefined;
  let lastTables: (ZoneCards | undefined)[] | undefined;
  let lastResult: OpponentBoardCardRef[] = EMPTY_OPPONENT_CARDS;
  const memoized = lruMemoize(
    (players: Record<number, PlayerEntry> | undefined) => opponentBattlefieldCardsOf(playerId, players),
    {
      resultEqualityCheck: (a, b) => a.length === b.length
        && a.every((entry, i) =>
          entry.id === b[i].id
          && entry.ownerPlayerId === b[i].ownerPlayerId
          && entry.name === b[i].name
          && entry.activeFace === b[i].activeFace
          && entry.annotation === b[i].annotation
          && entry.faceDown === b[i].faceDown),
    },
  );
  return (players: Record<number, PlayerEntry> | undefined): readonly OpponentBoardCardRef[] => {
    const ownerIds: number[] = [];
    const tables: (ZoneCards | undefined)[] = [];
    for (const [ownerIdStr, otherPlayer] of Object.entries(players ?? {})) {
      const ownerPlayerId = Number(ownerIdStr);
      if (ownerPlayerId === playerId) {
        continue;
      }
      ownerIds.push(ownerPlayerId);
      tables.push(otherPlayer.zones[ZoneName.TABLE]);
    }
    if (
      lastOwnerIds
      && lastTables
      && ownerIds.length === lastOwnerIds.length
      && ownerIds.every((id, i) => id === lastOwnerIds![i] && tables[i] === lastTables![i])
    ) {
      return lastResult;
    }
    lastOwnerIds = ownerIds;
    lastTables = tables;
    lastResult = memoized(players);
    return lastResult;
  };
}

function foreignCardsOf(
  playerId: number,
  allPlayers: Record<number, PlayerEntry> | undefined,
  playerNamesById?: ReadonlyMap<number, string>,
): ForeignCard[] {
  const cards: ForeignCard[] = [];
  for (const [ownerIdStr, otherPlayer] of Object.entries(allPlayers ?? {})) {
    const ownerPlayerId = Number(ownerIdStr);
    const table = otherPlayer.zones[ZoneName.TABLE];
    if (ownerPlayerId === playerId || !table) {
      continue;
    }
    for (const id of table.order) {
      const card = table.byId[id];
      if (card && card.attachCardId >= 0 && card.attachZone === ZoneName.TABLE && card.attachPlayerId === playerId) {
        const originalOwnerName = resolveZoneOwnerName(table, id, ownerPlayerId, playerNamesById);
        cards.push({ id, card, ownerPlayerId, ...(originalOwnerName ? { originalOwnerName } : {}) });
      }
    }
  }
  return cards;
}

/** Prefers server-supplied `annotation_text` (already stripped of "Owner:" and " xN"); falls back to stripping legacy annotations. */
export function annotationTextOf(
  card: ServerInfo_Card | undefined,
  originalOwnerName: string | undefined,
): string | undefined {
  if (!card) {
    return undefined;
  }
  if (isFieldSet(card, ServerInfo_CardSchema.field.annotationText)) {
    return card.annotationText || undefined;
  }
  return stripDuplicateOwnerAnnotation(card.annotation || undefined, originalOwnerName);
}

export function zoneToSeatCards(
  zone: ZoneCards | undefined,
  zonePlayerId?: number,
  playerNamesById?: ReadonlyMap<number, string>,
): PlayerCardViewModel[] {
  if (!zone) {
    return EMPTY_CARDS;
  }
  return zone.order.map((id) => {
    const card = zone.byId[id];
    const originalOwnerName = zonePlayerId != null
      ? resolveZoneOwnerName(zone, id, zonePlayerId, playerNamesById)
      : undefined;
    return {
      id: String(id),
      name: card?.name ?? '',
      scryfallId: card?.providerId ?? '',
      ...foilOf(card),
      annotation: annotationTextOf(card, originalOwnerName),
      ...(card?.counterList?.length ? { counters: card.counterList } : {}),
      ...(card?.faceDown ? { faceDown: true } : {}),
      ...(card?.activeFace && !card.faceDown ? { activeFace: card.activeFace } : {}),
      ...(originalOwnerName ? { originalOwnerName } : {}),
      ...(card?.destroyOnZoneChange ? { destroyOnZoneChange: true } : {}),
      ...(card?.abilityToken
        ? { abilityToken: true, ...(card.abilitySourceId != null ? { abilitySourceId: card.abilitySourceId } : {}) }
        : {}),
    };
  });
}

export function seatDisplayName(t: TFunction, realName: string | undefined, isLocal: boolean, playerId: number): string {
  return realName ?? (isLocal ? t('PlayerBoard.you') : t('GameLog.player.number', { id: playerId }));
}

export function revealedCardsToSeatCards(
  cards: readonly { id: number; name: string; providerId: string; foil?: string }[] | undefined,
): PlayerCardViewModel[] {
  if (!cards || cards.length === 0) {
    return EMPTY_CARDS;
  }
  return cards.map((c, idx) => ({
    id: String(c.id ?? idx),
    name: c.name ?? '',
    scryfallId: c.providerId ?? '',
    ...foilOf(c),
  }));
}

/** Trimmed, case-insensitively de-duplicated copy of a card's server-granted keywords (first spelling wins). */
function grantedKeywordsOf(card: ServerInfo_Card | undefined): string[] | undefined {
  if (!card || card.faceDown || card.grantedKeywords.length === 0) {
    return undefined;
  }
  const seen = new Set<string>();
  const keywords: string[] = [];
  for (const raw of card.grantedKeywords) {
    const keyword = raw.trim();
    const key = keyword.toLowerCase();
    if (!keyword || seen.has(key)) {
      continue;
    }
    seen.add(key);
    keywords.push(keyword);
  }
  return keywords.length > 0 ? keywords : undefined;
}

export function projectBattlefieldCard(
  id: number,
  card: ServerInfo_Card | undefined,
  ownerPlayerId: number,
  originalOwnerName?: string,
): BattlefieldCardViewModel {
  const wireX = Math.max(0, card?.x ?? 0);
  const attachCardId = card?.attachCardId ?? -1;
  const attachPlayerId = card?.attachPlayerId ?? -1;
  return {
    id: String(id),
    ownerPlayerId,
    name: card?.name ?? '',
    scryfallId: card?.providerId ?? '',
    ...foilOf(card),
    slot: {
      row: Math.max(0, card?.y ?? 0),
      col: Math.floor(wireX / 3),
    },
    subSlot: wireX % 3,
    tapped: card?.tapped ?? false,
    faceDown: card?.faceDown ?? false,
    pt: card?.pt || undefined,
    damage: card?.damage || undefined,
    doesntUntap: card?.doesntUntap ?? false,
    phasedOut: card?.phasedOut ?? false,
    color: card?.color || undefined,
    ...(card?.tokenScript && !card.faceDown ? { tokenScript: card.tokenScript, ...(card.types ? { types: card.types } : {}) } : {}),
    ...(card?.activeFace && !card.faceDown ? { activeFace: card.activeFace } : {}),
    annotation: annotationTextOf(card, originalOwnerName),
    ...(originalOwnerName ? { originalOwnerName } : {}),
    attachTargetCardId: attachCardId >= 0 ? attachCardId : undefined,
    attachTargetPlayerId: attachCardId >= 0 ? attachPlayerId : undefined,
    counters: card?.counterList,
    eotBuffs: card?.eotBuffs || undefined,
    serverMana: card?.mana,
    grantedKeywords: grantedKeywordsOf(card),
    goadedBy: card && !card.faceDown && card.goadedBy.length > 0 ? [...card.goadedBy] : undefined,
    mustAttack: card && !card.faceDown && card.mustAttack ? true : undefined,
    copyOf: card?.copyOf || undefined,
    chosen: card && !card.faceDown && card.chosen ? card.chosen : undefined,
    summoningSick: card?.summoningSick && !card.hasHaste ? true : undefined,
    suspected: card?.suspected ? true : undefined,
    exerted: card && !card.faceDown && card.exerted ? true : undefined,
    prepared: card?.prepared ? true : undefined,
    unlockedDoors: card && !card.faceDown && card.unlockedDoors.length > 0 ? [...card.unlockedDoors] : undefined,
    freeX: card && card.freeX >= 0 && card.freeY >= 0 ? card.freeX : undefined,
    freeY: card && card.freeX >= 0 && card.freeY >= 0 ? card.freeY : undefined,
    ...(card?.destroyOnZoneChange ? { destroyOnZoneChange: true } : {}),
  };
}

export function projectBattlefield(
  playerId: number,
  tableZone: ZoneCards | undefined,
  foreignCards: readonly ForeignCard[],
  playerNamesById?: ReadonlyMap<number, string>,
): BattlefieldCardViewModel[] {
  const own = tableZone
    ? tableZone.order.reduce<BattlefieldCardViewModel[]>((acc, id) => {
      const c = tableZone.byId[id];
      const attachCardId = c?.attachCardId ?? -1;
      const attachPlayerId = c?.attachPlayerId ?? -1;
      const attachZone = c?.attachZone ?? '';
      const attachedElsewhere =
        attachCardId >= 0
        && attachZone === ZoneName.TABLE
        && attachPlayerId !== playerId;
      if (!attachedElsewhere) {
        const originalOwnerName = resolveZoneOwnerName(tableZone, id, playerId, playerNamesById);
        acc.push(projectBattlefieldCard(id, c, playerId, originalOwnerName));
      }
      return acc;
    }, [])
    : EMPTY_BATTLEFIELD_CARDS;

  const foreignChildren = foreignCards.map(({ id, card, ownerPlayerId, originalOwnerName }) =>
    projectBattlefieldCard(id, card, ownerPlayerId, originalOwnerName));
  return foreignChildren.length === 0 ? own : own.concat(foreignChildren);
}

// Counters Servatrice creates in Commander-rules games: poison on every player, plus a
// commander-tax counter per commander and a commander-damage counter per opposing commander.
const COMMANDER_POISON_NAME = 'poison';
const COMMANDER_DAMAGE_PREFIX = 'Cmdr dmg: ';

const COMMANDER_COUNTER_RANK: Record<CommanderCounterKind, number> = {
  poison: 0,
  tax: 1,
  damage: 2,
};

export function classifyCommanderCounter(
  counter: { id: number; name: string; count: number },
): CommanderCounterViewModel | null {
  if (counter.name === COMMANDER_POISON_NAME) {
    return { id: counter.id, kind: 'poison', name: counter.name, count: counter.count };
  }
  if (counter.name.startsWith(COMMANDER_TAX_PREFIX)) {
    return {
      id: counter.id,
      kind: 'tax',
      name: counter.name,
      target: counter.name.slice(COMMANDER_TAX_PREFIX.length),
      count: counter.count,
    };
  }
  if (counter.name.startsWith(COMMANDER_DAMAGE_PREFIX)) {
    return {
      id: counter.id,
      kind: 'damage',
      name: counter.name,
      target: counter.name.slice(COMMANDER_DAMAGE_PREFIX.length),
      count: counter.count,
    };
  }
  return null;
}

export function isCommanderCounter(name: string): boolean {
  return name === COMMANDER_POISON_NAME
    || name.startsWith(COMMANDER_TAX_PREFIX)
    || name.startsWith(COMMANDER_DAMAGE_PREFIX);
}

function projectCounters(
  countersMap: Record<number, { id: number; name: string; count: number }> | undefined,
): PlayerCounterViewModel {
  if (!countersMap) {
    return { life: undefined, mana: undefined };
  }
  const counters = Object.values(countersMap);
  const life = counters.find(isLifeCounter);
  const mana: Partial<Record<ManaSymbol, { id: number; count: number }>> = {};
  const commander: CommanderCounterViewModel[] = [];
  const named: PlayerNamedCounterViewModel[] = [];
  for (const c of counters) {
    const name = c.name.trim();
    const symbol = MANA_SYMBOL_BY_WIRE[name.toLowerCase()];
    if (symbol) {
      mana[symbol] = { id: c.id, count: c.count };
      continue;
    }
    const cmd = classifyCommanderCounter(c);
    if (cmd) {
      commander.push(cmd);
      continue;
    }
    if (name && c.count !== 0 && !isLifeCounter(c)) {
      named.push({ id: c.id, name, count: c.count });
    }
  }
  commander.sort((a, b) =>
    COMMANDER_COUNTER_RANK[a.kind] - COMMANDER_COUNTER_RANK[b.kind]
    || a.name.localeCompare(b.name),
  );
  named.sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()) || a.id - b.id);
  return {
    life: life ? { id: life.id, value: life.count } : undefined,
    mana,
    ...(commander.length > 0 ? { commander } : {}),
    ...(named.length > 0 ? { named } : {}),
  };
}

export function deckListToSeatDeck(deckList: string | undefined): readonly SeatDeckCard[] {
  if (!deckList) {
    return EMPTY_DECK;
  }
  try {
    return parseCod(deckList).cards.map((c) => ({
      name: c.name,
      scryfallId: c.scryfallId ?? '',
      sideboard: c.category === 'sideboard',
      commander: c.isCommander === true,
    }));
  } catch {
    return EMPTY_DECK;
  }
}

export function handPlacementOf(cell: Pick<BoardCell, 'isLocal' | 'showHand'>): HandPlacement {
  if (cell.showHand) {
    return 'inline';
  }
  return cell.isLocal ? 'tray' : 'hidden';
}

export function usePlayerSeatViewModel(cell: BoardCell, totalPlayers: number): PlayerBoardModel {
  const { t } = useTranslation();
  const gameId = useGameId();
  const { playerId, isLocal, mirrored, canAct } = cell;
  const handPlacement = handPlacementOf(cell);

  const player = useAppSelector((state) =>
    gameId != null ? games.Selectors.getPlayer(state, gameId, playerId) : undefined,
  );
  const countersMap = useAppSelector((state) =>
    gameId != null ? games.Selectors.getCounters(state, gameId, playerId) : undefined,
  );
  const activePlayerId = useAppSelector((state) =>
    gameId != null ? games.Selectors.getActivePlayerId(state, gameId) : undefined,
  );
  const activePhase = useAppSelector((state) =>
    gameId != null ? games.Selectors.getGame(state, gameId)?.activePhase : undefined,
  );
  const commanderRules = useAppSelector((state) =>
    gameId != null ? games.Selectors.getGame(state, gameId)?.info.commanderRules ?? false : false,
  );
  const automateCardEffects = useAppSelector((state) =>
    gameId != null ? games.Selectors.getGame(state, gameId)?.info.automateCardEffects ?? false : false,
  );
  const isJudge = useAppSelector((state) =>
    gameId != null ? games.Selectors.getJudge(state, gameId) : false,
  );
  const localPlayerId = useAppSelector((state) =>
    gameId != null ? games.Selectors.getLocalPlayerId(state, gameId) : undefined,
  );
  const lastResolve = useAppSelector((state) =>
    gameId != null ? games.Selectors.getLastResolve(state, gameId) : undefined,
  );
  const resolveHistory = useAppSelector((state) =>
    gameId != null ? games.Selectors.getResolveHistory(state, gameId) : undefined,
  );
  const quickUndoSpell = resolveHistory ? quickUndoTarget(resolveHistory).spell : undefined;
  const selectRevealTargets = useMemo(() => lruMemoize(
    (seatedPlayers: PlayerEntry[] | undefined) =>
      (seatedPlayers ?? [])
        .filter((p) => p.properties.playerId !== playerId)
        .map((p) => ({
          playerId: p.properties.playerId,
          name: p.properties.userInfo?.name ?? t('GameLog.player.number', { id: p.properties.playerId }),
        })),
    { resultEqualityCheck: (a, b) => a.length === b.length
      && a.every((target, i) => target.playerId === b[i].playerId && target.name === b[i].name) },
  ), [playerId, t]);
  const revealTargets = useAppSelector((state) => selectRevealTargets(
    gameId != null ? games.Selectors.getSeatedPlayers(state, gameId) : undefined,
  ));
  const selectPlayerNamesById = useMemo(() => lruMemoize(
    (players: Record<number, PlayerEntry> | undefined): ReadonlyMap<number, string> => {
      const map = new Map<number, string>();
      for (const [idStr, p] of Object.entries(players ?? {})) {
        const pid = Number(idStr);
        map.set(pid, p.properties.userInfo?.name ?? t('GameLog.player.number', { id: pid }));
      }
      return map;
    },
    {
      resultEqualityCheck: (a, b) => {
        if (a.size !== b.size) {
          return false;
        }
        for (const [k, v] of a) {
          if (b.get(k) !== v) {
            return false;
          }
        }
        return true;
      },
    },
  ), [t]);
  const playerNamesById = useAppSelector((state) => selectPlayerNamesById(
    gameId != null ? games.Selectors.getPlayers(state, gameId) : undefined,
  ));
  const selectForeignCards = useMemo(() => lruMemoize(
    (players: Record<number, PlayerEntry> | undefined, names: ReadonlyMap<number, string>) =>
      foreignCardsOf(playerId, players, names),
    { resultEqualityCheck: (a, b) => a.length === b.length
      && a.every((entry, i) =>
        entry.id === b[i].id
        && entry.card === b[i].card
        && entry.ownerPlayerId === b[i].ownerPlayerId
        && entry.originalOwnerName === b[i].originalOwnerName) },
  ), [playerId]);
  const foreignCards = useAppSelector((state) => selectForeignCards(
    gameId != null ? games.Selectors.getPlayers(state, gameId) : undefined,
    playerNamesById,
  ));
  const selectOpponentBattlefieldCards = useMemo(
    () => createOpponentBattlefieldCardsSelector(playerId),
    [playerId],
  );
  const opponentBattlefieldCards = useAppSelector((state) => selectOpponentBattlefieldCards(
    gameId != null ? games.Selectors.getPlayers(state, gameId) : undefined,
  ));

  const realName = player?.properties.userInfo?.name;
  const avatarBmp = player?.properties.userInfo?.avatarBmp;
  const avatarUrl = useMemo(() => avatarSrc(avatarBmp), [avatarBmp]);
  const hydrated = player != null;
  const isActive = hydrated && playerId === activePlayerId;
  const flipHandCardBacks = totalPlayers !== 3;
  const drawSeq = player?.drawSeq ?? 0;
  const lastDrawCount = player?.lastDrawCount ?? 0;
  const monarch = player?.properties.monarch ?? false;
  const initiative = player?.properties.initiative ?? false;
  const citysBlessing = player?.properties.citysBlessing ?? false;
  const dungeonsCompletedCount = player?.properties.dungeonsCompletedCount ?? 0;
  const completedDungeons = player?.properties.completedDungeons;
  // After a killing spell the newest entry is its state-based one; the quick undo then reverts the spell too, so name it.
  const undoResolveCardName =
    isLocal && automateCardEffects && lastResolve != null
      && (lastResolve.playerId === localPlayerId || isJudge)
      ? quickUndoSpell?.cardName ?? lastResolve.cardName
      : undefined;

  const seat = useMemo(
    () => ({
      playerId,
      hydrated,
      isLocal,
      mirrored,
      handPlacement,
      isActive,
      activePhase,
      displayName: seatDisplayName(t, realName, isLocal, playerId),
      username: realName ?? (isLocal ? 'you' : `player-${playerId}`),
      avatarUrl,
      flipHandCardBacks,
      drawSeq,
      lastDrawCount,
      revealTargets,
      ...(commanderRules ? { commanderRules, monarch, initiative, dungeonsCompletedCount, completedDungeons } : {}),
      ...(commanderRules || automateCardEffects ? { citysBlessing } : {}),
      ...(undoResolveCardName !== undefined ? { undoResolve: { cardName: undoResolveCardName } } : {}),
    }),
    [
      playerId, hydrated, isLocal, mirrored, handPlacement, isActive, activePhase, realName, avatarUrl,
      flipHandCardBacks, drawSeq, lastDrawCount, revealTargets, commanderRules, automateCardEffects,
      monarch, initiative, citysBlessing, dungeonsCompletedCount, completedDungeons, undoResolveCardName, t,
    ],
  );

  const deckList = player?.deckList;
  const deck = useMemo(() => deckListToSeatDeck(deckList), [deckList]);
  const counters = useMemo(() => projectCounters(countersMap), [countersMap]);
  const permissions = useMemo(() => ({ isOwner: isLocal, canAct }), [isLocal, canAct]);

  const handZone = player?.zones[ZoneName.HAND];
  const deckZone = player?.zones[ZoneName.DECK];
  const graveZone = player?.zones[ZoneName.GRAVE];
  const exileZone = player?.zones[ZoneName.EXILE];
  const stackZone = player?.zones[ZoneName.STACK];
  const tableZone = player?.zones[ZoneName.TABLE];
  const sideboardZone = player?.zones[ZoneName.SIDEBOARD];

  const handOwnerNames = handZone?.cardOwners ? playerNamesById : undefined;
  const graveOwnerNames = graveZone?.cardOwners ? playerNamesById : undefined;
  const exileOwnerNames = exileZone?.cardOwners ? playerNamesById : undefined;
  const stackOwnerNames = stackZone?.cardOwners ? playerNamesById : undefined;
  const tableOwnerNames = tableZone?.cardOwners ? playerNamesById : undefined;

  const hand = useMemo(
    () => ({ cards: zoneToSeatCards(handZone, playerId, handOwnerNames), cardCount: handZone?.cardCount }),
    [handZone, playerId, handOwnerNames],
  );
  const graveyard = useMemo(
    () => ({ cards: zoneToSeatCards(graveZone, playerId, graveOwnerNames), cardCount: graveZone?.cardCount }),
    [graveZone, playerId, graveOwnerNames],
  );
  const exile = useMemo(
    () => ({ cards: zoneToSeatCards(exileZone, playerId, exileOwnerNames), cardCount: exileZone?.cardCount }),
    [exileZone, playerId, exileOwnerNames],
  );
  const stack = useMemo(
    () => ({ cards: zoneToSeatCards(stackZone, playerId, stackOwnerNames), cardCount: stackZone?.cardCount }),
    [stackZone, playerId, stackOwnerNames],
  );
  const library = useMemo(() => {
    const top = deckZone?.topRevealedCard;
    return {
      cardCount: deckZone?.cardCount,
      revealedCards: revealedCardsToSeatCards(deckZone?.revealedCards),
      topCard: top ? { name: top.name, scryfallId: top.providerId } : null,
      alwaysRevealTopCard: deckZone?.alwaysRevealTopCard ?? false,
      alwaysLookAtTopCard: deckZone?.alwaysLookAtTopCard ?? false,
    };
  }, [deckZone]);
  const sideboardCount = sideboardZone?.cardCount;
  const sideboardRevealed = sideboardZone?.revealedCards;
  const sideboard = useMemo(
    () => ({
      cardCount: sideboardCount,
      revealedCards: revealedCardsToSeatCards(sideboardRevealed),
    }),
    [sideboardCount, sideboardRevealed],
  );
  const projectedBattlefield = useMemo(
    () => projectBattlefield(playerId, tableZone, foreignCards, tableOwnerNames),
    [playerId, tableZone, foreignCards, tableOwnerNames],
  );
  const gatedBattlefield = useCreatureGate(projectedBattlefield);
  const battlefield = useMemo(() => ({ cards: gatedBattlefield }), [gatedBattlefield]);

  const allZones = player?.zones;
  const customZones = useMemo(
    () => Object.values(allZones ?? {})
      .filter((z) => !isBuiltinZone(z.name))
      .map((z) => ({
        name: z.name, type: z.type, withCoords: z.withCoords, cardCount: z.cardCount,
        cards: isHiddenZone(z) ? revealedCardsToSeatCards(z.revealedCards) : zoneToSeatCards(z),
      })),
    [allZones],
  );

  const zones = useMemo(
    () => ({ hand, library, graveyard, exile, stack, battlefield, sideboard, customZones }),
    [hand, library, graveyard, exile, stack, battlefield, sideboard, customZones],
  );

  return useMemo(
    () => ({ seat, deck, zones, counters, permissions, opponentBattlefieldCards }),
    [seat, deck, zones, counters, permissions, opponentBattlefieldCards],
  );
}
