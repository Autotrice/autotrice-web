import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { create } from '@bufbuild/protobuf';
import { games } from '@autotrice/data';
import {
  Event_SetCounterSchema,
  ServerInfo_CardCounterSchema,
  ServerInfo_CardSchema,
  ServerInfo_Zone_ZoneType,
} from '@autotrice/sockatrice/generated';

import { TOUCH_HIT_36 } from '../../ui/touchHit';
import { getSettings, settingsStore } from '../../../../../hooks/useSettings';
import { LIFE_COUNTER_ID, MANA_COUNTER_IDS, renderSeatCell, type SeatGameSpec } from '../../../__test-utils__/seatFixtures';
import { ManaPip } from './PlayerInfoPanel';

vi.mock('../../../../../services/cards/catalog/lookup', async () =>
  (await import('../../../__test-utils__/unknownCardCatalog')).unknownCardCatalog());

const SPEC: SeatGameSpec = {
  localPlayerId: 1,
  seats: [
    { playerId: 1, name: 'Alice', life: 18 },
    { playerId: 2, name: 'Bob' },
  ],
};

const lifePill = (name: string) => screen.getByLabelText(`${name}'s life`);

describe('PlayerInfoPanel', () => {
  it('gives the small player-menu button a 36px touch area on touch screens', () => {
    renderSeatCell(SPEC);
    const menu = screen.getByRole('button', { name: 'Alice\'s player menu' });
    expect(menu).toHaveClass(...TOUCH_HIT_36.split(' '));
    expect(menu).toHaveClass('absolute');
  });

  it('shows the player, the life total and the seven mana pool counters', () => {
    renderSeatCell(SPEC);
    expect(lifePill('Alice')).toHaveTextContent('Alice18');
    expect(['White', 'Blue', 'Black', 'Red', 'Green', 'Colorless', 'Other'].map((label) => screen.getByTitle(label).textContent))
      .toEqual(['0', '0', '0', '0', '0', '0', '0']);
    expect(lifePill('Alice')).toHaveAttribute('data-arrow-target-player-id', '1');
  });

  it('lets the owner click the life total up and right-click it down', () => {
    const { game } = renderSeatCell(SPEC);
    fireEvent.click(lifePill('Alice'));
    fireEvent.contextMenu(lifePill('Alice'));
    expect(vi.mocked(game.incCounter).mock.calls.map(([, params]) => params)).toEqual([
      { counterId: LIFE_COUNTER_ID, delta: 1 },
      { counterId: LIFE_COUNTER_ID, delta: -1 },
    ]);
  });

  it('lets the owner add and remove mana with a click and a right-click', () => {
    const { game } = renderSeatCell(SPEC);
    fireEvent.click(screen.getByTitle('Green'));
    fireEvent.contextMenu(screen.getByTitle('Other'));
    expect(vi.mocked(game.incCounter).mock.calls.map(([, params]) => params)).toEqual([
      { counterId: MANA_COUNTER_IDS.g, delta: 1 },
      { counterId: MANA_COUNTER_IDS.storm, delta: -1 },
    ]);
  });

  it('marks restricted pool mana with a badge and reads the restriction out', () => {
    const note = 'Spend this mana only to cast creature spells.';
    render(<ManaPip symbol="G" label="Green" count={2} tint="rgb(0 128 0)" restriction={note} />);
    const pip = screen.getByTitle('Green');
    const badge = screen.getByTestId('mana-restriction-G');
    expect(badge).toHaveAttribute('title', note);
    expect(pip).toHaveAttribute('aria-describedby');
    expect(document.getElementById(pip.getAttribute('aria-describedby')!)).toHaveTextContent(note);
  });

  it('is read-only on another player\'s seat', () => {
    const { game } = renderSeatCell(SPEC, 2);
    fireEvent.click(lifePill('Bob'));
    fireEvent.click(screen.getByTitle('Green'));
    expect(game.incCounter).not.toHaveBeenCalled();
    expect(screen.queryByRole('spinbutton')).not.toBeInTheDocument();
  });

  describe('from the keyboard', () => {
    it('makes the owner\'s life total a spin button that reads out the total', () => {
      renderSeatCell(SPEC);
      const life = screen.getByRole('spinbutton', { name: 'Alice\'s life' });
      expect(life).toHaveAttribute('aria-valuenow', '18');
      expect(life).toHaveAttribute('tabindex', '0');
    });

    it('changes life by one with the up and down arrows', async () => {
      const user = userEvent.setup();
      const { game } = renderSeatCell(SPEC);
      screen.getByRole('spinbutton', { name: 'Alice\'s life' }).focus();
      await user.keyboard('{ArrowUp}{ArrowDown}{ArrowDown}');
      expect(vi.mocked(game.incCounter).mock.calls.map(([, params]) => params)).toEqual([
        { counterId: LIFE_COUNTER_ID, delta: 1 },
        { counterId: LIFE_COUNTER_ID, delta: -1 },
        { counterId: LIFE_COUNTER_ID, delta: -1 },
      ]);
    });

    it('opens the set-life prompt with Enter, as desktop\'s "Set counter..."', async () => {
      const user = userEvent.setup();
      const openPrompt = vi.fn();
      renderSeatCell(SPEC, 1, { gameDialogs: { openPrompt } });
      screen.getByRole('spinbutton', { name: 'Alice\'s life' }).focus();
      await user.keyboard('{Enter}');
      expect(openPrompt).toHaveBeenCalledWith(expect.objectContaining({ title: 'Set life total', initialValue: '18' }));
    });

    it('reads another player\'s life total as a named group with the number in it', () => {
      renderSeatCell(SPEC, 2);
      const life = screen.getByRole('group', { name: 'Bob\'s life' });
      expect(life).not.toHaveAttribute('tabindex');
      expect(life).toHaveTextContent('Bob');
    });

    it('makes the mana pool one tab stop, moving between counters with the side arrows', async () => {
      const user = userEvent.setup();
      renderSeatCell(SPEC);
      const pool = screen.getByRole('group', { name: 'Mana pool' });
      const pips = within(pool).getAllByRole('spinbutton');
      expect(pips.map((pip) => pip.getAttribute('aria-label')))
        .toEqual(['White', 'Blue', 'Black', 'Red', 'Green', 'Colorless', 'Other']);
      expect(pips.map((pip) => pip.tabIndex)).toEqual([0, -1, -1, -1, -1, -1, -1]);

      pips[0].focus();
      await user.keyboard('{ArrowRight}{ArrowRight}');
      expect(pips[2]).toHaveFocus();
      await user.keyboard('{ArrowLeft}{ArrowLeft}{ArrowLeft}');
      expect(pips[6]).toHaveFocus();
      expect(pips.map((pip) => pip.tabIndex)).toEqual([-1, -1, -1, -1, -1, -1, 0]);
    });

    it('adds and removes mana with the up and down arrows', async () => {
      const user = userEvent.setup();
      const { game } = renderSeatCell(SPEC);
      const green = screen.getByRole('spinbutton', { name: 'Green' });
      expect(green).toHaveAttribute('aria-valuenow', '0');
      green.focus();
      await user.keyboard('{ArrowUp}{ArrowDown}');
      expect(vi.mocked(game.incCounter).mock.calls.map(([, params]) => params)).toEqual([
        { counterId: MANA_COUNTER_IDS.g, delta: 1 },
        { counterId: MANA_COUNTER_IDS.g, delta: -1 },
      ]);
    });

    it('reads an opponent\'s mana counters as their colour and count', () => {
      renderSeatCell(SPEC, 2);
      expect(within(screen.getByRole('group', { name: 'Mana pool' })).getByTitle('Green')).toHaveTextContent('Green0');
    });
  });

  describe('designation badges', () => {
    function renderDesignations(
      seatId: number = SPEC.localPlayerId,
      { monarch = true, blessing = true, initiative = true, room = null }: {
        monarch?: boolean; blessing?: boolean; initiative?: boolean; room?: number | null;
      } = {},
    ) {
      return renderSeatCell(SPEC, seatId, {
        mutateState: (state) => {
          const game = state.games.games[1];
          game.info.commanderRules = true;
          const player = game.players[seatId];
          player.properties.monarch = monarch;
          player.properties.citysBlessing = blessing;
          player.properties.initiative = initiative;
          const cards = room != null
            ? [create(ServerInfo_CardSchema, {
              id: 500 + seatId,
              name: 'Undercity',
              providerId: '',
              counterList: [create(ServerInfo_CardCounterSchema, { id: 1, counterType: 'room', value: room })],
            })]
            : [];
          player.zones.command = {
            name: 'command',
            type: ServerInfo_Zone_ZoneType.PublicZone,
            withCoords: false,
            cardCount: cards.length,
            order: cards.map((card) => card.id),
            byId: Object.fromEntries(cards.map((card) => [card.id, card])),
            alwaysRevealTopCard: false,
            alwaysLookAtTopCard: false,
          };
        },
      });
    }

    it('shows city\'s blessing as a readable badge with a visible label and full accessible name', () => {
      renderDesignations();
      const badge = within(screen.getByTestId('seat-designations')).getByTestId('seat-blessing-badge');
      expect(badge).toHaveAttribute('role', 'img');
      expect(badge).toHaveAccessibleName('City\'s blessing');
      expect(badge).toHaveAttribute('title', 'City\'s blessing');
      expect(within(badge).getByText('Blessing')).toBeVisible();
      expect(badge.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
      expect(badge).toHaveClass('bg-bg-base/95', 'text-[10px]');
      expect(badge).not.toHaveClass('absolute');
    });

    it('labels monarch and initiative with visible text, keeping initiative tappable to explain itself', () => {
      renderDesignations();
      const monarch = screen.getByTestId('seat-monarch-crown');
      expect(monarch).toHaveAccessibleName('Monarch');
      expect(monarch).toHaveAttribute('title', 'Monarch');
      expect(within(monarch).getByText('Monarch')).toBeVisible();

      const initiative = screen.getByTestId('seat-initiative-badge');
      expect(initiative.tagName).toBe('BUTTON');
      expect(initiative).toHaveAccessibleName('Initiative — Alice: dungeon progress');
      expect(initiative).toHaveAttribute('title', 'Initiative — Alice: dungeon progress');
      expect(initiative).toHaveAttribute('aria-haspopup', 'dialog');
      expect(within(initiative).getByText('Initiative')).toBeVisible();
      expect(initiative).toHaveClass('coarse:min-h-9');

      fireEvent.click(initiative);
      expect(screen.getByTestId('dungeon-popout')).toBeInTheDocument();
    });

    it('labels a dungeon badge for a player in a dungeon without the initiative', () => {
      renderDesignations(2, { monarch: false, blessing: false, initiative: false, room: 3 });
      const dungeon = screen.getByTestId('seat-dungeon-badge');
      expect(dungeon).toHaveAccessibleName('Bob: dungeon progress');
      expect(within(dungeon).getByText('Dungeon')).toBeVisible();
    });

    it('renders no designation badges when the player holds none', () => {
      renderDesignations(1, { monarch: false, blessing: false, initiative: false });
      expect(screen.queryByTestId('seat-monarch-crown')).not.toBeInTheDocument();
      expect(screen.queryByTestId('seat-blessing-badge')).not.toBeInTheDocument();
      expect(screen.queryByTestId('seat-initiative-badge')).not.toBeInTheDocument();
      expect(screen.getByTestId('seat-designations')).toBeEmptyDOMElement();
    });
  });

  describe('life counter flash', () => {
    type Store = ReturnType<typeof renderSeatCell>['store'];
    const setLife = (store: Store, value: number) => act(() => {
      store.dispatch(games.Actions.counterSet({
        gameId: 1,
        playerId: 1,
        data: create(Event_SetCounterSchema, { counterId: LIFE_COUNTER_ID, value }),
      }));
    });

    afterEach(() => {
      settingsStore.reset();
    });

    it('flashes green on a gain and red on a loss, over the life total and the battlefield', () => {
      const { store } = renderSeatCell(SPEC);
      expect(screen.queryByTestId(/^value-flash-/)).not.toBeInTheDocument();

      setLife(store, 20);
      expect(lifePill('Alice')).toContainElement(screen.getByTestId('value-flash-gain'));
      expect(screen.queryByTestId('value-flash-damage')).not.toBeInTheDocument();

      setLife(store, 15);
      expect(lifePill('Alice')).toContainElement(screen.getByTestId('value-flash-loss'));
      const battlefield = document.querySelector('[data-battlefield-owner="1"]')!;
      expect(screen.getByTestId('value-flash-damage').parentElement).toContainElement(battlefield as HTMLElement);
    });

    it('stays still with the life counter and battlefield flashes off', async () => {
      const settings = await getSettings();
      settingsStore.setValue(Object.assign(settings, {
        animationsChosen: true,
        lifeCounterAnimations: false,
        battlefieldFlash: false,
      }));
      const { store } = renderSeatCell(SPEC);
      setLife(store, 12);
      expect(screen.queryByTestId(/^value-flash-/)).not.toBeInTheDocument();
    });
  });
});
