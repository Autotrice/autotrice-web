import { fireEvent } from '@testing-library/react';
import { create } from '@bufbuild/protobuf';
import { makeCard } from '@autotrice/data/testing';
import { ServerInfo_PlayPermission_Reason, ServerInfo_PlayStateSchema } from '@autotrice/sockatrice/generated';

import { pileEl, renderSeatCell as renderCell, type SeatGameSpec } from '../../__test-utils__/seatFixtures';

vi.mock('../../../../services/cards/catalog/lookup', async () =>
  (await import('../../__test-utils__/unknownCardCatalog')).unknownCardCatalog());

const SPEC: SeatGameSpec = {
  localPlayerId: 1,
  seats: [
    {
      playerId: 1,
      deckCount: 40,
      grave: [makeCard({ id: 40, name: 'Faithless Looting' }), makeCard({ id: 41, name: 'Opt' })],
      exile: [makeCard({ id: 50, name: 'Bonecrusher Giant' }), makeCard({ id: 51, name: 'Duress' })],
    },
    { playerId: 2, deckCount: 33, grave: [makeCard({ id: 60, name: 'Shock' })], exile: [] },
  ],
};

type MutateState = NonNullable<NonNullable<Parameters<typeof renderCell>[2]>['mutateState']>;

function withPlayState(permissions: Array<Record<string, unknown>>): MutateState {
  return (state) => {
    const player = state.games?.games?.[1]?.players[1];
    player!.properties.playState = create(ServerInfo_PlayStateSchema, { permissions: permissions as never });
  };
}

const grant = (zone: string, cardId: number, reason?: ServerInfo_PlayPermission_Reason) =>
  ({ cardPlayerId: 1, zone, cardId, ...(reason ? { reason } : {}) });

let trayHost: HTMLElement;

beforeEach(() => {
  trayHost = document.body.appendChild(document.createElement('div'));
  trayHost.dataset.testid = 'board-tray';
});

afterEach(() => {
  trayHost.remove();
});

// The piles under test are the ones in the board tray, which the local seat portals into the tray host.
const renderSeatCell: typeof renderCell = (spec, playerId, options) =>
  renderCell(spec, playerId, { ...options, trayHost });

describe('TrayPiles castable highlight', () => {
  it('highlights only the piles that hold a castable card', () => {
    renderSeatCell(SPEC, 1, {
      mutateState: withPlayState([grant('rfg', 50, ServerInfo_PlayPermission_Reason.ADVENTURE)]),
    });
    expect(pileEl('Exile')).toHaveAttribute('data-castable-count', '1');
    expect(pileEl('Exile').className).toContain('ring-accent');
    expect(pileEl('Exile').className).not.toContain('animate');
    expect(pileEl('Graveyard')).not.toHaveAttribute('data-castable-count');
    expect(pileEl('Library')).not.toHaveAttribute('data-castable-count');
  });

  it('highlights the graveyard for a flashback card and treats a missing reason as castable', () => {
    renderSeatCell(SPEC, 1, { mutateState: withPlayState([grant('grave', 40), grant('grave', 41)]) });
    expect(pileEl('Graveyard')).toHaveAttribute('data-castable-count', '2');
    expect(pileEl('Exile')).not.toHaveAttribute('data-castable-count');
  });

  it('shows no highlight without a play_state, or on a pile that is not the local player\'s', () => {
    const none = renderSeatCell(SPEC);
    expect(pileEl('Exile')).not.toHaveAttribute('data-castable-count');
    expect(pileEl('Graveyard')).not.toHaveAttribute('data-castable-count');
    none.unmount();

    renderSeatCell(SPEC, 2, { mutateState: withPlayState([grant('rfg', 50), grant('grave', 40)]) });
    expect(pileEl('Graveyard')).not.toHaveAttribute('data-castable-count');
  });

  it('opens the castable-only view when a highlighted pile is clicked, and the whole zone otherwise', () => {
    const openZoneView = vi.fn();
    renderSeatCell(SPEC, 1, {
      gameDialogs: { openZoneView },
      mutateState: withPlayState([grant('rfg', 50, ServerInfo_PlayPermission_Reason.FORETELL)]),
    });
    fireEvent.click(pileEl('Exile'));
    expect(openZoneView).toHaveBeenLastCalledWith({ playerId: 1, zoneName: 'rfg', castableOnly: true });
    fireEvent.click(pileEl('Graveyard'));
    expect(openZoneView).toHaveBeenLastCalledWith({ playerId: 1, zoneName: 'grave' });
  });
});
