import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import ManaUndoPill from './ManaUndoPill';

describe('ManaUndoPill', () => {
  it('shows the card whose mana can be undone and calls onUndo once', () => {
    const onUndo = vi.fn();
    render(<ManaUndoPill cardName="Forest" onUndo={onUndo} />);

    const pill = screen.getByTestId('undo-mana');
    expect(pill).toHaveTextContent('PlayerBoard.undoMana');
    expect(pill).toHaveAccessibleName('PlayerBoard.undoMana');
    expect(pill).toHaveAttribute('title', 'PlayerBoard.undoMana');

    fireEvent.click(pill);
    expect(onUndo).toHaveBeenCalledTimes(1);
  });

  it('renders no button text when the card name is empty', () => {
    render(<ManaUndoPill cardName="" onUndo={vi.fn()} />);
    expect(screen.getByTestId('undo-mana').textContent).toBe('');
  });

  it('pairs every transition class with board-motion', () => {
    render(<ManaUndoPill cardName="Forest" onUndo={vi.fn()} />);
    const classes = screen.getByTestId('undo-mana').className.split(/\s+/);
    const motion = classes.filter((token) =>
      /(?:^|:)!?(?:transition(?:-\S+)?|animate-\S+|duration-\S+)!?$/.test(token));

    expect(motion.length).toBeGreaterThan(0);
    expect(classes).toContain('board-motion');
  });
});
