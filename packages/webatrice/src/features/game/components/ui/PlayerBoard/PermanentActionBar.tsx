import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle, MoreHorizontal, RotateCw, Shield, Swords, Zap, type LucideIcon,
} from 'lucide-react';
import { ZoneName } from '@autotrice/sockatrice';
import { usePushToast } from '@app/components';
import { cx } from '@app/utils';

import { isTargetingStackLocked, useIsTargetingStackLocked } from '../../../hooks/boardInteractionMode';
import { useCombat } from '../../../hooks/useCombat';
import { useCombatPick } from '../../../hooks/useCombatPick';
import { isOwnBoardCard } from '../../../utils/boardCardKey';
import { activatableAbilities, costAsksForX } from '../../context-menus/SeatCardMenus/useActivateEntries';
import { useAbilityBoardRevision } from '../../context-menus/SeatCardMenus/useAbilityBoardRevision';
import { useCardSupportAbilities } from '../../context-menus/SeatCardMenus/useCardSupportAbilities';
import { useActivateAbilityCommands } from '../GameBoardCell/useActivateAbilityCommands';
import { useGameId } from '../GameIdContext';
import { useGameActionsLocked } from '../GameReadOnlyContext';
import { useGameViewportContext } from '../GameViewportContext';
import { GAME_FOCUS_RING } from '../focusRing';
import { isCreatureCard } from '../SeatCard/cardTypes';
import { permanentActionsFor, type PermanentAction, type PermanentActionKind } from './permanentActions';
import {
  useSeatCommandsContext,
  useSeatInteractionContext,
  useSeatZonesContext,
} from './PlayerSeatContext';
import { abilityHasNonTapCost } from './useTapActivatedAbility';
import type { BattlefieldCardViewModel } from './playerBoard.types';

/** Space kept between the bar and the viewport edge, and between the bar and the card. */
const MARGIN_PX = 8;

/** The keys behind the icon-only buttons; `activate` also has the counted form. */
const ACTION_LABEL_KEYS = {
  attack: 'PermanentActionBar.attack',
  block: 'PermanentActionBar.block',
  activate: 'PermanentActionBar.activate',
  tap: 'PermanentActionBar.tap',
  untap: 'PermanentActionBar.untap',
  more: 'PermanentActionBar.more',
} as const;

const ACTION_ICONS: Record<PermanentActionKind, LucideIcon> = {
  attack: Swords,
  block: Shield,
  activate: Zap,
  tap: RotateCw,
  untap: RotateCw,
  more: MoreHorizontal,
};

const ACTION_BUTTON_CLASS = cx(
  'inline-flex h-7 items-center rounded-md border border-border-subtle bg-bg-elevated px-2',
  'text-text-primary hover:border-accent/60',
  'board-motion transition-colors disabled:cursor-not-allowed disabled:opacity-50',
  GAME_FOCUS_RING,
);

const MENU_CLASS = cx(
  'absolute left-0 flex max-h-64 w-56 flex-col gap-0.5 overflow-y-auto rounded-md border',
  'border-border-subtle bg-bg-surface p-1 shadow-glow',
);

const MENU_ITEM_CLASS = cx(
  'flex w-full items-center rounded px-2 py-1 text-left text-xs text-text-primary',
  'hover:bg-bg-elevated board-motion transition-colors',
  GAME_FOCUS_RING,
);

interface BarPosition {
  left: number;
  top: number;
  /** There was no room above the card, so the bar and its menus open under it. */
  below: boolean;
}

/** The battlefield card element the bar anchors to (see Battlefield's data attributes). */
function findCardElement(cardId: string, ownerId: number): HTMLElement | null {
  const owner = CSS.escape(String(ownerId));
  const zone = CSS.escape(ZoneName.TABLE);
  return document.querySelector<HTMLElement>(
    `[data-card-id="${CSS.escape(cardId)}"][data-card-owner="${owner}"][data-card-zone="${zone}"]`,
  );
}

/**
 * Quick-action bar for exactly one selected permanent on the local player's
 * battlefield: the desktop sibling of MobileSelectionActionBar. Attack/block
 * arm the same combat picks as the board, activate runs the server's single
 * automated ability (or opens the card menu), tap/untap toggles the card, and
 * the last button always opens the full card menu.
 */
