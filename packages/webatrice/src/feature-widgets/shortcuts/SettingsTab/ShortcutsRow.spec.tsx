import { screen } from '@testing-library/react';

import { renderWithProviders } from '../../../__test-utils__';
import { testI18n } from '../../../__test-utils__/renderWithProviders';
import { allActionIds } from '../defaults';
import ShortcutsRow from './ShortcutsRow';
import shortcutsText from './ShortcutsTab.i18n.json';

const [ACTION, OTHER] = allActionIds;

const { browserReservedWarning, browserReservedExplanation } = shortcutsText.ShortcutsTab;

beforeAll(() => {
  testI18n.addResourceBundle(
    'en-US',
    'translation',
    { ShortcutsTab: { browserReservedWarning, browserReservedExplanation } },
    true,
    true,
  );
});

describe('ShortcutsRow', () => {
  it('names Edit and Reset after the row action, so each row is distinguishable', () => {
    renderWithProviders(<ShortcutsRow actionId={ACTION} conflicts={[]} onEdit={vi.fn()} />);

    expect(screen.getByRole('button', { name: 'ShortcutsTab.editAction' })).toHaveAttribute('title', 'ShortcutsTab.edit');
    expect(screen.getByRole('button', { name: 'ShortcutsTab.resetNamedAction' })).toBeDisabled();
  });

  it('spells out a conflict instead of leaving it to the icon tooltip', () => {
    renderWithProviders(<ShortcutsRow actionId={ACTION} conflicts={[OTHER]} onEdit={vi.fn()} />);

    expect(screen.getByText('ShortcutsTab.conflictWarning')).toHaveClass('sr-only');
  });

  it('warns about a browser-reserved sequence with the key, but keeps the row editable', () => {
    renderWithProviders(
      <ShortcutsRow
        actionId={ACTION}
        conflicts={[]}
        reservedSequences={['Ctrl+KeyW']}
        onEdit={vi.fn()}
      />,
    );

    expect(screen.getByText(browserReservedWarning.replace('{keys}', 'Ctrl+W'))).toBeInTheDocument();
    expect(screen.getByText(browserReservedExplanation)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'ShortcutsTab.editAction' })).toBeEnabled();
  });

  it('renders no browser-reserved warning for an empty list', () => {
    renderWithProviders(
      <ShortcutsRow actionId={ACTION} conflicts={[]} reservedSequences={[]} onEdit={vi.fn()} />,
    );

    expect(screen.queryByText(browserReservedExplanation)).not.toBeInTheDocument();
  });
});
