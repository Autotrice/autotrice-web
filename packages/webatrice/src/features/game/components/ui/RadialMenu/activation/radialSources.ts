import { asRadialStep } from '../radialPaging';
import type { RadialCommitResult, RadialOffer, RadialOption } from '../radialMenu.types';

/** The card a gesture landed on, read from its `data-card-owner` / `data-card-zone` / `data-card-id`. */
export interface RadialCardRef {
  playerId: number;
  /** Cockatrice wire zone name (`ZoneName.TABLE` for the battlefield). */
  zone: string;
  cardId: number;
}

/**
 * Something that offers radial options for cards: lands (#689) first, activated abilities later.
 * `options` runs on demand only (a press or a click), never per rendered card.
 */
export interface RadialSource {
  /** Orbs for this card, or null (or empty) when this source has nothing for it. */
  options: (card: RadialCardRef) => RadialOffer | null;
  /** Options that arrive from the server after the pop-out has opened (shown after the first source's own). */
  deferred?: DeferredRadialOptions;
  /** The player released on (or clicked) one of this source's enabled orbs. A returned step is asked next, in the same pop-out. */
  onCommit: (card: RadialCardRef, option: RadialOption) => RadialCommitResult;
  /**
   * True for an option that must never run from a bare click: when it is a card's only option, the click still opens
   * the menu instead of committing it (an undo).
   */
  confirmOption?: (option: RadialOption) => boolean;
  /**
   * True for an option that is no choice about tapping the card: when a card has only such options, a request to tap it
   * (a double-click, a shortcut, a menu) taps it instead of opening the menu.
   */
  asideFromTap?: (card: RadialCardRef, option: RadialOption) => boolean;
}

/**
 * Options that need a server answer (a card's activated abilities). The pop-out opens at once with a single disabled
 * "loading" chip after whatever the other sources offer, fires `load` once, then swaps the answer in.
 */
export interface DeferredRadialOptions {
  /** Cheap and query-free: could this card have options once loaded? Runs on every press, so it must not ask the server. */
  applies: (card: RadialCardRef) => boolean;
  /**
   * Whether tapping the card may be a choice (it may have an ability that taps it). False: a request to tap it (a
   * double-click, a shortcut, a menu) taps at once instead of opening the pop-out. Absent: it always asks. Cheap and
   * query-free, like `applies`.
   */
  asksOnTap?: (card: RadialCardRef) => boolean;
  /** Text of the disabled chip shown until the answer arrives. */
  loadingLabel: string;
  /** Asks for the options; null (or none) when the card has nothing. Called only after the pop-out has opened. */
  load: (card: RadialCardRef) => Promise<RadialOffer | null>;
  /**
   * Options shown at once, ahead of the loading chip, and kept when the answer arrives (Tap/Untap). They commit to
   * this `onCommit`. Cheap and query-free, like `applies`.
   */
  lead?: (card: RadialCardRef) => RadialOption[];
  /**
   * A left click opened the pop-out only for these options, and none of them can be used (none loaded, or all
   * disabled): the pop-out closes and this does what the click would have done without it (tap or untap the card, or
   * nothing for a player who taps by double-click).
   */
  fallback?: (card: RadialCardRef) => void;
  /** The player picked one of the loaded (or lead) options. */
  onCommit: (card: RadialCardRef, option: RadialOption) => RadialCommitResult;
}

/** Id of the disabled chip shown while deferred options load. */
export const RADIAL_LOADING_ID = '__loading';

export interface ResolvedRadialSource {
  source: RadialSource;
  options: RadialOption[];
  /** What the first step asks, when the source says. */
  caption?: string;
  /** How many of `options` are the first source's own (the deferred source's lead options and loading chip follow). */
  primaryCount: number;
  /** The deferred source's lead options, between the primary ones and the loading chip. */
  lead?: RadialOption[];
  /** Options still to load for this card; the loading chip is last in `options`. */
  deferred?: DeferredRadialOptions;
}

export interface RadialSourceRegistry {
  /** Adds a source; returns its removal. Earlier sources win when several offer options for a card. */
  register: (source: RadialSource) => () => void;
  /** The first source with options for this card, or null when the card has no radial menu. */
  resolve: (card: RadialCardRef) => ResolvedRadialSource | null;
}

export function createRadialSourceRegistry(): RadialSourceRegistry {
  const sources: RadialSource[] = [];
  return {
    register: (source) => {
      sources.push(source);
      return () => {
        const index = sources.indexOf(source);
        if (index >= 0) {
          sources.splice(index, 1);
        }
      };
    },
    resolve: (card) => {
      let primary: ResolvedRadialSource | null = null;
      for (const source of sources) {
        const offer = source.options(card);
        const step = offer ? asRadialStep(offer) : null;
        if (step && step.options.length > 0) {
          primary = {
            source,
            options: step.options,
            primaryCount: step.options.length,
            ...(step.caption ? { caption: step.caption } : {}),
          };
          break;
        }
      }
      const deferredSource = sources.find((source) => source.deferred?.applies(card));
      const deferred = deferredSource?.deferred;
      if (!deferredSource || !deferred) {
        return primary;
      }
      const loading: RadialOption = {
        id: RADIAL_LOADING_ID,
        label: deferred.loadingLabel,
        icon: null,
        chip: true,
        disabled: true,
      };
      const lead = deferred.lead?.(card) ?? [];
      const withLead = lead.length > 0 ? { lead } : {};
      if (primary) {
        return { ...primary, options: [...primary.options, ...lead, loading], deferred, ...withLead };
      }
      return { source: deferredSource, options: [...lead, loading], primaryCount: 0, deferred, ...withLead };
    },
  };
}

export const radialCardKey = (card: RadialCardRef) => `${card.playerId}:${card.zone}:${card.cardId}`;