export default function PermanentActionBar() {
  const { isCompact, isCoarsePointer } = useGameViewportContext();
  const { battlefieldDisplayList, isSelf, menuOwnerId } = useSeatZonesContext();
  const { selection } = useSeatInteractionContext();
  const readOnly = useGameActionsLocked();

  // Its actions are for the player's own cards; another player's card attached here has only the card menu.
  const selectedCard = selection?.zone === 'battlefield' && selection.ids.size === 1
    ? battlefieldDisplayList.find((card) => selection.ids.has(card.id) && isOwnBoardCard(card, menuOwnerId))
    : undefined;

  // The mobile bar owns compact and touch layouts; this one is the desktop sibling.
  if (isCompact || isCoarsePointer || !isSelf || readOnly || !selectedCard) {
    return null;
  }
  return <PermanentActionBarForCard key={selectedCard.id} card={selectedCard} />;
}

function PermanentActionBarForCard({ card }: { card: BattlefieldCardViewModel }) {
  const { t } = useTranslation();
  const gameId = useGameId();
  const targetingLocked = useIsTargetingStackLocked(gameId);
  const {
    canAct,
    cardMetaByName,
    menuOwnerId,
  } = useSeatZonesContext();
  const { openSeatCardMenu } = useSeatCommandsContext();
  const { cardOps } = useSeatInteractionContext();
  const combat = useCombat();
  const { toggleArm, toggleBlockPick } = useCombatPick();
  const abilitiesEnabled = combat.enabled && !card.faceDown;
  // Refetch when the card gains or loses an ability (Urza's Saga chapter II grants one).
  const boardRevision = useAbilityBoardRevision(gameId, Number(card.id), abilitiesEnabled);
  const abilities = useCardSupportAbilities(
    gameId,
    abilitiesEnabled,
    card.name,
    Number(card.id),
    boardRevision,
    // Keep the Activate button steady while the list is asked again.
    { keepStale: true },
  );
  const activateAbilityCommands = useActivateAbilityCommands(gameId);
  const pushToast = usePushToast();
  const [menu, setMenu] = useState<'attack' | 'block' | null>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<BarPosition | null>(null);

  const activatable = useMemo(() => activatableAbilities(abilities ?? []), [abilities]);
  const cardOwnerId = card.ownerPlayerId ?? menuOwnerId;
  const actions = useMemo(
    () => permanentActionsFor({
      isSelf: true,
      readOnly: false,
      zone: 'battlefield',
      selectedCount: 1,
      tapped: card.tapped,
      isCreature: isCreatureCard(
        { name: card.name, pt: card.pt, faceDown: card.faceDown },
        cardMetaByName.get(card.name),
      ),
      canAct,
      canAttack: combat.canDeclare,
      canBlock: combat.canBlock,
      abilityCount: activatable.length,
    }),
    [card, cardMetaByName, canAct, combat.canDeclare, combat.canBlock, activatable.length],
  );

  useLayoutEffect(() => {
    const update = () => {
      // Re-query each time: the card element can be replaced without the ids changing.
      const cardEl = findCardElement(card.id, cardOwnerId);
      if (!cardEl) {
        setPosition((previous) => (previous === null ? previous : null));
        return;
      }
      const rect = cardEl.getBoundingClientRect();
      const bar = barRef.current;
      const width = bar?.offsetWidth ?? 0;
      const height = bar?.offsetHeight ?? 0;
      const maxLeft = Math.max(MARGIN_PX, window.innerWidth - width - MARGIN_PX);
      const left = Math.min(Math.max(rect.left + rect.width / 2 - width / 2, MARGIN_PX), maxLeft);
      const above = rect.top - height - MARGIN_PX;
      const below = above < MARGIN_PX;
      const top = below
        ? Math.min(rect.bottom + MARGIN_PX, Math.max(MARGIN_PX, window.innerHeight - height - MARGIN_PX))
        : above;
      setPosition((previous) => (previous && previous.left === left && previous.top === top
        && previous.below === below ? previous : { left, top, below }));
    };
    update();
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    // The bar's width changes with its actions; keep it clamped when that happens.
    const observer = new ResizeObserver(update);
    if (barRef.current) {
      observer.observe(barRef.current);
    }
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
      observer.disconnect();
    };
  }, [card.id, cardOwnerId]);

  useEffect(() => {
    if (!menu) {
      return undefined;
    }
    const closeOutside = (event: PointerEvent) => {
      if (barRef.current && event.target instanceof Node && !barRef.current.contains(event.target)) {
        setMenu(null);
      }
    };
    window.addEventListener('pointerdown', closeOutside, true);
    return () => window.removeEventListener('pointerdown', closeOutside, true);
  }, [menu]);

  const openCardMenu = () => {
    const rect = findCardElement(card.id, cardOwnerId)?.getBoundingClientRect();
    openSeatCardMenu({
      kind: 'battlefield',
      playerId: menuOwnerId,
      cardId: card.id,
      x: rect?.left ?? MARGIN_PX,
      y: rect?.bottom ?? MARGIN_PX,
    });
    setMenu(null);
  };

  const activate = () => {
    if (isTargetingStackLocked(gameId)) {
      return;
    }
    const ability = activatable.length === 1 ? activatable[0] : undefined;
    // An X in the cost is asked for by the menu's entry.
    if (!ability || !activateAbilityCommands || costAsksForX(ability.cost)) {
      openCardMenu();
      return;
    }
    activateAbilityCommands.activateAbility({
      cardId: Number(card.id),
      abilityIndex: ability.index,
      zone: 'table',
      // A granted ability is known to the server only by its key.
      ...(ability.abilityKey !== '' ? { abilityKey: ability.abilityKey } : {}),
      ...(abilityHasNonTapCost(ability.cost) ? { payCost: true } : {}),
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
  };

  const runAction = (action: PermanentAction) => {
    switch (action.kind) {
      case 'attack':
      case 'block': {
        const kind = action.kind;
        setMenu((current) => (current === kind ? null : kind));
        return;
      }
      case 'activate':
        activate();
        return;
      case 'tap':
      case 'untap':
        cardOps.forSelection()?.toggleTapped();
        return;
      case 'more':
        openCardMenu();
    }
  };

  const labelFor = (action: PermanentAction): string => {
    if (action.kind === 'activate' && activatable.length > 1) {
      return t('PermanentActionBar.activateCount', { count: activatable.length });
    }
    return t(ACTION_LABEL_KEYS[action.kind]);
  };

  return createPortal(
    <div
      ref={barRef}
      role="toolbar"
      aria-label={t('PermanentActionBar.label')}
      data-testid="permanent-action-bar"
      onPointerDown={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && menu) {
          event.preventDefault();
          setMenu(null);
        }
      }}
      style={{
        position: 'fixed',
        left: position?.left ?? MARGIN_PX,
        top: position?.top ?? MARGIN_PX,
        visibility: position ? 'visible' : 'hidden',
      }}
      className={cx(
        'z-[305] flex items-center gap-1 rounded-lg border border-border-strong bg-bg-surface/95',
        'px-1.5 py-1 shadow-glow backdrop-blur-md',
      )}
    >
      {actions.map((action) => {
        const Icon = ACTION_ICONS[action.kind];
        const label = labelFor(action);
        const lockedByTargeting = action.kind === 'activate' && targetingLocked;
        return (
          <button
            key={action.kind}
            type="button"
            aria-label={label}
            title={lockedByTargeting ? t('CardMenu.targetingLocked') : label}
            disabled={action.disabled || lockedByTargeting}
            onClick={() => runAction(action)}
            className={ACTION_BUTTON_CLASS}
          >
            <Icon className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        );
      })}

      {menu === 'attack' && actions.some((action) => action.kind === 'attack') && (
        <div
          role="menu"
          aria-label={t('PermanentActionBar.chooseDefender')}
          className={cx(MENU_CLASS, position?.below ? 'top-full mt-1' : 'bottom-full mb-1')}
        >
          {combat.opponents.map((opponent) => (
            <button
              key={opponent.id}
              type="button"
              role="menuitem"
              className={MENU_ITEM_CLASS}
              onClick={() => {
                toggleArm(opponent.id);
                setMenu(null);
              }}
            >
              {opponent.name}
            </button>
          ))}
          {combat.attackablePermanents.map((permanent) => (
            <button
              key={`${permanent.playerId}:${permanent.cardId}`}
              type="button"
              role="menuitem"
              className={MENU_ITEM_CLASS}
              onClick={() => {
                toggleArm(permanent.playerId, permanent.cardId);
                setMenu(null);
              }}
            >
              {permanent.cardName} ({permanent.playerName})
            </button>
          ))}
        </div>
      )}

      {menu === 'block' && actions.some((action) => action.kind === 'block') && (
        <div
          role="menu"
          aria-label={t('PermanentActionBar.chooseAttacker')}
          className={cx(MENU_CLASS, position?.below ? 'top-full mt-1' : 'bottom-full mb-1')}
        >
          {combat.blockableAttacks.map(({ attack, attackerName }) => (
            <button
              key={`${attack.attackerPlayerId}:${attack.attackerCardId}`}
              type="button"
              role="menuitem"
              className={MENU_ITEM_CLASS}
              onClick={() => {
                toggleBlockPick(attack.attackerPlayerId, attack.attackerCardId);
                setMenu(null);
              }}
            >
              {attackerName || t('CombatBar.hiddenAttacker', { id: attack.attackerCardId })}
            </button>
          ))}
        </div>
      )}
    </div>,
    document.body,
  );
}
