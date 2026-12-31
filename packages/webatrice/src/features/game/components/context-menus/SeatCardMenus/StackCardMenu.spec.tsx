import { fireEvent, screen, waitFor } from '@testing-library/react';
import { ZoneName, type GameCommands } from '@autotrice/sockatrice';
import { makeCard } from '@autotrice/data/testing';

import { chooseMenuPath, menuLabels, openMenus, renderSeatCell, type SeatGameSpec } from '../../../__test-utils__/seatFixtures';

vi.mock('../../../../../services/cards/catalog/lookup', async () =>
  (await import('../../../__test-utils__/unknownCardCatalog')).unknownCardCatalog());

const SPEC: SeatGameSpec = {
  localPlayerId: 1,
  seats: [
    { playerId: 1, stack: [makeCard({ id: 50, name: 'Counterspell' })] },
    { playerId: 2, stack: [makeCard({ id: 51, name: 'Shock' })] },
  ],
};

const renderMenu = (playerId: number, cardId: number, spec: SeatGameSpec = SPEC) => renderSeatCell(spec, playerId, {
  gameDialogs: { seatCardMenu: { kind: 'stack', playerId, cardId: String(cardId), x: 0, y: 0 } },
});

describe('StackCardMenu', () => {
  it('gives the owner desktop\'s stack menu, and moving a card sends it', () => {
    const { game } = renderMenu(1, 50);
    expect(menuLabels(openMenus()[0]).slice(0, 4)).toEqual(['Play', 'Play Face Down', 'Clone', 'Copy']);
    chooseMenuPath('Move to', 'Graveyard');
    expect(vi.mocked(game.moveCard).mock.calls[0][1]).toMatchObject({
      startZone: ZoneName.STACK,
      cardsToMove: { card: [{ cardId: 50 }] },
      targetZone: ZoneName.GRAVE,
    });
  });

  it('offers Resolve on the owner\'s stack card in an automated game, and sends it', () => {
    const { game } = renderMenu(1, 50, { ...SPEC, automateCardEffects: true });
    expect(menuLabels(openMenus()[0])[0]).toBe('Resolve');
    chooseMenuPath('Resolve');
    expect(game.resolveCard).toHaveBeenCalledWith(1, { cardId: 50 }, expect.anything());
  });

  it('offers Resolve on a trigger-offer token on the owner stack', () => {
    const spec: SeatGameSpec = {
      localPlayerId: 1,
      automateCardEffects: true,
      seats: [{ playerId: 1, stack: [makeCard({ id: 60, name: 'Soulherder', destroyOnZoneChange: true })] }],
    };
    const { game } = renderMenu(1, 60, spec);
    expect(menuLabels(openMenus()[0])[0]).toBe('Resolve');
    chooseMenuPath('Resolve');
    expect(game.resolveCard).toHaveBeenCalledWith(1, { cardId: 60 }, expect.anything());
  });

  it('treats a server ability token as a plain server Resolve, never a name-keyed client resolver', () => {
    const spec: SeatGameSpec = {
      localPlayerId: 1,
      automateCardEffects: true,
      seats: [{
        playerId: 1,
        stack: [makeCard({ id: 70, name: 'Counterspell', annotation: 'Ability: Draw a card. Resolve to run it.' })],
      }],
    };
    const { game } = renderMenu(1, 70, spec);
    expect(menuLabels(openMenus()[0])[0]).toBe('Resolve');
    expect(menuLabels(openMenus()[0])).not.toContain('Copy');
    chooseMenuPath('Resolve');
    expect(game.resolveCard).toHaveBeenCalledWith(1, { cardId: 70 }, expect.anything());
  });

  it('hides Resolve when the game does not automate card effects', () => {
    renderMenu(1, 50);
    expect(menuLabels(openMenus()[0])).not.toContain('Resolve');
  });

  it('never offers Resolve on another player\'s stack card', () => {
    renderMenu(2, 51, { ...SPEC, automateCardEffects: true });
    expect(menuLabels(openMenus()[0])).not.toContain('Resolve');
  });

  it('gives another player\'s stack card only the viewer\'s items', () => {
    renderMenu(2, 51);
    expect(menuLabels(openMenus()[0])).toEqual(['Draw arrow...', 'Clone', 'Copy', 'Select All']);
  });
  it.each([1, 2])('copies a spell on seat %i\'s stack without its annotation or changed P/T', (playerId) => {
    const stack = [makeCard({ id: 54, name: 'Bear', providerId: 'art', pt: '9/9', annotation: 'note' })];
    const seats = [1, 2].map((id) => ({ playerId: id, stack: id === playerId ? stack : [] }));
    const { game } = renderMenu(playerId, 54, { localPlayerId: 1, seats });
    chooseMenuPath('Copy');
    expect(game.createToken).toHaveBeenCalledExactlyOnceWith(1, expect.objectContaining({
      cardName: 'Bear', cardProviderId: 'art', pt: '', annotation: '',
    }));
  });

  it.each([
    [1, 'Clone'], [2, 'Clone'], [1, 'Copy'], [2, 'Copy'],
  ])('on a face-down spell of seat %i, %s makes a nameless face-down 2/2 (#644)', (playerId, item) => {
    const spec: SeatGameSpec = {
      localPlayerId: 1,
      seats: [
        { playerId: 1, stack: [makeCard({ id: 52, name: 'Hidden Morph', providerId: 'secret', faceDown: true })] },
        { playerId: 2, stack: [makeCard({ id: 53, name: 'Hidden Morph', providerId: 'secret', faceDown: true })] },
      ],
    };
    const { game } = renderMenu(playerId, playerId === 1 ? 52 : 53, spec);
    chooseMenuPath(item);
    expect(game.createToken).toHaveBeenCalledExactlyOnceWith(1, expect.objectContaining({
      cardName: '', cardProviderId: '', pt: '2/2', faceDown: true,
    }));
    expect(JSON.stringify(vi.mocked(game.createToken).mock.calls)).not.toMatch(/Hidden Morph|secret/);
  });

  describe('Pay cost', () => {
    const NONE = { w: 0, u: 0, b: 0, r: 0, g: 0, c: 0 };
    const plan = (overrides: Partial<GameCommands.PayCostPlan> = {}): GameCommands.PayCostPlan => ({
      status: 'forced', paid: false, cost: 'U U', baseCost: 'U U', commanderTax: 0,
      pool: { ...NONE, u: 2 }, spend: { ...NONE, u: 2 }, life: 0, shortfall: 0,
      reasons: [], issues: [], sources: [], needsTap: false, adjustments: [], ...overrides,
    });

    it('offers Pay cost only in an automated game, and never on its own', () => {
      renderMenu(1, 50);
      expect(menuLabels(openMenus()[0])).not.toContain('Pay cost...');
    });

    it('previews the cost, then sends the chosen payment on confirm', async () => {
      const { game } = renderMenu(1, 50, { ...SPEC, automateCardEffects: true });
      vi.mocked(game.payCost).mockImplementation((_gameId, _params, onResult) => onResult({ status: 'plan', plan: plan() }));
      chooseMenuPath('Pay cost...');
      // The server's alternative-cost list is asked first, so the preview follows asynchronously.
      await waitFor(() => expect(game.payCost).toHaveBeenCalledWith(1, { cardId: 50, preview: true }, expect.any(Function)));
      expect(screen.getByRole('dialog')).toBeInTheDocument();
      expect(screen.getByTestId('pay-cost-cost')).toHaveTextContent('U U');
      vi.mocked(game.payCost).mockImplementation((_gameId, _params, onResult) =>
        onResult({ status: 'plan', plan: plan({ paid: true }) }));
      fireEvent.click(screen.getByRole('button', { name: 'PayCostDialog.confirm' }));
      expect(game.payCost).toHaveBeenLastCalledWith(
        1,
        { cardId: 50, payment: { ...NONE, u: 2 } },
        expect.any(Function),
      );
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it('taps a suggested source when picked before paying', async () => {
      const { game } = renderMenu(1, 50, { ...SPEC, automateCardEffects: true });
      const withSource = plan({
        sources: [{
          cardId: 90,
          cardName: 'Llanowar Elves',
          abilityIndex: 1,
          abilityKey: 'add-ability:90:1',
          produces: 'G',
          choose: true,
          amount: 1,
        }],
      });
      vi.mocked(game.payCost).mockImplementation((_gameId, _params, onResult) => onResult({ status: 'plan', plan: withSource }));
      chooseMenuPath('Pay cost...');
      await waitFor(() => expect(screen.getByRole('dialog')).toBeInTheDocument());
      fireEvent.click(screen.getByRole('button', { name: 'PayCostDialog.sourceChoose G' }));
      fireEvent.click(screen.getByRole('button', { name: 'PayCostDialog.confirm' }));
      expect(game.payCost).toHaveBeenLastCalledWith(
        1,
        {
          cardId: 50,
          payment: { ...NONE, u: 2 },
          sources: [{ cardId: 90, abilityIndex: 1, abilityKey: 'add-ability:90:1', choice: ['G'] }],
        },
        expect.any(Function),
      );
    });

    it('closes the panel on Escape through the shared keyboard owner', async () => {
      const { game } = renderMenu(1, 50, { ...SPEC, automateCardEffects: true });
      vi.mocked(game.payCost).mockImplementation((_gameId, _params, onResult) => onResult({ status: 'plan', plan: plan() }));
      chooseMenuPath('Pay cost...');
      await waitFor(() => expect(screen.getByRole('dialog')).toHaveAttribute('data-cost-panel'));
      // useTopSurfaceKeys registers on the Escape stack in useEffect; wait for it to handle Escape under heavy CI load.
      await waitFor(() => {
        fireEvent.keyDown(window, { key: 'Escape' });
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      });
      expect(game.moveCard).not.toHaveBeenCalled();
    });

    it('offers pay by hand inside the shared panel and leaves the spell on the stack', async () => {
      const { game } = renderMenu(1, 50, { ...SPEC, automateCardEffects: true });
      vi.mocked(game.payCost).mockImplementation((_gameId, _params, onResult) => onResult({ status: 'plan', plan: plan() }));
      chooseMenuPath('Pay cost...');
      await waitFor(() => expect(screen.getByRole('dialog')).toHaveAttribute('data-cost-panel'));
      fireEvent.click(screen.getByRole('button', { name: 'PayCostDialog.payByHand' }));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(game.moveCard).not.toHaveBeenCalled();
      expect(game.payCost).not.toHaveBeenCalledWith(
        1,
        expect.objectContaining({ payment: expect.anything() }),
        expect.any(Function),
      );
    });

    it('shows a refusal and leaves the spell where it is', async () => {
      const { game } = renderMenu(1, 50, { ...SPEC, automateCardEffects: true });
      vi.mocked(game.payCost).mockImplementation((_gameId, _params, onResult) => onResult({ status: 'refused' }));
      chooseMenuPath('Pay cost...');
      await waitFor(() => expect(screen.getByRole('dialog')).toHaveTextContent('PayCostDialog.refused'));
      expect(screen.queryByRole('button', { name: 'PayCostDialog.confirm' })).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'PayCostDialog.cancel' }));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(game.moveCard).not.toHaveBeenCalled();
    });
  });
});
