import { configuredServer, isLockedServer, lockedServerFor } from './serverLock';

const site = { protocol: 'https:', hostname: 'commander.tasogare.moe', port: '' };

describe('lockedServerFor (DanFLewis/webatrice#356)', () => {
  it('locks a production build to the site\'s own /servatrice', () => {
    expect(lockedServerFor({ PROD: true }, site)).toEqual({
      name: 'commander.tasogare.moe',
      host: 'commander.tasogare.moe/servatrice',
      port: '443',
      editable: false,
    });
  });

  it('keeps an explicit port, and uses 80 for plain http', () => {
    expect(lockedServerFor({ PROD: true }, { ...site, port: '8443' })).toMatchObject({
      host: 'commander.tasogare.moe:8443/servatrice',
      port: '8443',
    });
    expect(lockedServerFor({ PROD: true }, { ...site, protocol: 'http:' })?.port).toBe('80');
  });

  it('leaves dev builds and opted-out production builds unlocked', () => {
    expect(lockedServerFor({ PROD: false }, site)).toBeNull();
    expect(lockedServerFor({ PROD: true, VITE_ALLOW_SERVER_CHOICE: 'true' }, site)).toBeNull();
  });

  it('locks to VITE_SERVER_URL when the client is hosted apart from its server', () => {
    expect(lockedServerFor({ PROD: true, VITE_SERVER_URL: 'wss://game.example/servatrice' }, site)).toEqual({
      name: 'game.example',
      host: 'game.example/servatrice',
      port: '443',
      editable: false,
    });
    expect(lockedServerFor({ PROD: true, VITE_SERVER_URL: '' }, site)?.host).toBe('commander.tasogare.moe/servatrice');
    expect(lockedServerFor({ PROD: false, VITE_SERVER_URL: 'game.example/servatrice' }, site)).toBeNull();
    expect(lockedServerFor({ PROD: true, VITE_SERVER_URL: 'game.example/servatrice' }, { ...site, hostname: '' }))
      .toMatchObject({ host: 'game.example/servatrice' });
  });

  it('reads a server address with or without a scheme, port or path', () => {
    expect(configuredServer('game.example/servatrice/')).toMatchObject({ host: 'game.example/servatrice', port: '443' });
    expect(configuredServer('wss://game.example:8443/servatrice')).toMatchObject({
      host: 'game.example:8443/servatrice',
      port: '8443',
    });
    expect(configuredServer('ws://game.example:4748')).toMatchObject({ host: 'game.example', port: '4748' });
    expect(configuredServer('ws://game.example')).toMatchObject({ port: '80' });
    expect(configuredServer(undefined)).toBeNull();
    expect(configuredServer('  ')).toBeNull();
    expect(configuredServer('wss://')).toBeNull();
  });

  it('matches a stored host by address and port', () => {
    const locked = lockedServerFor({ PROD: true }, site);
    expect(isLockedServer({ host: 'commander.tasogare.moe/servatrice', port: '443' }, locked)).toBe(true);
    expect(isLockedServer({ host: 'server.cockatrice.us/servatrice', port: '443' }, locked)).toBe(false);
    expect(isLockedServer({ host: 'commander.tasogare.moe/servatrice', port: '443' }, null)).toBe(false);
  });
});
