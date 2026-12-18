import { ZoneName } from '@cockatrice/sockatrice';
import { games } from '@cockatrice/datatrice';
import { usePreference } from '@app/hooks';
import { useAppSelector } from '@app/store';
import { useTranslation } from 'react-i18next';

import { isRemovableStackItem } from '../../ui/SharedStack/SharedStackPanel';
import { isServerAbilityToken } from '../../ui/ClientStackResolverContext';
import { useGameId } from '../../ui/GameIdContext';
import { useManaCommands } from '../../ui/GameBoardCell/useManaCommands';
import PayCostDialog from '../../ui/PlayerBoard/PayCostDialog';
import { useCardSupportQuery } from '../../ui/GameBoardCell/useCardSupportCommands';
import { fetchAdvertisedAltCosts, kickerOptionsFromText, withAdvertisedAltCost } from '../../ui/PlayerBoard/kickerOptions';
import { usePayCost } from '../../ui/PlayerBoard/usePayCost';
import type { SeatMoveDestination } from '../../ui/PlayerBoard/playerBoard.types';
import { usePlayerSeatContext } from '../../ui/PlayerBoard/PlayerSeatContext';
import { describeLandSearchTarget, resolveLandRampSpellSpec } from '../../ui/SeatCard/landSearchRules';
import { counterSpellKindForCard } from '../../ui/SeatCard/counterRules';
import { interactionSpellKindForCard } from '../../ui/SeatCard/interactionSpells';
import { reanimationSpellKindForCard } from '../../ui/SeatCard/enchantressRules';
import { useCardSupportTokens } from './useCardSupportTokens';
import { buildRelatedTokenItems, buildTransformItems } from '../CardContextMenu/relatedCardActions';
import { ContextMenuPopup, type ContextMenuItem } from '../ContextMenu/ContextMenu';

