import { useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { AlertTriangle } from 'lucide-react';

import type { CardAbility } from '@cockatrice/sockatrice';
import { usePushToast } from '@app/components';

import { useActivateAbilityCommands } from '../../ui/GameBoardCell/useActivateAbilityCommands';
import { formatAbilityCost } from '../../ui/PlayerBoard/useTapActivatedAbility';
import type { ContextMenuItem } from '../ContextMenu/ContextMenu';
import { abilitiesForZone, useCardSupportAbilities } from './useCardSupportAbilities';

/** The automated non-cycling abilities the server says are activated from the player's hand. */
export function handAbilities(abilities: readonly CardAbility[]): CardAbility[] {
  return abilitiesForZone(abilities, 'hand').filter((a) => !a.isManaAbility && !a.isCycling && a.automated);
}

/** Concise menu label for a hand ability (e.g. `"Suspend 2 ({1}{W})"` instead of the full reminder sentence). */
export function formatHandAbilityLabel(ability: Pick<CardAbility, 'text' | 'cost' | 'index'>, t: TFunction): string {
  const trimmed = ability.text.trim();
  const suspendMatch = /^(Suspend\s+\d+)\b/.exec(trimmed);
  if (suspendMatch) {
    const cost = formatAbilityCost(ability.cost);
    return cost ? t('CardMenu.handAbilityWithCost', { name: suspendMatch[1], cost }) : suspendMatch[1];
  }
  if (/^Ninjutsu$/i.test(trimmed) && ability.cost.trim() !== '') {
    return t('CardMenu.handAbilityWithCost', { name: trimmed, cost: formatAbilityCost(ability.cost) });
  }
  return trimmed || ability.cost || String(ability.index);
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

  const cardId = target?.cardId;
  const name = target?.name ?? '';
  const validTarget = enabled && cardId != null && Number.isFinite(cardId) && name !== '';
  const abilities = useCardSupportAbilities(gameId, validTarget, name);

  const activate = useCallback(
    (id: number, ability: CardAbility) => {
      commands?.activateAbility(
        {
          cardId: id,
          abilityIndex: ability.index,
          zone: 'hand',
          ...(ability.abilityKey !== '' ? { abilityKey: ability.abilityKey } : {}),
          ...(ability.cost !== '' ? { payCost: true } : {}),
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
    [commands, name, onDone, pushToast, t],
  );

  return useMemo(() => {
    if (!validTarget || !commands || cardId == null || !abilities) {
      return [];
    }
    return handAbilities(abilities).map((ability) => ({
      label: formatHandAbilityLabel(ability, t),
      onClick: () => activate(cardId, ability),
    }));
  }, [validTarget, commands, cardId, abilities, activate, t]);
}
