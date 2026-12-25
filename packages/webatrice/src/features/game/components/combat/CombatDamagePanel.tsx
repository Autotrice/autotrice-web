import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { games } from '@autotrice/data';
import { ZoneName } from '@autotrice/sockatrice';
import {
  Response_CombatDamagePlan_Issue_Severity as Severity,
  type CombatAssignment,
  type Response_CombatDamagePlan,
  type Response_CombatDamagePlan_PlayerTotal,
} from '@autotrice/sockatrice/generated';
import { useAppSelector } from '@app/store';
import { cx } from '@app/utils';

import { useCombat } from '../../hooks/useCombat';
import { useGameId } from '../ui/GameIdContext';
import { GAME_FOCUS_RING } from '../ui/focusRing';
import { amountKey, assignmentsWith, divisibleAttackers, divisionProblem, type Division } from './damageDivision';

const BUTTON_CLASS = cx(
  'flex h-7 items-center rounded-ui-sm bg-accent/15 px-2.5 text-[12px] font-medium text-text-primary coarse:h-10',
  'hover:bg-accent/25 board-motion transition-colors disabled:opacity-50',
  GAME_FOCUS_RING,
);

/** Issues the server could not decide are shown as plain text next to the step. Nothing here is modal. */
function severityKey(severity: Severity): 'manual' | 'refused' | 'info' {
  if (severity === Severity.MANUAL) {
    return 'manual';
  }
  return severity === Severity.REFUSED ? 'refused' : 'info';
}

function formatIssue(t: ReturnType<typeof useTranslation>['t'], severity: Severity, reason: string): string {
  if (severity === Severity.MANUAL) {
    return t('CombatDamage.issue.manual', { reason });
  }
  if (severity === Severity.REFUSED) {
    return t('CombatDamage.issue.refused', { reason });
  }
  return t('CombatDamage.issue.info', { reason });
}

/**
 * The active player's "Deal damage" control for the combat damage step. It asks the server for a
 * preview first and shows the per-player totals and issues; confirming sends the deal. Life totals,
 * counters and damage stay editable by hand the whole time.
 */
