import { act, fireEvent, screen } from '@testing-library/react';
import { create } from '@bufbuild/protobuf';
import { makeCard } from '@autotrice/data/testing';
import { ZoneName } from '@autotrice/sockatrice';
import { ServerInfo_PlayPermission_Reason, ServerInfo_PlayStateSchema } from '@autotrice/sockatrice/generated';
import { renderWithProviders, testI18n } from '../../../../../__test-utils__/renderWithProviders';
import { setTargetingMode } from '../../../hooks/boardInteractionMode';
import { createPendingPointerStore } from '../../../hooks/pendingPointerStore';
import type { PendingTargetPicker } from '../../../hooks/usePendingTarget';
import { makeCardKey } from '../../../utils/CardRegistry/CardRegistryContext';
import GameBoardCell from '../GameBoardCell/GameBoardCell';
import { PendingTargetProvider } from '../PendingTargetContext';

import {
  buildSeatGameState,
  chooseMenuPath,
  menuLabels,
  openContextMenu,
  openMenus,
  pileEl,
  renderSeatCell,
  type SeatGameSpec,
} from '../../../__test-utils__/seatFixtures';
import { rememberNameImage, resetNameImagesForTests } from '@app/services';

vi.mock('../../../../../services/cards/catalog/lookup', async () =>
  (await import('../../../__test-utils__/unknownCardCatalog')).unknownCardCatalog());

const SPEC: SeatGameSpec = {
  localPlayerId: 1,
  seats: [
    { playerId: 1, deckCount: 40, grave: [makeCard({ id: 40, name: 'Duress' }), makeCard({ id: 41, name: 'Opt' })], exile: [] },
    { playerId: 2, deckCount: 33, grave: [] },
  ],
};

