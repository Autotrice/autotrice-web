import { useCallback, useRef, useState } from 'react';
import type { GameCommands } from '@cockatrice/sockatrice';
import { shownFaceName } from '../../context-menus/CardContextMenu/castFaces';
import {
  resolveLandTapSideEffect,
  hasSacrificeManaAbility,
  hasSelfSacrificeManaAbility,
  hasUnmodelledTapMana,
  resolveTapManaEntries,
  type LandManaContext,
  type LandTapSideEffect,
  type ManaColorCode,
} from '../SeatCard/manaIndicators';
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
}

/** MANA-SAC: a permanent the server says a sacrifice cost may take. */
export interface SacrificeCandidate {
  cardId: number;
  name: string;
}

export interface ManaChoiceRequest {
  cardId: string;
  cardName: string;
  options: readonly ManaColorCode[];
  amount: number;
  optionDetails?: readonly ManaChoiceOptionDetail[];
  sideEffect?: LandTapSideEffect;
  /** Set when the options came from the server; the pick is sent back to it instead of added here. */
  server?: { abilityIndex: number; card: BattlefieldCardViewModel; abilityKey?: string };
  /**
   * MANA-SAC: instead of a colour, pick the permanent to sacrifice; it is sent back with `choice` (the colour, if
   * one was already picked).
   */
  sacrifice?: { candidates: readonly SacrificeCandidate[]; choice?: readonly string[]; cost?: string };
  /**
   * cockatrice-commander#1164: instead of a colour, pick the mana (letters, `'U'`) that pays the ability's own cost;
   * it is sent back with the colour and sacrifice already picked.
   */
  spend?: { options: readonly string[]; choice?: readonly string[]; sacrificeCardId?: number };
}

const MANA_LETTERS: readonly ManaColorCode[] = ['W', 'U', 'B', 'R', 'G', 'C'];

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
   * Cards the client has no text for that the server says make mana (Treasure Token; cockatrice-commander#1199),
   * by name, with the key of the granted ability ('' for a printed one).
   */
  serverManaSources?: ReadonlyMap<string, string>;
}

