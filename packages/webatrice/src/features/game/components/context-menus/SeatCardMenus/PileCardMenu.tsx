import { useMemo } from 'react';
import { resolveCostParts, ZoneName, type ZoneNameValue } from '@autotrice/sockatrice';
import { games } from '@autotrice/data';
import { useAppSelector } from '@app/store';
import { usePushToast } from '@app/components';
import { abilityTextInWords } from '@app/utils';
import { useTranslation } from 'react-i18next';
import { AlertTriangle } from 'lucide-react';

import { isTargetingStackLocked, useIsTargetingStackLocked } from '../../../hooks/boardInteractionMode';
import { makeCardKey } from '../../../utils/CardRegistry/CardRegistryContext';
import { useActivateAbilityCommands } from '../../ui/GameBoardCell/useActivateAbilityCommands';
import { useGameId } from '../../ui/GameIdContext';
import { useGameActionsLocked } from '../../ui/GameReadOnlyContext';
import { faceDownCloneSource, printedCopySource } from '../../ui/PlayerBoard/battlefieldSelectionOps';
import {
  useSeatCommandsContext,
  useSeatInteractionContext,
  useSeatZonesContext,
} from '../../ui/PlayerBoard/PlayerSeatContext';
import { graveCastFaceNames, supportsActiveFace } from '../CardContextMenu/castFaces';
import { ContextMenuPopup, type ContextMenuItem } from '../ContextMenu/ContextMenu';
import { graveCastAbilities, type GraveCastAbility } from './graveCastEntries';
import { abilityHasXMana } from './useActivateEntries';
import { abilitiesForZone, useCardSupportAbilities } from './useCardSupportAbilities';

// Literal keys so the i18n checker sees each domain; the helper also reports the key.
const GRAVE_CAST_LABEL_KEYS: Record<GraveCastAbility['kind'], GraveCastAbility['labelKey']> = {
  flashback: 'CardMenu.castFlashback',
  escape: 'CardMenu.castEscape',
  harmonize: 'CardMenu.castHarmonize',
  mayhem: 'CardMenu.castMayhem',
};

