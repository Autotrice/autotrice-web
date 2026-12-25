import { useMemo } from 'react';
import { ZoneName, type CardSupportToken } from '@autotrice/sockatrice';
import { usePreference } from '@app/hooks';
import type { LookupResult } from '@app/services';

import type { SeatSelection, SeatSelectionApi } from '../../../hooks/useSeatSelection';
import { boardCardKey, isOwnBoardCard } from '../../../utils/boardCardKey';
import { takeTokenBudget } from '../../../hooks/dialogs/tokenSendBudget';
import { useTokenShortfallNotice } from '../../../hooks/dialogs/useTokenShortfallNotice';
import { peekSupportTokens } from '../../context-menus/SeatCardMenus/useCardSupportTokens';
import { createAllRelated } from '../../context-menus/CardContextMenu/relatedCardActions';
import {
  cardIdsOf,
  cloneSource,
  counterAddEntries,
  counterStepEntries,
  counterValue,
  currentPT,
  faceDownCloneSource,
  incrementAllCounterEntries,
  ownCardsOf,
  ptDeltaEntries,
  resetPTEntries,
  resolveTargets,
  sameSlotKeys,
  selectionOrAll,
  totalPower,
  type BattlefieldTargets,
} from './battlefieldSelectionOps';
import type {
  BattlefieldCardViewModel,
  PlayerCardCommands,
  PlayerCounterCommands,
  PlayerTargetCommands,
  PlayerZoneCommands,
  SeatMoveDestination,
} from './playerBoard.types';
import { moveSelectedCards } from './selectionMoves';
import type { SeatCardMeta } from './useSeatCardMetadata';
import type { LifeControl, useSeatPrompts } from './useSeatPrompts';

type SeatPrompts = ReturnType<typeof useSeatPrompts>;

export interface UseBattlefieldCardOpsArgs {
  /** The player whose board this is. */
  playerId: number;
  cards: readonly BattlefieldCardViewModel[];
  selection: SeatSelection | null;
  setSelection: SeatSelectionApi['setSelection'];
  cardMetaByName: ReadonlyMap<string, SeatCardMeta>;
  tokenMetaByName: ReadonlyMap<string, LookupResult>;
  deckCount: number;
  lifeControl: LifeControl | undefined;
  cardCommands: PlayerCardCommands;
  counterCommands: PlayerCounterCommands;
  targetCommands: PlayerTargetCommands;
  zoneCommands: PlayerZoneCommands;
  prompts: Pick<
    SeatPrompts,
    | 'openAnnotationPrompt' | 'openPTPrompt' | 'openCardCounterPrompt' | 'openAddCountersPrompt' | 'openMoveXFromTopPrompt'
    | 'openTokenCountPrompt'
  > & {
    /** Opens the numeric "Set damage" prompt; the prompt dialog lives in useSeatPrompts. */
    openDamagePrompt?: (prompt: { targetIds: number[]; cardName: string; current: number }) => void;
  };
  setLastToken: SeatPrompts['setLastToken'];
  startAttach: (sourceCardIds: readonly number[], anchorName: string) => void;
  /** @p ownerPlayerId is given for another player's card attached here. */
  startArrow: (sourceCardId: number, sourceCardName: string, ownerPlayerId?: number) => void;
  /**
   * Called for the cards a tap is about to tap, before the tap is sent. Returns the ids it handed to the
   * server (tap for mana taps them itself); those are left out of setTapped.
   */
  onTapCards?: (cards: readonly BattlefieldCardViewModel[]) => readonly string[] | void;
  /** Called with the cards being untapped, so a pending pop-out can be closed before the late answer re-taps. */
  onUntapCards?: (cards: readonly BattlefieldCardViewModel[]) => void;
}

export interface BattlefieldCardOps {
  toggleTapped(): void;
  toggleFaceDown(): void;
  turnFaceUpPaid(): void;
  peek(): void;
  toggleDoesntUntap(): void;
  togglePhasedOut(): void;
  clone(): void;
  /** Token of each card's printed characteristics only: no counters, P/T changes, annotation or attachments. */
  copy(): void;
  move(to: SeatMoveDestination): void;
  promptMoveXFromTop(): void;
  changePT(deltaP: number, deltaT: number): void;
  promptPT(): void;
  resetPT(): void;
  promptAnnotation(): void;
  promptDamage(): void;
  setDamage(damage: number): void;
  attach(): void;
  drawArrow(): void;
  unattach(): void;
  reduceLifeByPower(): void;
  selectRow(): void;
  selectColumn(): void;
  /** Selects every card in this seat with the anchor's name; keeps the selection when none match. */
  selectSameName(): void;
  /** Selects every tapped card in this seat; keeps the selection when none are tapped. */
  selectAllTapped(): void;
  stepCounter(counterId: number, step: 1 | -1): void;
  promptCounter(counterId: number): void;
  /** Asks how many of counter @p counterId (named @p counterName) to add to the card(s) (cockatrice-commander#742). */
  promptAddCounters(counterId: number, counterName: string): void;
  createRelatedTokens(): void;
}

