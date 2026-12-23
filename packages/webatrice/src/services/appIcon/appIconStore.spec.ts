import {
  clearCachedServerIcon,
  getAppIcon,
  loadCachedServerIcon,
  resetAppIconStoreForTests,
  saveCachedServerIcon,
  serverIconScope,
  setServerDefaultIcon,
  subscribeAppIcon,
} from './appIconStore';

describe('appIconStore', () => {
  beforeEach(() => {
    window.localStorage.clear();
    resetAppIconStoreForTests();
  });

  it('returns the trimmed server icon, or nothing for the built-in one, and notifies on change only', () => {
    const listener = vi.fn();
    const unsub = subscribeAppIcon(listener);
    expect(getAppIcon()).toBe('');

    setServerDefaultIcon(' https://server.example/icon.png ');
    expect(getAppIcon()).toBe('https://server.example/icon.png');
    setServerDefaultIcon('https://server.example/icon.png');
    expect(listener).toHaveBeenCalledTimes(1);

    setServerDefaultIcon('');
    expect(getAppIcon()).toBe('');
    expect(listener).toHaveBeenCalledTimes(2);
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
