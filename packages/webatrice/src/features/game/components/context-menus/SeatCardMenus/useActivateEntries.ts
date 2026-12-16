import { useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle } from 'lucide-react';

import type { CardAbility } from '@cockatrice/sockatrice';
import { usePushToast } from '@app/components';

import { useActivateAbilityCommands } from '../../ui/GameBoardCell/useActivateAbilityCommands';
import { abilityHasNonTapCost } from '../../ui/PlayerBoard/useTapActivatedAbility';
import type { ContextMenuItem } from '../ContextMenu/ContextMenu';
import { useCardSupportAbilities } from './useCardSupportAbilities';

export interface ActivateTarget {
  /** Numeric card id on the battlefield. */
  cardId: number;
  name: string;
  faceDown: boolean;
}

/** A cost that is only one loyalty token (`AddCounter<1/LOYALTY>`, `SubCounter<X/LOYALTY>`): the server always pays it. */
const LOYALTY_ONLY_COST = /^(?:AddCounter|SubCounter)<[^<>]*\/LOYALTY>$/;

const HAND_ONLY_ABILITY = /^(?:Suspend \d+\b|Ninjutsu\b)/i;

/** An ability the server can run as an ability token on the battlefield: not mana, cycling, or hand-only keywords. */
export function activatableAbilities(abilities: readonly CardAbility[]): CardAbility[] {
  return abilities.filter(
    (a) => !a.isManaAbility && !a.isCycling && a.automated && !HAND_ONLY_ABILITY.test(a.text.trim()),
  );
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

  const name = target && !target.faceDown && Number.isFinite(target.cardId) ? target.name : '';
  const abilities = useCardSupportAbilities(gameId, enabled, name);

  const activate = useCallback(
    (cardId: number, ability: CardAbility, payCost: boolean) => {
      commands?.activateAbility({ cardId, abilityIndex: ability.index, ...(payCost ? { payCost: true } : {}) }, (result) => {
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
    [commands, name, onDone, pushToast, t],
  );

  return useMemo(() => {
    if (!enabled || !target || !abilities) {
      return [];
    }
    return activatableAbilities(abilities).flatMap((ability) => {
      const text = ability.text || ability.cost || String(ability.index);
      // A cost beyond tapping is charged by the server only when asked (payCost), as for hand and cycle entries.
      if (!abilityHasNonTapCost(ability.cost) || LOYALTY_ONLY_COST.test(ability.cost.trim())) {
        return [{ label: t('CardMenu.activateAbility', { text }), onClick: () => activate(target.cardId, ability, false) }];
      }
      return [
        { label: t('CardMenu.activateAbility', { text }), onClick: () => activate(target.cardId, ability, true) },
        {
          label: t('CardMenu.activateAbilityUnpaid', { text }),
          onClick: () => activate(target.cardId, ability, false),
        },
      ];
    });
  }, [enabled, target, abilities, activate, t]);
}