export function useLandTapMana({
  isSelf,
  manaCounters,
  lifeCounter,
  counterCommands,
  landManaContext,
  onSay,
  serverMana,
  serverManaSources,
}: UseLandTapManaArgs) {
  const [queue, setQueue] = useState<ManaChoiceRequest[]>([]);
  const [lastServerMana, setLastServerMana] = useState<{ cardName: string } | null>(null);

  // The client heuristic: today's behaviour, and the fallback when the server does not model an ability.
  const tapByClient = useCallback(
    (tappedCards: readonly BattlefieldCardViewModel[]) => {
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
        const meta = landManaContext.cardMetaByName.get(card.name);
        const sideEffect = resolveLandTapSideEffect(shownFaceName(card), meta);
        if (sideEffect?.lifeLossOn === 'any' && sideEffect.lifeLossAmount) {
          totalLifeLoss += sideEffect.lifeLossAmount;
        }

        const entries = resolveTapManaEntries(card, meta, landManaContext);
        if (entries.length === 0) {
          continue;
        }

        for (const entry of entries) {
          const prod = entry.production;
          if (prod.amount <= 0) {
            continue;
          }
          const options = prod.options.filter((color) => manaCounters[color] != null);
          if (options.length === 0) {
            continue;
          }
          const entrySideEffect = entry.isBonus ? null : sideEffect;

          if (prod.mode === 'all') {
            for (const color of options) {
              immediate.set(color, (immediate.get(color) ?? 0) + prod.amount);
            }
            if (entrySideEffect?.lifeLossOn === 'colored' && entrySideEffect.lifeLossAmount && options.some((c) => c !== 'C')) {
              totalLifeLoss += entrySideEffect.lifeLossAmount;
            }
            if (entrySideEffect?.chatNote) {
              onSay?.(entrySideEffect.chatNote);
            }
          } else if (options.length === 1) {
            const only = options[0];
            immediate.set(only, (immediate.get(only) ?? 0) + prod.amount);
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
              ...(optionDetails ? { optionDetails } : {}),
              ...(entrySideEffect ? { sideEffect: entrySideEffect } : {}),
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
    [isSelf, manaCounters, lifeCounter, counterCommands, landManaContext, onSay],
  );
  // Server answers arrive later; they use the latest board, not the one at tap time.
  const tapByClientRef = useRef(tapByClient);
  tapByClientRef.current = tapByClient;
  const landManaContextRef = useRef(landManaContext);
  landManaContextRef.current = landManaContext;

  const sendServerTap = useCallback(
    (
      server: ServerManaCommands,
      card: BattlefieldCardViewModel,
      abilityIndex: number,
      choice?: readonly string[],
      sacrificeCardId?: number,
      abilityKey?: string,
      spend?: string,
    ) => {
      const dispatch = (idx: number) => {
        const onResult = (result: GameCommands.TapForManaResult) => {
          switch (result.status) {
            case 'done':
              setLastServerMana({ cardName: card.name });
              // The server adds bonus mana from Auras itself, or answers 'unsupported' when it can't read one.
              return;
            case 'needsChoice': {
              // Keep the granted ability's key across resends; the server may name it only now.
              const key = result.abilityKey || abilityKey;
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
                    ...(choice && choice.length > 0 ? { choice } : {}),
                    ...(sacrificeCardId != null ? { sacrificeCardId } : {}),
                  },
                }));
                return;
              }
              if (result.sacrificeCandidates && result.sacrificeCandidates.length > 0) {
                // MANA-SAC: the server asks which permanent the cost sacrifices; the colour (if any) is kept.
                const names = new Map<string, string>();
                for (const own of landManaContextRef.current.ownBattlefield) {
                  if (own.id != null) {
                    names.set(String(own.id), own.name);
                  }
                }
                const cost = result.detailedOptions?.find((opt) => opt.sacrificeCost)?.sacrificeCost;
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
                    ...(choice && choice.length > 0 ? { choice } : {}),
                    ...(cost ? { cost } : {}),
                  },
                }));
                return;
              }
              const detailByColor = new Map<ManaColorCode, ManaChoiceOptionDetail>();
              if (result.detailedOptions) {
                for (const opt of result.detailedOptions) {
                  const color = opt.mana as ManaColorCode;
                  if (!MANA_LETTERS.includes(color) || detailByColor.has(color)) {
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
                    ...(opt.abilityKey ? { abilityKey: opt.abilityKey } : {}),
                  });
                }
              }
              const options = detailByColor.size > 0
                ? MANA_LETTERS.filter((letter) => detailByColor.has(letter))
                : MANA_LETTERS.filter((letter) => result.options.includes(letter));
              if (options.length === 0) {
                server.tapByHand([Number(card.id)]);
                // Production the client cannot model gets no guessed wheel; the server decides it.
                const meta = landManaContextRef.current.cardMetaByName.get(card.name);
                if (!hasUnmodelledTapMana(card, meta, landManaContextRef.current)) {
                  tapByClientRef.current([card]);
                }
                return;
              }
              const optionDetails = detailByColor.size > 0
                ? options.map((color) => detailByColor.get(color)!)
                : undefined;
              setQueue((prev) => prev.concat({
                cardId: card.id,
                cardName: card.name,
                options,
                amount: result.amount,
                ...(optionDetails ? { optionDetails } : {}),
                server: { abilityIndex: result.abilityIndex, card, ...(key ? { abilityKey: key } : {}) },
              }));
              return;
            }
            case 'unsupported':
              server.tapByHand([Number(card.id)]);
              tapByClientRef.current([card]);
              return;
            case 'refused':
              // Older servers do not accept abilityIndex = -1 ("auto"); retry once with ability 0.
              if (idx < 0 && result.reason === 'no such mana ability') {
                dispatch(0);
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
    [],
  );

  const onTapCards = useCallback(
    (tappedCards: readonly BattlefieldCardViewModel[]): readonly string[] => {
      if (!serverMana || !isSelf) {
        tapByClient(tappedCards);
        return [];
      }
      // Server first for every face-up card the client thinks makes mana; the rest tap as before.
      const toServer: BattlefieldCardViewModel[] = [];
      const byHand: BattlefieldCardViewModel[] = [];
      for (const card of tappedCards) {
        const meta = landManaContext.cardMetaByName.get(card.name);
        const makesMana = !card.faceDown
          && Number.isFinite(Number(card.id))
          && (resolveTapManaEntries(card, meta, landManaContext).some((e) => !e.isBonus && e.production.amount > 0)
            // Production the client cannot model (e.g. "each color among ..."): the server decides it.
            || hasUnmodelledTapMana(card, meta, landManaContext)
            // MANA-SAC: "Sacrifice a creature: Add ..." (with or without {T}): the server asks what to sacrifice.
            || hasSacrificeManaAbility(card, meta)
            // Treasure, Lotus Petal: the ability sacrifices the card itself (cockatrice-commander#1199).
            || hasSelfSacrificeManaAbility(card, meta)
            // No text on the client, but the server's card support lists a mana ability.
            || !!serverManaSources?.has(card.name));
        (makesMana ? toServer : byHand).push(card);
      }
      tapByClient(byHand);
      for (const card of toServer) {
        sendServerTap(serverMana, card, -1, undefined, undefined, serverManaSources?.get(card.name));
      }
      return toServer.map((card) => card.id);
    },
    [serverMana, isSelf, tapByClient, landManaContext, sendServerTap, serverManaSources],
  );

  const activeChoice = queue[0] ?? null;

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

  const chooseManaColor = useCallback(
    (color: ManaColorCode) => {
      if (activeChoice?.server && serverMana) {
        const detail = activeChoice.optionDetails?.find((d) => d.color === color);
        const abilityIndex = detail?.abilityIndex ?? activeChoice.server.abilityIndex;
        const abilityKey = detail?.abilityKey ?? activeChoice.server.abilityKey;
        sendServerTap(serverMana, activeChoice.server.card, abilityIndex, [color], undefined, abilityKey);
        setQueue((prev) => prev.slice(1));
        return;
      }
      const counter = manaCounters?.[color];
      if (activeChoice && counter) {
        counterCommands.increment(counter.id, activeChoice.amount);
        const eff = activeChoice.sideEffect;
        if (eff?.lifeLossOn === 'colored' && eff.lifeLossAmount && color !== 'C' && lifeCounter) {
          counterCommands.increment(lifeCounter.id, -eff.lifeLossAmount);
        }
        if (eff?.chatNote) {
          onSay?.(eff.chatNote);
        }
      }
      setQueue((prev) => prev.slice(1));
    },
    [activeChoice, serverMana, sendServerTap, manaCounters, lifeCounter, counterCommands, onSay],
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

  const undoServerMana = useCallback(() => {
    serverMana?.undoMana();
    setLastServerMana(null);
  }, [serverMana]);

  return {
    onTapCards,
    activeManaChoice: activeChoice,
    pendingManaChoiceCount: queue.length,
    chooseManaColor,
    chooseSacrifice,
    chooseSpend,
    dismissManaChoice,
    dismissAllManaChoices,
    /** The last land tapped for mana by the server, while "Undo mana" can be offered. */
    lastServerMana: serverMana ? lastServerMana : null,
    undoServerMana,
  };
}
