
import { ZoneName, type ZoneNameValue } from '@autotrice/sockatrice';
import { Command_MoveCard_Intent } from '@autotrice/sockatrice/generated';
import type { TFunction } from 'i18next';

import type { LookupCardFace } from '../../../../../services/cards/catalog/types';
import type { SeatCardMenuState } from '../../../hooks/dialogs/gameDialogs.types';
import type { SeatSelection } from '../../../hooks/useSeatSelection';
import { specialActionItem, type SpecialAction, type SpecialActionOffer } from '../../../utils/specialActions';
import { makeCardKey, parseCardKey } from '../../../utils/CardRegistry/CardRegistryContext';
import {
  resolveCardTableRow,
  handDragIsLand,
  isLandFrontFace,
  playedCardFields,
  tableRowToGridY,
  type PlayedCardMeta,
  type CardPlacementMeta,
} from '../../battlefield/Battlefield/cardPlacement';
import type {
  PlayerCardViewModel,
  SeatMoveCard,
  SeatMoveDestination,
} from '../../ui/PlayerBoard/playerBoard.types';
import { COMMAND_ZONE } from '../../ui/GameBoardCell/useCommanderCommands';
import { printedCopySource } from '../../ui/PlayerBoard/battlefieldSelectionOps';
import { moveSelectedCards } from '../../ui/PlayerBoard/selectionMoves';
import type { ContextMenuItem, MenuShortcutFor } from '../ContextMenu/ContextMenu';
import { isAdventureSpellFace, metaForFace } from './castFaces';
import { buildHandOrZoneCardMenu } from './handCardMenu.model';

export interface PlayCardMeta extends PlayedCardMeta, CardPlacementMeta {
  typeLine: string;
  text?: string;
  layout?: string;
  faces?: readonly LookupCardFace[];
  /** The card's colour identity codes (W/U/B/R/G), used by Copy. */
  colors?: readonly string[];
}

const MORPH_LINE = /(?:^|\n)(?:Morph|Megamorph|Disguise)(?:[ \u2014]|$)/;

/** True when a card's Oracle text declares Morph, Megamorph, or Disguise (matching desktop CardMenu's morphLine check). */
export function hasMorphOrDisguise(meta?: Pick<PlayCardMeta, 'text' | 'faces'>): boolean {
  if (!meta) {
    return false;
  }
  const text = meta.text ?? meta.faces?.map((f) => f.text ?? '').join('\n') ?? '';
  return MORPH_LINE.test(text);
}

export function playCardMove(
  cardId: number,
  meta: PlayCardMeta | undefined,
  { activeFace, ...options }: {
    faceDown?: boolean;
    playToStack?: boolean;
    fromStack?: boolean;
    /** Face the card is cast or played as; omitted plays the front face. From the stack: the face it was cast as. */
    activeFace?: string;
    /** The card's name: a basic land is a land by name when its metadata has not loaded. */
    cardName?: string;
  } = {},
): { card: SeatMoveCard; to: SeatMoveDestination } {
  if (options.fromStack) {
    // The server keeps the face of a card that is already on the stack, so the move needs no activeFace.
    const castMeta = options.faceDown ? meta : metaForFace(meta, activeFace, options.cardName ?? '');
    const resolved = playFrontCardMove(cardId, castMeta, options);
    return resolved.to.zone === ZoneName.GRAVE && activeFace && isAdventureSpellFace(castMeta)
      ? { ...resolved, to: { zone: ZoneName.EXILE, index: 'end' } }
      : resolved;
  }
  const move = playFrontCardMove(cardId, meta, options);
  if (!activeFace || options.faceDown || move.to.zone === ZoneName.GRAVE) {
    return move;
  }
  const card = typeof move.card === 'number' ? { id: move.card } : move.card;
  return { ...move, card: { ...card, activeFace } };
}

