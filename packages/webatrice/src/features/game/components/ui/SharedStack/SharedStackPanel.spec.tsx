import { useEffect } from 'react';
import { create } from '@bufbuild/protobuf';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { games } from '@autotrice/data';
import { ZoneName } from '@autotrice/sockatrice';
import { Event_GameLogNotice_NoticeType, ServerInfo_PromptSchema } from '@autotrice/sockatrice/generated';
import { makeCard } from '@autotrice/data/testing';

import { createMockWebClient, renderWithProviders } from '../../../../../__test-utils__';
import { lookupCard } from '../../../../../services/cards/catalog/lookup';
import { buildSeatGameState, cardEl, type SeatGameSpec } from '../../../__test-utils__/seatFixtures';
import { setTargetingMode } from '../../../hooks/boardInteractionMode';
import type { GameDialogs } from '../../../hooks/dialogs/gameDialogs.types';
import { createPendingPointerStore } from '../../../hooks/pendingPointerStore';
import type { PendingTargetPicker } from '../../../hooks/usePendingTarget';
import { GameIdProvider } from '../GameIdContext';
import { GameReadOnlyProvider } from '../GameReadOnlyContext';
import { PendingTargetProvider } from '../PendingTargetContext';
import {
  ClientStackResolverProvider,
  useClientStackResolver,
  type ClientStackResolverFn,
} from '../ClientStackResolverContext';
import SharedStackPanel, { STACK_PANEL_ANCHOR, STACK_PANEL_MAX_HEIGHT } from './SharedStackPanel';

vi.mock('../../../../../services/cards/catalog/lookup', async () =>
  (await import('../../../__test-utils__/unknownCardCatalog')).unknownCardCatalog());

const WRATH = makeCard({ id: 50, name: 'Wrath of God' });
const COUNTERSPELL = makeCard({ id: 60, name: 'Counterspell' });
const BEAR = makeCard({ id: 51, name: 'Grizzly Bears' });

const found = (name: string, typeLine: string, extra: Record<string, unknown> = {}) =>
  ({ found: true, source: 'scryfall', name, typeLine, printings: [], ...extra }) as Awaited<ReturnType<typeof lookupCard>>;

afterEach(() => {
  setTargetingMode(1, null);
  vi.mocked(lookupCard).mockImplementation(async (name: string) =>
    ({ found: false, source: 'unknown', name, printings: [] }) as Awaited<ReturnType<typeof lookupCard>>);
});

function RegisterClientResolver({ resolver }: { resolver: ClientStackResolverFn }) {
  const { registerResolver } = useClientStackResolver();
  useEffect(() => registerResolver(resolver), [registerResolver, resolver]);
  return null;
}

function renderStack(
  spec: SeatGameSpec,
  {
    stackOrder,
    openSeatCardMenu,
    clientResolver,
    pendingTarget,
    mutate,
    readOnly,
  }: {
    mutate?: (state: ReturnType<typeof buildSeatGameState>) => void;
    stackOrder?: { playerId: number; cardId: number }[];
    openSeatCardMenu?: GameDialogs['openSeatCardMenu'];
    clientResolver?: ClientStackResolverFn;
    pendingTarget?: PendingTargetPicker;
    readOnly?: boolean;
  } = {},
) {
  const preloadedState = buildSeatGameState(spec);
  if (stackOrder) {
    preloadedState.games.games[1].stackOrder = stackOrder;
  }
  mutate?.(preloadedState);
  const webClient = createMockWebClient();
  // A trigger row asks the server for targets before deciding between targeting and resolving; a plain trigger has none.
  vi.mocked(webClient.request.game.queryValidTargets).mockImplementation(((
    _gameId: number, _params: unknown, onResponse: (resp: unknown) => void,
  ) => {
    onResponse({ status: 2 });
  }) as never);
  const body = (
    <GameReadOnlyProvider value={readOnly ?? false}>
      <GameIdProvider value={1}>
        <ClientStackResolverProvider>
          {clientResolver && <RegisterClientResolver resolver={clientResolver} />}
          <SharedStackPanel />
        </ClientStackResolverProvider>
      </GameIdProvider>
    </GameReadOnlyProvider>
  );
  const utils = renderWithProviders(
    pendingTarget ? <PendingTargetProvider value={pendingTarget}>{body}</PendingTargetProvider> : body,
    {
      preloadedState,
      webClient,
      cardVisualState: { canActFor: (id) => Boolean(spec.judge) || id === spec.localPlayerId },
      gameDialogs: openSeatCardMenu ? { openSeatCardMenu } : undefined,
    },
  );
  return { ...utils, game: webClient.request.game };
}

