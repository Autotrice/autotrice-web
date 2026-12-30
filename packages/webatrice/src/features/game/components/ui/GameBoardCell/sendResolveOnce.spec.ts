import type { WebClient } from '@autotrice/sockatrice';

import { sendResolveOnce } from './sendResolveOnce';

type ResolveCard = WebClient['request']['game']['resolveCard'];

function setup() {
  const resolveCard = vi.fn<ResolveCard>();
  const game = { resolveCard };
  return {
    game,
    resolveCard,
    options: (call: number) => resolveCard.mock.calls[call][2]!,
  };
}

describe('sendResolveOnce', () => {
  it('ignores a repeat until the server has answered', () => {
    const { game, resolveCard, options } = setup();
    sendResolveOnce(game, 1, 90);
    sendResolveOnce(game, 1, 90);
    sendResolveOnce(game, 1, 90, 1);
    expect(resolveCard).toHaveBeenCalledTimes(1);
    expect(resolveCard).toHaveBeenCalledWith(1, { cardId: 90 }, expect.anything());

    options(0).onSuccess!();
    sendResolveOnce(game, 1, 90);
    expect(resolveCard).toHaveBeenCalledTimes(2);
  });

  it('is usable again after an error, which is also how a lost answer and a disconnect end', () => {
    const { game, resolveCard, options } = setup();
    sendResolveOnce(game, 1, 90);
    options(0).onError!(1, {} as Parameters<NonNullable<ReturnType<typeof options>['onError']>>[1]);
    sendResolveOnce(game, 1, 90);
    expect(resolveCard).toHaveBeenCalledTimes(2);
  });

  it('lets "resolve all" through while one member resolves, and nothing after it for that card', () => {
    const { game, resolveCard } = setup();
    sendResolveOnce(game, 1, 90);
    sendResolveOnce(game, 1, 90, 0);
    expect(resolveCard).toHaveBeenLastCalledWith(1, { cardId: 90, count: 0 }, expect.anything());
    sendResolveOnce(game, 1, 90, 0);
    sendResolveOnce(game, 1, 90, 5);
    expect(resolveCard).toHaveBeenCalledTimes(2);
  });

  it('sends whose trigger it is and the count the player saw, and keeps two players\' cards apart', () => {
    const { game, resolveCard } = setup();
    sendResolveOnce(game, 1, 90, undefined, { expectedOfferCount: 3 });
    sendResolveOnce(game, 1, 90, 0, { playerId: 2, expectedOfferCount: 4 });
    sendResolveOnce(game, 1, 90, 0, { playerId: 2, expectedOfferCount: 4 });
    expect(resolveCard.mock.calls.map(([, params]) => params)).toEqual([
      { cardId: 90, expectedOfferCount: 3 },
      { cardId: 90, count: 0, playerId: 2, expectedOfferCount: 4 },
    ]);
  });

  it('keeps cards, games and clients apart', () => {
    const { game, resolveCard } = setup();
    sendResolveOnce(game, 1, 90);
    sendResolveOnce(game, 1, 91);
    sendResolveOnce(game, 2, 90);
    expect(resolveCard).toHaveBeenCalledTimes(3);

    const other = setup();
    sendResolveOnce(other.game, 1, 90);
    expect(other.resolveCard).toHaveBeenCalledTimes(1);
  });
});
