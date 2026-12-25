import { useLayoutEffect } from 'react';
import { act, render, screen } from '@testing-library/react';

import PlaymatCredit from './PlaymatCredit';

const service = vi.hoisted(() => ({ artist: undefined as string | undefined, listeners: new Set<() => void>() }));

vi.mock('@app/services', async (importOriginal) => ({
  ...await importOriginal<typeof import('@app/services')>(),
  peekArtist: () => service.artist,
  requestArtist: vi.fn(() => new Promise(() => {})),
  subscribeArtists: (listener: () => void) => {
    service.listeners.add(listener);
    return () => service.listeners.delete(listener);
  },
}));

const ART_CROP = 'https://cards.scryfall.io/art_crop/front/2/7/276f5cee-a501-4658-bd4d-7a044bf1ccbc.jpg';

function artistArrives() {
  service.artist = 'Jane Doe';
  service.listeners.forEach((listener) => listener());
}

/** Resolves the artist after the credit has rendered and before its effects run. */
function ArrivesBeforeEffects() {
  useLayoutEffect(artistArrives, []);
  return null;
}

beforeEach(() => {
  service.artist = undefined;
  service.listeners.clear();
});

it('shows an artist that arrives between the render and its effects', () => {
  render(<><PlaymatCredit src={ART_CROP} isArtCrop /><ArrivesBeforeEffects /></>);
  expect(screen.getByTestId('playmat-credit')).toHaveTextContent('PlaymatCredit.withArtist');
});

it('shows an artist that another playmat asked for', () => {
  render(<PlaymatCredit src={ART_CROP} isArtCrop />);
  expect(screen.getByTestId('playmat-credit')).toHaveTextContent('PlaymatCredit.copyright');
  act(artistArrives);
  expect(screen.getByTestId('playmat-credit')).toHaveTextContent('PlaymatCredit.withArtist');
});
