import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CostPart, GameCommands } from '@autotrice/sockatrice';
import { ServerInfo_CardMana_Refusal } from '@autotrice/sockatrice/generated';
import { usePreference } from '@app/hooks';
import { isOwnBoardCard } from '../../../utils/boardCardKey';
import { cardMetaFor } from '../../battlefield/Battlefield/tokenScriptMeta';
import { shownFaceName } from '../../context-menus/CardContextMenu/castFaces';
import type { LandManaContext, ManaColorCode } from '../SeatCard/manaIndicators';
import {
  costlyManaPositions,
  freeManaAbilityFor,
  grantInDoubt,
  grantsPlainMana,
  manaMustDiffer,
  mayHaveGrantedMana,
  paidManaPositions,
  resolveLandTapSideEffect,
  hasPaidTapManaAbility,
  manaMaySplit,
  metaWithoutPaidMana,
  hasSacrificeManaAbility,
  hasSelfSacrificeManaAbility,
  hasUnmodelledTapMana,
  resolveManaRestrictionNote,
  resolveTapManaEntries,
  type LandTapSideEffect,
} from '../SeatCard/legacyManaFallback';
import {
  serverListsPaidMana,
  serverPlainTap,
  serverTapOption,
  serverTapsOnlyForMana,
  usedByTap,
  type ServerTapOption,
} from '../SeatCard/serverMana';
import type {
  BattlefieldCardViewModel,
  ManaSymbol,
  PlayerCounterCommands,
  PlayerCounterViewModel,
} from './playerBoard.types';

export interface ManaChoiceOptionDetail {
  color: ManaColorCode;
  abilityIndex?: number;
  /** Key of a granted mana ability; wins over `abilityIndex` on the server. */
  abilityKey?: string;
  amount?: number;
  selfDamage?: number;
  lifeCost?: number;
  sacrificesSelf?: boolean;
  triggerDamage?: number;
  /** MANA-SAC: the option also sacrifices a permanent you pick (the cost's words, e.g. "Creature"). */
  sacrificeCost?: string;
  /** Structured parts of `sacrificeCost` (`Response_TapForMana.Option.sacrifice_cost_parts`). */
  sacrificeCostParts?: readonly CostPart[];
}

/** MANA-SAC: a permanent the server says a sacrifice cost may take. */
export interface SacrificeCandidate {
  cardId: number;
  name: string;
}

/**
 * A restriction the pool counters cannot carry (they are plain counters). Shown beside the pool
 * while the mana is still there, and dropped when that colour's pool empties.
 */
export interface ManaPoolNote {
  /** The producing card's own clause, e.g. "Spend this mana only to cast creature spells." */
  text?: string;
  /** The server added the mana but could not track its restriction (plan-mana-costs.md). */
  notTracked?: boolean;
}

/** Ties together the choices queued for the other selected lands of one radial multi-land pick. */
export interface ManaChoiceBatch {
  id: number;
  /** The colour picked on the clicked land (or last picked on a queued one), offered as the same-for-all shortcut. */
  suggestedColor?: ManaColorCode;
}

export interface ManaChoiceRequest {
  cardId: string;
  cardName: string;
  options: readonly ManaColorCode[];
  amount: number;
  /**
   * Combination mana (filter lands, "in any combination" sources): the colors picked so far,
   * one per mana. The choice resolves on the last pick.
   */
  picks?: ManaColorCode[];
  /** The mana may be split among `options`; only then is each mana picked separately. */
  combination?: boolean;
  /** Each mana must be another color ("two mana of different colors"), so a color picked is not offered again. */
  distinct?: boolean;
  optionDetails?: readonly ManaChoiceOptionDetail[];
  sideEffect?: LandTapSideEffect;
  /** The producing card's "spend this mana only ..." clause, kept with the pick. */
  restriction?: string;
  /**
   * Storage/variable-counter mana: pick X (0..max) before the colour. `counterId` is the card
   * counter the cost removes; `available` is its value when the permanent was tapped.
   */
  x?: {
    max: number;
    available: number;
    counterId?: number;
    counterType?: string;
    /** Every counter entity the cost may remove from (the removed amount is spread over them). */
    counters?: readonly { id: number; value: number }[];
    /** X may be split among the options ("in any combination"). */
    combination?: boolean;
  };
  /**
   * Storage land: the counter removal this pick pays for. It is applied only when the pick's mana
   * is granted, so a dismissed colour prompt keeps the counters. Picks from one X choice share
   * `counters`, whose values shrink as each pick is granted.
   */
  xCounter?: {
    cardId: number;
    amount: number;
    counters: { id: number; value: number }[];
  };
  /** Set when the options came from the server; the pick is sent back to it instead of added here. */
  server?: { abilityIndex: number; card: BattlefieldCardViewModel; abilityKey?: string };
  /**
   * MANA-SAC: instead of a colour, pick the permanent to sacrifice; it is sent back with `choice` (the colour, if
   * one was already picked).
   */
  sacrifice?: {
    candidates: readonly SacrificeCandidate[];
    choice?: readonly string[];
    cost?: string;
    costParts?: readonly CostPart[];
  };
  /**
   * cockatrice-commander#1164: instead of a colour, pick the mana (letters, `'U'`) that pays the ability's own cost;
   * it is sent back with the colour and sacrifice already picked.
   */
  spend?: { options: readonly string[]; choice?: readonly string[]; sacrificeCardId?: number };
  /** Set on the choices queued for the other selected lands of one radial pick. */
  batch?: ManaChoiceBatch;
  /** Derived for the active choice: a colour every remaining choice in its batch can pick for free. */
  sameAllColor?: ManaColorCode;
}

const MANA_LETTERS: readonly ManaColorCode[] = ['W', 'U', 'B', 'R', 'G', 'C'];

/**
 * What was picked before the tap (the radial menu), so the tap adds it instead of asking in the dock: a colour, and
 * for a source that asks more, the rest of the answers. A choice the pick cannot make (a sacrifice, which mana pays
 * the ability's cost: the server only offers those once the tap is sent) is still asked in the dock.
 */
export interface LandManaPick {
  color: ManaColorCode;
  /** The ability picked: its index in `resolveTapManaEntries` (the client heuristic). */
  entryIndex: number;
  /** One colour per mana, in order (a filter land's two mana, X mana split among colours): the dock's per-mana slots. */
  picks?: readonly ManaColorCode[];
  /** Every colour the picked ability adds at once ("Add {W}{B}."); absent when it adds only the picked one. */
  makes?: readonly ManaColorCode[];
  /** Storage land: the X picked (0..max), as the dock's X picker would answer. */
  x?: number;
  /** Picked for this card along with another one: only while it costs nothing more; otherwise the player is asked. */
  freeOnly?: boolean;
  /** An ability from the server's summary (`entryIndex` is then unused): the tap names it. */
  ability?: { index: number; key: string };
}

/**
 * Combination mana: several mana, each picked from several options (a filter land asks once per
 * mana). "Any one color" sources are a single pick of `amount`, and the X/sacrifice/spend pickers
 * keep their own flow.
 */
export function isPerManaChoice(choice: ManaChoiceRequest): boolean {
  return choice.combination === true
    && choice.amount > 1
    && (choice.options.length > 1 || choice.distinct === true)
    && !choice.x
    && !choice.sacrifice
    && !choice.spend
    // The X picker already decided how much of one colour a non-combination storage land makes.
    && !choice.xCounter;
}

/** Whether `choice` can be answered with `color` as a plain, free colour pick (no X, sacrifice, extra cost or split). */
function acceptsBatchColor(choice: ManaChoiceRequest, color: ManaColorCode): boolean {
  if (choice.x || choice.xCounter || choice.sacrifice || choice.spend || isPerManaChoice(choice)) {
    return false;
  }
  if (!choice.options.includes(color)) {
    return false;
  }
  const detail = choice.optionDetails?.find((d) => d.color === color);
  if (detail
    && (detail.selfDamage || detail.lifeCost || detail.triggerDamage || detail.sacrificesSelf || detail.sacrificeCost)) {
    return false;
  }
  const eff = choice.sideEffect;
  if (eff?.lifeLossAmount && (eff.lifeLossOn === 'any' || (eff.lifeLossOn === 'colored' && color !== 'C'))) {
    return false;
  }
  return true;
}

