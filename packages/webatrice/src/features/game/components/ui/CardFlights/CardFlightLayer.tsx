import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ScryfallImageSize } from '@cockatrice/datatrice';
import { ZoneName } from '@cockatrice/sockatrice';

import { useAnimationPreference, useArtPacks } from '@app/hooks';
import { cardImageUrlByIdOrExactName, cleanScryfallName } from '@app/services';

import { useGameId } from '../GameIdContext';
import { useJustRewound } from '../ReplayRewindContext';
import { CARD_BACK_URL, CARD_CORNER_RADIUS } from '../SeatCard/cardSize';
import {
  setFlightGame,
  subscribeFlightRequests,
  takeCancelled,
  takeFlightRequests,
  type CardFlightRequest,
} from './cardFlightStore';
import { findCardElement, findPileElement } from './flightTargets';

export const FLIGHT_MS = 520;
/** Size of a card at the board's default scale, for flights between two piles. */
const DEFAULT_CARD = { w: 72, h: 102 };
const LANDING_ATTRIBUTE = 'data-flight-landing';

interface Box {
  cx: number;
  cy: number;
  w: number;
  h: number;
  /** 90 for a tapped (sideways) card. */
  rotate: number;
}

export interface CardFlight {
  id: number;
  delayMs: number;
  from: Box;
  to: Box;
  toZone: string;
  image: string | null;
  name: string;
  /** The card element hidden while the flight lands on it, shown again when it ends. */
  landing: HTMLElement | null;
}

/** A card's upright size and turn from the rectangle it occupies on screen. */
export function cardBox(rect: DOMRect): Box {
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  return rect.width > rect.height
    ? { cx, cy, w: rect.height, h: rect.width, rotate: 90 }
    : { cx, cy, w: rect.width, h: rect.height, rotate: 0 };
}

/** A card-sized box centred on a pile or hand row, sized like @p like. */
function pileBox(rect: DOMRect, like: { w: number; h: number }): Box {
  return { cx: rect.left + rect.width / 2, cy: rect.top + rect.height / 2, w: like.w, h: like.h, rotate: 0 };
}

/** Finds where a captured card landed, now that the store and the board have caught up. */
export function resolveFlight(request: CardFlightRequest, image: string | null, root: ParentNode = document): CardFlight | null {
  const card = findCardElement(root, request.toPlayerId, request.toZone, request.toCardId);
  const target = card ?? findPileElement(root, request.toPlayerId, request.toZone);
  if (!target) {
    return null;
  }
  const toRect = target.getBoundingClientRect();
  if (toRect.width === 0 || toRect.height === 0) {
    return null;
  }
  const fromCardBox = request.fromCard ? cardBox(request.from) : null;
  const toCardBox = card ? cardBox(toRect) : null;
  const size = toCardBox ?? fromCardBox ?? DEFAULT_CARD;
  return {
    id: request.id,
    delayMs: request.delayMs,
    from: fromCardBox ?? pileBox(request.from, size),
    to: toCardBox ?? pileBox(toRect, size),
    toZone: request.toZone,
    image,
    name: request.name,
    landing: card,
  };
}

interface Pose {
  x: number;
  y: number;
  scale: number;
  rotate: number;
  opacity: number;
  filter: string;
}

type Triple<T> = [T, T, T];

/** How a zone receives a card: its scale, opacity and filter at the apex, at touchdown and settled. */
interface Landing {
  scale: Triple<number>;
  opacity: Triple<number>;
  filter: Triple<string>;
}

