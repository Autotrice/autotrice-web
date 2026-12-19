import { act, fireEvent, render, screen, within } from '@testing-library/react';

import { makeSettingsHook } from '../../../hooks/__mocks__/useSettings';
import { usePreferences, useSettings } from '../../../hooks/useSettings';
import {
  BROWSER_THEME_PROTOCOL_VERSION,
  BROWSER_THEME_REQUEST_TYPE,
  BROWSER_THEME_UPDATE_TYPE,
  resetBrowserThemeForTesting,
  THEME_GROUPS,
} from '@app/services';
import { PREFERENCE_DEFAULTS, ThemeName } from '@app/types';
import ThemeNameTiles from './ThemeNameTiles';

vi.mock('../../../hooks/useSettings');

const props = {
  id: 'theme-name',
  labelId: 'theme-name-label',
  describedBy: 'theme-name-desc',
  disabled: false,
};

describe('ThemeNameTiles', () => {
  beforeEach(() => {
    vi.mocked(useSettings).mockReturnValue(makeSettingsHook());
    vi.mocked(usePreferences).mockReturnValue({ ...PREFERENCE_DEFAULTS, themeName: ThemeName.Graphite });
  });

  afterEach(() => {
    resetBrowserThemeForTesting();
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('offers Browser alongside the built-in themes and requests sync when selected', () => {
    const update = vi.fn().mockResolvedValue(undefined);
    vi.mocked(useSettings).mockReturnValue(makeSettingsHook({ update }));
    const postMessageSpy = vi.spyOn(window, 'postMessage');

    render(<ThemeNameTiles {...props} />);

    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    const browserRadio = screen.getByRole('radio', { name: 'SettingsAppearance.themeName.browser' });
    fireEvent.click(browserRadio);

    expect(update).toHaveBeenCalledWith({ themeName: ThemeName.Browser });
    expect(postMessageSpy).toHaveBeenCalledWith(
      { type: BROWSER_THEME_REQUEST_TYPE, version: BROWSER_THEME_PROTOCOL_VERSION },
      expect.any(String),
    );
  });

  it('shows live connection status and refresh control when Browser is active', () => {
    vi.mocked(usePreferences).mockReturnValue({ ...PREFERENCE_DEFAULTS, themeName: ThemeName.Browser });
    const postMessageSpy = vi.spyOn(window, 'postMessage');

    render(<ThemeNameTiles {...props} />);

    expect(screen.getByRole('status')).toHaveTextContent('SettingsAppearance.browserTheme.unavailable');

    act(() => {
      window.dispatchEvent(new MessageEvent('message', {
        source: window,
        data: {
          type: BROWSER_THEME_UPDATE_TYPE,
          version: BROWSER_THEME_PROTOCOL_VERSION,
          connected: true,
          theme: {
            colors: { ntpBackground: '#091B34', accent: '#679AE5', text: '#F2F2F3' },
            colorScheme: 'dark',
          },
        },
      }));
    });
    expect(screen.getByRole('status')).toHaveTextContent('SettingsAppearance.browserTheme.synced');

    act(() => {
      window.dispatchEvent(new MessageEvent('message', {
        source: window,
        data: {
          type: BROWSER_THEME_UPDATE_TYPE,
          version: BROWSER_THEME_PROTOCOL_VERSION,
          connected: true,
          theme: null,
        },
      }));
    });
    expect(screen.getByRole('status')).toHaveTextContent('SettingsAppearance.browserTheme.defaultTheme');

    postMessageSpy.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'SettingsAppearance.browserTheme.refresh' }));
    expect(postMessageSpy).toHaveBeenCalledWith(
      { type: BROWSER_THEME_REQUEST_TYPE, version: BROWSER_THEME_PROTOCOL_VERSION },
      expect.any(String),
    );
  });

  it('groups every theme once, opening Classic and the current theme\'s group and the rest on a click', () => {
    vi.mocked(usePreferences).mockReturnValue({ ...PREFERENCE_DEFAULTS, themeName: ThemeName.Sepia });
    render(<ThemeNameTiles {...props} />);

    const names = THEME_GROUPS.flatMap((group) => group.names);
    expect([...names].sort()).toEqual(Object.values(ThemeName).sort());
    const groupNamed = (id: string) => screen.getByRole('group', { name: new RegExp(`SettingsAppearance\\.themeGroup\\.${id}\\b`) });
    const radiosIn = (id: string) => groupNamed(id).querySelectorAll('input[type="radio"]');

    expect(radiosIn('classic')).toHaveLength(4);
    expect(radiosIn('style')).toHaveLength(9);
    expect(screen.getByRole('radio', { name: 'SettingsAppearance.themeName.sepia' })).toBeChecked();
    expect(radiosIn('blue')).toHaveLength(0);

    for (const group of THEME_GROUPS) {
      const toggle = within(groupNamed(group.id)).getByRole('button');
      if (toggle.getAttribute('aria-expanded') === 'false') {
        fireEvent.click(toggle);
      }
      expect(toggle).toHaveAttribute('aria-expanded', 'true');
      expect(radiosIn(group.id)).toHaveLength(group.names.length);
    }
    expect(screen.getAllByRole('radio')).toHaveLength(names.length);
  });

  it('opens and narrows to the themes whose name or group matches the search', () => {
    const update = vi.fn().mockResolvedValue(undefined);
    vi.mocked(useSettings).mockReturnValue(makeSettingsHook({ update }));
    render(<ThemeNameTiles {...props} />);
    const search = screen.getByRole('searchbox', { name: 'SettingsAppearance.themeName.searchLabel' });

    fireEvent.change(search, { target: { value: ' BLUE ' } });
    expect(screen.getAllByRole('radio').map((radio) => (radio as HTMLInputElement).value)).toEqual([
      ThemeName.Ocean, ThemeName.Navy, ThemeName.Sky, ThemeName.ManaBlue,
    ]);
    fireEvent.click(screen.getByRole('radio', { name: 'SettingsAppearance.themeName.navy' }));
    expect(update).toHaveBeenCalledWith({ themeName: ThemeName.Navy });

    fireEvent.change(search, { target: { value: 'neon' } });
    expect(screen.getAllByRole('radio')).toHaveLength(THEME_GROUPS.find((group) => group.id === 'neon')!.names.length);

    fireEvent.change(search, { target: { value: 'zzz' } });
    expect(screen.queryAllByRole('radio')).toHaveLength(0);
    expect(screen.getByRole('status')).toHaveTextContent('SettingsAppearance.themeName.noMatches');

    fireEvent.keyDown(search, { key: 'Escape' });
    expect(screen.getAllByRole('radio').map((radio) => (radio as HTMLInputElement).value)).toEqual([
      ThemeName.Midnight, ThemeName.Graphite, ThemeName.Carbon, ThemeName.Browser,
    ]);
  });
});
