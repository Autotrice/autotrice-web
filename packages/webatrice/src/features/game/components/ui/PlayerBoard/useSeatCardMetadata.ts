import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  cardOverride,
  isTokenName,
  lookupCard,
  lookupCards,
  lookupCardsByIds,
  preferredPrinting,
  resolveTokenArt,
  tokenIdentityKey,
  type LookupCardFace,
  type LookupResult,
  type RelatedCardRef,
  type TokenIdentity,
  PENDING_CARD_IMAGE_URL,
} from '@app/services';
import { useArtPacks, useCardDataPreferences, useNameImages } from '@app/hooks';

import type { FilterableCard } from '../../../utils/cardFilter';
import { hasCardFacts } from '../SeatCard/basicLandTypes';
import { deckCardImageUrl } from './deckCardImageUrl';
import type { BattlefieldCardViewModel, SeatDeckCard } from './playerBoard.types';

export interface SeatCardMeta {
  typeLine: string;
  pt?: string;
  cipt?: boolean;
  tableRow?: number;
  manaCost?: string;
  cmc?: number;
  colors?: string[];
  colorIdentity?: string[];
  producedMana?: string[];
  text?: string;
  power?: string;
  toughness?: string;
  /** Names of tokens (and other related cards) this card
   *  references — powers the "Token: …" items at the bottom of
   *  the right-click menu, matching Cockatrice's
   *  addRelatedCardActions (card_menu.cpp:407-479). Undefined
   *  when the source doesn't carry relations (Scryfall) or the
   *  card genuinely has none. */
  related?: RelatedCardRef[];
  /** Scryfall layout ("transform", "modal_dfc", etc.) — gates
   *  the "Token: Transform into …" menu item. Undefined for
   *  cards.xml-only sources (Cockatrice XML doesn't carry
   *  layout info). */
  layout?: string;
  /** Face data for multi-faced cards. Populated from Scryfall
   *  `card_faces`. Powers the transform target lookup: the
   *  non-current face becomes the new-token payload for
   *  Command_CreateToken with target_mode=TRANSFORM_INTO. */
  faces?: LookupCardFace[];
  /** Scryfall id from the first known printing. Used as a
   *  fallback when the wire's ServerInfo_Card has no
   *  providerId (older deck uploads without per-card uuid
   *  attributes) so Card.tsx can hit the CDN directly instead
   *  of the rate-limited /cards/named endpoint. */
  scryfallId?: string;
}

export function seatCardMetaFromLookup(r: LookupResult): SeatCardMeta {
  const pt =
    r.power != null && r.toughness != null
      ? `${r.power}/${r.toughness}`
      : undefined;
  return {
    typeLine: r.typeLine ?? '',
    pt,
    cipt: r.cipt,
    tableRow: r.tableRow,
    manaCost: r.manaCost,
    cmc: r.cmc,
    colors: r.colors,
    colorIdentity: r.colorIdentity,
    producedMana: r.producedMana,
    text: r.text,
    power: r.power,
    toughness: r.toughness,
    related: r.related,
    layout: r.layout,
    faces: r.faces,
    scryfallId: preferredPrinting(r)?.scryfallId,
  };
}

/** Art for a token the server made from a script: a matching printing's id, or none (draw a generated token). */
export interface TokenArt {
  scryfallId?: string;
  /** The P/T the server created the token with: its printed (base) P/T. */
  basePT?: string;
}

/**
 * A battlefield token with no provider id (the server's Token effect
 * sends none): its art must match its characteristics, not its name.
 * A copy is drawn as the card it copies, by name, unless that is itself
 * a token ("Shapeshifter Token"), which a real card can share a name with.
 */
export function isUnprintedToken(c: BattlefieldCardViewModel): boolean {
  if (c.scryfallId || c.faceDown || c.abilityToken || !c.name) {
    return false;
  }
  return isTokenName(c.name) || (!!c.destroyOnZoneChange && !c.copyOf);
}

