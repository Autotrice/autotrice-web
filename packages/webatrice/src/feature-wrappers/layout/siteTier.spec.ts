import { siteTierFor } from './siteTier';

describe('siteTierFor', () => {
  test('marks the beta and development sites', () => {
    expect(siteTierFor('beta.autotrice.com')).toEqual({ tier: 'beta', branch: null });
    expect(siteTierFor('autotrice.pages.dev')).toEqual({ tier: 'dev', branch: null });
    expect(siteTierFor('AUTOTRICE.PAGES.DEV.')).toEqual({ tier: 'dev', branch: null });
  });

  test('names the branch of a branch preview, not of a per-commit one', () => {
    expect(siteTierFor('feat-version-in-client-552.autotrice.pages.dev'))
      .toEqual({ tier: 'dev', branch: 'feat-version-in-client-552' });
    expect(siteTierFor('938f0667.autotrice.pages.dev')).toEqual({ tier: 'dev', branch: null });
  });

  test('leaves prod and unknown hosts unmarked', () => {
    for (const host of ['autotrice.com', 'www.autotrice.com', 'localhost', '127.0.0.1', 'commander.tasogare.moe',
      'autotrice.pages.dev.evil.example', 'notautotrice.pages.dev']) {
      expect(siteTierFor(host)).toBeNull();
    }
  });
});
