import {
  useEffect, useLayoutEffect, useRef, useState,
  type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent, type ReactNode, type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { Biohazard, ChessKing, ChevronDown, Compass, Hash, Swords, X } from 'lucide-react';

import { cx } from '@app/utils';

import { ESCAPE_OVERLAY, registerEscape } from '../../../hooks/escapeStack';
import type { CommanderCounterViewModel } from '../../ui/PlayerBoard/playerBoard.types';
import { usePlayerSeatContext } from '../../ui/PlayerBoard/PlayerSeatContext';
import { GAME_FOCUS_RING } from '../../ui/focusRing';
import { OVER_ART_ICON_SHADOW } from '../../ui/seatColors/seatColors';
import MechanicIndicators from './MechanicIndicators';

/** Danger ramp: (count -> shade 0..50) control points; the background is the danger colour at opacity shade/50. */
const SHADE_POINTS = {
  damage: [[0, 0], [1, 1], [10, 10], [15, 18], [20, 35], [21, 50]],
  poison: [[0, 0], [1, 1], [4, 10], [7, 20], [9, 35], [10, 50]],
} as const;
const SHADE_MAX = 50;
/** White text only where the fill is near opaque: from shade 40 (80%) the blend over a white surface keeps >= 4.5:1. */
const SHADE_WHITE_TEXT = 40;

/** Shade 0-50 for a commander-damage (single biggest source) or poison (total) count, interpolated linearly. */
export function counterShade(kind: 'damage' | 'poison', n: number): number {
  const pts = SHADE_POINTS[kind];
  if (!(n > 0)) {
    return 0;
  }
  const last = pts[pts.length - 1];
  if (n >= last[0]) {
    return last[1];
  }
  for (let i = 1; i < pts.length; i++) {
    const [x1, y1] = pts[i];
    if (n <= x1) {
      const [x0, y0] = pts[i - 1];
      return y0 + ((y1 - y0) * (n - x0)) / (x1 - x0);
    }
  }
  return last[1];
}

const shadeBg = (shade: number): CSSProperties => ({ backgroundColor: `rgb(var(--status-danger-bg) / ${shade / SHADE_MAX})` });
/** Class for a shaded cell: white text from shade 40, white inner ring and bold at lethal; `base` is the unshaded text. */
const shadeClass = (shade: number, base: string) => (shade >= SHADE_MAX
  ? 'text-white ring-1 ring-inset ring-white font-extrabold'
  : shade >= SHADE_WHITE_TEXT ? 'text-white' : base);
const POP_WIDTH_EM = 17;

/** Known player counters get a short human label; anything else keeps its server name. */
const KNOWN_COUNTER_LABEL_KEYS: Record<string, string> = {
  energy: 'LifeBoxCounters.energy',
  experience: 'LifeBoxCounters.experience',
  ticket: 'LifeBoxCounters.ticket',
  rad: 'LifeBoxCounters.rad',
};

/** "Kenrith, the Returned King (Alex)" -> "Alex". */
function damageOwner(target: string): string {
  const match = /\(([^)]+)\)\s*$/.exec(target);
  return match ? match[1] : target.split(',')[0];
}

function damageSource(target: string): string {
  return target.replace(/\s*\([^)]+\)\s*$/, '').split(',')[0];
}

type Slot = { key: string | number; icon: ReactNode; value?: ReactNode; title: string; shade?: number; off?: boolean; testId?: string };

const counterShadeOf = (c: CommanderCounterViewModel) =>
  (c.kind === 'poison' || c.kind === 'damage' ? counterShade(c.kind, c.count) : 0);

const stepButton = cx(
  'flex h-[1.4em] w-[1.4em] shrink-0 items-center justify-center rounded-ui-sm text-text-muted',
  'hover:bg-bg-elevated hover:text-text-primary',
  GAME_FOCUS_RING,
);

