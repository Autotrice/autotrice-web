import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { Castle, Compass, X } from 'lucide-react';

import { cx } from '@app/utils';

import { ESCAPE_OVERLAY, registerEscape } from '../../../hooks/escapeStack';
import { COMMAND_ZONE } from '../../ui/GameBoardCell/useCommanderCommands';
import { GAME_FOCUS_RING } from '../../ui/focusRing';
import { usePlayerSeatContext } from '../../ui/PlayerBoard/PlayerSeatContext';
import UndercityTracker from '../../ui/Undercity/UndercityTracker';
import { getPlayerUndercityState, isDungeonCommandCard, isUndercityCommandCard } from '../../ui/Undercity/undercityData';

const POP_WIDTH_PX = 340;

/**
 * Corner badge on the life tile that opens the player's dungeon tracker as a pop-out anchored to it.
 * Shows the initiative compass when the player holds the initiative, otherwise a small muted castle when
 * they are in a dungeon. Dungeon state is read from the seat's command zone, the same source the tracker uses.
 */
export default function DungeonBadge({ initiative }: { initiative: boolean }) {
  const { t } = useTranslation();
  const { name, seat, zones } = usePlayerSeatContext();
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const popRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  const commandCards = zones.customZones?.find((z) => z.name === COMMAND_ZONE)?.cards ?? [];
  const undercity = getPlayerUndercityState(commandCards, seat);
  const inUndercity = undercity.activeCard !== undefined || undercity.activeRoom !== null;
  const otherDungeon = commandCards.find((c) => isDungeonCommandCard(c) && !isUndercityCommandCard(c));
  const inDungeon = inUndercity || otherDungeon !== undefined;

  useLayoutEffect(() => {
    const button = buttonRef.current;
    if (!open || !button) {
      return;
    }
    const r = button.getBoundingClientRect();
    const w = Math.min(POP_WIDTH_PX, window.innerWidth - 8);
    const h = popRef.current?.offsetHeight ?? 300;
    const left = Math.max(4, Math.min(r.left + r.width / 2 - w / 2, window.innerWidth - w - 4));
    const below = r.bottom + 6;
    const top = below + h + 4 <= window.innerHeight ? below : Math.max(4, Math.min(r.top - 6 - h, window.innerHeight - h - 4));
    setPos({ left, top });
  }, [open, inUndercity, otherDungeon?.id]);

  useEffect(() => {
    if (!open) {
      return undefined;
    }
    const unregisterEscape = registerEscape(ESCAPE_OVERLAY, () => {
      setOpen(false);
      buttonRef.current?.focus();
      return true;
    });
    const onDown = (e: PointerEvent) => {
      const n = e.target as Node;
      if (!popRef.current?.contains(n) && !buttonRef.current?.contains(n)) {
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => {
      unregisterEscape();
      document.removeEventListener('pointerdown', onDown, true);
    };
  }, [open]);

  if (!initiative && !inDungeon) {
    return null;
  }

  const label = initiative ? t('CommanderCounters.initiative') : t('DungeonBadge.open', { name });
  const title = initiative ? `${t('CommanderCounters.initiative')} — ${t('DungeonBadge.open', { name })}` : label;

  let body;
  if (inUndercity || (initiative && !otherDungeon)) {
    body = inUndercity
      ? <UndercityTracker panel />
      : (
        <p className="text-sm text-text-secondary" data-testid="dungeon-popout-initiative-only">
          {t('DungeonBadge.initiativeOnly')}
        </p>
      );
  } else {
    body = (
      <div className="flex flex-col gap-1" data-testid="dungeon-popout-other">
        <div className="flex items-center gap-2">
          <Castle className="h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
          <h2 className="min-w-0 truncate font-modern text-base font-semibold text-text-primary">{otherDungeon?.name}</h2>
        </div>
        <div className="text-sm text-text-secondary">
          {otherDungeon?.annotation
            ? t('DungeonBadge.otherDungeon', { room: otherDungeon.annotation.replace(/^Room:\s*/i, '') })
            : t('DungeonBadge.noRoom')}
        </div>
      </div>
    );
  }

  const popout = open && createPortal(
    <div
      ref={popRef}
      role="dialog"
      aria-label={t('DungeonBadge.open', { name })}
      data-testid="dungeon-popout"
      className={cx(
        'fixed z-[60] flex flex-col gap-2 overflow-y-auto rounded-ui border border-border-subtle',
        'bg-bg-surface p-3 text-text-primary shadow-lg',
      )}
      style={{
        left: pos?.left ?? -9999,
        top: pos?.top ?? -9999,
        width: Math.min(POP_WIDTH_PX, window.innerWidth - 8),
        maxHeight: 'calc(100vh - 8px)',
      }}
    >
      <button
        type="button"
        aria-label={t('DungeonBadge.close')}
        onClick={() => setOpen(false)}
        className={cx(
          'absolute right-1 top-1 z-10 rounded-ui-sm p-1 text-text-muted hover:bg-bg-elevated hover:text-text-primary',
          GAME_FOCUS_RING,
        )}
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
      {body}
    </div>,
    document.body,
  );

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        data-testid={initiative ? 'seat-initiative-badge' : 'seat-dungeon-badge'}
        aria-label={label}
        title={title}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className={cx(
          'pointer-events-auto absolute z-20 flex items-center justify-center rounded-full bg-bg-base p-[0.2em] shadow',
          initiative
            ? 'text-teal-300 ring-1 ring-teal-400/40'
            : 'text-text-muted opacity-80 ring-1 ring-border-subtle',
          'hover:opacity-100',
          GAME_FOCUS_RING,
        )}
        style={{ top: '-0.45em', right: '-0.55em', transform: 'rotate(20deg)', filter: 'drop-shadow(0 1px 1.5px rgba(0,0,0,0.85))' }}
      >
        {initiative ? <Compass size="1em" aria-hidden /> : <Castle size="0.9em" aria-hidden />}
      </button>
      {popout}
    </>
  );
}
