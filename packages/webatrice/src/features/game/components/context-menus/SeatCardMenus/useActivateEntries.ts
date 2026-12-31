import { useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle } from 'lucide-react';

import type { CardAbility } from '@autotrice/sockatrice';
import { usePushToast } from '@app/components';
import { abilityTextInWords } from '@app/utils';

import { isTargetingStackLocked, useIsTargetingStackLocked } from '../../../hooks/boardInteractionMode';
import { useActivateAbilityCommands } from '../../ui/GameBoardCell/useActivateAbilityCommands';
import { useGameDialogsContext } from '../../ui/GameDialogsContext';
import { abilityHasNonTapCost } from '../../ui/PlayerBoard/useTapActivatedAbility';
import { xCostPrompt } from '../../../hooks/dialogs/seatPrompts';
import type { ContextMenuItem } from '../ContextMenu/ContextMenu';
import { useAbilityBoardRevision } from './useAbilityBoardRevision';
import { abilitiesForZone, useCardSupportAbilities } from './useCardSupportAbilities';

export interface ActivateTarget {
  /** Numeric card id on the battlefield. */
  cardId: number;
  name: string;
  faceDown: boolean;
  /** The counters on the card; its loyalty limits the X of a -X ability. */
  counters?: CardCounters;
}

type CardCounters = readonly { value: number; counterType?: string }[];

/** A cost that is only one loyalty token (`AddCounter<1/LOYALTY>`, `SubCounter<X/LOYALTY>`): the server always pays it. */
export const LOYALTY_ONLY_COST = /^(?:AddCounter|SubCounter)<[^<>]*\/LOYALTY>$/;

/**
 * True when a Forge `Cost$` string charges the mana X (`X T`, `2 X`, `X X`), which
 * `Command_ActivateAbility.x` sets. X inside a cost part (`Sac<X/Creature>`, `PayLife<X>`) is
 * that part's amount, not the mana X, so only standalone tokens outside `<...>` count.
 */
export function costHasXMana(cost: string): boolean {
  const tokens: string[] = [];
  let token = '';
  let depth = 0;
  for (const ch of cost) {
    if (depth > 0) {
      if (ch === '>') {
        depth--;
      }
      continue;
    }
    if (ch === '<') {
      depth++;
      if (token !== '') {
        tokens.push(token);
        token = '';
      }
      continue;
    }
    if (/\s/.test(ch)) {
      if (token !== '') {
        tokens.push(token);
        token = '';
      }
      continue;
    }
    token += ch;
  }
  if (token !== '') {
    tokens.push(token);
  }
  return tokens.includes('X');
}

/** A loyalty cost of X counters (`SubCounter<X/LOYALTY>`, "-X"). */
const LOYALTY_X_COST = /^SubCounter<X\/LOYALTY>$/;

/**
 * True when the player announces X for this cost (`Command_ActivateAbility.x`): the mana X, or a
 * loyalty ability's -X. Every place that activates an ability asks for X on it before sending;
 * without x the server leaves the cost unpaid and can't resolve the ability.
 */
export function costAsksForX(cost: string): boolean {
  return costHasXMana(cost) || LOYALTY_X_COST.test(cost.trim());
}

/** The most X can be for this cost: the card's loyalty for a -X ability; undefined when nothing here limits it. */
export function maxXForCost(cost: string, counters: CardCounters | undefined): number | undefined {
  return LOYALTY_X_COST.test(cost.trim()) ? counters?.find((c) => c.counterType === 'loyalty')?.value : undefined;
}

/** An ability the server can run as an ability token on the battlefield: not mana or cycling, and activated from the table. */
export function activatableAbilities(abilities: readonly CardAbility[]): CardAbility[] {
  return abilitiesForZone(abilities, 'table').filter((a) => !a.isManaAbility && !a.isCycling && a.automated);
}

/**
 * Generic "Activate: <ability text>" entries for a permanent, built from the server's own ability
 * list (Response_CardSupport.abilities), never from card names. Offered only in games with automated
 * card effects, on the player's own face-up permanents. Nothing here gates tapping, moving or
 * resolving by hand; a refusal arrives as the server's notice (and a toast here when no notice does).
 */
