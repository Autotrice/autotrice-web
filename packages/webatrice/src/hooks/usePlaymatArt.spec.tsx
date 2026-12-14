import { act, renderHook, waitFor } from '@testing-library/react';
import { combineReducers } from '@reduxjs/toolkit';
import type { ReactNode } from 'react';
import { Provider } from 'react-redux';

import type { WebClient } from '@cockatrice/sockatrice';
import { WebClientContext } from '@cockatrice/datatrice/react';
import { createStore } from '@cockatrice/datatrice';
import { rootReducerMap, type RootState } from '@app/store';
import { playmatArtSnapshot, requestPlaymatArt, resetPlaymatArtForTests } from '@app/services';
import { connected31State } from '../__test-utils__';

import { useMyPlaymatArt, usePlaymatArtFetcherSync } from './usePlaymatArt';

const ID = 'playmat-0123456789abcdef0123456789abcdef';

describe('usePlaymatArt', () => {
  beforeEach(() => {
    resetPlaymatArtForTests();
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:playmat'), revokeObjectURL: vi.fn() }));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('lists, caches thumbnails, uploads, and removes uploaded playmat art', async () => {
    const listMyPlaymatArt = vi.fn(async () => ({
      kind: 'ok' as const,
      limit: 20,
      items: [{ id: ID, name: 'Sunset', createdMs: 1700000000000 }],
    }));
    const getPlaymatArt = vi.fn(async () => ({
      kind: 'ok' as const,
      id: ID,
      jpeg: new Uint8Array([0xff, 0xd8]),
    }));
    const uploadPlaymatArt = vi.fn(async () => ({
      kind: 'ok' as const,
      id: ID,
      count: 1,
      limit: 20,
    }));
    const deletePlaymatArt = vi.fn(async () => ({ kind: 'ok' as const }));

    const mockClient = {
      request: {
        session: { listMyPlaymatArt, getPlaymatArt, uploadPlaymatArt, deletePlaymatArt },
      },
    } as unknown as WebClient;

    const wrapper = ({ children }: { children: ReactNode }) => (
      <WebClientContext.Provider value={mockClient}>{children}</WebClientContext.Provider>
    );

    const { result } = renderHook(() => useMyPlaymatArt(true), { wrapper });

    await waitFor(() => expect(result.current.listState).toBe('ready'));
    expect(result.current.items).toEqual([{ id: ID, name: 'Sunset', createdMs: 1700000000000 }]);
    expect(result.current.limit).toBe(20);
    await waitFor(() => expect(result.current.thumbnails.get(ID)).toBe('blob:playmat'));
    expect(getPlaymatArt).toHaveBeenCalledWith(ID);

    let uploadRes: unknown;
    await act(async () => {
      uploadRes = await result.current.upload('Ocean', new Uint8Array([1, 2]));
    });
    expect(uploadRes).toEqual({ kind: 'ok', id: ID, count: 1, limit: 20 });
    expect(uploadPlaymatArt).toHaveBeenCalledWith('Ocean', new Uint8Array([1, 2]));

    let removed = false;
    await act(async () => {
      removed = await result.current.remove(ID);
    });
    expect(removed).toBe(true);
    expect(deletePlaymatArt).toHaveBeenCalledWith(ID);
    expect(result.current.items).toEqual([]);
  });

  it('wires and clears playmat art fetcher based on server capability', async () => {
    const getPlaymatArt = vi.fn(async () => ({
      kind: 'ok' as const,
      id: ID,
      jpeg: new Uint8Array([0xff, 0xd8]),
    }));
    const mockClient = {
      request: { session: { getPlaymatArt } },
    } as unknown as WebClient;

    const store = createStore<RootState>({
      reducer: combineReducers(rootReducerMap),
      preloadedState: {
        ...connected31State,
        server: {
          ...connected31State.server!,
          info: { ...connected31State.server!.info, supportsPlaymatArt: true },
        },
      },
    });

    const wrapper = ({ children }: { children: ReactNode }) => (
      <Provider store={store}>
        <WebClientContext.Provider value={mockClient}>{children}</WebClientContext.Provider>
      </Provider>
    );

    const { unmount } = renderHook(() => usePlaymatArtFetcherSync(), { wrapper });
    requestPlaymatArt(ID);
    await waitFor(() => expect(playmatArtSnapshot().get(ID)).toBe('blob:playmat'));
    expect(getPlaymatArt).toHaveBeenCalledWith(ID);
    unmount();
  });
});
