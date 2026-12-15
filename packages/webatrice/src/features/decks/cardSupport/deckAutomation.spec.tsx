import { act, screen } from '@testing-library/react';

import type { DeckCardSupport } from '@cockatrice/sockatrice';

import { connectedState, createMockWebClient, renderWithProviders } from '../../../__test-utils__';
import { DeckAutomationBadge } from '../components/list/DeckBadges';
import { automationPercent, countAutomation, playedCardNames } from './deckAutomation';
import { useDeckAutomationCounts } from './useDeckAutomationCounts';
import { clearDeckCardSupportCache, useDeckCardSupport } from './useDeckCardSupport';

const verdict = (status: DeckCardSupport['status']): DeckCardSupport => ({ status, summary: '', reasons: [] });

const VERDICTS = new Map<string, DeckCardSupport>([
  ['Sol Ring', verdict('automated')],
  ['Forest', verdict('automated')],
  ['Tom Bombadil', verdict('partial')],
  ['Odd Card', verdict('no_script')],
  ['Commander Card', verdict('automated')],
]);

function cod(main: string[], side: string[] = [], commander: string[] = []): string {
  const zone = (name: string, cards: string[]) =>
    `<zone name="${name}">${cards.map((c) => `<card number="1" name="${c}"/>`).join('')}</zone>`;
  return '<?xml version="1.0" encoding="UTF-8"?><cockatrice_deck version="1"><deckname>d</deckname>'
    + `${zone('main', main)}${zone('side', side)}${commander.length ? zone('commander', commander) : ''}</cockatrice_deck>`;
}

describe('deck automation in the Decks list (cockatrice-commander#1196)', () => {
  it('reads the different cards a deck plays: main deck and commanders, not the sideboard', () => {
    expect(playedCardNames(cod(['Sol Ring', 'Forest', 'Forest'], ['Odd Card'], ['Commander Card'])).sort())
      .toEqual(['Commander Card', 'Forest', 'Sol Ring']);
    expect(playedCardNames('not a deck')).toEqual([]);
  });

  it('counts by verdict and gives the automated share, partly automated cards counting half', () => {
    const count = countAutomation(['Sol Ring', 'Forest', 'Tom Bombadil', 'Odd Card', 'Unasked'], VERDICTS);
    expect(count).toEqual({ automated: 2, partial: 1, manual: 1 });
    expect(automationPercent(count!)).toBe(63); // (2 + 0.5) / 4
    expect(countAutomation(['Unasked'], VERDICTS)).toBeNull();
  });

  it('shows the share on the badge, with the counts on hover, and nothing without an answer', () => {
    renderWithProviders(<DeckAutomationBadge count={{ automated: 9, partial: 1, manual: 0 }} />);
    const badge = screen.getByTestId('deck-automation-badge');
    expect(badge).toHaveTextContent('DeckTile.automated');
    expect(badge).toHaveAttribute('title', 'DeckCardSupport.summary');
    renderWithProviders(<DeckAutomationBadge count={undefined} />);
    expect(screen.getAllByTestId('deck-automation-badge')).toHaveLength(1);
  });

  describe('asking the server', () => {
    beforeEach(() => {
      vi.useFakeTimers();
      clearDeckCardSupportCache();
    });
    afterEach(() => vi.useRealTimers());

    it('asks in chunks the server accepts (at most 400 names a request)', async () => {
      const webClient = createMockWebClient();
      const ask = vi.mocked(webClient.request.session.queryCardSupportBatch);
      ask.mockImplementation(async (names) => new Map(names.map((n) => [n, verdict('automated')])));
      const names = Array.from({ length: 450 }, (_, i) => `Card ${i}`);
      function Probe() {
        const verdicts = useDeckCardSupport(names);
        return <span data-testid="probe">{verdicts ? verdicts.size : 'none'}</span>;
      }
      renderWithProviders(<Probe />, { webClient, preloadedState: connectedState });
      await act(async () => vi.advanceTimersByTime(1000));
      expect(ask).toHaveBeenCalledTimes(2);
      expect(ask.mock.calls.map(([sent]) => sent.length)).toEqual([400, 50]);
      expect(screen.getByTestId('probe')).toHaveTextContent('450');
    });

    it('counts each listed deck from one question for all of their cards', async () => {
      const webClient = createMockWebClient();
      const ask = vi.mocked(webClient.request.session.queryCardSupportBatch);
      ask.mockImplementation(async (names) => new Map(names.map((n) => [n, VERDICTS.get(n) ?? verdict('no_script')])));
      const documents = new Map([
        [1, cod(['Sol Ring', 'Forest'])],
        [2, cod(['Tom Bombadil', 'Odd Card'])],
      ]);
      function Probe() {
        const counts = useDeckAutomationCounts(documents);
        return (
          <span data-testid="probe">
            {[...counts].map(([id, c]) => `${id}:${c.automated}/${c.partial}/${c.manual}`).join(' ')}
          </span>
        );
      }
      renderWithProviders(<Probe />, { webClient, preloadedState: connectedState });
      await act(async () => vi.advanceTimersByTime(1000));
      expect(ask).toHaveBeenCalledTimes(1);
      expect([...ask.mock.calls[0][0]].sort()).toEqual(['Forest', 'Odd Card', 'Sol Ring', 'Tom Bombadil']);
      expect(screen.getByTestId('probe')).toHaveTextContent('1:2/0/0 2:0/1/1');
    });
  });
});
