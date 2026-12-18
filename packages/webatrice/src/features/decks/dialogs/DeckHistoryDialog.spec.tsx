import { act, fireEvent, screen } from '@testing-library/react';
import { create } from '@bufbuild/protobuf';
import { server } from '@cockatrice/datatrice';
import { DeckVersionInfoSchema, Response_ResponseCode } from '@cockatrice/sockatrice/generated';

import { connectedState, renderWithProviders } from '../../../__test-utils__';
import type { FlatDeck } from '../deckTree';
import { DeckHistoryDialog } from './DeckHistoryDialog';

const deck: FlatDeck = {
  id: 7, name: 'Burn', path: '', creationTime: 0, visibility: 'private', colorIdentity: 'UB',
};

function cod(cards: [string, number][]): string {
  return `<?xml version="1.0" encoding="UTF-8"?><cockatrice_deck version="1"><deckname>D</deckname><zone name="main">${cards
    .map(([name, number]) => `<card number="${number}" name="${name}"/>`)
    .join('')}</zone></cockatrice_deck>`;
}

const currentXml = cod([['Sol Ring', 1]]);

function version(versionNo: number, createdAt: bigint, createdByClientid: string, cards: [string, number][]) {
  return create(DeckVersionInfoSchema, { versionNo, createdAt, createdByClientid, content: cod(cards) });
}

const versions = [
  version(1, 1_700_000_000n, 'alice', [['Sol Ring', 3]]),
  version(3, 1_700_000_200n, 'carol', [['Sol Ring', 2]]),
  version(2, 1_700_000_100n, 'bob', [['Sol Ring', 1]]),
];

const versionRows = () => screen.getAllByRole('button', { name: /^Version \d/ });

function renderDialog() {
  const onRestored = vi.fn();
  const onClose = vi.fn();
  const rendered = renderWithProviders(
    <DeckHistoryDialog deck={deck} xml={currentXml} onRestored={onRestored} onClose={onClose} />,
    { preloadedState: connectedState },
  );
  return { ...rendered, onRestored, onClose };
}

function dispatchHistory(store: ReturnType<typeof renderDialog>['store'], list = versions) {
  act(() => {
    store.dispatch(server.Actions.deckHistoryListed({ deckId: deck.id, versions: list }));
  });
}

describe('DeckHistoryDialog', () => {
  it('requests the deck\'s history once on mount', () => {
    const { webClient } = renderDialog();
    expect(webClient.request.session.deckHistoryList).toHaveBeenCalledOnce();
    expect(webClient.request.session.deckHistoryList).toHaveBeenCalledWith(deck.id, undefined, expect.any(String));
  });

  it('lists versions newest first with their date and author', () => {
    const { store } = renderDialog();
    dispatchHistory(store);
    const rows = versionRows();
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveTextContent('Version 3');
    expect(rows[0]).toHaveTextContent('carol');
    expect(rows[1]).toHaveTextContent('Version 2');
    expect(rows[1]).toHaveTextContent('bob');
    expect(rows[2]).toHaveTextContent('Version 1');
    expect(rows[2]).toHaveTextContent('alice');
    expect(rows[0]).toHaveTextContent(new Date(1_700_000_200 * 1000).toLocaleString());
  });

  it('shows the selected version\'s diff against the current deck', () => {
    const { store } = renderDialog();
    dispatchHistory(store);
    // Newest version is selected first: 1 copy now, 2 in version 3.
    expect(screen.getByText('Sol Ring')).toBeInTheDocument();
    expect(screen.getByText('(+1)')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Version 1/ }));
    expect(screen.getByText('(+2)')).toBeInTheDocument();
  });

  it('restores the selected version after confirmation', () => {
    const { store, webClient, onRestored, onClose } = renderDialog();
    dispatchHistory(store);
    fireEvent.click(screen.getByRole('button', { name: /Version 1/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Restore' }));
    expect(screen.getByText('Restore this version?')).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole('button', { name: 'Restore' }).at(-1)!);
    expect(webClient.request.session.deckUpdate).toHaveBeenCalledWith(
      deck.id, versions[0].content, undefined, 'UB', expect.any(Function),
    );

    act(() => {
      vi.mocked(webClient.request.session.deckUpdate).mock.calls.at(-1)![4]!(null);
    });
    expect(onRestored).toHaveBeenCalledWith(deck.id, versions[0].content);
    expect(onClose).toHaveBeenCalled();
  });

  it('shows the error and stays open when a restore fails', () => {
    const { store, webClient, onRestored, onClose } = renderDialog();
    dispatchHistory(store);
    fireEvent.click(screen.getByRole('button', { name: 'Restore' }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Restore' }).at(-1)!);
    act(() => {
      vi.mocked(webClient.request.session.deckUpdate).mock.calls.at(-1)![4]!({
        responseCode: Response_ResponseCode.RespInternalError,
      });
    });
    expect(screen.getByRole('alert')).toHaveTextContent('Couldn’t restore this version. Please try again.');
    expect(screen.getByText('Version history')).toBeInTheDocument();
    expect(onRestored).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('shows an empty state when the deck has no versions', () => {
    const { store } = renderDialog();
    dispatchHistory(store, []);
    expect(screen.getByText('This deck has no saved versions yet.')).toBeInTheDocument();
  });

  it('shows a failure for this deck and re-requests on retry', () => {
    const { store, webClient } = renderDialog();
    const requestId = vi.mocked(webClient.request.session.deckHistoryList).mock.calls.at(-1)![2];
    act(() => {
      store.dispatch(server.Actions.sessionCommandFailed({
        command: 'deckHistoryList', target: String(deck.id), responseCode: Response_ResponseCode.RespInternalError, requestId,
      }));
    });
    expect(screen.getByRole('alert')).toHaveTextContent('Couldn’t load this deck’s version history.');
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(webClient.request.session.deckHistoryList).toHaveBeenCalledTimes(2);
  });

  it('ignores a failure aimed at another deck', () => {
    const { store } = renderDialog();
    act(() => {
      store.dispatch(server.Actions.sessionCommandFailed({
        command: 'deckHistoryList', target: '99', responseCode: Response_ResponseCode.RespInternalError,
      }));
    });
    expect(screen.queryByText('Couldn’t load this deck’s version history.')).toBeNull();
    expect(screen.getByText('Loading versions…')).toBeInTheDocument();
  });
});
