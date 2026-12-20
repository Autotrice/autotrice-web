import { act, screen } from '@testing-library/react';

import { server } from '@autotrice/data';
import type { DeckCardSupport } from '@autotrice/sockatrice';
import { WebsocketTypes } from '@autotrice/sockatrice/types';

import { createMockWebClient, disconnectedState, renderWithProviders } from '../../../__test-utils__';
import { CardSupportDot } from './CardSupportDot';
import { DeckAutomationSummary } from './DeckAutomationSummary';
import { clearDeckCardSupportCache, DeckCardSupportContext, useDeckCardSupport } from './useDeckCardSupport';

const VERDICTS = new Map<string, DeckCardSupport>([
  ['Sol Ring', { status: 'automated', summary: '1 of 1 abilities automated', reasons: [] }],
  ['Tom Bombadil', { status: 'partial', summary: '1 of 2 abilities automated', reasons: ['trigger:ChapterResolved'] }],
  ['Odd Card', { status: 'no_script', summary: '', reasons: [] }],
]);

function withVerdicts(ui: React.ReactElement, verdicts: ReadonlyMap<string, DeckCardSupport> | null = VERDICTS) {
  return renderWithProviders(<DeckCardSupportContext.Provider value={verdicts}>{ui}</DeckCardSupportContext.Provider>);
}

describe('deck card automation status (cockatrice-commander#656)', () => {
  it('marks a row with its status and the server\'s reasons', () => {
    withVerdicts(<><CardSupportDot name="Sol Ring" /><CardSupportDot name="Tom Bombadil" /><CardSupportDot name="Odd Card" /></>);
    const dots = screen.getAllByTestId('card-support-dot');
    expect(dots.map((d) => d.dataset.status)).toEqual(['automated', 'partial', 'no_script']);
    expect(dots[1]).toHaveAttribute('title', 'DeckCardSupport.partial\n1 of 2 abilities automated\ntrigger:ChapterResolved');
    expect(dots[2]).toHaveAttribute('title', 'DeckCardSupport.manual\nDeckCardSupport.noScript');
  });

  it('shows nothing for a card without a verdict, or with none at all', () => {
    withVerdicts(<CardSupportDot name="Forest" />);
    expect(screen.queryByTestId('card-support-dot')).toBeNull();
    withVerdicts(<DeckAutomationSummary names={['Sol Ring']} />, null);
    expect(screen.queryByTestId('deck-automation-summary')).toBeNull();
  });

  it('counts the deck\'s distinct cards by status', () => {
    withVerdicts(<DeckAutomationSummary names={['Sol Ring', 'Sol Ring', 'Tom Bombadil', 'Odd Card', 'Unasked']} />);
    expect(screen.getByTestId('deck-automation-summary')).toHaveTextContent('DeckCardSupport.summary');
  });

  describe('useDeckCardSupport', () => {
    beforeEach(() => {
      vi.useFakeTimers();
      clearDeckCardSupportCache();
    });
    afterEach(() => vi.useRealTimers());

    function Probe({ names }: { names: string[] }) {
      const verdicts = useDeckCardSupport(names);
      return <span data-testid="probe">{verdicts ? [...verdicts.keys()].sort().join(',') : 'none'}</span>;
    }

    it('asks once connected, once per new name, and keeps the answers', async () => {
      const webClient = createMockWebClient();
      const ask = vi.mocked(webClient.request.session.queryCardSupportBatch);
      ask.mockImplementation(async (names) => new Map(names.map((n) => [n, VERDICTS.get(n) ?? VERDICTS.get('Odd Card')!])));
      const { store, rerender } = renderWithProviders(<Probe names={['Sol Ring', 'Tom Bombadil']} />, {
        webClient, preloadedState: disconnectedState,
      });
      await act(async () => vi.advanceTimersByTime(1000));
      expect(ask).not.toHaveBeenCalled();
      expect(screen.getByTestId('probe')).toHaveTextContent('none');

      act(() => {
        store.dispatch(server.Actions.updateStatus({ status: { state: WebsocketTypes.StatusEnum.LOGGED_IN, description: null } }));
      });
      await act(async () => vi.advanceTimersByTime(1000));
      expect(ask).toHaveBeenCalledWith(['Sol Ring', 'Tom Bombadil']);
      expect(screen.getByTestId('probe')).toHaveTextContent('Sol Ring,Tom Bombadil');

      rerender(<Probe names={['Sol Ring', 'Tom Bombadil', 'Odd Card']} />);
      await act(async () => vi.advanceTimersByTime(1000));
      expect(ask).toHaveBeenLastCalledWith(['Odd Card']);
      expect(screen.getByTestId('probe')).toHaveTextContent('Odd Card,Sol Ring,Tom Bombadil');
    });

    it('shows nothing when the server cannot answer', async () => {
      const webClient = createMockWebClient();
      vi.mocked(webClient.request.session.queryCardSupportBatch).mockResolvedValue(null);
      renderWithProviders(<Probe names={['Sol Ring']} />, { webClient });
      await act(async () => vi.advanceTimersByTime(1000));
      expect(screen.getByTestId('probe')).toHaveTextContent('none');
    });
  });
});
