import { memo, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useArtPacks, usePreference } from '@app/hooks';
import { ScryfallImageSize } from '@autotrice/data';
import { CardImage, FoilLayer } from '@app/components';
import type { FoilFinish } from '@app/types';
import { cardImageUrlByIdOrExactName, cleanScryfallName } from '@app/services';
import { CARD_BACK_URL, CARD_CORNER_RADIUS, CARD_HEIGHT, CARD_WIDTH } from './cardSize';
import { anchorOf, useCardPreviewActions, type PreviewCard } from '../CardPreviewContext';
import { onTouchTap } from '../../../hooks/touchGesture';
import { counterLetter } from './cardLabel';
import { counterColorForId } from './counterColors';
import { counterRender, normalizeCounterType } from './counterRegistry';
import { CounterOverflow, CounterToken } from './CounterToken';
import {
  AbilityChip, ChosenPill, CopyOfChip, EotBuffPill, ExertedBadge, GoadedPill, GrantedKeywordChips, MustAttackBadge,
  PhasedOutBadge, PreparedBadge, SummoningSickMarker, SuspectedBadge, TokenBadge, UnlockedDoorsPill,
} from './CardBadges';
import { CornerCounter } from './CornerCounter';
import { setHoveredAbilitySource, type AbilitySourceRef } from '../abilitySourceHighlight';
import { isLethalDamage } from './damage';
import { LandManaCircle } from './ManaIndicator';
import type { LandManaIndicator } from './manaIndicators';
import { SagaChapterBadge } from './SagaChapterBadge';
import type { SagaBadgeState } from './sagaRules';
import { dropNativeKeywords } from './keywordText';

const CARD_INFO_FONT_SIZE = 'var(--card-info-font-size, 0.7rem)';

