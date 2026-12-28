import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { ChevronDown, ChevronUp, Shield, Swords, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { games, Phase } from '@autotrice/data';
import { useAppSelector } from '@app/store';
import { cx } from '@app/utils';

import {
  getArmedDefender,
  getBlockPick,
  setArmedDefender,
  setBlockPick,
  subscribeArmedDefender,
} from '../../hooks/combatPickStore';
import { useCombat } from '../../hooks/useCombat';
import AttackSummary from './AttackSummary';
import BlockPanel from './BlockPanel';
import { CombatHeaderSlotContext } from './CombatHeaderSlot';
import CombatDamagePanel from './CombatDamagePanel';
import DefenderChips from './DefenderChips';
import { useGameId } from '../ui/GameIdContext';
import { GAME_FOCUS_RING } from '../ui/focusRing';

const BUTTON_CLASS = cx(
  'flex h-7 items-center rounded-ui-sm bg-accent/15 px-2.5 text-[12px] font-medium text-text-primary coarse:h-10 coarse:px-3.5',
  'hover:bg-accent/25 board-motion transition-colors disabled:opacity-50',
  GAME_FOCUS_RING,
);

/** Whether the combat bar has anything to show (shared with the action rail's primary-slot priority). */
export function useCombatBarVisible(): boolean {
  const gameId = useGameId();
  const { enabled, canDeclare, combat, refusal, canDealDamage } = useCombat();
  const phase = useAppSelector((state) =>
    gameId != null ? games.Selectors.getGame(state, gameId)?.activePhase : undefined,
  );
  return combatBarVisible({
    gameId, attackerCount: combat?.attack.length ?? 0, confirmed: combat?.attackersConfirmed ?? false,
    mayDeclare: enabled && canDeclare && phase === Phase.DeclareAttackers, hasRefusal: refusal != null, canDealDamage,
  });
}

function combatBarVisible(
  { gameId, attackerCount, confirmed, mayDeclare, hasRefusal, canDealDamage }: {
    gameId: number | undefined; attackerCount: number; confirmed: boolean; mayDeclare: boolean;
    hasRefusal: boolean; canDealDamage: boolean;
  },
): boolean {
  return gameId != null && (attackerCount > 0 || confirmed || mayDeclare || hasRefusal || canDealDamage);
}

/**
 * Combat status and controls: declared attackers and blockers, a button for the active player to
 * lock the attackers (which taps those without vigilance on the server) and for each attacked player
 * to lock their own blocks (blocks are final once every attacked player has), what the server did
 * not check, and the server's last refusal of the local player's own combat command with a
 * "Declare anyway" retry. Shown to everyone while there is a
 * combat or the active player may still declare.
 */
export default function CombatBar({ inline = false }: { inline?: boolean }) {
  const { t } = useTranslation();
  const gameId = useGameId();
  const {
    enabled, canDeclare, canBlock, isDefending, combat, confirmAttackers, confirmBlockers,
    blocksConfirmedByMe, defenderCount, blocksConfirmedCount,
    refusal, canForce, forceRefused, dismissRefusal, canDealDamage,
  } = useCombat();
  const phase = useAppSelector((state) =>
    gameId != null ? games.Selectors.getGame(state, gameId)?.activePhase : undefined,
  );
  const [headerSlot, setHeaderSlot] = useState<HTMLElement | null>(null);
  const [collapsed, setCollapsed] = useState(false);
  const armed = useSyncExternalStore(subscribeArmedDefender, () => getArmedDefender(gameId));
  const blockPick = useSyncExternalStore(subscribeArmedDefender, () => getBlockPick(gameId));
  const detailId = useId();
  const toggleRef = useRef<HTMLButtonElement | null>(null);
  const restoreFocusRef = useRef(false);
  const prevRefusalRef = useRef(refusal);

  // Auto-expand when a damage action fails so the error is never hidden (#773).
  const handleDamageFailed = useCallback(() => {
    setCollapsed(false);
  }, []);

  const attackerCount = combat?.attack.length ?? 0;
  const blockerCount = combat?.attack.reduce((n, a) => n + a.blocker.length, 0) ?? 0;
  const confirmed = combat?.attackersConfirmed ?? false;
  const blocksConfirmed = combat?.blockersConfirmed ?? false;
  const mayDeclare = enabled && canDeclare && phase === Phase.DeclareAttackers;
  const visible = combatBarVisible({ gameId, attackerCount, confirmed, mayDeclare, hasRefusal: refusal != null, canDealDamage });

  // Reset to expanded whenever the bar hides or the game/combat step changes.
  useEffect(() => {
    setCollapsed(false);
  }, [visible, gameId, phase]);

  // Auto-expand when a new server refusal arrives so the alert and retry button are never hidden.
  useEffect(() => {
    if (refusal != null && refusal !== prevRefusalRef.current) {
      setCollapsed(false);
    }
    prevRefusalRef.current = refusal;
  }, [refusal]);

  // A pick can start from outside the bar (the selected permanent's action bar): open it, so a pick that
  // takes board clicks is never hidden (#773). Collapsing clears both picks, so it does not reopen itself.
  useEffect(() => {
    if (armed || blockPick) {
      setCollapsed(false);
    }
  }, [armed, blockPick]);

  // Keep keyboard focus on the toggle button across the expand/collapse swap.
  useEffect(() => {
    if (restoreFocusRef.current) {
      restoreFocusRef.current = false;
      toggleRef.current?.focus();
    }
  }, [collapsed]);

  const handleToggleCollapse = () => {
    restoreFocusRef.current = document.activeElement === toggleRef.current;
    // Clear combat picks when collapsing so clicks go to the board, not combat (#773).
    if (!collapsed) {
      setArmedDefender(gameId, null);
      setBlockPick(gameId, null);
    }
    setCollapsed((prev) => !prev);
  };

  if (!visible) {
    return null;
  }
  const issues = (combat?.issue ?? []).filter((i) => i.reason);
  const canConfirm = enabled && (canDeclare || confirmed) && phase === Phase.DeclareAttackers;
  const showBlocks = phase === Phase.DeclareBlockers || blockerCount > 0 || blocksConfirmedCount > 0;
  const canConfirmBlocks = enabled && isDefending && phase === Phase.DeclareBlockers
    && (canBlock || (blocksConfirmedByMe && !combat?.damageStep));
  // With several defenders, show who is still deciding until all of them have locked their blocks.
  const blocksProgress = !blocksConfirmed && defenderCount > 1 && blocksConfirmedCount > 0;

  const pill = (
    <span
      data-testid="combat-bar"
      data-collapsed={collapsed ? 'true' : undefined}
      className={cx(
        // Sizes to its content (one row of buttons where the width allows) up to a cap; the header row with the
        // confirm buttons stays put and only the detail panels below it scroll. On a phone the header alone can
        // fill the cap (many defenders), so there the bar scrolls as a whole.
        'pointer-events-auto flex max-h-[min(12rem,35vh)] w-max min-w-0 max-w-[min(100%,40rem)] flex-col overflow-x-hidden overflow-y-auto',
        'rounded-ui-md border border-red-500/70',
        'bg-bg-surface/95 p-0.5 shadow-lg backdrop-blur-sm',
      )}
    >
      <span hidden={collapsed} className={cx('flex shrink-0 flex-wrap items-center gap-x-1 gap-y-0.5', collapsed && 'hidden')}>
        <span className="flex h-7 items-center gap-1.5 px-2 text-[12px] font-medium text-text-primary">
          <Swords className="h-3.5 w-3.5 text-red-400" aria-hidden="true" />
          <span data-testid="combat-attacker-count">{t('CombatBar.attackers', { count: attackerCount })}</span>
          {/* Blocks need confirmed attackers, so once the blocks show this would only push the header onto a second row. */}
          {confirmed && !showBlocks && <span className="text-text-muted">{t('CombatBar.confirmed')}</span>}
        </span>
        <DefenderChips />
        {canConfirm && (
          <button
            type="button"
            data-testid="combat-confirm"
            className={BUTTON_CLASS}
            disabled={!confirmed && attackerCount === 0}
            onClick={() => confirmAttackers(confirmed)}
          >
            {confirmed ? t('CombatBar.unconfirm') : t('CombatBar.confirm')}
          </button>
        )}
        {showBlocks && (
          <span className="flex h-7 items-center gap-1.5 px-2 text-[12px] font-medium text-text-primary">
            <Shield className="h-3.5 w-3.5 text-blue-400" aria-hidden="true" />
            <span data-testid="combat-blocker-count">{t('CombatBar.blockers', { count: blockerCount })}</span>
            {blocksConfirmed && <span className="text-text-muted">{t('CombatBar.blocksConfirmed')}</span>}
            {blocksProgress && (
              <span data-testid="combat-blocks-progress" className="text-text-muted">
                {t('CombatBar.blocksConfirmedProgress', { confirmed: blocksConfirmedCount, total: defenderCount })}
              </span>
            )}
          </span>
        )}
        {canConfirmBlocks && (
          <button
            type="button"
            data-testid="combat-confirm-blocks"
            className={BUTTON_CLASS}
            onClick={() => confirmBlockers(blocksConfirmedByMe)}
          >
            {blocksConfirmedByMe ? t('CombatBar.unconfirm') : t('CombatBar.confirmBlocks')}
          </button>
        )}
        <span ref={setHeaderSlot} data-testid="combat-header-slot" className="ml-auto flex items-center gap-1" />
        {!collapsed && (
          <button
            ref={toggleRef}
            type="button"
            data-testid="combat-collapse-toggle"
            aria-expanded
            aria-controls={detailId}
            aria-label={t('CombatBar.collapse')}
            title={t('CombatBar.collapse')}
            className={cx(
              'flex h-6 w-6 shrink-0 items-center justify-center rounded-ui-sm text-text-muted',
              'hover:bg-accent/15 hover:text-text-primary board-motion transition-colors coarse:h-10 coarse:w-10',
              GAME_FOCUS_RING,
            )}
            onClick={handleToggleCollapse}
          >
            <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        )}
      </span>
      {collapsed && (
        <button
          ref={toggleRef}
          type="button"
          data-testid="combat-collapse-toggle"
          aria-expanded={false}
          aria-controls={detailId}
          aria-label={showBlocks
            ? t('CombatBar.expandWithCount', { count: t('CombatBar.blockers', { count: blockerCount }) })
            : t('CombatBar.expandWithCount', { count: t('CombatBar.attackers', { count: attackerCount }) })}
          title={t('CombatBar.expand')}
          className={cx(
            'flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-ui-sm px-2 text-[12px] font-medium text-text-primary',
            'hover:bg-accent/15 board-motion transition-colors coarse:h-10 coarse:px-3',
            GAME_FOCUS_RING,
          )}
          onClick={handleToggleCollapse}
        >
          {showBlocks
            ? <Shield className="h-3.5 w-3.5 shrink-0 text-blue-400" aria-hidden="true" />
            : <Swords className="h-3.5 w-3.5 shrink-0 text-red-400" aria-hidden="true" />}
          <span data-testid="combat-collapsed-summary">
            {showBlocks
              ? t('CombatBar.blockers', { count: blockerCount })
              : t('CombatBar.attackers', { count: attackerCount })}
          </span>
          <ChevronUp className="h-3.5 w-3.5 shrink-0 text-text-muted" aria-hidden="true" />
        </button>
      )}
      <span
        id={detailId}
        data-testid="combat-bar-detail"
        hidden={collapsed}
        className={cx(
          'flex min-h-0 min-w-0 flex-col overflow-y-auto max-sm:shrink-0 max-sm:overflow-y-visible',
          collapsed && 'hidden',
        )}
      >
        {refusal && (
          <span
            role="alert"
            data-testid="combat-refusal"
            className="flex min-h-7 items-center gap-1 px-2 text-[12px] text-amber-200"
          >
            <span>
              {refusal.cardName
                ? t('CombatBar.refusedCard', { card: refusal.cardName, reason: refusal.reason })
                : t('CombatBar.refused', { reason: refusal.reason })}
            </span>
            {canForce && (
              <button type="button" data-testid="combat-force" className={BUTTON_CLASS} onClick={forceRefused}>
                {t('CombatBar.declareAnyway')}
              </button>
            )}
            <button
              type="button"
              data-testid="combat-refusal-dismiss"
              aria-label={t('CombatBar.dismissRefusal')}
              className={cx(
                'flex h-6 w-6 items-center justify-center rounded-ui-sm hover:bg-accent/15 coarse:h-10 coarse:w-10',
                GAME_FOCUS_RING,
              )}
              onClick={dismissRefusal}
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </span>
        )}
        <AttackSummary />
        <BlockPanel />
        <CombatDamagePanel onDamageFailed={handleDamageFailed} />
        {issues.length > 0 && (
          <span className="flex basis-full flex-col px-2 pb-0.5 text-[12px] text-amber-200">
            <span>{t('CombatBar.issuesTitle')}</span>
            <ul data-testid="combat-issues" className="max-h-24 list-disc overflow-y-auto pl-4">
              {issues.map((issue, index) => (
                <li key={`${issue.playerId}-${issue.cardId}-${index}`}>{issue.reason}</li>
              ))}
            </ul>
          </span>
        )}
      </span>
    </span>
  );

  if (inline) {
    return <CombatHeaderSlotContext.Provider value={headerSlot}>{pill}</CombatHeaderSlotContext.Provider>;
  }
  return (
    <div role="status" aria-live="polite" aria-label={t('CombatBar.label')} className="pointer-events-none">
      <CombatHeaderSlotContext.Provider value={headerSlot}>{pill}</CombatHeaderSlotContext.Provider>
    </div>
  );
}