export function useActivateEntries({
  gameId,
  enabled,
  target,
  onDone,
}: {
  gameId: number | undefined;
  /** Own seat, automation on, not read-only. */
  enabled: boolean;
  target: ActivateTarget | undefined;
  onDone: () => void;
}): ContextMenuItem[] {
  const { t } = useTranslation();
  const pushToast = usePushToast();
  const commands = useActivateAbilityCommands(gameId);
  const targetingLocked = useIsTargetingStackLocked(gameId);
  const { openPrompt } = useGameDialogsContext();

  const name = target && !target.faceDown && Number.isFinite(target.cardId) ? target.name : '';
  // Query by card id so the server also lists abilities the permanent gained (Urza's Saga chapter II),
  // and refetch when the board changes in a way that can grant or remove one.
  const cardId = name !== '' ? target?.cardId : undefined;
  const boardRevision = useAbilityBoardRevision(gameId, cardId, enabled && cardId !== undefined);
  const abilities = useCardSupportAbilities(gameId, enabled, name, cardId, boardRevision, { keepStale: true });

  const activate = useCallback(
    (cardId: number, ability: CardAbility, payCost: boolean, x?: number) => {
      if (isTargetingStackLocked(gameId)) {
        return;
      }
      commands?.activateAbility({
        cardId,
        abilityIndex: ability.index,
        ...(ability.abilityKey !== '' ? { abilityKey: ability.abilityKey } : {}),
        ...(payCost ? { payCost: true } : {}),
        ...(x !== undefined ? { x } : {}),
      }, (result) => {
        if (result.status === 'activated') {
          return;
        }
        // The server's RESOLVE_REFUSED notice says why for a refusal; a transport failure or a server
        // that cannot run it has sent none.
        if (result.status === 'unsupported' || result.failure !== undefined) {
          pushToast(t('CardMenu.activateFailed', { card: name }), {
            severity: 'warning',
            icon: AlertTriangle,
            sessionScoped: true,
          });
        }
      });
      onDone();
    },
    [commands, gameId, name, onDone, pushToast, t],
  );

  const askXThenActivate = useCallback(
    ({ cardId, counters }: ActivateTarget, ability: CardAbility, payCost: boolean) => {
      if (isTargetingStackLocked(gameId)) {
        return;
      }
      onDone();
      openPrompt(xCostPrompt(t, {
        cardName: name,
        abilityText: abilityTextInWords(ability, t, name) || String(ability.index),
        max: maxXForCost(ability.cost, counters),
        onSubmit: (x) => activate(cardId, ability, payCost, x),
      }));
    },
    [activate, gameId, name, onDone, openPrompt, t],
  );

  return useMemo(() => {
    if (!enabled || !target || !abilities) {
      return [];
    }
    const lockProps = targetingLocked
      ? { disabled: true, disabledReason: t('CardMenu.targetingLocked') }
      : {};
    return activatableAbilities(abilities).flatMap((ability) => {
      const text = abilityTextInWords(ability, t, name) || String(ability.index);
      // A cost beyond tapping is charged by the server only when asked (payCost), as for hand and cycle entries.
      if (!abilityHasNonTapCost(ability.cost) || LOYALTY_ONLY_COST.test(ability.cost.trim())) {
        return [{
          label: t('CardMenu.activateAbility', { text }),
          ...lockProps,
          onClick: () => (costAsksForX(ability.cost)
            ? askXThenActivate(target, ability, false)
            : activate(target.cardId, ability, false)),
        }];
      }
      // With X in the mana cost the server needs the value: ask for it before sending (Command_ActivateAbility.x).
      const payCost = costAsksForX(ability.cost)
        ? () => askXThenActivate(target, ability, true)
        : () => activate(target.cardId, ability, true);
      return [
        { label: t('CardMenu.activateAbility', { text }), ...lockProps, onClick: payCost },
        {
          label: t('CardMenu.activateAbilityUnpaid', { text }),
          ...lockProps,
          onClick: () => activate(target.cardId, ability, false),
        },
      ];
    });
  }, [enabled, target, abilities, activate, askXThenActivate, name, targetingLocked, t]);
}
