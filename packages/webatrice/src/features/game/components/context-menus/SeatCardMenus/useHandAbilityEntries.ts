import { useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { AlertTriangle } from 'lucide-react';

import { resolveCostParts, type CardAbility } from '@autotrice/sockatrice';
import { usePushToast } from '@app/components';
import { abilityTextInWords, formatAbilityCost } from '@app/utils';

import { isTargetingStackLocked, useIsTargetingStackLocked } from '../../../hooks/boardInteractionMode';
import { useActivateAbilityCommands } from '../../ui/GameBoardCell/useActivateAbilityCommands';
import type { ContextMenuItem } from '../ContextMenu/ContextMenu';
import { abilitiesForZone, useCardSupportAbilities } from './useCardSupportAbilities';

/** The automated non-cycling abilities the server says are activated from the player's hand. */
export function handAbilities(abilities: readonly CardAbility[]): CardAbility[] {
  return abilitiesForZone(abilities, 'hand').filter((a) => !a.isManaAbility && !a.isCycling && a.automated);
}

/** Concise menu label for a hand ability (e.g. `"Suspend 2 ({1}{W})"` instead of the full reminder sentence). */
export function formatHandAbilityLabel(
  ability: Pick<CardAbility, 'text' | 'cost' | 'costParts' | 'index'>,
  t: TFunction,
  cardName?: string,
): string {
  const trimmed = ability.text.trim();
  const suspendMatch = /^(Suspend\s+\d+)\b/.exec(trimmed);
  if (suspendMatch) {
    const cost = formatAbilityCost(ability.cost, t, cardName, ability.costParts);
    return cost ? t('CardMenu.handAbilityWithCost', { name: suspendMatch[1], cost }) : suspendMatch[1];
  }
  if (/^Ninjutsu$/i.test(trimmed) && (ability.costParts?.length || ability.cost.trim() !== '')) {
    return t('CardMenu.handAbilityWithCost', {
      name: trimmed,
      cost: formatAbilityCost(ability.cost, t, cardName, ability.costParts),
    });
  }
  return abilityTextInWords({ text: trimmed, cost: ability.cost, costParts: ability.costParts }, t, cardName)
    || String(ability.index);
}

/**
 * Hand-zone activated ability entries (Command_ActivateAbility with zone `"hand"`), built from
 * `Response_CardSupport.abilities` for automated abilities such as Suspend (`K:Suspend:N:cost`) and
 * Ninjutsu. Offered only in games with automated card effects when the server reports the ability.
 */
export function useHandAbilityEntries({
  gameId,
  enabled,
  target,
  onDone,
}: {
  gameId: number | undefined;
  /** Own hand, automation on, not read-only. */
  enabled: boolean;
  target: { cardId: number; name: string } | undefined;
  onDone: () => void;
}): ContextMenuItem[] {
  const { t } = useTranslation();
  const pushToast = usePushToast();
  const commands = useActivateAbilityCommands(gameId);
  const targetingLocked = useIsTargetingStackLocked(gameId);

  const cardId = target?.cardId;
  const name = target?.name ?? '';
  const validTarget = enabled && cardId != null && Number.isFinite(cardId) && name !== '';
  const abilities = useCardSupportAbilities(gameId, validTarget, name);

  const activate = useCallback(
    (id: number, ability: CardAbility) => {
      if (isTargetingStackLocked(gameId)) {
        return;
      }
      commands?.activateAbility(
        {
          cardId: id,
          abilityIndex: ability.index,
          zone: 'hand',
          ...(ability.abilityKey !== '' ? { abilityKey: ability.abilityKey } : {}),
          ...(resolveCostParts(ability).length > 0 ? { payCost: true } : {}),
        },
        (result) => {
          if (result.status === 'activated') {
            return;
          }
          if (result.status === 'unsupported' || result.failure !== undefined) {
            pushToast(t('CardMenu.activateFailed', { card: name }), {
              severity: 'warning',
              icon: AlertTriangle,
              sessionScoped: true,
            });
          }
        },
      );
      onDone();
    },
    [commands, gameId, name, onDone, pushToast, t],
  );

  return useMemo(() => {
    if (!validTarget || !commands || cardId == null || !abilities) {
      return [];
    }
    const lockProps = targetingLocked
      ? { disabled: true, disabledReason: t('CardMenu.targetingLocked') }
      : {};
    return handAbilities(abilities).map((ability) => ({
      label: formatHandAbilityLabel(ability, t, name),
      ...lockProps,
      onClick: () => activate(cardId, ability),
    }));
  }, [validTarget, commands, cardId, abilities, activate, name, targetingLocked, t]);
}
