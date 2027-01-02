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

import { STACK_OFFSET_PX } from './battlefieldLayout';
import { setArmedDefender } from '../../../hooks/combatPickStore';
import { setBoardPick } from '../../../hooks/boardPickStore';
import { clearAutoTapPreview, setAutoTapPreview } from '../../ui/autoTapPreviewHighlight';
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
  it('puts each pick badge on its own card\'s exposed left strip when three cards share a slot', () => {
    const stacked = [0, 1, 2].map((sub) => makeCard({ id: 30 + sub, name: `Goblin ${sub}`, x: sub, y: 0 }));
    renderSeatCell({ ...SPEC, seats: [{ playerId: 1, table: stacked }, SPEC.seats[1]] });
    act(() => setBoardPick(1, { owner: 1, cards: new Map(stacked.map((c, i) => [c.id, i + 1])) }));
    const lefts = stacked.map((c) => parseFloat(cardEl(c.id, 'battlefield').style.left));
    // Each later card sits one stack offset to the right and on top: the strip left of it belongs to the card below.
    expect(lefts[1] - lefts[0]).toBe(STACK_OFFSET_PX);
    expect(lefts[2] - lefts[1]).toBe(STACK_OFFSET_PX);
    stacked.forEach((c, i) => {
      const badge = cardEl(c.id, 'battlefield').querySelector('[data-testid="board-pick-badge"]')!;
      expect(badge).toHaveTextContent(String(i + 1));
      expect(badge.className).toMatch(/\bleft-0\b.*\btop-1\/2\b/);
      expect(badge.className).toMatch(/\bh-5\b.*\bmin-w-5\b/);
    });
    act(() => setBoardPick(1, null));
  });

  it('lets an open board pick outrank the armed attack hints, which return when the question ends', () => {
    const GOBLIN = makeCard({ id: 12, name: 'Goblin', x: 1, y: 0, pt: '2/2' });
    renderSeatCell({ ...SPEC, automateCardEffects: true, seats: [{ playerId: 1, table: [BOLT, GOBLIN] }, SPEC.seats[1]] });
    act(() => setArmedDefender(1, { playerId: 2, owner: 1 }));
    expect(cardEl(GOBLIN.id, 'battlefield')).toHaveAttribute('data-combat-hint', 'legal');
    expect(cardEl(BOLT.id, 'battlefield')).toHaveAttribute('data-combat-hint', 'dim');
    act(() => setBoardPick(1, { owner: 1, cards: new Map([[BOLT.id, 1]]) }));
    expect(cardEl(BOLT.id, 'battlefield')).toHaveAttribute('data-combat-hint', 'legal');
    expect(cardEl(GOBLIN.id, 'battlefield')).toHaveAttribute('data-combat-hint', 'dim');
    act(() => setBoardPick(1, null));
    expect(cardEl(GOBLIN.id, 'battlefield')).toHaveAttribute('data-combat-hint', 'legal');
    expect(cardEl(BOLT.id, 'battlefield')).toHaveAttribute('data-combat-hint', 'dim');
    act(() => setArmedDefender(1, null));
  });

  it('outlines and numbers the cards a board pick offers and dims the rest', () => {
    renderSeatCell(SPEC);
    act(() => setBoardPick(1, { owner: 1, cards: new Map([[OGRE.id, 2]]) }));
    expect(cardEl(OGRE.id, 'battlefield')).toHaveAttribute('data-board-pick', '2');
    expect(cardEl(OGRE.id, 'battlefield')).toHaveAttribute('data-combat-hint', 'legal');
    expect(cardEl(OGRE.id, 'battlefield')).toHaveTextContent('2');
    expect(cardEl(BOLT.id, 'battlefield')).toHaveAttribute('data-combat-hint', 'dim');
    expect(cardEl(BOLT.id, 'battlefield')).not.toHaveAttribute('data-board-pick');
    expect(cardEl(BOLT.id, 'battlefield').style.opacity).toBe('0.4');
    expect(cardEl(OGRE.id, 'battlefield').style.opacity).toBe('1');
    act(() => setBoardPick(1, null));
    expect(cardEl(BOLT.id, 'battlefield')).not.toHaveAttribute('data-combat-hint');
  });

  it('renders the owner\'s board with each card addressable on the wire and tapped cards turned', () => {
    renderSeatCell(SPEC);
    expect(battlefieldEl(1)).toBeInTheDocument();
    expect(cardEl(BOLT.id, 'battlefield')).toHaveAttribute('data-card-owner', '1');
    expect(cardEl(BOLT.id, 'battlefield')).toHaveAttribute('data-card-zone', ZoneName.TABLE);
    expect(cardEl(OGRE.id, 'battlefield').style.transform).toBe('rotate(90deg)');
    expect(cardEl(BOLT.id, 'battlefield').style.transform).toBe('');
  });

  describe('with an opponent\'s card attached here that has the id of an own card', () => {
    const theirs = makeCard({
      id: OGRE.id, name: 'Their Aura', attachCardId: BOLT.id, attachPlayerId: 1, attachZone: ZoneName.TABLE,
    });
    const shared: SeatGameSpec = { ...SPEC, seats: [{ playerId: 1, table: [BOLT, OGRE] }, { playerId: 2, table: [theirs] }] };
    const shown = (owner: number) => document.querySelector<HTMLElement>(
      `[data-card][data-zone="battlefield"][data-card-id="${OGRE.id}"][data-card-owner="${owner}"]`,
    )!;

    it.each([[1, 2], [2, 1]])('selects only the card asked for (player %i\'s)', (pressed, other) => {
      renderSeatCell(shared);
      fireEvent.keyDown(shown(pressed), { key: ' ' });
      expect(shown(pressed)).toHaveAttribute('data-selected', 'true');
      expect(shown(pressed)).toHaveAttribute('aria-selected', 'true');
      expect(shown(other)).not.toHaveAttribute('data-selected');
      expect(shown(other)).toHaveAttribute('aria-selected', 'false');
    });

    it('opens the card menu for the opponent\'s card, not the own one', () => {
      const openSeatCardMenu = vi.fn();
      renderSeatCell(shared, 1, { gameDialogs: { openSeatCardMenu } });
      fireEvent.contextMenu(shown(2), { clientX: 1, clientY: 2 });
      expect(openSeatCardMenu).toHaveBeenCalledWith({ kind: 'battlefield', playerId: 1, cardId: '2:11', x: 1, y: 2 });
    });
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

  describe('mana indicators', () => {
    it('draws what the server summary says, not what the card name suggests', () => {
      // "Forest" reads as green to the client; the server says it makes two colorless mana (a replaced land).
      const forest = makeCard({
        id: 50, name: 'Forest', x: 0, y: 0, mana: { abilities: [{ produces: 'C', amount: 2 }] },
      });
      renderSeatCell({ ...SPEC, automateCardEffects: true, seats: [{ playerId: 1, table: [forest] }, SPEC.seats[1]] });
      const indicator = cardEl(50, 'battlefield').querySelector('[data-land-mana]')!;
      expect(indicator).toHaveAttribute('data-land-mana', 'C');
      expect(indicator).toHaveAttribute('data-mana-amount', '2');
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

    it('draws nothing under another player\'s card attached here that has the id of the exiler', () => {
      const theirs = makeCard({
        id: host.id, name: 'Their Pacifism', attachCardId: OGRE.id, attachPlayerId: 1, attachZone: ZoneName.TABLE,
      });
      renderSeatCell({
        localPlayerId: 1,
        seats: [{ playerId: 1, table: [host, OGRE], exile: [own] }, { playerId: 2, table: [theirs] }],
      });
      const shown = (owner: number) => document.querySelector<HTMLElement>(
        `[data-card][data-zone="battlefield"][data-card-id="${host.id}"][data-card-owner="${owner}"]`,
      )!;
      expect(shown(1).querySelectorAll('[data-tucked-exile]')).toHaveLength(1);
      expect(shown(2)).toBeInTheDocument();
      expect(shown(2).querySelector('[data-tucked-exile]')).toBeNull();
      expect(tucked(own.id)).toHaveAttribute('aria-label', 'Old Friend, exiled under Banisher');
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

    it('names a face-down exiler by its card id when its name is hidden', () => {
      const hiddenHost = makeCard({ id: 30, name: '', faceDown: true, x: 0, y: 0 });
      renderSeatCell({
        localPlayerId: 2,
        seats: [{ playerId: 1, table: [hiddenHost], exile: [own] }, { playerId: 2, table: [], exile: [] }],
      }, 1);
      expect(tucked(own.id)).toHaveAttribute('aria-label', 'Old Friend, exiled under Face-down card #30');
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

  describe('auto-tap preview ring and badge', () => {
    const forest = makeCard({ id: 50, name: 'Forest', x: 0, y: 0 });
    const pain = makeCard({ id: 51, name: 'Llanowar Wastes', x: 1, y: 0 });
    const empty = makeCard({ id: 52, name: 'Weird Source', x: 2, y: 0 });

    afterEach(() => {
      clearAutoTapPreview();
    });

    it('renders accent ring for costless steps, amber ring and life-loss badge for painful steps, and skips empty badge', () => {
      renderSeatCell({
        localPlayerId: 1,
        seats: [{ playerId: 1, table: [forest, pain, empty] }],
      });

      act(() => {
        setAutoTapPreview(1, [
          { cardId: 50, cardName: 'Forest', abilityIndex: 0, choice: [], produced: 'G', lifeLoss: 0, restricted: false },
          { cardId: 51, cardName: 'Llanowar Wastes', abilityIndex: 1, choice: ['B'], produced: 'B', lifeLoss: 1, restricted: false },
          { cardId: 52, cardName: 'Weird Source', abilityIndex: 0, choice: [], produced: '', lifeLoss: 0, restricted: false },
        ]);
      });

      expect(cardEl(50, 'battlefield').className).toContain('ring-accent/80');
      expect(screen.getByTestId('auto-tap-badge-50')).toHaveTextContent('G');

      expect(cardEl(51, 'battlefield').className).toContain('ring-amber-400/90');
      expect(screen.getByTestId('auto-tap-badge-51')).toHaveTextContent('B');
      expect(screen.getByTestId('auto-tap-badge-51')).toHaveTextContent('-1');

      expect(screen.queryByTestId('auto-tap-badge-52')).not.toBeInTheDocument();

      act(() => {
        setAutoTapPreview(1, [
          { cardId: 52, cardName: 'Weird Source', abilityIndex: 0, choice: [], produced: '', lifeLoss: 2, restricted: false },
        ]);
      });
      const lifeOnlyBadge = screen.getByTestId('auto-tap-badge-52');
      expect(lifeOnlyBadge.querySelectorAll('span')).toHaveLength(1);
      expect(lifeOnlyBadge).toHaveTextContent('-2');
    });
  });
});