export interface BattlefieldCardActions {
  /** @p cardKey is the card's `boardCardKey` on this board. */
  forCard(cardKey: string): BattlefieldCardOps | null;
  forSelection(): BattlefieldCardOps | null;
  selectAll(): void;
  incrementAllCounters(): void;
}

export function useBattlefieldCardOps({
  playerId,
  cards,
  selection,
  setSelection,
  cardMetaByName,
  tokenMetaByName,
  deckCount,
  lifeControl,
  cardCommands,
  counterCommands,
  targetCommands,
  zoneCommands,
  prompts,
  setLastToken,
  startAttach,
  startArrow,
  onTapCards,
  onUntapCards,
}: UseBattlefieldCardOpsArgs): BattlefieldCardActions {
  const {
    openAnnotationPrompt, openPTPrompt, openCardCounterPrompt, openAddCountersPrompt, openMoveXFromTopPrompt, openTokenCountPrompt,
    openDamagePrompt,
  } = prompts;
  const annotateTokens = usePreference('annotateTokens');
  const notifyTokenShortfall = useTokenShortfallNotice();

  return useMemo(() => {
    const printedPT = (name: string) => cardMetaByName.get(name)?.pt ?? '';
    const keysOf = (picked: readonly BattlefieldCardViewModel[]) => new Set(picked.map((c) => boardCardKey(c, playerId)));
    const select = (ids: Set<string>) => {
      if (ids.size > 0) {
        setSelection({ zone: 'battlefield', ids });
      }
    };
    const setCounters = (entries: { cardId: number; counterId: number; value: number }[]) => {
      if (entries.length > 0) {
        counterCommands.setCardCounters(entries);
      }
    };

    const opsFor = (targets: BattlefieldTargets | null): BattlefieldCardOps | null => {
      if (!targets) {
        return null;
      }
      const { cards: shownCards, anchor } = targets;
      // Another player's card attached here is only read (cloned, counted): its id would name one of this player's cards.
      const targetCards = ownCardsOf(shownCards, playerId);
      const targetIds = cardIdsOf(targetCards);
      const anchorId = isOwnBoardCard(anchor, playerId) ? Number(anchor.id) : NaN;
      const anchorNumeric = Number.isFinite(anchorId);
      const each = (send: (cardId: number) => void) => targetIds.forEach(send);
      const setPT = (entries: { cardId: number; pt: string }[]) => {
        if (entries.length > 0) {
          cardCommands.setPT(entries);
        }
      };
      const prompt = (open: (promptTargets: { targetIds: number[]; cardName: string }) => void) => {
        if (targetIds.length > 0) {
          open({ targetIds, cardName: anchor.name });
        }
      };

      return {
        toggleTapped: () => {
          for (const tapped of [false, true]) {
            const group = targetCards.filter((c) => Boolean(c.tapped) === tapped);
            if (cardIdsOf(group).length === 0) {
              continue;
            }
            if (tapped) {
              // Untapping: close any pending pop-out so a late server answer cannot re-tap.
              onUntapCards?.(group);
            }
            const byServer = new Set(
              tapped ? [] : (onTapCards?.(group.filter((c) => Number.isFinite(Number(c.id)))) || []),
            );
            const ids = cardIdsOf(group.filter((c) => !byServer.has(c.id)));
            if (ids.length > 0) {
              cardCommands.setTapped(ids, !tapped);
            }
          }
        },
        toggleFaceDown: () => each((id) => cardCommands.flip(id, !anchor.faceDown)),
        turnFaceUpPaid: () => {
          for (const c of targetCards) {
            const id = Number(c.id);
            if (!c.faceDown || !Number.isFinite(id)) {
              continue;
            }
            const pt = printedPT(c.name) || undefined;
            cardCommands.flip(id, false, { payCost: true, ...(pt ? { pt } : {}) });
          }
        },
        peek: () => {
          const faceDownIds = cardIdsOf(targetCards.filter((c) => c.faceDown));
          if (cardCommands.peek && faceDownIds.length > 0) {
            cardCommands.peek(faceDownIds);
          }
        },
        toggleDoesntUntap: () => each((id) => cardCommands.setDoesntUntap(id, !anchor.doesntUntap)),
        togglePhasedOut: () => each((id) => cardCommands.setPhasedOut(id, !anchor.phasedOut)),
        clone: () => shownCards.forEach((c) => {
          if (Number.isFinite(Number(c.id))) {
            cardCommands.clone(cloneSource(c));
          }
        }),
        copy: () => shownCards.forEach((c) => {
          if (!Number.isFinite(Number(c.id))) {
            return;
          }
          if (c.faceDown) {
            // A copy of a face-down permanent is a nameless face-down 2/2; never send the hidden card.
            cardCommands.clone(faceDownCloneSource(c.slot.row));
            return;
          }
          const meta = cardMetaByName.get(c.name);
          cardCommands.clone({
            name: c.name,
            providerId: c.scryfallId,
            color: meta?.colors?.join('') ?? '',
            pt: meta?.pt ?? '',
            annotation: '',
            y: c.slot.row,
          });
        }),
        move: (to) => moveSelectedCards(zoneCommands.moveCards, ZoneName.TABLE, targetCards, to, (name) => cardMetaByName.get(name)),
        promptMoveXFromTop: () => {
          if (anchorNumeric) {
            openMoveXFromTopPrompt({ cardIds: [anchorId], cardName: anchor.name, deckSize: deckCount });
          }
        },
        changePT: (deltaP, deltaT) => setPT(ptDeltaEntries(targetCards, printedPT, deltaP, deltaT)),
        promptPT: () => prompt((t) => openPTPrompt({ ...t, current: currentPT(anchor, printedPT) })),
        resetPT: () => setPT(resetPTEntries(targetCards, printedPT)),
        promptAnnotation: () => prompt((t) => openAnnotationPrompt({ ...t, current: anchor.annotation ?? '' })),
        promptDamage: () => prompt((t) => openDamagePrompt?.({ ...t, current: anchor.damage ?? 0 })),
        setDamage: (damage) => {
          const entries = targetIds.map((cardId) => ({ cardId, damage }));
          if (entries.length > 0) {
            cardCommands.setDamage(entries);
          }
        },
        attach: () => {
          const sourceIds = anchorNumeric ? [anchorId, ...targetIds.filter((id) => id !== anchorId)] : targetIds;
          if (sourceIds.length > 0) {
            const arrowCard = targetCards.find((c) => Number(c.id) === sourceIds[0]) ?? anchor;
            startAttach(sourceIds, arrowCard.name);
          }
        },
        drawArrow: () => {
          if (anchorNumeric) {
            startArrow(anchorId, anchor.name);
          } else if (Number.isFinite(Number(anchor.id))) {
            startArrow(Number(anchor.id), anchor.name, anchor.ownerPlayerId);
          }
        },
        unattach: () => each((id) => targetCommands.unattach(id)),
        reduceLifeByPower: () => {
          const total = totalPower(shownCards);
          if (total > 0) {
            lifeControl?.onDelta(-total);
          }
        },
        selectRow: () => select(sameSlotKeys(cards, anchor, 'row', playerId)),
        selectColumn: () => select(sameSlotKeys(cards, anchor, 'col', playerId)),
        selectSameName: () => select(keysOf(cards.filter((c) => c.name === anchor.name))),
        selectAllTapped: () => select(keysOf(cards.filter((c) => c.tapped))),
        stepCounter: (counterId, step) => setCounters(counterStepEntries(targetCards, counterId, step)),
        promptCounter: (counterId) =>
          prompt((t) => openCardCounterPrompt({ ...t, counterId, currentValue: counterValue(anchor, counterId) })),
        promptAddCounters: (counterId, counterName) =>
          prompt((t) => openAddCountersPrompt({
            ...t,
            counterName,
            onSubmit: (amount) => setCounters(counterAddEntries(targetCards, counterId, amount)),
          })),
        createRelatedTokens: () => {
          const meta = cardMetaByName.get(anchor.name);
          const create = (supportTokens: readonly CardSupportToken[] | null) => {
            const { requests, prompt: countPrompt, lastToken } = createAllRelated({
              related: meta?.related ?? [],
              tokenMeta: tokenMetaByName,
              parentMeta: meta,
              sourceCardId: anchorNumeric ? anchorId : undefined,
              parentName: anchor.name,
              annotate: annotateTokens,
              supportTokens,
            });
            // One command per token: send only what the shared flood-safe budget grants, and say what was held (#645).
            const granted = takeTokenBudget(requests.length);
            requests.slice(0, granted).forEach((request) => cardCommands.createToken(request));
            notifyTokenShortfall(requests.length - granted);
            if (lastToken) {
              setLastToken(lastToken);
            }
            if (countPrompt) {
              openTokenCountPrompt({ request: countPrompt.request, initial: countPrompt.defaultCount });
            }
          };
          // The menu already asked the server which tokens this card makes; use that answer if there is one.
          const known = anchor.faceDown ? undefined : peekSupportTokens(anchor.name);
          if (known) {
            void known.then(create);
          } else {
            create(null);
          }
        },
      };
    };

    return {
      forCard: (cardKey) => opsFor(resolveTargets(cards, selection, playerId, cardKey)),
      forSelection: () => opsFor(resolveTargets(cards, selection, playerId)),
      selectAll: () => select(keysOf(cards)),
      incrementAllCounters: () => setCounters(incrementAllCounterEntries(ownCardsOf(selectionOrAll(cards, selection, playerId), playerId))),
    };
  }, [
    playerId, cards, selection, setSelection, cardMetaByName, tokenMetaByName, deckCount, lifeControl, cardCommands, counterCommands,
    targetCommands, zoneCommands, openAnnotationPrompt, openPTPrompt, openCardCounterPrompt, openAddCountersPrompt,
    openMoveXFromTopPrompt, openDamagePrompt,
    openTokenCountPrompt, setLastToken, startAttach, startArrow, annotateTokens, onTapCards, onUntapCards,
    notifyTokenShortfall,
  ]);
}