interface Props {
  name: string;
  scryfallId?: string;
  /** Power/toughness pill rendered in the bottom-right — e.g. `"2/2"`
   *  for creatures/vehicles, or a modified value like `"3/4"` when
   *  Cockatrice's `AttrPT` has been applied. Undefined / empty
   *  suppresses the pill (non-creature cards). */
  pt?: string;
  /** Printed base PT from the card face (Scryfall lookup). Used to
   *  color-code the pill: white when `pt` matches the base, dark
   *  orange when it differs (or when the card is face-down). Matches
   *  Cockatrice's `CardItem::paint` behavior for modified P/T. */
  basePT?: string;
  /** Free-form player-set annotation (Cockatrice's `AttrAnnotation`)
   *  rendered as a centered pill over the card art. Also used by
   *  Clone to label a copy as `"token"`. Undefined / empty
   *  suppresses the pill. */
  annotation?: string;
  /** Original owner's name when this card is controlled by a different
   *  player. Tracked expressly in Datatrice independent of `annotation`
   *  so it survives zone moves (including onto the stack) and annotation clears. */
  originalOwnerName?: string;
  /** Numeric card id (server-assigned). When rendered face-down, the
   *  name pill shows `"# {id}"` in place of the card name — matches
   *  Cockatrice's `AbstractCardItem::paintPicture` behavior for
   *  morphed / manifested cards. */
  id?: string;
  /** Face-down cards render the MTG card back in place of the art,
   *  and swap the name pill for a `"# {id}"` label. PT + annotation
   *  pills still render (Cockatrice keeps them visible) so a
   *  manifested creature's P/T remains readable. */
  faceDown?: boolean;
  /** DECK-FOIL: the card's foil finish (webatrice#287), drawn over the art; never shown face down. */
  foil?: FoilFinish;
  /** `counterType` names a counter ("shield", "stun"); empty means an unnamed colour counter. */
  counters?: readonly { id: number; value: number; counterType?: string }[];
  /** Server `eot_buffs`: active until-end-of-turn buffs such as "+2/+2, Trample". */
  eotBuffs?: string;
  /** Server `granted_keywords`: keywords granted by continuous statics, e.g. ["Flying", "Trample"]. */
  grantedKeywords?: readonly string[];
  /** Server `goaded_by`: players goading the permanent (#4306); shows a "goaded (by X)" pill. */
  goadedBy?: readonly string[];
  /** Server `must_attack`: the permanent must attack if able; shows the "must attack" badge. */
  mustAttack?: boolean;
  /** The card's own rules text (Scryfall / token script); a granted keyword the card already prints is not shown. */
  cardText?: string;
  /** Server `copy_of`: name of the card this permanent is a copy of; shown as a "Copy of X" chip. */
  copyOf?: string;
  /** Server `destroy_on_zone_change`: the permanent is a token (including a token copy of a card); shows the "Token" badge. */
  destroyOnZoneChange?: boolean;
  /** Server `chosen`: the type and/or colour chosen for this permanent by a ChooseType/ChooseColor effect, e.g. "Elf, Red". */
  chosen?: string;
  /** Show the summoning-sickness marker (server `summoning_sick`, no haste, automation on). */
  summoningSick?: boolean;
  /** Server `suspected`: the permanent is suspected (menace, can't block); shows the "Suspected" badge. */
  suspected?: boolean;
  /** Server `exerted`: the permanent skipped its controller's next untap step; shows the "Exerted" badge. */
  exerted?: boolean;
  /** Server `prepared`: the permanent is prepared (you may cast a copy of its prepare spell); shows the "Prepared" badge. */
  prepared?: boolean;
  /** Server `unlocked_doors`: the names of a Room permanent's unlocked doors (its halves); shows a pill naming them. */
  unlockedDoors?: readonly string[];
  /** Phased out: shows the "Phased out" badge (the board dims the card). */
  phasedOut?: boolean;
  /** Server `ability_token`: this stack object is an ability, not a card or a copy; shown as an "Ability: X" chip. */
  abilityToken?: boolean;
  /** Hovering an ability token rings this permanent (the seat whose battlefield holds the source). */
  abilitySource?: AbilitySourceRef;
  /** Damage marked on the creature (Cockatrice's `AttrDamage`). Shown as a
   *  badge beside the P/T pill, separate from counter dots; the card is
   *  outlined as lethal once it reaches the toughness read from `pt`. */
  damage?: number;
  /** Explicit image URL override. When set, replaces the composed
   *  scryfallId / name-based Scryfall URL. Used by the caller to
   *  point a card at a DFC back-face image after a transform
   *  (Scryfall's default card record and its providerId both point
   *  at the front face — the back face's image lives on a different
   *  URL sourced from `card_faces[N].image_uris`). Falls back to
   *  the default composition when undefined. */
  imageUri?: string;
  /** A token with no matching printing: draw it as a generated token
   *  (name, P/T and annotation, no art) instead of looking its art up
   *  by name, which can return a different token's printing. */
  generated?: boolean;
  /** Mana production circle rendered in the bottom-left corner of lands on the battlefield. */
  landMana?: LandManaIndicator | null;
  /** Saga chapter tracker rendered in the bottom-left corner of Sagas on the battlefield. */
  saga?: SagaBadgeState | null;
  /** Names of the permanents attached to this card, sorted; the hover preview lists them. */
  attachedNames?: readonly string[];
  /** Name of the permanent this card is attached to; the hover preview names it. */
  attachedToName?: string;
}

