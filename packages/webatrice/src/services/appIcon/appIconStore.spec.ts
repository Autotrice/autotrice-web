import {
  clearCachedServerIcon,
  getAppIconSnapshot,
  loadCachedServerIcon,
  resetAppIconStoreForTests,
  saveCachedServerIcon,
  serverIconScope,
  setServerDefaultIcon,
  setUserCustomIcon,
  subscribeAppIcon,
} from './appIconStore';

describe('appIconStore', () => {
  beforeEach(() => {
    window.localStorage.clear();
    resetAppIconStoreForTests();
  });

  it('resolves user > server > builtin priority and notifies subscribers on change', () => {
    const listener = vi.fn();
    const unsub = subscribeAppIcon(listener);

    expect(getAppIconSnapshot()).toEqual({ src: '', serverSrc: '', source: 'builtin', isDefault: true });

    setServerDefaultIcon('https://server.example/icon.png');
    expect(getAppIconSnapshot()).toEqual({
      src: 'https://server.example/icon.png',
      serverSrc: 'https://server.example/icon.png',
      source: 'server',
      isDefault: false,
    });
    expect(listener).toHaveBeenCalledTimes(1);

    setUserCustomIcon('https://user.example/my.png');
    expect(getAppIconSnapshot()).toEqual({
      src: 'https://user.example/my.png',
      serverSrc: 'https://server.example/icon.png',
      source: 'user',
      isDefault: false,
    });
    expect(listener).toHaveBeenCalledTimes(2);

    setUserCustomIcon('');
    expect(getAppIconSnapshot().source).toBe('server');

    setServerDefaultIcon('');
    expect(getAppIconSnapshot()).toEqual({ src: '', serverSrc: '', source: 'builtin', isDefault: true });
    unsub();
  });

  it('persists and clears cached server icon per endpoint scope', () => {
    const scope = serverIconScope('wss://Commander.Tasogare.Moe:4748/');
    expect(scope).toBe('commander.tasogare.moe:4748');

    saveCachedServerIcon(scope, 'hash1', 'data:image/png;base64,AA==');
    expect(loadCachedServerIcon()).toEqual({ hash: 'hash1', url: 'data:image/png;base64,AA==' });
    expect(loadCachedServerIcon(scope)).toEqual({ hash: 'hash1', url: 'data:image/png;base64,AA==' });

    clearCachedServerIcon(scope);
    expect(loadCachedServerIcon(scope)).toBeNull();
  });
});
