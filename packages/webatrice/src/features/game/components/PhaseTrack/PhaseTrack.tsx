import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  RotateCcw,
  Settings,
  BookOpen,
  Circle,
  CircleDot,
  Swords,
  Sword,
  Shield,
  Zap,
  Flag,
  Moon,
  type LucideIcon,
} from 'lucide-react';

import { Phase, games } from '@autotrice/data';
import { TOUCH_ROW_H, type MenuAnchor } from '@app/components';
import { useAppSelector } from '@app/store';
import { cx } from '@app/utils';

import { ContextMenuPopup } from '../context-menus/ContextMenu/ContextMenu';
import { useLongPress } from '../../hooks/useLongPress';

import { useGameId } from '../ui/GameIdContext';

import { GAME_FOCUS_RING } from '../ui/focusRing';
import { usePhaseBar } from './usePhaseBar';
import { usePhaseStops } from './usePhaseStops';
import { useDisplayPhase } from './useDisplayPhase';
import { phaseLabel } from '@app/utils';

// An inactive phase shows only its icon: 27px wide. On touch it gets a finger-wide box (#578).
const PHASE_TOUCH_W = 'coarse:min-w-10 coarse:justify-center';

type PhaseTone = 'success' | 'info' | 'danger';

interface PhaseEntry {
  phase: Phase;
  icon: LucideIcon;
  tone: PhaseTone;
  groupStart?: boolean;
  builtIn?: 'untapAll' | 'drawCard';
}

const PHASE_ENTRIES: ReadonlyArray<PhaseEntry> = [
  { phase: Phase.Untap, icon: RotateCcw, tone: 'success', builtIn: 'untapAll' },
  { phase: Phase.Upkeep, icon: Settings, tone: 'success' },
  { phase: Phase.Draw, icon: BookOpen, tone: 'success', builtIn: 'drawCard' },
  { phase: Phase.FirstMain, icon: Circle, tone: 'info', groupStart: true },
  { phase: Phase.BeginCombat, icon: Swords, tone: 'danger', groupStart: true },
  { phase: Phase.DeclareAttackers, icon: Sword, tone: 'danger' },
  { phase: Phase.DeclareBlockers, icon: Shield, tone: 'danger' },
  { phase: Phase.CombatDamage, icon: Zap, tone: 'danger' },
  { phase: Phase.EndCombat, icon: Flag, tone: 'danger' },
  { phase: Phase.SecondMain, icon: CircleDot, tone: 'info', groupStart: true },
  { phase: Phase.EndCleanup, icon: Moon, tone: 'success', groupStart: true },
];

const COMBAT_PHASES: ReadonlyArray<Phase> = [
  Phase.BeginCombat,
  Phase.DeclareAttackers,
  Phase.DeclareBlockers,
  Phase.CombatDamage,
  Phase.EndCombat,
];

const EMPTY_EXTRA_PHASES: readonly number[] = [];

/** Phase buttons: no text selection or iOS callout under a held finger, which opens the stop menu instead. */
const HOLDABLE = 'select-none [-webkit-touch-callout:none]';
/** An off stop's dot is invisible: on touch screens it must not take taps meant for the phase (the hold menu sets stops). */
const STOP_DOT_TOUCH = '[@media(pointer:coarse)]:pointer-events-none';

const ACTIVE_TONE: Record<PhaseTone, string> = {
  success: 'bg-success text-bg-base',
  info: 'bg-info text-bg-base',
  danger: 'bg-danger text-bg-base',
};

interface PhaseTrackProps {
  /** The turn bar scrolls as a whole although the pointer is a mouse: keep full width and open the combat panel inline. */
  inScroller?: boolean;
}

