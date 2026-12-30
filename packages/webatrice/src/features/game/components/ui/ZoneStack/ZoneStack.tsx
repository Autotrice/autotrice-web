import { forwardRef, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type HTMLAttributes } from 'react';
import { useTranslation } from 'react-i18next';
import { Hand, Heart, Skull, Sparkles } from 'lucide-react';
import { ScryfallImageSize } from '@autotrice/data';
import { ZoneName } from '@autotrice/sockatrice';
import { CardImage } from '@app/components';
import { cardImageUrlByIdOrExactName } from '@app/services';
import { useArtPacks } from '@app/hooks';

import { anchorOf, useCardPreviewActions } from '../CardPreviewContext';
import { useGameId } from '../GameIdContext';
import { useOptionalPendingTargetContext } from '../PendingTargetContext';
import { usePlayerSeatContext } from '../PlayerBoard/PlayerSeatContext';
import { useSeatPiles } from './useSeatPiles';
import CommandZonePile from './CommandZonePile';
import { INFO_GAP_EM } from '../seatFit';
import { useGameAccess } from '../../../hooks/useGameAccess';
import { playerZoneKey, useOffBoardTargets } from '../../../hooks/useOffBoardTargets';

const PILE_ROW_STYLE = { gap: `${INFO_GAP_EM}em` };
import {
  CARD_BACK_URL,
  CARD_CORNER_RADIUS,
  CARD_HEIGHT,
  CARD_SIDEWAYS_HEIGHT,
  CARD_WIDTH,
} from '../SeatCard/cardSize';
import Card from '../SeatCard/SeatCard';
import { GAME_FOCUS_RING } from '../focusRing';
import { OVER_ART_SHADOW } from '../seatColors/seatColors';
import { withTouchTap } from '../../../hooks/touchGesture';

/**
 * Full-size zone box matching the Library footprint but WITHOUT the card back
 * image — for zones like Graveyard and Exile where a face-down card isn't the
 * right metaphor. Icon sits as a subtle watermark; count centered on top.
 *
 * Accepts a ref + onPointerDown so it can serve as both a drag source (grab
 * the top card) and a drop target (hit-testing uses the forwarded ref).
 */
