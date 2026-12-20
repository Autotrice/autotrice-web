import { render, screen } from '@testing-library/react';

import { AppVersionControl, BuildCommitControl } from './AboutControls';

const buildInfo = vi.hoisted(() => ({ current: null as unknown }));

vi.mock('@app/hooks', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@app/hooks')>()),
  useBuildInfo: () => buildInfo.current,
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

const SHA = 'adfdc6a5d46f6f967474408318511f2ef5fb0664';

describe('About controls', () => {
  test('shows a prod version with its codename and release notes', () => {
    buildInfo.current = {
      commit: SHA, version: '1.4.0', channel: 'prod', codename: 'Azurite', releaseTag: '@autotrice/web@1.4.0-beta.12',
    };
    render(<AppVersionControl id="v" labelId="v-label" disabled={false} />);
    expect(screen.getByText('v1.4.0 (Azurite)')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /SettingsAbout\.version\.releaseNotes/ }))
      .toHaveAttribute('href', 'https://github.com/Autotrice/autotrice-web/releases/tag/%40autotrice%2Fweb%401.4.0-beta.12');
  });

  test('a dev build has no release notes link', () => {
    buildInfo.current = { commit: SHA, version: '1.4.0-dev.3', channel: 'dev', codename: null, releaseTag: null };
    render(<AppVersionControl id="v" labelId="v-label" disabled={false} />);
    expect(screen.getByText('v1.4.0-dev.3')).toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  test('calls an unversioned build a development build', () => {
    buildInfo.current = { commit: SHA, version: null, channel: null, codename: null, releaseTag: null };
    render(<AppVersionControl id="v" labelId="v-label" disabled={false} />);
    expect(screen.getByText('SettingsAbout.version.none')).toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  test('links the build commit', () => {
    buildInfo.current = { commit: SHA, version: null, channel: null, codename: null, releaseTag: null };
    render(<BuildCommitControl id="c" labelId="c-label" disabled={false} />);
    expect(screen.getByRole('link', { name: /adfdc6a/ }))
      .toHaveAttribute('href', `https://github.com/Autotrice/autotrice-web/commit/${SHA}`);
  });
});
