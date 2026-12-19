import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { SeatCardMeta } from './useSeatCardMetadata';
import EnchantressPayoffBanner from './EnchantressPayoffBanner';

describe('EnchantressPayoffBanner', () => {
  it('renders Utopia Sprawl Forest & color picker and submits chosen Forest and color', () => {
    const onConfirmUtopiaSprawl = vi.fn();
    const landMeta = new Map<string, SeatCardMeta>([
      ['Forest', { typeLine: 'Basic Land — Forest' }],
      ['Temple Garden', { typeLine: 'Land — Forest Plains' }],
    ]);
    render(
      <EnchantressPayoffBanner
        onDismiss={vi.fn()}
        onConfirmUtopiaSprawl={onConfirmUtopiaSprawl}
        prompt={{ kind: 'utopia_sprawl_setup', sourceCardId: '11' }}
        ownCards={[
          { id: '10', name: 'Forest', scryfallId: '', slot: { row: 0, col: 0 }, subSlot: 0, tapped: false },
          { id: '12', name: 'Temple Garden', scryfallId: '', slot: { row: 0, col: 1 }, subSlot: 0, tapped: false },
          { id: '11', name: 'Utopia Sprawl', scryfallId: '', slot: { row: 1, col: 0 }, subSlot: 0, tapped: false },
        ]}
        cardMetaByName={landMeta}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Temple Garden/ }));
    fireEvent.click(screen.getByRole('button', { name: 'PlayerInfoPanel.mana.U' }));
    expect(onConfirmUtopiaSprawl).toHaveBeenCalledWith('11', '12', 'U');
  });
});
