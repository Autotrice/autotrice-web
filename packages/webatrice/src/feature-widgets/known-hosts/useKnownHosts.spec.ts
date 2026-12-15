import { renderHook, act, waitFor } from '@testing-library/react';

type StoredHost = {
  id?: number;
  name: string;
  host: string;
  port: string;
  desktopPort?: string;
  editable: boolean;
  lastSelected?: boolean;
  userName?: string;
  hashedPassword?: string;
  remember?: boolean;
  save?: ReturnType<typeof vi.fn>;
};

let stored: StoredHost[] = [];
let nextId = 1;

async function upsertStoredHost(this: StoredHost) {
  const idx = stored.findIndex((h) => h.id === this.id);
  if (idx >= 0) {
    stored[idx] = this;
  } else {
    this.id = this.id ?? nextId++;
    stored.push(this);
  }
}

const mockSave = vi.fn<(self: StoredHost) => Promise<void>>(upsertStoredHost);

vi.mock('@app/services', () => ({
  HostDTO: class MockHostDTO {
    id?: number;
    name!: string;
    host!: string;
    port!: string;
    editable!: boolean;
    lastSelected?: boolean;
    userName?: string;
    hashedPassword?: string;
    remember?: boolean;

    save = function save(this: StoredHost) {
      return mockSave.call(this);
    };

    static getAll = vi.fn(async () => {
      return stored.map((h) => {
        const inst = new MockHostDTO() as unknown as StoredHost;
        Object.assign(inst, h);
        (inst as unknown as MockHostDTO).save = function save() {
          return mockSave.call(this as unknown as StoredHost);
        };
        return inst;
      });
    });

    static get = vi.fn(async (id: number) => {
      const match = stored.find((h) => h.id === id);
      if (!match) {
        return undefined;
      }
      const inst = new MockHostDTO() as unknown as StoredHost;
      Object.assign(inst, match);
      (inst as unknown as MockHostDTO).save = function save() {
        return mockSave.call(this as unknown as StoredHost);
      };
      return inst;
    });

    static add = vi.fn(async (host: StoredHost) => {
      const id = nextId++;
      stored.push({ ...host, id });
      return id;
    });

    static bulkAdd = vi.fn(async (hosts: StoredHost[]) => {
      for (const h of hosts) {
        stored.push({ ...h, id: nextId++ });
      }
    });

    static delete = vi.fn(async (id: number | string) => {
      const numericId = typeof id === 'string' ? Number(id) : id;
      stored = stored.filter((h) => h.id !== numericId);
    });
  },
}));

vi.mock('@app/utils', () => ({
  DefaultHosts: [
    { name: 'A', host: 'a.x', port: '1', editable: false },
    { name: 'B', host: 'b.x', port: '2', editable: false },
  ],
}));

vi.mock('@app/types', () => ({}));

let useKnownHostsModule: typeof import('./useKnownHosts');
let LoadingState: typeof import('@app/hooks').LoadingState;

beforeEach(async () => {
  vi.resetModules();
  stored = [];
  nextId = 1;
  mockSave.mockClear();
  useKnownHostsModule = await import('./useKnownHosts');
  ({ LoadingState } = await import('@app/hooks'));
});

