import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { resolveFetchlandSpec, resolveLandRampSpellSpec } from '../SeatCard/landSearchRules';
import type { SeatCardMeta } from './useSeatCardMetadata';
import LandSearchBanner from './LandSearchBanner';

describe('LandSearchBanner', () => {
  const meta = new Map<string, SeatCardMeta>([
    ['Forest', { typeLine: 'Basic Land — Forest' }],
    ['Plains', { typeLine: 'Basic Land — Plains' }],
    ['Indatha Triome', { typeLine: 'Land — Plains Swamp Forest', cipt: true }],
    ['Sol Ring', { typeLine: 'Artifact' }],
  ]);

  const baseHandlers = {
    onCrackFetchland: vi.fn(),
    onStartRamp: vi.fn(),
    onConfirmSearch: vi.fn(),
    onFailToFind: vi.fn(),
    onDismiss: vi.fn(),
  };

  it('filters library cards for a fetchland and confirms on single click', () => {
    const onConfirmSearch = vi.fn();
    const spec = resolveFetchlandSpec('Flooded Strand', {
      typeLine: 'Land',
      text: '{T}, Pay 1 life, Sacrifice this land: Search your library for a Plains or Island card, '
        + 'put it onto the battlefield, then shuffle.',
    })!;
    render(
      <LandSearchBanner
        {...baseHandlers}
        onConfirmSearch={onConfirmSearch}
        prompt={{ kind: 'search_library', spec }}
        ownCards={[]}
        revealedLibraryCards={[
          { id: '0', name: 'Sol Ring', scryfallId: '' },
          { id: '1', name: 'Forest', scryfallId: '' },
          { id: '2', name: 'Plains', scryfallId: '' },
          { id: '3', name: 'Indatha Triome', scryfallId: '' },
        ]}
        cardMetaByName={meta}
      />,
    );

    expect(screen.queryByRole('button', { name: 'Sol Ring' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Forest' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Plains' }));
    expect(onConfirmSearch).toHaveBeenCalledWith(spec, ['2'], [], undefined);
  });

  it('supports split Battlefield + Hand selection for Cultivate', () => {
    const onConfirmSearch = vi.fn();
    const spec = resolveLandRampSpellSpec('Cultivate', {
      typeLine: 'Sorcery',
      text: 'Search your library for up to two basic land cards, reveal those cards, '
        + 'put one onto the battlefield tapped and the other into your hand, then shuffle.',
    })!;
    render(
      <LandSearchBanner
        {...baseHandlers}
        onConfirmSearch={onConfirmSearch}
        prompt={{ kind: 'search_library', spec, stackCardId: '80' }}
        ownCards={[]}
        revealedLibraryCards={[
          { id: '1', name: 'Forest', scryfallId: '' },
          { id: '2', name: 'Plains', scryfallId: '' },
          { id: '3', name: 'Indatha Triome', scryfallId: '' },
        ]}
        cardMetaByName={meta}
      />,
    );

    // Indatha Triome is nonbasic -> excluded from Cultivate
    expect(screen.queryByRole('button', { name: /Indatha Triome/ })).toBeNull();

    // Pick Forest for battlefield, Plains for hand
    const forestButtons = screen.getAllByRole('button', { name: 'Forest' });
    fireEvent.click(forestButtons[0]);
    const plainsButtons = screen.getAllByRole('button', { name: 'Plains' });
    fireEvent.click(plainsButtons[plainsButtons.length - 1]);
    fireEvent.click(screen.getByRole('button', { name: 'LandSearchBanner.confirmSplit' }));

    expect(onConfirmSearch).toHaveBeenCalledWith(spec, ['1'], ['2'], '80');
  });

  it('supports optional battlefield-tapped vs hand destination choice for catch-up land search', () => {
    const onConfirmSearch = vi.fn();
    const spec = {
      sourceName: 'Scholar of New Horizons',
      subtypes: ['Plains'],
      basicOnly: false,
      toBattlefield: 1,
      toHand: 1,
      entersTapped: true,
      chooseDestination: true,
      lifeCost: 0,
      isFetchland: false,
    };
    render(
      <LandSearchBanner
        {...baseHandlers}
        onConfirmSearch={onConfirmSearch}
        prompt={{ kind: 'search_library', spec }}
        ownCards={[]}
        revealedLibraryCards={[
          { id: '1', name: 'Forest', scryfallId: '' },
          { id: '2', name: 'Plains', scryfallId: '' },
          { id: '3', name: 'Indatha Triome', scryfallId: '' },
        ]}
        cardMetaByName={meta}
      />,
    );

    expect(screen.queryByRole('button', { name: /Forest/ })).toBeNull();

    // Default destination is battlefield (tapped)
    fireEvent.click(screen.getByRole('button', { name: 'Plains LandSearchBanner.entersTappedTag' }));
    expect(onConfirmSearch).toHaveBeenCalledWith(spec, ['2'], [], undefined);

    // Switching to hand removes the tapped tag and routes the Plains to hand
    onConfirmSearch.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'LandSearchBanner.destHand' }));
    fireEvent.click(screen.getByRole('button', { name: 'Indatha Triome' }));
    expect(onConfirmSearch).toHaveBeenCalledWith(spec, [], ['3'], undefined);
  });
});