function CounterRow({
  icon, label, title, value, shade = 0, zero, onStep, onSet, testId,
}: {
  icon: ReactNode;
  label: string;
  title?: string;
  value: ReactNode;
  shade?: number;
  zero?: boolean;
  onStep?: (delta: number) => void;
  onSet?: () => void;
  testId?: string;
}) {
  const { t } = useTranslation();
  return (
    <div
      data-testid={testId}
      title={title ?? label}
      className={cx(
        'flex min-w-0 items-center gap-[0.4em] rounded-ui-sm px-[0.3em] py-[0.15em]',
        shade > 0 ? shadeClass(shade, 'text-text-primary') : zero ? 'text-text-muted' : 'text-text-primary',
      )}
      style={shade > 0 ? shadeBg(shade) : undefined}
    >
      <span className="flex w-[1.2em] shrink-0 justify-center" aria-hidden>{icon}</span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {onStep && (
        <button
          type="button"
          className={stepButton}
          aria-label={t('CommanderCounters.decrement', { counter: label })}
          onClick={(e) => onStep(e.shiftKey ? -5 : -1)}
        >
          −
        </button>
      )}
      {onSet ? (
        <button
          type="button"
          className={cx('min-w-[1.8em] rounded-ui-sm px-[0.2em] text-center font-bold tabular-nums hover:bg-bg-elevated', GAME_FOCUS_RING)}
          aria-label={t('CommanderCounters.set', { counter: label, count: value })}
          onClick={onSet}
        >
          {value}
        </button>
      ) : (
        <b className="min-w-[1.8em] text-center tabular-nums">{value}</b>
      )}
      {onStep && (
        <button
          type="button"
          className={stepButton}
          aria-label={t('CommanderCounters.increment', { counter: label })}
          onClick={(e) => onStep(e.shiftKey ? 5 : 1)}
        >
          +
        </button>
      )}
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-[0.1em]">
      <h4 className="px-[0.3em] text-[0.75em] font-semibold uppercase tracking-[0.06em] text-text-muted">{title}</h4>
      {children}
    </section>
  );
}

/**
 * The life tile's one-line counter summary plus the pop-out that lists every counter (zeros included) and
 * the per-source commander damage. The summary never wraps: chips that do not fit collapse into the "+N" button, so
 * the sidebar keeps its height however many counters a seat has.
 */
