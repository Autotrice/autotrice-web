import { fireEvent, render, screen } from '@testing-library/react';

import { usePopover } from './usePopover';

function Harness() {
  const { open, toggle, triggerRef, popoverRef } = usePopover();
  return (
    <div>
      <button ref={triggerRef} type="button" onClick={toggle}>trigger</button>
      {open && (
        <div ref={popoverRef}>
          <button type="button" disabled>disabled</button>
          <button type="button">first</button>
          <div role="menu" aria-label="menu">
            <button type="button">menu item</button>
          </div>
          <button type="button">second</button>
        </div>
      )}
    </div>
  );
}

describe('usePopover', () => {
  it('opens and closes on toggle, focusing the first enabled button', () => {
    render(<Harness />);
    const trigger = screen.getByRole('button', { name: 'trigger' });

    fireEvent.click(trigger);
    expect(screen.getByRole('button', { name: 'first' })).toHaveFocus();

    fireEvent.click(trigger);
    expect(screen.queryByRole('button', { name: 'first' })).not.toBeInTheDocument();
  });

  it('closes on Escape and restores focus to the trigger', () => {
    render(<Harness />);
    const trigger = screen.getByRole('button', { name: 'trigger' });
    fireEvent.click(trigger);

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(screen.queryByRole('button', { name: 'first' })).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it('ignores Escape coming from inside a menu', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'trigger' }));

    fireEvent.keyDown(screen.getByRole('menu', { name: 'menu' }), { key: 'Escape' });

    expect(screen.getByRole('button', { name: 'first' })).toBeInTheDocument();
  });

  it('closes on an outside pointer but not on one inside the popover or on the trigger', () => {
    render(<Harness />);
    const trigger = screen.getByRole('button', { name: 'trigger' });
    fireEvent.click(trigger);

    fireEvent.pointerDown(screen.getByRole('button', { name: 'second' }));
    expect(screen.getByRole('button', { name: 'first' })).toBeInTheDocument();

    fireEvent.pointerDown(trigger);
    expect(screen.getByRole('button', { name: 'first' })).toBeInTheDocument();

    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole('button', { name: 'first' })).not.toBeInTheDocument();
  });
});
