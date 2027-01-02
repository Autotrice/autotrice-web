import { memo, useId, useMemo, useRef, type CSSProperties, type ReactNode } from 'react';
import { useForkRef } from '@mui/material/utils';
import { useTranslation } from 'react-i18next';
import { ZoneName } from '@autotrice/sockatrice';
import { games } from '@autotrice/data';
import { useAppSelector } from '@app/store';
import { useGameId } from '../../ui/GameIdContext';
import { useAnimationPreference, usePreference, useSnapGridVisible } from '@app/hooks';

import ContextMenu from '../../context-menus/ContextMenu/ContextMenu';
import { PlaymatArt, usePlayerPlaymat } from '../../PlayerPlaymat';
import {
  useBattlefieldSeatContext,
  useSeatMenusContext,
  useSeatZonesContext,
} from '../../ui/PlayerBoard/PlayerSeatContext';
import { tokenArtProps } from '../../ui/PlayerBoard/useSeatCardMetadata';
import type { BattlefieldCardViewModel } from '../../ui/PlayerBoard/playerBoard.types';
import { useSeatCardFocus } from '../../ui/PlayerBoard/useSeatCardFocus';
import { cardLabel } from '../../ui/SeatCard/cardLabel';
import { GAME_FOCUS_RING } from '../../ui/focusRing';
import { CARD_CORNER_RADIUS, CARD_HEIGHT, CARD_WIDTH } from '../../ui/SeatCard/cardSize';
import { faceBasePT, shownFaceName } from '../../context-menus/CardContextMenu/castFaces';
import Card from '../../ui/SeatCard/SeatCard';
import {
  landManaIndicatorsEqual,
  type LandManaIndicator,
} from '../../ui/SeatCard/manaIndicators';
import { resolveBattlefieldManaMap } from '../../ui/SeatCard/legacyManaFallback';
import { resolveSagaBadge, sagaBadgesEqual, type SagaBadgeState } from '../../ui/SeatCard/sagaRules';
import { SEAT_DROP_PRIORITY, seatDragOwner } from '../../../hooks/seatDropPlan';
import { dragCastsToStack } from '../../ui/SharedStack/castToStack';
import { useCombatHints } from '../../../hooks/useCombatHints';
import { hintPT } from '../../../hooks/combatHints';
import { isCreatureCard } from '../../ui/SeatCard/cardTypes';
import { serverManaIndicator, serverManaIsAuthoritative } from '../../ui/SeatCard/serverMana';
import { useHorizontalWheelScroll } from '../../../hooks/useHorizontalWheelScroll';
import { SeatDropPreview, useActiveSeatDrag, useSeatDropZone } from '../../ui/SeatDragContext';
import { usePublishBattlefieldGeometry } from '../../ui/BattlefieldGeometryContext';
import { useValueFlash } from '../../ui/ValueFlash/useValueFlash';
import ZoneBackground from '../../ui/ZoneBackground/ZoneBackground';
import ValueFlashOverlay from '../../ui/ValueFlash/ValueFlashOverlay';
import { useJustRewound } from '../../ui/ReplayRewindContext';
import {
  BATTLEFIELD_ROWS,
  computeCellWidths,
  rowTopY,
  slotOriginPx,
  snapPxToSlot,
  type BattlefieldLayoutOpts,
} from './battlefieldLayout';
import { boardCardKey, isOwnBoardCard } from '../../../utils/boardCardKey';
import { pxToFree } from './freeformLayout';
import { useBattlefieldLayout } from './useBattlefieldLayout';
import { cardMetaFor } from './tokenScriptMeta';
import { attachmentLinks } from './attachmentLinks';
import TuckedExile from './TuckedExile';
import { useFreeformFlagSync, usePlayerFreeform } from './useFreeformFlag';
import { useHighlightedAbilitySource } from '../../ui/abilitySourceHighlight';
import { useAutoTapPreview } from '../../ui/autoTapPreviewHighlight';
import {
  ABILITY_SOURCE_RING,
  ATTACH_SOURCE_RING,
  DOESNT_UNTAP_RING,
  SELECTED_DOESNT_UNTAP_RING,
  SELECTED_RING,
} from '../../ui/seatColors/seatColors';

const NO_TUCKED: ReadonlyMap<number, never[]> = new Map();

function isAttached(c: BattlefieldCardViewModel): boolean {
  return c.attachTargetCardId != null && c.attachTargetCardId >= 0;
}