function playFrontCardMove(
  cardId: number,
  meta: PlayCardMeta | undefined,
  { faceDown = false, playToStack = false, fromStack = false, cardName }: {
    faceDown?: boolean;
    playToStack?: boolean;
    fromStack?: boolean;
    cardName?: string;
  } = {},
): { card: SeatMoveCard; to: SeatMoveDestination } {
  const isLand = handDragIsLand(meta, cardName);
  // A basic land known only by its name (no row, no type line yet) goes to the land row.
  const tableRow = isLand && meta?.tableRow == null && !meta?.typeLine ? 0 : resolveCardTableRow(meta);
  if (!faceDown && fromStack && tableRow === 3) {
    return { card: cardId, to: { zone: ZoneName.GRAVE, index: 'end' } };
  }
  // A land play never uses the stack, whatever row the database files the card under (a land creature is
  // stored in the creature row). A basic land is a land by its name even before its metadata loads (#2071: an
  // Island played from the hand menu before its lookup finished was cast onto the stack).
  if (!faceDown && !fromStack && isLand !== true && !isLandFrontFace(meta, cardName)
    && (playToStack ? tableRow !== 0 : tableRow === 3)) {
    return { card: cardId, to: { zone: ZoneName.STACK, index: 'end' } };
  }
  const fields = playedCardFields(meta, faceDown);
  const card: SeatMoveCard = faceDown
    ? { id: cardId, faceDown: true }
    : fields.pt || fields.tapped ? { id: cardId, ...fields } : cardId;
  return { card, to: { zone: ZoneName.TABLE, index: 'end', row: tableRowToGridY(faceDown ? 2 : tableRow) } };
}

export function playCardMoves(
  cards: readonly { id: string; name: string }[],
  cardMeta: (name: string) => PlayCardMeta | undefined,
  options: { faceDown: boolean; playToStack?: boolean },
): { card: SeatMoveCard; to: SeatMoveDestination }[] {
  return [...cards]
    .sort((a, b) => Number(b.id) - Number(a.id))
    .map((c) => playCardMove(Number(c.id), cardMeta(c.name), { ...options, cardName: c.name }));
}

export function selectedHiddenZoneCards(
  seatId: number,
  handSelection: SeatSelection | null,
  selectedCardKeys: ReadonlySet<string>,
): { zone: ZoneNameValue; cardIds: number[] } | null {
  if (handSelection?.zone === 'hand') {
    const cardIds = Array.from(handSelection.ids, Number).filter((n) => Number.isFinite(n));
    return cardIds.length > 0 ? { zone: ZoneName.HAND, cardIds } : null;
  }
  const picked = Array.from(selectedCardKeys, (key) => parseCardKey(key));
  const zone = picked[0]?.zone;
  if (
    picked.length === 0 ||
    (zone !== ZoneName.DECK && zone !== ZoneName.SIDEBOARD) ||
    !picked.every((p) => p?.playerId === seatId && p.zone === zone)
  ) {
    return null;
  }
  return { zone, cardIds: picked.map((p) => p!.cardId) };
}

export interface HandOrZoneCardMenuDeps {
  t: TFunction;
  menu: SeatCardMenuState | null;
  ownerId: number;
  menuShortcut: MenuShortcutFor;
  canModify: boolean;
  /** True while an arrow target pick is active; locks Play / Cast entries. */
  targetingLocked?: boolean;
  commanderRules?: boolean;
  revealTargets: readonly { playerId: number; name: string }[];
  handCards: readonly PlayerCardViewModel[];
  zoneViewCards: readonly PlayerCardViewModel[];
  handSelection: SeatSelection | null;
  setHandSelection: (next: SeatSelection | null) => void;
  selectedCardKeys: ReadonlySet<string>;
  setSelectedCardKeys: (next: ReadonlySet<string>) => void;
  cardMeta: (name: string) => PlayCardMeta | undefined;
  deckSize: number;
  playToStack?: boolean;
  moveCards?: (from: string, cards: readonly SeatMoveCard[], to: SeatMoveDestination) => void;
  revealCards?: (zone: string, targetPlayerId: number, cardIds: readonly number[]) => void;
  cloneCard?: (source: {
    name: string;
    providerId: string;
    color: string;
    pt: string;
    annotation: string;
    y: number;
  }) => void;
  /** The open library view no longer matches what the player clicked: refresh it instead of moving. */
  onStaleLibraryView?: () => void;
  promptMoveXFromTop: (args: { cardIds: number[]; cardName: string; deckSize: number; fromZone: string }) => void;
  startArrow: (source: { sourceCardId: number; sourceCardName: string; sourceZone: string }) => void;
  relatedViewItems: (cardName: string) => ContextMenuItem[];
  tokenItems: (cardName: string) => ContextMenuItem[];
  playFlipsideItem?: (card: { id: number; name: string; scryfallId: string }) => ContextMenuItem | undefined;
  /** Faces a card in hand can be cast as (empty for one-face cards); drives the per-face play entries. */
  castFaces?: (cardName: string) => readonly { name: string; typeLine?: string; pt?: string }[];
  /** Whether a special action is shown for this card, and whether it can be used now. */
  specialAction?: (action: SpecialAction, cardName: string) => SpecialActionOffer;
  close: () => void;
}

export interface SeatCardMenuModel {
  items: ContextMenuItem[];
  anchor: { x: number; y: number };
  label: string;
}

