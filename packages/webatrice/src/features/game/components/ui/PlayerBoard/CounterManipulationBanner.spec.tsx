import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { LORE_COUNTER_ID } from '../SeatCard/sagaRules';
import type { BattlefieldCardViewModel } from './playerBoard.types';
import CounterManipulationBanner from './CounterManipulationBanner';

function makeCard(id: string, name: string, lore = 0): BattlefieldCardViewModel {
  return {
    id,
    name,
    scryfallId: '',
    ownerPlayerId: 1,
    slot: { row: 1, col: 0 },
    subSlot: 0,
    tapped: false,
    counters: lore > 0 ? [{ id: LORE_COUNTER_ID, value: lore }] : [],
  };
}

describe('CounterManipulationBanner', () => {
  const baseHandlers = {
    onPickScholarSearch: vi.fn(),
    onConfirmProliferate: vi.fn(),
    onConfirmRipplesPhaseOut: vi.fn(),
    onDismiss: vi.fn(),
  };

  it('supports Select all and confirming Proliferate', () => {
    const onConfirmProliferate = vi.fn();
    render(
      <CounterManipulationBanner
        {...baseHandlers}
        onConfirmProliferate={onConfirmProliferate}
        prompt={{ kind: 'proliferate', stackCardId: '51', sourceName: 'Ripples of Potential' }}
        ownCards={[makeCard('10', 'The Eldest Reborn', 2), makeCard('11', 'The Bath Song', 1)]}
        cardMetaByName={new Map()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'CounterBanner.selectAll' }));
    fireEvent.click(screen.getByRole('button', { name: 'CounterBanner.confirmProliferate' }));
    expect(onConfirmProliferate).toHaveBeenCalledWith('51', 'Ripples of Potential', ['10', '11']);
  });

  it('displays server canonical named counters cleanly on Scholar of New Horizons prompt', () => {
    const onPickScholarSearch = vi.fn();
    const scholar: BattlefieldCardViewModel = {
      ...makeCard('6', 'Scholar of New Horizons'),
      counters: [{ id: 100, value: 1, counterType: '+1/+1' }],
    };
    render(
      <CounterManipulationBanner
        {...baseHandlers}
        onPickScholarSearch={onPickScholarSearch}
        prompt={{ kind: 'scholar_search', sourceCardId: '6' }}
        ownCards={[scholar]}
        cardMetaByName={new Map()}
      />,
    );

    const chip = screen.getByRole('button', { name: 'Scholar of New Horizons (+1/+1 ×1)' });
    fireEvent.click(chip);
    expect(onPickScholarSearch).toHaveBeenCalledWith('6', '6', 100);
  });
});
