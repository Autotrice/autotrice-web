import { HostDTO } from '@app/services';
import { Host } from '@app/types';
import { DefaultHosts } from '@app/utils';

import { createSharedStore, Loadable, useSharedStore } from '@app/hooks';

import { isLockedServer, LOCKED_SERVER } from './serverLock';

export interface KnownHostsValue {
  hosts: HostDTO[];
  selectedHost: HostDTO;
}

/**
 * A production build only knows the site's own server (#356): its stored entry (kept, so saved logins still work)
 * is the whole list, created and selected on first load. Other stored servers stay in the database but are not
 * offered.
 */
const loadLocked = async (locked: Host): Promise<HostDTO[]> => {
  let own = (await HostDTO.getAll()).find((h) => isLockedServer(h, locked));
  if (!own) {
    own = await HostDTO.get((await HostDTO.add({ ...locked, lastSelected: true })) as number);
  }
  if (!own.lastSelected) {
    own.lastSelected = true;
    await own.save();
  }
  return [own];
};

const loadAll = async (): Promise<HostDTO[]> => {
  if (LOCKED_SERVER) {
    return loadLocked(LOCKED_SERVER);
  }
  let hosts = await HostDTO.getAll();
  if (!hosts?.length) {
    await HostDTO.bulkAdd(DefaultHosts);
    hosts = await HostDTO.getAll();
  }
  return hosts;
};

const fallbackHost = (hosts: HostDTO[]): HostDTO => {
  const [preferred] = DefaultHosts;
  return hosts.find((h) => h.host === preferred?.host && h.port === preferred?.port) ?? hosts[0];
};

const normalize = (hosts: HostDTO[]): KnownHostsValue => {
  const existing = hosts.find((h) => h.lastSelected);
  return { hosts, selectedHost: existing ?? fallbackHost(hosts) };
};

export const knownHostsStore = createSharedStore<KnownHostsValue>(async () => {
  const hosts = await loadAll();
  return normalize(hosts);
});

const store = knownHostsStore;

export type KnownHostsHook = Loadable<KnownHostsValue> & {
  select: (id: number) => Promise<void>;
  add: (host: Host) => Promise<HostDTO>;
  update: (id: number, patch: Partial<HostDTO>) => Promise<HostDTO>;
  remove: (id: number) => Promise<void>;
};

const requireValue = (method: string): KnownHostsValue => {
  const current = store.peek();
  if (!current) {
    throw new Error(`useKnownHosts.${method} called before hosts loaded`);
  }
  return current;
};

const select = async (id: number): Promise<void> => {
  const { hosts } = requireValue('select');
  const target = hosts.find((h) => h.id === id);
  if (!target) {
    throw new Error(`useKnownHosts.select: unknown host id ${id}`);
  }

  const writes: Promise<unknown>[] = [];
  for (const h of hosts) {
    if (h === target) {
      if (!h.lastSelected) {
        h.lastSelected = true;
        writes.push(h.save());
      }
    } else if (h.lastSelected) {
      h.lastSelected = false;
      writes.push(h.save());
    }
  }
  await Promise.all(writes);

  store.setValue({ hosts: [...hosts], selectedHost: target });
};

const add = async (host: Host): Promise<HostDTO> => {
  const { hosts, selectedHost } = requireValue('add');
  if (LOCKED_SERVER) {
    throw new Error('useKnownHosts.add: this client only connects to its own server');
  }
  const created = await HostDTO.get((await HostDTO.add(host)) as number);
  store.setValue({ hosts: [...hosts, created], selectedHost });
  return created;
};

export const updateKnownHost = async (id: number, patch: Partial<HostDTO>): Promise<HostDTO> => {
  const { hosts, selectedHost } = requireValue('update');
  const existing = hosts.find((h) => h.id === id);
  if (!existing) {
    throw new Error(`useKnownHosts.update: unknown host id ${id}`);
  }
  Object.assign(existing, patch);
  await existing.save();
  store.setValue({
    hosts: [...hosts],
    selectedHost: selectedHost.id === id ? existing : selectedHost,
  });
  return existing;
};

const remove = async (id: number): Promise<void> => {
  const { hosts, selectedHost } = requireValue('remove');
  if (LOCKED_SERVER) {
    return;
  }
  await HostDTO.delete(id);
  const next = hosts.filter((h) => h.id !== id);
  let nextSelected = selectedHost;
  if (selectedHost.id === id) {
    nextSelected = fallbackHost(next);
    if (nextSelected) {
      nextSelected.lastSelected = true;
      await nextSelected.save();
    }
  }
  store.setValue({ hosts: next, selectedHost: nextSelected });
};

export function useKnownHosts(): KnownHostsHook {
  const state = useSharedStore(store);
  return { ...state, select, add, update: updateKnownHost, remove };
}

export const getKnownHosts = (): Promise<KnownHostsValue> => store.whenReady();