/** How a card component draws a token's art: the matching printing, or a plain generated token. */
export function tokenArtProps(art: TokenArt): { scryfallId?: string; generated?: boolean } {
  return art.scryfallId ? { scryfallId: art.scryfallId } : { generated: true };
}

const NO_OTHER_CARDS: readonly (readonly { name: string }[])[] = [];

export interface UseSeatCardMetadataArgs {
  isSelf: boolean;
  deckCards: readonly SeatDeckCard[];
  battlefieldCards: readonly BattlefieldCardViewModel[];
  otherVisibleCards?: readonly (readonly { name: string }[])[];
}

export function useSeatCardMetadata({
  isSelf,
  deckCards,
  battlefieldCards,
  otherVisibleCards = NO_OTHER_CARDS,
}: UseSeatCardMetadataArgs) {
  const cardDataPreferences = useCardDataPreferences();
  const artPacks = useArtPacks();
  const nameImages = useNameImages();
  // Preload every image in the viewer's deck the moment we have the deck
  // list, so drawing feels instant instead of waiting on Scryfall. Only for
  // the local player — opponents' hand cards never reveal their face, so
  // burning bandwidth on their images would be wasted.
  useEffect(() => {
    if (!isSelf || deckCards.length === 0) {
      return;
    }
    for (const c of deckCards) {
      if (c.sideboard) {
        continue;
      }
      const img = new Image();
      const url = deckCardImageUrl(c, artPacks);
      if (url !== PENDING_CARD_IMAGE_URL) {
        img.src = url;
      }
    }
    // nameImages: a name that resolves since the last pass gets its picture preloaded.
  }, [isSelf, deckCards, artPacks, nameImages]);

  // Prefetch every deck card's metadata (`type_line` for hand
  // double-click auto-routing + `power`/`toughness` for the P/T pill
  // on the battlefield). The .cod XML we upload doesn't carry either,
  // so we backfill from the Dexie card DB (Cockatrice XML import) and
  // fall back to Scryfall on miss. Cached by card name because that's
  // what both consumers have cheaply available.
  // Card metadata cache keyed by name. Consumed by:
  //   • Battlefield P/T pills (typeLine + pt).
  //   • Card context menu's currentPT fallback.
  // The .cod XML we upload doesn't carry these fields, so we backfill
  // from the Dexie card DB (Cockatrice XML import) and fall back to
  // Scryfall on miss.
  const [cardMetaByName, setCardMetaByName] = useState<Map<string, SeatCardMeta>>(() => new Map());
  // An empty lookup is not a final answer: a Scryfall fetch that failed (offline, rate limited) must
  // not hide the card for the rest of the session. Such a name is looked up once more the next time
  // it is seen, then left alone so a card the catalog truly does not know is not fetched on every
  // board change. (The click-to-play path retries the same way, on demand.)
  const emptyLookups = useRef(new Map<string, number>());
  const MAX_EMPTY_LOOKUPS = 2;
  const needsLookup = (name: string): boolean => {
    const meta = cardMetaByName.get(name);
    if (hasCardFacts(meta)) {
      return false;
    }
    return (emptyLookups.current.get(name) ?? 0) < MAX_EMPTY_LOOKUPS;
  };
  const rememberLookup = (name: string, meta: SeatCardMeta): void => {
    if (!hasCardFacts(meta)) {
      emptyLookups.current.set(name, (emptyLookups.current.get(name) ?? 0) + 1);
    }
  };
  // Resolved token records (full LookupResult per token) keyed by
  // TOKEN name. Populated as battlefield cards' related lists land —
  // see the tokenMetaByName effect below. Tokens are just cards to
  // Scryfall, so we reuse `lookupCard` (which hits Dexie's
  // scryfallCache first, network second) to enrich them. The map
  // stores `LookupResult` so downstream can read power/toughness/
  // colors/printings directly.
  const [tokenMetaByName, setTokenMetaByName] = useState<
    Map<string, LookupResult>
  >(() => new Map());

  /**
   * Resolve the per-face image URL for a card whose current wire
   * name matches one face of a multi-faced record cached in
   * cardMetaByName. Returns undefined for single-face cards or when
   * the lookup effect hasn't populated the DFC yet — Card.tsx
   * gracefully falls back to its default scryfallId-composed URL in
   * that case.
   *
   * Motivation: after a DFC transform (Command_CreateToken with
   * target_mode=TRANSFORM_INTO, Cockatrice-style), the server sets
   * the new card's providerId to the SOURCE card's Scryfall id
   * (Cockatrice's player_actions.cpp:1204 keeps the source's
   * providerId). Scryfall's `/cards/<id>?format=image` for that id
   * always returns the FRONT face, so without a per-face override
   * the transformed card keeps rendering the front face's art.
   * This helper feeds `imageUri` into Card.tsx so the back-face
   * image loads.
   */
  const faceImageUriByFaceName = useMemo(() => {
    const index = new Map<string, string>();
    for (const meta of cardMetaByName.values()) {
      if (!meta.faces || meta.faces.length < 2) {
        continue;
      }
      for (const face of meta.faces) {
        if (face.imageUri && !index.has(face.name)) {
          index.set(face.name, face.imageUri);
        }
      }
    }
    return index;
  }, [cardMetaByName]);

  const resolveFaceImageUri = useCallback((cardName: string): string | undefined => {
    const direct = cardMetaByName.get(cardName);
    if (direct?.faces && direct.faces.length >= 2) {
      return direct.faces.find((f) => f.name === cardName)?.imageUri;
    }
    return faceImageUriByFaceName.get(cardName);
  }, [cardMetaByName, faceImageUriByFaceName]);
  useEffect(() => {
    if (!isSelf || deckCards.length === 0) {
      return;
    }
    let cancelled = false;
    // Include sideboard cards in the Scryfall metadata fetch —
    // the sideboard viewer's Group by Type / Sort by CMC / etc.
    // dropdowns need the same enrichment as the main deck view.
    // Sideboard cards were previously filtered out under the
    // assumption they wouldn't be inspected in-game.
    const uniqueNames = Array.from(
      new Set(deckCards.map((c) => c.name)),
    ).filter((name) => needsLookup(name));
    if (uniqueNames.length === 0) {
      return;
    }
    void (async () => {
      const results = await Promise.all(
        uniqueNames.map(async (name) => {
          return [name, seatCardMetaFromLookup(await lookupCard(name))] as const;
        }),
      );
      if (cancelled) {
        return;
      }
      for (const [name, meta] of results) {
        rememberLookup(name, meta);
      }
      setCardMetaByName((prev) => {
        const next = new Map(prev);
        for (const [name, meta] of results) {
          next.set(name, meta);
        }
        return next;
      });
    })();
    return () => {
      cancelled = true;
    };
    // cardMetaByName intentionally omitted: we don't want an
    // "already-cached names" recomputation to re-enter the effect,
    // just want a re-run when the deck changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- see above
  }, [isSelf, deckCards]);

  // Fetch Scryfall metadata for cards currently on the battlefield
  // — runs for BOTH self and opponent seats. The initial deck-
  // driven lookup above (gated to `isSelf` because opponent decks
  // aren't wired) only ever populates the local player's own card
  // names, so opponent creatures had no printed-PT fallback and
  // rendered without their P/T pill. This effect closes that gap by
  // enriching whatever appears on the battlefield right now, so an
  // opponent's Grizzly Bears reads "2/2" the same as one you cast
  // yourself. Skipped when the deck-driven effect above already
  // covered the name (has-check). The stack, graveyard, exile and open
  // zone views are enriched too, so their card menus offer "View related
  // cards" for an opponent's cards as well.
  useEffect(() => {
    // A copy's original too: the Copy menu item makes that card.
    const originals = battlefieldCards.flatMap((c) => (c.copyOf && !c.faceDown ? [{ name: c.copyOf }] : []));
    const visible = [battlefieldCards, originals, ...otherVisibleCards].flat();
    if (visible.length === 0) {
      return;
    }
    let cancelled = false;
    const uniqueNames = Array.from(
      new Set(visible.map((c) => c.name)),
    ).filter((name) => name && needsLookup(name));
    if (uniqueNames.length === 0) {
      return;
    }
    void (async () => {
      const results = await Promise.all(
        uniqueNames.map(async (name) => {
          return [name, seatCardMetaFromLookup(await lookupCard(name))] as const;
        }),
      );
      if (cancelled) {
        return;
      }
      for (const [name, meta] of results) {
        rememberLookup(name, meta);
      }
      setCardMetaByName((prev) => {
        const next = new Map(prev);
        for (const [name, meta] of results) {
          next.set(name, meta);
        }
        return next;
      });
    })();
    return () => {
      cancelled = true;
    };
    // cardMetaByName intentionally omitted for the same reason as
    // the deck-driven effect above.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- see above
  }, [battlefieldCards, otherVisibleCards]);

  // Resolve related-card metadata for every parent card that has a
  // related list. Powers the "Token: …" right-click menu items
  // (Cockatrice's addRelatedCardActions, card_menu.cpp:407-479).
  //
  // Scryfall `all_parts` entries carry each token's exact `scryfallId`,
  // which we fetch via `lookupCardsByIds` and key by `scryfallId` so
  // distinct tokens sharing a name (e.g. 3/3 vs 6/3 vs 6/6 Beast) never
  // collide with each other or with a name-keyed `cards.xml` entry.
  // Entries without a `scryfallId` (or whose id fetch misses, e.g.
  // offline) fall back to name-based `lookupCards`.
  //
  // Runs whenever cardMetaByName grows (new card seen with related
  // list). Skips keys already resolved so re-runs are cheap.
  useEffect(() => {
    const neededById = new Map<string, RelatedCardRef>();
    const neededByName = new Set<string>();
    for (const meta of cardMetaByName.values()) {
      if (!meta.related) {
        continue;
      }
      for (const ref of meta.related) {
        const key = ref.scryfallId ?? ref.name;
        if (tokenMetaByName.has(key)) {
          continue;
        }
        if (ref.scryfallId) {
          if (!neededById.has(ref.scryfallId)) {
            neededById.set(ref.scryfallId, ref);
          }
        } else {
          neededByName.add(ref.name);
        }
      }
    }
    if (neededById.size === 0 && neededByName.size === 0) {
      return;
    }
    let cancelled = false;
    void (async () => {
      const idKeys = Array.from(neededById.keys());
      const byIdResults = idKeys.length > 0 ? await lookupCardsByIds(idKeys) : new Map<string, LookupResult>();
      if (cancelled) {
        return;
      }
      const namesToFetch = new Set(neededByName);
      for (const [id, ref] of neededById) {
        if (!byIdResults.has(id)) {
          namesToFetch.add(ref.name);
        }
      }
      const uniqueNames = Array.from(namesToFetch);
      const byNameResults = uniqueNames.length > 0 ? await lookupCards(uniqueNames) : new Map<string, LookupResult>();
      if (cancelled) {
        return;
      }
      setTokenMetaByName((prev) => {
        const next = new Map(prev);
        // Always cache the answer (even `source: "unknown"`) so we
        // don't re-issue the lookup for a ref we already tried.
        for (const [id, ref] of neededById) {
          const r = byIdResults.get(id) ?? byNameResults.get(ref.name);
          next.set(
            id,
            r ?? { found: false, source: 'unknown', name: ref.name, printings: [] },
          );
        }
        for (const name of neededByName) {
          const r = byNameResults.get(name);
          next.set(
            name,
            r ?? { found: false, source: 'unknown', name, printings: [] },
          );
        }
        return next;
      });
    })();
    return () => {
      cancelled = true;
    };
    // tokenMetaByName intentionally omitted — its own updates would
    // otherwise re-enter the effect. Re-runs when cardMetaByName
    // gains new entries with related lists.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- see above
  }, [cardMetaByName]);

  // Tokens the server made from a script carry no provider id. Their
  // art comes from a Scryfall token printing whose name, P/T, colours
  // and rules text are most like what the server sent (first seen per
  // card, so later counters or notes don't swap the art); when no token
  // has the name the card is drawn as a generated token, never as a
  // real card of that name.
  const tokenIdentities = useRef(new Map<string, TokenIdentity>());
  const [tokenArtByKey, setTokenArtByKey] = useState<Map<string, string | null>>(() => new Map());
  const identityOf = useCallback((c: BattlefieldCardViewModel): TokenIdentity | undefined => {
    if (!isUnprintedToken(c)) {
      return undefined;
    }
    // By owner too: another player's attached token can have the id of one of this board's own.
    const cardKey = `${c.ownerPlayerId ?? ''}:${c.id}`;
    const known = tokenIdentities.current.get(cardKey);
    if (known && known.name === c.name) {
      return known;
    }
    const identity: TokenIdentity = { name: c.name, pt: c.pt ?? '', color: c.color ?? '', annotation: c.annotation ?? '',
      ...(c.types ? { types: c.types } : {}) };
    tokenIdentities.current.set(cardKey, identity);
    return identity;
  }, []);
  useEffect(() => {
    const wanted = new Map<string, TokenIdentity>();
    for (const c of battlefieldCards) {
      const identity = identityOf(c);
      const key = identity && tokenIdentityKey(identity);
      if (identity && key && !tokenArtByKey.has(key)) {
        wanted.set(key, identity);
      }
    }
    if (wanted.size === 0) {
      return;
    }
    let cancelled = false;
    void Promise.all([...wanted].map(async ([key, identity]) => [key, await resolveTokenArt(identity)] as const))
      .then((results) => {
        if (cancelled) {
          return;
        }
        setTokenArtByKey((prev) => {
          const next = new Map(prev);
          for (const [key, id] of results) {
            next.set(key, id);
          }
          return next;
        });
      });
    return () => {
      cancelled = true;
    };
    // tokenArtByKey intentionally omitted: its own updates would re-enter the effect.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- see above
  }, [battlefieldCards, identityOf]);
  const tokenArtFor = useCallback((c: BattlefieldCardViewModel): TokenArt | undefined => {
    const identity = identityOf(c);
    if (!identity) {
      return undefined;
    }
    const id = tokenArtByKey.get(tokenIdentityKey(identity));
    if (id === null && !c.tokenScript && !isTokenName(c.name)) {
      return undefined; // no token has this name: a token made as a copy of a real card, which draws as that card
    }
    return { scryfallId: id ?? undefined, basePT: identity.pt || undefined };
  }, [identityOf, tokenArtByKey]);

  const describeCard = useCallback((cardName: string): FilterableCard => {
    const meta = cardMetaByName.get(cardName);
    return {
      name: cardName,
      typeLine: meta?.typeLine,
      cmc: meta?.cmc,
      colors: meta?.colors,
      power: meta?.power,
      toughness: meta?.toughness,
    };
  }, [cardMetaByName]);

  const currentTokenMetaByName = useMemo(() => {
    const next = new Map<string, LookupResult>();
    for (const [key, meta] of tokenMetaByName) {
      const { pinnedPrintingId: _stalePin, ...withoutPin } = meta;
      const pinnedPrintingId = cardOverride(cardDataPreferences.value?.cardOverrides, meta.name);
      next.set(key, pinnedPrintingId ? { ...withoutPin, pinnedPrintingId } : withoutPin);
    }
    return next;
  }, [tokenMetaByName, cardDataPreferences.value]);

  return {
    cardMetaByName,
    setCardMetaByName,
    tokenMetaByName: currentTokenMetaByName,
    resolveFaceImageUri,
    tokenArtFor,
    describeCard,
  };
}
