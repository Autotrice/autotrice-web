import { ZoneName } from '@cockatrice/sockatrice';
import { games } from '@cockatrice/datatrice';
import { useAppSelector } from '@app/store';
import { usePreference } from '@app/hooks';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle } from 'lucide-react';
import { usePushToast } from '@app/components';
import { useReportIssue } from '@app/dialogs';
import type { TFunction } from 'i18next';

import { useCombat } from '../../../hooks/useCombat';
import { useGameId } from '../../ui/GameIdContext';
import { useGameReadOnly } from '../../ui/GameReadOnlyContext';
import { useActivateAbilityCommands } from '../../ui/GameBoardCell/useActivateAbilityCommands';
import { COMMAND_ZONE } from '../../ui/GameBoardCell/useCommanderCommands';
import type { BattlefieldCardOps } from '../../ui/PlayerBoard/useBattlefieldCardOps';
import { usePlayerSeatContext } from '../../ui/PlayerBoard/PlayerSeatContext';
import {
  describeLandSearchTarget,
  resolveFetchlandSpec,
  resolveLandUtilityKind,
} from '../../ui/SeatCard/landSearchRules';
import { counterAbilitiesForCard, type CounterAbilityId } from '../../ui/SeatCard/counterRules';
import { enchantressAbilitiesForCard, type EnchantressAbilityId } from '../../ui/SeatCard/enchantressRules';
import { isLethalDamage } from '../../ui/SeatCard/damage';
import { changeArtStore } from '../../../dialogs/ChangeArtDialog/changeArtStore';
import { useActivateEntries } from './useActivateEntries';
import { buildCardContextMenu, buildOpponentCardMenu } from '../CardContextMenu/cardContextMenu.model';
import { faceBasePT } from '../CardContextMenu/castFaces';
import { ContextMenuPopup, type ContextMenuItem } from '../ContextMenu/ContextMenu';
import { useCardSupportTokens } from './useCardSupportTokens';
import { buildRelatedActionItems } from '../CardContextMenu/relatedCardActions';

function counterAbilityLabel(t: TFunction, id: CounterAbilityId): string {
  switch (id) {
    case 'power_conduit': return t('CounterBanner.abilityPowerConduit');
    case 'hex_parasite': return t('CounterBanner.abilityHexParasite');
    case 'thrull_parasite_remove': return t('CounterBanner.abilityThrullRemove');
    case 'thrull_parasite_extort': return t('CounterBanner.abilityThrullExtort');
    case 'oaka_draw': return t('CounterBanner.abilityOakaDraw');
    case 'satsuki_lore': return t('CounterBanner.abilitySatsukiLore');
    case 'scholar_search': return t('CounterBanner.abilityScholarSearch');
    case 'sigurd_boast': return t('CounterBanner.abilitySigurdBoast');
    case 'xavier_populate': return t('CounterBanner.abilityXavierPopulate');
    case 'xavier_proliferate': return t('CounterBanner.abilityXavierProliferate');
  }
}

function enchantressAbilityLabel(t: TFunction, id: EnchantressAbilityId): string {
  switch (id) {
    case 'tom_bombadil_cascade': return t('EnchantressBanner.menuTomCascade');
    case 'smothering_tithe_treasure': return t('EnchantressBanner.menuSmotheringTithe');
    case 'eivor_combat_damage': return t('EnchantressBanner.menuEivorCombat');
    case 'terra_trance': return t('EnchantressBanner.menuTerraTrance');
    case 'utopia_sprawl_setup': return t('EnchantressBanner.menuUtopiaSprawl');
  }
}