const LANDINGS: Record<string, Landing> = {
  // Slams onto the battlefield: overshoots, squashes, settles, with a flash on impact.
  [ZoneName.TABLE]: {
    scale: [1.18, 0.94, 1],
    opacity: [1, 1, 1],
    filter: ['brightness(1)', 'brightness(1.35)', 'brightness(1)'],
  },
  // Drains of colour as it drops onto the pile.
  [ZoneName.GRAVE]: {
    scale: [1.1, 0.92, 0.88],
    opacity: [1, 0.9, 0],
    filter: ['grayscale(0) brightness(1)', 'grayscale(1) brightness(0.6)', 'grayscale(1) brightness(0.4)'],
  },
  // Burns away into light.
  [ZoneName.EXILE]: {
    scale: [1.1, 1.12, 1.3],
    opacity: [1, 0.85, 0],
    filter: ['brightness(1) blur(0px)', 'brightness(1.8) blur(1px)', 'brightness(2.6) blur(8px)'],
  },
  // Lands on the stack with a glow.
  [ZoneName.STACK]: {
    scale: [1.14, 1.04, 1],
    opacity: [1, 1, 1],
    filter: ['brightness(1.2) saturate(1.1)', 'brightness(1.5) saturate(1.3)', 'brightness(1) saturate(1)'],
  },
};

// Into a hand or a library: tucks in and fades.
const TUCK: Landing = {
  scale: [1.08, 0.96, 0.9],
  opacity: [1, 1, 0],
  filter: ['brightness(1)', 'brightness(1)', 'brightness(1)'],
};

/** The poses of a flight: lift-off, the top of its arc, touchdown and the settled landing. */
export function flightPoses(flight: CardFlight): Pose[] {
  const { from, to } = flight;
  const distance = Math.hypot(to.cx - from.cx, to.cy - from.cy);
  const lift = Math.min(90, 24 + distance * 0.18);
  const landing = LANDINGS[flight.toZone] ?? TUCK;
  const endX = to.cx - to.w / 2;
  const endY = to.cy - to.h / 2;
  const tilt = to.cx >= from.cx ? 8 : -8;
  const neutral = landing.filter[0];
  return [
    { x: from.cx - to.w / 2, y: from.cy - to.h / 2, scale: from.h / to.h, rotate: from.rotate, opacity: 1, filter: neutral },
    {
      x: (from.cx + to.cx) / 2 - to.w / 2,
      y: Math.min(from.cy, to.cy) - lift - to.h / 2,
      scale: landing.scale[0],
      rotate: (from.rotate + to.rotate) / 2 + tilt,
      opacity: landing.opacity[0],
      filter: neutral,
    },
    { x: endX, y: endY, scale: landing.scale[1], rotate: to.rotate, opacity: landing.opacity[1], filter: landing.filter[1] },
    { x: endX, y: endY, scale: landing.scale[2], rotate: to.rotate, opacity: landing.opacity[2], filter: landing.filter[2] },
  ];
}

const OFFSETS = [0, 0.45, 0.82, 1];
// Rises fast and eases over the top, drops onto the zone, then settles.
const SEGMENT_EASING = ['cubic-bezier(0.2, 0.8, 0.4, 1)', 'cubic-bezier(0.5, 0, 0.9, 0.6)', 'ease-out', 'linear'];

/** The flight as Web Animations keyframes: transform, opacity and filter run off the main thread. */
export function flightKeyframes(flight: CardFlight): Keyframe[] {
  return flightPoses(flight).map((pose, index) => ({
    offset: OFFSETS[index],
    easing: SEGMENT_EASING[index],
    transform: `translate(${pose.x}px, ${pose.y}px) rotate(${pose.rotate}deg) scale(${pose.scale})`,
    opacity: pose.opacity,
    filter: pose.filter,
  }));
}

function useFlightImage() {
  const artPacks = useArtPacks();
  return (request: CardFlightRequest): string | null => {
    if (request.faceDown || !request.name) {
      return CARD_BACK_URL;
    }
    const name = cleanScryfallName(request.name) || request.name;
    return cardImageUrlByIdOrExactName(
      { scryfallId: request.providerId, name }, ScryfallImageSize.Large, artPacks,
    ) ?? null;
  };
}

function setLanding(element: HTMLElement | null, landing: boolean): void {
  if (landing) {
    element?.setAttribute(LANDING_ATTRIBUTE, '');
  } else {
    element?.removeAttribute(LANDING_ATTRIBUTE);
  }
}

