import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { create } from '@bufbuild/protobuf';
import { server } from '@autotrice/data';
import { makeGameEntry, makeGameInfo } from '@autotrice/data/testing';
import {
  Response_DeckListSchema,
  Response_DeckShareCreateSchema,
  Response_ResponseCode,
  ServerInfo_DeckStorage_FileSchema,
  ServerInfo_DeckStorage_FolderSchema,
  ServerInfo_DeckStorage_TreeItemSchema,
} from '@autotrice/sockatrice/generated';
import { WebsocketTypes } from '@autotrice/sockatrice/types';
import userEvent from '@testing-library/user-event';
import { useLocation, useNavigate } from 'react-router-dom';

import { ShortcutProvider } from '@app/feature-widgets/shortcuts';

import { createMockWebClient, renderWithProviders, connected31State, connectedState, disconnectedState } from '../../__test-utils__';
import { testI18n } from '../../__test-utils__/renderWithProviders';
import Decks from './Decks';
import decksText from './Decks.i18n.json';
import { GuestDecksNotice } from './components/list/DeckListStates';
import { DECK_DRAG_TYPE } from './components/list/DeckTile';
import toolbarText from './components/list/DeckGridToolbar.i18n.json';
import type { DecksLocationState } from './deckShortcuts';
import { fetchDraftableSets, fetchPrereleaseSets } from './prerelease/setPool';

// The selection bar's copy is the only decks/toolbar text these specs assert on, so load just that subset.
testI18n.addResourceBundle('en-US', 'translation', {
  Decks: { selection: decksText.Decks.selection },
  DeckGridToolbar: { selection: toolbarText.DeckGridToolbar.selection },
  DeleteDeckDialog: { message: '{name} will be permanently removed.' },
}, true, true);

const prefetchMocks = vi.hoisted(() => ({
  hook: vi.fn(() => vi.fn()),
}));

vi.mock('../../RoutePrefetch', () => ({
  useDeckEditorRoutePrefetch: prefetchMocks.hook,
}));

// The dialog fetches its set list through prerelease/setPool: mock that path with the same
// functions the specs below assert on, so both the calls and their mocks line up.
const setPoolMocks = vi.hoisted(() => ({
  fetchPrereleaseSets: vi.fn(async () => [{ code: 'tst', name: 'Test Set', releasedAt: '2020-01-01' }]),
  fetchDraftableSets: vi.fn(async () => [{ code: 'tst', name: 'Test Set', releasedAt: '2020-01-01' }]),
}));

vi.mock('./prerelease/setPool', async (importOriginal) => ({
  ...await importOriginal<typeof import('./prerelease/setPool')>(),
  fetchPrereleaseSets: setPoolMocks.fetchPrereleaseSets,
  fetchDraftableSets: setPoolMocks.fetchDraftableSets,
}));

// Piece 2 coverage: smoke-test the new MyDecks list. Full RTL
// coverage (create/delete flows, useReduxEffect navigation) lives in
// integration tests to be added alongside Piece 3.
describe('Decks (MyDecks page)', () => {
  it('registers deck editor idle prefetch on mount', () => {
    renderWithProviders(<Decks />, { preloadedState: connectedState });
    expect(prefetchMocks.hook).toHaveBeenCalled();
  });

  it('renders the page header + New Deck button when connected', () => {
    renderWithProviders(<Decks />, { preloadedState: connectedState });
    expect(screen.getByRole('heading', { name: 'Decks.list.title' })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /Decks.list.newDeck/ }).length).toBeGreaterThan(0);
  });

  it('shows the loading state while backendDecks is null', () => {
    renderWithProviders(<Decks />, { preloadedState: connectedState });
    expect(screen.getByText('Decks.list.loading')).toBeInTheDocument();
  });

  it('replaces the spinner with the failure reason when the deck list fails', () => {
    const { store } = renderWithProviders(<Decks />, { preloadedState: connectedState });
    act(() => {
      store.dispatch(server.Actions.deckListFailed({
        responseCode: Response_ResponseCode.RespNotConnected,
        failure: WebsocketTypes.CommandFailure.Timeout,
      }));
    });
    expect(screen.queryByText('Decks.list.loading')).not.toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('CommandFailure.timeout');
  });

  it('shows the generic list error for a server rejection, and Retry re-requests the list', () => {
    const { store, webClient } = renderWithProviders(<Decks />, { preloadedState: connectedState });
    vi.mocked(webClient.request.session.deckList).mockClear();
    act(() => {
      store.dispatch(server.Actions.deckListFailed({ responseCode: Response_ResponseCode.RespInternalError }));
    });
    expect(screen.getByRole('alert')).toHaveTextContent('Decks.listError');

    fireEvent.click(screen.getByRole('button', { name: /Decks.retry/ }));
    expect(webClient.request.session.deckList).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Decks.list.loading')).toBeInTheDocument();
  });

  it('still renders the page shell when disconnected (AuthGuard does not blank the page)', () => {
    renderWithProviders(<Decks />, { preloadedState: disconnectedState });
    expect(screen.getByRole('heading', { name: 'Decks.list.title' })).toBeInTheDocument();
  });
});

