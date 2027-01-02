import { usePreference } from '@app/hooks';
import { useTranslation } from 'react-i18next';
import { useMemo } from 'react';
import { ZoneName } from '@autotrice/sockatrice';
import { games } from '@autotrice/data';
import { useAppSelector } from '@app/store';

import { useCanActFor } from '../../ui/CardVisualStateContext';
import { EMPTY_CARD_KEYS } from '../../ui/GameSelectionContext';
import {
  useSeatCommandsContext,
  useSeatInteractionContext,
  useSeatZonesContext,
} from '../../ui/PlayerBoard/PlayerSeatContext';
import { toRecipient } from '../../ui/PlayerBoard/revealRecipient';
import { resolveHandOrZoneCardMenu } from '../CardContextMenu/handCardMenu.actions';
import { useCardSupportTokens } from './useCardSupportTokens';
import { buildRelatedTokenItems, buildTransformItems } from '../CardContextMenu/relatedCardActions';
import { ContextMenuPopup, type ContextMenuItem } from '../ContextMenu/ContextMenu';
import { changeArtStore } from '../../../dialogs/ChangeArtDialog/changeArtStore';
import { useGameId } from '../../ui/GameIdContext';
import { useGameActionsLocked } from '../../ui/GameReadOnlyContext';
import { useIsTargetingStackLocked } from '../../../hooks/boardInteractionMode';
import { castableFaceNames, supportsActiveFace } from '../CardContextMenu/castFaces';
import { refreshLibraryView } from '../../../hooks/libraryViewGuard';
import { useSpecialActionOffer } from '../../../hooks/useSpecialActionOffer';
import { useCycleEntry } from './useCycleEntry';
import { useHandAbilityEntries } from './useHandAbilityEntries';
import { isHiddenZone } from '../../../utils/zones';
import { revealedCardsToSeatCards, zoneToSeatCards } from '../../ui/GameBoardCell/usePlayerSeatViewModel';