/**
 * Cards fly between zones (#399): each server move of this game sends a copy of the card from
 * where it was to where it landed, with a landing that suits the zone (a slam onto the
 * battlefield, a fade to grey into the graveyard, a burn into exile). Purely visual: the move is
 * already in the store. Off with the "Cards fly between zones" setting, "Disable all", the
 * system's reduced motion (until the user chooses), and while a replay rewinds.
 */
export default function CardFlightLayer() {
  const gameId = useGameId();
  const justRewound = useJustRewound();
  const enabled = useAnimationPreference('zoneChangeAnimation') && !justRewound;
  const imageFor = useFlightImage();
  const [flights, setFlights] = useState<CardFlight[]>([]);

  useEffect(() => {
    if (!enabled || gameId == null) {
      setFlights((current) => {
        current.forEach((flight) => setLanding(flight.landing, false));
        return [];
      });
      return undefined;
    }
    setFlightGame(gameId);
    const frames = new Set<number>();
    const unsubscribe = subscribeFlightRequests(() => {
      const requests = takeFlightRequests();
      // Two frames: the store applies the move after this middleware, then React commits it.
      const first = requestAnimationFrame(() => {
        frames.delete(first);
        const second = requestAnimationFrame(() => {
          frames.delete(second);
          const resolved = requests
            .filter((request) => !takeCancelled(request))
            .map((request) => resolveFlight(request, imageFor(request)))
            .filter((flight): flight is CardFlight => flight != null);
          resolved.forEach((flight) => setLanding(flight.landing, true));
          if (resolved.length > 0) {
            setFlights((current) => [...current, ...resolved]);
          }
        });
        frames.add(second);
      });
      frames.add(first);
    });
    return () => {
      unsubscribe();
      setFlightGame(null);
      frames.forEach((frame) => cancelAnimationFrame(frame));
    };
    // imageFor changes with the art packs only; a flight already captured keeps its image.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, gameId]);

  const finish = (flight: CardFlight) => {
    setLanding(flight.landing, false);
    setFlights((current) => current.filter((entry) => entry.id !== flight.id));
  };

  if (flights.length === 0) {
    return null;
  }
  return createPortal(
    <div aria-hidden="true" data-testid="card-flights" style={{ position: 'fixed', inset: 0, pointerEvents: 'none', zIndex: 210 }}>
      {flights.map((flight) => <CardGhost key={flight.id} flight={flight} onDone={finish} />)}
    </div>,
    document.body,
  );
}

const NAME_CARD_STYLE = {
  width: '100%',
  height: '100%',
  padding: 6,
  fontSize: 10,
  background: 'var(--color-bg-surface, #222)',
  color: 'var(--color-text-primary, #eee)',
};

function CardGhost({ flight, onDone }: { flight: CardFlight; onDone: (flight: CardFlight) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const done = useRef(onDone);
  done.current = onDone;

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element || typeof element.animate !== 'function') {
      done.current(flight);
      return undefined;
    }
    const animation = element.animate(flightKeyframes(flight), {
      duration: FLIGHT_MS,
      delay: flight.delayMs,
      fill: 'both',
    });
    let cancelled = false;
    animation.finished.then(() => !cancelled && done.current(flight), () => undefined);
    return () => {
      cancelled = true;
      animation.cancel();
    };
  }, [flight]);

  const first = flightPoses(flight)[0];
  return (
    <div
      ref={ref}
      data-testid="card-flight"
      data-flight-zone-to={flight.toZone}
      style={{
        position: 'absolute',
        left: 0,
        top: 0,
        width: flight.to.w,
        height: flight.to.h,
        borderRadius: CARD_CORNER_RADIUS,
        overflow: 'hidden',
        boxShadow: '0 18px 36px rgb(0 0 0 / 0.45), 0 0 0 1px rgb(255 255 255 / 0.08)',
        transform: `translate(${first.x}px, ${first.y}px) rotate(${first.rotate}deg) scale(${first.scale})`,
        transformOrigin: 'center',
        willChange: 'transform, opacity, filter',
      }}
    >
      {flight.image ? (
        <img src={flight.image} alt="" draggable={false} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
      ) : (
        <div style={NAME_CARD_STYLE}>
          {flight.name}
        </div>
      )}
    </div>
  );
}
