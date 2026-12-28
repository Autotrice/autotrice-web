import { buildTrayActions, type TrayActionState } from './trayActionList';

const disabledById = (state: TrayActionState) =>
  Object.fromEntries(buildTrayActions(state).map((a) => [a.id, a.disabled]));

describe('buildTrayActions', () => {
  it('lists the seven tray actions with the fork bindings they print', () => {
    const actions = buildTrayActions({ canAct: true, canRoll: true, deckCount: 40, hasLastToken: true });
    expect(actions.map((a) => [a.id, a.shortcut, a.disabled])).toEqual([
      ['untapAll', 'game.untapAll', false],
      ['draw', 'game.drawCard', false],
      ['shuffle', 'game.shuffleLibrary', false],
      ['drawN', 'game.drawMultipleCards', false],
      ['rollDie', 'game.rollDice', false],
      ['createToken', 'game.createToken', false],
      ['repeatToken', 'game.createAnotherToken', false],
    ]);
  });

  it('enables repeat-token only once a token has been created', () => {
    const find = (hasLastToken: boolean) => buildTrayActions({ canAct: true, canRoll: true, deckCount: 40, hasLastToken })
      .find((a) => a.id === 'repeatToken')!;
    expect(find(false).disabled).toBe(true);
    expect(find(true).disabled).toBe(false);
  });

  it('disables library actions on an empty library and shuffling a single card', () => {
    expect(disabledById({ canAct: true, canRoll: true, deckCount: 0, hasLastToken: true })).toMatchObject({
      untapAll: false,
      draw: true,
      shuffle: true,
      drawN: true,
      rollDie: false,
      createToken: false,
      repeatToken: false,
    });
    expect(disabledById({ canAct: true, canRoll: true, deckCount: 1, hasLastToken: true }))
      .toMatchObject({ draw: false, shuffle: true, drawN: false });
  });

  it('disables everything that acts on the seat when the viewer cannot act', () => {
    const actions = buildTrayActions({ canAct: false, canRoll: false, deckCount: 40, hasLastToken: true });
    expect(actions.every((a) => a.disabled)).toBe(true);
  });

  it('offers repeatToken right after createToken, disabled until a token has been created', () => {
    const ids = buildTrayActions({ canAct: true, canRoll: true, deckCount: 40, hasLastToken: false }).map((a) => a.id);
    expect(ids.indexOf('repeatToken')).toBe(ids.indexOf('createToken') + 1);

    const without = disabledById({ canAct: true, canRoll: true, deckCount: 40, hasLastToken: false });
    expect(without.repeatToken).toBe(true);
    expect(without.createToken).toBe(false);

    const withLast = disabledById({ canAct: true, canRoll: true, deckCount: 40, hasLastToken: true });
    expect(withLast.repeatToken).toBe(false);

    const readOnly = disabledById({ canAct: false, canRoll: true, deckCount: 40, hasLastToken: true });
    expect(readOnly.repeatToken).toBe(true);

    const spent = disabledById({ canAct: true, canRoll: true, deckCount: 40, hasLastToken: true, canCreateTokens: false });
    expect(spent.repeatToken).toBe(true);
    expect(spent.createToken).toBe(false);
  });
});