describe('useKnownHosts', () => {
  test('persists a desktop port across reloads and permits clearing it', async () => {
    const { result, unmount } = renderHook(() => useKnownHostsModule.useKnownHosts());
    await waitFor(() => expect(result.current.status).toBe(LoadingState.READY));
    let id: number;
    await act(async () => {
      const host = await result.current.add({ name: 'TCP', host: 'tcp.example', port: '443', desktopPort: '4747', editable: true });
      id = host.id!;
      await result.current.update(id, { desktopPort: '5747' });
    });
    expect(stored.find(host => host.id === id)?.desktopPort).toBe('5747');
    unmount();
    useKnownHostsModule.knownHostsStore.reset();
    const reloaded = renderHook(() => useKnownHostsModule.useKnownHosts());
    await waitFor(() => expect(reloaded.result.current.status).toBe(LoadingState.READY));
    expect(reloaded.result.current.value?.hosts.find(host => host.id === id)?.desktopPort).toBe('5747');
    await act(async () => {
      await reloaded.result.current.update(id, { desktopPort: undefined });
    });
    expect(stored.find(host => host.id === id)?.desktopPort).toBeUndefined();
  });

  test('seeds DefaultHosts when the DB is empty and picks hosts[0] as selected', async () => {
    const { result } = renderHook(() => useKnownHostsModule.useKnownHosts());

    await waitFor(() => {
      expect(result.current.status).toBe(LoadingState.READY);
    });

    if (result.current.status !== LoadingState.READY) {
      throw new Error('not ready');
    }
    expect(result.current.value.hosts).toHaveLength(2);
    expect(result.current.value.selectedHost.name).toBe('A');
    // @critical normalize() seed-selection is in-memory only — persisted on select()/remove()
  });

  test('falls back to the preferred default host, not the first row, when nothing was picked', async () => {
    stored = [
      { id: 1, name: 'B', host: 'b.x', port: '2', editable: false },
      { id: 2, name: 'A', host: 'a.x', port: '1', editable: false },
    ];
    nextId = 3;

    const { result } = renderHook(() => useKnownHostsModule.useKnownHosts());
    await waitFor(() => expect(result.current.status).toBe(LoadingState.READY));

    expect(result.current.value?.selectedHost.name).toBe('A');
  });

  test('keeps the host a returning user picked over the preferred default', async () => {
    stored = [
      { id: 1, name: 'B', host: 'b.x', port: '2', editable: false, lastSelected: true },
      { id: 2, name: 'A', host: 'a.x', port: '1', editable: false },
    ];
    nextId = 3;

    const { result } = renderHook(() => useKnownHostsModule.useKnownHosts());
    await waitFor(() => expect(result.current.status).toBe(LoadingState.READY));

    expect(result.current.value?.selectedHost.name).toBe('B');
  });

  test('select(id) flips lastSelected atomically — exactly one row true', async () => {
    stored = [
      { id: 1, name: 'A', host: 'a', port: '1', editable: false, lastSelected: true },
      { id: 2, name: 'B', host: 'b', port: '2', editable: false, lastSelected: false },
    ];
    nextId = 3;

    const { result } = renderHook(() => useKnownHostsModule.useKnownHosts());

    await waitFor(() => {
      expect(result.current.status).toBe(LoadingState.READY);
    });

    await act(async () => {
      await result.current.select(2);
    });

    if (result.current.status !== LoadingState.READY) {
      throw new Error('not ready');
    }
    expect(result.current.value.selectedHost.id).toBe(2);
    const lastSelectedCount = result.current.value.hosts.filter((h) => h.lastSelected).length;
    expect(lastSelectedCount).toBe(1);
  });

  test('add() persists to Dexie and mirrors the new host into in-memory state', async () => {
    stored = [{ id: 1, name: 'A', host: 'a', port: '1', editable: false, lastSelected: true }];
    nextId = 2;

    const { result } = renderHook(() => useKnownHostsModule.useKnownHosts());
    await waitFor(() => expect(result.current.status).toBe(LoadingState.READY));

    await act(async () => {
      await result.current.add({ name: 'C', host: 'c', port: '3', editable: true });
    });

    if (result.current.status !== LoadingState.READY) {
      throw new Error('not ready');
    }
    expect(result.current.value.hosts).toHaveLength(2);
    expect(result.current.value.hosts.some((h) => h.name === 'C')).toBe(true);
  });

  test('update() patches the host and replaces the snapshot reference', async () => {
    stored = [
      { id: 1, name: 'A', host: 'a', port: '1', editable: false, lastSelected: true, remember: false },
    ];
    nextId = 2;

    const { result } = renderHook(() => useKnownHostsModule.useKnownHosts());
    await waitFor(() => expect(result.current.status).toBe(LoadingState.READY));

    const before = result.current;

    await act(async () => {
      await result.current.update(1, { remember: true, userName: 'joe' });
    });

    expect(result.current).not.toBe(before);
    if (result.current.status !== LoadingState.READY) {
      throw new Error('not ready');
    }
    expect(result.current.value.hosts[0].remember).toBe(true);
    expect(result.current.value.hosts[0].userName).toBe('joe');
  });

  test('remove() deletes and picks a new selectedHost when the removed row was selected', async () => {
    stored = [
      { id: 1, name: 'A', host: 'a', port: '1', editable: false, lastSelected: true },
      { id: 2, name: 'B', host: 'b', port: '2', editable: false, lastSelected: false },
    ];
    nextId = 3;

    const { result } = renderHook(() => useKnownHostsModule.useKnownHosts());
    await waitFor(() => expect(result.current.status).toBe(LoadingState.READY));

    await act(async () => {
      await result.current.remove(1);
    });

    if (result.current.status !== LoadingState.READY) {
      throw new Error('not ready');
    }
    expect(result.current.value.hosts).toHaveLength(1);
    expect(result.current.value.selectedHost.id).toBe(2);
    expect(result.current.value.selectedHost.lastSelected).toBe(true);
  });
});

describe('useKnownHosts with the server locked (DanFLewis/webatrice#356)', () => {
  const OWN = { name: 'commander.example', host: 'commander.example/servatrice', port: '443', editable: false };

  beforeEach(async () => {
    vi.resetModules();
    vi.doMock('./serverLock', () => ({
      LOCKED_SERVER: OWN,
      isLockedServer: (h: { host: string; port: string }) => h.host === OWN.host && String(h.port) === OWN.port,
    }));
    useKnownHostsModule = await import('./useKnownHosts');
  });
  afterEach(() => {
    vi.doUnmock('./serverLock');
  });

  test('creates and selects the site\'s own server, offering nothing else', async () => {
    stored = [{ id: 7, name: 'Rooster', host: 'server.cockatrice.us/servatrice', port: '4748', editable: false, lastSelected: true }];
    nextId = 8;
    const { result } = renderHook(() => useKnownHostsModule.useKnownHosts());
    await waitFor(() => expect(result.current.status).toBe(LoadingState.READY));
    expect(result.current.value?.hosts.map((h) => h.host)).toEqual([OWN.host]);
    expect(result.current.value?.selectedHost.host).toBe(OWN.host);
    expect(stored.find((h) => h.host === OWN.host)?.lastSelected).toBe(true);
  });

  test('reuses the stored entry (and its saved login) instead of adding another', async () => {
    stored = [{ ...OWN, id: 3, userName: 'alice', remember: true }];
    nextId = 4;
    const { result } = renderHook(() => useKnownHostsModule.useKnownHosts());
    await waitFor(() => expect(result.current.status).toBe(LoadingState.READY));
    expect(result.current.value?.selectedHost.id).toBe(3);
    expect(result.current.value?.selectedHost.userName).toBe('alice');
    expect(stored).toHaveLength(1);
  });

  test('refuses to add another server and ignores removal', async () => {
    const { result } = renderHook(() => useKnownHostsModule.useKnownHosts());
    await waitFor(() => expect(result.current.status).toBe(LoadingState.READY));
    await expect(result.current.add({ name: 'Other', host: 'other.example', port: '443', editable: true }))
      .rejects.toThrow(/only connects to its own server/);
    const ownId = result.current.value!.selectedHost.id!;
    await act(async () => {
      await result.current.remove(ownId);
    });
    expect(stored.some((h) => h.id === ownId)).toBe(true);
  });
});
