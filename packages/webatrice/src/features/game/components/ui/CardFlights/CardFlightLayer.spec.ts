import { cardBox, flightKeyframes, resolveFlight, type CardFlight } from './CardFlightLayer';
import type { CardFlightRequest } from './cardFlightStore';
import { flightPileProps } from './flightTargets';
import { placeCard, placeElement } from './flightTestUtils';

const request: CardFlightRequest = {
  id: 1,
  from: DOMRect.fromRect({ x: 100, y: 500, width: 60, height: 84 }),
  fromCard: true,
  fromPlayerId: 1,
  fromZone: 'hand',
  fromCardId: 7,
  name: 'Ogre',
  providerId: '',
  faceDown: false,
  toPlayerId: 1,
  toZone: 'table',
  toCardId: 12,
  delayMs: 0,
};

afterEach(() => {
  document.body.innerHTML = '';
});

describe('cardBox', () => {
  it('turns a sideways rectangle into a tapped card', () => {
    expect(cardBox(DOMRect.fromRect({ x: 0, y: 0, width: 84, height: 60 }))).toEqual({ cx: 42, cy: 30, w: 60, h: 84, rotate: 90 });
    expect(cardBox(DOMRect.fromRect({ x: 0, y: 0, width: 60, height: 84 })).rotate).toBe(0);
  });
});

describe('resolveFlight', () => {
  it('lands on the card in its new zone', () => {
    const card = placeCard('12', 'table', '1', { left: 400, top: 100, width: 90, height: 126 });
    const flight = resolveFlight(request, 'art.jpg', document);
    expect(flight).toMatchObject({ landing: card, image: 'art.jpg', to: { cx: 445, cy: 163, w: 90, h: 126 } });
  });

  it('lands on the pile, card-sized, when the card has no element there', () => {
    placeElement(flightPileProps(1, 'grave') as Record<string, string>, { left: 0, top: 0, width: 200, height: 40 });
    const flight = resolveFlight({ ...request, toZone: 'grave' }, null, document);
    expect(flight).toMatchObject({ landing: null, to: { cx: 100, cy: 20, w: 60, h: 84 } });
  });

  it('gives up when nothing stands for the destination', () => {
    expect(resolveFlight(request, null, document)).toBeNull();
  });
});

describe('flightKeyframes', () => {
  const flight: CardFlight = {
    id: 1, delayMs: 0, image: null, name: 'Ogre', landing: null, toZone: 'table',
    from: { cx: 100, cy: 500, w: 60, h: 84, rotate: 0 },
    to: { cx: 400, cy: 100, w: 60, h: 84, rotate: 90 },
  };

  it('arcs above both ends and settles on the destination, turned to match it', () => {
    const frames = flightKeyframes(flight);
    expect(frames.map((frame) => frame.offset)).toEqual([0, 0.45, 0.82, 1]);
    expect(frames[1].transform).toMatch(/translate\(220px, -?\d+(\.\d+)?px\)/);
    const apexY = Number(/translate\([^,]+, (-?[\d.]+)px\)/.exec(String(frames[1].transform))?.[1]);
    expect(apexY).toBeLessThan(100 - 42);
    expect(frames[3].transform).toBe('translate(370px, 58px) rotate(90deg) scale(1)');
    expect(frames[3].opacity).toBe(1);
  });

  it('fades a card out into the graveyard and exile', () => {
    expect(flightKeyframes({ ...flight, toZone: 'grave' })[3]).toMatchObject({ opacity: 0 });
    expect(String(flightKeyframes({ ...flight, toZone: 'rfg' })[3].filter)).toContain('blur');
  });
});