describe('Decks sharing (Servatrice 3.1)', () => {
  const storage = create(Response_DeckListSchema, {
    root: create(ServerInfo_DeckStorage_FolderSchema, {
      items: [
        create(ServerInfo_DeckStorage_TreeItemSchema, {
          id: 3, name: 'Burn', file: create(ServerInfo_DeckStorage_FileSchema, { creationTime: 1, isPublic: true }),
        }),
        create(ServerInfo_DeckStorage_TreeItemSchema, {
          name: 'Cube',
          folder: create(ServerInfo_DeckStorage_FolderSchema, {
            items: [
              create(ServerInfo_DeckStorage_TreeItemSchema, { id: 4, name: 'Elves', file: create(ServerInfo_DeckStorage_FileSchema, {}) }),
            ],
          }),
        }),
      ],
    }),
  });

  function deckAction(item: string, index = 0) {
    fireEvent.click(screen.getAllByRole('button', { name: 'DeckActionsMenu.more' })[index]);
    fireEvent.click(screen.getByRole('menuitem', { name: item }));
  }

  function folderAction(folder: string, item: string) {
    fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${folder}`) }));
    fireEvent.click(screen.getByRole('button', { name: 'DeckGridToolbar.folderActions' }));
    fireEvent.click(screen.getByRole('menuitem', { name: item }));
  }

  function renderLoaded(preloadedState = connected31State, deckList = storage) {
    const rendered = renderWithProviders(<Decks />, { preloadedState });
    act(() => {
      rendered.store.dispatch(server.Actions.backendDecks({ deckList }));
    });
    return rendered;
  }

  it('shares a stored deck by id under desktop\'s default name', async () => {
    const { webClient } = renderLoaded();
    deckAction('DeckActionsMenu.share');
    expect(screen.getByRole('textbox', { name: 'DeckSharing.nameLabel' })).toHaveValue('DeckSharing.defaultDecksName');
    fireEvent.click(screen.getByRole('button', { name: /DeckSharing.create/ }));
    await waitFor(() => expect(webClient.request.session.deckShareCreate).toHaveBeenCalledWith({
      name: 'DeckSharing.defaultDecksName',
      items: [{ deckId: 3 }],
    }, expect.any(String)));
  });

  it('drops a share answered after the dialog was cancelled: nothing is copied', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const { store, webClient } = renderLoaded();
    deckAction('DeckActionsMenu.share');
    fireEvent.click(screen.getByRole('button', { name: /DeckSharing.create/ }));
    await waitFor(() => expect(webClient.request.session.deckShareCreate).toHaveBeenCalled());
    fireEvent.click(screen.getByRole('button', { name: 'DeckSharing.cancel' }));

    await act(async () => {
      store.dispatch(server.Actions.deckShareCreated({
        requestId: vi.mocked(webClient.request.session.deckShareCreate).mock.calls.at(-1)![1],
        share: create(Response_DeckShareCreateSchema, { token: 'late' }),
      }));
    });
    expect(writeText).not.toHaveBeenCalled();
  });

  it('shares a folder\'s decks by path', async () => {
    const { webClient } = renderLoaded();
    folderAction('Cube', 'DeckGridToolbar.shareFolder');
    fireEvent.click(screen.getByRole('button', { name: /DeckSharing.create/ }));
    await waitFor(() => expect(webClient.request.session.deckShareCreate).toHaveBeenCalledWith({
      name: 'DeckSharing.defaultDecksName',
      folderPath: 'Cube',
    }, expect.any(String)));
  });

  it('shares a hand-picked set of the folder\'s decks in one link', async () => {
    const several = create(Response_DeckListSchema, {
      root: create(ServerInfo_DeckStorage_FolderSchema, {
        items: [
          create(ServerInfo_DeckStorage_TreeItemSchema, {
            name: 'Cube',
            folder: create(ServerInfo_DeckStorage_FolderSchema, {
              items: [
                create(ServerInfo_DeckStorage_TreeItemSchema, {
                  id: 4, name: 'Elves', file: create(ServerInfo_DeckStorage_FileSchema, { creationTime: 1 }),
                }),
                create(ServerInfo_DeckStorage_TreeItemSchema, {
                  id: 6, name: 'Goblins', file: create(ServerInfo_DeckStorage_FileSchema, { creationTime: 2 }),
                }),
              ],
            }),
          }),
        ],
      }),
    });
    const { webClient } = renderLoaded(connected31State, several);
    folderAction('Cube', 'DeckGridToolbar.shareSelectedDecks');
    expect(screen.getByRole('checkbox', { name: 'Elves' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Goblins' })).toBeChecked();

    fireEvent.click(screen.getByRole('button', { name: /DeckSharing.create/ }));
    await waitFor(() => expect(webClient.request.session.deckShareCreate).toHaveBeenCalledWith({
      name: 'DeckSharing.defaultDecksName',
      items: [{ deckId: 6 }, { deckId: 4 }],
    }, expect.any(String)));
    expect(webClient.request.session.deckShareCreate).toHaveBeenCalledOnce();
  });

  it('publishes and unpublishes, and reports a rejected change', () => {
    const { webClient, store } = renderLoaded();
    expect(screen.getByText('DeckSharing.public')).toBeInTheDocument();
    deckAction('DeckActionsMenu.makePrivate');
    folderAction('Cube', 'DeckGridToolbar.makeFolderPublic');
    expect(vi.mocked(webClient.request.session.deckSetVisibility).mock.calls).toEqual([
      [{ deckId: 3, isPublic: false }],
      [{ folderPath: 'Cube', isPublic: true }],
    ]);

    act(() => {
      store.dispatch(server.Actions.sessionCommandFailed({ command: 'deckSetVisibility', target: 'Cube', responseCode: 11 }));
    });
    expect(screen.getByText('DeckSharing.visibilityFailed')).toBeInTheDocument();
  });

  it('lists the user\'s share links on request', () => {
    const { webClient } = renderLoaded();
    fireEvent.click(screen.getByRole('button', { name: /DeckShareLinks.open/ }));
    expect(webClient.request.session.deckShareListMine).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('dialog', { name: 'DeckShareLinks.title' })).toBeInTheDocument();
  });

  it('offers none of it on a 3.0 server', () => {
    renderLoaded(connectedState);
    fireEvent.click(screen.getAllByRole('button', { name: 'DeckActionsMenu.more' })[0]);
    expect(screen.getByRole('menuitem', { name: 'DeckActionsMenu.rename' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'DeckActionsMenu.share' })).toBeNull();
    expect(screen.queryByRole('menuitem', { name: /DeckActionsMenu.make/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /DeckShareLinks.open/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /OpenShareLink.open/ })).toBeNull();
  });
});

describe('Decks version history', () => {
  const storage = create(Response_DeckListSchema, {
    root: create(ServerInfo_DeckStorage_FolderSchema, {
      items: [
        create(ServerInfo_DeckStorage_TreeItemSchema, {
          id: 3, name: 'Burn', file: create(ServerInfo_DeckStorage_FileSchema, { creationTime: 1 }),
        }),
      ],
    }),
  });
  const deckXml = '<?xml version="1.0"?><cockatrice_deck version="1"><deckname>Burn</deckname>'
    + '<zone name="main"><card number="1" name="Sol Ring"/></zone></cockatrice_deck>';

  function renderStorage(preloadedState = connectedState) {
    const rendered = renderWithProviders(<Decks />, { preloadedState });
    act(() => {
      rendered.store.dispatch(server.Actions.backendDecks({ deckList: storage }));
    });
    return rendered;
  }

  it('opens the history dialog for the deck whose menu was used', async () => {
    const { store, webClient } = renderStorage();
    // Let the list's async summary load settle, then provide the deck document it asked for.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    act(() => {
      store.dispatch(server.Actions.deckDownloaded({ deckId: 3, deck: deckXml }));
    });
    fireEvent.click(screen.getByRole('button', { name: 'DeckActionsMenu.more' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'DeckActionsMenu.history' }));
    expect(screen.getByRole('dialog', { name: 'Version history' })).toBeInTheDocument();
    expect(webClient.request.session.deckHistoryList).toHaveBeenCalledWith(3, undefined, expect.any(String));
  });

  it('offers no history item while disconnected', () => {
    renderStorage(disconnectedState);
    fireEvent.click(screen.getByRole('button', { name: 'DeckActionsMenu.more' }));
    expect(screen.queryByRole('menuitem', { name: 'DeckActionsMenu.history' })).toBeNull();
  });
});

describe('Decks storage editing', () => {
  const storage = create(Response_DeckListSchema, {
    root: create(ServerInfo_DeckStorage_FolderSchema, {
      items: [
        create(ServerInfo_DeckStorage_TreeItemSchema, {
          id: 3, name: 'Burn', file: create(ServerInfo_DeckStorage_FileSchema, { creationTime: 1 }),
        }),
      ],
    }),
  });
  const deckXml = '<?xml version="1.0"?><cockatrice_deck version="1"><deckname>Burn</deckname>'
    + '<zone name="main"><card number="1" name="Sol Ring"/></zone></cockatrice_deck>';

  async function renderStorage() {
    const rendered = renderWithProviders(<Decks />, { preloadedState: connectedState });
    act(() => {
      rendered.store.dispatch(server.Actions.backendDecks({ deckList: storage }));
    });
    // Let the list's async summary load settle, then provide the deck document it asked for.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    act(() => {
      rendered.store.dispatch(server.Actions.deckDownloaded({ deckId: 3, deck: deckXml }));
    });
    return rendered;
  }

  it('opens the playmat dialog for a stored deck', async () => {
    await renderStorage();
    fireEvent.click(screen.getByRole('button', { name: 'DeckActionsMenu.more' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'DeckActionsMenu.setPlaymat' }));
    expect(await screen.findByRole('dialog', { name: 'DeckPlaymat.title' })).toBeInTheDocument();
  });

  it.each([
    ['rename', 'DeckActionsMenu.rename'],
    ['tags', 'DeckActionsMenu.editTags'],
    ['banner', 'DeckActionsMenu.setBanner'],
  ])('keeps %s on the storage edit dialog', async (kind, entry) => {
    await renderStorage();
    fireEvent.click(screen.getByRole('button', { name: 'DeckActionsMenu.more' }));
    fireEvent.click(screen.getByRole('menuitem', { name: entry }));
    expect(screen.getByRole('dialog', { name: `DeckStorageEditDialog.title.${kind}` })).toBeInTheDocument();
  });
});

describe('Decks shortcuts', () => {
  it('opens the create dialog on New Deck (Ctrl+Alt+N) and the import dialog on Load Deck (Ctrl+O)', async () => {
    const user = userEvent.setup();
    renderWithProviders(<ShortcutProvider><Decks /></ShortcutProvider>, { preloadedState: connectedState, route: '/decks' });

    await user.keyboard('{Control>}{Alt>}n{/Alt}{/Control}');
    expect(screen.getByRole('dialog', { name: 'CreateDeckDialog.title' })).toBeInTheDocument();
    await user.keyboard('{Escape}');

    await user.keyboard('{Control>}o{/Control}');
    expect(screen.getByRole('dialog', { name: 'ImportDeckDialog.title' })).toBeInTheDocument();
  });

  it('keeps the open dialog when the other dialog\'s shortcut is pressed', async () => {
    const user = userEvent.setup();
    renderWithProviders(<ShortcutProvider><Decks /></ShortcutProvider>, { preloadedState: connectedState, route: '/decks' });

    await user.keyboard('{Control>}{Alt>}n{/Alt}{/Control}');
    await user.keyboard('{Control>}o{/Control}');

    expect(screen.getByRole('dialog', { name: 'CreateDeckDialog.title' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'ImportDeckDialog.title', hidden: true })).toBeNull();
  });

  it('opens the dialog the editor asked for on arrival', async () => {
    function EditorShortcut() {
      const navigate = useNavigate();
      const state: DecksLocationState = { open: 'import' };
      return <button type="button" onClick={() => navigate('/decks', { state })}>Load deck</button>;
    }
    renderWithProviders(<><EditorShortcut /><Decks /></>, { preloadedState: connectedState, route: '/decks' });
    expect(screen.queryByRole('dialog')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Load deck' }));
    expect(await screen.findByRole('dialog', { name: 'ImportDeckDialog.title' })).toBeInTheDocument();
  });

  it.each([
    ['a navigation asking for a dialog', { pathname: '/decks' }, { state: { open: 'import' } }, 'ImportDeckDialog.title'],
    ['an event link', { pathname: '/decks', search: '?prereleaseEvent=5' }, undefined, 'PrereleaseDeckDialog.title'],
  ])('keeps the open dialog on %s', async (_label, to, options, other) => {
    const user = userEvent.setup();
    function Arrive() {
      const navigate = useNavigate();
      return <button type="button" onClick={() => navigate(to, options)}>Arrive</button>;
    }
    renderWithProviders(
      <ShortcutProvider><Arrive /><Decks /></ShortcutProvider>,
      { preloadedState: connectedState, route: '/decks' },
    );
    await user.keyboard('{Control>}{Alt>}n{/Alt}{/Control}');

    fireEvent.click(screen.getByRole('button', { name: 'Arrive', hidden: true }));

    expect(screen.getByRole('dialog', { name: 'CreateDeckDialog.title' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: other, hidden: true })).toBeNull();
  });
});

describe('Decks dialogs waiting for a deck document', () => {
  const storage = create(Response_DeckListSchema, {
    root: create(ServerInfo_DeckStorage_FolderSchema, {
      items: [
        create(ServerInfo_DeckStorage_TreeItemSchema, {
          id: 3, name: 'Burn', file: create(ServerInfo_DeckStorage_FileSchema, { creationTime: 1 }),
        }),
        create(ServerInfo_DeckStorage_TreeItemSchema, { name: 'Cube', folder: create(ServerInfo_DeckStorage_FolderSchema, {}) }),
      ],
    }),
  });
  const deckXml = '<?xml version="1.0"?><cockatrice_deck version="1"><deckname>Burn</deckname></cockatrice_deck>';

  function Arrivals() {
    const navigate = useNavigate();
    const { pathname } = useLocation();
    const state: DecksLocationState = { open: 'import' };
    return (
      <>
        <button type="button" onClick={() => navigate('/decks', { state })}>Ask for import</button>
        <button type="button" onClick={() => navigate('/decks?prereleaseEvent=5&game=9')}>Follow event link</button>
        <output data-testid="path">{pathname}</output>
      </>
    );
  }

  async function renderStorage() {
    const user = userEvent.setup();
    const rendered = renderWithProviders(
      <ShortcutProvider><Arrivals /><Decks /></ShortcutProvider>,
      { preloadedState: connectedState, route: '/decks' },
    );
    const listDecks = () => act(() => {
      rendered.store.dispatch(server.Actions.backendDecks({ deckList: storage }));
    });
    listDecks();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    const openFromMenu = async (entry: string) => {
      await user.click(screen.getByRole('button', { name: 'DeckActionsMenu.more' }));
      await user.click(screen.getByRole('menuitem', { name: entry }));
    };
    const loadDocument = () => act(() => {
      rendered.store.dispatch(server.Actions.deckDownloaded({ deckId: 3, deck: deckXml }));
    });
    return { user, openFromMenu, loadDocument, listDecks };
  }

  it('disables History until the document has loaded, so it cannot pop up later', async () => {
    const { user, openFromMenu, loadDocument } = await renderStorage();
    await openFromMenu('DeckActionsMenu.history');
    loadDocument();
    expect(screen.queryByRole('dialog', { name: 'Version history', hidden: true })).toBeNull();

    // The menu stayed open on the disabled item; now that the document is here it works.
    await user.click(screen.getByRole('menuitem', { name: 'DeckActionsMenu.history' }));
    expect(screen.getByRole('dialog', { name: 'Version history' })).toBeInTheDocument();
  });

  it.each([
    ['DeckActionsMenu.history', 'Version history'],
    ['DeckActionsMenu.rename', 'DeckStorageEditDialog.title.rename'],
  ])('drops the waiting dialog from %s when the folder changes', async (entry, title) => {
    const { user, openFromMenu, loadDocument, listDecks } = await renderStorage();
    loadDocument();
    await openFromMenu(entry);
    fireEvent.click(screen.getByRole('button', { name: 'Decks.list.refreshLabel', hidden: true }));
    listDecks();

    await user.click(screen.getByRole('button', { name: /^Cube/ }));
    loadDocument();

    expect(screen.queryByRole('dialog', { name: title, hidden: true })).toBeNull();
  });

  it.each([
    ['DeckActionsMenu.history', 'Version history'],
    ['DeckActionsMenu.rename', 'DeckStorageEditDialog.title.rename'],
  ])('keeps the dialog on screen from %s when a link or a navigation arrives', async (entry, title) => {
    const { openFromMenu, loadDocument } = await renderStorage();
    loadDocument();
    await openFromMenu(entry);

    fireEvent.click(screen.getByRole('button', { name: 'Ask for import', hidden: true }));
    fireEvent.click(screen.getByRole('button', { name: 'Follow event link', hidden: true }));

    expect(screen.getByRole('dialog', { name: title })).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'ImportDeckDialog.title', hidden: true })).toBeNull();
    expect(screen.queryByRole('dialog', { name: 'PrereleaseDeckDialog.title', hidden: true })).toBeNull();
  });

  it('does not send decks back to the lobby of an event link whose kit was never shown', async () => {
    const { user } = await renderStorage();
    await user.keyboard('{Control>}{Alt>}n{/Alt}{/Control}');
    fireEvent.click(screen.getByRole('button', { name: 'Follow event link', hidden: true }));
    await user.keyboard('{Escape}');

    await user.click(screen.getByRole('button', { name: 'DeckTile.open' }));

    expect(screen.getByTestId('path')).toHaveTextContent('/deck/3');
  });

  it('sends decks back to the lobby once the event kit has been shown', async () => {
    await renderStorage();
    fireEvent.click(screen.getByRole('button', { name: 'Follow event link' }));
    expect(screen.getByRole('dialog', { name: 'PrereleaseDeckDialog.title' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'DeckTile.open', hidden: true }));

    expect(screen.getByTestId('path')).toHaveTextContent('/game/9');
  });

  it.each([
    ['DeckActionsMenu.history', 'Version history'],
    ['DeckActionsMenu.rename', 'DeckStorageEditDialog.title.rename'],
  ])('lets a shortcut through once a refresh drops the document under %s', async (entry, title) => {
    const { user, openFromMenu, loadDocument } = await renderStorage();
    loadDocument();
    await openFromMenu(entry);
    expect(screen.getByRole('dialog', { name: title })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Decks.list.refreshLabel', hidden: true }));
    expect(screen.queryByRole('dialog')).toBeNull();

    await user.keyboard('{Control>}o{/Control}');
    expect(screen.getByRole('dialog', { name: 'ImportDeckDialog.title' })).toBeInTheDocument();
  });
});

describe('Decks delete focus', () => {
  const storage = create(Response_DeckListSchema, {
    root: create(ServerInfo_DeckStorage_FolderSchema, {
      items: [
        create(ServerInfo_DeckStorage_TreeItemSchema, { id: 3, name: 'Burn', file: create(ServerInfo_DeckStorage_FileSchema, {}) }),
        create(ServerInfo_DeckStorage_TreeItemSchema, { id: 5, name: 'Tron', file: create(ServerInfo_DeckStorage_FileSchema, {}) }),
      ],
    }),
  });

  it('moves focus to the next deck once the server drops the deleted one, not to the page', async () => {
    const user = userEvent.setup();
    const { store } = renderWithProviders(<Decks />, { preloadedState: connectedState });
    act(() => {
      store.dispatch(server.Actions.backendDecks({ deckList: storage }));
    });
    const [burnMenu] = screen.getAllByRole('button', { name: 'DeckActionsMenu.more' });
    await user.click(burnMenu);
    await user.click(screen.getByRole('menuitem', { name: 'DeckActionsMenu.delete' }));
    await user.click(screen.getByRole('button', { name: 'Common.action.delete' }));
    expect(burnMenu).toHaveFocus();

    act(() => {
      store.dispatch(server.Actions.deckDelete({ deckId: 3 }));
    });
    expect(screen.getAllByRole('button', { name: 'DeckActionsMenu.more' })).toHaveLength(1);
    expect(document.activeElement?.closest('[data-deck-id]')).toHaveAttribute('data-deck-id', '5');
  });

  it('opens the event kit when an event lobby links here, asking the server for the pool first', async () => {
    const { webClient } = renderWithProviders(<Decks />, { preloadedState: connectedState, route: '/decks?prereleaseEvent=5&game=1' });
    expect(await screen.findByRole('heading', { name: 'PrereleaseDeckDialog.title' })).toBeInTheDocument();
    expect(webClient.request.session.prereleasePoolGet).toHaveBeenCalledWith(5);
  });

  it('opens the sidebar prerelease kit in Commander mode while in a sealed Commander event', async () => {
    vi.mocked(fetchDraftableSets).mockClear();
    vi.mocked(fetchPrereleaseSets).mockClear();
    const eventLobby = makeGameEntry({ info: makeGameInfo({ gameId: 9, prereleaseEvent: true, sealedCommander: true }) });
    renderWithProviders(<Decks />, {
      preloadedState: { ...connectedState, games: { games: { 9: eventLobby }, pings: {} } },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Decks.list.newPrereleaseDeck' }));

    expect(await screen.findByRole('heading', { name: 'PrereleaseDeckDialog.title' })).toBeInTheDocument();
    expect(fetchDraftableSets).toHaveBeenCalled();
    expect(fetchPrereleaseSets).not.toHaveBeenCalled();
  });

  it('opens the sidebar prerelease kit as a plain kit outside a sealed Commander event', async () => {
    vi.mocked(fetchDraftableSets).mockClear();
    vi.mocked(fetchPrereleaseSets).mockClear();
    const eventLobby = makeGameEntry({ info: makeGameInfo({ gameId: 9, prereleaseEvent: true }) });
    renderWithProviders(<Decks />, {
      preloadedState: { ...connectedState, games: { games: { 9: eventLobby }, pings: {} } },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Decks.list.newPrereleaseDeck' }));

    expect(await screen.findByRole('heading', { name: 'PrereleaseDeckDialog.title' })).toBeInTheDocument();
    expect(fetchPrereleaseSets).toHaveBeenCalled();
    expect(fetchDraftableSets).not.toHaveBeenCalled();
  });

  it('counts a sealed Commander game even when the user only spectates', async () => {
    vi.mocked(fetchDraftableSets).mockClear();
    vi.mocked(fetchPrereleaseSets).mockClear();
    const watched = makeGameEntry({
      spectator: true,
      info: makeGameInfo({ gameId: 9, prereleaseEvent: true, sealedCommander: true }),
    });
    renderWithProviders(<Decks />, {
      preloadedState: { ...connectedState, games: { games: { 9: watched }, pings: {} } },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Decks.list.newPrereleaseDeck' }));

    expect(await screen.findByRole('heading', { name: 'PrereleaseDeckDialog.title' })).toBeInTheDocument();
    expect(fetchDraftableSets).toHaveBeenCalled();
    expect(fetchPrereleaseSets).not.toHaveBeenCalled();
  });

  it.each([
    ['an older event is sealed Commander', 4, false],
    ['the latest event is sealed Commander', 12, true],
  ] as const)('with several events, any sealed Commander event decides: %s', async (_label, latestId, latestCommander) => {
    vi.mocked(fetchDraftableSets).mockClear();
    vi.mocked(fetchPrereleaseSets).mockClear();
    const older = makeGameEntry({
      info: makeGameInfo({ gameId: 3, prereleaseEvent: true, sealedCommander: !latestCommander }),
    });
    const latest = makeGameEntry({
      info: makeGameInfo({ gameId: latestId, prereleaseEvent: true, sealedCommander: latestCommander }),
    });
    renderWithProviders(<Decks />, {
      preloadedState: { ...connectedState, games: { games: { 3: older, [latestId]: latest }, pings: {} } },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Decks.list.newPrereleaseDeck' }));

    expect(await screen.findByRole('heading', { name: 'PrereleaseDeckDialog.title' })).toBeInTheDocument();
    expect(fetchDraftableSets).toHaveBeenCalled();
    expect(fetchPrereleaseSets).not.toHaveBeenCalled();
  });

  // The store fallback must not displace the explicit links: each still opens the Commander builder
  // with no played sealed Commander event in the store. The ?game= lobby is not a prerelease event,
  // so only the link itself can pick Commander mode.
  it.each([
    ['?sealedCommander=1', false, '/decks?sealedCommander=1'],
    ['?game=<sealed Commander game>', true, '/decks?game=1'],
  ] as const)('still opens the sidebar prerelease kit in Commander mode from %s', async (_label, withGame, route) => {
    vi.mocked(fetchDraftableSets).mockClear();
    vi.mocked(fetchPrereleaseSets).mockClear();
    const gameEntries = withGame
      ? { 1: makeGameEntry({ info: makeGameInfo({ gameId: 1, sealedCommander: true }) }) }
      : {};
    renderWithProviders(<Decks />, {
      preloadedState: { ...connectedState, games: { games: gameEntries, pings: {} } },
      route,
    });
    fireEvent.click(screen.getByRole('button', { name: 'Decks.list.newPrereleaseDeck' }));

    expect(await screen.findByRole('heading', { name: 'PrereleaseDeckDialog.title' })).toBeInTheDocument();
    expect(fetchDraftableSets).toHaveBeenCalled();
    expect(fetchPrereleaseSets).not.toHaveBeenCalled();
  });

  it('ignores a malformed event link', () => {
    const { webClient } = renderWithProviders(<Decks />, { preloadedState: connectedState, route: '/decks?prereleaseEvent=x' });
    expect(screen.queryByRole('heading', { name: 'PrereleaseDeckDialog.title' })).toBeNull();
    expect(webClient.request.session.prereleasePoolGet).not.toHaveBeenCalled();
  });
});

describe('Decks prerelease commander mode', () => {
  interface GameSpec {
    gameId: number;
    sealedCommander?: boolean;
  }

  function renderDecks({ gameSpecs = [], route = '/decks' }: { gameSpecs?: GameSpec[]; route?: string } = {}) {
    // Start from connectedState and set the game entries on top, so the rest of the games slice
    // (pings and anything joinedGame reads) stays as the store normally has it.
    const games = connectedState.games ?? { games: {}, pings: {} };
    const entries = Object.fromEntries(gameSpecs.map(({ gameId, sealedCommander = false }) => [
      gameId,
      makeGameEntry({ info: makeGameInfo({ gameId, sealedCommander }) }),
    ]));
    return renderWithProviders(<Decks />, {
      preloadedState: { ...connectedState, games: { ...games, games: { ...games.games, ...entries } } },
      route,
    });
  }

  function openNewPrerelease() {
    fireEvent.click(screen.getByRole('button', { name: /Decks.list.newPrereleaseDeck/ }));
  }

  beforeEach(() => {
    setPoolMocks.fetchPrereleaseSets.mockClear();
    setPoolMocks.fetchDraftableSets.mockClear();
  });

  it('opens the Commander builder from the sidebar while a sealed-Commander event is active', async () => {
    renderDecks({ gameSpecs: [{ gameId: 1, sealedCommander: true }] });
    openNewPrerelease();
    expect(await screen.findByText('PrereleaseDeckDialog.introCommander')).toBeInTheDocument();
    expect(setPoolMocks.fetchDraftableSets).toHaveBeenCalled();
    expect(setPoolMocks.fetchPrereleaseSets).not.toHaveBeenCalled();
  });

  it('opens the normal kit from the sidebar without a sealed-Commander game or params', async () => {
    renderDecks();
    openNewPrerelease();
    expect(await screen.findByText('PrereleaseDeckDialog.intro')).toBeInTheDocument();
    expect(setPoolMocks.fetchPrereleaseSets).toHaveBeenCalled();
    expect(setPoolMocks.fetchDraftableSets).not.toHaveBeenCalled();
  });

  it.each([
    ['an older event is sealed Commander', [{ gameId: 1, sealedCommander: true }, { gameId: 2, sealedCommander: false }]],
    ['a newer event is sealed Commander', [{ gameId: 1, sealedCommander: false }, { gameId: 2, sealedCommander: true }]],
  ] as const)('opens Commander mode when any sealed-Commander game is in the store: %s', async (_label, gameSpecs) => {
    renderDecks({ gameSpecs: [...gameSpecs] });
    openNewPrerelease();
    expect(await screen.findByText('PrereleaseDeckDialog.introCommander')).toBeInTheDocument();
    expect(setPoolMocks.fetchDraftableSets).toHaveBeenCalled();
    expect(setPoolMocks.fetchPrereleaseSets).not.toHaveBeenCalled();
  });

  it.each([
    ['?sealedCommander=1', [], '/decks?sealedCommander=1'],
    ['?game=<sealed-Commander game>', [{ gameId: 1, sealedCommander: true }], '/decks?game=1'],
  ] as const)('still opens Commander mode from %s', async (_label, gameSpecs, route) => {
    renderDecks({ gameSpecs: [...gameSpecs], route });
    openNewPrerelease();
    expect(await screen.findByText('PrereleaseDeckDialog.introCommander')).toBeInTheDocument();
    expect(setPoolMocks.fetchDraftableSets).toHaveBeenCalled();
    expect(setPoolMocks.fetchPrereleaseSets).not.toHaveBeenCalled();
  });

  it.each([
    ['an event link', '/decks?prereleaseEvent=5'],
    ['a draft pool link', '/decks?draftPool=5'],
  ])('does not let the sidebar fallback override %s', async (_label, route) => {
    renderDecks({ gameSpecs: [{ gameId: 1, sealedCommander: true }], route });
    expect(await screen.findByText('PrereleaseDeckDialog.intro')).toBeInTheDocument();
    expect(setPoolMocks.fetchPrereleaseSets).toHaveBeenCalled();
    expect(setPoolMocks.fetchDraftableSets).not.toHaveBeenCalled();
  });
});

describe('Decks multi-select', () => {
  function deckItem(id: number, name: string, creationTime: number) {
    return create(ServerInfo_DeckStorage_TreeItemSchema, {
      id, name, file: create(ServerInfo_DeckStorage_FileSchema, { creationTime, colorIdentity: 'W' }),
    });
  }

  const storage = create(Response_DeckListSchema, {
    root: create(ServerInfo_DeckStorage_FolderSchema, {
      items: [
        deckItem(1, 'Alpha', 1),
        deckItem(2, 'Beta', 2),
        deckItem(3, 'Gamma', 3),
        deckItem(4, 'Delta', 4),
        create(ServerInfo_DeckStorage_TreeItemSchema, {
          name: 'Cube',
          folder: create(ServerInfo_DeckStorage_FolderSchema, { items: [deckItem(9, 'Cube Deck', 9)] }),
        }),
      ],
    }),
  });

  const deckXml = (name: string) => `<?xml version="1.0"?><cockatrice_deck version="1"><deckname>${name}</deckname>`
    + '<zone name="main"><card number="1" name="Sol Ring"/></zone></cockatrice_deck>';

  // Newest first: Delta, Gamma, Beta, Alpha.
  async function renderMulti(preloadedState = connectedState) {
    const rendered = renderWithProviders(<Decks />, { preloadedState });
    act(() => {
      rendered.store.dispatch(server.Actions.backendDecks({ deckList: storage }));
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    return rendered;
  }

  function toggleFor(name: string) {
    return screen.getByRole('button', { name: `Select ${name}` });
  }

  it('marks one deck and adds a second with Ctrl-click', async () => {
    await renderMulti();
    fireEvent.click(toggleFor('Delta'));
    expect(toggleFor('Delta')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('1 selected')).toBeInTheDocument();

    fireEvent.click(toggleFor('Gamma'), { ctrlKey: true });
    expect(toggleFor('Gamma')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('2 selected')).toBeInTheDocument();
  });

  it('selects the displayed range with Shift-click', async () => {
    await renderMulti();
    fireEvent.click(toggleFor('Delta'));
    fireEvent.click(toggleFor('Gamma'), { ctrlKey: true });
    fireEvent.click(toggleFor('Alpha'), { shiftKey: true });

    for (const name of ['Delta', 'Gamma', 'Beta', 'Alpha']) {
      expect(toggleFor(name)).toHaveAttribute('aria-pressed', 'true');
    }
    expect(screen.getByText('4 selected')).toBeInTheDocument();
  });

  it('clears the selection on Escape', async () => {
    await renderMulti();
    fireEvent.click(toggleFor('Delta'));
    expect(screen.getByText('1 selected')).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByText('1 selected')).toBeNull();
    expect(toggleFor('Delta')).toHaveAttribute('aria-pressed', 'false');
  });

  it('clears the selection when the folder changes', async () => {
    await renderMulti();
    fireEvent.click(toggleFor('Delta'));
    expect(screen.getByText('1 selected')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /^Cube/ }));
    expect(screen.queryByText('1 selected')).toBeNull();
  });

  it('moves every selected deck to the chosen folder', async () => {
    const { store, webClient } = await renderMulti();
    fireEvent.click(toggleFor('Delta'));
    fireEvent.click(toggleFor('Gamma'), { ctrlKey: true });
    vi.mocked(webClient.request.session.deckDownload).mockClear();

    fireEvent.click(screen.getByRole('button', { name: 'Move' }));
    fireEvent.click(screen.getByRole('button', { name: /MoveDeck.move/ }));

    expect(webClient.request.session.deckDownload).toHaveBeenCalledTimes(2);
    expect(webClient.request.session.deckDownload).toHaveBeenCalledWith(4);
    expect(webClient.request.session.deckDownload).toHaveBeenCalledWith(3);

    act(() => {
      store.dispatch(server.Actions.deckDownloaded({ deckId: 4, deck: deckXml('Delta') }));
      store.dispatch(server.Actions.deckDownloaded({ deckId: 3, deck: deckXml('Gamma') }));
    });
    expect(webClient.request.session.deckUpload).toHaveBeenCalledTimes(2);
    for (const call of vi.mocked(webClient.request.session.deckUpload).mock.calls) {
      expect(call[0]).toBe('Cube');
    }
    expect(screen.queryByText('2 selected')).toBeNull();
  });

  it('downloads all selected decks and clears the selection', async () => {
    const { webClient } = await renderMulti();
    fireEvent.click(toggleFor('Delta'));
    fireEvent.click(toggleFor('Gamma'), { ctrlKey: true });
    vi.mocked(webClient.request.session.deckDownload).mockClear();

    fireEvent.click(screen.getByRole('button', { name: 'Download' }));

    expect(webClient.request.session.deckDownload).toHaveBeenCalledTimes(2);
    expect(webClient.request.session.deckDownload).toHaveBeenCalledWith(4);
    expect(webClient.request.session.deckDownload).toHaveBeenCalledWith(3);
    expect(screen.queryByText('2 selected')).toBeNull();
  });

  it('confirms once with the count and deletes every selected deck', async () => {
    const { webClient } = await renderMulti();
    fireEvent.click(toggleFor('Delta'));
    fireEvent.click(toggleFor('Gamma'), { ctrlKey: true });

    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    const dialog = screen.getByRole('alertdialog');
    expect(dialog).toHaveTextContent('2 selected decks');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Common.action.delete' }));

    expect(webClient.request.session.deckDel).toHaveBeenCalledTimes(2);
    expect(webClient.request.session.deckDel).toHaveBeenCalledWith(4);
    expect(webClient.request.session.deckDel).toHaveBeenCalledWith(3);
    expect(screen.queryByText('2 selected')).toBeNull();
  });

  it('shares all selected decks in one link', async () => {
    const { webClient } = await renderMulti(connected31State);
    fireEvent.click(toggleFor('Delta'));
    fireEvent.click(toggleFor('Gamma'), { ctrlKey: true });

    fireEvent.click(screen.getByRole('button', { name: 'Share' }));
    expect(screen.getByRole('checkbox', { name: 'Delta' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Gamma' })).toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: /DeckSharing.create/ }));

    await waitFor(() => expect(webClient.request.session.deckShareCreate).toHaveBeenCalledWith({
      name: 'DeckSharing.defaultDecksName',
      items: [{ deckId: 4 }, { deckId: 3 }],
    }, expect.any(String)));
    expect(screen.queryByText('2 selected')).toBeNull();
  });

  it('offers no bulk share on a server without sharing', async () => {
    await renderMulti();
    fireEvent.click(toggleFor('Delta'));
    expect(screen.queryByRole('button', { name: 'Share' })).toBeNull();
  });
});

describe('Decks drag to folder', () => {
  function deckItem(id: number, name: string, creationTime: number) {
    return create(ServerInfo_DeckStorage_TreeItemSchema, {
      id, name, file: create(ServerInfo_DeckStorage_FileSchema, { creationTime, colorIdentity: 'W' }),
    });
  }

  const storage = create(Response_DeckListSchema, {
    root: create(ServerInfo_DeckStorage_FolderSchema, {
      items: [
        deckItem(1, 'Alpha', 1),
        deckItem(2, 'Beta', 2),
        deckItem(3, 'Gamma', 3),
        deckItem(4, 'Delta', 4),
        create(ServerInfo_DeckStorage_TreeItemSchema, {
          name: 'Cube',
          folder: create(ServerInfo_DeckStorage_FolderSchema, { items: [deckItem(9, 'Cube Deck', 9)] }),
        }),
      ],
    }),
  });

  const deckXml = (name: string) => `<?xml version="1.0"?><cockatrice_deck version="1"><deckname>${name}</deckname>`
    + '<zone name="main"><card number="1" name="Sol Ring"/></zone></cockatrice_deck>';

  /** jsdom has no DataTransfer, so stand in the part a drag uses. */
  function dragData() {
    const data: Record<string, string> = {};
    const types: string[] = [];
    return {
      types,
      dropEffect: 'none',
      effectAllowed: 'none',
      setData(type: string, value: string) {
        data[type] = value;
        if (!types.includes(type)) {
          types.push(type);
        }
      },
      getData(type: string) {
        return data[type] ?? '';
      },
    };
  }

  async function renderStorage() {
    const rendered = renderWithProviders(<Decks />, { preloadedState: connectedState });
    act(() => {
      rendered.store.dispatch(server.Actions.backendDecks({ deckList: storage }));
    });
    // Let the list's async summary load settle and clear its download requests.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    vi.mocked(rendered.webClient.request.session.deckDownload).mockClear();
    return rendered;
  }

  function dragDeck(name: string, dataTransfer = dragData()) {
    fireEvent.dragStart(screen.getByRole('article', { name }), { dataTransfer });
    return dataTransfer;
  }

  function dropOnFolder(folder: string | RegExp, dataTransfer: ReturnType<typeof dragData>) {
    const button = screen.getByRole('button', { name: typeof folder === 'string' ? new RegExp(`^${folder}`) : folder });
    fireEvent.dragOver(button, { dataTransfer });
    fireEvent.drop(button, { dataTransfer });
  }

  it('moves a dropped deck into the folder it was dropped on', async () => {
    const { store, webClient } = await renderStorage();
    dropOnFolder('Cube', dragDeck('Delta'));
    expect(webClient.request.session.deckDownload).toHaveBeenCalledOnce();
    expect(webClient.request.session.deckDownload).toHaveBeenCalledWith(4);

    act(() => {
      store.dispatch(server.Actions.deckDownloaded({ deckId: 4, deck: deckXml('Delta') }));
    });
    expect(webClient.request.session.deckUpload).toHaveBeenCalledOnce();
    expect(vi.mocked(webClient.request.session.deckUpload).mock.calls[0][0]).toBe('Cube');
  });

  it('moves every selected deck when one of them is dragged', async () => {
    const { webClient } = await renderStorage();
    fireEvent.click(screen.getByRole('button', { name: 'Select Delta' }));
    fireEvent.click(screen.getByRole('button', { name: 'Select Gamma' }), { ctrlKey: true });
    vi.mocked(webClient.request.session.deckDownload).mockClear();

    dropOnFolder('Cube', dragDeck('Delta'));
    expect(webClient.request.session.deckDownload).toHaveBeenCalledTimes(2);
    expect(webClient.request.session.deckDownload).toHaveBeenCalledWith(4);
    expect(webClient.request.session.deckDownload).toHaveBeenCalledWith(3);
  });

  it('ignores an id it does not know', async () => {
    const { webClient } = await renderStorage();
    const dataTransfer = dragData();
    dataTransfer.setData(DECK_DRAG_TYPE, '999');
    dropOnFolder('Cube', dataTransfer);
    expect(webClient.request.session.deckDownload).not.toHaveBeenCalled();
  });

  it('sends nothing when a deck is dropped on the folder it is already in', async () => {
    const { webClient } = await renderStorage();
    dropOnFolder(/^DeckStorageSidebar\.allDecks/, dragDeck('Delta'));
    expect(webClient.request.session.deckDownload).not.toHaveBeenCalled();
  });

  it('clears the selection after a successful drop', async () => {
    await renderStorage();
    fireEvent.click(screen.getByRole('button', { name: 'Select Delta' }));
    fireEvent.click(screen.getByRole('button', { name: 'Select Gamma' }), { ctrlKey: true });
    expect(screen.getByText('2 selected')).toBeInTheDocument();

    dropOnFolder('Cube', dragDeck('Delta'));
    expect(screen.queryByText('2 selected')).toBeNull();
  });
});

describe('Decks for a guest (decks kept in this browser)', () => {
  const storage = create(Response_DeckListSchema, {
    root: create(ServerInfo_DeckStorage_FolderSchema, {
      items: [
        create(ServerInfo_DeckStorage_TreeItemSchema, {
          id: 2_000_000_001, name: 'Burn', file: create(ServerInfo_DeckStorage_FileSchema, { creationTime: 1 }),
        }),
      ],
    }),
  });

  function renderGuest(localDecks: unknown = {}) {
    const webClient = createMockWebClient();
    Object.assign(webClient, { localDecks });
    const rendered = renderWithProviders(<Decks />, { preloadedState: connected31State, webClient: webClient as never });
    act(() => {
      rendered.store.dispatch(server.Actions.backendDecks({ deckList: storage }));
    });
    return rendered;
  }

  it('says the decks live only in this browser, with export as the backup', () => {
    renderGuest();
    const notice = screen.getByTestId('guest-decks-notice');
    expect(notice).toHaveTextContent('Decks.guest.title');
    // jsdom has no IndexedDB, so the page says the decks last only for this tab.
    expect(notice).toHaveTextContent('Decks.guest.memory');
  });

  it('names clearing site data and other devices when the browser keeps the decks', () => {
    renderWithProviders(<GuestDecksNotice />);
    expect(screen.getByTestId('guest-decks-notice')).toHaveTextContent('Decks.guest.body');
  });

  it('hides history, sharing and public decks, keeping download', () => {
    renderGuest();
    fireEvent.click(screen.getByRole('button', { name: 'DeckActionsMenu.more' }));
    expect(screen.getByRole('menuitem', { name: 'DeckActionsMenu.download' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'DeckActionsMenu.history' })).toBeNull();
    expect(screen.queryByRole('menuitem', { name: 'DeckActionsMenu.share' })).toBeNull();
    expect(screen.queryByRole('menuitem', { name: /DeckActionsMenu.make/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /DeckShareLinks.open/ })).toBeNull();
  });

  it('shows no guest notice for a session using server storage', () => {
    renderGuest(null);
    expect(screen.queryByTestId('guest-decks-notice')).toBeNull();
  });
});
