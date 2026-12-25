import { useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle } from 'lucide-react';

import { ZoneName, type CardAbility } from '@autotrice/sockatrice';
import { games } from '@autotrice/data';
import { useAppSelector } from '@app/store';
import { usePushToast } from '@app/components';
import { costTextInWords } from '@app/utils';

import { isTargetingStackLocked, useIsTargetingStackLocked } from '../../../hooks/boardInteractionMode';
import { useActivateAbilityCommands } from '../../ui/GameBoardCell/useActivateAbilityCommands';
import type { ContextMenuItem } from '../ContextMenu/ContextMenu';
import { useCardSupportAbilities } from './useCardSupportAbilities';

/** The hand keyword abilities (Cycling, TypeCycling) the server lists for a card. */
export function cyclingAbilities(abilities: readonly CardAbility[]): CardAbility[] {
  return abilities.filter((a) => a.isCycling && a.automated);
}

/**
 * "Cycle" entries for a card in the player's own hand (Command_ActivateAbility with zone hand and `cycle`), one
 * per hand cycling ability the server lists (Response_CardSupport.abilities with is_cycling). Offered only in
 * games with automated card effects, and only when the server reports the ability: an old server or a game
 * without automation lists nothing, so there is no entry. Optional: moving the card by hand is always
 * available; a refusal arrives as the server's notice (and a toast here when no notice does).
 */
export function useCycleEntry({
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
  const boardRevision = useAppSelector((state) => {
    if (!validTarget || gameId == null) {
      return '';
    }
    const players = games.Selectors.getPlayers(state, gameId);
    if (!players) {
      return '';
    }
    return Object.entries(players)
      .sort(([a], [b]) => Number(a) - Number(b))
      .map(([pid, player]) => {
        const order = player.zones[ZoneName.TABLE]?.order;
        return order && order.length > 0 ? `${pid}:${order.join(',')}` : '';
      })
      .filter(Boolean)
      .join(';');
  });
  const abilities = useCardSupportAbilities(gameId, validTarget, name, validTarget ? cardId : undefined, boardRevision);

  const cycle = useCallback(
    (id: number, ability: CardAbility) => {
      if (isTargetingStackLocked(gameId)) {
        return;
      }
      commands?.activateAbility({
        cardId: id,
        abilityIndex: ability.index,
        cycle: true,
        ...(ability.abilityKey !== '' ? { abilityKey: ability.abilityKey } : {}),
        payCost: true,
      }, (result) => {
        if (result.status === 'activated') {
          return;
        }
        if (result.status === 'unsupported' || result.failure !== undefined) {
          pushToast(t('CardMenu.cycleFailed', { card: name }), {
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

  return useMemo(() => {
    if (!validTarget || !commands || cardId == null || !abilities) {
      return [];
    }
    const lockProps = targetingLocked
      ? { disabled: true, disabledReason: t('CardMenu.targetingLocked') }
      : {};
    return cyclingAbilities(abilities).map((ability) => ({
      // Plain Cycling is index 0; TypeCycling lines carry the server's label ("Plainscycling {1}").
      label: ability.index === 0 ? t('CardMenu.cycle') : costTextInWords(ability.text, t, name) || t('CardMenu.cycle'),
      ...lockProps,
      onClick: () => cycle(cardId, ability),
    }));
  }, [validTarget, commands, cardId, abilities, cycle, name, targetingLocked, t]);
}
