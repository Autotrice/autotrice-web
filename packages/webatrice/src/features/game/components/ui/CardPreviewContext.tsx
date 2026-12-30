import { createContext, useContext, useEffect, useSyncExternalStore, type ReactNode } from 'react';
import type { FoilFinish } from '@app/types';

export interface PreviewCard {
  name: string;
  scryfallId?: string;
  imageUri?: string;
  pt?: string;
  annotation?: string;
  /** A token with no matching printing: show its name, P/T and annotation, never a by-name lookup. */
  generated?: boolean;
  /** Counters on the card, shown read-only in the info panel. */
  counters?: readonly { id: number; value: number; counterType?: string }[];
  /** The card's foil finish, drawn on the enlarged previews too; absent for non-foil. */
  foil?: FoilFinish;
  /** Printed base P/T from the card face; the info panel shows the delta against `pt`. */
  basePT?: string;
  /** Until-end-of-turn buffs the server tracks for the card, e.g. "+2/+2, Trample". */
  eotBuffs?: string;
  /** Keywords the server grants the permanent (server `granted_keywords`), e.g. ["Flying"]. */
  grantedKeywords?: string[];
  /** Names of the players goading the permanent (server `goaded_by`). */
  goadedBy?: readonly string[];
  /** The permanent must attack if able (server `must_attack`). */
  mustAttack?: boolean;
  /** Name of the card this permanent is a copy of (server `copy_of`). */
  copyOf?: string;
  /** The permanent is a token (server `destroy_on_zone_change`), so its art alone may not say so. */
  token?: boolean;
  /** The type and/or colour chosen for the permanent (server `chosen`), e.g. "Elf, Red". */
  chosen?: string;
  /** The permanent is prepared (its prepare spell may be cast). */
  prepared?: boolean;
  /** The permanent is suspected (menace, can't block). */
  suspected?: boolean;
  /** The permanent was exerted: it does not untap during its controller's next untap step. */
  exerted?: boolean;
  /** Names of a Room permanent's unlocked doors (its halves; the others are locked). */
  unlockedDoors?: string[];
  /** The permanent has phased out. */
  phasedOut?: boolean;
  /** The creature is summoning sick (server `summoning_sick`, no haste, automation on). */
  summoningSick?: boolean;
  /** Damage marked on the creature (Cockatrice's `AttrDamage`). */
  damage?: number;
  /** Original owner's name when another player controls the card. */
  originalOwnerName?: string;
  /** Names of the permanents attached to this card, sorted case-insensitively. */
  attachedNames?: readonly string[];
  /** Name of the permanent this card is attached to. */
  attachedToName?: string;
}

