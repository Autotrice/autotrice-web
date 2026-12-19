import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { SeatCardMeta } from './useSeatCardMetadata';
import EnchantressPayoffBanner from './EnchantressPayoffBanner';

describe('EnchantressPayoffBanner', () => {
  const meta = new Map<string, SeatCardMeta>([
    ['Sol Ring', { typeLine: 'Artifact', cmc: 1 }],
    ['The Eldest Reborn', { typeLine: 'Enchantment — Saga', cmc: 5 }],
    ['The Bath Song', { typeLine: 'Enchantment — Saga', cmc: 4 }],
  ]);

  const baseHandlers = {
    onResolveNarciFinalChapter: vi.fn(),
    onResolveNarciSacrifice: vi.fn(),
    onStartEivorMill: vi.fn(),
    onConfirmEivorPick: vi.fn(),
    onDismiss: vi.fn(),
  };

  it('resolves Narci\'s final chapter drain', () => {
    const onResolveNarciFinalChapter = vi.fn();
    const prompt = { kind: 'narci_final_chapter', sagaName: 'The Eldest Reborn', sagaManaValue: 5 } as const;
    render(
      <EnchantressPayoffBanner
        {...baseHandlers}
        onResolveNarciFinalChapter={onResolveNarciFinalChapter}
        prompt={prompt}
        graveyardCards={[]}
        cardMetaByName={meta}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'EnchantressBanner.finalNarci' }));
    expect(onResolveNarciFinalChapter).toHaveBeenCalledWith(prompt);
  });

  it('renders Utopia Sprawl Forest & color picker and submits chosen Forest and color', () => {
    const onConfirmUtopiaSprawl = vi.fn();
    const landMeta = new Map<string, SeatCardMeta>([
      ...meta,
      ['Forest', { typeLine: 'Basic Land — Forest' }],
      ['Temple Garden', { typeLine: 'Land — Forest Plains' }],
    ]);
    render(
      <EnchantressPayoffBanner
        {...baseHandlers}
        onConfirmUtopiaSprawl={onConfirmUtopiaSprawl}
        prompt={{ kind: 'utopia_sprawl_setup', sourceCardId: '11' }}
        ownCards={[
          { id: '10', name: 'Forest', scryfallId: '', slot: { row: 0, col: 0 }, subSlot: 0, tapped: false },
          { id: '12', name: 'Temple Garden', scryfallId: '', slot: { row: 0, col: 1 }, subSlot: 0, tapped: false },
          { id: '11', name: 'Utopia Sprawl', scryfallId: '', slot: { row: 1, col: 0 }, subSlot: 0, tapped: false },
        ]}
        graveyardCards={[]}
        cardMetaByName={landMeta}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Temple Garden/ }));
    fireEvent.click(screen.getByRole('button', { name: 'PlayerInfoPanel.mana.U' }));
    expect(onConfirmUtopiaSprawl).toHaveBeenCalledWith('11', '12', 'U');
  });
});