/**
 * The active choice's same-for-all colour: the batch's suggested colour when the active choice and every remaining
 * choice of that batch can pick it for free, and at least one other choice of the batch is still waiting.
 */
function sameAllColorFor(queue: readonly ManaChoiceRequest[]): ManaColorCode | undefined {
  const active = queue[0];
  const batch = active?.batch;
  const color = batch?.suggestedColor;
  if (!active || !batch || !color || !acceptsBatchColor(active, color)) {
    return undefined;
  }
  const siblings = queue.filter((choice, index) => index > 0 && choice.batch?.id === batch.id);
  return siblings.length > 0 && siblings.every((choice) => acceptsBatchColor(choice, color)) ? color : undefined;
}

/**
 * Tap for mana on the server (games with automated card effects). The server taps the permanent and
 * adds the mana through ordinary counter events; the client keeps no pool of its own.
 */
export interface ServerManaCommands {
  tapForMana(
    cardId: number,
    abilityIndex: number,
    choice: readonly string[] | undefined,
    onResult: (result: GameCommands.TapForManaResult) => void,
    sacrificeCardId?: number,
    /** Key of a granted mana ability; wins over `abilityIndex` on the server. */
    abilityKey?: string,
    /** cockatrice-commander#1164: the mana (letters, `'U'`) that pays the ability's own cost. */
    spend?: string,
  ): void;
  undoMana(): void;
  /** Taps by hand (the ordinary setTapped), for a land the server leaves to the player. */
  tapByHand(cardIds: number[]): void;
}

/** What a card with abilities that cost mana makes without them. */
interface UnpaidMana {
  colors: readonly ManaColorCode[];
  /** The mana one tap makes, per colour. */
  amounts: ReadonlyMap<ManaColorCode, number>;
}

/** Null when the card's paid abilities are no choice of their own (`metaWithoutPaidMana`). */
function unpaidManaOf(card: BattlefieldCardViewModel, ctx: LandManaContext): UnpaidMana | null {
  const meta = metaWithoutPaidMana(card, cardMetaFor(card, ctx.cardMetaByName), ctx);
  if (!meta) {
    return null;
  }
  const amounts = new Map<ManaColorCode, number>();
  for (const { isBonus, production } of resolveTapManaEntries(card, meta, ctx)) {
    if (!isBonus) {
      production.options.forEach((color) => amounts.set(color, production.amount));
    }
  }
  return { colors: MANA_LETTERS.filter((color) => amounts.has(color)), amounts };
}

/** The same for the abilities of a server summary that can be used now. */
function manaOfOptions(options: readonly ServerTapOption[]): UnpaidMana {
  const amounts = new Map<ManaColorCode, number>();
  for (const option of options.filter((o) => o.refusal === ServerInfo_CardMana_Refusal.NONE)) {
    option.produces.forEach((color) => amounts.set(color, option.amount));
  }
  return { colors: MANA_LETTERS.filter((color) => amounts.has(color)), amounts };
}

export interface UseLandTapManaArgs {
  isSelf: boolean;
  manaCounters: Partial<Record<ManaSymbol, { id: number; count: number }>> | undefined;
  lifeCounter?: PlayerCounterViewModel['life'];
  counterCommands: PlayerCounterCommands;
  landManaContext: LandManaContext;
  onSay?: (message: string) => void;
  /** Present only for the local player in a game with automated card effects. */
  serverMana?: ServerManaCommands | null;
  /**
   * Changes whenever the turn, the active player or the phase changes (a mana pool empties between steps). The undo
   * record goes with it.
   */
  stepKey?: string;
  /** The server lists a card's abilities (`Command_QueryCardSupport`), so the pop-out can show those that cost mana. */
  listsAbilities?: boolean;
  /** The server did not offer the free ability that was picked, so nothing was tapped or added. */
  onManaNotOffered?: (cardName: string) => void;
  /** This seat's battlefield, to see the undoable card untap. */
  battlefield?: readonly Pick<BattlefieldCardViewModel, 'id' | 'ownerPlayerId' | 'tapped'>[];
}

