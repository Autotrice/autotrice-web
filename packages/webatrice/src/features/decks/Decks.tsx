import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { generatePath, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { createSelector } from '@reduxjs/toolkit';

import { games, server } from '@autotrice/data';
import { useWebClient } from '@autotrice/data/react';
import { AuthGuard, Button } from '@app/components';
import { AlertDialog } from '@app/dialogs';
import { ShortcutScope, useShortcut } from '@app/feature-widgets/shortcuts';
import { Layout } from '@app/feature-wrappers/layout';
import { useAppSelector, type RootState } from '@app/store';
import { guestDeckStore } from '@app/services';
import { RouteEnum } from '@app/types';
import { useDeckEditorRoutePrefetch } from '../../RoutePrefetch';

import type { DeckActions, DeckStorageEditKind } from './components/list/DeckActionsMenu';
import { DeckGridToolbar } from './components/list/DeckGridToolbar';
import { DeckListEmpty, DeckListError, DeckListLoading, DeckStorageError, GuestDecksNotice } from './components/list/DeckListStates';
import { DeckStorageSidebar } from './components/list/DeckStorageSidebar';
import { useDeckAutomationCounts } from './cardSupport/useDeckAutomationCounts';
import { DeckListRow, DeckTile } from './components/list/DeckTile';
import { parentDeckPath, type DeckFolderEntry } from './deckFolders';
import type { DeckTileView } from './deckGrid';
import { deckShareQuery, type DeckShareLink } from './deckSharing';
import type { DecksLocationState } from './deckShortcuts';
import type { FlatDeck } from './deckTree';
import { CreateDeckDialog } from './dialogs/CreateDeckDialog';
import { CreateFolderDialog } from './dialogs/CreateFolderDialog';
import { DeckHistoryDialog } from './dialogs/DeckHistoryDialog';
import { DeckShareLinksDialog } from './dialogs/DeckShareLinksDialog';
import { DeckStorageEditDialog } from './dialogs/DeckStorageEditDialog';
import { DeckStoragePlaymatDialog } from './dialogs/DeckStoragePlaymatDialog';
import { DeleteDeckDialog } from './dialogs/DeleteDeckDialog';
import { DeleteFolderDialog } from './dialogs/DeleteFolderDialog';
import { ImportDeckDialog } from './dialogs/ImportDeckDialog';
import { MoveDeckDialog } from './dialogs/MoveDeckDialog';
import { OpenShareLinkDialog } from './dialogs/OpenShareLinkDialog';
import { PrereleaseDeckDialog, type PrereleaseEventPool } from './dialogs/PrereleaseDeckDialog';
import { ShareDeckDialog } from './dialogs/ShareDeckDialog';
import { DECK_LIST_ROW_ATTRIBUTE, useDeckDeleteFocus } from './hooks/useDeckDeleteFocus';
import { useDeckFileDownloads } from './hooks/useDeckFileDownloads';
import { useDeckGrid } from './hooks/useDeckGrid';
import { useDeckList } from './hooks/useDeckList';
import { useDeckListViewMode } from './hooks/useDeckListViewMode';
import { useDeckShareCreate, useDeckSharingSupported, useDeckVisibility } from './hooks/useDeckSharing';
import { useDeckShareLinks } from './hooks/useDeckShareLinks';
import { useGuestDecks } from './hooks/useGuestDecks';
import { dragHasFiles, fromDataTransfer, type SourceFile } from './migration/fileSources';
import { MigrationDialog } from './migration/MigrationDialog';

const FOLDER_PARAM = 'folder';
/** A prerelease event lobby links here to open its kit: the event's id, and the lobby game to return to once saved. */
export const PRERELEASE_EVENT_PARAM = 'prereleaseEvent';
export const RETURN_GAME_PARAM = 'game';
/** A Draft Commander lobby links here after the draft: the game id whose drafted pool becomes a deck. */
export const DRAFT_POOL_PARAM = 'draftPool';
/** The event is a sealed Commander event: build a Commander deck from the kit. */
export const SEALED_COMMANDER_PARAM = 'sealedCommander';
/** The drafted pool is a Commander pool: build with a commander, 60 cards, duplicates allowed. */
export const DRAFT_COMMANDER_PARAM = 'draftCommander';

const selectInSealedCommanderEvent = createSelector(
  (state: RootState) => games.Selectors.getGames(state),
  (joined) => Object.values(joined).some((game) => game.info.sealedCommander),
);

/** The page's one open modal, with whatever it was opened on. */
type DecksDialog =
  | { kind: 'create' | 'import' | 'prerelease' | 'newFolder' | 'shareLinks' | 'openLink' }
  | { kind: 'migrate'; files?: SourceFile[] }
  | { kind: 'delete' | 'move' | 'history'; deck: FlatDeck }
  | { kind: 'edit'; edit: DeckStorageEditKind; deck: FlatDeck }
  | { kind: 'deleteFolder'; folder: DeckFolderEntry }
  | { kind: 'bulkDelete' | 'bulkMove'; decks: FlatDeck[] }
  | { kind: 'share'; target: { deckIds: number[] } | { folderPath: string } };

function Decks() {
  const navigate = useNavigate();
  const prefetchDeckEditor = useDeckEditorRoutePrefetch();
  const { t } = useTranslation();
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedPath = searchParams.get(FOLDER_PARAM) ?? '';
  const userName = useAppSelector(server.Selectors.getUser)?.name;

  const webClient = useWebClient();
  const eventParam = searchParams.get(PRERELEASE_EVENT_PARAM);
  const eventId = eventParam != null && /^\d+$/.test(eventParam) ? Number(eventParam) : null;
  const draftPoolParam = searchParams.get(DRAFT_POOL_PARAM);
  const draftPoolId = draftPoolParam != null && /^\d+$/.test(draftPoolParam) ? Number(draftPoolParam) : null;
  const returnGame = searchParams.get(RETURN_GAME_PARAM);
  // The event's own game info decides too: opening the kit from the sidebar must still use the Commander builder.
  const joinedGame = useAppSelector((state) =>
    returnGame && /^\d+$/.test(returnGame) ? games.Selectors.getGame(state, Number(returnGame)) : undefined);
  // The sidebar opens the dialog without a link, so any sealed-Commander game in the store decides there.
  const inSealedCommanderEvent = useAppSelector(selectInSealedCommanderEvent);
  const sealedCommander =
    searchParams.get(SEALED_COMMANDER_PARAM) === '1' || (joinedGame?.info.sealedCommander ?? false)
    || (eventId == null && draftPoolId == null && inSealedCommanderEvent);
  const draftCommander = searchParams.get(DRAFT_COMMANDER_PARAM) === '1';
  const returnGameRef = useRef<string | null>(null);
  const eventPool = useMemo<PrereleaseEventPool | undefined>(() => (eventId == null ? undefined : {
    fetch: () => webClient.request.session.prereleasePoolGet(eventId),
    submit: (entries) => webClient.request.session.prereleasePoolSubmit(eventId, entries),
  }), [eventId, webClient]);
  // A Draft Commander lobby's pool: already on the server, so the dialog restores it and never opens a kit.
  const draftPoolEvent = useMemo<PrereleaseEventPool | undefined>(() => (draftPoolId == null ? undefined : {
    fetch: () => webClient.request.session.prereleasePoolGet(draftPoolId),
    submit: () => webClient.request.session.prereleasePoolGet(draftPoolId),
  }), [draftPoolId, webClient]);

  const openDeckById = useCallback(
    (deckId: number) => {
      // A deck built for an event goes back to that event's lobby, where it is picked for each match.
      const gameId = returnGameRef.current;
      navigate(gameId ? generatePath(RouteEnum.GAME, { gameId }) : generatePath(RouteEnum.DECK, { deckId: String(deckId) }));
    },
    [navigate],
  );
  const list = useDeckList({ onDeckCreated: openDeckById, folderPath: requestedPath });
  const grid = useDeckGrid(list.decks, list.summaries);
  const automation = useDeckAutomationCounts(list.documents);
  const files = useDeckFileDownloads();
  const [viewMode, setViewMode] = useDeckListViewMode();

  const [dialog, setDialog] = useState<DecksDialog | null>(null);
  const closeDialog = () => setDialog(null);
  // A link sends created decks back to its lobby only once its kit has been on screen: a dropped open must not redirect.
  const kitLink = eventId != null || draftPoolId != null ? `${eventId}:${draftPoolId}:${returnGame}` : null;
  const openedKitLink = useRef<string | null>(null);
  if (kitLink == null || dialog?.kind === 'prerelease') {
    openedKitLink.current = kitLink;
  }
  returnGameRef.current = openedKitLink.current === kitLink && kitLink != null && returnGame && /^\d+$/.test(returnGame)
    ? returnGame
    : null;
  // History and the storage editors render only once their deck's document has loaded.
  const isShown = (open: DecksDialog) =>
    (open.kind !== 'history' && open.kind !== 'edit') || list.documents.has(open.deck.id);
  // Shortcuts, links and navigation never replace a dialog on screen, which would throw away what was entered in it.
  const openUnlessShowing = (next: DecksDialog) =>
    setDialog((current) => (current && isShown(current) ? current : next));
  useEffect(() => {
    if (eventId != null || draftPoolId != null) {
      openUnlessShowing({ kind: 'prerelease' });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per link, not when a dialog or document changes
  }, [eventId, draftPoolId]);
  const closePrerelease = () => {
    closeDialog();
    if (eventId != null || draftPoolId != null) {
      setSearchParams((params) => {
        params.delete(PRERELEASE_EVENT_PARAM);
        params.delete(RETURN_GAME_PARAM);
        params.delete(SEALED_COMMANDER_PARAM);
        params.delete(DRAFT_POOL_PARAM);
        params.delete(DRAFT_COMMANDER_PARAM);
        return params;
      }, { replace: true });
    }
  };
  const [dragging, setDragging] = useState(false);

  const [selectedIds, setSelectedIds] = useState<ReadonlySet<number>>(() => new Set());
  const lastToggledId = useRef<number | null>(null);
  const clearSelection = useCallback(() => {
    setSelectedIds(new Set());
    lastToggledId.current = null;
  }, []);

  // The selection only makes sense within one folder.
  const folderPath = list.folder.path;
  useEffect(() => {
    clearSelection();
    // A dialog still waiting for its document must not pop up over another folder later.
    setDialog((current) => (current && isShown(current) ? current : null));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per folder, not when a document changes
  }, [folderPath, clearSelection]);

  useEffect(() => {
    if (selectedIds.size === 0) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      // A dialog handles its own Escape first (and marks it prevented).
      if (event.key === 'Escape' && !event.defaultPrevented) {
        clearSelection();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedIds.size, clearSelection]);

  const toggleSelected = useCallback((deckId: number, event: ReactMouseEvent) => {
    const displayed = grid.tiles.map((view) => view.deck.id);
    setSelectedIds((previous) => {
      const next = new Set(previous);
      const anchor = lastToggledId.current;
      if (event.shiftKey && anchor != null && anchor !== deckId) {
        const from = displayed.indexOf(anchor);
        const to = displayed.indexOf(deckId);
        if (from >= 0 && to >= 0) {
          const [start, end] = from < to ? [from, to] : [to, from];
          for (let index = start; index <= end; index += 1) {
            next.add(displayed[index]);
          }
          lastToggledId.current = deckId;
          return next;
        }
      }
      if (next.has(deckId)) {
        next.delete(deckId);
      } else {
        next.add(deckId);
      }
      lastToggledId.current = deckId;
      return next;
    });
  }, [grid.tiles]);

  const selectedDecks = useMemo(
    () => list.decks.filter((deck) => selectedIds.has(deck.id)),
    [list.decks, selectedIds],
  );
  const selectedIdList = useMemo(() => [...selectedIds], [selectedIds]);

  // A deck dragged onto a folder (or the All Decks root) moves there; a multi-selection moves together.
  const moveDecksToFolder = (targetPath: string, deckIds: number[]) => {
    const moving = deckIds
      .map((deckId) => list.decks.find((deck) => deck.id === deckId))
      .filter((deck): deck is FlatDeck => deck != null && deck.path !== targetPath);
    if (moving.length === 0) {
      return;
    }
    for (const deck of moving) {
      list.moveDeck(deck, targetPath);
    }
    clearSelection();
  };

  // A guest's decks are kept in this browser: no history, share links or public decks.
  const guestDecks = useGuestDecks();
  const sharingSupported = useDeckSharingSupported() && !guestDecks;
  const share = useDeckShareCreate();
  const visibility = useDeckVisibility();
  const shareTarget = dialog?.kind === 'share' ? dialog.target : null;

  const location = useLocation();
  useEffect(() => {
    const open = (location.state as DecksLocationState | null)?.open;
    if (open === 'create' || open === 'import' || open === 'migrate') {
      openUnlessShowing({ kind: open });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per navigation, not on every state read
  }, [location.key]);
  useShortcut('deck.new', () => openUnlessShowing({ kind: 'create' }), { scope: ShortcutScope.DECK_EDITOR, enabled: list.isConnected });
  useShortcut('deck.load', () => openUnlessShowing({ kind: 'import' }), { scope: ShortcutScope.DECK_EDITOR, enabled: list.isConnected });
  const shareLinks = useDeckShareLinks(dialog?.kind === 'shareLinks');

  const startShare = (target: { deckIds: number[] } | { folderPath: string }) => {
    share.reset();
    setDialog({ kind: 'share', target });
  };

  const createShare = (name: string, deckIds: number[]) => {
    if (!shareTarget || !list.isConnected) {
      return;
    }
    share.create('folderPath' in shareTarget
      ? { name, folderPath: shareTarget.folderPath }
      : { name, items: deckIds.map((deckId) => ({ deckId })) });
  };

  const shareDecks = useMemo(() => {
    if (!shareTarget || !('deckIds' in shareTarget)) {
      return undefined;
    }
    return list.decks
      .filter((deck) => shareTarget.deckIds.includes(deck.id))
      .map(({ id, name }) => ({ id, name }));
  }, [shareTarget, list.decks]);

  const openShareLink = (link: DeckShareLink) => {
    closeDialog();
    navigate({ pathname: RouteEnum.SHARED_DECK, search: `?${deckShareQuery(link)}` });
  };

  const openFolder = (path: string) => {
    setSearchParams(path ? { [FOLDER_PARAM]: path } : {});
  };

  const handleCreate = (name: string, format: string) => {
    if (list.createDeck(name, format)) {
      closeDialog();
    }
  };

  const handlePrereleaseCreate = (xml: string): boolean => {
    const sent = list.importDeck(xml);
    if (sent) {
      closeDialog();
    }
    return sent;
  };

  const openMigration = (files?: SourceFile[]) => {
    setDialog({ kind: 'migrate', files });
  };

  const handleImport = (xml: string, colorIdentity: string): boolean => {
    const sent = list.importDeck(xml, colorIdentity);
    if (sent) {
      closeDialog();
    }
    return sent;
  };

  const listRef = useRef<HTMLDivElement>(null);
  const shownSections = useMemo(() => [{ section: 'grid', decks: grid.tiles.map((view) => view.deck) }], [grid.tiles]);
  const focusAfterDelete = useDeckDeleteFocus(shownSections, listRef);

  const confirmDelete = (deck: FlatDeck) => {
    focusAfterDelete(deck);
    list.deleteDeck(deck);
    closeDialog();
  };

  const confirmFolderDelete = ({ path }: DeckFolderEntry) => {
    list.deleteFolder(path);
    closeDialog();
    if (list.folder.path === path || list.folder.path.startsWith(`${path}/`)) {
      openFolder(parentDeckPath(path));
    }
  };

  const { folder, currentFolder } = list;
  const canMove = list.folderPaths.length > 1;
  const folderCount = currentFolder ? currentFolder.folderCount : list.folderPaths.length - 1;

  const loadingReason = (deck: FlatDeck) => (list.documents.has(deck.id) ? undefined : t('Decks.grid.stillLoading'));
  const deckActions = ({ deck }: DeckTileView): DeckActions => ({
    onOpen: () => openDeckById(deck.id),
    onEdit: (edit) => setDialog({ kind: 'edit', edit, deck }),
    onHistory: list.isConnected && !guestDecks ? () => setDialog({ kind: 'history', deck }) : undefined,
    historyDisabledReason: loadingReason(deck),
    editDisabledReason: list.isConnected ? loadingReason(deck) : t('Decks.grid.disconnected'),
    onShare: sharingSupported ? () => startShare({ deckIds: [deck.id] }) : undefined,
    onTogglePublic: sharingSupported ? () => visibility.toggle({ deckId: deck.id }, deck.visibility) : undefined,
    onMove: canMove ? () => setDialog({ kind: 'move', deck }) : undefined,
    onDownload: () => files.download([deck], deck.path),
    onDelete: () => setDialog({ kind: 'delete', deck }),
  });

  const selectionActions = selectedDecks.length > 0 ? {
    count: selectedDecks.length,
    onSelectAll: () => {
      setSelectedIds(new Set(grid.tiles.map((view) => view.deck.id)));
      lastToggledId.current = null;
    },
    onClear: clearSelection,
    onMove: canMove ? () => setDialog({ kind: 'bulkMove', decks: selectedDecks }) : undefined,
    onDownload: () => {
      files.download(selectedDecks, folder.path);
      clearSelection();
    },
    onDelete: () => setDialog({ kind: 'bulkDelete', decks: selectedDecks }),
    onShare: sharingSupported && list.isConnected
      ? () => {
        startShare({ deckIds: selectedDecks.map((deck) => deck.id) });
        clearSelection();
      }
      : undefined,
  } : undefined;

  const Item = viewMode === 'compact' ? DeckListRow : DeckTile;
  const noDecks = list.decks.length === 0;

  return (
    <Layout>
      <AuthGuard />
      <div className="flex h-full min-h-0 bg-bg-base max-md:flex-col">
        <DeckStorageSidebar
          loading={list.loading}
          deckTotal={list.deckTotal}
          folders={list.folderTree}
          activePath={folder.path}
          isConnected={list.isConnected}
          onSelect={openFolder}
          onCreate={() => setDialog({ kind: 'create' })}
          onCreatePrerelease={() => setDialog({ kind: 'prerelease' })}
          onImport={() => setDialog({ kind: 'import' })}
          onMigrate={() => openMigration()}
          onNewFolder={() => setDialog({ kind: 'newFolder' })}
          publicDeckCount={list.publicDeckTotal}
          onPublicDecks={sharingSupported && userName
            ? () => navigate(generatePath(RouteEnum.PUBLIC_DECKS, { userName }))
            : undefined}
          onShareLinks={sharingSupported ? () => setDialog({ kind: 'shareLinks' }) : undefined}
          onOpenShareLink={sharingSupported ? () => setDialog({ kind: 'openLink' }) : undefined}
          canDropDecks={list.isConnected}
          onDeckDrop={moveDecksToFolder}
        />
        <div
          className="relative flex min-h-0 min-w-0 flex-1 flex-col"
          onDragOver={(event) => {
            if (dialog?.kind !== 'migrate' && dragHasFiles(event.dataTransfer)) {
              event.preventDefault();
              setDragging(true);
            }
          }}
          onDragLeave={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
              setDragging(false);
            }
          }}
          onDrop={(event) => {
            if (dialog?.kind === 'migrate' || !dragHasFiles(event.dataTransfer)) {
              return;
            }
            event.preventDefault();
            setDragging(false);
            void fromDataTransfer(event.dataTransfer).then(openMigration);
          }}
        >
          {dragging && (
            <div
              aria-hidden
              className={[
                'pointer-events-none absolute inset-3 z-20 flex items-center justify-center rounded-ui-lg',
                'border-2 border-dashed border-accent bg-accent-soft/90 text-sm font-semibold text-text-primary',
              ].join(' ')}
            >
              {t('Decks.dropToImport')}
            </div>
          )}
          <DeckGridToolbar
            title={currentFolder?.name ?? t('DeckStorageSidebar.allDecks')}
            deckCount={list.decks.length}
            folderCount={Math.max(folderCount, 0)}
            folder={currentFolder}
            folderActions={currentFolder ? {
              onNewFolder: () => setDialog({ kind: 'newFolder' }),
              onDownload: () => files.download(list.decksUnder(currentFolder.path), currentFolder.path),
              onDelete: () => setDialog({ kind: 'deleteFolder', folder: currentFolder }),
              onShare: sharingSupported ? () => startShare({ folderPath: currentFolder.path }) : undefined,
              onShareDecks: sharingSupported
                ? () => startShare({ deckIds: list.decks.map((deck) => deck.id) })
                : undefined,
              onTogglePublic: sharingSupported
                ? () => visibility.toggle({ folderPath: currentFolder.path }, currentFolder.visibility)
                : undefined,
            } : undefined}
            grid={grid}
            isConnected={list.isConnected}
            viewMode={viewMode}
            onViewModeChange={setViewMode}
            onRefresh={list.refresh}
            selection={selectionActions}
          />
          <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-12 pt-4">
            <div ref={listRef} className="focus:outline-none">
              {list.loading && !list.listError && <DeckListLoading />}
              {guestDecks && <GuestDecksNotice persistent={guestDeckStore().kind !== 'memory'} />}
              {list.loading && list.listError && <DeckListError message={list.listError} onRetry={list.refresh} />}
              {list.storageError && <DeckStorageError message={list.storageError} onDismiss={list.dismissStorageError} />}
              {!list.loading && noDecks && folder.path === '' && (
                <DeckListEmpty
                  onCreate={() => setDialog({ kind: 'create' })}
                  onMigrate={() => openMigration()}
                  onImport={() => setDialog({ kind: 'import' })}
                  disabled={!list.isConnected}
                  guest={guestDecks}
                />
              )}
              {!list.loading && noDecks && folder.path !== '' && (
                <p className="text-[13px] text-text-muted">{t('DeckFolders.empty')}</p>
              )}
              {!list.loading && !noDecks && grid.tiles.length === 0 && grid.pending === 0 && (
                <div className="flex flex-col items-start gap-2 text-[13px] text-text-muted">
                  <p>{t('Decks.grid.noMatches')}</p>
                  <Button size="sm" onClick={grid.clearFilters}>{t('DeckGridToolbar.clear')}</Button>
                </div>
              )}
              {!list.loading && grid.tiles.length > 0 && (
                <ul
                  aria-label={t('Decks.grid.decks')}
                  className={viewMode === 'compact' ? 'flex flex-col gap-2' : 'grid gap-gap'}
                  style={viewMode === 'compact' ? undefined : { gridTemplateColumns: 'repeat(auto-fill, minmax(232px, 1fr))' }}
                >
                  {grid.tiles.map((view) => (
                    <li key={view.deck.id} {...{ [DECK_LIST_ROW_ATTRIBUTE]: view.deck.id }}>
                      <Item
                        view={view}
                        actions={deckActions(view)}
                        onPrefetch={prefetchDeckEditor}
                        automation={automation.get(view.deck.id)}
                        canDrag={list.isConnected}
                        selectedIds={selectedIdList}
                        selection={{
                          selected: selectedIds.has(view.deck.id),
                          onToggle: (event) => toggleSelected(view.deck.id, event),
                        }}
                      />
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      </div>

      {dialog?.kind === 'delete' && (
        <DeleteDeckDialog
          deckName={dialog.deck.name}
          onCancel={closeDialog}
          onConfirm={() => confirmDelete(dialog.deck)}
        />
      )}

      {dialog?.kind === 'deleteFolder' && (
        <DeleteFolderDialog
          folder={dialog.folder}
          onCancel={closeDialog}
          onConfirm={() => confirmFolderDelete(dialog.folder)}
        />
      )}

      {dialog?.kind === 'move' && (
        <MoveDeckDialog
          deck={dialog.deck}
          folderPaths={list.folderPaths}
          onCancel={closeDialog}
          onMove={(target) => {
            list.moveDeck(dialog.deck, target);
            closeDialog();
          }}
        />
      )}

      {dialog?.kind === 'bulkMove' && dialog.decks.length > 0 && (
        <MoveDeckDialog
          deck={dialog.decks[0]}
          folderPaths={list.folderPaths}
          onCancel={closeDialog}
          onMove={(target) => {
            for (const deck of dialog.decks) {
              list.moveDeck(deck, target);
            }
            closeDialog();
            clearSelection();
          }}
        />
      )}

      {dialog?.kind === 'bulkDelete' && (
        <DeleteDeckDialog
          deckName={t('Decks.selection.deleteConfirm', { count: dialog.decks.length })}
          onCancel={closeDialog}
          onConfirm={() => {
            for (const deck of dialog.decks) {
              list.deleteDeck(deck);
            }
            closeDialog();
            clearSelection();
          }}
        />
      )}

      {dialog?.kind === 'edit' && isShown(dialog) && (
        dialog.edit === 'playmat' ? (
          <DeckStoragePlaymatDialog
            key={`playmat:${dialog.deck.id}`}
            deck={dialog.deck}
            xml={list.documents.get(dialog.deck.id)!}
            onSaved={list.detailsSaved}
            onClose={closeDialog}
          />
        ) : (
          <DeckStorageEditDialog
            key={`${dialog.edit}:${dialog.deck.id}`}
            kind={dialog.edit}
            deck={dialog.deck}
            xml={list.documents.get(dialog.deck.id)!}
            onSaved={list.detailsSaved}
            onClose={closeDialog}
          />
        )
      )}

      {dialog?.kind === 'history' && isShown(dialog) && (
        <DeckHistoryDialog
          key={dialog.deck.id}
          deck={dialog.deck}
          xml={list.documents.get(dialog.deck.id)!}
          onRestored={list.detailsSaved}
          onClose={closeDialog}
        />
      )}

      <CreateFolderDialog
        open={dialog?.kind === 'newFolder'}
        parentPath={folder.path}
        siblings={folder.folders.map((f) => f.name)}
        onClose={closeDialog}
        onCreate={(name) => {
          list.createFolder(name);
          closeDialog();
        }}
      />

      <ImportDeckDialog
        open={dialog?.kind === 'import'}
        onClose={closeDialog}
        onImport={handleImport}
      />

      <MigrationDialog
        open={dialog?.kind === 'migrate'}
        initialFiles={dialog?.kind === 'migrate' ? dialog.files : undefined}
        onClose={closeDialog}
        onPasteInstead={() => setDialog({ kind: 'import' })}
      />

      <CreateDeckDialog
        open={dialog?.kind === 'create'}
        onClose={closeDialog}
        onCreate={handleCreate}
      />
      <PrereleaseDeckDialog
        open={dialog?.kind === 'prerelease'}
        onClose={closePrerelease}
        onCreate={handlePrereleaseCreate}
        event={draftPoolEvent ?? eventPool}
        commander={draftCommander ? { deckSize: 60, singleton: false } : sealedCommander ? {} : undefined}
      />

      <ShareDeckDialog
        open={shareTarget != null}
        defaultName={t('DeckSharing.defaultDecksName')}
        state={share.state}
        decks={shareDecks}
        onClose={() => {
          share.reset();
          closeDialog();
        }}
        onCreate={createShare}
      />

      {dialog?.kind === 'shareLinks' && (
        <DeckShareLinksDialog
          shares={shareLinks.shares}
          error={shareLinks.error}
          pending={shareLinks.pending}
          onRevoke={shareLinks.revoke}
          onClose={closeDialog}
        />
      )}

      <OpenShareLinkDialog open={dialog?.kind === 'openLink'} onClose={closeDialog} onOpen={openShareLink} />

      <AlertDialog
        isOpen={visibility.error != null}
        title={t('DeckSharing.error')}
        message={visibility.error ?? ''}
        onDismiss={visibility.clearError}
      />
    </Layout>
  );
}

export default Decks;