export default function BattlefieldCardMenu() {
  const { t } = useTranslation();
  const {
    battlefieldDisplayList,
    cardCommands,
    cardContextMenu,
    cardMetaByName,
    cardOps,
    closeSeatCardMenu,
    counterManipulation,
    enchantressPayoffs,
    isSelf,
    landSearch,
    relatedViewItemsFor,
    seat,
    menuShortcut,
    tokenMetaByName,
  } = usePlayerSeatContext();
  const annotateTokens = usePreference('annotateTokens');
  const combat = useCombat();
  const { openBugReport } = useReportIssue();
  const gameId = useGameId();
  const readOnly = useGameReadOnly();
  const pushToast = usePushToast();
  const activateAbilityCommands = useActivateAbilityCommands(gameId);
  const automateCardEffects = useAppSelector((state) =>
    gameId != null ? games.Selectors.getGame(state, gameId)?.info.automateCardEffects ?? false : false,
  );
  const card = cardContextMenu ? battlefieldDisplayList.find((bc) => bc.id === cardContextMenu.cardId) : undefined;
  const cardIdNum = Number(cardContextMenu?.cardId);
  const activateTarget = useMemo(
    () => (card ? { cardId: cardIdNum, name: card.name, faceDown: card.faceDown ?? false } : undefined),
    [card, cardIdNum],
  );
  const supportTokens = useCardSupportTokens(card && !card.faceDown ? card.name : undefined);
  const activateEntries = useActivateEntries({
    gameId,
    enabled: isSelf && automateCardEffects && !readOnly && cardContextMenu != null,
    target: activateTarget,
    onDone: closeSeatCardMenu,
  });

  if (!cardContextMenu) {
    return null;
  }
  const ops = cardOps.forCard(cardContextMenu.cardId);
  const run = (op: (cardOps: BattlefieldCardOps) => void) => () => {
    if (ops) {
      op(ops);
    }
    closeSeatCardMenu();
  };
  const selectAll = () => {
    cardOps.selectAll();
    closeSeatCardMenu();
  };

  const tokenItems: ContextMenuItem[] = card
    ? buildRelatedActionItems(
      t,
      {
        related: cardMetaByName.get(card.name)?.related ?? [],
        tokenMeta: tokenMetaByName,
        parentMeta: cardMetaByName.get(card.name),
        sourceCardId: Number.isFinite(cardIdNum) ? cardIdNum : undefined,
        parentName: card.name,
        annotate: annotateTokens,
        supportTokens,
      },
      cardCommands.createToken,
      menuShortcut('game.createRelatedTokens'),
      run((o) => o.createRelatedTokens()),
    )
    : [];
  const relatedViewItems = card ? relatedViewItemsFor(card.name) : [];
  // Generic entries from the server's ability list; name-keyed entries below stay until DH-D5 removes them.
  const abilityItems: ContextMenuItem[] = [...activateEntries];
  if (
    isSelf
    && automateCardEffects
    && !readOnly
    && card
    && !card.faceDown
    && card.prepared
    && Number.isFinite(cardIdNum)
    && activateAbilityCommands
  ) {
    const cardName = card.name;
    abilityItems.unshift({
      label: t('CardMenu.castPrepared'),
      onClick: () => {
        activateAbilityCommands.activateAbility(
          { cardId: cardIdNum, abilityIndex: 0, castPrepared: true, payCost: true },
          (result) => {
            if (result.status === 'activated') {
              return;
            }
            if (result.status === 'unsupported' || result.failure !== undefined) {
              pushToast(t('CardMenu.activateFailed', { card: cardName }), {
                severity: 'warning',
                icon: AlertTriangle,
                sessionScoped: true,
              });
            }
          },
        );
        closeSeatCardMenu();
      },
    });
  }
  if (isSelf && card && !card.faceDown) {
    if (activateEntries.length === 0) {
      const fetchSpec = resolveFetchlandSpec(card.name, cardMetaByName.get(card.name));
      if (fetchSpec) {
        abilityItems.push({
          label: t('LandSearchBanner.menuCrackFetch', { target: describeLandSearchTarget(fetchSpec) }),
          onClick: () => {
            landSearch.crackFetchland(card);
            closeSeatCardMenu();
          },
        });
      }
    }
    const utility = resolveLandUtilityKind(card.name);
    if (utility === 'plaza_of_heroes') {
      abilityItems.push({
        label: t('LandSearchBanner.menuPlazaProtect'),
        disabled: card.tapped,
        onClick: () => {
          landSearch.activateLandUtility(card, 'plaza_of_heroes');
          closeSeatCardMenu();
        },
      });
    } else if (utility === 'path_of_ancestry') {
      abilityItems.push({
        label: t('LandSearchBanner.menuPathScry'),
        onClick: () => {
          landSearch.activateLandUtility(card, 'path_of_ancestry');
          closeSeatCardMenu();
        },
      });
    }
    for (const ability of counterAbilitiesForCard(card.name)) {
      abilityItems.push({
        label: counterAbilityLabel(t, ability.id),
        disabled: ability.requiresUntapped && card.tapped,
        onClick: () => {
          counterManipulation.activateCounterAbility(card, ability.id);
          closeSeatCardMenu();
        },
      });
    }
    for (const ability of enchantressAbilitiesForCard(card.name)) {
      abilityItems.push({
        label: enchantressAbilityLabel(t, ability.id),
        disabled: ability.requiresUntapped && card.tapped,
        onClick: () => {
          enchantressPayoffs.activateEnchantressAbility(card, ability.id);
          closeSeatCardMenu();
        },
      });
    }
  }

  if (isSelf && card && !Number.isNaN(cardIdNum) && combat.canDeclare && combat.opponents.length > 0) {
    const attack = combat.attackOf(cardIdNum);
    abilityItems.push({
      label: t('CombatBar.attack'),
      submenu: combat.opponents.flatMap((opponent) => [
        {
          label: opponent.name,
          checked: attack?.defenderPlayerId === opponent.id && attack.defenderCardId < 0,
          onClick: () => {
            combat.declare(cardIdNum, opponent.id);
            closeSeatCardMenu();
          },
        },
        ...combat.attackablePermanents
          .filter((perm) => perm.playerId === opponent.id)
          .map((perm) => ({
            label: `${perm.cardName} (${opponent.name})`,
            checked: attack?.defenderPlayerId === opponent.id && attack.defenderCardId === perm.cardId,
            onClick: () => {
              combat.declare(cardIdNum, opponent.id, perm.cardId);
              closeSeatCardMenu();
            },
          })),
      ]),
    });
    if (attack) {
      abilityItems.push({
        label: t('CombatBar.removeFromCombat'),
        onClick: () => {
          combat.remove(cardIdNum);
          closeSeatCardMenu();
        },
      });
    }
  }

  if (isSelf && card && !Number.isNaN(cardIdNum) && combat.canBlock && combat.blockableAttacks.length > 0) {
    const blocked = combat.blockOf(cardIdNum);
    abilityItems.push({
      label: t('CombatBar.block'),
      submenu: combat.blockableAttacks.map(({ attack, attackerName }) => ({
        label: attackerName || t('CombatBar.hiddenAttacker', { id: attack.attackerCardId }),
        checked: blocked?.attackerPlayerId === attack.attackerPlayerId && blocked.attackerCardId === attack.attackerCardId,
        onClick: () => {
          combat.block(cardIdNum, attack.attackerPlayerId, attack.attackerCardId);
          closeSeatCardMenu();
        },
      })),
    });
    if (blocked) {
      abilityItems.push({
        label: t('CombatBar.removeFromCombat'),
        onClick: () => {
          combat.removeBlock(cardIdNum);
          closeSeatCardMenu();
        },
      });
    }
  }

  const reportIssue = () => {
    openBugReport({ gameId, defaultKind: 'card-effects', cardName: card?.name });
    closeSeatCardMenu();
  };

  const items = isSelf
    ? buildCardContextMenu({
      t,
      menuShortcut,
      faceDown: card?.faceDown ?? false,
      doesntUntap: card?.doesntUntap ?? false,
      phasedOut: card?.phasedOut ?? false,
      onTogglePhasedOut: run((o) => o.togglePhasedOut()),
      isAttached: card?.attachTargetCardId != null && card.attachTargetCardId >= 0,
      onTapUntap: run((o) => o.toggleTapped()),
      onFlip: run((o) => o.toggleFaceDown()),
      onTurnFaceUpPaid: automateCardEffects && !readOnly ? run((o) => o.turnFaceUpPaid()) : undefined,
      onPeek: run((o) => o.peek()),
      onSkipUntapping: run((o) => o.toggleDoesntUntap()),
      onClone: run((o) => o.clone()),
      onSetAnnotation: run((o) => o.promptAnnotation()),
      onChangeArt: card && !readOnly && gameId != null
        ? () => {
          changeArtStore.open({
            gameId, zone: ZoneName.TABLE, cardId: cardIdNum, cardName: card.name, providerId: card.scryfallId ?? '',
          });
          closeSeatCardMenu();
        }
        : undefined,
      onSetDamage: run((o) => o.promptDamage()),
      onClearDamage: run((o) => o.setDamage(0)),
      onDestroy: run((o) => o.move({ zone: ZoneName.GRAVE })),
      damage: card?.damage,
      lethalDamage: card
        ? isLethalDamage(
          card.damage,
          card.pt || faceBasePT(cardMetaByName.get(card.name), !card.faceDown ? card.activeFace : undefined),
        )
        : false,
      onMoveToTop: run((o) => o.move({ zone: ZoneName.DECK })),
      onMoveToBottom: run((o) => o.move({ zone: ZoneName.DECK, reversed: true })),
      onMoveToXCardsFromTop: run((o) => o.promptMoveXFromTop()),
      onMoveToTable: run((o) => o.move({ zone: ZoneName.TABLE })),
      onMoveToHand: run((o) => o.move({ zone: ZoneName.HAND })),
      onMoveToGrave: run((o) => o.move({ zone: ZoneName.GRAVE })),
      onMoveToExile: run((o) => o.move({ zone: ZoneName.EXILE })),
      onMoveToCommand: seat.commanderRules ? run((o) => o.move({ zone: COMMAND_ZONE })) : undefined,
      onIncP: run((o) => o.changePT(1, 0)),
      onDecP: run((o) => o.changePT(-1, 0)),
      onFlowP: run((o) => o.changePT(1, -1)),
      onIncT: run((o) => o.changePT(0, 1)),
      onDecT: run((o) => o.changePT(0, -1)),
      onFlowT: run((o) => o.changePT(-1, 1)),
      onIncPT: run((o) => o.changePT(1, 1)),
      onDecPT: run((o) => o.changePT(-1, -1)),
      onSetPT: run((o) => o.promptPT()),
      onResetPT: run((o) => o.resetPT()),
      onAttachToCard: run((o) => o.attach()),
      onUnattach: run((o) => o.unattach()),
      onDrawArrow: run((o) => o.drawArrow()),
      onReduceLifeByPower: run((o) => o.reduceLifeByPower()),
      onSelectAll: selectAll,
      onSelectRow: run((o) => o.selectRow()),
      onAddCardCounter: (counterId) => run((o) => o.stepCounter(counterId, 1))(),
      onRemoveCardCounter: (counterId) => run((o) => o.stepCounter(counterId, -1))(),
      onSetCardCounter: (counterId) => run((o) => o.promptCounter(counterId))(),
      onAddCardCounters: (counterId, counterName) => run((o) => o.promptAddCounters(counterId, counterName))(),
      existingCounters: card?.counters,
      onReportIssue: reportIssue,
      tokenItems,
      relatedViewItems,
      abilityItems,
    })
    : buildOpponentCardMenu({
      t,
      menuShortcut,
      onDrawArrow: run((o) => o.drawArrow()),
      onClone: run((o) => o.clone()),
      onReduceLifeByPower: run((o) => o.reduceLifeByPower()),
      onSelectAll: selectAll,
      onSelectRow: run((o) => o.selectRow()),
      onReportIssue: reportIssue,
      tokenItems,
      relatedViewItems,
      abilityItems,
    });

  return (
    <ContextMenuPopup
      items={items}
      anchor={{ x: cardContextMenu.x, y: cardContextMenu.y }}
      label={card?.name ?? ''}
      onClose={closeSeatCardMenu}
    />
  );
}
