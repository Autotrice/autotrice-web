import { render, screen } from '@testing-library/react';

import { connectedState, renderWithProviders } from '../../../__test-utils__';

import { AppVersionControl, BuildCommitControl, RecentCommitsControl } from './AboutControls';

const buildInfo = vi.hoisted(() => ({ current: null as unknown }));

vi.mock('@app/hooks', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@app/hooks')>()),
  useBuildInfo: () => buildInfo.current,
}));

vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({
    t: (key: string, args?: { version?: string }) => [key, args?.version].filter(Boolean).join(' '),
    i18n: { language: 'en_US' },
  }),
}));

const SHA = 'adfdc6a5d46f6f967474408318511f2ef5fb0664';

describe('About controls', () => {
  test('shows a prod version with its codename and release notes', () => {
    buildInfo.current = {
      commit: SHA, version: '1.4.0', channel: 'prod', codename: 'Azurite', releaseTag: '@autotrice/web@1.4.0-beta.12',
    };
    renderWithProviders(<AppVersionControl id="v" labelId="v-label" disabled={false} />);
    expect(screen.getByText('v1.4.0 (Azurite)')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /SettingsAbout\.version\.releaseNotes/ }))
      .toHaveAttribute('href', 'https://github.com/Autotrice/autotrice-web/releases/tag/%40autotrice%2Fweb%401.4.0-beta.12');
  });

  const connectedTo = (version: string, codename: string) => ({ preloadedState: {
    ...connectedState,
    server: { ...connectedState.server!, info: { ...connectedState.server!.info, version, codename } },
  } });

  test('names the web and server releases together', () => {
    buildInfo.current = { commit: SHA, version: '5.6.0', channel: 'prod', codename: 'Agate', releaseTag: null };
    renderWithProviders(<AppVersionControl id="v" labelId="v-label" disabled={false} />, connectedTo('3.2.0 (2026-12-25)', 'Acacia'));
    expect(screen.getByText('v5.6.0 (Agate - Acacia)')).toBeInTheDocument();
    expect(screen.getByText('SettingsAbout.version.server 3.2.0 (2026-12-25)')).toBeInTheDocument();
  });

  test('keeps the mineral alone on a server without a release name', () => {
    buildInfo.current = { commit: SHA, version: '5.6.0', channel: 'prod', codename: 'Agate', releaseTag: null };
    renderWithProviders(<AppVersionControl id="v" labelId="v-label" disabled={false} />, connectedTo('3.2.0-abc1234 (2026-12-25)', ''));
    expect(screen.getByText('v5.6.0 (Agate)')).toBeInTheDocument();
    expect(screen.getByText('SettingsAbout.version.server 3.2.0-abc1234 (2026-12-25)')).toBeInTheDocument();
  });

  test('names the server on its own line when this build has no mineral', () => {
    buildInfo.current = { commit: SHA, version: '5.7.0-dev.3', channel: 'dev', codename: null, releaseTag: null };
    renderWithProviders(<AppVersionControl id="v" labelId="v-label" disabled={false} />, connectedTo('3.2.0 (2026-12-25)', 'Acacia'));
    expect(screen.getByText('v5.7.0-dev.3')).toBeInTheDocument();
    expect(screen.getByText('SettingsAbout.version.server 3.2.0 (2026-12-25) (Acacia)')).toBeInTheDocument();
  });

  test('a dev build has no release notes link', () => {
    buildInfo.current = { commit: SHA, version: '1.4.0-dev.3', channel: 'dev', codename: null, releaseTag: null };
    renderWithProviders(<AppVersionControl id="v" labelId="v-label" disabled={false} />);
    expect(screen.getByText('v1.4.0-dev.3')).toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  test('calls an unversioned build a development build', () => {
    buildInfo.current = { commit: SHA, version: null, channel: null, codename: null, releaseTag: null };
    renderWithProviders(<AppVersionControl id="v" labelId="v-label" disabled={false} />);
    expect(screen.getByText('SettingsAbout.version.none')).toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  test('links the build commit', () => {
    buildInfo.current = { commit: SHA, version: null, channel: null, codename: null, releaseTag: null };
    render(<BuildCommitControl id="c" labelId="c-label" disabled={false} />);
    expect(screen.getByRole('link', { name: /adfdc6a/ }))
      .toHaveAttribute('href', `https://github.com/Autotrice/autotrice-web/commit/${SHA}`);
  });

  test('lists the recent commits, linking each (#650)', () => {
    const other = 'b'.repeat(40);
    buildInfo.current = {
      commit: SHA, version: null, channel: null, codename: null, releaseTag: null,
      recentCommits: [
        { sha: SHA, date: '2026-12-21', subject: 'feat: show recent commits' },
        { sha: other, date: null, subject: 'fix: something' },
      ],
    };
    render(<RecentCommitsControl id="r" labelId="r-label" disabled={false} />);
    const items = screen.getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent('adfdc6afeat: show recent commits2026-12-21');
    expect(screen.getByRole('link', { name: 'adfdc6a' }))
      .toHaveAttribute('href', `https://github.com/Autotrice/autotrice-web/commit/${SHA}`);
    expect(screen.getByRole('link', { name: 'bbbbbbb' }))
      .toHaveAttribute('href', `https://github.com/Autotrice/autotrice-web/commit/${other}`);
    expect(screen.queryByText('SettingsAbout.recentCommits.none')).not.toBeInTheDocument();
  });

  test('shows when each commit was made in the time zone of the viewer', () => {
    const date = '2026-12-21T23:30:00-06:00';
    const format = vi.spyOn(Date.prototype, 'toLocaleString');
    buildInfo.current = {
      commit: SHA, version: null, channel: null, codename: null, releaseTag: null,
      recentCommits: [{ sha: SHA, date, subject: 'feat: show recent commits' }],
    };
    render(<RecentCommitsControl id="r" labelId="r-label" disabled={false} />);
    // No timeZone option: the browser's own zone applies.
    expect(format.mock.calls.every(([, options]) => options?.timeZone === undefined)).toBe(true);
    format.mockRestore();
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const shown = new Date(date).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short', timeZone: zone });
    const time = screen.getByText((_text, element) => element?.tagName === 'TIME' && element.textContent === shown);
    expect(time).toHaveAttribute('dateTime', date);
    expect(time.getAttribute('title')).toMatch(/2026/);
  });

  test('says so when the build has no commit history', () => {
    buildInfo.current = { commit: SHA, version: null, channel: null, codename: null, releaseTag: null, recentCommits: [] };
    render(<RecentCommitsControl id="r" labelId="r-label" disabled={false} />);
    expect(screen.getByText('SettingsAbout.recentCommits.none')).toBeInTheDocument();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
  });

  test('handles build info that has not loaded or predates recent commits', () => {
    buildInfo.current = null;
    const { unmount } = render(<RecentCommitsControl id="r" labelId="r-label" disabled={false} />);
    expect(screen.getByText('SettingsAbout.recentCommits.none')).toBeInTheDocument();
    unmount();
    buildInfo.current = { commit: SHA, version: null, channel: null, codename: null, releaseTag: null };
    render(<RecentCommitsControl id="r" labelId="r-label" disabled={false} />);
    expect(screen.getByText('SettingsAbout.recentCommits.none')).toBeInTheDocument();
  });
});
