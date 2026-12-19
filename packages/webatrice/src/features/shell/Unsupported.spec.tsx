import i18next from 'i18next';
import ICU from 'i18next-icu';
import { I18nextProvider } from 'react-i18next';
import { fireEvent, screen } from '@testing-library/react';

import { renderWithProviders, disconnectedState } from '../../__test-utils__';
import messages from './Unsupported.i18n.json';
import Unsupported from './Unsupported';

const strings = messages.Unsupported;

const browserSupport = (missingRequired: string[] = [], missingOptional: string[] = []) => ({
  missingRequired,
  missingOptional,
});

async function renderUnsupported(support = browserSupport()) {
  window.Cockatrice = { browserSupport: support };

  const i18n = i18next.createInstance();
  await i18n.use(ICU).init({
    lng: 'en',
    resources: { en: { translation: messages } },
    interpolation: { escapeValue: false },
  });

  return renderWithProviders(
    <I18nextProvider i18n={i18n}><Unsupported /></I18nextProvider>,
    { preloadedState: disconnectedState },
  );
}

function spyOnReload() {
  // jsdom's window.location.reload is non-configurable, so spy on the Location
  // implementation that the web-facing wrapper delegates to.
  const implSymbol = Object.getOwnPropertySymbols(window.location)
    .find((symbol) => symbol.description === 'impl')!;
  const impl = (window.location as unknown as Record<symbol, object>)[implSymbol];
  return vi.spyOn(Object.getPrototypeOf(impl), 'reload').mockImplementation(() => {});
}

describe('Unsupported', () => {
  afterEach(() => {
    delete window.Cockatrice;
    vi.restoreAllMocks();
  });

  it('renders the unsupported-browser message', async () => {
    await renderUnsupported();

    expect(screen.getByText(strings.title)).toBeInTheDocument();
    expect(screen.getByText(strings.subtitle1)).toBeInTheDocument();
    expect(screen.getByText(strings.subtitle2)).toBeInTheDocument();
  });

  it('names every missing required feature instead of its raw id', async () => {
    await renderUnsupported(browserSupport(['webSocket', 'indexedDB']));

    expect(screen.getByText(strings.missing)).toBeInTheDocument();
    expect(screen.getByText(strings.feature.webSocket)).toBeInTheDocument();
    expect(screen.getByText(strings.feature.indexedDB)).toBeInTheDocument();
    expect(screen.queryByText('webSocket')).not.toBeInTheDocument();
    expect(screen.queryByText('indexedDB')).not.toBeInTheDocument();
  });

  it('falls back to the raw id of an unknown feature', async () => {
    await renderUnsupported(browserSupport(['futureFeature']));

    expect(screen.getByText('futureFeature')).toBeInTheDocument();
  });

  it('hides the missing list when nothing required is missing', async () => {
    await renderUnsupported();

    expect(screen.queryByText(strings.missing)).not.toBeInTheDocument();
    expect(screen.getByText(strings.title)).toBeInTheDocument();
    expect(screen.getByText(strings.subtitle1)).toBeInTheDocument();
    expect(screen.getByText(strings.subtitle2)).toBeInTheDocument();
  });

  it('lists unavailable optional features in a muted note', async () => {
    const { container } = await renderUnsupported(browserSupport([], ['worker', 'clipboard']));

    const expected = strings.optional.replace(
      '{features}',
      `${strings.feature.worker}; ${strings.feature.clipboard}`,
    );
    expect(screen.getByText(expected)).toBeInTheDocument();
    expect(container.querySelector('.Unsupported-paper__optional')).toHaveTextContent(expected);
  });

  it('drops the optional note when nothing optional is missing', async () => {
    const { container } = await renderUnsupported();

    expect(container.querySelector('.Unsupported-paper__optional')).toBeNull();
  });

  it('reloads the page from the Reload button', async () => {
    const reload = spyOnReload();
    await renderUnsupported();

    fireEvent.click(screen.getByRole('button', { name: strings.reload }));

    expect(reload).toHaveBeenCalledTimes(1);
  });
});