const LargeZoneBox = forwardRef<
  HTMLDivElement,
  {
    icon: typeof Heart;
    label: string;
    count: number;
    /** Cards the local player may play from this pile now; shows a badge when above 0. */
    playableCount?: number;
    /** Own cards in this pile the server lists as castable now; the pile is highlighted while above 0. */
    castableCount?: number;
    /** Legal/unknown target cards in this pile during an active arrow pick; shows a badge + ring when above 0. */
    targetCount?: number;
    /** Top card of the pile — its art fills the box so the zone visually
     *  represents what's on top of the physical pile. Null when empty. */
    topCard?: { name: string; scryfallId: string } | null;
    onPointerDown?: (e: React.PointerEvent<HTMLDivElement>) => void;
    /** Wire owner + zone name, applied as `data-arrow-anchor-*` attrs
     *  so the arrow overlay can anchor arrows to the whole pile when
     *  the specific source card element isn't in the DOM (typical for
     *  arrows drawn from a grave / exile card — the card lives inside
     *  a portal-rendered pile-view modal that findCardEl can't reach,
     *  or the modal is closed entirely). See useGameArrowOverlay's
     *  `findCardEl` fallback path. */
    arrowAnchorPlayerId?: number;
    arrowAnchorZone?: string;
    pileProps?: HTMLAttributes<HTMLDivElement>;
    /** an upright card showing the whole top card, used when the column has height to spare. */
    upright?: boolean;
      }
      >(function LargeZoneBox(
        {
          icon: Icon,
          label,
          count,
          playableCount = 0,
          castableCount = 0,
          targetCount = 0,
          topCard,
          onPointerDown,
          arrowAnchorPlayerId,
          arrowAnchorZone,
          pileProps,
          upright,
        },
        ref,
      ) {
        const { t } = useTranslation();
        const draggable = !!onPointerDown;
        const { setHoveredCard } = useCardPreviewActions();
        const artPacks = useArtPacks();
        return (
          <div className="flex w-full shrink-0 justify-center">
            <div
              ref={ref}
              data-pile-count={count}
              data-castable-count={castableCount > 0 ? castableCount : undefined}
              data-drag-source
              data-valid-target-zone={targetCount > 0 ? 'true' : undefined}
              data-arrow-anchor-owner={
                arrowAnchorPlayerId != null ? String(arrowAnchorPlayerId) : undefined
              }
              data-arrow-anchor-zone={arrowAnchorZone}
              {...pileProps}
              onPointerDown={onPointerDown}
              onMouseEnter={topCard ? () => setHoveredCard(topCard) : undefined}
              className={[
                'relative rounded-md border bg-bg-base/60 overflow-hidden select-none',
                targetCount > 0 ? 'border-accent ring-2 ring-accent/80' : 'border-border-subtle',
                // Static ring (no animation, so nothing to switch off for reduced motion) on a pile holding a castable card.
                castableCount > 0 && 'border-accent/60 ring-2 ring-accent/60 shadow-glow',
                GAME_FOCUS_RING,
              ]
                .filter(Boolean)
                .join(' ')}
              style={{
                width: '100%',
                ...(upright ? { aspectRatio: '72 / 102' } : { height: CARD_WIDTH, minHeight: CARD_WIDTH, flexShrink: 0 }),
                cursor: draggable ? 'grab' : pileProps?.onClick ? 'pointer' : undefined,
                touchAction: draggable ? 'none' : undefined,
              }}
              title={
                (topCard
                  ? t('ZoneStack.pileWithTop', { zone: label, count, top: topCard.name })
                  : t('ZoneStack.pile', { zone: label, count })) +
                (castableCount > 0 ? ` ${t('ZoneStack.playableTitle', { count: castableCount })}` : '')
              }
            >
              {topCard && (
                <CardImage
                  // Mirror Card.tsx's fallback: Servatrice's Event_MoveCard
                  // populates `new_card_provider_id` from the server-side card
                  // DB (server_abstract_player.cpp:470,500), which returns
                  // empty for cards not in Servatrice's cards.xml — hitting
                  // `/cards/<empty>` returns 404 → broken image. Fall back to
                  // `/cards/named?exact=<name>` so the graveyard/exile pile
                  // still shows real art when only the name is known.
                  src={cardImageUrlByIdOrExactName(topCard, ScryfallImageSize.Large, artPacks)}
                  name={topCard.name}
                  draggable={false}
                  className="pointer-events-none select-none absolute inset-0 h-full w-full object-cover"
                />
              )}
              <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                {!topCard && <Icon size="1.5em" className="text-text-muted shrink-0" />}
                <span
                  className="text-over-art-text font-modern font-bold tabular-nums text-[2.25em] leading-none"
                  style={{ textShadow: OVER_ART_SHADOW }}
                >
                  {count}
                </span>
              </div>
              {targetCount > 0 && (
                <span
                  data-target-count={targetCount}
                  title={t('ZoneStack.targetTitle', { count: targetCount })}
                  aria-label={t('ZoneStack.targetTitle', { count: targetCount })}
                  className={[
                    'absolute top-1 left-1 rounded-full bg-accent px-1.5',
                    'text-xs font-bold text-on-accent pointer-events-none shadow',
                  ].join(' ')}
                >
                  {t('ZoneStack.targetBadge', { count: targetCount })}
                </span>
              )}
              {playableCount > 0 && (
                <span
                  data-playable-count={playableCount}
                  title={t('ZoneStack.playableTitle', { count: playableCount })}
                  aria-label={t('ZoneStack.playableTitle', { count: playableCount })}
                  className="absolute top-1 right-1 rounded-full bg-accent px-1.5 text-xs font-bold text-on-accent pointer-events-none"
                >
                  {t('ZoneStack.playableBadge', { count: playableCount })}
                </span>
              )}
            </div>
          </div>
        );
      });

