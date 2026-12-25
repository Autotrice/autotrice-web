import { fireEvent, screen } from '@testing-library/react';
import { create } from '@bufbuild/protobuf';
import { ServerInfo_CardSchema, ServerInfo_CardCounterSchema } from '@autotrice/sockatrice/generated';
import { makeZoneEntry } from '@autotrice/data/testing';

import { renderWithProviders } from '../../../../../__test-utils__';
import { renderSeatCell, type SeatGameSpec } from '../../../__test-utils__/seatFixtures';
import {
  MechanicIndicatorChips,
  deriveMechanicIndicators,
  ringBearerFrom,
} from './MechanicIndicators';

vi.mock('../../../../../services/cards/catalog/lookup', async () =>
  (await import('../../../__test-utils__/unknownCardCatalog')).unknownCardCatalog());

const RING = {
  name: 'The Ring',
  annotation: 'Ring level 2. Ring-bearer: Frodo, Hobbit. Your Ring-bearer is legendary.',
  counterList: [{ counterType: 'level', value: 2 }],
};
const DUNGEON = {
  name: 'Lost Mine',
  annotation: 'Cave Entrance',
  counterList: [{ counterType: 'room', value: 3 }],
};

describe('deriveMechanicIndicators', () => {
  it('finds the ring level, the bearer and the dungeon room by counter, not by name', () => {
    const model = deriveMechanicIndicators([{ ...RING, name: 'Anything' }, DUNGEON]);
    expect(model.ring).toMatchObject({ level: 2, bearer: 'Frodo, Hobbit' });
    expect(model.dungeon).toMatchObject({ name: 'Lost Mine', room: 3 });
  });

  it('yields nothing for a command zone of ordinary cards or a zero counter', () => {
    expect(deriveMechanicIndicators([{ name: 'Commander' }])).toEqual({});
    expect(deriveMechanicIndicators([{ name: 'x', counterList: [{ counterType: 'level', value: 0 }] }])).toEqual({});
  });

  it('reads the bearer from the annotation and ignores "none"', () => {
    expect(ringBearerFrom('Ring level 1. Ring-bearer: none. More.')).toBeUndefined();
    expect(ringBearerFrom('Ring-bearer: Sam.')).toBe('Sam');
    expect(ringBearerFrom(undefined)).toBeUndefined();
  });

  it('keeps completed dungeon names in server order, duplicates included, and drops blanks', () => {
    expect(deriveMechanicIndicators([], ['Undercity', 'Lost Mine']).completedDungeons).toEqual([
      'Undercity',
      'Lost Mine',
    ]);
    expect(deriveMechanicIndicators([], ['Undercity', ' ', 'Undercity']).completedDungeons).toEqual([
      'Undercity',
      'Undercity',
    ]);
  });

  it('omits the completed dungeons field when the list is empty', () => {
    expect(deriveMechanicIndicators([], [])).toEqual({});
  });

  it('keeps the ring indicator alongside the completed dungeons', () => {
    const model = deriveMechanicIndicators([RING], ['Undercity']);
    expect(model.ring).toMatchObject({ level: 2 });
    expect(model.completedDungeons).toEqual(['Undercity']);
  });
});

describe('MechanicIndicatorChips', () => {
  it('renders nothing for an empty model', () => {
    renderWithProviders(<MechanicIndicatorChips model={{}} />);
    expect(screen.queryByRole('group', { name: 'Ring and dungeon progress' })).not.toBeInTheDocument();
  });

  it('shows the ring level without a bearer chip when no bearer is named', () => {
    renderWithProviders(<MechanicIndicatorChips model={{ ring: { level: 1, detail: '' } }} />);
    expect(screen.getByTestId('seat-ring-level')).toHaveTextContent('Ring 1');
    expect(screen.queryByTestId('seat-ring-bearer')).not.toBeInTheDocument();
    expect(screen.queryByTestId('seat-dungeon-room')).not.toBeInTheDocument();
  });

  it('shows ring level, bearer and dungeon room together', () => {
    renderWithProviders(<MechanicIndicatorChips model={deriveMechanicIndicators([RING, DUNGEON])} />);
    expect(screen.getByTestId('seat-ring-level')).toHaveTextContent('Ring 2');
    expect(screen.getByTestId('seat-ring-bearer')).toHaveTextContent('Bearer: Frodo, Hobbit');
    expect(screen.getByTestId('seat-dungeon-room')).toHaveTextContent('Room 3');
  });

  it('shows the completed dungeons chip with the dungeon names in its title', () => {
    renderWithProviders(
      <MechanicIndicatorChips model={deriveMechanicIndicators([], ['Undercity', 'Lost Mine'])} />,
    );
    const chip = screen.getByTestId('seat-dungeons-completed');
    expect(chip).toHaveTextContent('Dungeons 2');
    expect(chip).toHaveAttribute('title', 'Completed: Undercity, Lost Mine');
  });

  it('renders no completed dungeons chip for an empty list', () => {
    renderWithProviders(<MechanicIndicatorChips model={deriveMechanicIndicators([], [])} />);
    expect(screen.queryByTestId('seat-dungeons-completed')).not.toBeInTheDocument();
  });
});

const SPEC: SeatGameSpec = {
  localPlayerId: 1,
  seats: [{ playerId: 1, name: 'Alice' }, { playerId: 2, name: 'Bob' }],
};

function withCommandZone(seatId: number) {
  const card = create(ServerInfo_CardSchema, {
    id: 5, name: RING.name, annotation: RING.annotation,
    counterList: [create(ServerInfo_CardCounterSchema, { id: 1, counterType: 'level', value: 2 })],
  });
  return renderSeatCell(SPEC, seatId, {
    mutateState: (state) => {
      state.games.games[1].players[1].zones.command = makeZoneEntry({ name: 'command', cards: [card] });
    },
  });
}

function withCompletedDungeons(seatId: number) {
  return renderSeatCell(SPEC, seatId, {
    mutateState: (state) => {
      state.games.games[1].players[1].properties.completedDungeons = ['Undercity'];
    },
  });
}

const openPopout = () => fireEvent.click(screen.getByTestId('lifebox-counters-toggle'));

describe('MechanicIndicators in the seat pop-out', () => {
  it('keeps the indicators out of the life tile until the pop-out opens', () => {
    withCommandZone(1);
    expect(screen.queryByTestId('seat-ring-level')).not.toBeInTheDocument();
  });

  it('shows the indicators on the seat that owns the command-zone tokens only', () => {
    withCommandZone(1);
    openPopout();
    expect(screen.getByTestId('seat-ring-level')).toBeInTheDocument();
  });

  it('shows nothing on a seat without them', () => {
    withCommandZone(2);
    openPopout();
    expect(screen.queryByTestId('seat-ring-level')).not.toBeInTheDocument();
  });

  it('shows the completed dungeons chip on the seat that owns them only', () => {
    withCompletedDungeons(1);
    openPopout();
    expect(screen.getByTestId('seat-dungeons-completed')).toHaveTextContent('Dungeons 1');
  });

  it('shows no completed dungeons chip on another seat', () => {
    withCompletedDungeons(2);
    openPopout();
    expect(screen.queryByTestId('seat-dungeons-completed')).not.toBeInTheDocument();
  });
});