describe('ZoneStack', () => {
  it('updates the pile name and count when the UI language changes', async () => {
    renderSeatCell(SPEC);
    testI18n.addResourceBundle('fr', 'translation', {
      ZoneStack: {
        library: 'Bibliothèque',
        pile: '{zone}, {count, plural, one {# carte} other {# cartes}}',
      },
    });
    try {
      await act(async () => {
        await testI18n.changeLanguage('fr');
      });
      const library = screen.getByRole('button', { name: 'Bibliothèque, 40 cartes' });
      expect(library).toHaveAttribute('title', 'Bibliothèque, 40 cartes');
    } finally {
      await act(async () => {
        await testI18n.changeLanguage('en-US');
      });
      testI18n.removeResourceBundle('fr', 'translation');
    }
    expect(screen.getByRole('button', { name: 'Library, 40 cards' })).toHaveAttribute('title', 'Library, 40 cards');
  });

  it('draws the library, graveyard and exile piles with their counts and top card', () => {
    renderSeatCell(SPEC);
    expect(pileEl('Library')).toHaveAttribute('title', 'Library, 40 cards');
    expect(pileEl('Graveyard')).toHaveAttribute('title', 'Graveyard, 2 cards, top: Opt');
    expect(pileEl('Exile')).toHaveAttribute('title', 'Exile, 0 cards');
    expect(pileEl('Library')).toHaveAttribute('data-pile-count', '40');
    expect(pileEl('Graveyard')).toHaveAttribute('data-pile-count', '2');
    expect(pileEl('Exile')).toHaveAttribute('data-pile-count', '0');
  });

  it('gives the owner the library menu, and its first item draws', () => {
    const { game } = renderSeatCell(SPEC);
    expect(menuLabels(openContextMenu(pileEl('Library'))).slice(0, 3)).toEqual(['Draw card', 'Draw cards...', 'Undo last draw']);
    chooseMenuPath('Draw card');
    expect(game.drawCards).toHaveBeenCalledWith(1, { number: 1 });
  });

  it('gives the owner the graveyard menu and another viewer only its view', () => {
    renderSeatCell(SPEC);
    expect(menuLabels(openContextMenu(pileEl('Graveyard')))).toEqual(
      expect.arrayContaining(['View graveyard', 'Reveal random card to...', 'Move graveyard to...']),
    );
  });

  it('opens no menu on another player\'s library, and only views on their piles', () => {
    renderSeatCell(SPEC, 2);
    fireEvent.contextMenu(pileEl('Library'));
    expect(openMenus()).toEqual([]);
    expect(menuLabels(openContextMenu(pileEl('Exile')))).toEqual(['View exile (disabled)']);
  });

  it('opens an opponent\'s graveyard on left-click only when it has cards', () => {
    const openZoneView = vi.fn();
    const first = renderSeatCell(SPEC, 2, { gameDialogs: { openZoneView } });
    fireEvent.click(pileEl('Graveyard'));
    expect(openZoneView).not.toHaveBeenCalled();
    first.unmount();

    renderSeatCell(
      {
        ...SPEC,
        seats: [SPEC.seats[0], { ...SPEC.seats[1], grave: [makeCard({ id: 55, name: 'Opt' })] }],
      },
      2,
      { gameDialogs: { openZoneView } },
    );
    fireEvent.click(pileEl('Graveyard'));
    expect(openZoneView).toHaveBeenCalledWith({ playerId: 2, zoneName: 'grave' });
  });

  it('makes each pile a menu button named by its zone, count and top card', () => {
    renderSeatCell(SPEC);
    expect(screen.getByRole('button', { name: 'Graveyard, 2 cards, top: Opt' })).toBe(pileEl('Graveyard'));
    expect(screen.getByRole('button', { name: 'Library, 40 cards' })).toHaveAttribute('aria-haspopup', 'menu');
    expect(screen.getByRole('button', { name: 'Exile, 0 cards' })).toHaveAttribute('tabindex', '0');
  });

  it('shows another player\'s library, which opens no menu, as a labelled picture out of the tab order', () => {
    renderSeatCell(SPEC, 2);
    expect(screen.getByRole('img', { name: 'Library, 33 cards' })).not.toHaveAttribute('tabindex');
  });

  it.each(['Enter', ' ', 'ContextMenu'])('opens the pile menu from the keyboard (%j) and hands focus back on Escape', (key) => {
    renderSeatCell(SPEC);
    const grave = pileEl('Graveyard');
    act(() => grave.focus());
    act(() => {
      fireEvent.keyDown(grave, { key });
    });
    const [menu] = openMenus();
    expect(menu).toHaveAccessibleName('Graveyard');
    expect(grave).toHaveAttribute('aria-expanded', 'true');
    expect(menu).toContainElement(document.activeElement as HTMLElement);
    act(() => {
      fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    });
    expect(openMenus()).toEqual([]);
    expect(grave).toHaveFocus();
  });

  it('draws a pile\'s top card from its printing, else from its exact name', () => {
    resetNameImagesForTests();
    rememberNameImage('Rhino, Warrior Token', '9aeebaf5-8c7d-4636-9e82-8c27447861f7');
    renderSeatCell({
      localPlayerId: 1,
      seats: [{
        playerId: 1,
        deckCount: 40,
        grave: [makeCard({ id: 40, name: 'Rhino, Warrior Token', providerId: '0f1a2b3c-4d5e-4f60-8a7b-9c0d1e2f3a4b' })],
        exile: [makeCard({ id: 41, name: 'Rhino, Warrior Token' })],
      }],
    });
    expect(pileEl('Graveyard').querySelector('img')).toHaveAttribute(
      'src',
      'https://cards.scryfall.io/large/front/0/f/0f1a2b3c-4d5e-4f60-8a7b-9c0d1e2f3a4b.jpg',
    );
    expect(pileEl('Exile').querySelector('img')).toHaveAttribute(
      'src',
      'https://cards.scryfall.io/large/front/9/a/9aeebaf5-8c7d-4636-9e82-8c27447861f7.jpg',
    );
  });

  it('highlights graveyard and exile piles with target count badges during an active arrow pick and keeps click-to-open', () => {
    const openZoneView = vi.fn();
    const picker: PendingTargetPicker = {
      pending: {
        kind: 'arrow',
        source: { playerId: 1, zone: ZoneName.STACK, cardId: 50, name: 'Reanimate' },
        min: 1,
        max: 1,
        picked: 0,
        targets: {
          cardKeys: new Set([
            makeCardKey(1, ZoneName.GRAVE, 40),
            makeCardKey(1, ZoneName.EXILE, 42),
          ]),
          unknownCardKeys: new Set([
            makeCardKey(1, ZoneName.GRAVE, 41),
          ]),
          playerKeys: new Set(),
          wardCostsByCardKey: new Map(),
          minTargets: 1,
          maxTargets: 1,
          promptText: '',
          targetZones: [ZoneName.GRAVE, ZoneName.EXILE],
          allowDuplicateTargets: false,
        },
      },
      pointer: createPendingPointerStore(),
      startArrow: vi.fn(),
      startAttach: vi.fn(),
      cancel: vi.fn(),
      clearPicked: vi.fn(),
      finish: vi.fn(),
      pick: vi.fn(() => false),
      pickArrowAt: vi.fn(() => false),
      pickAttachTarget: vi.fn(() => false),
    };

    const preloadedState = buildSeatGameState({
      localPlayerId: 1,
      seats: [{
        playerId: 1,
        deckCount: 40,
        grave: [makeCard({ id: 40, name: 'Duress' }), makeCard({ id: 41, name: 'Opt' })],
        exile: [makeCard({ id: 42, name: 'Eternal Scourge' })],
      }],
    });
    const view = renderWithProviders(
      <PendingTargetProvider value={picker}>
        <GameBoardCell
          cell={{ playerId: 1, isLocal: true, mirrored: false, canAct: true, showHand: true, row: 0, col: 0 }}
          totalPlayers={1}
        />
      </PendingTargetProvider>,
      { preloadedState, gameDialogs: { openZoneView } },
    );

    const grave = pileEl('Graveyard');
    const exile = pileEl('Exile');
    expect(grave).toHaveAttribute('data-valid-target-zone', 'true');
    expect(exile).toHaveAttribute('data-valid-target-zone', 'true');

    const graveBadge = grave.querySelector('[data-target-count]');
    expect(graveBadge).toHaveAttribute('data-target-count', '2');
    expect(graveBadge).toHaveTextContent('2 targets');

    const exileBadge = exile.querySelector('[data-target-count]');
    expect(exileBadge).toHaveAttribute('data-target-count', '1');
    expect(exileBadge).toHaveTextContent('1 target');

    fireEvent.click(grave);
    expect(openZoneView).toHaveBeenCalledWith({ playerId: 1, zoneName: ZoneName.GRAVE });

    view.rerender(
      <PendingTargetProvider value={{ ...picker, pending: null }}>
        <GameBoardCell
          cell={{ playerId: 1, isLocal: true, mirrored: false, canAct: true, showHand: true, row: 0, col: 0 }}
          totalPlayers={1}
        />
      </PendingTargetProvider>,
    );
    expect(pileEl('Graveyard')).not.toHaveAttribute('data-valid-target-zone');
    expect(pileEl('Graveyard').querySelector('[data-target-count]')).toBeNull();
  });

  describe('castable pile highlight', () => {
    const CASTABLE_SPEC: SeatGameSpec = {
      localPlayerId: 1,
      seats: [
        {
          playerId: 1,
          deckCount: 40,
          grave: [makeCard({ id: 40, name: 'Faithless Looting' }), makeCard({ id: 41, name: 'Opt' })],
          exile: [makeCard({ id: 50, name: 'Bonecrusher Giant' })],
        },
        { playerId: 2, deckCount: 33, grave: [makeCard({ id: 60, name: 'Shock' })], exile: [] },
      ],
    };
    type MutateState = NonNullable<NonNullable<Parameters<typeof renderSeatCell>[2]>['mutateState']>;
    const withPlayState = (permissions: Array<Record<string, unknown>>): MutateState => (state) => {
      const player = state.games?.games?.[1]?.players[1];
      player!.properties.playState = create(ServerInfo_PlayStateSchema, { permissions: permissions as never });
    };
    const grant = (zone: string, cardId: number, reason?: ServerInfo_PlayPermission_Reason) =>
      ({ cardPlayerId: 1, zone, cardId, ...(reason ? { reason } : {}) });

    it('highlights only the local piles that hold a castable card', () => {
      const view = renderSeatCell(CASTABLE_SPEC, 1, {
        mutateState: withPlayState([
          grant('rfg', 50, ServerInfo_PlayPermission_Reason.ADVENTURE),
          grant('grave', 40),
          grant('grave', 41),
        ]),
      });
      expect(pileEl('Exile')).toHaveAttribute('data-castable-count', '1');
      expect(pileEl('Exile').className).toContain('ring-accent');
      expect(pileEl('Exile').className).not.toContain('animate');
      expect(pileEl('Graveyard')).toHaveAttribute('data-castable-count', '2');
      expect(pileEl('Library')).not.toHaveAttribute('data-castable-count');
      view.unmount();

      renderSeatCell(CASTABLE_SPEC);
      expect(pileEl('Exile')).not.toHaveAttribute('data-castable-count');
      expect(pileEl('Graveyard')).not.toHaveAttribute('data-castable-count');
    });

    it('does not highlight another player\'s piles', () => {
      renderSeatCell(CASTABLE_SPEC, 2, {
        mutateState: withPlayState([grant('rfg', 50), grant('grave', 40)]),
      });
      expect(pileEl('Graveyard')).not.toHaveAttribute('data-castable-count');
    });

    it('opens the castable-only view when a highlighted pile is clicked, and the whole zone otherwise', () => {
      const openZoneView = vi.fn();
      renderSeatCell(CASTABLE_SPEC, 1, {
        gameDialogs: { openZoneView },
        mutateState: withPlayState([grant('rfg', 50, ServerInfo_PlayPermission_Reason.FORETELL)]),
      });
      fireEvent.click(pileEl('Exile'));
      expect(openZoneView).toHaveBeenLastCalledWith({ playerId: 1, zoneName: ZoneName.EXILE, castableOnly: true });
      fireEvent.click(pileEl('Graveyard'));
      expect(openZoneView).toHaveBeenLastCalledWith({ playerId: 1, zoneName: ZoneName.GRAVE });
    });

    it.each([
      ['Graveyard', ZoneName.GRAVE],
      ['Exile', ZoneName.EXILE],
    ] as const)('opens the whole %s while a target is being picked, and the castable cards again after', (pile, zoneName) => {
      const openZoneView = vi.fn();
      renderSeatCell(CASTABLE_SPEC, 1, {
        gameDialogs: { openZoneView },
        mutateState: withPlayState([grant('rfg', 50), grant('grave', 40)]),
      });
      try {
        act(() => setTargetingMode(1, 'arrow'));
        fireEvent.click(pileEl(pile));
        expect(openZoneView).toHaveBeenLastCalledWith({ playerId: 1, zoneName });
      } finally {
        act(() => setTargetingMode(1, null));
      }
      fireEvent.click(pileEl(pile));
      expect(openZoneView).toHaveBeenLastCalledWith({ playerId: 1, zoneName, castableOnly: true });
    });
  });
});