export default function PileCardMenu() {
  const { t } = useTranslation();
  const {
    cardMetaByName,
    exileDisplayList,
    graveDisplayList,
    isSelf,
    menuOwnerId,
    zones,
  } = useSeatZonesContext();
  const {
    cardCommands,
    closeSeatCardMenu,
    menuShortcut,
    relatedViewItemsFor,
    startDrawArrow,
    zoneCommands,
  } = useSeatCommandsContext();
  const {
    gameSelection,
    pileCardMenu,
  } = useSeatInteractionContext();
  const gameId = useGameId();
  const readOnly = useGameActionsLocked();
  const targetingLocked = useIsTargetingStackLocked(gameId);
  const pushToast = usePushToast();
  const activateAbilityCommands = useActivateAbilityCommands(gameId);
  const automateCardEffects = useAppSelector((state) =>
    gameId != null ? games.Selectors.getGame(state, gameId)?.info.automateCardEffects ?? false : false,
  );
  const rulesCapabilities = useAppSelector((state) =>
    gameId != null ? games.Selectors.getGame(state, gameId)?.info.rulesCapabilities : undefined,
  );
  // Grave/exile activations belong to the local player's own face-up card, queried by name: the
  // card-id shortcut is only for the asker's hand, never a pile.
  const pileZone = pileCardMenu?.zone === ZoneName.GRAVE
    ? 'grave'
    // ZoneName.EXILE is the wire name "rfg"; card support and Command_ActivateAbility say "exile".
    : pileCardMenu?.zone === ZoneName.EXILE
      ? 'exile'
      : undefined;
  const pileCard = pileCardMenu && pileZone !== undefined
    ? (pileZone === 'grave' ? graveDisplayList : exileDisplayList).find((c) => c.id === pileCardMenu.cardId)
    : undefined;
  const abilityCardName = isSelf && automateCardEffects && !readOnly && pileCard && !pileCard.faceDown
    ? pileCard.name
    : '';
  const pileAbilities = useCardSupportAbilities(gameId, abilityCardName !== '', abilityCardName);
  // The open pile card's oracle text, from the seat's name-keyed metadata cache. Empty while the
  // lookup is unknown, so the cast entries appear once the text lands.
  const pileCardName = pileCard?.name;
  const pileCardText = useMemo(
    () => (pileCardName ? cardMetaByName.get(pileCardName)?.text ?? '' : ''),
    [cardMetaByName, pileCardName],
  );
  const notifyActivateFailed = () => {
    if (!pileCardMenu) {
      return;
    }
    pushToast(t('CardMenu.activateFailed', { card: pileCardMenu.cardName }), {
      severity: 'warning',
      icon: AlertTriangle,
      sessionScoped: true,
    });
  };

  return (
    <>
      {pileCardMenu &&
      (() => {
        const cardIdNum = Number(pileCardMenu.cardId);
        const numeric = Number.isFinite(cardIdNum);
        const close = closeSeatCardMenu;
        const pileKey = (id: string) => makeCardKey(menuOwnerId, pileCardMenu.zone, Number(id));
        const selectPileCards = (ids: readonly string[]) => {
          gameSelection?.setSelectedCardKeys(new Set(ids.map(pileKey)));
          close();
        };
        const selectedInView = pileCardMenu.viewCardIds.filter(
          (id) => gameSelection?.selectedCardKeys.has(pileKey(id)),
        );
        const cloneIds = selectedInView.includes(pileCardMenu.cardId)
          ? selectedInView
          : [pileCardMenu.cardId];
        const pileCards = pileCardMenu.zone === ZoneName.GRAVE
          ? graveDisplayList
          : pileCardMenu.zone === ZoneName.EXILE
            ? exileDisplayList
            : zones.customZones?.find((z) => z.name === pileCardMenu.zone)?.cards ?? [];
        // One entry per automated ability the server lists for this pile's zone. Unearth keeps its
        // dedicated request; every other ability sends the zone it is activated from, its ability
        // key when a static grants it, and pays its cost when it has one. X stays with the
        // battlefield X prompt, so an X-cost ability is not offered here.
        const pileAbilityItems: ContextMenuItem[] = numeric && activateAbilityCommands && pileZone
          ? (() => {
            const zone = pileZone;
            return abilitiesForZone(pileAbilities ?? [], zone)
              .filter((ability) => ability.automated && !abilityHasXMana(ability))
              .map((ability) => {
                const unearth = /^unearth\b/i.test(ability.text.trim());
                const lockProps = targetingLocked && !ability.isManaAbility
                  ? { disabled: true, disabledReason: t('CardMenu.targetingLocked') }
                  : {};
                return {
                  label: t('CardMenu.activateAbility', {
                    text: abilityTextInWords(ability, t, pileCardMenu.cardName) || String(ability.index),
                  }),
                  ...lockProps,
                  onClick: () => {
                    if (!ability.isManaAbility && isTargetingStackLocked(gameId)) {
                      return;
                    }
                    activateAbilityCommands.activateAbility({
                      cardId: cardIdNum,
                      abilityIndex: ability.index,
                      zone: unearth ? 'grave' : zone,
                      ...(unearth
                        ? {
                          unearth: true,
                          // The server charges the Unearth cost only when asked.
                          payCost: true,
                        }
                        : {
                          ...(resolveCostParts(ability).length > 0 ? { payCost: true } : {}),
                          ...(ability.abilityKey !== '' ? { abilityKey: ability.abilityKey } : {}),
                        }),
                    }, (result) => {
                      if (result.status === 'activated') {
                        return;
                      }
                      if (result.status === 'unsupported' || result.failure !== undefined) {
                        notifyActivateFailed();
                      }
                    });
                    close();
                  },
                };
              });
          })()
          : [];
        // Flashback, Escape, Harmonize and Mayhem are casts, not activations (the server casts them
        // by moving the card from the graveyard to the stack), so each entry sends the same plain
        // move as Move to -> Stack: no pay_cost, ability index or unearth. Only the local player's
        // own face-up graveyard card is offered them, and the keyword casts only with automation on.
        // A card with several castable faces (Adventure, split, modal) also gets one entry per face, and that move
        // names the face: without one the server reads the spell as the card's front face.
        const graveCastItem = (label: string, activeFace?: string): ContextMenuItem => ({
          label,
          ...(targetingLocked ? { disabled: true, disabledReason: t('CardMenu.targetingLocked') } : {}),
          onClick: () => {
            if (isTargetingStackLocked(gameId)) {
              return;
            }
            const card = activeFace ? { id: cardIdNum, activeFace } : cardIdNum;
            zoneCommands.moveCards(ZoneName.GRAVE, [card], { zone: ZoneName.STACK });
            close();
          },
        });
        const graveCastItems: ContextMenuItem[] = numeric && zoneCommands && pileZone === 'grave'
          && isSelf && !readOnly && pileCard && !pileCard.faceDown
          ? [
            ...(automateCardEffects ? graveCastAbilities(pileCardText) : [])
              .map((ability) => graveCastItem(t(GRAVE_CAST_LABEL_KEYS[ability.kind]))),
            ...(supportsActiveFace(rulesCapabilities) ? graveCastFaceNames(cardMetaByName.get(pileCard.name)) : [])
              .map((name) => graveCastItem(t('CardMenu.playFlipside', { name }), name)),
          ]
          : [];
        const items: ContextMenuItem[] = [
          ...graveCastItems,
          {
            // "Draw arrow..." — enters pending-arrow mode with the
            // source pointing at THIS grave/exile card. The window-
            // level resolver above handles the target pick; the wire
            // fires with startZone = the pile's zone (GRAVE / EXILE)
            // so both clients render the arrow off the pile. Only
            // battlefield cards / player anchors are valid targets
            // — Cockatrice never lets you target grave/exile cards.
            label: t('CardMenu.drawArrow'),
            ...menuShortcut('game.drawArrow'),
            onClick: () => {
              if (numeric) {
                startDrawArrow({
                  sourceCardId: cardIdNum,
                  sourceCardName: pileCardMenu.cardName,
                  sourceZone: pileCardMenu.zone as ZoneNameValue,
                });
              }
              close();
            },
          },
          {
            // "Clone" — creates a token copy on the LOCAL player's
            // battlefield (Command_CreateToken is sent by the local
            // client so the server assigns ownership accordingly).
            // Grave cards don't carry PT / color / annotation state
            // (they were reset when they left the battlefield per
            // resetCardState), so pass empties. Only wired when we
            // have a real numeric card id (mock-id no-op).
            label: t('CardMenu.clone'),
            ...menuShortcut('game.cloneCard'),
            onClick: () => {
              if (numeric) {
                for (const id of cloneIds) {
                  const pileCard = pileCards.find((pc) => pc.id === id);
                  if (pileCard) {
                    // A face-down card's copy is a nameless face-down 2/2; never send the hidden card (#644).
                    cardCommands.clone(pileCard.faceDown ? faceDownCloneSource(0) : {
                      name: pileCard.name,
                      providerId: pileCard.scryfallId,
                      color: '',
                      pt: '',
                      annotation: '',
                      y: 0,
                    });
                  }
                }
              }
              close();
            },
          },
          {
            label: t('CardMenu.copy'),
            ...menuShortcut('game.copyCard'),
            onClick: () => {
              for (const pileCard of numeric ? pileCards.filter((pc) => cloneIds.includes(pc.id)) : []) {
                cardCommands.clone(printedCopySource(pileCard, (name) => cardMetaByName.get(name)));
              }
              close();
            },
          },
          ...pileAbilityItems,
          {
            label: t('CardMenu.selectAll'),
            ...menuShortcut('game.selectAllBattlefield'),
            onClick: () => selectPileCards(pileCardMenu.viewCardIds),
          },
          {
            label: t('CardMenu.selectColumn'),
            ...menuShortcut('game.selectColumnBattlefield'),
            onClick: () => selectPileCards(pileCardMenu.columnCardIds),
          },
          ...relatedViewItemsFor(pileCardMenu.cardName),
        ];
        return (
          <ContextMenuPopup
            items={items}
            anchor={{ x: pileCardMenu.x, y: pileCardMenu.y }}
            label={pileCardMenu.cardName}
            onClose={closeSeatCardMenu}
          />
        );
      })()}
    </>
  );
}
