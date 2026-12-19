import { StrictMode } from 'react';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { renderWithProviders } from '../../__test-utils__';

import NewSetsPrompt from './NewSetsPrompt';

const TITLE = 'CardDatabaseOverview.newSets.title';
const ACTIONS = [
  'CardDatabaseOverview.newSets.yes',
  'CardDatabaseOverview.newSets.yesAlways',
  'CardDatabaseOverview.newSets.no',
  'CardDatabaseOverview.newSets.view',
];

function setup() {
  const onAnswer = vi.fn();
  const view = (codes: string[]) => <StrictMode>
    <button>Import cards</button>
    <NewSetsPrompt codes={codes} onAnswer={onAnswer} />
  </StrictMode>;
  const result = renderWithProviders(view([]));
  const opener = screen.getByRole('button', { name: 'Import cards' });
  opener.focus();
  return { ...result, onAnswer, opener, view };
}

it.each(['hide', 'unmount'])('focuses the prompt title when shown and restores its opener on %s', (close) => {
  const { rerender, opener, view } = setup();
  rerender(view(['ABC']));
  expect(screen.getByText(TITLE)).toHaveFocus();
  expect(screen.getByRole('button', { name: ACTIONS[0] })).not.toHaveFocus();
  if (close === 'hide') {
    rerender(view([]));
  } else {
    rerender(<StrictMode><button>Import cards</button></StrictMode>);
  }
  expect(opener).toHaveFocus();
});

it('tabs from the title through the four answers in order', async () => {
  const user = userEvent.setup();
  const { rerender, view } = setup();
  rerender(view(['NEO']));
  for (const action of ACTIONS) {
    await user.tab();
    expect(screen.getByRole('button', { name: action })).toHaveFocus();
  }
});

it('answers keep-disabled once when No is clicked', async () => {
  const user = userEvent.setup();
  const { rerender, onAnswer, view } = setup();
  rerender(view(['NEO']));
  await user.click(screen.getByRole('button', { name: 'CardDatabaseOverview.newSets.no' }));
  expect(onAnswer).toHaveBeenCalledTimes(1);
  expect(onAnswer).toHaveBeenCalledWith('keep-disabled');
});

it('names the alert with the title and describes it with the text', () => {
  const { rerender, view } = setup();
  rerender(view(['NEO', 'DMU']));
  const alert = screen.getByRole('alertdialog');
  expect(alert).toHaveAccessibleName(TITLE);
  expect(alert).toHaveAccessibleDescription('CardDatabaseOverview.newSets.text');
  expect(screen.getByText(TITLE)).toBeInTheDocument();
});

it('renders nothing for an empty code list', () => {
  renderWithProviders(<NewSetsPrompt codes={[]} onAnswer={vi.fn()} />);
  expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
});
