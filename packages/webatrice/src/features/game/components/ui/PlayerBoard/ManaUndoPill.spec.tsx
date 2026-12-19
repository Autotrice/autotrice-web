import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { catalogT } from '../../../__test-utils__/catalogT';
import playerBoard from './PlayerBoard.i18n.json';
import ManaUndoPill from './ManaUndoPill';

const t = catalogT(playerBoard);

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t }) }));

describe('ManaUndoPill', () => {
  it('shows the card whose mana can be undone and calls onUndo once', () => {
    const onUndo = vi.fn();
    render(<ManaUndoPill cardName="Forest" onUndo={onUndo} />);

    const pill = screen.getByTestId('undo-mana');
    expect(pill).toHaveTextContent('Undo mana from Forest');
    expect(pill).toHaveAccessibleName('Undo mana from Forest');
    expect(pill).toHaveAttribute('title', 'Undo mana from Forest');

    fireEvent.click(pill);
    expect(onUndo).toHaveBeenCalledTimes(1);
  });

  it('renders no button text when the card name is empty', () => {
    render(<ManaUndoPill cardName="" onUndo={vi.fn()} />);
    expect(screen.getByTestId('undo-mana').textContent).toBe('');
  });

  it('pairs every transition/animation token with board-motion', () => {
    const { container } = render(<ManaUndoPill cardName="Forest" onUndo={vi.fn()} />);
    const motionToken = /(?:^|:)!?(?:transition(?:-\S+)?|animate-\S+|duration-\S+)!?$/;
    const motionTokens: string[] = [];
    const unpaired: string[] = [];

    for (const element of [container, ...Array.from(container.querySelectorAll('*'))]) {
      const classes = (element.getAttribute('class') ?? '').split(/\s+/).filter(Boolean);
      const motion = classes.filter((token) => motionToken.test(token));
      motionTokens.push(...motion);
      if (motion.length > 0 && !classes.includes('board-motion')) {
        unpaired.push(...motion.map((token) => `${element.tagName.toLowerCase()}: ${token}`));
      }
    }

    expect(motionTokens.length).toBeGreaterThan(0);
    expect(unpaired).toEqual([]);
  });
});