/**
 * Face-down sideways card representing a zone stack (library, hand, …).
 * Card back image rotated -90°, with a big count centered on top.
 */
const CardBackZone = forwardRef<
  HTMLDivElement,
  {
    label: string;
    count: number;
    onPointerDown?: (e: React.PointerEvent<HTMLDivElement>) => void;
    /** When set, the pile renders the given card FACE UP in place of
     *  the card back. Drives the "Always reveal top card" /
     *  "Always look at top card" visualization — Cockatrice's
     *  desktop pile paints the top card face when the corresponding
     *  toggle is on (pile_zone.cpp:47-60). GameBoardCell only
     *  supplies this when the appropriate zone-property flag is
     *  active for the viewer. */
    topCard?: { name: string; scryfallId: string } | null;
    pileProps?: HTMLAttributes<HTMLDivElement>;
    /** draw the whole card at this measured size, upright or turned sideways, instead of the cropped strip. */
    fit?: LibraryFit | null;
      }
      >(function CardBackZone({ label, count, onPointerDown, topCard, pileProps, fit }, ref) {
        const { t } = useTranslation();
        const draggable = !!onPointerDown;
        const { setHoveredCard } = useCardPreviewActions();
        return (
          <div className="flex w-full justify-center">
            <div
              ref={ref}
              data-pile-count={count}
              data-drag-source
              {...pileProps}
              // A face-up library top does nothing on a tap, so a finger tap shows it large (#574). The graveyard and
              // exile piles keep their tap (open the zone view), where every card can be tapped to zoom.
              onPointerDown={topCard && !pileProps?.onClick
                ? withTouchTap(onPointerDown, (el) => setHoveredCard(topCard ?? null, anchorOf(el)))
                : onPointerDown}
              className={`relative rounded-md overflow-hidden border border-border-strong shadow-inner select-none ${GAME_FOCUS_RING}`}
              style={{
                ...(fit
                  ? { width: fit.w, height: fit.h }
                  : { width: '100%', height: CARD_SIDEWAYS_HEIGHT }),
                cursor: draggable ? 'grab' : undefined,
                touchAction: draggable ? 'none' : undefined,
              }}
              title={topCard
                ? t('ZoneStack.pileWithTop', { zone: label, count, top: topCard.name })
                : t('ZoneStack.pile', { zone: label, count })}
            >
              {topCard ? (
              // Face-up top card via the shared Card renderer (which reads
              // scryfallId / name → art URL). Rotated -90° to match the
              // sideways-pile layout of the card back below. Deliberately
              // NOT pointer-events-none — Card's onMouseEnter needs to
              // fire so the right-rail preview picks up the hovered face.
              // Pile-drag pointerdown still bubbles up to the parent
              // container's handler.
                <div
                  className="select-none absolute top-1/2 left-1/2"
                  style={fit ? fitFaceStyle(fit) : {
                    width: CARD_WIDTH,
                    height: CARD_HEIGHT,
                    transform: 'translate(-50%, -50%) rotate(-90deg)',
                  }}
                >
                  <Card name={topCard.name} scryfallId={topCard.scryfallId} />
                </div>
              ) : (
                <img
                  src={CARD_BACK_URL}
                  alt=""
                  draggable={false}
                  className="pointer-events-none select-none absolute top-1/2 left-1/2"
                  style={fit ? { ...fitFaceStyle(fit), borderRadius: CARD_CORNER_RADIUS } : {
                    width: CARD_WIDTH,
                    height: CARD_HEIGHT,
                    // ~7.5% of the card width matches the real MTG corner curve and
                    // hides the white JPG background showing through the rounded card
                    // corners without eating into meaningful art.
                    borderRadius: CARD_CORNER_RADIUS,
                    transform: 'translate(-50%, -50%) rotate(-90deg)',
                  }}
                />
              )}
              {/* Dimming overlay sits behind the count number so the big
            white digits stay readable against the busy card-back art.
            Skipped when a top card is showing — Cockatrice desktop
            renders that face fully un-dimmed, matching the visual
            expectation of a face-up card. */}
              {!topCard && (
                <div className="absolute inset-0 bg-over-art-backdrop/20 pointer-events-none" aria-hidden />
              )}
              <div
                className={[
                  'absolute inset-0 flex items-center justify-center text-over-art-text',
                  'font-modern font-bold tabular-nums text-[3em] pointer-events-none',
                ].join(' ')}
                style={{ textShadow: OVER_ART_SHADOW }}
              >
                {count}
              </div>
            </div>
          </div>
        );
      }
      );

