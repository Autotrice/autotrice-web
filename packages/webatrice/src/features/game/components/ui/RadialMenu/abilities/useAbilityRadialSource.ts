import { createElement, useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle } from 'lucide-react';

import { ZoneName, type CardAbility } from '@autotrice/sockatrice';
import { games } from '@autotrice/data';
import { useAppSelector } from '@app/store';
import { ManaSymbol, usePushToast } from '@app/components';
import { usePreference } from '@app/hooks';
import { abilityTextInWords } from '@app/utils';

import { abilityAsksForX, isLoyaltyOnlyCost, maxXForAbility } from '../../../context-menus/SeatCardMenus/useActivateEntries';
import { isTargetingStackLocked } from '../../../../hooks/boardInteractionMode';
import { xCostPrompt } from '../../../../hooks/dialogs/seatPrompts';
import { supportsCardSupportQuery } from '../../../CardPreviewPane/CardSupportBadge';
import { useActivateAbilityCommands } from '../../GameBoardCell/useActivateAbilityCommands';
import { useCardSupportQuery } from '../../GameBoardCell/useCardSupportCommands';
import { useGameDialogsContext } from '../../GameDialogsContext';
import { useGameId } from '../../GameIdContext';
import { useGameActionsLocked } from '../../GameReadOnlyContext';
import type { BattlefieldCardViewModel } from '../../PlayerBoard/playerBoard.types';
import { abilityAsksOnTap, abilityPopOutApplies } from '../../PlayerBoard/tapDecision';
import { abilityHasNonTapCost } from '../../PlayerBoard/useTapActivatedAbility';
import { useRegisterRadialSource } from '../activation/RadialGestureContext';
import type { RadialCardRef, RadialSource } from '../activation/radialSources';
import type { RadialOption } from '../radialMenu.types';
import type { SeatCardMeta } from '../../PlayerBoard/useSeatCardMetadata';
import { abilityRadialOptions, type AbilityRadialOption } from './abilityRadialOptions';

export interface UseAbilityRadialSourceArgs {
  playerId: number;
  /** The seat is the local player's and they may act. */
  enabled: boolean;
  /** The seat's own battlefield cards. */
  battlefield: readonly (BattlefieldCardViewModel & { ownerPlayerId?: number })[];
  /** The card database entries the seat already holds, by card name. */
  cardMetaByName: ReadonlyMap<string, SeatCardMeta>;
  /**
   * Taps or untaps the card (with the selection, as click-to-tap does). Offered as the pop-out's first chip, and run
   * when no ability turns out usable, for players whose single click taps (double-click to play off).
   */
  onToggleTapped?: (card: BattlefieldCardViewModel) => void;
  /**
   * What tapping the card gives when that is one kind of mana (Command Beacon's {C}): the Tap option shows it instead
   * of a bare tap symbol. Read when the pop-out opens; its pick is still `onToggleTapped`.
   */
  soleManaOf?: (card: BattlefieldCardViewModel) => RadialOption | null;
  /**
   * `useLandTapMana().tapServerMana`: sends Command_TapForMana for the card (the server's sacrifice answer opens the
   * existing picker) and returns false when the server is not tapping for this seat. Absent: a mana ability with a
   * sacrifice cost is not offered, as the server refuses it on activateAbility.
   */
  onTapForMana?: (card: BattlefieldCardViewModel, abilityKey?: string) => boolean;
  /**
   * `useLandTapMana().listsPaidMana`: the card has mana abilities that cost mana beside others (a filter land, Shimmering
   * Grotto). They are listed here with their cost and picked like a sacrifice one. Read when the pop-out opens.
   */
  listsPaidMana?: (card: BattlefieldCardViewModel) => boolean;
  /** `useLandTapMana().listsUntappedMana`: the card has mana abilities that do not tap it (Treasonous Ogre), listed here too. */
  listsUntappedMana?: (card: BattlefieldCardViewModel) => boolean;
}