/**
 * Isolates the board's context-menu item list from `BattlefieldContent`: menu items rebuild on
 * hand/mana/dialog changes, whereas the battlefield grid and its cards only care about board state.
 */
function BattlefieldContextMenu({
  label,
  wrapperClassName,
  wrapperStyle,
  children,
}: {
  label: string;
  wrapperClassName?: string;
  wrapperStyle?: CSSProperties;
  children: ReactNode;
}) {
  const { isSelf } = useSeatZonesContext();
  const { battlefieldMenuItems, opponentBattlefieldMenuItems } = useSeatMenusContext();
  return (
    <ContextMenu
      items={isSelf ? battlefieldMenuItems : opponentBattlefieldMenuItems}
      label={label}
      wrapperClassName={wrapperClassName}
      wrapperStyle={wrapperStyle}
    >
      {children}
    </ContextMenu>
  );
}

/**
 * Non-interactive overlay: dashed outline at every snap slot + the divider
 * marking the lands row. Grid is measured by the parent so slot outlines
 * line up exactly with cards rendered in the same layer.
 *
 * When `mirrored`, the vertical layout is flipped so top-row players (as
 * seen from the viewer sitting at the bottom) render "facing" the viewer:
 * their state row 0 sits at the visual bottom, their lands row (max row)
 * sits at the visual top near their hand.
 */
function BattlefieldSlotOverlay({
  cellWidths,
  colsByRow,
  layout,
  mirrored,
  highlightedSlot,
}: {
  cellWidths: ReturnType<typeof computeCellWidths>;
  /** Per-row column count (inclusive) to render outlines for. Rows with
   *  fewer occupied columns still fill up to the min-cols count so an
   *  empty battlefield shows a dashed grid of drop targets. */
  colsByRow: readonly number[];
  layout: BattlefieldLayoutOpts;
  mirrored: boolean;
  /** Slot the current drag would snap to on this battlefield (display
   *  coord — post-mirror). When set, that specific cell paints an
   *  accent-tinted background as a drop-preview cue. `null` = no drop
   *  landing here right now (either no active drag, or the drag is
   *  aimed at a different zone / player's board). */
  highlightedSlot?: { row: number; col: number } | null;
}) {
  // Global toggle from the header — off by default (matches the "no
  // noisy grid" default) but the user can flip it on to see snap slots
  // when eyeballing layout.
  const showBorders = useSnapGridVisible();
  const rows = layout.rows ?? BATTLEFIELD_ROWS;
  const slots: { row: number; col: number }[] = [];
  for (let row = 0; row < rows; row++) {
    const cols = colsByRow[row];
    for (let col = 0; col < cols; col++) {
      slots.push({ row, col });
    }
  }
  return (
    <div className="absolute inset-0 pointer-events-none">
      {slots.map((slot) => {
        // Matches Cockatrice desktop's default (invertVerticalCoordinate
        // stays false). Wire y=0 (CREATURES per `oracleimporter.cpp` +
        // `tableRowToGridY`) renders at container top for the owner
        // (facing the opponent), y=2 (LANDS) at container bottom near
        // the owner's hand. Opponent boards flip via `mirrored` so
        // their creatures still face our creatures at center and their
        // lands sit near their own hand at the top of the screen.
        const displayRow = mirrored ? rows - 1 - slot.row : slot.row;
        const { x, y } = slotOriginPx(
          { row: displayRow, col: slot.col, subSlot: 0 },
          cellWidths,
          layout,
        );
        // Highlight comparison happens in DISPLAY coord (both slot.row
        // pre-mirror and highlightedSlot.row post-mirror sit in display
        // space here, since we render at displayRow above).
        const isHighlighted =
          highlightedSlot != null &&
          highlightedSlot.row === displayRow &&
          highlightedSlot.col === slot.col;
        return (
          <div
            key={`${slot.row}-${slot.col}`}
            data-drop-preview={isHighlighted || undefined}
            // Dashed border toggled by the header "Snap grid" button
            // (useSnapGridVisible). Off by default; on = dashed outline
            // at every snap position so the user can eyeball layout.
            // Highlighted slot always shows — accent background so the
            // user sees where their dragged card will land.
            className={[
              'absolute',
              showBorders && !isHighlighted && 'border border-dashed border-border-strong/40',
              isHighlighted && 'bg-accent/25 ring-2 ring-accent/60 ring-inset',
            ].filter(Boolean).join(' ')}
            style={{
              width: `${layout.cardWidthPx}px`,
              height: `${layout.cardHeightPx}px`,
              left: `${x}px`,
              top: `${y}px`,
              borderRadius: CARD_CORNER_RADIUS,
            }}
          />
        );
      })}
    </div>
  );
}