/** measured library size. Upright while the column is tall enough, sideways (rotated) when it is short. */
type LibraryFit = {
  w: number;
  h: number;
  sideways: boolean;
  /** Graveyard and exile show as upright cards: set only when the library is already at full column width. */
  rowUpright: boolean;
};
const CARD_RATIO = 72 / 102;
/** Below this share of the column width an upright card reads as a sliver, so the library turns sideways. */
const UPRIGHT_MIN_WIDTH_SHARE = 0.55;
/** A sideways strip shorter than this (px) stops reading as a card; it is cropped no further. */
const SIDEWAYS_MIN_H = 28;

function fitFaceStyle(fit: LibraryFit) {
  return fit.sideways
    ? { width: fit.w * CARD_RATIO, height: fit.w, transform: 'translate(-50%, -50%) rotate(-90deg)' }
    : { width: fit.w, height: fit.h, transform: 'translate(-50%, -50%)' };
}

function libraryFit(colW: number, blockH: number, compactRowH: number, gap: number): LibraryFit {
  const availH = blockH - compactRowH - gap;
  const uprightW = Math.min(colW, availH * CARD_RATIO);
  if (uprightW < colW * UPRIGHT_MIN_WIDTH_SHARE) {
    // Sideways: the whole card is colW wide and colW * ratio tall; crop to the height there is.
    const h = Math.floor(Math.max(SIDEWAYS_MIN_H, Math.min(colW * CARD_RATIO, availH)));
    return { w: colW, h, sideways: true, rowUpright: false };
  }
  const w = Math.floor(uprightW);
  const h = Math.floor(w / CARD_RATIO);
  const spare = availH - h;
  // The library is as wide as the column; the height left over goes to upright graveyard/exile cards first.
  const uprightRowH = (colW - gap) / 2 / CARD_RATIO;
  const rowUpright = w >= colW - 1 && spare >= uprightRowH - compactRowH;
  return { w, h, sideways: false, rowUpright };
}

function sameFit(a: LibraryFit, b: LibraryFit) {
  return a.w === b.w && a.h === b.h && a.sideways === b.sideways && a.rowUpright === b.rowUpright;
}

/**
 * Seats whose sidebar columns share a width must agree on upright vs compact rows, or one opponent shows
 * tall cards beside another's cropped boxes. Each seat registers its OWN candidate (never the shared result)
 * under its rounded column width; the effective value is upright only if every candidate in the group is.
 */
const rowCandidates = new Map<number, Map<object, boolean>>();
const rowListeners = new Set<() => void>();

function emitRowChange() {
  rowListeners.forEach((l) => l());
}

function subscribeRows(listener: () => void) {
  rowListeners.add(listener);
  return () => {
    rowListeners.delete(listener);
  };
}

function effectiveRowUpright(width: number | null): boolean {
  const group = width == null ? undefined : rowCandidates.get(width);
  if (!group || group.size === 0) {
    return false;
  }
  for (const v of group.values()) {
    if (!v) {
      return false;
    }
  }
  return true;
}

