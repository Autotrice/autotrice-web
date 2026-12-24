import { Info } from 'lucide-react';

import { AppVersionControl, BuildCommitControl, LegalNoticeControl, RecentCommitsControl } from '../controls/AboutControls';
import { SettingsSectionId, type SettingsSection } from '../registry';

export const aboutSection: SettingsSection = {
  id: SettingsSectionId.About,
  titleKey: 'Settings.section.about',
  icon: Info,
  groups: [
    {
      id: 'about.build',
      titleKey: 'SettingsAbout.group.build',
      entries: [
        {
          id: 'appVersion',
          labelKey: 'SettingsAbout.version.label',
          descriptionKey: 'SettingsAbout.version.description',
          control: { kind: 'custom', component: AppVersionControl },
        },
        {
          id: 'buildCommit',
          labelKey: 'SettingsAbout.commit.label',
          descriptionKey: 'SettingsAbout.commit.description',
          control: { kind: 'custom', component: BuildCommitControl },
        },
        {
          id: 'recentCommits',
          labelKey: 'SettingsAbout.recentCommits.label',
          descriptionKey: 'SettingsAbout.recentCommits.description',
          control: { kind: 'custom', component: RecentCommitsControl, layout: 'block' },
        },
      ],
    },
    {
      id: 'about.legal',
      titleKey: 'SettingsAbout.group.legal',
      entries: [
        {
          id: 'legalNotice',
          labelKey: 'SettingsAbout.legal.label',
          descriptionKey: 'SettingsAbout.legal.description',
          control: { kind: 'custom', component: LegalNoticeControl },
        },
      ],
    },
  ],
};