export default function LifeBoxCounters({
  anchorRef, manaGrid,
}: { anchorRef: RefObject<HTMLElement | null>; manaGrid: ReactNode }) {
  const { t } = useTranslation();
  const {
    commanderCounters, counterCommands, isSelf, name, namedCounters, openCounterPrompt, seat,
  } = usePlayerSeatContext();

  const commanderRules = seat.commanderRules === true;
  const monarch = commanderRules && !!seat.monarch;
  const initiative = commanderRules && !!seat.initiative;
  const heldNamed = namedCounters.filter((c) => c.count !== 0);
  const poison = commanderCounters.filter((c) => c.kind === 'poison');
  const damage = commanderRules ? commanderCounters.filter((c) => c.kind === 'damage') : [];
  const poisonTotal = poison.reduce((m, c) => Math.max(m, c.count), 0);
  const topDamage = damage.reduce<CommanderCounterViewModel | null>((m, c) => (c.count > (m?.count ?? 0) ? c : m), null);
  // Re-measure the pop-out when the held counters change.
  const sig = [monarch, initiative, poisonTotal, topDamage?.count ?? 0, heldNamed.map((c) => `${c.name}${c.count}`).join(',')].join('|');

  // ---- pop-out ----
  const [open, setOpen] = useState(false);
  const popRef = useRef<HTMLDivElement | null>(null);
  const toggleRef = useRef<HTMLButtonElement | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number; fontSize: string } | null>(null);
  useLayoutEffect(() => {
    const anchor = anchorRef.current;
    if (!open || !anchor) {
      return;
    }
    const column = anchor.closest<HTMLElement>('[data-seat-info]') ?? anchor;
    const r = column.getBoundingClientRect();
    const a = anchor.getBoundingClientRect();
    const fontSize = getComputedStyle(anchor).fontSize;
    const w = POP_WIDTH_EM * parseFloat(fontSize);
    const h = popRef.current?.offsetHeight ?? 200;
    const left = r.right + 4 + w <= window.innerWidth ? r.right + 4 : Math.max(4, r.left - 4 - w);
    const top = Math.max(4, Math.min(a.top, window.innerHeight - h - 4));
    setPos({ left, top, fontSize });
  }, [open, anchorRef, sig]);
  useEffect(() => {
    if (!open) {
      return undefined;
    }
    const unregisterEscape = registerEscape(ESCAPE_OVERLAY, () => {
      setOpen(false);
      toggleRef.current?.focus();
      return true;
    });
    const onDown = (e: PointerEvent) => {
      const n = e.target as Node;
      if (!popRef.current?.contains(n) && !toggleRef.current?.contains(n)) {
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => {
      unregisterEscape();
      document.removeEventListener('pointerdown', onDown, true);
    };
  }, [open]);

  const stop = (e: MouseEvent) => e.stopPropagation();
  // React events bubble through the portal to the life box, which turns Enter/arrows into life edits.
  // Escape is left alone: the escape stack listens on window.
  const stopKey = (e: ReactKeyboardEvent) => {
    if (e.key !== 'Escape') {
      e.stopPropagation();
    }
  };
  const counterLabel = (name: string) => {
    const key = KNOWN_COUNTER_LABEL_KEYS[name.toLowerCase()];
    return key ? t(key) : name;
  };
  const editable = (c: CommanderCounterViewModel, label: string) => (isSelf ? {
    onStep: (delta: number) => counterCommands.increment(c.id, delta),
    onSet: () => openCounterPrompt({ counterId: c.id, label, currentValue: c.count }),
  } : {});
  const damageTitle = damage.filter((c) => c.count > 0)
    .map((c) => `${damageOwner(c.target ?? '')} ${c.count}`).join(', ');

  // Counter slots; zero-valued ones are `off` and not shown in the strip.
  const slots: Slot[] = [
    {
      key: 'poison', icon: <Biohazard size="1.1em" aria-hidden />, value: poisonTotal, off: poisonTotal === 0,
      shade: counterShade('poison', poisonTotal),
      title: t('CommanderCounters.poisonTitle', { count: poisonTotal }),
      testId: 'commander-counter-poison',
    },
    ...(commanderRules ? [
      {
        key: 'damage', icon: <Swords size="1.1em" aria-hidden />, value: topDamage?.count ?? 0, off: !topDamage,
        shade: counterShade('damage', topDamage?.count ?? 0),
        title: damageTitle || t('LifeBoxCounters.damage'),
        testId: 'commander-counter-damage',
      },
    ] : []),
    ...heldNamed.map((c) => ({
      key: c.id, icon: <Hash size="1em" aria-hidden />, value: c.count, title: `${counterLabel(c.name)}: ${c.count}`,
    })),
  ];
  const slotStyle = (s: Slot): CSSProperties | undefined => ((s.shade ?? 0) > 0 ? shadeBg(s.shade ?? 0) : undefined);
  const toggleProps = {
    ref: toggleRef,
    type: 'button' as const,
    'data-testid': 'lifebox-counters-toggle',
    'aria-expanded': open,
    'aria-haspopup': 'dialog' as const,
    'aria-label': t('LifeBoxCounters.open', { name }),
    title: t('LifeBoxCounters.summaryTitle', { name }),
    onClick: () => setOpen((o) => !o),
  };

  const popout = open && createPortal(
    <div
      ref={popRef}
      role="dialog"
      aria-label={t('LifeBoxCounters.open', { name })}
      data-testid="lifebox-counters-popout"
      onKeyDown={stopKey}
      className={cx(
        'fixed z-[60] flex flex-col gap-[0.5em] overflow-y-auto rounded-ui border border-border-subtle',
        'bg-bg-surface p-[0.5em] text-text-primary shadow-lg',
      )}
      style={{
        left: pos?.left ?? -9999,
        top: pos?.top ?? -9999,
        width: `${POP_WIDTH_EM}em`,
        maxHeight: 'calc(100vh - 8px)',
        fontSize: pos?.fontSize,
      }}
    >
      <div className="flex items-center gap-[0.4em]">
        <span className="min-w-0 flex-1 truncate font-semibold">{name}</span>
        <button
          type="button"
          className={stepButton}
          aria-label={t('LifeBoxCounters.close')}
          onClick={() => setOpen(false)}
        >
          <X size="1em" aria-hidden />
        </button>
      </div>
      <Section title={t('LifeBoxCounters.status')}>
        {commanderRules && (
          <CounterRow
            icon={<ChessKing size="1em" className="text-accent" />}
            label={t('CommanderCounters.monarch')}
            value={monarch ? t('LifeBoxCounters.yes') : t('LifeBoxCounters.no')}
            zero={!monarch}
            testId="lifebox-pop-monarch"
          />
        )}
        {commanderRules && (
          <CounterRow
            icon={<Compass size="1em" className="text-teal-300" />}
            label={t('CommanderCounters.initiative')}
            value={initiative ? t('LifeBoxCounters.yes') : t('LifeBoxCounters.no')}
            zero={!initiative}
            testId="lifebox-pop-initiative"
          />
        )}
        {poison.map((c) => (
          <CounterRow
            key={c.id}
            icon={<Biohazard size="1em" />}
            label={t('CommanderCounters.poison')}
            title={t('CommanderCounters.poisonTitle', { count: c.count })}
            value={c.count}
            shade={counterShadeOf(c)}
            zero={c.count === 0}
            testId="lifebox-pop-poison"
            {...editable(c, t('CommanderCounters.poison'))}
          />
        ))}
      </Section>
      <Section title={t('LifeBoxCounters.mana')}>
        <div data-testid="lifebox-pop-mana">{manaGrid}</div>
      </Section>
      {commanderRules && (
        <Section title={t('LifeBoxCounters.damage')}>
          {damage.length === 0 && <span className="px-[0.3em] text-text-muted">{t('LifeBoxCounters.none')}</span>}
          {damage.map((c) => {
            const owner = damageOwner(c.target ?? '');
            const label = `${owner} · ${damageSource(c.target ?? '')}`;
            return (
              <CounterRow
                key={c.id}
                icon={<Swords size="1em" />}
                label={label}
                title={t('CommanderCounters.damageTitle', { source: c.target ?? '', count: c.count })}
                value={c.count}
                shade={counterShadeOf(c)}
                zero={c.count === 0}
                testId="lifebox-pop-damage"
                {...editable(c, t('CommanderCounters.damage', { source: c.target ?? '' }))}
              />
            );
          })}
        </Section>
      )}
      {namedCounters.length > 0 && (
        <Section title={t('LifeBoxCounters.other')}>
          {namedCounters.map((c) => (
            <CounterRow
              key={c.id}
              icon={<Hash size="1em" />}
              label={counterLabel(c.name)}
              value={c.count}
              zero={c.count === 0}
              {...(isSelf ? {
                onStep: (delta: number) => counterCommands.increment(c.id, delta),
                onSet: () => openCounterPrompt({ counterId: c.id, label: counterLabel(c.name), currentValue: c.count }),
              } : {})}
            />
          ))}
        </Section>
      )}
      <MechanicIndicators />
      {isSelf && <p className="px-[0.3em] text-[0.75em] text-text-muted">{t('LifeBoxCounters.editHint')}</p>}
    </div>,
    document.body,
  );

  // Only held counters show: commander damage, poison, then named counters (monarch and initiative live on badges).
  const order = ['damage', 'poison'];
  const rank = (s: Slot) => {
    const i = order.indexOf(String(s.key)); return i < 0 ? order.length : i;
  };
  const active = slots.filter((s) => !s.off).sort((a, b) => rank(a) - rank(b));
  const shown = active.length > 4 ? active.slice(0, 3) : active;
  const extra = active.length - shown.length;
  if (active.length === 0) {
    // Nothing to show: no strip (takes no height), just a corner toggle so the pop-out stays reachable.
    return (
      <div onClick={stop} onContextMenu={stop} onKeyDown={stopKey} data-testid="lifebox-summary">
        <button
          {...toggleProps}
          className={cx(
            'pointer-events-auto absolute bottom-[0.3em] right-[0.35em] z-10 flex rounded-full bg-bg-base/60 p-[0.15em]',
            'text-[0.72em] text-text-primary hover:bg-bg-elevated',
            GAME_FOCUS_RING,
          )}
        >
          <ChevronDown size="1.1em" className={cx('board-motion transition-transform', open && 'rotate-180')} aria-hidden />
        </button>
        {popout}
      </div>
    );
  }
  return (
    <div
      className="pointer-events-auto relative z-10 flex items-stretch divide-x divide-white/15 bg-bg-base/35 text-[0.72em]"
      onClick={stop}
      onContextMenu={stop}
      onKeyDown={stopKey}
      data-testid="lifebox-summary"
    >
      {shown.map((s) => (
        <span
          key={s.key}
          data-testid={s.testId}
          title={s.title}
          className={cx(
            'flex min-w-0 flex-1 items-center justify-center gap-[0.2em] py-[0.3em] font-bold tabular-nums leading-none',
            (s.shade ?? 0) > 0 ? shadeClass(s.shade ?? 0, 'text-over-art-text') : 'text-over-art-text',
          )}
          style={{ filter: OVER_ART_ICON_SHADOW, ...slotStyle(s) }}
        >
          {s.icon}{s.value}
        </span>
      ))}
      {extra > 0 && (
        <span
          title={active.slice(shown.length).map((s) => s.title).join(', ')}
          className="flex min-w-0 flex-1 items-center justify-center py-[0.3em] font-bold tabular-nums leading-none text-over-art-text"
          style={{ filter: OVER_ART_ICON_SHADOW }}
        >
          +{extra}
        </span>
      )}
      <button
        {...toggleProps}
        className={cx('flex shrink-0 items-center px-[0.35em] text-text-primary hover:bg-bg-elevated', GAME_FOCUS_RING)}
      >
        <ChevronDown size="1.1em" className={cx('board-motion transition-transform', open && 'rotate-180')} aria-hidden />
      </button>
      {popout}
    </div>
  );
}