export function useLandTapMana({
  isSelf,
  manaCounters,
  lifeCounter,
  counterCommands,
  landManaContext,
  onSay,
  serverMana,
  stepKey,
  listsAbilities = false,
  onManaNotOffered,
  battlefield,
}: UseLandTapManaArgs) {
  // Off, tapping a land keeps the client heuristic (and taps by hand) instead of asking the server.
  const payCostsAutomatically = usePreference('payCostsAutomatically');
  // The server pays an ability's mana cost and the pop-out lists that ability by itself, so a tap that names no ability
  // means the others: it never turns into the paid one.
  const paidManaApart = !!serverMana && isSelf && payCostsAutomatically && listsAbilities;
  const [queue, setQueue] = useState<ManaChoiceRequest[]>([]);
  const [lastServerMana, setLastServerMana] = useState<{ cardId: string; cardName: string } | null>(null);
  // Restrictions the pool counters cannot keep, per colour, while that colour has mana.
  const [poolNotes, setPoolNotes] = useState<Partial<Record<ManaColorCode, ManaPoolNote>>>({});
  const manaCountersRef = useRef(manaCounters);
  manaCountersRef.current = manaCounters;
  // Restrictions whose mana counter event has not reached the pool yet.
  const pendingPoolNotesRef = useRef<{ before: number[]; note: ManaPoolNote }[]>([]);

  const addPoolNote = useCallback((colors: readonly ManaColorCode[], note: ManaPoolNote) => {
    if (colors.length === 0 || (!note.text && !note.notTracked)) {
      return;
    }
    setPoolNotes((prev) => {
      const next = { ...prev };
      let changed = false;
      for (const color of colors) {
        const old = next[color];
        const text = note.text ?? old?.text;
        const notTracked = note.notTracked || old?.notTracked ? true : undefined;
        if (old?.text === text && old?.notTracked === notTracked) {
          continue;
        }
        next[color] = { ...(text ? { text } : {}), ...(notTracked ? { notTracked } : {}) };
        changed = true;
      }
      return changed ? next : prev;
    });
  }, []);

  // The counters are the pool: when a colour empties (spent, undone, turn change), its note goes too.
  const poolCountsKey = MANA_LETTERS.map((color) => manaCounters?.[color]?.count ?? 0).join(',');
  const lastPoolCountsRef = useRef<number[]>([]);
  useEffect(() => {
    const now = poolCountsKey.split(',').map(Number);
    const last = lastPoolCountsRef.current;
    lastPoolCountsRef.current = now;
    // Mana left the pool (spent on something, emptied, undone): the last tap is no longer the thing to undo. The total,
    // not each colour: a filter land pays from the pool and adds more in the same tap.
    const total = (counts: number[]) => counts.reduce((sum, n) => sum + (n || 0), 0);
    if (total(now) < total(last)) {
      setLastServerMana(null);
    }
    setPoolNotes((prev) => {
      let changed = false;
      const next = { ...prev };
      MANA_LETTERS.forEach((color, i) => {
        if ((last[i] ?? 0) > 0 && (now[i] ?? 0) === 0 && next[color]) {
          delete next[color];
          changed = true;
        }
      });
      return changed ? next : prev;
    });
    // A server tap's note waits for the counter event: badge only the colours the pool gained.
    const pending = pendingPoolNotesRef.current;
    if (pending.length > 0) {
      const unresolved: typeof pending = [];
      for (const entry of pending) {
        const added = MANA_LETTERS.filter((color, i) => (now[i] ?? 0) > (entry.before[i] ?? 0));
        if (added.length > 0) {
          addPoolNote(added, entry.note);
        } else {
          unresolved.push(entry);
        }
      }
      pendingPoolNotesRef.current = unresolved;
    }
  }, [poolCountsKey, addPoolNote]);

  /** Storage land: take the counters a granted pick pays for, spreading the amount over its entities. */
  const removeXCounters = useCallback(
    (removal: NonNullable<ManaChoiceRequest['xCounter']>) => {
      let toRemove = removal.amount;
      const entries: { cardId: number; counterId: number; value: number }[] = [];
      for (const counter of removal.counters) {
        const removed = Math.min(counter.value, toRemove);
        if (removed > 0) {
          counter.value -= removed;
          toRemove -= removed;
          entries.push({ cardId: removal.cardId, counterId: counter.id, value: counter.value });
        }
      }
      if (entries.length > 0) {
        counterCommands.setCardCounters(entries);
      }
    },
    [counterCommands],
  );

  // The client heuristic: today's behaviour, and the fallback when the server does not model an ability.
  const tapByClient = useCallback(
    (
      tappedCards: readonly BattlefieldCardViewModel[],
      picks?: ReadonlyMap<string, LandManaPick>,
      batch?: ManaChoiceBatch,
    ) => {
      if (!isSelf || !manaCounters || tappedCards.length === 0) {
        return;
      }

      const immediate = new Map<ManaColorCode, number>();
      const choices: ManaChoiceRequest[] = [];
      let totalLifeLoss = 0;

      for (const card of tappedCards) {
        if (card.faceDown) {
          continue;
        }
        const meta = cardMetaFor(card, landManaContext.cardMetaByName);
        const sideEffect = resolveLandTapSideEffect(shownFaceName(card), meta);
        if (sideEffect?.lifeLossOn === 'any' && sideEffect.lifeLossAmount) {
          totalLifeLoss += sideEffect.lifeLossAmount;
        }
        const restriction = resolveManaRestrictionNote(card, meta) ?? undefined;
        const note = (colors: readonly ManaColorCode[]) => {
          if (restriction) {
            addPoolNote(colors, { text: restriction });
          }
        };

        const unpaidMeta = paidManaApart ? metaWithoutPaidMana(card, meta, landManaContext) : null;
        const entries = resolveTapManaEntries(card, unpaidMeta ?? meta, landManaContext);
        if (entries.length === 0) {
          continue;
        }

        // A colour picked up front (the radial menu): only that ability runs (Aura bonus mana still does). A pick the
        // board no longer matches (the abilities changed since the menu opened) is dropped, so the dock asks instead.
        const rawPick = picks?.get(card.id);
        const pickedEntry = rawPick ? entries[rawPick.entryIndex] : undefined;
        const pick = rawPick && pickedEntry && !pickedEntry.isBonus && pickedEntry.production.options.includes(rawPick.color)
          ? rawPick
          : undefined;
        for (const [entryIndex, entry] of entries.entries()) {
          if (pick && !entry.isBonus && entryIndex !== pick.entryIndex) {
            continue;
          }
          const prod = entry.production;
          if (prod.amount <= 0) {
            continue;
          }
          const options = prod.options.filter((color) => manaCounters[color] != null);
          if (options.length === 0) {
            continue;
          }
          const entrySideEffect = entry.isBonus ? null : sideEffect;
          const chosen = pick && !entry.isBonus && options.includes(pick.color) ? pick.color : null;

          if (entry.counterMana && pick?.x !== undefined) {
            // X (and, when it may be split, a colour per mana) was answered in the pop-out: do what the dock does once
            // its X and colour picks are in.
            const { maxX, counterId, counters: entryCounters } = entry.counterMana;
            const x = Math.max(0, Math.min(Math.trunc(pick.x), maxX));
            const cardId = Number(card.id);
            const counters = x > 0 && Number.isFinite(cardId)
              ? (entryCounters?.length ? entryCounters : counterId != null ? [{ id: counterId, value: maxX }] : [])
                .map((counter) => ({ ...counter }))
              : [];
            if (x <= 0) {
              continue;
            }
            // A colour picked up front leaves the dock one colour to grant, unless X may be split among them.
            const grantable = chosen && !entry.counterMana.combination ? [chosen] : options;
            const only = grantable.length === 1 ? grantable[0] : null;
            if (only) {
              const counter = manaCounters[only];
              if (counter) {
                counterCommands.increment(counter.id, x);
                if (counters.length > 0) {
                  removeXCounters({ cardId, amount: x, counters });
                }
              }
              note([only]);
              continue;
            }
            // More than one colour: the picks are granted as the dock grants them, one choice (X mana of the colour)
            // or one per mana when X may be split.
            const grants: { color: ManaColorCode; amount: number }[] = entry.counterMana.combination
              ? (pick.picks ?? []).map((color) => ({ color, amount: 1 }))
              : [{ color: pick.color, amount: x }];
            for (const grant of grants) {
              const counter = manaCounters[grant.color];
              if (!counter) {
                continue;
              }
              counterCommands.increment(counter.id, grant.amount);
              if (counters.length > 0) {
                removeXCounters({ cardId, amount: grant.amount, counters });
              }
              note([grant.color]);
              if (entrySideEffect?.lifeLossOn === 'colored' && entrySideEffect.lifeLossAmount && grant.color !== 'C' && lifeCounter) {
                counterCommands.increment(lifeCounter.id, -entrySideEffect.lifeLossAmount);
              }
              if (entrySideEffect?.chatNote) {
                onSay?.(entrySideEffect.chatNote);
              }
            }
            continue;
          }

          if (entry.counterMana) {
            // Storage land: choose how many counters to turn into mana, never drain them all. A colour picked up
            // front leaves only X to ask, unless X may be split among the colours.
            choices.push({
              cardId: card.id,
              cardName: entry.sourceName,
              options: chosen && !entry.counterMana.combination ? [chosen] : options,
              amount: entry.counterMana.maxX,
              x: {
                max: entry.counterMana.maxX,
                available: entry.counterMana.maxX,
                ...(entry.counterMana.counterId != null ? { counterId: entry.counterMana.counterId } : {}),
                ...(entry.counterMana.counterType ? { counterType: entry.counterMana.counterType } : {}),
                ...(entry.counterMana.counters ? { counters: entry.counterMana.counters } : {}),
                ...(entry.counterMana.combination ? { combination: true } : {}),
              },
              ...(restriction ? { restriction } : {}),
              ...(batch ? { batch } : {}),
            });
            continue;
          }

          if (prod.mode === 'all') {
            for (const color of options) {
              immediate.set(color, (immediate.get(color) ?? 0) + prod.amount);
            }
            note(options);
            if (entrySideEffect?.lifeLossOn === 'colored' && entrySideEffect.lifeLossAmount && options.some((c) => c !== 'C')) {
              totalLifeLoss += entrySideEffect.lifeLossAmount;
            }
            if (entrySideEffect?.chatNote) {
              onSay?.(entrySideEffect.chatNote);
            }
          } else if (
            pick?.picks
            && prod.combination
            && prod.amount > 1
            && pick.picks.length === prod.amount
            && pick.picks.every((color) => options.includes(color))
          ) {
            // One colour per mana, answered in the pop-out: what the dock's slots grant once the last is picked.
            const occurrences = new Map<ManaColorCode, number>();
            for (const color of pick.picks) {
              occurrences.set(color, (occurrences.get(color) ?? 0) + 1);
            }
            for (const [color, count] of occurrences) {
              immediate.set(color, (immediate.get(color) ?? 0) + count);
              note([color]);
              if (entrySideEffect?.lifeLossOn === 'colored' && entrySideEffect.lifeLossAmount && color !== 'C') {
                totalLifeLoss += entrySideEffect.lifeLossAmount;
              }
            }
            if (entrySideEffect?.chatNote) {
              onSay?.(entrySideEffect.chatNote);
            }
          } else if (options.length === 1 || (chosen && !(prod.combination && prod.amount > 1))) {
            const only = chosen ?? options[0];
            const made = chosen && pick?.makes ? pick.makes : [only];
            for (const letter of made) {
              immediate.set(letter, (immediate.get(letter) ?? 0) + prod.amount);
            }
            note(made);
            if (entrySideEffect?.lifeLossOn === 'colored' && entrySideEffect.lifeLossAmount && only !== 'C') {
              totalLifeLoss += entrySideEffect.lifeLossAmount;
            }
            if (entrySideEffect?.chatNote) {
              onSay?.(entrySideEffect.chatNote);
            }
          } else {
            const optionDetails: ManaChoiceOptionDetail[] | undefined = entrySideEffect?.lifeLossAmount
              ? options.map((color) => {
                if (entrySideEffect.lifeLossOn === 'any') {
                  return { color, triggerDamage: entrySideEffect.lifeLossAmount };
                }
                if (entrySideEffect.lifeLossOn === 'colored' && color !== 'C') {
                  return { color, selfDamage: entrySideEffect.lifeLossAmount };
                }
                return { color };
              })
              : undefined;
            choices.push({
              cardId: card.id,
              cardName: entry.sourceName,
              options,
              amount: prod.amount,
              ...(prod.combination ? { combination: true } : {}),
              ...(optionDetails ? { optionDetails } : {}),
              ...(entrySideEffect ? { sideEffect: entrySideEffect } : {}),
              ...(restriction ? { restriction } : {}),
              ...(batch ? { batch } : {}),
            });
          }
        }
      }

      for (const [color, delta] of immediate.entries()) {
        const counter = manaCounters[color];
        if (counter) {
          counterCommands.increment(counter.id, delta);
        }
      }

      if (totalLifeLoss > 0 && lifeCounter) {
        counterCommands.increment(lifeCounter.id, -totalLifeLoss);
      }

      if (choices.length > 0) {
        setQueue((prev) => prev.concat(choices));
      }
    },
    [isSelf, manaCounters, lifeCounter, counterCommands, landManaContext, paidManaApart, onSay, addPoolNote, removeXCounters],
  );
  // Server answers arrive later; they use the latest board, not the one at tap time.
  const tapByClientRef = useRef(tapByClient);
  tapByClientRef.current = tapByClient;
  const landManaContextRef = useRef(landManaContext);
  landManaContextRef.current = landManaContext;
  const paidManaApartRef = useRef(paidManaApart);
  paidManaApartRef.current = paidManaApart;
  const onManaNotOfferedRef = useRef(onManaNotOffered);
  onManaNotOfferedRef.current = onManaNotOffered;

  const sendServerTap = useCallback(
    (
      server: ServerManaCommands,
      card: BattlefieldCardViewModel,
      abilityIndex: number,
      choice?: readonly string[],
      sacrificeCardId?: number,
      abilityKey?: string,
      spend?: string,
      /** Colour picked up front: when the server asks for the colour, answer with it instead of asking the player. */
      pick?: LandManaPick,
      /** Group for a colour choice queued by the server for another selected land of one radial pick. */
      batch?: ManaChoiceBatch,
      /** Name no ability, even when the client could: the server said the one named is not there. */
      ask = false,
    ) => {
      const hasServerSummary = !!card.serverMana && !card.serverMana.unmodelled;
      // What the client would add by itself is not what an ability that costs mana makes: that cost is still unpaid.
      const namesPaidMana = () => !!abilityKey?.startsWith('A:')
        && (hasServerSummary
          ? serverTapOption(card.serverMana!, abilityIndex, abilityKey)?.manaCost !== ''
          : hasPaidTapManaAbility(card, cardMetaFor(card, landManaContextRef.current.cardMetaByName)));
      // With a summary, it says which abilities a tap that names none may use.
      const plainTap = hasServerSummary && abilityIndex < 0 && !abilityKey
        ? serverPlainTap(card.serverMana!, paidManaApartRef.current)
        : null;
      const unpaidMana = () => {
        if (hasServerSummary) {
          return plainTap && plainTap.apart.length > 0 ? manaOfOptions(plainTap.used) : null;
        }
        return paidManaApartRef.current && abilityIndex < 0 && !abilityKey ? unpaidManaOf(card, landManaContextRef.current) : null;
      };
      // The server lists what a card can make, granted abilities too, so the tap asks it. Without ServerInfo_CardMana,
      // when a paid ability might be picked over a free one, name the free ability instead unless a grant may be present.
      const unpaid = unpaidMana();
      const boardNow = landManaContextRef.current;
      const metaNow = cardMetaFor(card, boardNow.cardMetaByName);
      if (
        !hasServerSummary
        && abilityIndex < 0
        && !abilityKey
        && !choice
        && !ask
        && (pick || unpaid)
        && !mayHaveGrantedMana(card, metaNow, boardNow)
      ) {
        const wanted = pick ? pick.picks ?? [pick.color] : unpaid?.colors ?? [];
        const named = wanted.map((color) => freeManaAbilityFor(card, metaNow, color, boardNow));
        const [first] = named;
        const doubt = grantInDoubt(card, metaNow, boardNow);
        if (
          first
          && ((unpaid && (first.abilityKey || (first.conditional && !first.costsMore))) || (first.conditional && !doubt))
          && named.every((n) => n && n.abilityIndex === first.abilityIndex && n.abilityKey === first.abilityKey)
        ) {
          sendServerTapRef.current(server, card, first.abilityIndex, undefined, undefined, first.abilityKey, undefined, pick, batch);
          return;
        }
      }
      // The server would run an ability set apart when the others can't be used: name the one meant.
      const only = !choice && !ask && !pick ? plainTap?.only : undefined;
      if (only && (only.abilityIndex >= 0 || only.abilityKey)) {
        sendServerTapRef.current(
          server, card, only.abilityIndex, undefined, undefined, only.abilityKey || undefined, undefined, undefined, batch,
        );
        return;
      }
      const dispatch = (idx: number) => {
        const poolBefore = MANA_LETTERS.map((color) => manaCountersRef.current?.[color]?.count ?? 0);
        const onResult = (result: GameCommands.TapForManaResult) => {
          switch (result.status) {
            case 'done': {
              setLastServerMana({ cardId: card.id, cardName: card.name });
              // The server adds bonus mana from Auras itself, or answers 'unsupported' when it can't read one.
              const restriction = hasServerSummary
                ? (serverTapOption(card.serverMana!, idx, abilityKey)?.restriction
                  || card.serverMana!.abilities.find((a) => a.restriction !== '')?.restriction
                  || undefined)
                : (resolveManaRestrictionNote(card, cardMetaFor(card, landManaContextRef.current.cardMetaByName)) ?? undefined);
              if (restriction || result.restrictionNotTracked) {
                // The counters cannot carry a restriction: keep the card's clause (and the server's
                // "not tracked" warning) beside the pool until that mana is gone. Badge only the
                // colours the pool actually gained, never every possible option.
                const note: ManaPoolNote = {
                  ...(restriction ? { text: restriction } : {}),
                  ...(result.restrictionNotTracked ? { notTracked: true } : {}),
                };
                const now = MANA_LETTERS.map((color) => manaCountersRef.current?.[color]?.count ?? 0);
                const added = MANA_LETTERS.filter((color, i) => now[i] > (poolBefore[i] ?? 0));
                if (added.length > 0) {
                  addPoolNote(added, note);
                } else {
                  // The mana counter event has not reached the pool yet; the pool effect resolves it.
                  pendingPoolNotesRef.current.push({ before: poolBefore, note });
                }
              }
              return;
            }
            case 'needsChoice': {
              // Keep the granted ability's key across resends; the server may name it only now.
              const key = result.abilityKey || abilityKey;
              const board = landManaContextRef.current;
              const meta = cardMetaFor(card, board.cardMetaByName);
              // A tap that names no ability is offered every ability the server can run now. The pop-out lists those that cost
              // mana by themselves, with the cost, so only the others are asked here.
              const free = unpaidMana();
              const paidAt = !hasServerSummary && free && free.colors.length > 0 ? paidManaPositions(card, meta) : new Set<number>();
              const isApart = (index: number, optionKey: string | undefined) => (plainTap
                ? plainTap.apart.some((o) => o.abilityIndex === index && o.abilityKey === (optionKey ?? ''))
                : !optionKey && paidAt.has(index));
              if (isApart(result.abilityIndex, key) && (result.spendOptions?.length || result.sacrificeCandidates?.length)) {
                onManaNotOfferedRef.current?.(card.name);
                return;
              }
              // Colours the server offers only from a paid ability.
              const onlyPaid = new Set<ManaColorCode>();
              // A colour picked up front answers for the colour once the cost is settled, when there is one to pick.
              const settled = choice?.length ? choice : pick && result.options.length > 1 ? pick.picks ?? [pick.color] : undefined;
              if (result.spendOptions && result.spendOptions.length > 0) {
                // cockatrice-commander#1164: the pool can pay the ability's own cost more than one way.
                setQueue((prev) => prev.concat({
                  cardId: card.id,
                  cardName: card.name,
                  options: [],
                  amount: result.amount,
                  server: { abilityIndex: result.abilityIndex, card, ...(key ? { abilityKey: key } : {}) },
                  spend: {
                    options: result.spendOptions!,
                    ...(settled ? { choice: settled } : {}),
                    ...(sacrificeCardId != null ? { sacrificeCardId } : {}),
                  },
                }));
                return;
              }
              if (result.sacrificeCandidates && result.sacrificeCandidates.length > 0) {
                // MANA-SAC: the server asks which permanent the cost sacrifices; the colour (if any) is kept.
                const names = new Map<string, string>();
                for (const own of landManaContextRef.current.ownBattlefield) {
                  // The candidates are this player's cards; another player's attached card can share an id with one.
                  if (own.id != null && isOwnBoardCard(own, landManaContextRef.current.ownPlayerId)) {
                    names.set(String(own.id), own.name);
                  }
                }
                const cost = result.detailedOptions?.find((opt) => opt.sacrificeCost)?.sacrificeCost;
                const costParts = result.detailedOptions?.find((opt) => opt.sacrificeCostParts?.length)?.sacrificeCostParts;
                setQueue((prev) => prev.concat({
                  cardId: card.id,
                  cardName: card.name,
                  options: [],
                  amount: result.amount,
                  server: { abilityIndex: result.abilityIndex, card, ...(key ? { abilityKey: key } : {}) },
                  sacrifice: {
                    candidates: result.sacrificeCandidates!.map((id) => ({
                      cardId: id,
                      name: names.get(String(id)) ?? `#${id}`,
                    })),
                    ...(settled ? { choice: settled } : {}),
                    ...(cost ? { cost } : {}),
                    ...(costParts ? { costParts } : {}),
                  },
                }));
                return;
              }
              const detailByColor = new Map<ManaColorCode, ManaChoiceOptionDetail>();
              const costly = hasServerSummary ? new Set<number>() : costlyManaPositions(card, meta);
              // Two abilities that make one colour: the card's own when it costs only the tap, then a granted one known to cost
              // no more and to leave the mana unrestricted, then the first in the server's order.
              const rank = (opt: GameCommands.TapForManaOption) => {
                if (isApart(opt.abilityIndex, opt.abilityKey)) {
                  return 0; // never taken itself: it stands for a free one it may hide (below)
                }
                if (opt.selfDamage > 0 || opt.lifeCost > 0 || opt.sacrificesSelf || opt.sacrificeCost) {
                  return 2;
                }
                if (hasServerSummary) {
                  const summaryOpt = serverTapOption(card.serverMana!, opt.abilityIndex, opt.abilityKey);
                  return summaryOpt?.manaCost ? 2 : 0;
                }
                if (opt.abilityKey) {
                  return grantsPlainMana(opt.abilityKey, board) ? 1 : 2;
                }
                return costly.has(opt.abilityIndex) ? 2 : 0;
              };
              if (result.detailedOptions) {
                for (const opt of [...result.detailedOptions].sort((a, b) => rank(a) - rank(b))) {
                  const color = opt.mana as ManaColorCode;
                  if (!MANA_LETTERS.includes(color) || detailByColor.has(color)) {
                    continue;
                  }
                  if (isApart(opt.abilityIndex, opt.abilityKey)) {
                    // The same mana from two abilities is listed once, for the first. One the client can name is still offered.
                    // A server with a summary lists both.
                    const amount = hasServerSummary ? undefined : free?.amounts.get(color);
                    const named = amount !== undefined ? freeManaAbilityFor(card, meta, color, board) : null;
                    if (amount !== undefined && named) {
                      const { abilityIndex: index, abilityKey: basicKey } = named;
                      detailByColor.set(color, { color, amount, abilityIndex: index, ...(basicKey ? { abilityKey: basicKey } : {}) });
                    } else {
                      onlyPaid.add(color);
                    }
                    continue;
                  }
                  detailByColor.set(color, {
                    color,
                    abilityIndex: opt.abilityIndex,
                    amount: opt.amount,
                    ...(opt.selfDamage > 0 ? { selfDamage: opt.selfDamage } : {}),
                    ...(opt.lifeCost > 0 ? { lifeCost: opt.lifeCost } : {}),
                    ...(opt.sacrificesSelf ? { sacrificesSelf: true } : {}),
                    ...(opt.triggerDamage > 0 ? { triggerDamage: opt.triggerDamage } : {}),
                    ...(opt.sacrificeCost ? { sacrificeCost: opt.sacrificeCost } : {}),
                    ...(opt.sacrificeCostParts?.length ? { sacrificeCostParts: opt.sacrificeCostParts } : {}),
                    ...(opt.abilityKey ? { abilityKey: opt.abilityKey } : {}),
                  });
                }
              }
              const offered = result.detailedOptions?.length
                ? MANA_LETTERS.filter((letter) => detailByColor.has(letter))
                : MANA_LETTERS.filter((letter) => result.options.includes(letter));
              // What the server offers is what the card can make now, granted abilities too. The card's text only sorts out
              // an answer that does not say which ability each colour comes from.
              const unpaidOptions = offered.filter((color) => free?.amounts.has(color));
              const options = result.detailedOptions?.length || unpaidOptions.length === 0 ? offered : unpaidOptions;
              const missing = (color: ManaColorCode) => onlyPaid.has(color) && !detailByColor.has(color);
              if (pick ? (pick.picks ?? [pick.color]).some(missing) : options.length === 0 && onlyPaid.size > 0) {
                // The server offers the picked mana only for the paid ability: nothing is tapped, paid or added by hand.
                onManaNotOfferedRef.current?.(card.name);
                return;
              }
              const answer: LandManaPick | undefined = pick
                // One free colour is no question, unless a granted ability may be hidden behind the paid one's colours.
                ?? (free && options.length === 1 && !free.colors.some(missing)
                  && !(onlyPaid.size > 0 && !hasServerSummary && mayHaveGrantedMana(card, meta, board))
                  ? { color: options[0], entryIndex: 0 }
                  : undefined);
              if (options.length === 0) {
                server.tapByHand([Number(card.id)]);
                // Production the client cannot model (or a card with an authoritative server summary) gets no guessed mana.
                if (!namesPaidMana() && (!card.serverMana || card.serverMana.unmodelled) && !hasUnmodelledTapMana(card, meta, board)) {
                  tapByClientRef.current([card], pick ? new Map([[card.id, pick]]) : undefined, batch);
                }
                return;
              }
              const optionDetails = detailByColor.size > 0
                ? options.map((color) => detailByColor.get(color)!)
                : undefined;
              // The server's summary says whether the picks may differ, or must. "Different colors" is picked per mana even
              // when a replacement multiplies each pick (Mana Reflection) and the summary lists no split.
              const ran = card.serverMana && serverTapOption(card.serverMana, result.abilityIndex, key);
              const restriction = hasServerSummary
                ? (ran?.restriction || undefined)
                : (resolveManaRestrictionNote(card, meta) ?? undefined);
              const combination = ran
                ? result.amount > 1 && (ran.differentColors || (ran.combination && options.length > 1))
                : manaMaySplit(card, meta, options, result.amount);
              const distinct = combination && (ran ? ran.differentColors : manaMustDiffer(card, meta, result.amount));
              const costsMore = !!pick?.freeOnly && (pick.picks ?? [pick.color]).some((color) => {
                const detail = detailByColor.get(color);
                return !!detail && !!(detail.selfDamage || detail.lifeCost || detail.triggerDamage || detail.sacrificesSelf
                  || detail.sacrificeCost);
              });
              if (
                pick?.picks
                && !costsMore
                && combination
                && result.amount > 1
                && pick.picks.length === result.amount
                && pick.picks.every((color) => options.includes(color))
              ) {
                // One colour per mana, answered in the pop-out: send them all, as the dock's last slot does.
                sendServerTapRef.current(server, card, result.abilityIndex, pick.picks, undefined, key);
                return;
              }
              if (answer && !costsMore && options.includes(answer.color) && !combination) {
                // The colour was picked up front, or is the only one to ask about: send it back as the dock's pick would
                // (chooseManaColor).
                const detail = detailByColor.get(answer.color);
                sendServerTapRef.current(
                  server,
                  card,
                  detail?.abilityIndex ?? result.abilityIndex,
                  [answer.color],
                  undefined,
                  detail?.abilityKey ?? key,
                );
                return;
              }
              setQueue((prev) => prev.concat({
                cardId: card.id,
                cardName: card.name,
                options,
                amount: result.amount,
                ...(combination ? { combination: true } : {}),
                ...(distinct ? { distinct: true } : {}),
                ...(optionDetails ? { optionDetails } : {}),
                ...(restriction ? { restriction } : {}),
                server: { abilityIndex: result.abilityIndex, card, ...(key ? { abilityKey: key } : {}) },
                ...(batch ? { batch } : {}),
              }));
              return;
            }
            case 'unsupported':
              server.tapByHand([Number(card.id)]);
              if (namesPaidMana() || (card.serverMana && !card.serverMana.unmodelled)) {
                return;
              }
              tapByClientRef.current([card], pick ? new Map([[card.id, pick]]) : undefined, batch);
              return;
            case 'refused':
              // Older servers do not accept abilityIndex = -1 ("auto"); retry once with ability 0.
              if (idx < 0 && result.reason === 'no such mana ability') {
                dispatch(0);
              } else if (abilityIndex >= 0 && pick && result.reason === 'no such mana ability') {
                // Another permanent took the card's own abilities away (Alpine Moon): only the server knows what it has now.
                sendServerTapRef.current(server, card, -1, undefined, undefined, undefined, undefined, pick, batch, true);
              }
              // The MANA_REFUSED notice tells the player why; nothing else happens.
              return;
          }
        };
        // Keep the old argument shape when there is nothing more to send, so the server sees the same call.
        const args: [
          number,
          number,
          readonly string[] | undefined,
          (result: GameCommands.TapForManaResult) => void,
          number?,
          string?,
          string?,
        ] = [Number(card.id), idx, choice, onResult];
        if (sacrificeCardId != null || abilityKey || spend) {
          args.push(sacrificeCardId);
        }
        if (abilityKey || spend) {
          args.push(abilityKey);
        }
        if (spend) {
          args.push(spend);
        }
        server.tapForMana(...args);
      };
      dispatch(abilityIndex);
    },
    [addPoolNote],
  );
  const sendServerTapRef = useRef(sendServerTap);
  sendServerTapRef.current = sendServerTap;

  /** Whether a tap of this card goes to the server first (games with automated card effects). */
  const hasCounterMana = useCallback(
    (card: BattlefieldCardViewModel): boolean =>
      resolveTapManaEntries(card, cardMetaFor(card, landManaContext.cardMetaByName), landManaContext)
        .some((entry) => entry.counterMana != null),
    [landManaContext],
  );

  const allowClientFallback = useCallback(
    (card: BattlefieldCardViewModel): boolean =>
      !card.serverMana || card.serverMana.unmodelled || hasCounterMana(card),
    [hasCounterMana],
  );

  const routesToServer = useCallback(
    (card: BattlefieldCardViewModel): boolean => {
      const meta = cardMetaFor(card, landManaContext.cardMetaByName);
      const entries = resolveTapManaEntries(card, meta, landManaContext);
      const summary = card.serverMana;
      // Variable-counter mana stays on the client: the X picker must run, and the server has no X
      // input for it (it would otherwise take all the counters).
      const counterMana = entries.some((entry) => entry.counterMana != null);
      return !card.faceDown
        && Number.isFinite(Number(card.id))
        && !counterMana
        // With the server's summary, it alone says whether the card has a mana ability that a tap uses.
        && (summary ? summary.abilities.some(usedByTap)
          : entries.some((e) => !e.isBonus && e.production.amount > 0)
            // Production the client cannot model (e.g. "each color among ..."): the server decides it.
            || hasUnmodelledTapMana(card, meta, landManaContext)
            // MANA-SAC: "Sacrifice a creature: Add ..." (with or without {T}): the server asks what to sacrifice.
            || hasSacrificeManaAbility(card, meta)
            // Treasure, Lotus Petal: the ability sacrifices the card itself (cockatrice-commander#1199).
            || hasSelfSacrificeManaAbility(card, meta)
            // Signets, Cabal Coffers: the ability's own mana cost is paid on the server (autotrice#4161).
            || hasPaidTapManaAbility(card, meta));
    },
    [landManaContext],
  );

  const onTapCards = useCallback(
    (tappedCards: readonly BattlefieldCardViewModel[]): readonly string[] => {
      if (!serverMana || !isSelf || !payCostsAutomatically) {
        tapByClient(tappedCards);
        return [];
      }
      // Server first for every face-up card the client thinks makes mana; the rest tap as before.
      const toServer: BattlefieldCardViewModel[] = [];
      const byHand: BattlefieldCardViewModel[] = [];
      for (const card of tappedCards) {
        if (routesToServer(card)) {
          toServer.push(card);
        } else if (allowClientFallback(card)) {
          byHand.push(card);
        }
      }
      tapByClient(byHand);
      // Free sources first: a Forest tapped together with a Signet makes the mana that pays for the Signet.
      const onlyPaid = (card: BattlefieldCardViewModel) => {
        if (card.serverMana) {
          return serverTapsOnlyForMana(card.serverMana);
        }
        const meta = cardMetaFor(card, landManaContext.cardMetaByName);
        return hasPaidTapManaAbility(card, meta) && resolveTapManaEntries(card, meta, landManaContext).length === 0;
      };
      const paid = new Set(toServer.length > 1 ? toServer.filter(onlyPaid) : []);
      for (const card of [...toServer.filter((c) => !paid.has(c)), ...paid]) {
        sendServerTap(serverMana, card, -1);
      }
      return toServer.map((card) => card.id);
    },
    [serverMana, isSelf, payCostsAutomatically, tapByClient, routesToServer, allowClientFallback, sendServerTap, landManaContext],
  );

  /** Whether tapping this card asks the server for its mana, so the menu also offers a tap that makes none. */
  const tapsForManaOnServer = useCallback(
    (card: BattlefieldCardViewModel): boolean =>
      !!serverMana && isSelf && payCostsAutomatically && routesToServer(card),
    [serverMana, isSelf, payCostsAutomatically, routesToServer],
  );

  /** Whether this card's abilities that cost mana are choices of their own, listed in the pop-out with their cost. */
  const listsPaidMana = useCallback(
    (card: BattlefieldCardViewModel): boolean => paidManaApart
      && (card.serverMana && !card.faceDown && !hasCounterMana(card)
        ? serverListsPaidMana(card.serverMana)
        : metaWithoutPaidMana(card, cardMetaFor(card, landManaContext.cardMetaByName), landManaContext) !== null),
    [paidManaApart, hasCounterMana, landManaContext],
  );

  /** Whether this card has mana abilities that a tap never uses, which the pop-out then lists (Treasonous Ogre). */
  const listsUntappedMana = useCallback(
    (card: BattlefieldCardViewModel): boolean => paidManaApart && !card.faceDown && !hasCounterMana(card)
      && !!card.serverMana?.abilities.some((ability) => !usedByTap(ability) && !ability.untaps),
    [paidManaApart, hasCounterMana],
  );

  /**
   * Taps one card for a colour picked up front (the radial menu), through the same path as a dock pick: the server's
   * `tapForMana(cardId, abilityIndex, [color], ..., abilityKey)` or the client heuristic. The tap goes out exactly as
   * `onTapCards` sends it; when the server then asks for the colour, the pick answers instead of the dock. X,
   * sacrifice and spend choices still go to the dock. Returns the ids the server taps (like `onTapCards`); the caller
   * taps the rest by hand.
   */
  const tapForPick = useCallback(
    (card: BattlefieldCardViewModel, pick: LandManaPick): readonly string[] => {
      if (!serverMana || !isSelf || !payCostsAutomatically) {
        tapByClient([card], new Map([[card.id, pick]]));
        return [];
      }
      if (!routesToServer(card)) {
        if (allowClientFallback(card)) {
          tapByClient([card], new Map([[card.id, pick]]));
        }
        return [];
      }
      const index = pick.ability?.index ?? -1;
      sendServerTap(serverMana, card, index, undefined, undefined, pick.ability?.key || undefined, undefined, pick);
      return [card.id];
    },
    [serverMana, isSelf, payCostsAutomatically, routesToServer, allowClientFallback, tapByClient, sendServerTap],
  );

  /**
   * Taps one card for mana with no colour picked up front, so a land with several colours asks its own choice (in the
   * pop-out, or from the client heuristic) instead of reusing another land's pick. `batch` groups the choices queued
   * for one radial multi-land tap so the same colour can be given to all of them at once. Returns the ids the server
   * taps; the caller taps the rest by hand.
   */
  const tapForChoice = useCallback(
    (card: BattlefieldCardViewModel, batch?: ManaChoiceBatch): readonly string[] => {
      if (!serverMana || !isSelf || !payCostsAutomatically) {
        tapByClient([card], undefined, batch);
        return [];
      }
      if (!routesToServer(card)) {
        if (allowClientFallback(card)) {
          tapByClient([card], undefined, batch);
        }
        return [];
      }
      sendServerTap(
        serverMana,
        card,
        -1,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        batch,
      );
      return [card.id];
    },
    [serverMana, isSelf, payCostsAutomatically, routesToServer, allowClientFallback, tapByClient, sendServerTap],
  );

  // Read through a ref so the callback keeps one identity: the ability pop-out registers a radial source keyed on it,
  // and this hook's inputs (the server commands) change on unrelated renders of a big board.
  const serverTapInputsRef = useRef({ serverMana, isSelf, payCostsAutomatically });
  serverTapInputsRef.current = { serverMana, isSelf, payCostsAutomatically };
  /**
   * Taps one card for mana on the server whatever the client thinks it makes: the ability pop-out's chip for a mana
   * ability with a sacrifice cost (Ashnod's Altar) or a mana cost (a filter land). Sent as `onTapCards` sends it
   * (ability -1) unless `abilityKey` names one (a printed ability is `A:<index>`, the server's own source key), which
   * the server then runs alone; its `needs_choice` + `sacrifice_candidates` opens the sacrifice picker. Returns false
   * when the server is not tapping for this seat (automation or payment off), and nothing is sent.
   */
  const tapServerMana = useCallback((card: BattlefieldCardViewModel, abilityKey?: string): boolean => {
    const { serverMana: server, isSelf: self, payCostsAutomatically: pay } = serverTapInputsRef.current;
    if (!server || !self || !pay || card.faceDown || !Number.isFinite(Number(card.id))) {
      return false;
    }
    sendServerTapRef.current(server, card, -1, undefined, undefined, abilityKey);
    return true;
  }, []);

  const activeChoice = queue[0] ?? null;
  const sameAllColor = useMemo(() => sameAllColorFor(queue), [queue]);
  const activeManaChoice = useMemo(() => {
    if (!activeChoice) {
      return null;
    }
    const { distinct, picks } = activeChoice;
    return {
      ...activeChoice,
      ...(distinct && picks ? { options: activeChoice.options.filter((color) => !picks.includes(color)) } : {}),
      ...(sameAllColor ? { sameAllColor } : {}),
    };
  }, [activeChoice, sameAllColor]);

  // A server choice the player skips leaves the land tapped with no mana, as a skipped client choice does.
  const tapSkippedByHand = useCallback(
    (skipped: readonly ManaChoiceRequest[]) => {
      // A skipped sacrifice or spend pick changes nothing: nothing was tapped, sacrificed or spent yet.
      const ids = skipped.filter((c) => c.server && !c.sacrifice && !c.spend).map((c) => Number(c.cardId));
      if (serverMana && ids.length > 0) {
        serverMana.tapByHand(ids);
      }
    },
    [serverMana],
  );

  /** Adds the mana (or sends the server tap) for one plain colour pick, leaving the queue alone. */
  const grantManaColor = useCallback(
    (choice: ManaChoiceRequest, color: ManaColorCode) => {
      if (choice.server && serverMana) {
        const detail = choice.optionDetails?.find((d) => d.color === color);
        const abilityIndex = detail?.abilityIndex ?? choice.server.abilityIndex;
        const abilityKey = detail?.abilityKey ?? choice.server.abilityKey;
        sendServerTap(serverMana, choice.server.card, abilityIndex, [color], undefined, abilityKey);
        return;
      }
      const counter = manaCounters?.[color];
      if (counter) {
        counterCommands.increment(counter.id, choice.amount);
        if (choice.xCounter) {
          removeXCounters(choice.xCounter);
        }
        if (choice.restriction) {
          addPoolNote([color], { text: choice.restriction });
        }
        const eff = choice.sideEffect;
        if (eff?.lifeLossOn === 'colored' && eff.lifeLossAmount && color !== 'C' && lifeCounter) {
          counterCommands.increment(lifeCounter.id, -eff.lifeLossAmount);
        }
        if (eff?.chatNote) {
          onSay?.(eff.chatNote);
        }
      }
    },
    [serverMana, sendServerTap, manaCounters, lifeCounter, counterCommands, onSay, addPoolNote, removeXCounters],
  );

  const chooseManaColor = useCallback(
    (color: ManaColorCode) => {
      const choice = activeChoice;
      if (!choice) {
        return;
      }
      if (isPerManaChoice(choice)) {
        // One pick per mana: the first picks only fill slots; the last one grants them all.
        const picks = [...(choice.picks ?? []), color];
        if (picks.length < choice.amount) {
          setQueue((prev) => [{ ...prev[0], picks }, ...prev.slice(1)]);
          return;
        }
        if (choice.server && serverMana) {
          sendServerTap(
            serverMana,
            choice.server.card,
            choice.server.abilityIndex,
            picks,
            undefined,
            choice.server.abilityKey,
          );
        } else {
          const occurrences = new Map<ManaColorCode, number>();
          for (const pick of picks) {
            occurrences.set(pick, (occurrences.get(pick) ?? 0) + 1);
          }
          for (const [pick, count] of occurrences) {
            const counter = manaCounters?.[pick];
            if (counter) {
              counterCommands.increment(counter.id, count);
            }
            if (choice.restriction) {
              addPoolNote([pick], { text: choice.restriction });
            }
            const eff = choice.sideEffect;
            if (eff?.lifeLossOn === 'colored' && eff.lifeLossAmount && pick !== 'C' && lifeCounter) {
              counterCommands.increment(lifeCounter.id, -eff.lifeLossAmount);
            }
          }
          if (choice.sideEffect?.chatNote) {
            onSay?.(choice.sideEffect.chatNote);
          }
        }
        setQueue((prev) => prev.slice(1));
        return;
      }
      grantManaColor(choice, color);
      setQueue((prev) => {
        const next = prev.slice(1);
        // The colour just picked becomes the suggestion for the rest of its multi-land group.
        return choice.batch
          ? next.map((entry) => (entry.batch?.id === choice.batch!.id
            ? { ...entry, batch: { ...entry.batch, suggestedColor: color } }
            : entry))
          : next;
      });
    },
    [activeChoice, serverMana, sendServerTap, grantManaColor, manaCounters, lifeCounter, counterCommands, onSay, addPoolNote],
  );

  /**
   * The same-for-all shortcut: applies one colour to the active choice and every other waiting choice of its radial
   * multi-land group. Only offered (and only accepted) when all of them can pick that colour for free.
   */
  const chooseManaColorForAll = useCallback(
    (color: ManaColorCode) => {
      const choice = activeChoice;
      const batch = choice?.batch;
      if (!choice || !batch || sameAllColorFor(queue) !== color) {
        return;
      }
      const chosen: ManaChoiceRequest[] = [];
      const rest: ManaChoiceRequest[] = [];
      queue.forEach((entry, index) => {
        if ((index === 0 || entry.batch?.id === batch.id) && acceptsBatchColor(entry, color)) {
          chosen.push(entry);
        } else {
          rest.push(entry);
        }
      });
      if (chosen.length === 0) {
        return;
      }
      for (const entry of chosen) {
        grantManaColor(entry, color);
      }
      setQueue(rest);
    },
    [activeChoice, queue, grantManaColor],
  );

  /** Combination mana: take back the last pick before the choice resolves. */
  const unpickManaColor = useCallback(() => {
    setQueue((prev) => {
      const head = prev[0];
      if (!head?.picks?.length) {
        return prev;
      }
      const next: ManaChoiceRequest = { ...head, picks: head.picks.slice(0, -1) };
      if (next.picks!.length === 0) {
        delete next.picks;
      }
      return [next, ...prev.slice(1)];
    });
  }, []);

  /**
   * Storage land: the player picked how many counters to turn into mana. The counters are removed
   * only as the colour picks are granted (one pick per mana when the effect allows a combination),
   * so dismissing a prompt keeps the counters.
   */
  const chooseManaX = useCallback(
    (value: number) => {
      const choice = activeChoice;
      if (!choice?.x) {
        return;
      }
      const x = choice.x;
      const chosen = Math.max(0, Math.min(Math.trunc(value), x.max));
      const cardId = Number(choice.cardId);
      const counters = chosen > 0 && Number.isFinite(cardId)
        ? (x.counters?.length
          ? x.counters
          : x.counterId != null ? [{ id: x.counterId, value: x.available }] : []
        ).map((counter) => ({ ...counter }))
        : [];
      if (chosen <= 0) {
        setQueue((prev) => prev.slice(1));
        return;
      }
      if (choice.options.length === 1) {
        const color = choice.options[0];
        const counter = manaCounters?.[color];
        if (counter) {
          counterCommands.increment(counter.id, chosen);
          if (counters.length > 0) {
            removeXCounters({ cardId, amount: chosen, counters });
          }
        }
        if (choice.restriction) {
          addPoolNote([color], { text: choice.restriction });
        }
        setQueue((prev) => prev.slice(1));
        return;
      }
      const picks: ManaChoiceRequest[] = (x.combination
        // "any combination": one mana per pick so X can be split among the colours.
        ? Array.from({ length: chosen }, () => ({ ...choice, x: undefined, amount: 1 }))
        : [{ ...choice, x: undefined, amount: chosen }]
      ).map((pick) => (counters.length > 0
        ? { ...pick, xCounter: { cardId, amount: pick.amount, counters } }
        : pick));
      setQueue((prev) => [...picks, ...prev.slice(1)]);
    },
    [activeChoice, counterCommands, manaCounters, addPoolNote, removeXCounters],
  );

  /** MANA-SAC: the player picked the permanent a sacrifice cost takes; the server is asked again with it. */
  const chooseSacrifice = useCallback(
    (sacrificeCardId: number) => {
      if (activeChoice?.server && activeChoice.sacrifice && serverMana) {
        sendServerTap(
          serverMana,
          activeChoice.server.card,
          activeChoice.server.abilityIndex,
          activeChoice.sacrifice.choice,
          sacrificeCardId,
          activeChoice.server.abilityKey,
        );
      }
      setQueue((prev) => prev.slice(1));
    },
    [activeChoice, serverMana, sendServerTap],
  );

  /** cockatrice-commander#1164: the player picked the mana that pays the ability's cost; the server is asked again. */
  const chooseSpend = useCallback(
    (spend: string) => {
      if (activeChoice?.server && activeChoice.spend && serverMana) {
        sendServerTap(
          serverMana,
          activeChoice.server.card,
          activeChoice.server.abilityIndex,
          activeChoice.spend.choice,
          activeChoice.spend.sacrificeCardId,
          activeChoice.server.abilityKey,
          spend,
        );
      }
      setQueue((prev) => prev.slice(1));
    },
    [activeChoice, serverMana, sendServerTap],
  );

  const dismissManaChoice = useCallback(() => {
    tapSkippedByHand(queue.slice(0, 1));
    setQueue((prev) => prev.slice(1));
  }, [queue, tapSkippedByHand]);

  const dismissAllManaChoices = useCallback(() => {
    tapSkippedByHand(queue);
    setQueue([]);
  }, [queue, tapSkippedByHand]);

  // The undo record lasts only while it is still the last thing done with that mana: a new step or turn ends it, and so
  // does the card untapping. A card that left the battlefield (a sacrificed Treasure) keeps it.
  const lastStepKeyRef = useRef(stepKey);
  useEffect(() => {
    if (lastStepKeyRef.current !== stepKey) {
      lastStepKeyRef.current = stepKey;
      setLastServerMana(null);
    }
  }, [stepKey]);
  // The server's answer can come before the tap reaches the board, so only a tapped card that then untaps clears it.
  const seenTappedRef = useRef<string | null>(null);
  const undoCard = lastServerMana
    ? battlefield?.find((c) => c.id === lastServerMana.cardId && isOwnBoardCard(c, landManaContext.ownPlayerId))
    : undefined;
  const undoCardTapped = undoCard ? undoCard.tapped : null;
  useEffect(() => {
    const cardId = lastServerMana?.cardId ?? null;
    if (cardId === null) {
      seenTappedRef.current = null;
      return;
    }
    if (undoCardTapped === true) {
      seenTappedRef.current = cardId;
    } else if (undoCardTapped === false && seenTappedRef.current === cardId) {
      seenTappedRef.current = null;
      setLastServerMana(null);
    }
  }, [lastServerMana, undoCardTapped]);

  const undoServerMana = useCallback(() => {
    serverMana?.undoMana();
    setLastServerMana(null);
  }, [serverMana]);

  return {
    onTapCards,
    tapsForManaOnServer,
    tapForPick,
    tapForChoice,
    tapServerMana,
    paidManaApart,
    // The server handles a tap for mana here, so the radial menu may offer the abilities its summary lists.
    serverTaps: !!serverMana && isSelf && payCostsAutomatically,
    listsPaidMana,
    listsUntappedMana,
    activeManaChoice,
    pendingManaChoiceCount: queue.length,
    chooseManaColor,
    chooseManaColorForAll,
    unpickManaColor,
    chooseManaX,
    chooseSacrifice,
    chooseSpend,
    dismissManaChoice,
    dismissAllManaChoices,
    /** Restrictions on floating mana the counters cannot carry, shown beside the mana pool. */
    manaPoolNotes: poolNotes,
    /** The last land tapped for mana by the server, while "Undo mana" can be offered. */
    lastServerMana: serverMana ? lastServerMana : null,
    undoServerMana,
  };
}