function Card({
  name, scryfallId, pt, basePT, annotation, originalOwnerName, id, faceDown, foil,
  counters, eotBuffs, grantedKeywords, goadedBy, mustAttack, cardText, copyOf, destroyOnZoneChange, chosen, summoningSick,
  suspected, exerted, prepared, phasedOut,
  unlockedDoors, abilityToken, abilitySource, damage, imageUri, generated, landMana, saga,
  attachedNames, attachedToName,
}: Props) {
  const artPacks = useArtPacks();
  const sourcePlayerId = abilitySource?.playerId;
  const sourceCardId = abilitySource?.cardId;
  useEffect(() => () => {
    if (sourcePlayerId != null && sourceCardId != null) {
      setHoveredAbilitySource(null);
    }
  }, [sourcePlayerId, sourceCardId]);
  // The server's "Ability: X" annotation is what the chip already says.
  const shownAnnotation = abilityToken && annotation?.startsWith('Ability: ') ? undefined : annotation;
  const hasDamage = damage != null && damage > 0;
  const lethal = isLethalDamage(damage, pt);
  // The server's granted list does not know the card's printed keywords, so a
  // global "every creature gains flying" also reports Flying for a flier. Show
  // only the grants the card's own text does not already print.
  const shownGrantedKeywords = dropNativeKeywords(grantedKeywords, cardText);
  // Cockatrice's rule (card_item.cpp): PT is orange when face-down or
  // when the current PT differs from the printed base; otherwise white.
  // A missing basePT (non-creature with no printed PT) can't be
  // "different," so the pill stays white unless the card is face-down.
  const ptModified = !!pt && (faceDown || (!!basePT && pt !== basePT));
  // `large` (672×936, ~100KB JPG) is roughly half the download of
  // `png` (lossless 745×1040, ~200KB) and looks basically identical
  // at our display size. Faster load matters more here than the
  // slight quality bump.
  // Scryfall names tokens without the "Token" suffix — a card the
  // server calls "Rhino Warrior Token" resolves as "Rhino Warrior"
  // on `/cards/named?exact=`. Strip the suffix (with or without
  // parens) before hitting the endpoint so tokens spawned via
  // Command_CreateToken with the Cockatrice-style " Token" naming
  // still get art.
  const scryfallLookupName = cleanScryfallName(name) || name;
  const imageUrl = faceDown
    ? CARD_BACK_URL
    : generated
      ? undefined
      : imageUri
        ? imageUri
        : cardImageUrlByIdOrExactName({ scryfallId, name: scryfallLookupName }, ScryfallImageSize.Large, artPacks);

  // Cockatrice paints a face-down card's label as `"# {id}"` (see
  // `AbstractCardItem::paintPicture`). We use the same "# " prefix so
  // players who bounce between the clients see a familiar tag.
  const displayName = faceDown && id != null ? `# ${id}` : name;
  const displayCardNames = usePreference('displayCardNames');
  const [loadedImageUrl, setLoadedImageUrl] = useState<string | null>(null);
  const showName = displayCardNames || !!faceDown || !imageUrl || loadedImageUrl !== imageUrl;

  const { setHoveredCard, endHover, openBigPreview, closeBigPreview } = useCardPreviewActions();
  // What the hover zoom, or a finger tap on touch screens, shows for this card.
  const previewPayload = (): PreviewCard => ({
    name,
    scryfallId,
    imageUri,
    pt,
    basePT,
    annotation,
    generated,
    counters,
    foil,
    eotBuffs,
    copyOf,
    ...(destroyOnZoneChange ? { token: true } : {}),
    ...(chosen ? { chosen } : {}),
    ...(shownGrantedKeywords?.length ? { grantedKeywords: [...shownGrantedKeywords] } : {}),
    ...(goadedBy?.length ? { goadedBy: [...goadedBy] } : {}),
    mustAttack,
    prepared,
    suspected,
    ...(exerted ? { exerted } : {}),
    ...(unlockedDoors?.length ? { unlockedDoors: [...unlockedDoors] } : {}),
    phasedOut,
    summoningSick,
    damage,
    originalOwnerName,
    ...(attachedNames?.length ? { attachedNames } : {}),
    ...(attachedToName ? { attachedToName } : {}),
  });

  const { t } = useTranslation();

  // Named counters: token types (and types with no registry entry) draw as left-edge tokens;
  // lore draws as a token only when the Saga chapter display is not showing it; pt and corner
  // types keep the text label until their own slices. Unnamed counters stay as colour circles.
  const tokenCounters = (counters ?? []).filter((c) => {
    if (!c.counterType) {
      return false;
    }
    const render = counterRender(c.counterType);
    return render === 'token' || (render === 'saga' && !saga);
  });
  const flowItems = (counters ?? []).filter((c) => !c.counterType);
  const cornerCounters = (counters ?? []).filter((c) => c.counterType && counterRender(c.counterType) === 'corner');
  // +1/+1 and -1/-1 live in the P/T box (the server already folds them into pt), not as tokens.
  const sumOf = (type: string) => (counters ?? [])
    .filter((c) => c.counterType && normalizeCounterType(c.counterType) === type)
    .reduce((n, c) => n + c.value, 0);
  const plusCounters = sumOf('+1/+1');
  const minusCounters = sumOf('-1/-1');
  const ptDelta = plusCounters - minusCounters;
  const ptColour = ptDelta > 0 ? 'text-status-success' : ptDelta < 0 ? 'text-danger'
    : ptModified ? 'text-pt-modified' : 'text-over-art-text';
  const ptBreakdown = [
    ...(basePT ? [t('SeatCard.ptBreakdownBase', { base: basePT })] : []),
    ...(plusCounters > 0 ? [t('SeatCard.ptBreakdownPlus', { count: plusCounters })] : []),
    ...(minusCounters > 0 ? [t('SeatCard.ptBreakdownMinus', { count: minusCounters })] : []),
    ...(pt ? [t('SeatCard.ptBreakdownNow', { pt })] : []),
  ].join(', ');
  const hasTokens = tokenCounters.length > 0;
  const bottomLeftBadge = !faceDown && !!(landMana || saga);
  const tokenLimit = bottomLeftBadge ? 2 : 3;
  const visibleTokens = tokenCounters.length > 3 ? tokenCounters.slice(0, tokenLimit) : tokenCounters;
  // Room kept under the stack for the bottom-right P/T row and corner badge; tokens that do not fit
  // wrap into a second column instead of running over them.
  const ptRow = pt || hasDamage ? `calc(${CARD_INFO_FONT_SIZE} * 1.1 + 8px)` : '0px';
  const cornerRow = cornerCounters.length > 0 ? 'calc(var(--card-width, 72px) * 0.34 + 4px)' : '0px';
  const tokenBottom = `calc(${ptRow} + ${cornerRow})`;
  const hiddenTokens = tokenCounters.length - visibleTokens.length;

  return (
    <div
      className={
        'seat-card relative shadow-md select-none overflow-hidden board-motion transition-transform duration-150 ease-out '
        + 'hover:scale-[var(--card-hover-scale,1.1)]'
      }
      style={{
        width: CARD_WIDTH,
        height: CARD_HEIGHT,
        borderRadius: CARD_CORNER_RADIUS,
        ...(lethal ? { boxShadow: 'inset 0 0 0 3px var(--color-danger, #dc2626)' } : null),
        ...(abilityToken ? { outline: '2px dashed rgb(var(--seat-select))', outlineOffset: '-2px' } : null),
      }}
      data-lethal-damage={lethal || undefined}
      data-ability-token={abilityToken || undefined}
      title={[
        displayName,
        ...(originalOwnerName ? [t('SeatCard.ownerBadge', { name: originalOwnerName })] : []),
        ...(counters ?? []).map((c) => (c.counterType
          ? t('SeatCard.namedCounterBadge', { type: c.counterType, count: c.value })
          : t('SeatCard.counterBadge', { letter: counterLetter(c.id), count: c.value }))),
        ...(eotBuffs ? [t('SeatCard.eotBuffsTitle', { buffs: eotBuffs })] : []),
        ...(copyOf ? [t('SeatCard.copyOfTitle', { name: copyOf })] : []),
        ...(phasedOut ? [t('SeatCard.phasedOutTitle')] : []),
        ...(summoningSick && !faceDown ? [t('SeatCard.summoningSickTitle')] : []),
        ...(suspected && !faceDown ? [t('SeatCard.suspectedTitle')] : []),
        ...(exerted && !faceDown ? [t('SeatCard.exertedTitle')] : []),
        ...(prepared && !faceDown ? [t('SeatCard.preparedTitle')] : []),
        ...(unlockedDoors?.length
          ? [t('SeatCard.unlockedDoorsTitle', { doors: unlockedDoors.join(', ') })]
          : []),
        ...(abilityToken ? [t('SeatCard.abilityTitle', { name })] : []),
        ...(damage && damage > 0 ? [t('SeatCard.damageBadge', { count: damage })] : []),
        ...(chosen ? [t('SeatCard.chosenTitle', { chosen })] : []),
        ...(shownGrantedKeywords?.length
          ? [t('SeatCard.grantedKeywordsTitle', { keywords: shownGrantedKeywords.join(', ') })]
          : []),
        ...(goadedBy?.length && !faceDown
          ? [t('SeatCard.goadedTitle', { names: goadedBy.join(', ') })]
          : []),
        ...(mustAttack && !faceDown ? [t('SeatCard.mustAttackTitle')] : []),
      ].join('\n')}
      onMouseEnter={(e) => {
        if (abilitySource) {
          setHoveredAbilitySource(abilitySource);
        }
        // Face-down cards don't publish to the hover preview — the true
        // face isn't shown while the card is flipped down (matches
        // Cockatrice, which paints only the back until the card is
        // turned face-up). Pass `imageUri` through so DFC back-face art
        // survives to the preview (Scryfall's default image endpoint
        // always returns the front face). PT + annotation ride along
        // so the sidebar's text-mode preview can render them when the
        // Scryfall fetch fails (user-created tokens without a
        // matching Scryfall record).
        if (faceDown) {
          return;
        }
        setHoveredCard(previewPayload(), anchorOf(e.currentTarget));
      }}
      onMouseLeave={() => {
        if (abilitySource) {
          setHoveredAbilitySource(null);
        }
        endHover();
      }}
      // A finger tap shows the card large, as hovering does with a mouse. Touch browsers do not all report a
      // tapped element as hovered (iPad Safari does not), so the tap drives the zoom itself.
      onPointerDown={(e) => {
        if (e.pointerType !== 'touch' || faceDown) {
          return;
        }
        const card = e.currentTarget;
        onTouchTap(e, () => setHoveredCard(previewPayload(), anchorOf(card)));
      }}
      // Press-and-hold middle mouse to zoom the card (image + full
      // description). Opens on mousedown, dismisses on release —
      // matches Cockatrice's `card_zone.cpp` middle-button hold
      // behavior. Face-down cards skip it (there's nothing to zoom
      // to). preventDefault suppresses the browser's autoscroll
      // cursor. The mouseup listener is attached to `window` because
      // the user may drag off the card before releasing, and React's
      // onMouseUp only fires when the release happens on the same
      // element.
      onMouseDown={(e) => {
        if (e.button !== 1 || faceDown) {
          return;
        }
        e.preventDefault();
        openBigPreview({ name, scryfallId, imageUri, generated, foil, pt, basePT }, anchorOf(e.currentTarget));
        const handleUp = (ev: MouseEvent) => {
          if (ev.button !== 1) {
            return;
          }
          closeBigPreview();
          window.removeEventListener('mouseup', handleUp);
        };
        window.addEventListener('mouseup', handleUp);
      }}
      // Also suppress the auxclick that Chrome/Firefox fire on middle
      // button release — without this a synthetic auxclick can bubble
      // to ancestor listeners that treat middle-click as "open in new
      // tab" or similar.
      onAuxClick={(e) => {
        if (e.button === 1) {
          e.preventDefault();
        }
      }}
    >
      <CardImage
        src={imageUrl}
        // Don't pass `name` — this card already renders its name
        // (or "# {id}" for face-down) in the top-left pill overlay
        // below. A duplicate name inside the fallback would read as
        // redundant. Surfaces without their own name overlay
        // (sidebar preview, popped-out window, pile top-card) still
        // pass `name` so their placeholder identifies the card.
        draggable={false}
        className="w-full h-full"
        style={{ imageRendering: '-webkit-optimize-contrast' }}
        onLoad={() => setLoadedImageUrl(imageUrl ?? null)}
      />
      {foil && !faceDown && <FoilLayer finish={foil} className="board-motion" />}
      {/* Card name — small pill overlay anchored to the top-left.
          Mirrors the P/T pill's bottom-right anchoring so the two
          corners bookend the card art. `line-clamp-2` lets long names
          wrap to a second line before ellipsizing, and the inner
          `box-decoration-clone` span redraws the background around
          each line individually so the black pill hugs the text
          instead of stretching to the container width. */}
      {showName && (
        <div
          className="absolute top-1 left-1 right-1 font-semibold leading-tight line-clamp-2"
          style={{ fontSize: CARD_INFO_FONT_SIZE }}
        >
          <span className="bg-over-art-backdrop text-over-art-text rounded box-decoration-clone">
            {displayName}
          </span>
        </div>
      )}
      {/* P/T pill — same style as the name pill but anchored to the
          bottom-right. Only rendered when we have a value (creatures,
          vehicles, or any card whose in-game PT has been modified). */}
      {(pt || hasDamage || cornerCounters.length > 0) && (
        <div className="absolute bottom-1 right-1 flex flex-col items-end gap-0.5">
          {cornerCounters.length > 0 && (
            <div className="flex items-end gap-0.5 pointer-events-none" data-counter-corner-row="true">
              {cornerCounters.map((c) => (
                <CornerCounter key={c.id} type={c.counterType ?? ''} value={c.value} />
              ))}
            </div>
          )}
          <div className="flex items-center justify-end gap-1">
            {hasDamage && (
              <span
                data-testid="damage-badge"
                aria-label={t('SeatCard.damageBadge', { count: damage })}
                className={[
                  'font-semibold leading-none px-1.5 py-0.5 rounded tabular-nums',
                  lethal ? 'bg-danger text-white' : 'bg-over-art-backdrop text-danger',
                ].join(' ')}
                style={{ fontSize: `calc(${CARD_INFO_FONT_SIZE} * 0.85)` }}
              >
                {`-${damage}`}
              </span>
            )}
            {pt && (
              <span
                data-pt-box="true"
                data-pt-delta={ptDelta !== 0 ? ptDelta : undefined}
                title={ptDelta !== 0 ? ptBreakdown : undefined}
                className={[
                  'bg-over-art-backdrop font-semibold leading-none px-1.5 py-0.5 rounded tabular-nums',
                  ptColour,
                ].join(' ')}
                style={{ fontSize: `calc(${CARD_INFO_FONT_SIZE} * 0.85)` }}
              >
                {pt}
                {ptDelta !== 0 && (
                  <span data-pt-delta-tag="true" className="ml-1 opacity-90" style={{ fontSize: '0.85em' }}>
                    {ptDelta > 0 ? `+${ptDelta}` : String(ptDelta)}
                  </span>
                )}
              </span>
            )}
          </div>
        </div>
      )}
      {!faceDown && (landMana || saga) && (
        <div className="absolute bottom-1 left-1 flex items-center gap-1 pointer-events-none">
          {landMana && <LandManaCircle indicator={landMana} />}
          {saga && <SagaChapterBadge saga={saga} />}
        </div>
      )}
      {/* Summoning-sick marker: right edge, just under the name pill, over the art (#222). The top corners cover the
          name, the P/T pill owns the bottom-right, and counters stack down the left edge from the same height. */}
      {((summoningSick && !copyOf) || suspected || exerted || prepared || destroyOnZoneChange || chosen
        || shownGrantedKeywords?.length || goadedBy?.length || mustAttack || unlockedDoors?.length)
        && !faceDown && !abilityToken && (
        <div
          className="absolute right-1 flex flex-col items-end gap-0.5 pointer-events-none"
          style={{ top: `min(calc(${CARD_INFO_FONT_SIZE} * 2.5 + 6px), 34%)` }}
        >
          {prepared && <PreparedBadge />}
          {destroyOnZoneChange && <TokenBadge />}
          {suspected && <SuspectedBadge />}
          {exerted && <ExertedBadge />}
          <GoadedPill names={goadedBy} />
          {mustAttack && <MustAttackBadge />}
          {chosen && <ChosenPill text={chosen} />}
          {unlockedDoors && unlockedDoors.length > 0 && <UnlockedDoorsPill doors={unlockedDoors} />}
          <GrantedKeywordChips keywords={shownGrantedKeywords} />
          {summoningSick && !copyOf && <SummoningSickMarker />}
        </div>
      )}
      {abilityToken && (
        <div className="absolute left-1 top-1 max-w-[90%] pointer-events-none">
          <AbilityChip name={name} />
        </div>
      )}
      {copyOf && !faceDown && (
        <div className="absolute left-1 top-1 max-w-[60%] pointer-events-none">
          <CopyOfChip name={copyOf} />
        </div>
      )}
      {phasedOut && (
        <div className="absolute bottom-1 left-1 pointer-events-none">
          <PhasedOutBadge />
        </div>
      )}
      {eotBuffs && !faceDown && (
        <div className="absolute right-1 top-1 max-w-[70%] pointer-events-none">
          <EotBuffPill buffs={eotBuffs} />
        </div>
      )}
      {/* Card counters — colored circular badges arranged in up to 3
          rows down the card sides. Cockatrice paints them BEFORE the
          annotation (card_item.cpp:85-93 vs :117-129), so the DOM
          order here puts them ahead of the annotation pill and the
          annotation renders on top. Positions match `paintNumberEllipse`'s
          formula: xOffset ≈ 14% (10px on a 72px card), yOffset ≈ 20%
          (20px on a 102px card), row spacing ≈ (h+2)/height. Only
          non-zero counters are in the list (Servatrice strips zeros). */}
      {counters && counters.length > 0 && (
        <div className="absolute inset-0 pointer-events-none">
          {tokenCounters.length > 0 && (
            // Left-edge stack under the title bar. Short enough to clear the bottom-left
            // land-mana / saga badge: with one present only two tokens fit before "+N".
            <div
              className="absolute left-1 flex flex-col flex-wrap content-start items-start overflow-hidden p-[2px]"
              style={{
                // Below the two-line name pill; on a very small card the stack stays on the card instead.
                top: `min(calc(${CARD_INFO_FONT_SIZE} * 2.5 + 6px), 34%)`,
                bottom: tokenBottom,
                minHeight: 'calc(var(--card-width, 72px) * 0.44 + 7px)',
                maxWidth: '60%',
                gap: '1px',
              }}
              data-counter-stack="true"
            >
              {visibleTokens.map((c) => (
                <CounterToken key={c.id} type={c.counterType ?? ''} value={c.value} />
              ))}
              {hiddenTokens > 0 && <CounterOverflow hidden={hiddenTokens} counters={tokenCounters} />}
            </div>
          )}
          {flowItems.map((c, i) => {
            // Without tokens: 6 slots, 3 rows × 2 cols (even index left, odd right; row = floor(i/2)).
            // With tokens the left edge is taken, so items stack in the right column, 3 per column,
            // spilling into a second column to its left.
            const row = hasTokens ? i % 3 : Math.floor(i / 2);
            const column = hasTokens ? Math.floor(i / 3) : 0;
            const isLeft = !hasTokens && i % 2 === 0;
            const rowTop = `${20 + row * 24}%`;
            // Center a lone item horizontally, and center the 3rd (index 2) if it's the only one
            // on its row. Matches Cockatrice's `count == 1` and `count == 3` special-cases.
            const centered = !hasTokens && (flowItems.length === 1 || (flowItems.length === 3 && i === 2));
            const circleEdge = `${8 + column * 30}%`;
            return (
              <div
                key={c.id}
                className="absolute flex items-center justify-center font-serif font-bold text-black tabular-nums"
                style={{
                  // Circle size proportional to card so it scales with
                  // the whole board. ~28% of card width matches
                  // Cockatrice's fontSize-14-on-72-wide-card ratio.
                  width: 'calc(var(--card-width, 72px) * 0.28)',
                  height: 'calc(var(--card-width, 72px) * 0.28)',
                  fontSize: 'calc(var(--card-width, 72px) * 0.18)',
                  lineHeight: 1,
                  borderRadius: '50%',
                  backgroundColor: counterColorForId(c.id),
                  top: rowTop,
                  ...(centered
                    ? { left: '50%', transform: 'translateX(-50%)' }
                    : isLeft
                      ? { left: '8%' }
                      : { right: circleEdge }),
                }}
              >
                {c.value}
              </div>
            );
          })}
        </div>
      )}
      {/* Annotation pill — free-form label overlaid at the card's
          center. Same box-decoration-clone trick as the name pill so
          the black pill hugs each line of text instead of stretching
          to the container width. Used for both user-set annotations
          and the "token" label auto-applied to Clone-created copies. */}
      {(shownAnnotation || originalOwnerName) && (
        <div
          className="absolute inset-x-1 top-1/2 -translate-y-1/2 flex flex-col items-center gap-0.5 text-center font-semibold leading-tight"
          style={{ fontSize: CARD_INFO_FONT_SIZE }}
        >
          {originalOwnerName && (
            <span
              data-testid="card-owner-badge"
              className="max-w-full truncate rounded border border-accent/80 bg-over-art-backdrop px-1 text-over-art-text"
            >
              {t('SeatCard.ownerBadge', { name: originalOwnerName })}
            </span>
          )}
          {shownAnnotation && (
            <span className="line-clamp-3 bg-over-art-backdrop text-over-art-text rounded box-decoration-clone">
              {shownAnnotation}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

export default memo(Card);
