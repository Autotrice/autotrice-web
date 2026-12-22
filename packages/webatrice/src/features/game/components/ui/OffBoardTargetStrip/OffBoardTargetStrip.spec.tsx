import { create } from '@bufbuild/protobuf';
import { fireEvent, screen } from '@testing-library/react';
import { ZoneName } from '@autotrice/sockatrice';
import { ServerInfo_ArrowSchema } from '@autotrice/sockatrice/generated';

import { renderWithProviders } from '../../../../../__test-utils__';
import { buildSeatGameState } from '../../../__test-utils__/seatFixtures';
import { createPendingPointerStore } from '../../../hooks/pendingPointerStore';
import type { OffBoardTargetGroup } from '../../../hooks/useOffBoardTargets';
import type { PendingTarget, PendingTargetPicker } from '../../../hooks/usePendingTarget';
import { makeCardKey } from '../../../utils/CardRegistry/CardRegistryContext';
import { createCardPreviewStore } from '../CardPreviewContext';
import { GameIdProvider } from '../GameIdContext';
import { PendingTargetProvider } from '../PendingTargetContext';
import OffBoardTargetStrip from './OffBoardTargetStrip';

const SOURCE = { playerId: 1, zone: ZoneName.STACK, cardId: 50, name: 'Animate Dead' };

const PICK: Extract<PendingTarget, { kind: 'arrow' }> = {
  kind: 'arrow',
  source: SOURCE,
  min: 1,
  max: 2,
  picked: 1,
};

const GROUPS: OffBoardTargetGroup[] = [
  {
    playerId: 1,
    playerName: 'Alice',
    isLocal: true,
    zone: ZoneName.GRAVE,
    cards: [
      {
        cardId: 10,
        playerId: 1,
        zone: ZoneName.GRAVE,
        cardKey: makeCardKey(1, ZoneName.GRAVE, 10),
        name: 'Snapcaster Mage',
        scryfallId: '0f1a2b3c-4d5e-4f60-8a7b-9c0d1e2f3a4b',
        isUnknown: false,
      },
      {
        cardId: 11,
        playerId: 1,
        zone: ZoneName.GRAVE,
        cardKey: makeCardKey(1, ZoneName.GRAVE, 11),
        name: 'True-Name Nemesis',
        scryfallId: '',
        isUnknown: true,
      },
    ],
  },
  {
    playerId: 2,
    playerName: 'Bob',
    isLocal: false,
    zone: ZoneName.EXILE,
    cards: [
      {
        cardId: 20,
        playerId: 2,
        zone: ZoneName.EXILE,
        cardKey: makeCardKey(2, ZoneName.EXILE, 20),
        name: 'Eternal Scourge',
        scryfallId: '',
        isUnknown: false,
      },
    ],
  },
];

function pickerStub(): PendingTargetPicker {
  return {
    pending: PICK,
    pointer: createPendingPointerStore(),
    startArrow: vi.fn(),
    startAttach: vi.fn(),
    cancel: vi.fn(),
    clearPicked: vi.fn(),
    finish: vi.fn(),
    pick: vi.fn(() => true),
    pickArrowAt: vi.fn(() => false),
    pickAttachTarget: vi.fn(() => false),
  };
}

function renderStrip(opts: { withArrowTo?: { playerId: number; zone: string; cardId: number }; onClose?: () => void } = {}) {
  const preloadedState = buildSeatGameState({
    localPlayerId: 1,
    seats: [{ playerId: 1, name: 'Alice' }, { playerId: 2, name: 'Bob' }],
  });
  if (opts.withArrowTo) {
    preloadedState.games.games[1].players[1].arrows = {
      99: create(ServerInfo_ArrowSchema, {
        id: 99,
        startPlayerId: SOURCE.playerId,
        startZone: SOURCE.zone,
        startCardId: SOURCE.cardId,
        targetPlayerId: opts.withArrowTo.playerId,
        targetZone: opts.withArrowTo.zone,
        targetCardId: opts.withArrowTo.cardId,
      }),
    };
  }
  const picker = pickerStub();
  const previewStore = createCardPreviewStore();
  const onClose = opts.onClose ?? vi.fn();
  const view = renderWithProviders(
    <GameIdProvider value={1}>
      <PendingTargetProvider value={picker}>
        <OffBoardTargetStrip pick={PICK} groups={GROUPS} onClose={onClose} />
      </PendingTargetProvider>
    </GameIdProvider>,
    { preloadedState, previewStore },
  );
  return { ...view, picker, previewStore, onClose };
}

describe('OffBoardTargetStrip', () => {
  it('renders group headers, card tiles, unknown badge, and calls pick on click', () => {
    const { picker, previewStore, onClose } = renderStrip();

    expect(screen.getByTestId('offboard-target-strip')).toBeInTheDocument();
    expect(screen.getByTestId(`offboard-group-1-${ZoneName.GRAVE}`)).toHaveTextContent('OffBoardTargetStrip.yourGraveyard');
    expect(screen.getByTestId(`offboard-group-2-${ZoneName.EXILE}`)).toHaveTextContent('OffBoardTargetStrip.playerExile');

    const knownBtn = screen.getByTestId(`offboard-target-card-${makeCardKey(1, ZoneName.GRAVE, 10)}`);
    expect(knownBtn).not.toHaveAttribute('data-unknown-target');
    expect(knownBtn).toHaveAttribute('aria-pressed', 'false');
    expect(knownBtn).toHaveAttribute('data-card-id', '10');
    expect(knownBtn).toHaveAttribute('data-card-owner', '1');
    expect(knownBtn).toHaveAttribute('data-card-zone', ZoneName.GRAVE);

    const unknownBtn = screen.getByTestId(`offboard-target-card-${makeCardKey(1, ZoneName.GRAVE, 11)}`);
    expect(unknownBtn).toHaveAttribute('data-unknown-target', 'true');
    expect(unknownBtn).toHaveClass('border-dashed');
    expect(screen.getByTestId('offboard-target-unknown-badge')).toBeInTheDocument();

    fireEvent.mouseEnter(knownBtn);
    expect(previewStore.getPreviewCard()).toMatchObject({ name: 'Snapcaster Mage' });
    fireEvent.mouseLeave(knownBtn);
    expect(previewStore.getHoverZoom()).toBeNull();

    fireEvent.click(knownBtn);
    expect(picker.pick).toHaveBeenCalledWith({
      kind: 'card',
      playerId: 1,
      zone: ZoneName.GRAVE,
      cardId: 10,
    });

    fireEvent.click(screen.getByTestId('offboard-target-strip-close'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('marks cards with an existing outgoing arrow from pending.source as selected', () => {
    renderStrip({ withArrowTo: { playerId: 2, zone: ZoneName.EXILE, cardId: 20 } });

    const selectedBtn = screen.getByTestId(`offboard-target-card-${makeCardKey(2, ZoneName.EXILE, 20)}`);
    expect(selectedBtn).toHaveAttribute('data-selected-target', 'true');
    expect(selectedBtn).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('offboard-target-selected-badge')).toBeInTheDocument();

    const unselectedBtn = screen.getByTestId(`offboard-target-card-${makeCardKey(1, ZoneName.GRAVE, 10)}`);
    expect(unselectedBtn).not.toHaveAttribute('data-selected-target');
    expect(unselectedBtn).toHaveAttribute('aria-pressed', 'false');
  });
});
