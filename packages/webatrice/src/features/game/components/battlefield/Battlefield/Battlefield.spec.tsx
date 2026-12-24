import { act, fireEvent, screen } from '@testing-library/react';
import { create } from '@bufbuild/protobuf';
import { games } from '@autotrice/data';
import { ZoneName } from '@autotrice/sockatrice';
import {
  CardAttribute,
  Event_SetCounterSchema,
  ServerInfo_PlayerProperties_PlaymatParamsSchema,
} from '@autotrice/sockatrice/generated';
import { makeCard } from '@autotrice/data/testing';

import { getSettings, settingsStore } from '../../../../../hooks/useSettings';
import { createCardPreviewStore } from '../../ui/CardPreviewContext';
import {
  battlefieldEl,
  cardEl,
  LIFE_COUNTER_ID,
  menuLabels,
  openContextMenu,
  renderSeatCell,
  type SeatGameSpec,
} from '../../../__test-utils__/seatFixtures';

vi.mock('../../../../../services/cards/catalog/lookup', async () =>
  (await import('../../../__test-utils__/unknownCardCatalog')).unknownCardCatalog());

const BOLT = makeCard({ id: 10, name: 'Bolt', x: 3, y: 1 });
const OGRE = makeCard({ id: 11, name: 'Ogre', x: 0, y: 0, tapped: true });
const BEAR = makeCard({ id: 20, name: 'Bear', x: 0, y: 0 });

const SPEC: SeatGameSpec = {
  localPlayerId: 1,
  seats: [
    { playerId: 1, table: [BOLT, OGRE] },
    { playerId: 2, table: [BEAR] },
  ],
};