export default function PhaseTrack({ inScroller = false }: PhaseTrackProps) {
  const { t } = useTranslation();
  const gameId = useGameId();
  const {
    activePhase: realPhase,
    canAdvancePhase,
    handlePhaseClick,
    handleUntapAll,
    handleDrawOne,
  } = usePhaseBar(gameId);
  // Only the highlight is paced (untap/upkeep/draw arrive in one burst); clicks and logic use realPhase.
  const activePhase = useDisplayPhase(gameId, realPhase);

  const stops = usePhaseStops(gameId);
  const extraPhases = useAppSelector((state) =>
    gameId != null ? games.Selectors.getExtraPhases(state, gameId) : EMPTY_EXTRA_PHASES,
  );
  const extraCountByPhase = useMemo(() => {
    const counts = new Map<number, number>();
    for (const p of extraPhases) {
      counts.set(p, (counts.get(p) ?? 0) + 1);
    }
    return counts;
  }, [extraPhases]);
  const combatExtraCount = useMemo(
    () => COMBAT_PHASES.reduce((sum, p) => sum + (extraCountByPhase.get(p) ?? 0), 0),
    [extraCountByPhase],
  );

  const [endStepFlashSeq, setEndStepFlashSeq] = useState(0);
  const previousPhaseRef = useRef<Phase | undefined>(undefined);
  useEffect(() => {
    const previous = previousPhaseRef.current;
    previousPhaseRef.current = activePhase;
    if (previous !== undefined
      && previous !== Phase.EndCleanup
      && activePhase === Phase.EndCleanup) {
      setEndStepFlashSeq((n) => n + 1);
    }
  }, [activePhase]);

  const entries = PHASE_ENTRIES.map((entry) => ({
    ...entry,
    label: phaseLabel(t, entry.phase, 'short'),
    title: phaseLabel(t, entry.phase, 'title'),
  }));

  const inCombat = activePhase !== undefined
    && activePhase >= Phase.BeginCombat
    && activePhase <= Phase.EndCombat;
  const [hoverOpen, setHoverOpen] = useState(false);
  const [focusOpen, setFocusOpen] = useState(false);
  const suppressFocusOpenRef = useRef(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (inCombat) {
      setHoverOpen(false);
      setFocusOpen(false);
    }
  }, [inCombat]);

  const combatStopSet = COMBAT_PHASES.some((phase) => stops.isStop(phase));

  // Press-and-hold (or right-click) on a phase opens its stop toggle; on Combat, one per combat step.
  const [stopMenu, setStopMenu] = useState<{ phases: readonly Phase[]; anchor: MenuAnchor } | null>(null);
  const holdProps = useLongPress(stops.canSet
    ? (target) => {
      const phases = target.dataset.phaseGroup === 'combat' ? COMBAT_PHASES : [Number(target.dataset.phase) as Phase];
      setStopMenu({ phases, anchor: { rect: target.getBoundingClientRect(), placement: 'below' } });
    }
    : null);
  const stopMenuItems = stopMenu?.phases.map((phase) => ({
    label: t('PhaseTrack.stopAt', { phase: phaseLabel(t, phase, 'title') }),
    checked: stops.isStop(phase),
    onClick: () => stops.toggle(phase),
  })) ?? [];
  const open = hoverOpen || focusOpen;

  const renderPhase = (
    { phase, icon: Icon, tone, groupStart, builtIn, label, title }: (typeof entries)[number],
    inPanel = false,
  ) => {
    const isActive = phase === activePhase;
    const isPast = activePhase !== undefined && phase < activePhase;
    const isEndStep = phase === Phase.EndCleanup;
    const stopSet = stops.isStop(phase);
    const extraCount = extraCountByPhase.get(phase) ?? 0;
    return (
      <span
        key={isEndStep ? `endstep-${endStepFlashSeq}` : `phase-${phase}`}
        className={cx('group/phase relative flex shrink-0', groupStart && !inPanel && 'ml-1')}
      >
        <button
          type="button"
          data-phase={phase}
          aria-label={label}
          aria-current={isActive ? 'step' : undefined}
          aria-disabled={!canAdvancePhase || undefined}
          onClick={() => {
            if (!canAdvancePhase) {
              return;
            }
            const wasAlreadyActive = phase === realPhase;
            handlePhaseClick(phase);
            if (builtIn === 'untapAll') {
              handleUntapAll();
            }
            if (builtIn === 'drawCard' && wasAlreadyActive) {
              handleDrawOne();
            }
          }}
          onDoubleClick={canAdvancePhase && builtIn === 'untapAll' ? handleUntapAll : undefined}
          {...holdProps}
          title={canAdvancePhase ? title : t('PhaseTrack.activePlayerOnly')}
          className={cx(
            'flex h-[26px] shrink-0 items-center gap-1 whitespace-nowrap rounded-ui-sm px-[7px] text-[11.5px] font-medium',
            TOUCH_ROW_H,
            PHASE_TOUCH_W,
            'board-motion transition-colors',
            HOLDABLE,
            GAME_FOCUS_RING,
            isActive ? ACTIVE_TONE[tone] : isPast ? 'text-text-muted' : 'text-text-secondary',
            !isActive && (canAdvancePhase ? 'hover:bg-bg-elevated cursor-pointer' : 'cursor-not-allowed'),
            isEndStep && endStepFlashSeq > 0 && 'phase-endstep-flash',
          )}
        >
          <Icon size={13} aria-hidden />
          <span
            className={
              isActive || inPanel
                ? undefined
                : inCombat
                  ? 'hidden [@container(min-width:880px)]:inline coarse:[@media(min-width:1536px)]:inline'
                  : 'hidden [@container(min-width:520px)]:inline coarse:[@media(min-width:1280px)]:inline'
            }
          >
            {label}
          </span>
          {extraCount > 0 && (
            <span
              aria-hidden
              data-phase-extra={phase}
              className="rounded bg-accent px-1 text-[9.5px] font-bold tabular-nums leading-tight text-text-on-accent"
            >
              +{extraCount}
            </span>
          )}
        </button>
        {(stops.canSet || stopSet) && (
          <button
            type="button"
            data-stop-phase={phase}
            aria-label={t('PhaseTrack.stopAt', { phase: title })}
            aria-pressed={stopSet}
            disabled={!stops.canSet}
            title={t(stopSet ? 'PhaseTrack.stopOn' : 'PhaseTrack.stopOff', { phase: title })}
            onClick={() => stops.toggle(phase)}
            className={cx(
              'absolute right-[1px] top-[1px] flex h-[10px] w-[10px] items-center justify-center rounded-full',
              'board-motion transition-opacity',
              STOP_DOT_TOUCH,
              GAME_FOCUS_RING,
              stopSet
                ? 'opacity-100'
                : 'opacity-0 group-hover/phase:opacity-100 focus-visible:opacity-100',
            )}
          >
            <span
              aria-hidden
              className={cx(
                'block h-[6px] w-[6px] rounded-full border',
                stopSet ? 'border-warning bg-warning' : 'border-text-muted bg-transparent',
              )}
            />
          </button>
        )}
      </span>
    );
  };

  const renderCombatGroup = () => {
    const isPast = activePhase !== undefined && activePhase > Phase.EndCombat;
    return (
      <span
        key="combat-group"
        role="group"
        aria-label={t('PhaseTrack.combat')}
        className="relative ml-1 flex shrink-0"
        onPointerEnter={(e) => {
          if (e.pointerType === 'mouse') {
            setHoverOpen(true);
          }
        }}
        onPointerLeave={() => setHoverOpen(false)}
        onFocus={() => {
          if (suppressFocusOpenRef.current) {
            suppressFocusOpenRef.current = false;
            return;
          }
          setFocusOpen(true);
        }}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
            setFocusOpen(false);
          }
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && open) {
            // Handled: the game's Escape stack skips prevented events, so the selection stays.
            e.preventDefault();
            setHoverOpen(false);
            setFocusOpen(false);
            if (document.activeElement !== triggerRef.current) {
              suppressFocusOpenRef.current = true;
              triggerRef.current?.focus();
              suppressFocusOpenRef.current = false;
            }
          }
        }}
      >
        <span className="group/phase relative flex shrink-0">
          <button
            ref={triggerRef}
            type="button"
            data-phase-group="combat"
            aria-label={t('PhaseTrack.combat')}
            aria-expanded={open}
            aria-controls={panelId}
            aria-disabled={!canAdvancePhase || undefined}
            onClick={() => {
              if (canAdvancePhase) {
                handlePhaseClick(Phase.BeginCombat);
              }
            }}
            {...holdProps}
            title={canAdvancePhase ? t('PhaseTrack.combatTitle') : t('PhaseTrack.activePlayerOnly')}
            className={cx(
              'flex h-[26px] shrink-0 items-center gap-1 whitespace-nowrap rounded-ui-sm px-[7px] text-[11.5px] font-medium',
              TOUCH_ROW_H,
              PHASE_TOUCH_W,
              'board-motion transition-colors',
              HOLDABLE,
              GAME_FOCUS_RING,
              isPast ? 'text-text-muted' : 'text-text-secondary',
              canAdvancePhase ? 'hover:bg-bg-elevated cursor-pointer' : 'cursor-not-allowed',
            )}
          >
            <Swords size={13} aria-hidden />
            <span
              className="hidden [@container(min-width:520px)]:inline coarse:[@media(min-width:1280px)]:inline"
            >
              {t('PhaseTrack.combat')}
            </span>
            {combatExtraCount > 0 && (
              <span
                aria-hidden
                data-phase-extra-combat
                className="rounded bg-accent px-1 text-[9.5px] font-bold tabular-nums leading-tight text-text-on-accent"
              >
                +{combatExtraCount}
              </span>
            )}
          </button>
          {combatStopSet && (
            <span
              aria-hidden
              data-stop-indicator
              className="pointer-events-none absolute right-[1px] top-[1px] flex h-[10px] w-[10px] items-center justify-center"
            >
              <span className="block h-[6px] w-[6px] rounded-full border border-warning bg-warning" />
            </span>
          )}
        </span>
        {open && (
          <div
            id={panelId}
            className={cx(
              inScroller ? 'static' : 'absolute left-0 top-full z-40',
              'flex items-center gap-[2px] rounded-ui border border-border-subtle',
              'bg-bg-sunken p-[3px] shadow-lg max-lg:static max-lg:z-auto [@container(max-width:287px)]:static',
              // Touch screens scroll the turn bar, which would clip a panel hanging below it, so it goes inline there too,
              // and under the pinned turn actions.
              'coarse:static coarse:z-auto',
            )}
          >
            {entries
              .filter((entry) => COMBAT_PHASES.includes(entry.phase))
              .map((entry) => renderPhase(entry, true))}
          </div>
        )}
      </span>
    );
  };

  return (
    <div
      className={cx(
        'flex min-w-0 flex-1 items-center',
        !inScroller && '[container-type:inline-size]',
        // Touch screens already scroll the turn bar horizontally; disable inline-size containment (which collapses
        // fit-content to 0) and keep the wrapper at least as wide as its 40px touch buttons so they cannot overlap
        // adjacent turn-bar chips. Because no container remains there, phase labels use viewport breakpoints on coarse
        // pointers so wide touch screens still show phase names.
        'coarse:[container-type:normal]',
        // In a tight turn bar the phases scroll sooner, so the turn actions and the strips keep their room.
        !inScroller && '[@container(max-width:879px)]:min-w-[15rem]',
        inScroller
          ? 'min-w-fit'
          : inCombat ? 'min-w-[min(27rem,50%)] coarse:min-w-fit' : 'min-w-[min(18rem,40%)] coarse:min-w-fit',
      )}
    >
      <nav
        data-testid="phase-bar"
        aria-label={t('PhaseTrack.label')}
        className={cx(
          inScroller ? 'shrink-0' : 'shrink coarse:shrink-0',
          'flex min-w-0 items-center gap-[2px] rounded-ui border border-border-subtle bg-bg-sunken p-[3px]',
          inCombat ? '[@container(max-width:431px)]:overflow-x-auto' : '[@container(max-width:287px)]:overflow-x-auto',
          'board-motion transition-colors',
        )}
      >
        {entries.map((entry) => {
          if (!inCombat && COMBAT_PHASES.includes(entry.phase)) {
            return entry.phase === Phase.BeginCombat ? renderCombatGroup() : null;
          }
          return renderPhase(entry);
        })}
      </nav>
      {stopMenu && (
        <ContextMenuPopup
          items={stopMenuItems}
          anchor={stopMenu.anchor}
          label={t('PhaseTrack.stopMenu')}
          onClose={() => setStopMenu(null)}
        />
      )}
      {extraPhases.length > 0 && (
        <span
          data-testid="extra-phases-indicator"
          title={t('PhaseTrack.extraPhasesTitle', {
            phases: [...extraCountByPhase.entries()]
              .map(([phase, n]) => `${phaseLabel(t, phase as Phase, 'short')} ×${n}`)
              .join(', '),
          })}
          className={cx(
            'ml-1.5 inline-flex h-[22px] shrink-0 items-center rounded-ui-sm border',
            'border-accent/60 bg-accent/15 px-1.5 text-[11px] font-semibold tabular-nums text-accent',
          )}
        >
          {t('PhaseTrack.extraPhasesChip', { count: extraPhases.length })}
        </span>
      )}
    </div>
  );
}