export function resolveHandOrZoneCardMenu(deps: HandOrZoneCardMenuDeps): SeatCardMenuModel | null {
  const { menu } = deps;
  if (menu?.kind !== 'hand' && menu?.kind !== 'zoneView') {
    return null;
  }
  const zoneView = menu.kind === 'zoneView' ? menu : null;
  const zone = zoneView?.zone ?? ZoneName.HAND;
  const zoneCards = zoneView ? deps.zoneViewCards : deps.handCards;
  const viewKey = (id: string) => makeCardKey(deps.ownerId, zone, Number(id));

  let targetIdStrings: string[];
  if (zoneView) {
    const selectedInView = zoneView.viewCardIds.filter((id) => deps.selectedCardKeys.has(viewKey(id)));
    targetIdStrings = selectedInView.includes(menu.cardId) ? selectedInView : [menu.cardId];
  } else {
    targetIdStrings = deps.handSelection?.zone === 'hand' && deps.handSelection.ids.has(menu.cardId)
      ? Array.from(deps.handSelection.ids)
      : [menu.cardId];
  }
  const targets = targetIdStrings
    .map((id) => zoneCards.find((c) => c.id === id))
    .filter((c): c is PlayerCardViewModel => c != null && Number.isFinite(Number(c.id)));
  const targetIds = targets.map((c) => Number(c.id));
  const clickedCard = zoneCards.find((c) => c.id === menu.cardId);
  const cardName = clickedCard?.name ?? zoneView?.cardName ?? '';
  const cardIdNum = Number(menu.cardId);
  const numeric = Number.isFinite(cardIdNum);

  const run = (fn: () => void) => () => {
    fn();
    deps.close();
  };
  const rawFlipside = !zoneView && numeric && deps.playFlipsideItem
    ? deps.playFlipsideItem({ id: cardIdNum, name: cardName, scryfallId: clickedCard?.scryfallId ?? '' })
    : undefined;
  const playFlipsideItem = rawFlipside && 'label' in rawFlipside && rawFlipside.onClick
    ? {
      ...rawFlipside,
      onClick: run(() => {
        if (!deps.targetingLocked) {
          rawFlipside.onClick?.();
        }
      }),
    }
    : rawFlipside;
  const faces = !zoneView ? deps.castFaces?.(cardName) ?? [] : [];
  const playFaceItems: ContextMenuItem[] = faces.map((face) => ({
    label: deps.t('CardMenu.playFlipside', { name: face.name }),
    onClick: run(() => {
      if (deps.targetingLocked) {
        return;
      }
      const base = deps.cardMeta(cardName);
      // Route and size by the chosen face: drop the front face's cards.xml table row and P/T.
      const meta = base && face.typeLine
        ? { ...base, typeLine: face.typeLine, tableRow: undefined, pt: face.pt }
        : base;
      for (const c of targets) {
        const { card, to } = playCardMove(Number(c.id), meta, {
          playToStack: deps.playToStack,
          activeFace: face.name,
          cardName: face.name,
        });
        deps.moveCards?.(zone, [card], to);
      }
    }),
  }));
  const staleLibraryView = zoneView?.zone === ZoneName.DECK
    && (clickedCard === undefined || (zoneView.cardName !== '' && clickedCard.name !== zoneView.cardName));
  const moveTargets = (to: SeatMoveDestination) => {
    if (staleLibraryView) {
      deps.onStaleLibraryView?.();
      return;
    }
    if (deps.moveCards) {
      moveSelectedCards(deps.moveCards, zone, targets, to, deps.cardMeta);
    }
  };
  const selectInView = (ids: readonly string[]) => deps.setSelectedCardKeys(new Set(ids.map(viewKey)));
  const play = (faceDown: boolean) => run(() => {
    if (deps.targetingLocked) {
      return;
    }
    for (const { card, to } of playCardMoves(targets, deps.cardMeta, { faceDown, playToStack: deps.playToStack })) {
      deps.moveCards?.(zone, [card], to);
    }
  });
  const castFaceDown = !zoneView && hasMorphOrDisguise(deps.cardMeta(cardName))
    ? run(() => {
      if (deps.targetingLocked) {
        return;
      }
      const sorted = [...targets].sort((a, b) => Number(b.id) - Number(a.id));
      for (const c of sorted) {
        deps.moveCards?.(zone, [{ id: Number(c.id), faceDown: true }], { zone: ZoneName.STACK, index: 'end' });
      }
    })
    : undefined;

  // Each card is its own action: it is paid for, and refused, on its own.
  const specialAction = (
    action: SpecialAction,
    cards: readonly PlayerCardViewModel[],
    to: SeatMoveDestination,
  ): ContextMenuItem[] => {
    const offer = deps.specialAction?.(action, cardName) ?? 'hidden';
    return specialActionItem(deps.t, action, offer, run(() => {
      if (deps.targetingLocked) {
        return;
      }
      const able = cards.filter((c) => deps.specialAction?.(action, c.name) === 'ready');
      for (const c of able.sort((a, b) => Number(b.id) - Number(a.id))) {
        const id = Number(c.id);
        deps.moveCards?.(zone, [action === 'foretell' ? { id, faceDown: true } : id], to);
      }
    }));
  };
  let specialActionItems: ContextMenuItem[] = [];
  if (!zoneView) {
    specialActionItems = [
      ...specialAction('plot', targets, { zone: ZoneName.EXILE, intent: Command_MoveCard_Intent.PLOT }),
      ...specialAction('foretell', targets, { zone: ZoneName.EXILE, intent: Command_MoveCard_Intent.FORETELL }),
    ];
  } else if (zone === ZoneName.SIDEBOARD && clickedCard) {
    specialActionItems = specialAction(
      'companion', [clickedCard], { zone: ZoneName.HAND, intent: Command_MoveCard_Intent.COMPANION });
  }

  const items = buildHandOrZoneCardMenu({
    t: deps.t,
    menuShortcut: deps.menuShortcut,
    source: zoneView ? 'zoneView' : 'hand',
    canModify: deps.canModify,
    targetingLocked: deps.targetingLocked,
    commanderRules: deps.commanderRules,
    revealTargets: deps.revealTargets,
    onPlay: play(false),
    onPlayFaceDown: play(true),
    onCastFaceDown: castFaceDown,
    specialActionItems,
    playFlipsideItem: playFaceItems.length > 0 ? undefined : playFlipsideItem,
    playFaceItems,
    onReveal: (targetPlayerId) => run(() => {
      if (targetIds.length > 0) {
        deps.revealCards?.(zone, targetPlayerId, targetIds);
      }
    })(),
    onClone: run(() => {
      for (const c of targets) {
        deps.cloneCard?.({ name: c.name, providerId: c.scryfallId, color: '', pt: '', annotation: '', y: 0 });
      }
    }),
    onCopy: run(() => {
      for (const c of targets) {
        // A face-down card's identity is hidden: never mint a public token that exposes it.
        if (c.faceDown) {
          continue;
        }
        deps.cloneCard?.(printedCopySource(c, deps.cardMeta));
      }
    }),
    onMove: (target) => run(() => {
      switch (target) {
        case 'libraryTop':
          return moveTargets({ zone: ZoneName.DECK });
        case 'libraryBottom':
          return moveTargets({ zone: ZoneName.DECK, reversed: true });
        case 'libraryXFromTop':
          if (targetIds.length > 0) {
            deps.promptMoveXFromTop({ cardIds: targetIds, cardName, deckSize: deps.deckSize, fromZone: zone });
          }
          return;
        case 'table':
          return moveTargets({ zone: ZoneName.TABLE });
        case 'hand':
          return moveTargets({ zone: ZoneName.HAND });
        case 'grave':
          return moveTargets({ zone: ZoneName.GRAVE });
        case 'exile':
          return moveTargets({ zone: ZoneName.EXILE });
        case 'command':
          return moveTargets({ zone: COMMAND_ZONE });
      }
    })(),
    onDrawArrow: run(() => {
      if (numeric) {
        deps.startArrow({ sourceCardId: cardIdNum, sourceCardName: cardName, sourceZone: zone });
      }
    }),
    onSelectAll: run(() => {
      if (zoneView) {
        selectInView(zoneView.viewCardIds);
      } else if (deps.handCards.length > 0) {
        deps.setHandSelection({ zone: 'hand', ids: new Set(deps.handCards.map((c) => c.id)) });
      }
    }),
    onSelectSameName: run(() => {
      if (zoneView) {
        const matching = zoneView.viewCardIds.filter((id) => zoneCards.find((c) => c.id === id)?.name === cardName);
        if (matching.length > 0) {
          selectInView(matching);
        }
      } else {
        const matching = deps.handCards.filter((c) => c.name === cardName).map((c) => c.id);
        if (matching.length > 0) {
          deps.setHandSelection({ zone: 'hand', ids: new Set(matching) });
        }
      }
    }),
    onSelectColumn: zoneView ? run(() => selectInView(zoneView.columnCardIds)) : undefined,
    relatedViewItems: deps.relatedViewItems(cardName),
    tokenItems: deps.tokenItems(cardName),
  });
  return { items, anchor: { x: menu.x, y: menu.y }, label: cardName };
}