export default function StackCardMenu() {
  const { t } = useTranslation();
  const {
    cardCommands,
    cardMetaByName,
    closeSeatCardMenu,
    counterManipulation,
    interactionSpells,
    enchantressPayoffs,
    isSelf,
    landSearch,
    relatedViewItemsFor,
    selection,
    startAttach,
    startDrawArrow,
    setSelection,
    menuShortcut,
    stackCardMenu,
    stackDisplayList,
    tokenMetaByName,
    zoneCommands,
  } = usePlayerSeatContext();
  const annotateTokens = usePreference('annotateTokens');
  const gameId = useGameId();
  const automateCardEffects = useAppSelector((state) =>
    gameId != null ? games.Selectors.getGame(state, gameId)?.info.automateCardEffects ?? false : false,
  );

  const manaCommands = useManaCommands(gameId);
  const payCost = usePayCost(automateCardEffects ? manaCommands : undefined);
  const queryCardSupport = useCardSupportQuery();
  const stackCardName = stackCardMenu ? stackDisplayList.find((sc) => sc.id === stackCardMenu.cardId)?.name : undefined;
  const supportTokens = useCardSupportTokens(stackCardName);

  return (
    <>
      {payCost.active && (
        <PayCostDialog
          cardName={payCost.active.cardName}
          plan={payCost.active.plan}
          error={payCost.active.error}
          kickerOptions={payCost.active.kickerOptions}
          kickerChoice={payCost.active.kickerChoice}
          onKickerChange={payCost.chooseKicker}
          altCostRefused={payCost.active.altCostRefused}
          hasX={payCost.active.hasX}
          x={payCost.active.x}
          onXChange={payCost.chooseX}
          sourcePicks={payCost.active.sourceChoices}
          onSourceChoose={payCost.chooseSource}
          onConfirm={payCost.confirm}
          onPayByHand={payCost.dismiss}
          onCancel={payCost.dismiss}
        />
      )}
      {stackCardMenu &&
      (() => {
        const cardIdNum = Number(stackCardMenu.cardId);
        const card = stackDisplayList.find((sc) => sc.id === stackCardMenu.cardId);
        const numeric = Number.isFinite(cardIdNum) && card != null;
        const close = closeSeatCardMenu;
        // Selection scope: same rule as the battlefield menu — the
        // right-clicked card acts on the whole selection when part
        // of a ≥2 selection on THIS box's stack, else just itself.
        const targets = card
          && selection?.zone === 'stack'
          && selection.ids.has(card.id)
          ? stackDisplayList.filter((sc) => selection.ids.has(sc.id))
          : card
            ? [card]
            : [];
        const targetIds = targets
          .map((sc) => Number(sc.id))
          .filter((n) => Number.isFinite(n));
        // An ability on the stack is not a card: no copy (Clone), no related-card/token items, no name-keyed resolvers.
        const abilityToken = isServerAbilityToken(card);
        const removable = card != null && (abilityToken || isRemovableStackItem(card));
        if (!isSelf) {
          // Opponent stack — Draw arrow / Clone / Select All only.
          const opponentItems: ContextMenuItem[] = [
            {
              label: t('CardMenu.drawArrow'),
              ...menuShortcut('game.drawArrow'),
              onClick: () => {
                if (numeric && card) {
                  startDrawArrow({
                    sourceCardId: cardIdNum,
                    sourceCardName: card.name,
                    sourceZone: ZoneName.STACK,
                  });
                }
                close();
              },
            },
            { divider: true },
            ...(abilityToken ? [] : [{
              label: t('CardMenu.clone'),
              ...menuShortcut('game.cloneCard'),
              onClick: () => {
                if (targets.length > 0) {
                  for (const sc of targets) {
                    if (!Number.isFinite(Number(sc.id))) {
                      continue;
                    }
                    cardCommands.clone({
                      name: sc.name,
                      providerId: sc.scryfallId,
                      color: '',
                      pt: '',
                      annotation: sc.annotation ?? '',
                      y: 0,
                    });
                  }
                }
                close();
              },
            } as ContextMenuItem]),
            { divider: true },
            {
              label: t('CardMenu.selectAll'),
              ...menuShortcut('game.selectAllBattlefield'),
              onClick: () => {
                const ids = new Set(stackDisplayList.map((sc) => sc.id));
                if (ids.size > 0) {
                  setSelection({ zone: 'stack', ids });
                }
                close();
              },
            },
            ...(card && !abilityToken ? relatedViewItemsFor(card.name) : []),
            // Related "Token: …" items — same as the battlefield
            // menu. Fires as the LOCAL player so the token lands on
            // OUR side even when right-clicking an opponent's stack
            // card, matching Cockatrice's cross-player Clone rule.
            ...(() => {
              if (!card || abilityToken) {
                return [];
              }
              const tokens = [
                ...buildRelatedTokenItems(
                  t,
                  cardMetaByName.get(card.name)?.related ?? [],
                  tokenMetaByName,
                  cardCommands.createToken,
                  annotateTokens,
                  supportTokens,
                ),
                ...buildTransformItems(
                  t,
                  cardMetaByName.get(card.name),
                  Number.isFinite(cardIdNum) ? cardIdNum : undefined,
                  card.name,
                  cardCommands.createToken,
                  annotateTokens,
                ),
              ];
              return tokens.length > 0
                ? [{ divider: true } as ContextMenuItem, ...tokens]
                : [];
            })(),
          ];
          return (
            <ContextMenuPopup
              items={opponentItems}
              anchor={{ x: stackCardMenu.x, y: stackCardMenu.y }}
              label={card?.name ?? ''}
              onClose={closeSeatCardMenu}
            />
          );
        }
        // Own stack — full menu.
        const moveFromStack = (to: SeatMoveDestination) => {
          if (targetIds.length === 0) {
            return;
          }
          zoneCommands.moveCards(ZoneName.STACK, targetIds, { reversed: false, ...to });
        };
        // An ability token carries its card's name but is never a spell: no name-keyed resolver applies.
        const rampSpec = card && !abilityToken ? resolveLandRampSpellSpec(card.name, cardMetaByName.get(card.name)) : null;
        const counterSpellKind = card && !abilityToken ? counterSpellKindForCard(card.name) : null;
        const interactionKind = card && !abilityToken ? interactionSpellKindForCard(card.name) : null;
        const reanimSpellKind = card && !abilityToken ? reanimationSpellKindForCard(card.name) : null;
        const hasClientResolver = Boolean(rampSpec || counterSpellKind || interactionKind || reanimSpellKind);
        const items: ContextMenuItem[] = [
          ...(rampSpec && card
            ? [{
              label: t('LandSearchBanner.menuSearchRamp', { target: describeLandSearchTarget(rampSpec) }),
              onClick: () => {
                landSearch.startRampFromStack(card);
                close();
              },
            } as ContextMenuItem, { divider: true } as ContextMenuItem]
            : []),
          ...(counterSpellKind && card
            ? [{
              label: counterSpellKind === 'clockspinning'
                ? t('CounterBanner.resolveClockspinning')
                : t('CounterBanner.resolveRipples'),
              onClick: () => {
                counterManipulation.activateCounterSpell(card);
                close();
              },
            } as ContextMenuItem, { divider: true } as ContextMenuItem]
            : []),
          ...(interactionKind && card
            ? [{
              label: interactionKind === 'heroic_intervention'
                ? t('InteractionBanner.menuResolveHeroic')
                : interactionKind === 'an_offer_you_cant_refuse'
                  ? t('InteractionBanner.menuResolveOffer')
                  : t('InteractionBanner.menuResolveSwan'),
              onClick: () => {
                interactionSpells.activateInteractionSpell(card);
                close();
              },
            } as ContextMenuItem, { divider: true } as ContextMenuItem]
            : []),
          ...(reanimSpellKind && card
            ? [{
              label: reanimSpellKind === 'dance_of_the_manse'
                ? t('EnchantressBanner.menuResolveDance')
                : t('EnchantressBanner.menuResolveReplenish', { spell: card.name }),
              onClick: () => {
                enchantressPayoffs.activateReanimationSpell(card);
                close();
              },
            } as ContextMenuItem, { divider: true } as ContextMenuItem]
            : []),
          ...(automateCardEffects && !hasClientResolver && !card?.faceDown && gameId != null && numeric
            ? [{
              label: t('CardMenu.resolve'),
              onClick: () => {
                cardCommands.resolve(cardIdNum);
                close();
              },
            } as ContextMenuItem, { divider: true } as ContextMenuItem]
            : []),
          ...(automateCardEffects && gameId != null && numeric && card
            ? [{
              label: t('CardMenu.payCost'),
              onClick: () => {
                const kicker = kickerOptionsFromText(cardMetaByName?.get(card.name)?.text);
                const name = card.name;
                close();
                // The alternative cost comes from the server's list for the card, never from its rules text.
                if (!queryCardSupport) {
                  payCost.offer(cardIdNum, name, kicker);
                } else {
                  void fetchAdvertisedAltCosts(queryCardSupport, gameId, name).then((altCosts) => {
                    payCost.offer(cardIdNum, name, withAdvertisedAltCost(kicker, altCosts));
                  });
                }
              },
            } as ContextMenuItem]
            : []),
          ...(removable
            ? [{
              label: t('CardMenu.removeFromStack'),
              onClick: () => {
                // The server destroys an ability/trigger token that leaves the stack.
                moveFromStack({ zone: ZoneName.GRAVE });
                close();
              },
            } as ContextMenuItem, { divider: true } as ContextMenuItem]
            : []),
          // An ability is never a card on the battlefield: no Play, Play face down or Clone for it.
          ...(abilityToken ? [] : [{
            label: t('CardMenu.play'),
            onClick: () => {
              moveFromStack({ zone: ZoneName.TABLE, index: 'end' });
              close();
            },
          } as ContextMenuItem]),
          ...(abilityToken ? [] : [{
            label: t('CardMenu.playFaceDown'),
            onClick: () => {
              if (targetIds.length === 0) {
                close();
                return;
              }
              zoneCommands.moveCards(
                ZoneName.STACK,
                targetIds.map((id) => ({ id, faceDown: true as const })),
                { zone: ZoneName.TABLE, index: 'end' },
              );
              close();
            },
          } as ContextMenuItem]),
          { divider: true },
          ...(abilityToken ? [] : [{
            label: t('CardMenu.clone'),
            ...menuShortcut('game.cloneCard'),
            onClick: () => {
              if (targets.length > 0) {
                for (const sc of targets) {
                  if (!Number.isFinite(Number(sc.id))) {
                    continue;
                  }
                  cardCommands.clone({
                    name: sc.name,
                    providerId: sc.scryfallId,
                    color: '',
                    pt: '',
                    annotation: sc.annotation ?? '',
                    y: 0,
                  });
                }
              }
              close();
            },
          } as ContextMenuItem]),
          {
            label: t('CardMenu.moveTo'),
            submenu: [
              {
                label: t('ZoneLabel.title.hand'),
                onClick: () => {
                  moveFromStack({ zone: ZoneName.HAND, index: 'end' });
                  close();
                },
              },
              ...(abilityToken ? [] : [{
                label: t('CardMenu.table'),
                onClick: () => {
                  moveFromStack({ zone: ZoneName.TABLE, index: 'end' });
                  close();
                },
              }]),
              {
                label: t('ZoneLabel.title.grave'),
                onClick: () => {
                  moveFromStack({ zone: ZoneName.GRAVE });
                  close();
                },
              },
              {
                label: t('ZoneLabel.title.rfg'),
                onClick: () => {
                  moveFromStack({ zone: ZoneName.EXILE });
                  close();
                },
              },
              { divider: true },
              {
                label: t('HandMenu.topLibrary'),
                onClick: () => {
                  moveFromStack({ zone: ZoneName.DECK });
                  close();
                },
              },
              {
                label: t('HandMenu.bottomLibrary'),
                onClick: () => {
                  moveFromStack({ zone: ZoneName.DECK, index: 'end' });
                  close();
                },
              },
            ],
          },
          { divider: true },
          {
            label: t('CardMenu.attach'),
            ...menuShortcut('game.attachCard'),
            onClick: () => {
              if (numeric && card) {
                const extras = targets
                  .filter((sc) => Number(sc.id) !== cardIdNum)
                  .map((sc) => Number(sc.id))
                  .filter((n) => Number.isFinite(n));
                startAttach([cardIdNum, ...extras], card.name, ZoneName.STACK);
              }
              close();
            },
          },
          {
            label: t('CardMenu.drawArrow'),
            ...menuShortcut('game.drawArrow'),
            onClick: () => {
              if (numeric && card) {
                startDrawArrow({
                  sourceCardId: cardIdNum,
                  sourceCardName: card.name,
                  sourceZone: ZoneName.STACK,
                });
              }
              close();
            },
          },
          { divider: true },
          {
            label: t('CardMenu.selectAll'),
            ...menuShortcut('game.selectAllBattlefield'),
            onClick: () => {
              const ids = new Set(stackDisplayList.map((sc) => sc.id));
              if (ids.size > 0) {
                setSelection({ zone: 'stack', ids });
              }
              close();
            },
          },
          ...(card && !abilityToken ? relatedViewItemsFor(card.name) : []),
          // Related "Token: …" items — same block as the battlefield
          // menu. Divider prefix when non-empty, otherwise omitted so
          // there's no dangling separator at the bottom of the menu.
          ...(() => {
            if (!card || abilityToken) {
              return [];
            }
            const tokens = [
              ...buildRelatedTokenItems(
                t,
                cardMetaByName.get(card.name)?.related ?? [],
                tokenMetaByName,
                cardCommands.createToken,
                annotateTokens,
                supportTokens,
              ),
              ...buildTransformItems(
                t,
                cardMetaByName.get(card.name),
                Number.isFinite(cardIdNum) ? cardIdNum : undefined,
                card.name,
                cardCommands.createToken,
                annotateTokens,
                { targetZone: ZoneName.STACK, zone: ZoneName.STACK },
              ),
            ];
            return tokens.length > 0
              ? [{ divider: true } as ContextMenuItem, ...tokens]
              : [];
          })(),
        ];
        return (
          <ContextMenuPopup
            items={items}
            anchor={{ x: stackCardMenu.x, y: stackCardMenu.y }}
            label={card?.name ?? ''}
            onClose={closeSeatCardMenu}
          />
        );
      })()}
    </>
  );
}