describe('Battlefield', () => {
  it('renders the owner\'s board with each card addressable on the wire and tapped cards turned', () => {
    renderSeatCell(SPEC);
    expect(battlefieldEl(1)).toBeInTheDocument();
    expect(cardEl(BOLT.id, 'battlefield')).toHaveAttribute('data-card-owner', '1');
    expect(cardEl(BOLT.id, 'battlefield')).toHaveAttribute('data-card-zone', ZoneName.TABLE);
    expect(cardEl(OGRE.id, 'battlefield').style.transform).toBe('rotate(90deg)');
    expect(cardEl(BOLT.id, 'battlefield').style.transform).toBe('');
  });

  it('names the host and the attached cards in the hover preview', () => {
    const previewStore = createCardPreviewStore();
    const host = makeCard({ id: 30, name: 'Bear', x: 0, y: 0 });
    const aura = makeCard({
      id: 31, name: 'Aura', x: 3, y: 0, attachCardId: host.id, attachPlayerId: 1, attachZone: ZoneName.TABLE,
    });
    renderSeatCell(
      { localPlayerId: 1, seats: [{ playerId: 1, table: [host, aura] }] },
      1,
      { previewStore },
    );

    act(() => {
      fireEvent.mouseEnter(cardEl(host.id, 'battlefield').querySelector('.seat-card')!);
    });
    expect(previewStore.getPreviewCard()).toMatchObject({ name: 'Bear', attachedNames: ['Aura'] });

    act(() => {
      fireEvent.mouseEnter(cardEl(aura.id, 'battlefield').querySelector('.seat-card')!);
    });
    expect(previewStore.getPreviewCard()).toMatchObject({ name: 'Aura', attachedToName: 'Bear' });
  });

  it('gives the owner desktop\'s player menu on the board, and another viewer the pile views', () => {
    renderSeatCell(SPEC);
    expect(menuLabels(openContextMenu(battlefieldEl(1))).slice(0, 5)).toEqual(['Hand', 'Library', 'Graveyard', 'Exile', 'Sideboard']);
  });

  it('gives another viewer only the graveyard and exile views and Tally on that board', () => {
    renderSeatCell(SPEC, 2);
    expect(menuLabels(openContextMenu(battlefieldEl(2)))).toEqual(['Graveyard', 'Exile', 'Tally']);
  });

  describe('freeform', () => {
    afterEach(() => {
      settingsStore.reset();
    });

    const leftOf = (id: number) => {
      const positioned = cardEl(id, 'battlefield').closest<HTMLElement>('[style*="left"]');
      return positioned ? parseFloat(positioned.style.left) : NaN;
    };

    it('draws a card at its shared free position and one without at its grid spot', async () => {
      const placedOgre = makeCard({ ...OGRE, freeX: 1000, freeY: 0 });
      renderSeatCell({ ...SPEC, seats: [{ playerId: 1, table: [BOLT, placedOgre], freeform: true }, SPEC.seats[1]] });
      // The free area is the board minus one card: x = 1000 puts the card's right edge on the board's.
      const board = battlefieldEl(1).querySelector<HTMLElement>('[style*="width"]');
      expect(leftOf(OGRE.id)).toBeGreaterThan(0);
      expect(leftOf(OGRE.id)).toBeCloseTo(parseFloat(board!.style.width) / 2, 0);
      expect(leftOf(BOLT.id)).toBeGreaterThan(0); // grid column 1
    });

    it('draws the opponent field freeform when they announced it, whatever the viewer preference', () => {
      const placedBear = makeCard({ ...BEAR, freeX: 1000, freeY: 0 });
      renderSeatCell({ ...SPEC, seats: [SPEC.seats[0], { playerId: 2, table: [placedBear], freeform: true }] }, 2);
      const board = battlefieldEl(2).querySelector<HTMLElement>('[style*="width"]');
      expect(leftOf(BEAR.id)).toBeCloseTo(parseFloat(board!.style.width) / 2, 0);
    });

    it('keeps a field on the grid unless its owner announced freeform, even with free positions on its cards', async () => {
      const settings = await getSettings();
      settingsStore.setValue(Object.assign(settings, { battlefieldFreeform: true }));
      const placedBear = makeCard({ ...BEAR, freeX: 1000, freeY: 0 });
      renderSeatCell({ ...SPEC, seats: [SPEC.seats[0], { playerId: 2, table: [placedBear] }] }, 2);
      const board = battlefieldEl(2).querySelector<HTMLElement>('[style*="width"]');
      expect(leftOf(BEAR.id)).toBeLessThan(parseFloat(board!.style.width) / 2);
    });
  });

  it('opens the seat\'s card menu on a card instead of the board menu', () => {
    const openSeatCardMenu = vi.fn();
    renderSeatCell(SPEC, 2, { gameDialogs: { openSeatCardMenu } });
    fireEvent.contextMenu(cardEl(BEAR.id, 'battlefield'), { clientX: 1, clientY: 2 });
    expect(openSeatCardMenu).toHaveBeenCalledWith({ kind: 'battlefield', playerId: 2, cardId: '20', x: 1, y: 2 });
  });

  it('taps and untaps an own card on double-click', () => {
    const { game } = renderSeatCell(SPEC);
    fireEvent.doubleClick(cardEl(OGRE.id, 'battlefield'));
    expect(vi.mocked(game.setCardAttr).mock.calls.map(([, params]) => params)).toEqual([
      { zone: ZoneName.TABLE, cardId: OGRE.id, attribute: CardAttribute.AttrTapped, attrValue: '0' },
    ]);
  });

  it('does not tap another player\'s card', () => {
    const { game } = renderSeatCell(SPEC, 2);
    fireEvent.doubleClick(cardEl(BEAR.id, 'battlefield'));
    expect(game.setCardAttr).not.toHaveBeenCalled();
  });

  describe('summoning-sickness marker', () => {
    const sick = (id: number, extra: Record<string, unknown> = {}) =>
      makeCard({ id, name: `Sick${id}`, x: id * 3, y: 0, summoningSick: true, pt: '2/2', ...extra });
    const spec = (automateCardEffects: boolean, ...table: ReturnType<typeof makeCard>[]): SeatGameSpec => ({
      localPlayerId: 1,
      automateCardEffects,
      seats: [{ playerId: 1, table }],
    });
    const marked = (id: number) => cardEl(id, 'battlefield').querySelector('[data-summoning-sick]') !== null;

    it('marks a sick creature in an automated game, but not one with haste or one the server did not flag', () => {
      renderSeatCell(spec(true, sick(1), sick(2, { hasHaste: true }), makeCard({ id: 3, name: 'Plain', x: 9, y: 0 })));
      expect(marked(1)).toBe(true);
      expect(marked(2)).toBe(false);
      expect(marked(3)).toBe(false);
    });

    it('shows no marker when card effects are not automated', () => {
      renderSeatCell(spec(false, sick(1)));
      expect(marked(1)).toBe(false);
    });
  });

  describe('token badge', () => {
    it('marks a token permanent on the battlefield, and not a non-token card', () => {
      const token = makeCard({ id: 40, name: 'Soldier', x: 0, y: 0, destroyOnZoneChange: true });
      const plain = makeCard({ id: 41, name: 'Bear', x: 3, y: 0 });
      renderSeatCell({ localPlayerId: 1, seats: [{ playerId: 1, table: [token, plain] }] });
      expect(cardEl(token.id, 'battlefield').querySelector('[data-token="true"]')).not.toBeNull();
      expect(cardEl(plain.id, 'battlefield').querySelector('[data-token="true"]')).toBeNull();
    });
  });

  describe('damage wash', () => {
    type Store = ReturnType<typeof renderSeatCell>['store'];
    const setLife = (store: Store, value: number) => act(() => {
      store.dispatch(games.Actions.counterSet({
        gameId: 1,
        playerId: 1,
        data: create(Event_SetCounterSchema, { counterId: LIFE_COUNTER_ID, value }),
      }));
    });
    const wash = () => screen.queryByTestId('value-flash-damage');

    afterEach(() => {
      settingsStore.reset();
    });

    it('washes the table on a loss and not on a gain', () => {
      const { store } = renderSeatCell(SPEC);
      setLife(store, 25);
      expect(wash()).not.toBeInTheDocument();
      setLife(store, 22);
      expect(wash()).toBeInTheDocument();
    });

    it('keeps a running wash through a gain, as desktop\'s shimmer keeps decaying', () => {
      const { store } = renderSeatCell(SPEC);
      setLife(store, 15);
      const running = wash();
      setLife(store, 16);
      expect(wash()).toBe(running);
    });

    it('stays still with "Battlefield flash on damage" off', async () => {
      const settings = await getSettings();
      settingsStore.setValue(Object.assign(settings, { animationsChosen: true, battlefieldFlash: false }));
      const { store } = renderSeatCell(SPEC);
      setLife(store, 12);
      expect(wash()).not.toBeInTheDocument();
    });

    it('skips the wash and the tap animation for a replay rewind', () => {
      let rewinds = 0;
      const { store } = renderSeatCell(SPEC, 1, { rewindCount: () => rewinds });
      expect(cardEl(OGRE.id, 'battlefield').style.transition).toBe('transform 150ms ease-out');

      rewinds++;
      setLife(store, 12);
      expect(wash()).not.toBeInTheDocument();
      expect(cardEl(OGRE.id, 'battlefield').style.transition).toBe('');

      setLife(store, 10);
      expect(wash()).toBeInTheDocument();
      expect(cardEl(OGRE.id, 'battlefield').style.transition).toBe('transform 150ms ease-out');
    });
  });

  describe('exiled cards tucked under their exiler', () => {
    const host = makeCard({ id: 30, name: 'Banisher', x: 0, y: 0 });
    const own = makeCard({ id: 40, name: 'Old Friend', exiledByPlayerId: 1, exiledByCardId: 30, exiledUntilLeaves: true });
    const foes = makeCard({ id: 41, name: 'Their Bear', exiledByPlayerId: 1, exiledByCardId: 30 });
    const hidden = makeCard({ id: 42, name: 'Secret', faceDown: true, exiledByPlayerId: 1, exiledByCardId: 30 });
    const plain = makeCard({ id: 43, name: 'Plain Exile' });
    const tucked = (id: number) => document.querySelector<HTMLElement>(`[data-tucked-exile][data-card-id="${id}"]`);

    const withTucks = (extra: Partial<SeatGameSpec> = {}): SeatGameSpec => ({
      localPlayerId: 1,
      seats: [
        { playerId: 1, table: [host], exile: [own, hidden, plain] },
        { playerId: 2, table: [], exile: [foes] },
      ],
      ...extra,
    });

    it('draws each exiled card, from any player\'s exile, inside its exiler and addressed to its own exile zone', () => {
      renderSeatCell(withTucks());
      expect(cardEl(host.id, 'battlefield')).toContainElement(tucked(own.id));
      expect(cardEl(host.id, 'battlefield')).toContainElement(tucked(foes.id));
      expect(tucked(own.id)).toHaveAttribute('data-card-owner', '1');
      expect(tucked(foes.id)).toHaveAttribute('data-card-owner', '2');
      expect(tucked(foes.id)).toHaveAttribute('data-card-zone', ZoneName.EXILE);
      expect(tucked(plain.id)).toBeNull();
    });

    it('leaves the board layout and the exile count alone', () => {
      const bare = renderSeatCell({ ...withTucks(), seats: [{ playerId: 1, table: [host], exile: [plain] }, { playerId: 2, table: [] }] });
      const bareStyle = cardEl(host.id, 'battlefield').getAttribute('style');
      bare.unmount();
      renderSeatCell(withTucks());
      expect(cardEl(host.id, 'battlefield').getAttribute('style')).toBe(bareStyle);
      // The exile pile still counts every card it holds.
      expect(document.querySelector('[data-pile-count="3"]')).toHaveAttribute('title', expect.stringContaining('Exile'));
    });

    it('shows the card on hover', () => {
      const previewStore = createCardPreviewStore();
      renderSeatCell(withTucks(), 1, { previewStore });
      act(() => {
        fireEvent.mouseEnter(tucked(own.id)!.querySelector('.seat-card')!);
      });
      expect(previewStore.getPreviewCard()).toMatchObject({ name: 'Old Friend' });
    });

    it('keeps a face-down card hidden', () => {
      const previewStore = createCardPreviewStore();
      renderSeatCell(withTucks(), 1, { previewStore });
      act(() => {
        fireEvent.mouseEnter(tucked(hidden.id)!.querySelector('.seat-card')!);
      });
      expect(previewStore.getPreviewCard()).toBeNull();
      expect(tucked(hidden.id)).toHaveAttribute('aria-label', 'Face-down card, exiled under Banisher');
      expect(tucked(hidden.id)).not.toHaveTextContent('Secret');
      expect(tucked(own.id)).toHaveAttribute('aria-label', 'Old Friend, exiled under Banisher');
    });

    it('draws nothing once the exiler has left the battlefield', () => {
      renderSeatCell({ ...withTucks(), seats: [{ playerId: 1, table: [], exile: [own] }, { playerId: 2, table: [] }] });
      expect(tucked(own.id)).toBeNull();
    });
  });

  describe('table background', () => {
    const island = { cardName: 'Island', cardProviderId: 'uuid-1', params: { marginPctL: 0, marginPctR: 0, verticalOffset: 0, zoom: 1 } };
    const playmat = create(ServerInfo_PlayerProperties_PlaymatParamsSchema, { cardName: 'Forest', cardProviderId: 'uuid-2', zoom: 1 });

    beforeEach(async () => {
      const settings = await getSettings();
      settingsStore.setValue(Object.assign(settings, { zoneBackgrounds: { table: island } }));
    });

    afterEach(() => {
      settingsStore.reset();
    });

    it('draws the table\'s zone background where there is no playmat', () => {
      renderSeatCell({ ...SPEC, server31: true });
      expect(screen.getByTestId('zone-background-table')).toBeInTheDocument();
      expect(screen.queryByTestId('player-playmat')).not.toBeInTheDocument();
    });

    it('draws only the playmat where there is one, as desktop does', () => {
      renderSeatCell({ ...SPEC, server31: true, seats: [{ ...SPEC.seats[0], playmat }, SPEC.seats[1]] });
      expect(screen.getByTestId('player-playmat')).toBeInTheDocument();
      expect(screen.queryByTestId('zone-background-table')).not.toBeInTheDocument();
    });
  });
});