describe('SharedStackPanel', () => {
  it('renders nothing when no player has cards on the stack', () => {
    renderStack({
      localPlayerId: 1,
      seats: [
        { playerId: 1, name: 'Alex' },
        { playerId: 2, name: 'Kess' },
      ],
    });
    expect(screen.queryByTestId('shared-stack')).not.toBeInTheDocument();
  });

  it('follows the server stack order over seat order, and keeps seat order without one', async () => {
    const spec: SeatGameSpec = {
      localPlayerId: 1,
      seats: [
        { playerId: 1, name: 'Alex', stack: [WRATH] },
        { playerId: 2, name: 'Kess', stack: [COUNTERSPELL] },
      ],
    };
    const renderedCardIds = () =>
      Array.from(screen.getByTestId('shared-stack').querySelectorAll('[data-card][data-zone="stack"]'))
        .map((el) => el.getAttribute('data-card-id'));

    const { unmount } = renderStack(spec);
    await act(async () => {});
    expect(renderedCardIds()).toEqual(['50', '60']);
    unmount();

    renderStack(spec, {
      stackOrder: [
        { playerId: 2, cardId: COUNTERSPELL.id },
        { playerId: 1, cardId: WRATH.id },
      ],
    });
    await act(async () => {});
    expect(renderedCardIds()).toEqual(['60', '50']);
  });

  it('shows all players\' spells in cross-player LIFO order and resolves the top own spell via Forge when automated', async () => {
    vi.mocked(lookupCard).mockImplementation(async (name: string) =>
      name === 'Wrath of God' ? found(name, 'Sorcery') : found(name, 'Instant'));
    const { game } = renderStack(
      {
        localPlayerId: 1,
        automateCardEffects: true,
        seats: [
          { playerId: 1, name: 'Alex', stack: [WRATH] },
          { playerId: 2, name: 'Kess', stack: [COUNTERSPELL] },
        ],
      },
      {
        stackOrder: [
          { playerId: 2, cardId: COUNTERSPELL.id },
          { playerId: 1, cardId: WRATH.id },
        ],
      },
    );
    await waitFor(() => expect(lookupCard).toHaveBeenCalledWith('Wrath of God'));
    await act(async () => {});

    const cards = screen.getByTestId('shared-stack').querySelectorAll('[data-card][data-zone="stack"]');
    expect(Array.from(cards).map((el) => el.getAttribute('data-card-id'))).toEqual(['60', '50']);
    expect(cardEl(WRATH.id, 'stack')).toHaveAttribute('data-card-owner', '1');
    expect(cardEl(COUNTERSPELL.id, 'stack')).toHaveAttribute('data-card-owner', '2');

    fireEvent.click(screen.getByTestId('stack-resolve'));
    await waitFor(() => expect(game.resolveCard).toHaveBeenCalledWith(1, { cardId: WRATH.id }, expect.anything()));
    expect(game.moveCard).not.toHaveBeenCalled();
  });

  it('moves a permanent from the stack to the battlefield with P/T and cipt when Resolve is clicked, even in automated games', async () => {
    vi.mocked(lookupCard).mockImplementation(async (name: string) =>
      found(name, 'Creature — Bear', { power: '2', toughness: '2', cipt: true }));
    const { game } = renderStack({
      localPlayerId: 1,
      automateCardEffects: true,
      seats: [{ playerId: 1, name: 'Alex', stack: [BEAR] }],
    });
    await waitFor(() => expect(lookupCard).toHaveBeenCalledWith('Grizzly Bears'));
    await act(async () => {});

    fireEvent.click(screen.getByTestId('stack-resolve'));
    await waitFor(() => expect(game.moveCard).toHaveBeenCalledTimes(1));
    expect(game.resolveCard).not.toHaveBeenCalled();
    expect(vi.mocked(game.moveCard).mock.calls[0][1]).toMatchObject({
      startPlayerId: 1,
      startZone: ZoneName.STACK,
      cardsToMove: { card: [{ cardId: BEAR.id, pt: '2/2', tapped: true }] },
      targetPlayerId: 1,
      targetZone: ZoneName.TABLE,
    });
  });

  it('routes an Aura spell through server resolveCard on Resolve click and double-click in automated games', async () => {
    vi.mocked(lookupCard).mockImplementation(async (name: string) =>
      found(name, 'Enchantment — Aura'));
    const aura = makeCard({ id: 75, name: 'Rancor' });
    const { game } = renderStack({
      localPlayerId: 1,
      automateCardEffects: true,
      seats: [{ playerId: 1, name: 'Alex', stack: [aura] }],
    });
    await waitFor(() => expect(lookupCard).toHaveBeenCalledWith('Rancor'));
    await act(async () => {});

    fireEvent.click(screen.getByTestId('stack-resolve'));
    await waitFor(() => expect(game.resolveCard).toHaveBeenCalledTimes(1));
    expect(game.resolveCard).toHaveBeenLastCalledWith(1, { cardId: aura.id }, expect.anything());
    expect(game.moveCard).not.toHaveBeenCalled();

    fireEvent.doubleClick(cardEl(aura.id, 'stack'));
    await waitFor(() => expect(game.resolveCard).toHaveBeenCalledTimes(2));
    expect(game.moveCard).not.toHaveBeenCalled();
  });

  it('still moves an Aura manually onto the battlefield when automateCardEffects is off', async () => {
    vi.mocked(lookupCard).mockImplementation(async (name: string) =>
      found(name, 'Enchantment — Aura'));
    const aura = makeCard({ id: 76, name: 'Rancor' });
    const { game } = renderStack({
      localPlayerId: 1,
      automateCardEffects: false,
      seats: [{ playerId: 1, name: 'Alex', stack: [aura] }],
    });
    await waitFor(() => expect(lookupCard).toHaveBeenCalledWith('Rancor'));
    await act(async () => {});

    fireEvent.click(screen.getByTestId('stack-resolve'));
    await waitFor(() => expect(game.moveCard).toHaveBeenCalledTimes(1));
    expect(game.resolveCard).not.toHaveBeenCalled();
    expect(vi.mocked(game.moveCard).mock.calls[0][1]).toMatchObject({
      startZone: ZoneName.STACK,
      cardsToMove: { card: [{ cardId: aura.id }] },
      targetZone: ZoneName.TABLE,
    });
  });

  it('uses activeFace to route Creature front via moveCard and Aura back face via resolveCard', async () => {
    vi.mocked(lookupCard).mockImplementation(async (name: string) =>
      found(name, 'Creature — Human // Enchantment — Aura', {
        faces: [
          { name: 'Front Side', typeLine: 'Creature — Human', power: '2', toughness: '2' },
          { name: 'Back Aura', typeLine: 'Enchantment — Aura' },
        ],
      }));
    const frontCast = makeCard({ id: 81, name: 'Split DFC', activeFace: 'Front Side' });
    const backAuraCast = makeCard({ id: 82, name: 'Split DFC', activeFace: 'Back Aura' });
    const { game } = renderStack({
      localPlayerId: 1,
      automateCardEffects: true,
      seats: [{ playerId: 1, name: 'Alex', stack: [frontCast, backAuraCast] }],
    });
    await waitFor(() => expect(lookupCard).toHaveBeenCalledWith('Split DFC'));
    await act(async () => {});

    fireEvent.click(screen.getByTestId('stack-resolve'));
    await waitFor(() => expect(game.resolveCard).toHaveBeenCalledWith(1, { cardId: backAuraCast.id }, expect.anything()));
    expect(game.moveCard).not.toHaveBeenCalled();

    fireEvent.click(cardEl(frontCast.id, 'stack'));
    fireEvent.click(screen.getByTestId('stack-resolve'));
    await waitFor(() => expect(game.moveCard).toHaveBeenCalledTimes(1));
    expect(game.resolveCard).toHaveBeenCalledTimes(1);
  });

  describe('cast face (autotrice#2585)', () => {
    const twoFaces = (layout: string, front: [string, string, string?], back: [string, string, string?], extra = {}) => {
      const face = ([name, typeLine, pt]: [string, string, string?]) => ({
        name, typeLine, ...(pt ? { power: pt.split('/')[0], toughness: pt.split('/')[1] } : {}),
      });
      return found(`${front[0]} // ${back[0]}`, `${front[1]} // ${back[1]}`, { layout, faces: [face(front), face(back)], ...extra });
    };
    // cards.xml files a "Creature // Sorcery" card under creatures (row 2).
    const KNIGHT = twoFaces(
      'adventure', ['Mosswood Dreadknight', 'Creature — Human Knight', '3/2'], ['Dread Whispers', 'Sorcery — Adventure'], { tableRow: 2 },
    );
    const OMEN = twoFaces(
      'omen', ['Dirgur Island Dragon', 'Creature — Dragon', '4/4'], ['Skimming Strike', 'Instant — Omen'], { tableRow: 2 },
    );
    const MODAL = twoFaces('modal_dfc', ['Test Mage', 'Creature — Wizard', '2/2'], ['Test Blast', 'Sorcery'], { tableRow: 2 });
    const REVERSED = twoFaces('modal_dfc', ['Test Lesson', 'Sorcery'], ['Test Pupil', 'Creature — Wizard', '1/4'], { tableRow: 2 });
    const SPLIT = twoFaces('split', ['Fire', 'Instant'], ['Ice', 'Instant'], { tableRow: 3 });
    const AFTERMATH = twoFaces('split', ['Dusk', 'Sorcery'], ['Dawn', 'Sorcery'], { tableRow: 3 });
    const XML_ONLY = found('Mosswood Dreadknight // Dread Whispers', 'Creature — Human Knight // Sorcery — Adventure', { tableRow: 2 });

    const stackOf = async (
      meta: ReturnType<typeof found>,
      activeFaces: readonly string[],
      { automate = true, over = {} }: { automate?: boolean; over?: object } = {},
    ) => {
      vi.mocked(lookupCard).mockResolvedValue(meta);
      const stack = activeFaces.map((activeFace, i) => makeCard({ id: 90 + i, name: meta.name, activeFace, ...over }));
      const { game } = renderStack({
        localPlayerId: 1, automateCardEffects: automate, seats: [{ playerId: 1, name: 'Alex', stack }],
      });
      await waitFor(() => expect(lookupCard).toHaveBeenCalledWith(meta.name));
      await act(async () => {});
      return game;
    };

    it.each([
      ['Adventure', KNIGHT, 'Dread Whispers'],
      ['Adventure known from cards.xml only', XML_ONLY, 'Dread Whispers'],
      ['Omen', OMEN, 'Skimming Strike'],
      ['modal back', MODAL, 'Test Blast'],
      ['modal front', REVERSED, 'Test Lesson'],
      ['split', SPLIT, 'Ice'],
      ['aftermath', AFTERMATH, 'Dawn'],
    ])('resolves the %s spell face on the server and moves nothing itself', async (_label, meta, face) => {
      const game = await stackOf(meta, [face]);
      fireEvent.click(screen.getByTestId('stack-resolve'));
      await waitFor(() => expect(game.resolveCard).toHaveBeenCalledWith(1, { cardId: 90 }, expect.anything()));
      expect(game.moveCard).not.toHaveBeenCalled();
    });

    it.each([
      ['Adventure', KNIGHT, 'Mosswood Dreadknight', '3/2'],
      ['Omen', OMEN, 'Dirgur Island Dragon', '4/4'],
      ['modal front', MODAL, 'Test Mage', '2/2'],
      ['modal back', REVERSED, 'Test Pupil', '1/4'],
    ])('puts the %s permanent face onto the battlefield with its own P/T', async (_label, meta, face, pt) => {
      const game = await stackOf(meta, [face]);
      fireEvent.click(screen.getByTestId('stack-resolve'));
      await waitFor(() => expect(game.moveCard).toHaveBeenCalledTimes(1));
      expect(vi.mocked(game.moveCard).mock.calls[0][1]).toMatchObject({
        targetZone: ZoneName.TABLE, y: 0, cardsToMove: { card: [{ cardId: 90, pt }] },
      });
      expect(game.resolveCard).not.toHaveBeenCalled();
    });

    it('treats an Adventure card without a face as its creature', async () => {
      const game = await stackOf(KNIGHT, ['']);
      fireEvent.click(screen.getByTestId('stack-resolve'));
      await waitFor(() => expect(game.moveCard).toHaveBeenCalledTimes(1));
      expect(vi.mocked(game.moveCard).mock.calls[0][1]).toMatchObject({ targetZone: ZoneName.TABLE });
    });

    it('resolves a copy of the Adventure spell on the server', async () => {
      const game = await stackOf(KNIGHT, ['Dread Whispers'], { over: { destroyOnZoneChange: true } });
      fireEvent.click(screen.getByTestId('stack-resolve'));
      await waitFor(() => expect(game.resolveCard).toHaveBeenCalledWith(1, { cardId: 90 }, expect.anything()));
      expect(game.moveCard).not.toHaveBeenCalled();
    });

    it('routes two stack objects of one card each by its own face', async () => {
      const game = await stackOf(KNIGHT, ['Mosswood Dreadknight', 'Dread Whispers']);
      fireEvent.doubleClick(cardEl(91, 'stack'));
      await waitFor(() => expect(game.resolveCard).toHaveBeenCalledWith(1, { cardId: 91 }, expect.anything()));
      expect(game.moveCard).not.toHaveBeenCalled();
      fireEvent.doubleClick(cardEl(90, 'stack'));
      await waitFor(() => expect(game.moveCard).toHaveBeenCalledTimes(1));
      expect(game.resolveCard).toHaveBeenCalledTimes(1);
    });

    it.each([
      ['Adventure', KNIGHT, 'Dread Whispers', ZoneName.EXILE],
      ['Omen', OMEN, 'Skimming Strike', ZoneName.GRAVE],
      ['split', SPLIT, 'Ice', ZoneName.GRAVE],
    ])('with automation off, moves a resolved %s spell off the stack, never onto the battlefield', async (_label, meta, face, zone) => {
      const game = await stackOf(meta, [face], { automate: false });
      fireEvent.click(screen.getByTestId('stack-resolve'));
      await waitFor(() => expect(game.moveCard).toHaveBeenCalledTimes(1));
      expect(vi.mocked(game.moveCard).mock.calls[0][1]).toMatchObject({ startZone: ZoneName.STACK, targetZone: zone });
      expect(game.resolveCard).not.toHaveBeenCalled();
    });
  });

  it('dispatches resolveCard for a server-offered trigger token even when its card name is a creature', async () => {
    vi.mocked(lookupCard).mockImplementation(async (name: string) =>
      found(name, 'Creature — Elemental', { power: '2', toughness: '2' }));
    const triggerOffer = makeCard({
      id: 77,
      name: 'Mulldrifter',
      destroyOnZoneChange: true,
      annotation: 'Trigger: when this enters. Resolve to run it, or move it away to decline.',
    });
    const { game } = renderStack({
      localPlayerId: 1,
      automateCardEffects: true,
      seats: [{ playerId: 1, name: 'Alex', stack: [triggerOffer] }],
    });
    await waitFor(() => expect(lookupCard).toHaveBeenCalledWith('Mulldrifter'));
    await act(async () => {});

    fireEvent.click(screen.getByTestId('stack-resolve'));
    await waitFor(() => expect(game.resolveCard).toHaveBeenCalledWith(1, { cardId: 77, expectedOfferCount: 1 }, expect.anything()));
    expect(game.moveCard).not.toHaveBeenCalled();
  });

  it('resolves an activated ability token on the server, never plays it as its creature source (webatrice #120)', async () => {
    vi.mocked(lookupCard).mockImplementation(async (name: string) =>
      found(name, 'Legendary Creature — Elder Sphinx', { power: '5', toughness: '4' }));
    const ability = makeCard({
      id: 78,
      name: 'Test Elder',
      destroyOnZoneChange: true,
      annotation: 'Ability: Create a token. Resolve to run it, or move it away to decline.',
    });
    const { game } = renderStack({
      localPlayerId: 1,
      automateCardEffects: true,
      seats: [{ playerId: 1, name: 'Alex', stack: [ability] }],
    });
    await waitFor(() => expect(lookupCard).toHaveBeenCalledWith('Test Elder'));
    await act(async () => {});

    fireEvent.click(screen.getByTestId('stack-resolve'));
    await waitFor(() => expect(game.resolveCard).toHaveBeenCalledWith(1, { cardId: 78 }, expect.anything()));
    expect(game.moveCard).not.toHaveBeenCalled();
  });

  it('shows an x30 badge on a grouped trigger offer and resolves one, N and all through count', async () => {
    const group = makeCard({
      id: 90,
      name: 'Treasure watcher',
      destroyOnZoneChange: true,
      offerCount: 30,
      annotation: 'Trigger: create a Treasure. x30',
    });
    const { game } = renderStack({
      localPlayerId: 1,
      automateCardEffects: true,
      seats: [{ playerId: 1, name: 'Alex', stack: [group] }],
    });
    await act(async () => {});

    expect(screen.getByTestId('stack-group-badge').textContent).toBe('x30');
    expect(screen.getByTestId('stack-group-count').textContent).toBe('x30');
    expect(screen.getByTestId('stack-group-merge')).toBeInTheDocument();
    expect(cardEl(90, 'stack').getAttribute('title')).toBe('Treasure watcher ×30: create a Treasure.');
    expect(cardEl(90, 'stack').getAttribute('aria-label')).toContain('30 grouped triggers');
    expect(screen.getByTestId('shared-stack').getAttribute('aria-label')).toContain('30');

    fireEvent.click(screen.getByTestId('stack-resolve'));
    await waitFor(() => expect(game.resolveCard).toHaveBeenLastCalledWith(1, { cardId: 90, expectedOfferCount: 30 }, expect.anything()));

    fireEvent.click(screen.getByTestId('stack-group-resolve-n'));
    await waitFor(() => expect(game.resolveCard).toHaveBeenLastCalledWith(
      1, { cardId: 90, count: 5, expectedOfferCount: 30 }, expect.anything()));

    fireEvent.change(screen.getByTestId('stack-group-batch'), { target: { value: '99' } });
    fireEvent.click(screen.getByTestId('stack-group-resolve-n'));
    await waitFor(() => expect(game.resolveCard).toHaveBeenLastCalledWith(
      1, { cardId: 90, count: 30, expectedOfferCount: 30 }, expect.anything()));

    fireEvent.click(screen.getByTestId('stack-group-resolve-all'));
    await waitFor(() => expect(game.resolveCard).toHaveBeenLastCalledWith(
      1, { cardId: 90, count: 0, expectedOfferCount: 30 }, expect.anything()));

    expect(screen.queryByTestId('stack-group-detail')).toBeNull();
    fireEvent.click(screen.getByTestId('stack-group-expand'));
    expect(screen.getByTestId('stack-group-detail').textContent).toContain('Treasure watcher');
    expect(screen.getByTestId('stack-group-detail').textContent).toContain('create a Treasure.');
  });

  describe('while a resolve request is on its way', () => {
    const GROUP = makeCard({
      id: 90,
      name: 'Treasure watcher',
      destroyOnZoneChange: true,
      offerCount: 30,
      annotation: 'Trigger: create a Treasure. x30',
    });
    const OTHER = makeCard({
      id: 91,
      name: 'Soulherder',
      destroyOnZoneChange: true,
      annotation: 'Trigger: return a creature.',
    });

    const renderUnanswered = async (stack = [GROUP]) => {
      const { game } = renderStack({
        localPlayerId: 1,
        automateCardEffects: true,
        seats: [{ playerId: 1, name: 'Alex', stack }],
      });
      vi.mocked(game.resolveCard).mockImplementation(() => {});
      await act(async () => {});
      return game;
    };

    const press = async (el: HTMLElement) => {
      await act(async () => {
        fireEvent.click(el);
      });
    };

    it('ignores a second press of Resolve and a double-click on the card, then takes the next one', async () => {
      const game = await renderUnanswered();
      await press(screen.getByTestId('stack-resolve'));
      await press(screen.getByTestId('stack-resolve'));
      await act(async () => {
        fireEvent.doubleClick(cardEl(90, 'stack'));
      });
      expect(game.resolveCard).toHaveBeenCalledTimes(1);

      vi.mocked(game.resolveCard).mock.calls[0][2]?.onSuccess?.();
      await press(screen.getByTestId('stack-resolve'));
      expect(game.resolveCard).toHaveBeenCalledTimes(2);
    });

    it('still sends a deliberate "resolve all", once', async () => {
      const game = await renderUnanswered();
      await press(screen.getByTestId('stack-resolve'));
      await press(screen.getByTestId('stack-group-resolve-all'));
      await press(screen.getByTestId('stack-group-resolve-all'));
      expect(game.resolveCard).toHaveBeenCalledTimes(2);
      expect(game.resolveCard).toHaveBeenLastCalledWith(1, { cardId: 90, count: 0, expectedOfferCount: 30 }, expect.anything());
    });

    it('ignores a repeat in the trigger list but resolves another trigger straight away', async () => {
      const game = await renderUnanswered([GROUP, OTHER]);
      const [first, second] = screen.getAllByTestId('stack-trigger-resolve');
      await press(first);
      await press(first);
      expect(game.resolveCard).toHaveBeenCalledTimes(1);
      await press(second);
      expect(game.resolveCard).toHaveBeenCalledTimes(2);
      const ids = vi.mocked(game.resolveCard).mock.calls.map(([, params]) => params.cardId);
      expect(new Set(ids)).toEqual(new Set([90, 91]));
    });

    it('ignores a second press while the card data is still being looked up', async () => {
      let finishLookup = () => {};
      vi.mocked(lookupCard).mockImplementation((name: string) => new Promise((resolve) => {
        const previous = finishLookup;
        finishLookup = () => {
          previous();
          resolve(found(name, 'Creature'));
        };
      }));
      const game = await renderUnanswered();
      vi.mocked(game.resolveCard).mockImplementation((_gameId, _params, options) => options?.onSuccess?.());
      await press(screen.getByTestId('stack-resolve'));
      await press(screen.getByTestId('stack-resolve'));
      expect(game.resolveCard).not.toHaveBeenCalled();
      await act(async () => finishLookup());
      expect(game.resolveCard).toHaveBeenCalledTimes(1);
    });
  });

  it('shows a plain trigger badge and a merge button, but no group count or resolve controls, for a single offer', async () => {
    const single = makeCard({
      id: 91,
      name: 'Soulherder',
      destroyOnZoneChange: true,
      annotation: 'Trigger: return a creature. Resolve to run it, or move it away to decline.',
    });
    renderStack({
      localPlayerId: 1,
      automateCardEffects: true,
      seats: [{ playerId: 1, name: 'Alex', stack: [single] }],
    });
    await act(async () => {});

    expect(screen.getByTestId('stack-trigger-badge').textContent).toContain('Trigger');
    expect(screen.queryByTestId('stack-group-badge')).toBeNull();
    expect(screen.queryByTestId('stack-group-count')).toBeNull();
    expect(screen.queryByTestId('stack-group-expand')).toBeNull();
    expect(screen.queryByTestId('stack-group-resolve-n')).toBeNull();
    expect(screen.queryByTestId('stack-group-resolve-all')).toBeNull();
    expect(screen.getByTestId('stack-group-merge')).toBeInTheDocument();
    expect(cardEl(91, 'stack').getAttribute('title')).toBeNull();
  });

  it('merges a single local trigger offer on click without resolving or moving it', async () => {
    const offer = makeCard({
      id: 92,
      name: 'Watcher',
      destroyOnZoneChange: true,
      annotation: 'Trigger: draw a card.',
    });
    const { game } = renderStack({
      localPlayerId: 1,
      automateCardEffects: true,
      seats: [{ playerId: 1, name: 'Alex', stack: [offer] }],
    });
    await act(async () => {});

    fireEvent.click(screen.getByTestId('stack-group-merge'));
    await waitFor(() => expect(game.resolveCard).toHaveBeenCalledTimes(1));
    expect(game.resolveCard).toHaveBeenCalledWith(1, { cardId: 92, merge: true });
    expect(game.moveCard).not.toHaveBeenCalled();
  });

  it('hides the merge button on a server ability token', async () => {
    const ability = makeCard({
      id: 93,
      name: 'Test Elder',
      destroyOnZoneChange: true,
      abilityToken: true,
      annotation: 'Trigger: create a token.',
    });
    renderStack({
      localPlayerId: 1,
      automateCardEffects: true,
      seats: [{ playerId: 1, name: 'Alex', stack: [ability] }],
    });
    await act(async () => {});

    expect(screen.queryByTestId('stack-group-merge')).toBeNull();
  });

  it('hides the merge button on an opponent-owned trigger offer', async () => {
    const offer = makeCard({
      id: 94,
      name: 'Soulherder',
      destroyOnZoneChange: true,
      annotation: 'Trigger: draw a card.',
    });
    renderStack({
      localPlayerId: 1,
      automateCardEffects: true,
      seats: [
        { playerId: 1, name: 'Alex' },
        { playerId: 2, name: 'Kess', stack: [offer] },
      ],
    });
    await act(async () => {});

    expect(screen.queryByTestId('stack-group-merge')).toBeNull();
  });

  it('hides the merge button when the game is read-only', async () => {
    const offer = makeCard({
      id: 95,
      name: 'Watcher',
      destroyOnZoneChange: true,
      annotation: 'Trigger: draw a card.',
    });
    renderStack({
      localPlayerId: 1,
      automateCardEffects: true,
      seats: [{ playerId: 1, name: 'Alex', stack: [offer] }],
    }, { readOnly: true });
    await act(async () => {});

    expect(screen.queryByTestId('stack-group-merge')).toBeNull();
  });

  it('declines a trigger offer with the Decline button and does not let it be dragged (#119)', async () => {
    vi.mocked(lookupCard).mockImplementation(async (name: string) =>
      found(name, 'Creature — Elemental', { power: '2', toughness: '2' }));
    const triggerOffer = makeCard({
      id: 78,
      name: 'Mulldrifter',
      destroyOnZoneChange: true,
      annotation: 'Trigger: when this enters. Resolve to run it, or decline it.',
    });
    const { game } = renderStack({
      localPlayerId: 1,
      automateCardEffects: true,
      seats: [{ playerId: 1, name: 'Alex', stack: [triggerOffer] }],
    });
    await act(async () => {});

    fireEvent.pointerDown(cardEl(78, 'stack'), { button: 0, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(window, { clientX: 200, clientY: 200 });
    expect(document.querySelector('[data-testid="seat-drag-overlay"]')).toBeNull();

    fireEvent.click(screen.getByTestId('stack-decline'));
    expect(game.moveCard).toHaveBeenCalledTimes(1);
    expect(vi.mocked(game.moveCard).mock.calls[0][1]).toMatchObject({
      startZone: ZoneName.STACK,
      cardsToMove: { card: [{ cardId: 78 }] },
      targetZone: ZoneName.GRAVE,
    });
  });

  it('shows a stack card annotation (chosen mode) with a full-text tooltip to every player', () => {
    const charm = makeCard({
      id: 61,
      name: 'Izzet Charm',
      annotation: 'Chosen mode: Counter target noncreature spell unless its controller pays {2}',
    });
    const plain = makeCard({ id: 62, name: 'Opt' });
    renderStack({
      localPlayerId: 2,
      seats: [{ playerId: 1, name: 'Alex', stack: [charm, plain] }, { playerId: 2, name: 'Bo' }],
    });
    const labels = screen.getAllByTestId('stack-annotation');
    expect(labels).toHaveLength(1);
    expect(labels[0]).toHaveTextContent('Chosen mode: Counter target noncreature spell');
    expect(labels[0]).toHaveAttribute('title', 'Chosen mode: Counter target noncreature spell unless its controller pays {2}');
  });

  it('shows Decline for an ability token without a Trigger: annotation, with automation off', async () => {
    const ability = makeCard({
      id: 91,
      name: 'Llanowar Elves',
      abilityToken: true,
      abilitySourceId: 4,
      annotation: 'Ability: Llanowar Elves',
    });
    const { game } = renderStack({
      localPlayerId: 1,
      automateCardEffects: false,
      seats: [{ playerId: 1, name: 'Alex', stack: [ability] }],
    });
    await act(async () => {});

    fireEvent.click(screen.getByTestId('stack-decline'));
    expect(vi.mocked(game.moveCard).mock.calls[0][1]).toMatchObject({
      startZone: ZoneName.STACK,
      cardsToMove: { card: [{ cardId: 91 }] },
      targetZone: ZoneName.GRAVE,
    });
  });

  it('shows a waiting state when an opponent\'s spell is on top, and lets you select your own lower spell to resolve', async () => {
    vi.mocked(lookupCard).mockImplementation(async (name: string) => found(name, 'Instant'));
    const { game } = renderStack(
      {
        localPlayerId: 1,
        automateCardEffects: false,
        seats: [
          { playerId: 1, name: 'Alex', stack: [WRATH] },
          { playerId: 2, name: 'Kess', stack: [COUNTERSPELL] },
        ],
      },
      {
        stackOrder: [
          { playerId: 1, cardId: WRATH.id },
          { playerId: 2, cardId: COUNTERSPELL.id },
        ],
      },
    );
    await waitFor(() => expect(lookupCard).toHaveBeenCalledWith('Wrath of God'));
    await act(async () => {});

    expect(screen.getByTestId('stack-waiting')).toHaveTextContent('Waiting on Kess');
    expect(screen.queryByTestId('stack-resolve')).not.toBeInTheDocument();

    fireEvent.click(cardEl(WRATH.id, 'stack'));
    fireEvent.click(screen.getByTestId('stack-resolve'));
    await waitFor(() => expect(game.moveCard).toHaveBeenCalledTimes(1));
    expect(vi.mocked(game.moveCard).mock.calls[0][1]).toMatchObject({
      startPlayerId: 1,
      startZone: ZoneName.STACK,
      cardsToMove: { card: [{ cardId: WRATH.id }] },
      targetZone: ZoneName.GRAVE,
    });
  });

  it('opens the seat stack menu on right-click for any player\'s spell', () => {
    const openSeatCardMenu = vi.fn();
    renderStack(
      {
        localPlayerId: 1,
        seats: [
          { playerId: 1, name: 'Alex' },
          { playerId: 2, name: 'Kess', stack: [COUNTERSPELL] },
        ],
      },
      { openSeatCardMenu },
    );
    fireEvent.contextMenu(cardEl(COUNTERSPELL.id, 'stack'), { clientX: 12, clientY: 34 });
    expect(openSeatCardMenu).toHaveBeenCalledWith({
      kind: 'stack',
      playerId: 2,
      cardId: '60',
      x: 12,
      y: 34,
    });
  });

  it('routes client-handled spells like Replenish to ClientStackResolver instead of server resolveCard', async () => {
    vi.mocked(lookupCard).mockImplementation(async (name: string) => found(name, 'Sorcery'));
    const replenish = makeCard({ id: 88, name: 'Replenish' });
    const clientResolver = vi.fn(() => true);
    const { game } = renderStack(
      {
        localPlayerId: 1,
        automateCardEffects: true,
        seats: [{ playerId: 1, name: 'Alex', stack: [replenish] }],
      },
      { clientResolver },
    );
    await waitFor(() => expect(lookupCard).toHaveBeenCalledWith('Replenish'));
    await act(async () => {});

    fireEvent.click(screen.getByTestId('stack-resolve'));
    await waitFor(() => expect(clientResolver).toHaveBeenCalledTimes(1));
    expect(clientResolver).toHaveBeenCalledWith(
      expect.objectContaining({ id: '88', name: 'Replenish' }),
      expect.objectContaining({ typeLine: 'Sorcery' }),
    );
    expect(game.resolveCard).not.toHaveBeenCalled();
    expect(game.moveCard).not.toHaveBeenCalled();
  });

  it('does not select a lower spell when clicking it to aim an arrow, so Resolve still resolves the top counterspell', async () => {
    const beastWithin = makeCard({ id: 50, name: 'Beast Within' });
    const arcaneDenial = makeCard({ id: 60, name: 'Arcane Denial' });
    vi.mocked(lookupCard).mockImplementation(async (name: string) => found(name, 'Instant'));
    const pickArrowAt = vi.fn(() => true);
    const pendingTarget: PendingTargetPicker = {
      pending: {
        kind: 'arrow',
        source: { playerId: 1, zone: ZoneName.STACK, cardId: arcaneDenial.id, name: arcaneDenial.name },
        min: 1,
        max: 1,
        picked: 0,
      },
      pointer: createPendingPointerStore(),
      startArrow: vi.fn(),
      startAttach: vi.fn(),
      cancel: vi.fn(),
      finish: vi.fn(),
      pick: vi.fn(() => true),
      pickArrowAt,
      pickAttachTarget: vi.fn(() => false),
    };
    const { game } = renderStack(
      {
        localPlayerId: 1,
        automateCardEffects: true,
        seats: [{ playerId: 1, name: 'Alex', stack: [beastWithin, arcaneDenial] }],
      },
      {
        stackOrder: [
          { playerId: 1, cardId: beastWithin.id },
          { playerId: 1, cardId: arcaneDenial.id },
        ],
        pendingTarget,
      },
    );
    await waitFor(() => expect(lookupCard).toHaveBeenCalledWith('Arcane Denial'));
    await act(async () => {});

    const targetEl = cardEl(beastWithin.id, 'stack');
    fireEvent.pointerDown(targetEl, { button: 0, clientX: 10, clientY: 10 });
    fireEvent.pointerUp(window, { button: 0, clientX: 10, clientY: 10 });
    fireEvent.click(targetEl);
    expect(pickArrowAt).toHaveBeenCalledWith(targetEl);
    expect(targetEl).toHaveAttribute('aria-selected', 'false');
    expect(screen.getByTestId('stack-resolve')).toHaveTextContent('Resolve Arcane Denial');

    fireEvent.click(screen.getByTestId('stack-resolve'));
    await waitFor(() => expect(game.resolveCard).toHaveBeenCalledWith(1, { cardId: arcaneDenial.id }, expect.anything()));
  });

  it('keeps Resolve on the top spell when your own lower spell is selected in an automated game', async () => {
    vi.mocked(lookupCard).mockImplementation(async (name: string) => found(name, 'Instant'));
    const { game } = renderStack(
      {
        localPlayerId: 1,
        automateCardEffects: true,
        seats: [{ playerId: 1, name: 'Alex', stack: [WRATH, COUNTERSPELL] }],
      },
      { stackOrder: [{ playerId: 1, cardId: WRATH.id }, { playerId: 1, cardId: COUNTERSPELL.id }] },
    );
    await act(async () => {});

    fireEvent.click(cardEl(WRATH.id, 'stack'));
    fireEvent.doubleClick(cardEl(WRATH.id, 'stack'));
    fireEvent.click(screen.getByTestId('stack-resolve'));
    await waitFor(() =>
      expect(game.resolveCard).toHaveBeenCalledWith(1, { cardId: COUNTERSPELL.id }, expect.anything()));
    expect(game.resolveCard).toHaveBeenCalledTimes(1);
    expect(game.moveCard).not.toHaveBeenCalled();
  });

  it('offers Resolve on your own lower spell while it waits on an answer', async () => {
    vi.mocked(lookupCard).mockImplementation(async (name: string) => found(name, 'Instant'));
    const { game } = renderStack(
      {
        localPlayerId: 1,
        automateCardEffects: true,
        seats: [{ playerId: 1, name: 'Alex', stack: [WRATH, COUNTERSPELL] }],
      },
      {
        stackOrder: [{ playerId: 1, cardId: WRATH.id }, { playerId: 1, cardId: COUNTERSPELL.id }],
        mutate: (state) => {
          const prompt = create(ServerInfo_PromptSchema, { casterPlayerId: 1, responderPlayerId: 2, sourceCardId: WRATH.id });
          state.games.games[1].serverPrompt = { prompt, timeReceived: 1 };
        },
      },
    );
    await act(async () => {});

    fireEvent.click(cardEl(WRATH.id, 'stack'));
    fireEvent.click(screen.getByTestId('stack-resolve'));
    await waitFor(() => expect(game.resolveCard).toHaveBeenCalledWith(1, { cardId: WRATH.id }, expect.anything()));
  });

  it('resets selection back to the new top spell when a counterspell is cast onto the stack', async () => {
    const beastWithin = makeCard({ id: 50, name: 'Beast Within' });
    const arcaneDenial = makeCard({ id: 60, name: 'Arcane Denial' });
    vi.mocked(lookupCard).mockImplementation(async (name: string) => found(name, 'Instant'));
    const { game, store } = renderStack({
      localPlayerId: 1,
      automateCardEffects: true,
      seats: [{ playerId: 1, name: 'Alex', hand: [arcaneDenial], stack: [beastWithin] }],
    });
    await waitFor(() => expect(lookupCard).toHaveBeenCalledWith('Beast Within'));
    await act(async () => {});

    // Player selects Beast Within on the stack before casting Arcane Denial on top.
    fireEvent.click(cardEl(beastWithin.id, 'stack'));
    expect(cardEl(beastWithin.id, 'stack')).toHaveAttribute('aria-selected', 'true');

    // Arcane Denial arrives on top of the stack.
    act(() => {
      store.dispatch(games.Actions.cardMovedBetweenZones({
        gameId: 1,
        fromPlayerId: 1,
        fromZone: ZoneName.HAND,
        fromCardId: arcaneDenial.id,
        toPlayerId: 1,
        toZone: ZoneName.STACK,
        card: arcaneDenial,
      }));
    });
    await waitFor(() => expect(screen.getByTestId('stack-resolve')).toHaveTextContent('Resolve Arcane Denial'));
    expect(cardEl(beastWithin.id, 'stack')).toHaveAttribute('aria-selected', 'false');

    fireEvent.click(screen.getByTestId('stack-resolve'));
    await waitFor(() => expect(game.resolveCard).toHaveBeenCalledWith(1, { cardId: arcaneDenial.id }, expect.anything()));
  });

  describe('simultaneous trigger list', () => {
    const chapter = (id: number, name: string, numeral: string, text: string) =>
      makeCard({ id, name, destroyOnZoneChange: true, annotation: `Trigger: Chapter ${numeral}: ${text}` });
    const sagaA = chapter(81, 'Saga Alpha', 'II', 'Draw a card.');
    const sagaB = chapter(82, 'Saga Beta', 'III', 'Create a token.');
    const sagaC = chapter(83, 'Saga Gamma', 'I', 'Exile a card.');

    it('lists each trigger with name, numeral and text, and resolves the one clicked, out of order', async () => {
      const { game } = renderStack({
        localPlayerId: 1,
        automateCardEffects: true,
        seats: [{ playerId: 1, name: 'Alex', stack: [sagaA, sagaB, sagaC] }],
      }, {
        stackOrder: [1, 2, 3].map((n) => ({ playerId: 1, cardId: 80 + n })),
      });
      await act(async () => {});

      const rows = screen.getAllByTestId('stack-trigger-row');
      expect(rows).toHaveLength(3);
      expect(rows[0]).toHaveTextContent('Saga Alpha');
      expect(rows[0]).toHaveTextContent('Draw a card.');
      expect(screen.getAllByTestId('stack-trigger-chapter').map((el) => el.textContent)).toEqual(['II', 'III', 'I']);

      // The buried first item, not the top of the stack.
      fireEvent.click(rows[0].querySelector('[data-testid="stack-trigger-resolve"]') as HTMLElement);
      await waitFor(() => expect(game.resolveCard).toHaveBeenCalledWith(1, { cardId: 81, expectedOfferCount: 1 }, expect.anything()));
      expect(game.resolveCard).toHaveBeenCalledTimes(1);
    });

    it('offers no Resolve on a trigger with a spell above it, except to a judge', async () => {
      const spell = makeCard({ id: 90, name: 'Counterspell' });
      const render = (judge: boolean) => renderStack({
        localPlayerId: 1,
        judge,
        automateCardEffects: true,
        seats: [{ playerId: 1, name: 'Alex', stack: [sagaA, sagaB, spell] }],
      }, {
        stackOrder: [81, 82, 90].map((cardId) => ({ playerId: 1, cardId })),
      });

      const { unmount } = render(false);
      await act(async () => {});
      expect(screen.getAllByTestId('stack-trigger-row')).toHaveLength(2);
      expect(screen.queryByTestId('stack-trigger-resolve')).not.toBeInTheDocument();
      unmount();

      render(true);
      await act(async () => {});
      expect(screen.getAllByTestId('stack-trigger-resolve')).toHaveLength(2);
    });

    // The server lets only own triggers put on the stack together resolve in either order. The batch isn't on the wire,
    // so an earlier own trigger keeps Resolve and the server's refusal frees it for another try.
    it('keeps Resolve usable on an earlier own trigger after the server refuses it', async () => {
      const { game } = renderStack({
        localPlayerId: 1,
        automateCardEffects: true,
        seats: [{ playerId: 1, name: 'Alex', stack: [sagaA, sagaB] }],
      }, {
        stackOrder: [81, 82].map((cardId) => ({ playerId: 1, cardId })),
      });
      vi.mocked(game.resolveCard).mockImplementation((_gameId, _params, options) => options?.onError?.(1, {} as never));
      await act(async () => {});

      const earlier = () => screen.getAllByTestId('stack-trigger-resolve')[0];
      await act(async () => {
        fireEvent.click(earlier());
      });
      await act(async () => {
        fireEvent.click(earlier());
      });
      expect(game.resolveCard).toHaveBeenCalledTimes(2);
      expect(game.moveCard).not.toHaveBeenCalled();
    });

    it('shows Handled for a refused trigger and removes the token with the manual move off the stack', async () => {
      const { game, store } = renderStack({
        localPlayerId: 1,
        automateCardEffects: true,
        seats: [{ playerId: 1, name: 'Alex', stack: [sagaA, sagaB] }],
      }, {
        stackOrder: [{ playerId: 1, cardId: 81 }, { playerId: 1, cardId: 82 }],
      });
      await act(async () => {});
      expect(screen.queryByTestId('stack-trigger-handled')).not.toBeInTheDocument();

      act(() => {
        store.dispatch(games.Actions.gameLogNotice({
          gameId: 1, playerId: 1, noticeType: Event_GameLogNotice_NoticeType.RESOLVE_REFUSED,
          details: { cardId: 81, cardName: 'Saga Alpha', zoneName: '', value: 0, reason: 'Unsupported effect' },
        }));
      });

      expect(screen.getAllByTestId('stack-trigger-resolve')).toHaveLength(1);
      expect(screen.getByTestId('stack-trigger-manual')).toBeInTheDocument();
      fireEvent.click(screen.getByTestId('stack-trigger-handled'));
      expect(game.resolveCard).not.toHaveBeenCalled();
      expect(game.moveCard).toHaveBeenCalledTimes(1);
      expect(vi.mocked(game.moveCard).mock.calls[0][1]).toMatchObject({
        startZone: ZoneName.STACK,
        cardsToMove: { card: [{ cardId: 81 }] },
        targetZone: ZoneName.GRAVE,
      });
    });

    it('shows nothing extra with one trigger or with automation off', async () => {
      renderStack({
        localPlayerId: 1,
        automateCardEffects: true,
        seats: [{ playerId: 1, name: 'Alex', stack: [sagaA] }],
      });
      await act(async () => {});
      expect(screen.queryByTestId('stack-trigger-list')).not.toBeInTheDocument();
    });

    it('shows nothing extra with automation off', async () => {
      renderStack({
        localPlayerId: 1,
        automateCardEffects: false,
        seats: [{ playerId: 1, name: 'Alex', stack: [sagaA, sagaB] }],
      });
      await act(async () => {});
      expect(screen.queryByTestId('stack-trigger-list')).not.toBeInTheDocument();
    });
  });

  it('marks a trigger offer with a badge and declines it in one click from the card header', async () => {
    const offer = makeCard({ id: 81, name: 'Mulldrifter', destroyOnZoneChange: true, annotation: 'Trigger: draw two.' });
    const { game } = renderStack({
      localPlayerId: 1,
      automateCardEffects: true,
      seats: [{ playerId: 1, name: 'Alex', stack: [offer] }],
    });
    await act(async () => {});
    expect(screen.getByTestId('stack-trigger-badge')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('stack-trigger-decline'));
    expect(game.moveCard).toHaveBeenCalledTimes(1);
    expect(vi.mocked(game.moveCard).mock.calls[0][1]).toMatchObject({
      startZone: ZoneName.STACK, cardsToMove: { card: [{ cardId: 81 }] }, targetZone: ZoneName.GRAVE,
    });
  });

  it('shows a target chip from the outgoing arrow of a spell', async () => {
    renderStack(
      {
        localPlayerId: 1,
        seats: [
          { playerId: 1, name: 'Alex', stack: [WRATH] },
          { playerId: 2, name: 'Kess' },
        ],
      },
      {
        mutate: (state) => {
          state.games.games[1].players[1].arrows = {
            3: { id: 3, startPlayerId: 1, startZone: ZoneName.STACK, startCardId: WRATH.id,
              targetPlayerId: 2, targetZone: '', targetCardId: -1 },
          } as never;
        },
      },
    );
    await act(async () => {});
    expect(screen.getByTestId('stack-target-chips')).toHaveTextContent('→ Kess');
  });

  it('resolves a face-down spell onto the battlefield face down instead of calling resolveCard', async () => {
    const faceDownSpell = makeCard({ id: 90, name: 'Exalted Angel', faceDown: true });
    vi.mocked(lookupCard).mockResolvedValue(found('Exalted Angel', 'Creature — Angel', { power: '4', toughness: '5' }));
    const { game } = renderStack({
      localPlayerId: 1,
      automateCardEffects: true,
      seats: [{ playerId: 1, name: 'Alex', stack: [faceDownSpell] }],
    });
    await act(async () => {});

    fireEvent.click(screen.getByTestId('stack-resolve'));
    await waitFor(() => expect(game.moveCard).toHaveBeenCalledTimes(1));
    expect(game.resolveCard).not.toHaveBeenCalled();
    expect(vi.mocked(game.moveCard).mock.calls[0][1]).toMatchObject({
      startZone: ZoneName.STACK,
      cardsToMove: { card: [{ cardId: 90, faceDown: true }] },
      targetZone: ZoneName.TABLE,
    });
  });

  it('shows an inline warning above Resolve when the server refuses a spell (e.g. over the token cap)', async () => {
    const crescendo = makeCard({ id: 91, name: 'Grand Crescendo' });
    vi.mocked(lookupCard).mockResolvedValue(found('Grand Crescendo', 'Instant'));
    const { store } = renderStack({
      localPlayerId: 1,
      automateCardEffects: true,
      seats: [{ playerId: 1, name: 'Alex', stack: [crescendo] }],
    });
    await act(async () => {});
    expect(screen.queryByTestId('stack-resolve-refused')).not.toBeInTheDocument();

    act(() => {
      store.dispatch(games.Actions.gameLogNotice({
        gameId: 1,
        playerId: 1,
        noticeType: Event_GameLogNotice_NoticeType.RESOLVE_REFUSED,
        details: {
          cardId: 91,
          cardName: 'Grand Crescendo',
          zoneName: '',
          value: 0,
          reason: 'this action would create 200 tokens, which exceeds the 100-token cap and must be resolved manually',
        },
      }));
    });

    const alert = screen.getByTestId('stack-resolve-refused');
    expect(alert).toHaveAttribute('role', 'alert');
    expect(alert).toHaveTextContent('exceeds the 100-token cap and must be resolved manually');

    act(() => {
      store.dispatch(games.Actions.gameLogNotice({
        gameId: 1,
        playerId: 1,
        noticeType: Event_GameLogNotice_NoticeType.CARD_RESOLVED,
        details: { cardId: 91, cardName: 'Grand Crescendo', zoneName: '', value: 0, reason: '' },
      }));
    });
    expect(screen.queryByTestId('stack-resolve-refused')).not.toBeInTheDocument();
  });
  describe('placement', () => {
    const twoSeatsWithStack: SeatGameSpec = {
      localPlayerId: 1,
      seats: [
        { playerId: 1, name: 'Alex', stack: [WRATH] },
        { playerId: 2, name: 'Kess' },
      ],
    };

    it('sits at the bottom-right of the board, over your own seat, instead of an opponent\'s top-right seat', () => {
      renderStack(twoSeatsWithStack);
      const panel = screen.getByTestId('shared-stack');
      for (const token of [...STACK_PANEL_ANCHOR.split(' '), STACK_PANEL_MAX_HEIGHT]) {
        expect(panel).toHaveClass(token);
      }
      expect(panel).not.toHaveClass('top-3');
      expect(STACK_PANEL_ANCHOR).not.toContain('--action-rail-h');
    });

    it('scrolls the newest spell\'s name to the top of the list when the list is taller than the panel', () => {
      const rects = new Map<string, number>([['listbox', 100], ['newest', 420]]);
      const rect = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function rectOf(this: Element) {
        const key = this.getAttribute('role') === 'listbox' ? 'listbox'
          : this.getAttribute('data-card-id') === String(COUNTERSPELL.id) ? 'newest' : '';
        const top = rects.get(key) ?? 0;
        return { top, bottom: top, left: 0, right: 0, width: 0, height: 0, x: 0, y: top, toJSON: () => ({}) } as DOMRect;
      });
      const scrolled: number[] = [];
      Object.defineProperty(HTMLElement.prototype, 'scrollTop', {
        configurable: true,
        get: () => 0,
        set(this: HTMLElement, value: number) {
          if (this.getAttribute('role') === 'listbox') {
            scrolled.push(value);
          }
        },
      });
      try {
        renderStack(
          {
            localPlayerId: 1,
            seats: [
              { playerId: 1, name: 'Alex', stack: [WRATH] },
              { playerId: 2, name: 'Kess', stack: [COUNTERSPELL] },
            ],
          },
          { stackOrder: [{ playerId: 1, cardId: WRATH.id }, { playerId: 2, cardId: COUNTERSPELL.id }] },
        );
        // The newest card's top (420) minus the list's top (100) minus the list's 8px padding.
        expect(scrolled).toEqual([312]);
      } finally {
        rect.mockRestore();
        delete (HTMLElement.prototype as Partial<HTMLElement>).scrollTop;
      }
    });

    it('drops the bottom anchor once dragged, and double-clicking the handle puts it back', () => {
      renderStack(twoSeatsWithStack);
      const panel = screen.getByTestId('shared-stack');
      Object.defineProperty(panel, 'offsetParent', { configurable: true, value: document.body });

      fireEvent.pointerDown(screen.getByTestId('shared-stack-handle'), { button: 0, clientX: 5, clientY: 5 });
      fireEvent.pointerUp(window);
      expect(panel.style.top).toBe('0px');
      expect(panel.style.left).toBe('0px');
      expect(panel.style.bottom).toBe('auto');
      expect(panel.style.right).toBe('auto');
      expect(panel).not.toHaveClass('right-3');

      fireEvent.doubleClick(screen.getByTestId('shared-stack-handle'));
      expect(panel.style.top).toBe('');
      expect(panel.style.bottom).toBe('');
      expect(panel).toHaveClass('right-3');
    });
  });

  it('disables Resolve and blocks double-click resolve while arrow targeting is active', async () => {
    const { game } = renderStack({
      localPlayerId: 1,
      seats: [
        { playerId: 1, name: 'Alex', stack: [WRATH] },
        { playerId: 2, name: 'Kess' },
      ],
    });
    act(() => setTargetingMode(1, 'arrow'));
    const resolveBtn = screen.getByTestId('stack-resolve');
    expect(resolveBtn).toBeDisabled();
    expect(resolveBtn).toHaveAttribute('title', 'Finish or skip targeting first');

    fireEvent.click(resolveBtn);
    fireEvent.doubleClick(cardEl(WRATH.id, 'stack'));
    await Promise.resolve();
    expect(game.moveCard).not.toHaveBeenCalled();
    expect(game.resolveCard).not.toHaveBeenCalled();
  });
});
