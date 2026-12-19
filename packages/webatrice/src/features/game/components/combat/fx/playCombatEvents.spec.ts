import { combatFxMiddleware, playCombatEvents, playDamage, setCombatFxGame } from './CombatFxLayer';
import { IMPACT_AT, STRIKE } from './combatMotion';

const IMPACT_MS = Math.round(STRIKE.duration * IMPACT_AT);

function place(attributes: Record<string, string>) {
  const element = document.createElement('div');
  Object.entries(attributes).forEach(([name, value]) => element.setAttribute(name, value));
  element.getBoundingClientRect = () => DOMRect.fromRect({ x: 0, y: 0, width: 20, height: 20 });
  const animate = vi.fn(() => ({}) as Animation);
  element.animate = animate;
  document.body.appendChild(element);
  return { element, animate };
}

const bursts = () => document.querySelectorAll('[data-testid="combat-burst"]');

beforeEach(() => {
  // jsdom has no Web Animations; the bursts the code adds to the page need an animate().
  Object.defineProperty(HTMLElement.prototype, 'animate', {
    configurable: true,
    writable: true,
    value: () => ({ finished: new Promise(() => undefined) }) as Animation,
  });
});

afterEach(() => {
  document.body.innerHTML = '';
  setCombatFxGame(null);
  delete (HTMLElement.prototype as { animate?: unknown }).animate;
});

describe('playCombatEvents', () => {
  it('lunges an unblocked attacker at the defender\'s life total, which shakes and flashes as the blow lands', () => {
    const attacker = place({ 'data-card-id': '10', 'data-card-zone': 'table', 'data-card-owner': '1' });
    const life = place({ 'data-arrow-target-kind': 'player', 'data-arrow-target-player-id': '2' });
    playCombatEvents([{
      kind: 'strike', attacker: { playerId: 1, cardId: 10 }, target: { kind: 'player', playerId: 2 }, hitsTarget: true,
    }]);
    expect(attacker.animate).toHaveBeenCalledTimes(1);
    expect(life.animate).toHaveBeenCalledWith(expect.any(Array), expect.objectContaining({ delay: IMPACT_MS }));
    expect(bursts()).toHaveLength(1);
  });

  it('skips moments whose cards are not on screen', () => {
    expect(() => playCombatEvents([
      { kind: 'block', blocker: { playerId: 2, cardId: 20 }, attacker: { playerId: 1, cardId: 10 } },
    ])).not.toThrow();
  });
});

describe('playDamage', () => {
  it('flashes and shakes each damaged card, on the strike\'s impact during combat', () => {
    const blocker = place({ 'data-card-id': '20', 'data-card-zone': 'table', 'data-card-owner': '2' });
    playDamage([{ playerId: 2, cardId: 20 }], true);
    expect(blocker.animate).toHaveBeenCalledWith(expect.any(Array), expect.objectContaining({ delay: IMPACT_MS }));
    expect(bursts()).toHaveLength(1);
  });
});

describe('combatFxMiddleware', () => {
  it('passes every action on, and looks only at the shown game\'s', () => {
    const next = vi.fn((action: unknown) => action);
    const getState = vi.fn(() => ({}));
    const run = combatFxMiddleware({ dispatch: vi.fn(), getState })(next);
    const other = { type: 'games/cardAttrChanged', payload: { gameId: 2 } };
    expect(run(other)).toBe(other);
    expect(getState).not.toHaveBeenCalled();
    setCombatFxGame(1);
    run({ type: 'games/somethingElse', payload: { gameId: 3 } });
    expect(getState).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledTimes(2);
  });
});