export default function CombatDamagePanel({ onDamageFailed }: { onDamageFailed?: () => void } = {}) {
  const { t } = useTranslation();
  const gameId = useGameId();
  const { canDealDamage, combat, previewDamage, dealDamage, undoDamage } = useCombat();
  const players = useAppSelector((state) =>
    gameId != null ? games.Selectors.getGame(state, gameId)?.players : undefined,
  );
  const [plan, setPlan] = useState<Response_CombatDamagePlan>();
  // The server's default plan: what the divisions start from (#1165). `plan` is the latest preview.
  const [basePlan, setBasePlan] = useState<Response_CombatDamagePlan>();
  const [amounts, setAmounts] = useState<ReadonlyMap<string, number>>(new Map());
  // The division the shown preview was made with; the deal sends the same one.
  const [sent, setSent] = useState<CombatAssignment[]>();
  const [edited, setEdited] = useState(false);
  const [failed, setFailed] = useState(false);
  const [dealt, setDealt] = useState(false);

  const handleFail = () => {
    setFailed(true);
    onDamageFailed?.();
  };

  const divisions = useMemo(() => (basePlan ? divisibleAttackers(basePlan, combat) : []), [basePlan, combat]);
  const problems = divisions.map((d) => divisionProblem(d, amounts));
  const anyProblem = problems.some((p) => p != null);

  const clearPlan = () => {
    setPlan(undefined);
    setBasePlan(undefined);
    setAmounts(new Map());
    setSent(undefined);
    setEdited(false);
  };

  const damageStep = combat?.damageStep ?? 0;
  // A new step, or an undo done from elsewhere, makes the shown preview stale.
  useEffect(() => {
    clearPlan();
    setFailed(false);
    if (damageStep === 0) {
      setDealt(false);
    }
  }, [damageStep]);

  if (!canDealDamage) {
    return null;
  }

  const nameOf = (playerId: number) => {
    const name = players?.[playerId]?.properties.userInfo?.name;
    return name ?? `#${playerId}`;
  };
  const cardName = (playerId: number, cardId: number) => {
    const card = players?.[playerId]?.zones[ZoneName.TABLE]?.byId[cardId];
    return card && !card.faceDown && card.name ? card.name : t('CombatDamage.divide.faceDown');
  };
  const setAmount = (key: string, value: number) => {
    setAmounts((prev) => new Map(prev).set(key, Math.max(0, Math.floor(Number.isFinite(value) ? value : 0))));
    setEdited(true);
  };
  const updatePreview = () => {
    if (!basePlan || anyProblem) {
      return;
    }
    const assignments = assignmentsWith(basePlan, divisions, amounts);
    setFailed(false);
    previewDamage(
      (next) => {
        setPlan(next);
        setSent(assignments);
        setEdited(false);
      },
      handleFail,
      assignments,
    );
  };

  const renderDivision = (division: Division, index: number) => {
    const problem = problems[index];
    const attacker = cardName(division.attackerPlayerId, division.attackerCardId);
    return (
      <li
        key={`${division.attackerPlayerId}-${division.attackerCardId}`}
        data-testid={`combat-damage-division-${division.attackerCardId}`}
        className="flex flex-col gap-0.5"
      >
        <span>{t('CombatDamage.divide.title', { attacker, total: division.total })}</span>
        <span className="flex flex-wrap items-center gap-2">
          {division.targets.map((target) => {
            const key = amountKey(division, target);
            const label = target.cardId === -1
              ? t('CombatDamage.divide.trample', { player: nameOf(target.playerId) })
              : cardName(target.playerId, target.cardId);
            return (
              <label key={key} className="flex items-center gap-1">
                <span>{label}</span>
                <input
                  type="number"
                  min={0}
                  max={division.total}
                  data-testid={`combat-damage-amount-${division.attackerCardId}-${target.cardId}`}
                  aria-label={t('CombatDamage.divide.amountLabel', { attacker, target: label })}
                  className={cx(
                    'h-6 w-12 rounded-md border border-border-subtle bg-bg-sunken px-1 text-center',
                    'text-text-primary tabular-nums',
                    GAME_FOCUS_RING,
                  )}
                  value={amounts.get(key) ?? target.planned}
                  onChange={(e) => setAmount(key, Number(e.target.value))}
                />
              </label>
            );
          })}
        </span>
        {problem?.kind === 'total' && (
          <span className="text-amber-200" data-testid={`combat-damage-division-problem-${division.attackerCardId}`}>
            {t('CombatDamage.divide.total', { assigned: problem.assigned, total: problem.total })}
          </span>
        )}
        {problem?.kind === 'lethalFirst' && (
          <span className="text-amber-200" data-testid={`combat-damage-division-problem-${division.attackerCardId}`}>
            {t('CombatDamage.divide.lethalFirst')}
          </span>
        )}
      </li>
    );
  };

  const showUndo = dealt && damageStep > 0;
  const mayDeal = damageStep < 2;

  const renderTotal = (total: Response_CombatDamagePlan_PlayerTotal) => {
    const parts: string[] = [];
    if (total.lifeDelta !== 0) {
      parts.push(t('CombatDamage.life', { delta: total.lifeDelta }));
    }
    if (total.poisonDelta !== 0) {
      parts.push(t('CombatDamage.poison', { delta: total.poisonDelta }));
    }
    for (const cmd of total.commanderDamage) {
      parts.push(t('CombatDamage.commander', { source: nameOf(cmd.sourcePlayerId), amount: cmd.amount }));
    }
    return (
      <li key={total.playerId} data-testid={`combat-damage-total-${total.playerId}`}>
        {t('CombatDamage.total', { player: nameOf(total.playerId), changes: parts.join(', ') || t('CombatDamage.none') })}
      </li>
    );
  };

  return (
    <span data-testid="combat-damage" className="flex basis-full flex-col gap-1 px-1 pb-0.5 text-[12px] text-text-primary">
      <span className="flex flex-wrap items-center gap-1">
        {mayDeal && !plan && (
          <button
            type="button"
            data-testid="combat-damage-preview"
            className={BUTTON_CLASS}
            onClick={() => {
              setFailed(false);
              previewDamage(
                (first) => {
                  setPlan(first);
                  setBasePlan(first);
                },
                handleFail,
              );
            }}
          >
            {t('CombatDamage.deal')}
          </button>
        )}
        {plan && (
          <>
            <button
              type="button"
              data-testid="combat-damage-confirm"
              className={BUTTON_CLASS}
              disabled={!plan.canDeal || edited}
              title={edited ? t('CombatDamage.divide.updateFirst') : undefined}
              onClick={() => {
                const assignments = sent;
                setFailed(false);
                clearPlan();
                setDealt(true);
                dealDamage(() => {
                  setDealt(false);
                  handleFail();
                }, assignments);
              }}
            >
              {t('CombatDamage.confirm')}
            </button>
            {divisions.length > 0 && (
              <button
                type="button"
                data-testid="combat-damage-update"
                className={BUTTON_CLASS}
                disabled={!edited || anyProblem}
                onClick={updatePreview}
              >
                {t('CombatDamage.divide.update')}
              </button>
            )}
            <button
              type="button"
              data-testid="combat-damage-cancel"
              className={BUTTON_CLASS}
              onClick={clearPlan}
            >
              {t('CombatDamage.cancel')}
            </button>
          </>
        )}
        {showUndo && (
          <button
            type="button"
            data-testid="combat-damage-undo"
            className={BUTTON_CLASS}
            onClick={() => {
              setDealt(false);
              undoDamage();
            }}
          >
            {t('CombatDamage.undo')}
          </button>
        )}
        {failed && (
          <span role="alert" data-testid="combat-damage-failed" className="text-amber-200">
            {t('CombatDamage.failed')}
          </span>
        )}
      </span>
      {plan && (
        <span data-testid="combat-damage-plan" className="flex flex-col gap-0.5">
          <span className="text-text-muted">
            {plan.step === 1 ? t('CombatDamage.stepFirstStrike') : t('CombatDamage.stepRegular')}
          </span>
          {!plan.canDeal && (
            <span data-testid="combat-damage-cannot-deal" className="text-amber-200">
              {t('CombatDamage.cannotDeal')}
            </span>
          )}
          {divisions.length > 0 && (
            <ul data-testid="combat-damage-divisions" className="flex flex-col gap-1">
              {divisions.map(renderDivision)}
            </ul>
          )}
          {edited && (
            <span data-testid="combat-damage-stale" className="text-text-muted">
              {t('CombatDamage.divide.updateFirst')}
            </span>
          )}
          {plan.total.length > 0 && <ul className="list-disc pl-4">{plan.total.map(renderTotal)}</ul>}
          {plan.issue.length > 0 && (
            <ul data-testid="combat-damage-issues" className="max-h-24 list-disc overflow-y-auto pl-4 text-amber-200">
              {plan.issue.map((issue, index) => (
                <li key={`${issue.playerId}-${issue.cardId}-${index}`} data-severity={severityKey(issue.severity)}>
                  {formatIssue(t, issue.severity, issue.reason)}
                </li>
              ))}
            </ul>
          )}
        </span>
      )}
    </span>
  );
}
