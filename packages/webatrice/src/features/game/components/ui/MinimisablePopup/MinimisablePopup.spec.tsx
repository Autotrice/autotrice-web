import { act, fireEvent, render, screen } from '@testing-library/react';

import { MinimisedChip, usePopupMinimise, ViewBoardButton } from './MinimisablePopup';

function Harness({ resetKey, layer, label = 'Popup', enabled }: {
  resetKey: string;
  layer?: number;
  label?: string;
  enabled?: boolean;
}) {
  const popup = usePopupMinimise(resetKey, { layer, enabled });
  return (
    <>
      <div role="dialog" aria-label={label} tabIndex={-1} ref={popup.panelRef} hidden={popup.minimised}>
        <ViewBoardButton onClick={popup.minimise} />
      </div>
      {popup.minimised && <MinimisedChip title={label} onRestore={popup.restore} />}
    </>
  );
}

describe('usePopupMinimise', () => {
  it('minimises, restores from the chip and returns focus to the pop-up', () => {
    render(<Harness resetKey="a" />);
    fireEvent.click(screen.getByRole('button', { name: /viewBoard/ }));
    expect(screen.getByTestId('popup-minimised-chip')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('popup-minimised-chip'));
    expect(screen.queryByTestId('popup-minimised-chip')).toBeNull();
    expect(screen.getByRole('dialog')).toHaveFocus();
  });

  it('moves focus to the chip when the pop-up that held focus is minimised', () => {
    render(<Harness resetKey="a" />);
    const viewBoard = screen.getByRole('button', { name: /viewBoard/ });
    viewBoard.focus();
    fireEvent.click(viewBoard);
    expect(screen.getByTestId('popup-minimised-chip')).toHaveFocus();
  });

  it('leaves focus alone when the pop-up did not hold it', () => {
    render(<Harness resetKey="a" />);
    const outside = document.createElement('input');
    document.body.appendChild(outside);
    fireEvent.click(screen.getByRole('button', { name: /viewBoard/ }));
    outside.focus();
    expect(screen.getByTestId('popup-minimised-chip')).not.toHaveFocus();
    expect(outside).toHaveFocus();
    outside.remove();
  });

  it('opens again after the pop-up had nothing to show (disabled)', () => {
    const { rerender } = render(<Harness resetKey="a" />);
    fireEvent.click(screen.getByRole('button', { name: /viewBoard/ }));
    expect(screen.getByTestId('popup-minimised-chip')).toBeInTheDocument();
    rerender(<Harness resetKey="a" enabled={false} />);
    rerender(<Harness resetKey="a" />);
    expect(screen.queryByTestId('popup-minimised-chip')).toBeNull();
  });

  it('toggles with Escape', () => {
    render(<Harness resetKey="a" />);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.getByTestId('popup-minimised-chip')).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('popup-minimised-chip')).toBeNull();
  });

  it('opens again when the content key changes', () => {
    const { rerender } = render(<Harness resetKey="a" />);
    act(() => {
      fireEvent.keyDown(window, { key: 'Escape' });
    });
    expect(screen.getByTestId('popup-minimised-chip')).toBeInTheDocument();
    rerender(<Harness resetKey="b" />);
    expect(screen.queryByTestId('popup-minimised-chip')).toBeNull();
  });
});

describe('usePopupMinimise stacking', () => {
  const both = (
    <>
      <Harness resetKey="dig" layer={1} label="Dig" />
      <Harness resetKey="prompt" layer={2} label="Prompt" />
    </>
  );

  it('renders the lower pop-up as its chip while a higher one is open, and keeps the higher one visible', () => {
    render(both);
    expect(screen.getByRole('dialog', { name: 'Prompt' })).toBeVisible();
    expect(screen.getByLabelText('Dig')).not.toBeVisible();
    expect(screen.getAllByTestId('popup-minimised-chip')).toHaveLength(1);
  });

  it('lets the user raise the covered pop-up from its chip, and shows it again when the higher one is gone', () => {
    const { rerender } = render(both);
    fireEvent.click(screen.getByTestId('popup-minimised-chip'));
    expect(screen.getByRole('dialog', { name: 'Dig' })).toBeVisible();
    expect(screen.queryByTestId('popup-minimised-chip')).toBeNull();
    rerender(<Harness resetKey="dig" layer={1} label="Dig" />);
    expect(screen.getByRole('dialog', { name: 'Dig' })).toBeVisible();
  });

  it('shows the covered pop-up when the higher one is minimised by the user', () => {
    render(both);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.getByRole('dialog', { name: 'Dig' })).toBeVisible();
    expect(screen.getByLabelText('Prompt')).not.toBeVisible();
  });

  it('puts the chips of two minimised pop-ups side by side in one host', () => {
    render(both);
    fireEvent.keyDown(window, { key: 'Escape' });
    fireEvent.keyDown(window, { key: 'Escape' });
    const chips = screen.getAllByTestId('popup-minimised-chip');
    expect(chips).toHaveLength(2);
    expect(chips[0].parentElement).toBe(chips[1].parentElement);
    expect(chips[0].parentElement).toHaveClass('flex', 'gap-2');
  });

  it('Escape minimises the front-most pop-up first, including a raised one', () => {
    render(both);
    fireEvent.click(screen.getByTestId('popup-minimised-chip'));
    // Dig was restored over the prompt: it is the front one.
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.getByLabelText('Dig')).not.toBeVisible();
    expect(screen.getByRole('dialog', { name: 'Prompt' })).toBeVisible();
  });
});

describe('usePopupMinimise enabled and Escape order', () => {
  it('a disabled pop-up holds no layer, so it does not hide a lower one, and takes no Escape', () => {
    render(
      <>
        <Harness resetKey="dig" layer={1} label="Dig" />
        <Harness resetKey="empty" layer={2} label="Empty" enabled={false} />
      </>,
    );
    expect(screen.getByRole('dialog', { name: 'Dig' })).toBeVisible();
    expect(screen.queryByTestId('popup-minimised-chip')).toBeNull();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.getByTestId('popup-minimised-chip')).toHaveTextContent('Dig');
  });

  it('Escape restores the chip of the highest layer first', () => {
    render(
      <>
        <Harness resetKey="dig" layer={1} label="Dig" />
        <Harness resetKey="prompt" layer={2} label="Prompt" />
      </>,
    );
    fireEvent.keyDown(window, { key: 'Escape' }); // prompt minimises
    fireEvent.keyDown(window, { key: 'Escape' }); // dig, now in front, minimises
    expect(screen.getAllByTestId('popup-minimised-chip')).toHaveLength(2);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.getAllByTestId('popup-minimised-chip')).toHaveLength(1);
    expect(screen.getByTestId('popup-minimised-chip')).toHaveTextContent('Dig');
    expect(screen.getByRole('dialog', { name: 'Prompt' })).toBeVisible();
  });
});

describe('usePopupMinimise focus', () => {
  it('moves focus into the pop-up when it opens', () => {
    render(<Harness resetKey="a" />);
    expect(screen.getByRole('dialog')).toHaveFocus();
  });

  it('leaves focus in a text input the player is typing in', () => {
    const input = document.createElement('input');
    document.body.appendChild(input);
    input.focus();
    render(<Harness resetKey="a" />);
    expect(input).toHaveFocus();
    input.remove();
  });

  it('leaves focus in a contenteditable', () => {
    const editable = document.createElement('div');
    editable.setAttribute('contenteditable', 'true');
    editable.tabIndex = 0;
    document.body.appendChild(editable);
    editable.focus();
    render(<Harness resetKey="a" />);
    expect(editable).toHaveFocus();
    editable.remove();
  });
});