function registerRowCandidate(id: object, width: number, candidate: boolean) {
  let group = rowCandidates.get(width);
  if (!group) {
    group = new Map();
    rowCandidates.set(width, group);
  }
  if (group.get(id) === candidate) {
    return;
  }
  group.set(id, candidate);
  emitRowChange();
}

function unregisterRowCandidate(id: object, width: number) {
  const group = rowCandidates.get(width);
  if (!group?.delete(id)) {
    return;
  }
  if (group.size === 0) {
    rowCandidates.delete(width);
  }
  emitRowChange();
}

/** Measures the space below the command pile; the library takes what the graveyard/exile row leaves. */
function useLibraryFit() {
  const blockRef = useRef<HTMLDivElement | null>(null);
  const rowRef = useRef<HTMLDivElement | null>(null);
  const [own, setOwn] = useState<LibraryFit | null>(null);
  const [width, setWidth] = useState<number | null>(null);
  /** The compact row's height, read while the row is compact; an upright row cannot report it. */
  const compactRowH = useRef(0);
  useLayoutEffect(() => {
    const block = blockRef.current;
    const row = rowRef.current;
    if (!block || !row) {
      return undefined;
    }
    const id = {};
    let registeredWidth: number | null = null;
    const measure = () => {
      // The row's own column gap is the base spacing; the block's row gap is ours to change.
      const gap = parseFloat(getComputedStyle(row).columnGap) || 0;
      // Only a compact row reports the compact height; while upright the cached value stands.
      if (row.dataset.rowUpright !== 'true') {
        compactRowH.current = row.offsetHeight;
      }
      const next = libraryFit(block.clientWidth, block.clientHeight, compactRowH.current, gap);
      setOwn((prev) => (prev && sameFit(prev, next) ? prev : next));
      const w = Math.round(block.clientWidth);
      if (registeredWidth !== null && registeredWidth !== w) {
        unregisterRowCandidate(id, registeredWidth);
      }
      registeredWidth = w;
      registerRowCandidate(id, w, next.rowUpright);
      setWidth(w);
    };
    measure();
    const cleanup = () => {
      if (registeredWidth !== null) {
        unregisterRowCandidate(id, registeredWidth);
      }
    };
    if (typeof ResizeObserver === 'undefined') {
      return cleanup;
    }
    const ro = new ResizeObserver(measure);
    ro.observe(block);
    ro.observe(row);
    return () => {
      ro.disconnect();
      cleanup();
    };
  }, []);
  const shared = useSyncExternalStore(subscribeRows, () => effectiveRowUpright(width), () => false);
  const fit = useMemo(() => (own ? { ...own, rowUpright: shared && own.rowUpright } : null), [own, shared]);
  return { blockRef, rowRef, fit };
}

const HAND_FAN = [-12, 0, 12] as const;
/** the hand is a slim fixed row; the library takes the freed height as a full card. */
const HAND_TILE_STYLE = { height: '2.2em' };

function HandTile() {
  const { t } = useTranslation();
  const { handCount, playerId } = usePlayerSeatContext();
  const label = t('ZoneStack.hand', { count: handCount });
  const backs = HAND_FAN.slice(0, Math.min(HAND_FAN.length, handCount));
  return (
    <div
      role="img"
      aria-label={label}
      title={label}
      data-hand-tile
      data-flight-zone={ZoneName.HAND}
      data-flight-owner={playerId}
      className="relative flex w-full shrink-0 items-center overflow-hidden rounded-md border border-accent/60 bg-accent-soft select-none"
      style={HAND_TILE_STYLE}
    >
      <span aria-hidden className="relative h-full flex-1">
        {backs.map((angle, i) => (
          <img
            key={angle}
            src={CARD_BACK_URL}
            alt=""
            draggable={false}
            className="pointer-events-none absolute top-1/2 shadow-md"
            style={{
              height: '78%',
              aspectRatio: '72 / 102',
              left: `${18 + i * 14}%`,
              borderRadius: CARD_CORNER_RADIUS,
              transform: `translate(-50%, -50%) rotate(${angle}deg)`,
            }}
          />
        ))}
      </span>
      <span aria-hidden className="flex items-center gap-[0.25em] px-[0.45em]">
        <Hand size="1em" className="shrink-0 text-accent" />
        <span className="font-modern text-[1.3em] font-bold leading-none tabular-nums text-text-primary">{handCount}</span>
      </span>
    </div>
  );
}

