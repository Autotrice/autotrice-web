import { useCallback, useEffect, useRef, useState } from 'react';
import type { CardAbility, GameCommands } from '@autotrice/sockatrice';

import { isTargetingStackLocked } from '../../../hooks/boardInteractionMode';
import { activatableAbilities } from '../../context-menus/SeatCardMenus/useActivateEntries';
import type { ActivateAbilityCommands } from '../GameBoardCell/useActivateAbilityCommands';
import type { QueryCardSupportFn } from '../GameBoardCell/useCardSupportCommands';
import type { BattlefieldCardViewModel } from './playerBoard.types';

export interface TapAbilityChoiceRequest {
  cardId: number;
  cardName: string;
  abilities: readonly CardAbility[];
}

/** True when a Forge Cost$ string includes the standalone tap cost token (`T`). */
export function abilityCostRequiresTap(cost: string): boolean {
  return cost.split(/\s+/).some((tok) => tok === 'T');
}

/** True when a Forge Cost$ string includes anything beyond tapping (`T`), such as mana. */
export function abilityHasNonTapCost(cost: string): boolean {
  return cost.split(/\s+/).some((tok) => tok !== '' && tok !== 'T');
}

/** Formats a Forge Cost$ string for display (e.g. `"U T"` → `"{U}, {T}"`, `"2 G T"` → `"{2}{G}, {T}"`). */
export function formatAbilityCost(cost: string): string {
  const tokens = cost.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) {
    return '';
  }
  const mana: string[] = [];
  const other: string[] = [];
  for (const tok of tokens) {
    if (tok === 'T') {
      other.push('{T}');
    } else if (/^(\d+|X|[WUBRGC]|[WUBRG2]\/[WUBRGP]|S)$/.test(tok)) {
      mana.push(`{${tok}}`);
    } else {
      other.push(tok);
    }
  }
  const parts: string[] = [];
  if (mana.length > 0) {
    parts.push(mana.join(''));
  }
  parts.push(...other);
  return parts.join(', ');
}

/** Automated non-mana, non-cycling activated abilities whose cost includes `{T}`. */
export function tapActivatedAbilities(abilities: readonly CardAbility[]): CardAbility[] {
  return activatableAbilities(abilities).filter((ability) => abilityCostRequiresTap(ability.cost));
}

export interface UseTapActivatedAbilityArgs {
  isSelf: boolean;
  /** True only when automation is on, seat is interactive, and the server supports CardSupport queries. */
  enabled: boolean;
  gameId: number | null;
  queryCardSupport: QueryCardSupportFn | null;
  activateAbilityCommands: ActivateAbilityCommands | undefined;
  onActivateFailed?: (cardName: string) => void;
}

/**
 * Generic tap-to-activate prompt for permanents with server-automated `{T}` activated abilities.
 * Reads only the server's `Response_CardSupport.abilities` (never card names), stays completely
 * inactive when automation is off, and never blocks manual tapping.
 */
export function useTapActivatedAbility({
  isSelf,
  enabled,
  gameId,
  queryCardSupport,
  activateAbilityCommands,
  onActivateFailed,
}: UseTapActivatedAbilityArgs) {
  const [queue, setQueue] = useState<TapAbilityChoiceRequest[]>([]);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const onTapCards = useCallback(
    (tappedCards: readonly BattlefieldCardViewModel[], claimedIds?: ReadonlySet<string>) => {
      if (
        !isSelf
        || !enabled
        || !queryCardSupport
        || gameId == null
        || tappedCards.length === 0
        || isTargetingStackLocked(gameId)
      ) {
        return;
      }
      for (const card of tappedCards) {
        const cardId = Number(card.id);
        if (card.faceDown || !Number.isFinite(cardId) || claimedIds?.has(card.id)) {
          continue;
        }
        const cardName = card.name;
        void (async () => {
          // By card id, so the server also lists abilities the permanent gained (Urza's Saga chapter II).
          // Such answers read live board state and are never cached by name.
          let support = await queryCardSupport(gameId, { cardName, cardId });
          if (support && support.abilities.length === 0 && support.faceNames.length > 1) {
            support = await queryCardSupport(gameId, { cardName, cardId, faceName: cardName });
          }
          if (!mountedRef.current || !support) {
            return;
          }
          const tapAbilities = tapActivatedAbilities(support.abilities);
          if (tapAbilities.length === 0) {
            return;
          }
          setQueue((prev) => (
            prev.some((item) => item.cardId === cardId)
              ? prev
              : prev.concat({ cardId, cardName, abilities: tapAbilities })
          ));
        })();
      }
    },
    [isSelf, enabled, queryCardSupport, gameId],
  );

  const activeChoice = queue[0] ?? null;

  const chooseTapAbility = useCallback(
    (abilityIndex: number) => {
      if (!activeChoice) {
        return;
      }
      if (isTargetingStackLocked(gameId ?? undefined)) {
        return;
      }
      const ability = activeChoice.abilities.find((a) => a.index === abilityIndex);
      if (ability && activateAbilityCommands) {
        const payCost = abilityHasNonTapCost(ability.cost);
        activateAbilityCommands.activateAbility(
          {
            cardId: activeChoice.cardId,
            abilityIndex: ability.index,
            // A granted ability is known to the server only by its key.
            ...(ability.abilityKey !== '' ? { abilityKey: ability.abilityKey } : {}),
            ...(payCost ? { payCost: true } : {}),
          },
          (result: GameCommands.ActivateAbilityResult) => {
            if (result.status === 'unsupported' || (result.status === 'refused' && result.failure !== undefined)) {
              onActivateFailed?.(activeChoice.cardName);
            }
          },
        );
      }
      setQueue((prev) => prev.slice(1));
    },
    [activeChoice, activateAbilityCommands, gameId, onActivateFailed],
  );

  const dismissTapAbilityChoice = useCallback(() => {
    setQueue((prev) => prev.slice(1));
  }, []);

  const dismissAllTapAbilityChoices = useCallback(() => {
    setQueue([]);
  }, []);

  return {
    onTapCards,
    activeTapAbilityChoice: enabled ? activeChoice : null,
    pendingTapAbilityChoiceCount: enabled ? queue.length : 0,
    chooseTapAbility,
    dismissTapAbilityChoice,
    dismissAllTapAbilityChoices,
  };
}
