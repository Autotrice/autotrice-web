import { isLockedServer, lockedServerFor } from './serverLock';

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

  it('matches a stored host by address and port', () => {
    const locked = lockedServerFor({ PROD: true }, site);
    expect(isLockedServer({ host: 'commander.tasogare.moe/servatrice', port: '443' }, locked)).toBe(true);
    expect(isLockedServer({ host: 'server.cockatrice.us/servatrice', port: '443' }, locked)).toBe(false);
    expect(isLockedServer({ host: 'commander.tasogare.moe/servatrice', port: '443' }, null)).toBe(false);
  });
});
