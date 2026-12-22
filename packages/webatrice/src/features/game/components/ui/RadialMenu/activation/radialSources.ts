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
 * `options` runs on demand only (a press, a click, a dwell), never per rendered card.
 */
export interface RadialSource {
  /** Orbs for this card, or null (or empty) when this source has nothing for it. */
  options: (card: RadialCardRef) => RadialOffer | null;
  /** The player released on (or clicked) one of this source's enabled orbs. A returned step is asked next, in the same pop-out. */
  onCommit: (card: RadialCardRef, option: RadialOption) => RadialCommitResult;
  /**
   * True for an option that must never run from a bare click: when it is a card's only option, the click still opens
   * the menu instead of committing it (an undo).
   */
  confirmOption?: (option: RadialOption) => boolean;
}

export interface ResolvedRadialSource {
  source: RadialSource;
  options: RadialOption[];
  /** What the first step asks, when the source says. */
  caption?: string;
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
      for (const source of sources) {
        const offer = source.options(card);
        const step = offer ? asRadialStep(offer) : null;
        if (step && step.options.length > 0) {
          return { source, options: step.options, ...(step.caption ? { caption: step.caption } : {}) };
        }
      }
      return null;
    },
  };
}

export const radialCardKey = (card: RadialCardRef) => `${card.playerId}:${card.zone}:${card.cardId}`;