const BattlefieldContent = memo(function BattlefieldContent() {
  const { t } = useTranslation();
  const hintOf = useCombatHints();
  const {
    attachExtraSourceIds,
    attachPending,
    attachPicking,
    battlefieldDisplayList,
    cardMetaByName,
    handOnTop,
    isDragging,
    isSelf,
    landManaContext,
    lifeControl,
    menuOwnerId,
    name,
    onCardDoubleClick,
    openSeatCardMenu,
    playerId,
    resolveFaceImageUri,
    tokenArtFor,
    seatId,
    selection,
    startSeatCardDrag,
    tokenMetaByName,
  } = useBattlefieldSeatContext();
  const keysHintId = useId();
  const gameId = useGameId();
  // The marker is automation information: show it only in games with card effects automated.
  const automateCardEffects = useAppSelector((state) =>
    gameId != null ? games.Selectors.getGame(state, gameId)?.info.automateCardEffects ?? false : false,
  );
  // Exiled cards held by a permanent of this board (from any player's exile), drawn tucked under it.
  const tuckedByHost = useAppSelector((state) =>
    gameId != null ? games.Selectors.getTuckedExiledByHost(state, gameId, playerId) : NO_TUCKED,
  );
  const playmat = usePlayerPlaymat(playerId, isSelf);
  const abilitySourceCardId = useHighlightedAbilitySource(playerId);
  const autoTapPreview = useAutoTapPreview(playerId);
  const justRewound = useJustRewound();
  const tapAnimation = useAnimationPreference('tapAnimation') && !justRewound;
  // FREEFORM: the owner's announced flag, so every viewer draws the same arrangement.
  const freeform = usePlayerFreeform(playerId);
  useFreeformFlagSync(isSelf);
  const playToStack = usePreference('playToStack');
  const activeSeatDrag = useActiveSeatDrag();
  // A known non-land hand drag over its owner's own battlefield casts to the stack: no landing slot, a Cast badge.
  const castsToStack = activeSeatDrag != null && seatDragOwner(activeSeatDrag) === seatId
    && dragCastsToStack(activeSeatDrag, playToStack);
  const damageFlash = useValueFlash(lifeControl?.value, useAnimationPreference('battlefieldFlash'), { only: 'loss' });

  const {
    battlefieldLayout,
    BATTLEFIELD_ROW_PADDING_PX,
    scrollContainerRef,
    battlefieldRef,
    cellWidths,
    colsByRow,
    colsByWireRow,
    contentW,
    contentH,
    freeformArea,
    gridRows,
    gridCols,
    battlefieldPositions,
  } = useBattlefieldLayout({ cards: battlefieldDisplayList, playerId, mirrored: handOnTop, freeform });
  usePublishBattlefieldGeometry(seatId, {
    rows: gridRows,
    cols: gridCols,
    colsByWireRow,
  });

  const battlefieldDropRef = useSeatDropZone(`seat-${seatId}-battlefield`, {
    seatPlayerId: seatId,
    acceptsOtherSeats: true,
    priority: SEAT_DROP_PRIORITY.battlefield,
    resolve: ({ pointer, cardOrigin }) => {
      const content = battlefieldRef.current;
      if (!content) {
        return null;
      }
      const rect = content.getBoundingClientRect();
      // The slot under the pointer, as on desktop (TableZone::closestGridPoint): going by the dragged card's corner,
      // a card grabbed near its right or bottom edge missed the card it was dropped on (Autotrice/autotrice#4907).
      const snap = snapPxToSlot(pointer.x - rect.left, pointer.y - rect.top, cellWidths, battlefieldLayout);
      return {
        zone: 'battlefield',
        playerId: seatId,
        slot: { row: handOnTop ? BATTLEFIELD_ROWS - 1 - snap.row : snap.row, col: snap.col },
        grid: { rows: gridRows, cols: gridCols },
        // FREEFORM: where the card lands; the grid slot above still goes to the server for grid viewers.
        ...(freeform && { free: pxToFree({ x: cardOrigin.x - rect.left, y: cardOrigin.y - rect.top }, freeformArea) }),
      };
    },
  });
  const battlefieldScrollRef = useForkRef(scrollContainerRef, battlefieldDropRef);

  const basePTFor = (c: BattlefieldCardViewModel) => {
    const tokenArt = tokenArtFor(c);
    if (tokenArt) {
      return tokenArt.basePT; // a name lookup could read another token's P/T
    }
    const tok = c.scryfallId ? tokenMetaByName?.get(c.scryfallId) : undefined;
    if (tok?.power != null && tok.toughness != null) {
      return `${tok.power}/${tok.toughness}`;
    }
    const meta = cardMetaFor(c, cardMetaByName);
    return faceBasePT(meta, !c.faceDown ? c.activeFace : undefined);
  };
  const shownPT = (c: BattlefieldCardViewModel) => c.pt || (c.faceDown ? undefined : basePTFor(c));
  const lines = useMemo(() => {
    const unattachedByKey = new Map<string, BattlefieldCardViewModel>();
    for (const p of battlefieldDisplayList) {
      if (!isAttached(p)) {
        const key = boardCardKey(p, playerId);
        if (!unattachedByKey.has(key)) {
          unattachedByKey.set(key, p);
        }
      }
    }
    const byRow: BattlefieldCardViewModel[][] = Array.from({ length: BATTLEFIELD_ROWS }, () => []);
    for (const c of battlefieldDisplayList) {
      const parent = isAttached(c) && c.attachTargetPlayerId === playerId
        ? unattachedByKey.get(String(c.attachTargetCardId))
        : undefined;
      const wireRow = (parent ?? c).slot.row;
      byRow[handOnTop ? BATTLEFIELD_ROWS - 1 - wireRow : wireRow]?.push(c);
    }
    const x = (c: BattlefieldCardViewModel) => battlefieldPositions.get(boardCardKey(c, playerId))?.x ?? 0;
    return byRow.map((row) => row.sort((a, b) => x(a) - x(b)).map((c) => boardCardKey(c, playerId)));
  }, [battlefieldDisplayList, playerId, handOnTop, battlefieldPositions]);
  // Hover-preview attachment names: the permanents fanned under each card and the host of an attached one.
  const attachmentLinksById = useMemo(
    () => attachmentLinks(battlefieldDisplayList, playerId),
    [battlefieldDisplayList, playerId],
  );
  const serializedCellWidths = useMemo(
    () => JSON.stringify(Array.from(cellWidths.entries())),
    [cellWidths],
  );
  const prevManaIndicatorsRef = useRef<Map<string, LandManaIndicator | null>>(new Map());
  const manaIndicatorByCardKey = useMemo(() => {
    const prev = prevManaIndicatorsRef.current;
    const raw = resolveBattlefieldManaMap(
      battlefieldDisplayList.filter((c) => !serverManaIsAuthoritative(c)),
      landManaContext,
      (c) => boardCardKey(c, playerId),
      (c) => cardMetaFor(c, cardMetaByName),
    );
    for (const c of battlefieldDisplayList) {
      if (serverManaIsAuthoritative(c)) {
        raw.set(boardCardKey(c, playerId), serverManaIndicator(c.serverMana));
      }
    }
    const next = new Map<string, LandManaIndicator | null>();
    for (const [key, value] of raw) {
      const prior = prev.get(key);
      next.set(key, prior !== undefined && landManaIndicatorsEqual(prior, value) ? prior : value);
    }
    prevManaIndicatorsRef.current = next;
    return next;
  }, [battlefieldDisplayList, landManaContext, playerId, cardMetaByName]);
  const prevSagaBadgesRef = useRef<Map<string, SagaBadgeState | null>>(new Map());
  const sagaBadgeByCardKey = useMemo(() => {
    const prev = prevSagaBadgesRef.current;
    const next = new Map<string, SagaBadgeState | null>();
    for (const c of battlefieldDisplayList) {
      const key = boardCardKey(c, playerId);
      const value = resolveSagaBadge({ ...c, name: shownFaceName(c) }, cardMetaFor(c, cardMetaByName));
      const prior = prev.get(key);
      next.set(key, prior !== undefined && sagaBadgesEqual(prior, value) ? prior : value);
    }
    prevSagaBadgesRef.current = next;
    return next;
  }, [battlefieldDisplayList, playerId, cardMetaByName]);
  // A token the server made from a script has art only when a printing
  // matches its characteristics; otherwise it is drawn as a generated
  // token. Everything else resolves by provider id, then by name.
  const battlefieldArt = (c: BattlefieldCardViewModel) => {
    const tokenArt = tokenArtFor(c);
    if (tokenArt) {
      return tokenArtProps(tokenArt);
    }
    return {
      scryfallId: c.scryfallId || cardMetaFor(c, cardMetaByName)?.scryfallId,
      imageUri: resolveFaceImageUri(shownFaceName(c)),
    };
  };
  const { cardProps } = useSeatCardFocus('battlefield', {
    cards: battlefieldDisplayList,
    orientation: 'horizontal',
    lines,
    ownerOf: (c) => c.ownerPlayerId ?? playerId,
    labelOf: (c) => cardLabel(t, {
      name: shownFaceName(c),
      id: c.id,
      faceDown: c.faceDown,
      tapped: c.tapped,
      doesntUntap: c.doesntUntap,
      phasedOut: c.phasedOut,
      attached: isAttached(c),
      pt: shownPT(c),
      damage: c.damage,
      counters: c.counters,
      annotation: c.annotation,
    }),
    previewOf: (c) => (c.faceDown
      ? null
      : {
        name: c.name,
        ...battlefieldArt(c),
        ...(c.foil ? { foil: c.foil } : {}),
        pt: shownPT(c),
        annotation: c.annotation,
        counters: c.counters,
      }),
  });
  useHorizontalWheelScroll(scrollContainerRef);

  return (
    <>
      {playmat ? <PlaymatArt art={playmat} testId="player-playmat" /> : <ZoneBackground zone="table" />}
      <ValueFlashOverlay flash={damageFlash} kind="damage" />
      {/* Lands divider — spans the full width of the play area,
        ignoring the padding around the scrollable battlefield content
        so it reads as a continuous horizontal line across the box.
        Sits in the gap ABOVE the lands row (visual bottom for self,
        visual top for mirrored opponent boards). */}
      {BATTLEFIELD_ROWS >= 2 &&
      (() => {
        // The lands row is the visual row nearest the OWNER's hand.
        // Webatrice's wire y semantics (see playCard.ts) put creatures
        // at wireY=0 and lands at wireY=2, so:
        //   • self (handOnTop=false): lands render at bottom (row 2)
        //   • opponent (handOnTop=true, mirrored): lands render at top
        //     (visual row 0, since mirroring flips wireY=2 → row 0)
        // Draw the divider in the row-gap ABOVE (self) or BELOW
        // (opponent) the lands row.
        const dividerAboveRow = handOnTop ? 1 : 2;
        const dividerY =
          rowTopY(dividerAboveRow, battlefieldLayout) -
          BATTLEFIELD_ROW_PADDING_PX / 2;
        return (
          <div
            className="absolute left-0 right-0 border-t border-border-strong/60 pointer-events-none"
            style={{ top: `${dividerY}px` }}
          />
        );
      })()}
      <div
        ref={battlefieldScrollRef}
        data-battlefield-owner={String(playerId)}
        role="listbox"
        aria-multiselectable
        aria-label={t('PlayerBoard.battlefield', { name, count: battlefieldDisplayList.length })}
        aria-describedby={keysHintId}
        data-battlefield-mirrored={handOnTop ? 'true' : 'false'}
        // Cockatrice-style layout: the outer scroll container has no
        // padding. Left/right/top margins are already baked into the
        // content div's card + slot positions via BATTLEFIELD_MARGIN_*
        // constants in the layout helpers, so adding container padding
        // would double up the inset and shrink the visible column
        // count for no visual gain.
        // Not a tab stop: Firefox would otherwise put the scroller in the
        // tab order, where Tab is the board's Next Phase and focus could
        // never leave. A click still focuses it, so "click the table,
        // press Tab" keeps desktop's binding.
        tabIndex={-1}
        className="absolute inset-0 overflow-auto box-border"
      >
        <div
          ref={battlefieldRef}
          data-battlefield-content
          // Cross-battlefield snap reads this to reconstruct per-column
          // widths when a card is dragged over another player's board.
          // JSON.stringify on a Map returns [], so materialize entries
          // first. Cheap even for a few hundred cards.
          data-cell-widths={serializedCellWidths}
          className="relative"
          // Absolute-positioned children (cards + slot outlines) sit at
          // pixel coordinates computed from cellWidths + rowTopY. The
          // content div's own size is set to the sum of per-column
          // widths + margins (Cockatrice-style): if the natural size is
          // smaller than the container, empty space appears on the right
          // (no more spread-to-fit); if larger, the container scrolls.
          // `zIndex: 0` forces a stacking context so card z-indexes
          // (`y*100 + x`, easily in the tens of thousands) are confined
          // to this scope rather than leaking into the parent stacking
          // context and outranking the hand wrapper's z-30. Without
          // this, hovered hand cards slid up into the play area but
          // painted BEHIND battlefield cards.
          style={{
            width: `${contentW}px`,
            height: `${contentH}px`,
            zIndex: 0,
          }}
        >
          {!freeform && (
            <SeatDropPreview dropId={`seat-${seatId}-battlefield`}>
              {(target) => castsToStack ? (
                target?.zone === 'battlefield' && (
                  <div
                    data-testid="cast-to-stack-badge"
                    className={
                      'pointer-events-none absolute left-1/2 top-3 z-30 -translate-x-1/2 rounded-full bg-accent '
                      + 'px-3 py-1 text-[12px] font-semibold text-bg-base shadow-lg'
                    }
                  >
                    {t('SharedStack.castToStack')}
                  </div>
                )
              ) : (
                <BattlefieldSlotOverlay
                  cellWidths={cellWidths}
                  colsByRow={colsByRow}
                  layout={battlefieldLayout}
                  mirrored={handOnTop}
                  highlightedSlot={
                    target?.zone === 'battlefield'
                      ? {
                        row: handOnTop ? BATTLEFIELD_ROWS - 1 - target.slot.row : target.slot.row,
                        col: target.slot.col,
                      }
                      : null
                  }
                />
              )}
            </SeatDropPreview>
          )}
          {battlefieldDisplayList.map((c) => {
            const cardKey = boardCardKey(c, playerId);
            // Position resolved from the shared `battlefieldPositions`
            // map above: parents get shifted to accommodate children,
            // attached children fan diagonally under their parent, and
            // free cards fall back to slotOriginPx. See the
            // battlefieldPositions builder for the full algorithm.
            const origin = battlefieldPositions.get(cardKey) ?? {
              x: 0,
              y: 0,
            };
            const dragging = isDragging(cardKey, 'battlefield');
            const hint = hintOf(
              {
                ...c,
                id: Number(c.id),
                pt: c.faceDown ? c.pt : hintPT(c.pt, {
                  creature: isCreatureCard({ name: shownFaceName(c), faceDown: c.faceDown }, cardMetaFor(c, cardMetaByName)),
                  pt: basePTFor(c),
                }),
                summoningSick: automateCardEffects && c.summoningSick,
              },
              c.ownerPlayerId ?? playerId,
            );
            const selected =
            selection?.zone === 'battlefield' && selection.ids.has(cardKey);
            // Attach source ring — green while pending so the user
            // can see which cards they're about to attach. Primary
            // source drives the pending arrow anchor; extras (from a
            // multi-selection attach) get the ring too.
            const cardIdNum = Number(c.id);
            const isAbilitySource =
              abilitySourceCardId != null
              && (c.ownerPlayerId ?? playerId) === playerId
              && cardIdNum === abilitySourceCardId;
            const autoTapEntry = autoTapPreview != null && isOwnBoardCard(c, playerId)
              ? (autoTapPreview.get(cardIdNum) ?? null)
              : null;
            const isAttachSource =
            attachPending != null &&
            isOwnBoardCard(c, playerId) &&
            (cardIdNum === attachPending.sourceCardId ||
              attachExtraSourceIds.includes(cardIdNum));
            const links = attachmentLinksById.get(cardKey);
            // Keyed by the id of this player's own card; another player's card attached here can have the same id.
            const tucks = isOwnBoardCard(c, playerId) ? tuckedByHost.get(cardIdNum) : undefined;
            return (
              <div
                key={cardKey}
                {...cardProps(c)}
                data-card
                data-zone="battlefield"
                data-card-id={c.id}
                data-slot-col={c.slot.col}
                data-selected={selected || undefined}
                data-combat-hint={hint ? (hint.dim ? 'dim' : 'legal') : undefined}
                data-board-pick={hint?.badge != null ? hint.badge : undefined}
                title={hint?.reason}
                // Arrow interaction: the useGameArrowInteractions hook
                // hit-tests via `data-card-owner` + `data-card-zone`
                // during right-click-drag, and the GameArrowOverlay
                // resolves committed arrow endpoints against the same
                // attributes. Zone value is the Cockatrice wire name
                // (`ZoneName.TABLE`) so the DOM lookup matches the
                // server's start/target_zone strings.
                data-card-owner={c.ownerPlayerId ?? playerId}
                data-ability-source={isAbilitySource || undefined}
                data-auto-tap-preview={autoTapEntry ? (autoTapEntry.lifeLoss > 0 ? 'pain' : 'tap') : undefined}
                data-card-zone={ZoneName.TABLE}
                // Hover uses an arbitrary z far above the position-
                // derived base so a mid-battlefield hover always pops
                // to the top regardless of Y stacking.
                className={`absolute hover:z-[10000] focus-visible:z-[10000] ${GAME_FOCUS_RING}${
                  autoTapEntry != null
                    ? (autoTapEntry.lifeLoss > 0 ? ' ring-2 ring-amber-400/90' : ' ring-2 ring-accent/80')
                    : ''
                }`}
                onPointerDown={(e) =>
                // Pass the FULL BattlefieldCard object (not a
                // stripped `{id, name, scryfallId}` projection):
                // the drag ghost casts `drag.cards` back to
                // BattlefieldCard to render annotation / PT /
                // counters / faceDown / tapped rotation. Since
                // BattlefieldCard extends HandCard structurally,
                // this widens cleanly at the call site.
                  startSeatCardDrag(e, c, 'battlefield', battlefieldDisplayList)
                }
                onContextMenu={
                  c
                    ? (e) => {
                      e.preventDefault();
                      // Stop the event from bubbling up to the
                      // battlefield's ContextMenu wrapper — otherwise
                      // right-clicking a card opens both the card menu
                      // AND the player menu at the same position.
                      // Also opens for opponent cards; the menu render
                      // below branches on isSelf between the full owner
                      // menu and Cockatrice's minimal opponent menu
                      // (Draw arrow / Clone / Select / Reduce life by
                      // power / View related cards — card_menu.cpp:183).
                      e.stopPropagation();
                      openSeatCardMenu({
                        kind: 'battlefield',
                        playerId: menuOwnerId,
                        cardId: cardKey,
                        x: e.clientX,
                        y: e.clientY,
                      });
                    }
                    : undefined
                }
                onDoubleClick={(e) => onCardDoubleClick('battlefield', c, e)}
                style={{
                  width: CARD_WIDTH,
                  height: CARD_HEIGHT,
                  left: `${origin.x}px`,
                  top: `${origin.y}px`,
                  // Position-derived stacking: higher-Y cards render on
                  // top. This is what makes attached parents (y = base+15)
                  // sit visually ABOVE their children (y = base+5) — the
                  // parent's full art shows, children peek out from the
                  // fan. Ports Cockatrice's `ZValues::tableCardZValue`
                  // formula from z_values.h:72-75; without it, DOM order
                  // decides and children played after the parent stomp on
                  // top of it.
                  zIndex: Math.round(origin.y * 100) + Math.round(origin.x),
                  touchAction: isSelf ? 'none' : undefined,
                  cursor: attachPicking
                    ? 'crosshair'
                    : isSelf
                      ? 'grab'
                      : 'default',
                  opacity: dragging ? 0 : hint?.dim || c.phasedOut ? 0.4 : 1,
                  outline: hint?.outline ? '2px solid rgb(248 113 113 / 0.8)' : undefined,
                  outlineOffset: hint?.outline ? 1 : undefined,
                  // Ring priority (outer overrides inner visually):
                  //   • attach source → green (Cockatrice's arrow color)
                  //   • marquee-selected → blue
                  //   • doesntUntap → amber
                  // (the seat tokens; see seatColors)
                  // When multiple apply they layer, but attach-source
                  // takes visual precedence since it's the ephemeral
                  // "you're mid-flow" cue.
                  boxShadow: isAbilitySource
                    ? ABILITY_SOURCE_RING
                    : isAttachSource
                      ? ATTACH_SOURCE_RING
                      : selected
                        ? c.doesntUntap
                          ? SELECTED_DOESNT_UNTAP_RING
                          : SELECTED_RING
                        : c.doesntUntap
                          ? DOESNT_UNTAP_RING
                          : undefined,
                  borderRadius: CARD_CORNER_RADIUS,
                  // Tapped cards rotate 90° clockwise in place.
                  // transform-origin: center keeps the pivot at the
                  // card's midpoint so it doesn't drift off its slot.
                  transform: c.tapped ? 'rotate(90deg)' : undefined,
                  transformOrigin: 'center',
                  transition: tapAnimation ? 'transform 150ms ease-out' : undefined,
                }}
              >
                <Card
                  name={shownFaceName(c)}
                  {...battlefieldArt(c)}
                  id={c.id}
                  faceDown={c.faceDown}
                  foil={c.foil}
                  // Prefer the server's `pt` (initial value from
                  // `playCard` or an `AttrPT` change); fall back to
                  // the prefetched base P/T from the Scryfall
                  // lookup cache so untouched creatures still
                  // show their printed stats. Face-down cards keep
                  // whatever PT the server has recorded so a manifested
                  // creature's stats stay readable (Cockatrice does
                  // the same).
                  pt={shownPT(c)}
                  basePT={basePTFor(c)}
                  annotation={c.annotation}
                  originalOwnerName={c.originalOwnerName}
                  damage={c.damage}
                  counters={c.counters}
                  eotBuffs={c.eotBuffs}
                  grantedKeywords={c.grantedKeywords}
                  goadedBy={c.goadedBy}
                  mustAttack={c.mustAttack}
                  cardText={cardMetaFor(c, cardMetaByName)?.text}
                  copyOf={c.copyOf}
                  destroyOnZoneChange={c.destroyOnZoneChange}
                  chosen={c.chosen}
                  summoningSick={automateCardEffects && c.summoningSick}
                  suspected={c.suspected}
                  exerted={c.exerted}
                  prepared={c.prepared}
                  unlockedDoors={c.unlockedDoors}
                  phasedOut={c.phasedOut}

                  landMana={manaIndicatorByCardKey.get(cardKey) ?? null}
                  saga={sagaBadgeByCardKey.get(cardKey) ?? null}
                  attachedNames={links?.attachedNames}
                  attachedToName={links?.attachedToName}
                />
                {tucks && (
                  <TuckedExile
                    tucks={tucks}
                    hostName={shownFaceName(c) || t('SeatCard.faceDown', { id: `#${cardIdNum}` })}
                  />
                )}
                {hint?.badge != null && (
                  <span
                    data-testid="board-pick-badge"
                    aria-hidden="true"
                    // On the card's left edge, mid-height: the strip a card under a stacked cell still shows (24px
                    // across), clear of the name at the top and the P/T and counters at the bottom.
                    className={'pointer-events-none absolute left-0 top-1/2 z-10 flex h-5 min-w-5 -translate-y-1/2 '
                      + 'items-center justify-center rounded-full bg-accent text-xs font-bold tabular-nums text-on-accent shadow'}
                  >
                    {hint.badge}
                  </span>
                )}
                {autoTapEntry != null && (Boolean(autoTapEntry.produced) || autoTapEntry.lifeLoss > 0) && (
                  <span
                    data-testid={`auto-tap-badge-${cardIdNum}`}
                    aria-hidden="true"
                    className={
                      'pointer-events-none absolute right-1 top-1 z-20 flex items-center gap-1 rounded px-1.5 py-0.5 '
                      + `text-[10px] font-bold shadow ${
                        autoTapEntry.lifeLoss > 0
                          ? 'border border-amber-400/80 bg-amber-950/90 text-amber-200'
                          : 'border border-accent/70 bg-bg-surface/95 text-accent-bright'
                      }`
                    }
                  >
                    {autoTapEntry.produced && <span>{autoTapEntry.produced}</span>}
                    {autoTapEntry.lifeLoss > 0 && (
                      <span>{t('PlayerBoard.autoTapLifeLoss', { amount: autoTapEntry.lifeLoss })}</span>
                    )}
                  </span>
                )}
              </div>
            );
          })}
        </div>
        <span id={keysHintId} hidden>{t('PlayerBoard.cardKeys')}</span>
      </div>
    </>
  );
});

export default memo(function Battlefield() {
  const { t } = useTranslation();
  const { name, seatGrid } = useBattlefieldSeatContext();
  return (
    <BattlefieldContextMenu
      label={t('PlayerBoard.playerMenu', { name })}
      wrapperClassName="min-h-0 relative isolate"
      wrapperStyle={seatGrid.battlefield}
    >
      <BattlefieldContent />
    </BattlefieldContextMenu>
  );
});