export interface PreviewAnchor {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface HoverZoom {
  card: PreviewCard;
  anchor: PreviewAnchor;
}

export function anchorOf(element: Element): PreviewAnchor {
  const { left, top, right, bottom } = element.getBoundingClientRect();
  return { left, top, right, bottom };
}

export interface CardPreviewActions {
  setHoveredCard: (card: PreviewCard | null, anchor?: PreviewAnchor) => void;
  endHover: () => void;
  setFocusedCard: (card: PreviewCard | null) => void;
  openBigPreview: (card: PreviewCard, anchor?: PreviewAnchor) => void;
  closeBigPreview: () => void;
  showCardInfo: (card: PreviewCard) => void;
  /**
   * Space fixed chrome at the bottom of the viewport takes (such as the touch selection bar), so floating card
   * pop-outs stay above it instead of covering its controls.
   */
  setBottomOverlayInset: (px: number) => void;
}

export interface CardInfoRequest {
  card: PreviewCard;
}

export interface CardPreviewStore extends CardPreviewActions {
  subscribe: (listener: () => void) => () => void;
  getPreviewCard: () => PreviewCard | null;
  getBigPreviewCard: () => PreviewCard | null;
  getBigPreviewAnchor: () => PreviewAnchor | null;
  getHoverZoom: () => HoverZoom | null;
  getCardInfoRequest: () => CardInfoRequest | null;
  consumeCardInfoRequest: (request: CardInfoRequest) => void;
  getBottomOverlayInset: () => number;
}

export function createCardPreviewStore(): CardPreviewStore {
  let hovered: PreviewCard | null = null;
  let focused: PreviewCard | null = null;
  let big: PreviewCard | null = null;
  let bigAnchor: PreviewAnchor | null = null;
  let hoverZoom: HoverZoom | null = null;
  let infoRequest: CardInfoRequest | null = null;
  let bottomOverlayInset = 0;
  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach((l) => l());

  return {
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getPreviewCard: () => focused ?? hovered,
    getBigPreviewCard: () => big,
    getBigPreviewAnchor: () => bigAnchor,
    getHoverZoom: () => hoverZoom,
    getCardInfoRequest: () => infoRequest,
    getBottomOverlayInset: () => bottomOverlayInset,
    setBottomOverlayInset: (px) => {
      const next = Number.isFinite(px) ? Math.max(0, Math.round(px)) : 0;
      if (next !== bottomOverlayInset) {
        bottomOverlayInset = next;
        emit();
      }
    },
    setHoveredCard: (card, anchor) => {
      const zoom = card && anchor ? { card, anchor } : null;
      if (card !== hovered || zoom != null || hoverZoom != null) {
        hovered = card;
        hoverZoom = zoom;
        emit();
      }
    },
    endHover: () => {
      if (hoverZoom) {
        hoverZoom = null;
        emit();
      }
    },
    setFocusedCard: (card) => {
      if (card !== focused) {
        focused = card;
        emit();
      }
    },
    openBigPreview: (card, anchor) => {
      big = card;
      bigAnchor = anchor ?? null;
      emit();
    },
    closeBigPreview: () => {
      if (big) {
        big = null;
        bigAnchor = null;
        emit();
      }
    },
    showCardInfo: (card) => {
      infoRequest = { card };
      emit();
    },
    consumeCardInfoRequest: (request) => {
      if (infoRequest === request) {
        infoRequest = null;
        emit();
      }
    },
  };
}

const CardPreviewContext = createContext<CardPreviewStore | null>(null);

export function CardPreviewProvider({ store, children }: { store: CardPreviewStore; children: ReactNode }) {
  return <CardPreviewContext.Provider value={store}>{children}</CardPreviewContext.Provider>;
}

const NOOP_ACTIONS: CardPreviewActions = {
  setHoveredCard: () => {},
  endHover: () => {},
  setFocusedCard: () => {},
  openBigPreview: () => {},
  closeBigPreview: () => {},
  showCardInfo: () => {},
  setBottomOverlayInset: () => {},
};

const noSubscription = () => () => {};
const noCard = () => null;
const zeroInset = () => 0;

export function useCardPreviewActions(): CardPreviewActions {
  return useContext(CardPreviewContext) ?? NOOP_ACTIONS;
}

export function useBottomOverlayInset(): number {
  const store = useContext(CardPreviewContext);
  return useSyncExternalStore(store?.subscribe ?? noSubscription, store?.getBottomOverlayInset ?? zeroInset, zeroInset);
}

export function useCardPreview(): PreviewCard | null {
  const store = useContext(CardPreviewContext);
  return useSyncExternalStore(store?.subscribe ?? noSubscription, store?.getPreviewCard ?? noCard);
}

export function useBigPreviewCard(): PreviewCard | null {
  const store = useContext(CardPreviewContext);
  return useSyncExternalStore(store?.subscribe ?? noSubscription, store?.getBigPreviewCard ?? noCard);
}

export function useBigPreviewAnchor(): PreviewAnchor | null {
  const store = useContext(CardPreviewContext);
  return useSyncExternalStore(store?.subscribe ?? noSubscription, store?.getBigPreviewAnchor ?? noCard);
}

export function useHoverZoom(): HoverZoom | null {
  const store = useContext(CardPreviewContext);
  return useSyncExternalStore(store?.subscribe ?? noSubscription, store?.getHoverZoom ?? noCard);
}

export function useCardInfoRequest(onRequest: (card: PreviewCard) => void): void {
  const store = useContext(CardPreviewContext);
  const request = useSyncExternalStore(store?.subscribe ?? noSubscription, store?.getCardInfoRequest ?? noCard);
  useEffect(() => {
    if (request && store) {
      store.consumeCardInfoRequest(request);
      onRequest(request.card);
    }
  }, [request, store, onRequest]);
}
