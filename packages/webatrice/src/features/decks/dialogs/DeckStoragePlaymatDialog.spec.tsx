import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import { games } from '@cockatrice/datatrice';
import { writeDeckPlaymat } from '@app/services';

import type { FlatDeck } from '../deckTree';
import { useDeckStorageDetails } from '../hooks/useDeckStorageDetails';
import { DeckStoragePlaymatDialog } from './DeckStoragePlaymatDialog';

vi.mock('../hooks/useDeckStorageDetails', () => ({ useDeckStorageDetails: vi.fn() }));
vi.mock('../hooks/useQuickAddSuggestions', () => ({ useQuickAddSuggestions: () => ({ suggestions: [] }) }));

const deck: FlatDeck = { id: 7, name: 'Deck', path: '', creationTime: 0, visibility: 'private', colorIdentity: 'UB' };
const playmat: games.Playmat = {
  cardName: 'Island', cardProviderId: 'printing-id', params: { ...games.DEFAULT_PLAYMAT_PARAMS, zoom: 1.5 },
};
const save = vi.fn();
const activate = vi.fn();
type Details = ReturnType<typeof useDeckStorageDetails>;
const details = (patch: Partial<Details> = {}): Details => ({
  deck: {
    name: 'Deck', format: 'modern', meta: { v: 1, updatedAt: '' }, cards: [],
    playmatXml: writeDeckPlaymat(playmat),
  },
  disabled: false, editorHasChanges: false, error: null, saving: false, save, activate,
  failedEdit: null, discardFailed: undefined, ...patch,
});

beforeEach(() => {
  save.mockResolvedValue(true);
  vi.mocked(useDeckStorageDetails).mockReturnValue(details());
});

function renderDialog() {
  const onSaved = vi.fn();
  const onClose = vi.fn();
  const view = render(<DeckStoragePlaymatDialog deck={deck} xml="xml" onSaved={onSaved} onClose={onClose} />);
  const rerender = () => view.rerender(
    <DeckStoragePlaymatDialog deck={deck} xml="xml" onSaved={onSaved} onClose={onClose} />,
  );
  return { onSaved, onClose, rerender };
}

it('loads the stored deck once and shows its playmat', () => {
  renderDialog();
  expect(activate).toHaveBeenCalledOnce();
  expect(useDeckStorageDetails).toHaveBeenCalledWith(7, 'xml', expect.any(Function), 'UB');
  expect(screen.getByRole('combobox', { name: 'DeckPlaymat.card' })).toHaveValue('Island');
});

it('shows a loading status until the stored deck is ready', () => {
  vi.mocked(useDeckStorageDetails).mockReturnValue(details({ deck: null }));
  renderDialog();
  expect(screen.getByRole('status')).toHaveTextContent('DeckStorageEditDialog.loading');
});

it('saves the playmat through storage and closes on success', async () => {
  const { onClose } = renderDialog();
  fireEvent.click(screen.getByRole('button', { name: 'DeckPlaymat.ok' }));
  await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  expect(save).toHaveBeenCalledWith({ playmat });
});

it('stays open with the error when the storage save fails', async () => {
  save.mockResolvedValue(false);
  const { onClose, rerender } = renderDialog();
  fireEvent.click(screen.getByRole('button', { name: 'DeckPlaymat.ok' }));
  await waitFor(() => expect(save).toHaveBeenCalled());
  vi.mocked(useDeckStorageDetails).mockReturnValue(details({ error: 'DeckStorageEditDialog.saveFailed' }));
  rerender();
  expect(onClose).not.toHaveBeenCalled();
  expect(screen.getByRole('alert')).toHaveTextContent('DeckStorageEditDialog.saveFailed');
});
