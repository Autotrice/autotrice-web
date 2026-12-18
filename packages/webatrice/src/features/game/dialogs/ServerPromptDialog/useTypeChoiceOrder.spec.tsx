import { create } from '@bufbuild/protobuf';
import { screen, waitFor } from '@testing-library/react';
import {
  ServerInfo_PromptSchema,
  type ServerInfo_Card,
  type ServerInfo_Prompt,
} from '@cockatrice/sockatrice/generated';
import { makeCard } from '@cockatrice/datatrice/testing';
import { lookupCardsCached, type LookupResult } from '@app/services';

import { renderWithProviders } from '../../../../__test-utils__';
import { buildSeatGameState } from '../../__test-utils__/seatFixtures';
import { useTypeChoiceOrder } from './useTypeChoiceOrder';

vi.mock('@app/services', async (importOriginal) => ({
  ...await importOriginal<typeof import('@app/services')>(),
  lookupCardsCached: vi.fn(),
}));

const deckXml = (cards: Array<[name: string, quantity: number]>) => [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<cockatrice_deck version="1">',
  '<deckname>Test Deck</deckname>',
  '<zone name="main">',
  ...cards.map(([name, quantity]) => `<card number="${quantity}" name="${name}" />`),
  '</zone>',
  '</cockatrice_deck>',
].join('');

const lookup = (name: string, typeLine: string): LookupResult => ({
  found: true,
  source: 'dexie',
  name,
  typeLine,
  printings: [],
});

const prompt = (text: string, labels: string[] = []) =>
  create(ServerInfo_PromptSchema, { text, options: labels.map((label) => ({ label })) });

function Counts({ value }: { value: ServerInfo_Prompt }) {
  const counts = useTypeChoiceOrder(value);
  return <pre data-testid="counts">{JSON.stringify(Object.fromEntries(counts))}</pre>;
}

const seatState = (deckList: string, table: ServerInfo_Card[] = []) =>
  buildSeatGameState({ localPlayerId: 1, seats: [{ playerId: 1, name: 'Alice', deckList, table }] });

describe('useTypeChoiceOrder', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('counts the creature types of the local deck', async () => {
    vi.mocked(lookupCardsCached).mockResolvedValue(
      new Map([['Elvish Mystic', lookup('Elvish Mystic', 'Creature \u2014 Elf Druid')]]),
    );
    renderWithProviders(<Counts value={prompt('Choose a creature type', ['Elf', 'Druid'])} />, {
      preloadedState: seatState(deckXml([['Elvish Mystic', 2]])),
    });
    await waitFor(() => expect(screen.getByTestId('counts')).toHaveTextContent('"elf":2'));
    expect(lookupCardsCached).toHaveBeenCalledTimes(1);
    expect(vi.mocked(lookupCardsCached).mock.calls[0][0]).toEqual(['Elvish Mystic']);
  });

  it('adds creature types on the local battlefield', async () => {
    vi.mocked(lookupCardsCached).mockResolvedValue(
      new Map([['Grizzly Bears', lookup('Grizzly Bears', 'Creature \u2014 Bear')]]),
    );
    renderWithProviders(<Counts value={prompt('Choose a creature type', ['Bear'])} />, {
      preloadedState: seatState('', [makeCard({ id: 10, name: 'Grizzly Bears' })]),
    });
    await waitFor(() => expect(screen.getByTestId('counts')).toHaveTextContent('"bear":1'));
  });

  it('never looks cards up for a non-type prompt', async () => {
    renderWithProviders(<Counts value={prompt('Choose a card name', ['Elf'])} />, {
      preloadedState: seatState(deckXml([['Elvish Mystic', 2]])),
    });
    await waitFor(() => expect(screen.getByTestId('counts')).toHaveTextContent('{}'));
    expect(lookupCardsCached).not.toHaveBeenCalled();
  });

  it('yields an empty map when the lookup rejects', async () => {
    vi.mocked(lookupCardsCached).mockRejectedValue(new Error('offline'));
    renderWithProviders(<Counts value={prompt('Choose a creature type', ['Elf'])} />, {
      preloadedState: seatState(deckXml([['Elvish Mystic', 2]])),
    });
    await waitFor(() => expect(lookupCardsCached).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByTestId('counts')).toHaveTextContent('{}'));
  });

  it('aborts the lookup on unmount', async () => {
    let signal: AbortSignal | undefined;
    vi.mocked(lookupCardsCached).mockImplementation((_names, abortSignal) => {
      signal = abortSignal;
      return new Promise<Map<string, LookupResult>>(() => undefined);
    });
    const { unmount } = renderWithProviders(<Counts value={prompt('Choose a creature type', ['Elf'])} />, {
      preloadedState: seatState(deckXml([['Elvish Mystic', 2]])),
    });
    await waitFor(() => expect(signal).toBeDefined());
    unmount();
    expect(signal?.aborted).toBe(true);
  });
});