export default function HandCardMenu() {
  const { t } = useTranslation();
  const playToStack = usePreference('playToStack');
  const {
    battlefieldDisplayList,
    cardMetaByName,
    deckCount,
    handDisplayList,
    isSelf,
    menuOwnerId,
    revealTargets,
    seat,
    tokenMetaByName,
  } = useSeatZonesContext();
  const {
    cardCommands,
    closeSeatCardMenu,
    menuShortcut,
    openMoveXFromTopPrompt,
    relatedViewItemsFor,
    startDrawArrow,
    zoneCommands,
  } = useSeatCommandsContext();
  const {
    gameSelection,
    handCardMenu,
    selection,
    setSelection,
    zoneViewCardMenu,
  } = useSeatInteractionContext();
  const annotateTokens = usePreference('annotateTokens');
  const canModify = useCanActFor()(menuOwnerId);
  const gameId = useGameId();
  const zone = useAppSelector((state) => gameId != null && zoneViewCardMenu
    ? games.Selectors.getZone(state, gameId, menuOwnerId, zoneViewCardMenu.zone)
    : undefined);
  const zoneViewCards = useMemo(
    () => isHiddenZone(zone) ? revealedCardsToSeatCards(zone?.revealedCards) : zoneToSeatCards(zone),
    [zone],
  );

  const readOnly = useGameActionsLocked();
  const targetingLocked = useIsTargetingStackLocked(gameId);
  const automateCardEffects = useAppSelector((state) =>
    gameId != null ? games.Selectors.getGame(state, gameId)?.info.automateCardEffects ?? false : false,
  );
  const rulesCapabilities = useAppSelector((state) =>
    gameId != null ? games.Selectors.getGame(state, gameId)?.info.rulesCapabilities : undefined,
  );
  const handCard = handCardMenu ? handDisplayList.find((c) => c.id === handCardMenu.cardId) : undefined;
  const supportTokens = useCardSupportTokens(handCard?.name);
  const handAbilityTarget = useMemo(
    () => (handCard ? { cardId: Number(handCard.id), name: handCard.name } : undefined),
    [handCard],
  );
  const handAbilityEnabled = isSelf && automateCardEffects && !readOnly && canModify && handCardMenu != null;
  const handAbilityEntries = useHandAbilityEntries({
    gameId,
    enabled: handAbilityEnabled,
    target: handAbilityTarget,
    onDone: closeSeatCardMenu,
  });
  const cycleEntries = useCycleEntry({
    gameId,
    enabled: handAbilityEnabled,
    target: handAbilityTarget,
    onDone: closeSeatCardMenu,
  });

  const specialAction = useSpecialActionOffer({
    enabled: isSelf && canModify && !readOnly,
    battlefieldCards: battlefieldDisplayList,
    cardMeta: (name) => cardMetaByName.get(name),
  });

  const menu = resolveHandOrZoneCardMenu({
    t,
    menu: handCardMenu ?? zoneViewCardMenu,
    ownerId: menuOwnerId,
    menuShortcut,
    canModify,
    targetingLocked,
    commanderRules: seat.commanderRules,
    revealTargets,
    handCards: handDisplayList,
    zoneViewCards,
    handSelection: selection,
    setHandSelection: setSelection,
    selectedCardKeys: gameSelection?.selectedCardKeys ?? EMPTY_CARD_KEYS,
    setSelectedCardKeys: (keys) => gameSelection?.setSelectedCardKeys(keys),
    cardMeta: (name) => cardMetaByName.get(name),
    deckSize: deckCount,
    playToStack,
    moveCards: zoneCommands.moveCards,
    revealCards: (zone, targetPlayerId, cardIds) => zoneCommands.reveal(zone, toRecipient(targetPlayerId), { cardIds }),
    cloneCard: cardCommands.clone,
    onStaleLibraryView: () => {
      if (gameId != null && zoneCommands.dumpLibrary) {
        refreshLibraryView(
          (_gid, { numberCards, isReversed }) => zoneCommands.dumpLibrary?.({ numberCards, isReversed }),
          gameId,
          menuOwnerId,
          zone,
        );
      }
      closeSeatCardMenu();
    },
    promptMoveXFromTop: openMoveXFromTopPrompt,
    startArrow: startDrawArrow,
    specialAction,
    relatedViewItems: relatedViewItemsFor,
    castFaces: (name) => {
      const meta = cardMetaByName.get(name);
      return supportsActiveFace(rulesCapabilities)
        ? castableFaceNames(meta).map((n) => {
          const face = meta?.faces?.find((f) => f.name === n);
          const pt = face?.power != null && face.toughness != null ? `${face.power}/${face.toughness}` : undefined;
          return { name: n, typeLine: face?.typeLine, pt };
        })
        : [];
    },
    playFlipsideItem: (card) => buildTransformItems(
      t,
      cardMetaByName.get(card.name),
      card.id,
      card.name,
      cardCommands.createToken,
      annotateTokens,
      {
        targetZone: ZoneName.HAND,
        providerId: card.scryfallId || undefined,
        labelKey: 'CardMenu.playFlipside',
        playToStack,
      },
    )[0],
    tokenItems: (name) =>
      buildRelatedTokenItems(
        t,
        cardMetaByName.get(name)?.related ?? [],
        tokenMetaByName,
        cardCommands.createToken,
        annotateTokens,
        name === handCard?.name ? supportTokens : null,
      ),
    close: closeSeatCardMenu,
  });
  if (!menu) {
    return null;
  }
  const changeArtItems: ContextMenuItem[] = handCardMenu && handCard && isSelf && canModify && !readOnly && gameId != null
    ? [{ divider: true }, {
      label: t('CardMenu.changeArt'),
      onClick: () => {
        changeArtStore.open({
          gameId, zone: ZoneName.HAND, cardId: Number(handCard.id), cardName: handCard.name, providerId: handCard.scryfallId ?? '',
        });
        closeSeatCardMenu();
      },
    }]
    : [];
  const items = [...handAbilityEntries, ...cycleEntries, ...menu.items, ...changeArtItems];
  return <ContextMenuPopup {...menu} items={items} onClose={closeSeatCardMenu} />;
}