/** Id of the Tap/Untap chip, the first in an ability pop-out. */
export const TAP_TOGGLE_OPTION_ID = 'ability:__tap';

/**
 * Offers a permanent's activated abilities in its pop-out as text chips. The list comes from the same server query
 * the context menu uses (`Command_QueryCardSupport` by card id), asked once when the pop-out opens for the card,
 * never per rendered card; a pick sends the same `activateAbility` command as the menu's "Activate:" entry.
 * An X in the cost is asked with the existing X prompt, and a mode choice arrives from the server after the command.
 */
export function useAbilityRadialSource({
  playerId,
  enabled,
  battlefield,
  cardMetaByName,
  onToggleTapped,
  soleManaOf,
  onTapForMana,
  listsPaidMana,
  listsUntappedMana,
}: UseAbilityRadialSourceArgs): void {
  const { t } = useTranslation();
  const gameId = useGameId();
  const readOnly = useGameActionsLocked();
  const pushToast = usePushToast();
  const { openPrompt } = useGameDialogsContext();
  const queryCardSupport = useCardSupportQuery();
  const doubleClickToPlay = usePreference('doubleClickToPlay');
  const commands = useActivateAbilityCommands(gameId);
  const automateCardEffects = useAppSelector((state) =>
    gameId != null ? games.Selectors.getGame(state, gameId)?.info.automateCardEffects ?? false : false,
  );
  const rulesCapabilities = useAppSelector((state) =>
    gameId != null ? games.Selectors.getGame(state, gameId)?.info.rulesCapabilities : undefined,
  );
  const active = enabled && !readOnly && automateCardEffects && supportsCardSupportQuery(rulesCapabilities)
    && gameId != null && !!queryCardSupport;

  const cardFor = useCallback((ref: RadialCardRef) => (ref.zone === ZoneName.TABLE && ref.playerId === playerId
    ? battlefield.find((c) => Number(c.id) === ref.cardId && (c.ownerPlayerId ?? playerId) === playerId)
    : undefined), [battlefield, playerId]);

  const activate = useCallback((card: BattlefieldCardViewModel, ability: CardAbility, payCost: boolean, x?: number) => {
    commands?.activateAbility({
      cardId: Number(card.id),
      abilityIndex: ability.index,
      ...(ability.abilityKey !== '' ? { abilityKey: ability.abilityKey } : {}),
      ...(payCost ? { payCost: true } : {}),
      ...(x !== undefined ? { x } : {}),
    }, (result) => {
      if (result.status === 'activated') {
        return;
      }
      if (result.status === 'unsupported' || result.failure !== undefined) {
        pushToast(t('CardMenu.activateFailed', { card: card.name }), {
          severity: 'warning',
          icon: AlertTriangle,
          sessionScoped: true,
        });
      }
    });
  }, [commands, pushToast, t]);

  const source = useMemo<RadialSource | null>(() => {
    if (!active || !queryCardSupport || gameId == null) {
      return null;
    }
    return {
      options: () => null,
      onCommit: () => undefined,
      deferred: {
        applies: (ref) => {
          const card = cardFor(ref);
          // Only a card whose text reads like an activated ability: a click on anything else is left alone.
          // Tapped, its mana abilities are no choice, so a click untaps it at once.
          return !!card && abilityPopOutApplies(card, cardMetaByName.get(card.name),
            () => !!listsPaidMana?.(card) || !!listsUntappedMana?.(card));
        },
        asksOnTap: (ref) => {
          const card = cardFor(ref);
          return !!card && abilityAsksOnTap(cardMetaByName.get(card.name), () => !!listsPaidMana?.(card));
        },
        loadingLabel: t('AbilityRadial.loading'),
        // Tapping by click must stay possible on a card the pop-out claims (Prodigal Sorcerer, Equipment, a planeswalker).
        lead: (ref) => {
          const card = cardFor(ref);
          if (!card || !onToggleTapped) {
            return [];
          }
          const mana = card.tapped ? null : soleManaOf?.(card);
          if (mana) {
            return [{
              id: TAP_TOGGLE_OPTION_ID,
              label: t('AbilityRadial.tapForMana', { mana: mana.label }),
              icon: mana.icon,
              ...(mana.dimmed ? { dimmed: true } : {}),
            }];
          }
          return [{
            id: TAP_TOGGLE_OPTION_ID,
            label: t(card.tapped ? 'AbilityRadial.untap' : 'AbilityRadial.tap'),
            // A round option on the arc, like a land's mana: the abilities fan out beside the card under it.
            icon: createElement(ManaSymbol, { token: card.tapped ? '{Q}' : '{T}', size: 30 }),
          }];
        },
        fallback: (ref) => {
          const card = cardFor(ref);
          if (card && !doubleClickToPlay) {
            onToggleTapped?.(card);
          }
        },
        load: async (ref) => {
          const card = cardFor(ref);
          if (!card || card.faceDown) {
            return null;
          }
          const base = { cardName: card.name, cardId: ref.cardId };
          let support = await queryCardSupport(gameId, base);
          // A multi-face card needs the face; the battlefield name is the face showing.
          if (support && support.abilities.length === 0 && support.faceNames.length > 1) {
            support = await queryCardSupport(gameId, { ...base, faceName: card.name });
          }
          const options = abilityRadialOptions(support?.abilities ?? [], t, {
            sacrifice: !!onTapForMana,
            paid: !!onTapForMana && !!listsPaidMana?.(card),
            untapped: !!onTapForMana && !!listsUntappedMana?.(card),
          }, card.tapped, card.name);
          if (options.length === 0) {
            return null;
          }
          // A target pick in progress locks abilities (#712): they show, but stay disabled until it ends.
          if (isTargetingStackLocked(gameId)) {
            return options.map((o) => ({ ...o, disabled: true, disabledReason: t('CardMenu.targetingLocked') }));
          }
          return options;
        },
        onCommit: (ref, option) => {
          const card = cardFor(ref);
          if (card && option.id === TAP_TOGGLE_OPTION_ID) {
            onToggleTapped?.(card);
            return;
          }
          const ability = (option as AbilityRadialOption).ability;
          if (!card || !ability) {
            return;
          }
          // The pop-out may have opened before a target pick began: nothing goes on the stack until it ends (#712).
          if (isTargetingStackLocked(gameId)) {
            pushToast(t('CardMenu.targetingLocked'), { severity: 'warning', icon: AlertTriangle, sessionScoped: true });
            return;
          }
          // A mana ability is a tap for mana, not an activation: the server pays its cost, or asks what to sacrifice.
          if (ability.isManaAbility) {
            if (!onTapForMana?.(card, ability.abilityKey || `A:${ability.index}`)) {
              pushToast(t('CardMenu.activateFailed', { card: card.name }), {
                severity: 'warning',
                icon: AlertTriangle,
                sessionScoped: true,
              });
            }
            return;
          }
          // A cost beyond tapping is charged by the server only when asked (payCost), as for the context menu.
          const payCost = abilityHasNonTapCost(ability) && !isLoyaltyOnlyCost(ability);
          if (abilityAsksForX(ability)) {
            openPrompt(xCostPrompt(t, {
              cardName: card.name,
              abilityText: abilityTextInWords(ability, t, card.name) || String(ability.index),
              max: maxXForAbility(ability, card.counters),
              onSubmit: (x) => {
                if (isTargetingStackLocked(gameId)) {
                  pushToast(t('CardMenu.targetingLocked'), { severity: 'warning', icon: AlertTriangle, sessionScoped: true });
                  return;
                }
                activate(card, ability, payCost, x);
              },
            }));
          } else {
            activate(card, ability, payCost);
          }
        },
      },
    };
  }, [
    active, queryCardSupport, gameId, cardFor, cardMetaByName, activate, openPrompt, onToggleTapped, soleManaOf,
    onTapForMana, listsPaidMana, listsUntappedMana, doubleClickToPlay, pushToast, t,
  ]);
  useRegisterRadialSource(source);
}
