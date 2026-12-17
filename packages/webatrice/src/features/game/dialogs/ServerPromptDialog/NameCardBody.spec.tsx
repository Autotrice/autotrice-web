import { act, fireEvent, screen, waitFor } from '@testing-library/react';

import { renderWithProviders } from '../../../../__test-utils__';
import { findCardName, suggestCardNames } from '../../../../services/cards/catalog';
import NameCardBody, { NAME_SUGGESTION_DEBOUNCE_MS } from './NameCardBody';

vi.mock('../../../../services/cards/catalog', () => ({
  findCardName: vi.fn(),
  suggestCardNames: vi.fn(),
}));

const type = (value: string) =>
  fireEvent.change(screen.getByTestId('server-prompt-name-input'), { target: { value } });

describe('NameCardBody', () => {
  beforeEach(() => {
    vi.mocked(suggestCardNames).mockResolvedValue([]);
    vi.mocked(findCardName).mockResolvedValue({ status: 'unknown' });
  });

  it('keeps Confirm disabled until a name is typed', () => {
    renderWithProviders(<NameCardBody onAnswer={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Confirm' })).toBeDisabled();
    type('  ');
    expect(screen.getByRole('button', { name: 'Confirm' })).toBeDisabled();
    type('Sol Ring');
    expect(screen.getByRole('button', { name: 'Confirm' })).toBeEnabled();
  });

  it('offers suggestions from the card database after a short pause', async () => {
    vi.useFakeTimers();
    try {
      vi.mocked(suggestCardNames).mockResolvedValue(['Sol Ring', 'Sol Talisman']);
      const { container } = renderWithProviders(<NameCardBody onAnswer={vi.fn()} />);
      type('sol');
      await act(async () => {
        await vi.advanceTimersByTimeAsync(NAME_SUGGESTION_DEBOUNCE_MS + 10);
      });
      expect(suggestCardNames).toHaveBeenLastCalledWith('sol');
      expect([...container.querySelectorAll('datalist option')].map((o) => o.getAttribute('value')))
        .toEqual(['Sol Ring', 'Sol Talisman']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('sends the card database spelling of the name', async () => {
    vi.mocked(findCardName).mockResolvedValue({ status: 'found', name: 'Sol Ring' });
    const onAnswer = vi.fn();
    renderWithProviders(<NameCardBody onAnswer={onAnswer} />);
    type('sol ring');
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(onAnswer).toHaveBeenCalledWith('Sol Ring', expect.any(Object)));
  });

  it('submits on Enter', async () => {
    vi.mocked(findCardName).mockResolvedValue({ status: 'found', name: 'Sol Ring' });
    const onAnswer = vi.fn();
    renderWithProviders(<NameCardBody onAnswer={onAnswer} />);
    type('Sol Ring');
    fireEvent.keyDown(screen.getByTestId('server-prompt-name-input'), { key: 'Enter' });
    await waitFor(() => expect(onAnswer).toHaveBeenCalledTimes(1));
  });

  it('refuses a name that is not a card without asking the server', async () => {
    vi.mocked(findCardName).mockResolvedValue({ status: 'missing' });
    const onAnswer = vi.fn();
    renderWithProviders(<NameCardBody onAnswer={onAnswer} />);
    type('Nobody Home');
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(await screen.findByTestId('server-prompt-name-error')).toHaveTextContent('No card is called that');
    expect(onAnswer).not.toHaveBeenCalled();
    type('Sol');
    expect(screen.queryByTestId('server-prompt-name-error')).not.toBeInTheDocument();
  });

  it('defers to the server when there is no local card data', async () => {
    const onAnswer = vi.fn();
    renderWithProviders(<NameCardBody onAnswer={onAnswer} />);
    type('Whatever');
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(onAnswer).toHaveBeenCalledWith('Whatever', expect.any(Object)));
  });

  it('shows the server refusal and lets the player try again', async () => {
    const onAnswer = vi.fn();
    renderWithProviders(<NameCardBody onAnswer={onAnswer} />);
    type('Test Forest');
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(onAnswer).toHaveBeenCalledTimes(1));
    act(() => onAnswer.mock.calls[0][1].onRefused(5));
    expect(screen.getByTestId('server-prompt-name-error')).toHaveTextContent('The server did not accept that name');
    expect(screen.getByRole('button', { name: 'Confirm' })).toBeEnabled();
  });
});
