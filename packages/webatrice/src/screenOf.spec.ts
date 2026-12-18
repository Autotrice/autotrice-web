import { screenOf } from './AppShellRoutes';

describe('screenOf', () => {
  it('names the screen by the first part of the path', () => {
    expect(screenOf('/game/3')).toBe('game');
    expect(screenOf('/game/4')).toBe(screenOf('/game/3'));
    expect(screenOf('/decks')).not.toBe(screenOf('/game/3'));
    expect(screenOf('/')).toBe('');
  });
});
