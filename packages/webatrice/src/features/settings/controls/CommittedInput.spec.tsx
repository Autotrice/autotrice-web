import { fireEvent, render, screen } from '@testing-library/react';

import CommittedInput from './CommittedInput';

describe('CommittedInput', () => {
  it('drops an uncommitted draft when the value is updated from outside', () => {
    const onCommit = vi.fn();
    const { rerender } = render(<CommittedInput value="a" onCommit={onCommit} />);
    const input = screen.getByRole('textbox');

    fireEvent.input(input, { target: { value: 'ab' } });
    expect(input).toHaveValue('ab');

    rerender(<CommittedInput value="z" onCommit={onCommit} />);

    expect(input).toHaveValue('z');
    expect(onCommit).not.toHaveBeenCalled();
  });

  it('commits on the native change event', () => {
    const onCommit = vi.fn();
    render(<CommittedInput value="a" onCommit={onCommit} />);
    const input = screen.getByRole('textbox');

    fireEvent.input(input, { target: { value: 'ab' } });
    fireEvent.change(input);

    expect(onCommit).toHaveBeenCalledWith('ab');
  });
});