export default function ZoneStack() {
  const { playerId, handPlacement } = usePlayerSeatContext();
  const { library, graveyard, exile } = useSeatPiles();

  return (
    <>
      {handPlacement !== 'tray' && <HandTile />}
      <SeatPiles playerId={playerId} library={library} graveyard={graveyard} exile={exile} />
    </>
  );
}

function SeatPiles({ playerId, library, graveyard, exile }: { playerId: number } & ReturnType<typeof useSeatPiles>) {
  const gameId = useGameId();
  const { localPlayerId } = useGameAccess(gameId);
  const pendingTarget = useOptionalPendingTargetContext();
  const arrowTargets = pendingTarget?.pending?.kind === 'arrow' ? (pendingTarget.pending.targets ?? null) : null;
  const offBoard = useOffBoardTargets(gameId, arrowTargets, localPlayerId);
  const graveyardTargetCount = offBoard.countByPlayerZone.get(playerZoneKey(playerId, ZoneName.GRAVE)) ?? 0;
  const exileTargetCount = offBoard.countByPlayerZone.get(playerZoneKey(playerId, ZoneName.EXILE)) ?? 0;

  const { blockRef, rowRef, fit } = useLibraryFit();

  return (
    <>
      <CommandZonePile />
      <div
        ref={blockRef}
        data-library-mode={fit?.sideways ? 'sideways' : 'upright'}
        className="flex min-h-0 flex-1 flex-col"
        style={PILE_ROW_STYLE}
      >
        <div className="shrink-0">
          <CardBackZone
            fit={fit}
            ref={library.ref}
            label={library.zoneLabel}
            count={library.count}
            pileProps={library.pileProps}
            topCard={library.topCard}
            onPointerDown={library.onPointerDown}
          />
          {library.popup}
        </div>
        <div
          ref={rowRef}
          data-row-upright={fit?.rowUpright ? 'true' : undefined}
          className="grid shrink-0 grid-cols-2"
          style={PILE_ROW_STYLE}
        >
          <div className="min-w-0">
            <LargeZoneBox
              ref={graveyard.ref}
              icon={Skull}
              label={graveyard.zoneLabel}
              count={graveyard.count}
              playableCount={graveyard.playableCount}
              castableCount={graveyard.castableCount}
              targetCount={graveyardTargetCount}
              topCard={graveyard.topCard}
              arrowAnchorPlayerId={playerId}
              arrowAnchorZone={graveyard.arrowAnchorZone}
              pileProps={graveyard.pileProps}
              onPointerDown={graveyard.onPointerDown}
              upright={fit?.rowUpright}
            />
            {graveyard.popup}
          </div>
          <div className="min-w-0">
            <LargeZoneBox
              ref={exile.ref}
              icon={Sparkles}
              label={exile.zoneLabel}
              count={exile.count}
              playableCount={exile.playableCount}
              castableCount={exile.castableCount}
              targetCount={exileTargetCount}
              topCard={exile.topCard}
              arrowAnchorPlayerId={playerId}
              arrowAnchorZone={exile.arrowAnchorZone}
              pileProps={exile.pileProps}
              onPointerDown={exile.onPointerDown}
              upright={fit?.rowUpright}
            />
            {exile.popup}
          </div>
        </div>
      </div>
    </>
  );
}
