import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronRight, Globe, RefreshCw, Search } from 'lucide-react';

import { useBrowserTheme, useColorScheme, useSettings, useThemeName } from '@app/hooks';
import {
  hexToRgbTriplet,
  requestBrowserThemeSync,
  resolvePalette,
  THEME_GROUPS,
  type BrowserThemeStatus,
  type ThemeGroupId,
} from '@app/services';
import { ThemeName } from '@app/types';
import { cx } from '@app/utils';

import type { CustomControlProps } from '../registry';
import { ThemePreview, ThemeTile } from './ThemeTile';

const THEME_NAME_LABEL_KEYS: Record<ThemeName, string> = {
  [ThemeName.Midnight]: 'SettingsAppearance.themeName.midnight',
  [ThemeName.Graphite]: 'SettingsAppearance.themeName.graphite',
  [ThemeName.Carbon]: 'SettingsAppearance.themeName.carbon',
  [ThemeName.Browser]: 'SettingsAppearance.themeName.browser',
  [ThemeName.Crimson]: 'SettingsAppearance.themeName.crimson',
  [ThemeName.Rose]: 'SettingsAppearance.themeName.rose',
  [ThemeName.Ember]: 'SettingsAppearance.themeName.ember',
  [ThemeName.Amber]: 'SettingsAppearance.themeName.amber',
  [ThemeName.Gold]: 'SettingsAppearance.themeName.gold',
  [ThemeName.Forest]: 'SettingsAppearance.themeName.forest',
  [ThemeName.Emerald]: 'SettingsAppearance.themeName.emerald',
  [ThemeName.Mint]: 'SettingsAppearance.themeName.mint',
  [ThemeName.Teal]: 'SettingsAppearance.themeName.teal',
  [ThemeName.Cyan]: 'SettingsAppearance.themeName.cyan',
  [ThemeName.Ocean]: 'SettingsAppearance.themeName.ocean',
  [ThemeName.Navy]: 'SettingsAppearance.themeName.navy',
  [ThemeName.Sky]: 'SettingsAppearance.themeName.sky',
  [ThemeName.Amethyst]: 'SettingsAppearance.themeName.amethyst',
  [ThemeName.Lavender]: 'SettingsAppearance.themeName.lavender',
  [ThemeName.Sakura]: 'SettingsAppearance.themeName.sakura',
  [ThemeName.Coffee]: 'SettingsAppearance.themeName.coffee',
  [ThemeName.Sand]: 'SettingsAppearance.themeName.sand',
  [ThemeName.Slate]: 'SettingsAppearance.themeName.slate',
  [ThemeName.Stone]: 'SettingsAppearance.themeName.stone',
  [ThemeName.Grey]: 'SettingsAppearance.themeName.grey',
  [ThemeName.HighContrast]: 'SettingsAppearance.themeName.highContrast',
  [ThemeName.Pastel]: 'SettingsAppearance.themeName.pastel',
  [ThemeName.Jewel]: 'SettingsAppearance.themeName.jewel',
  [ThemeName.Muted]: 'SettingsAppearance.themeName.muted',
  [ThemeName.WarmNeutral]: 'SettingsAppearance.themeName.warmNeutral',
  [ThemeName.CoolNeutral]: 'SettingsAppearance.themeName.coolNeutral',
  [ThemeName.Sepia]: 'SettingsAppearance.themeName.sepia',
  [ThemeName.Synthwave]: 'SettingsAppearance.themeName.synthwave',
  [ThemeName.Cyberpunk]: 'SettingsAppearance.themeName.cyberpunk',
  [ThemeName.Vaporwave]: 'SettingsAppearance.themeName.vaporwave',
  [ThemeName.Outrun]: 'SettingsAppearance.themeName.outrun',
  [ThemeName.Acid]: 'SettingsAppearance.themeName.acid',
  [ThemeName.Electric]: 'SettingsAppearance.themeName.electric',
  [ThemeName.HotPink]: 'SettingsAppearance.themeName.hotPink',
  [ThemeName.Ultraviolet]: 'SettingsAppearance.themeName.ultraviolet',
  [ThemeName.Solarized]: 'SettingsAppearance.themeName.solarized',
  [ThemeName.Monochrome]: 'SettingsAppearance.themeName.monochrome',
  [ThemeName.ManaWhite]: 'SettingsAppearance.themeName.manaWhite',
  [ThemeName.ManaBlue]: 'SettingsAppearance.themeName.manaBlue',
  [ThemeName.ManaBlack]: 'SettingsAppearance.themeName.manaBlack',
  [ThemeName.ManaRed]: 'SettingsAppearance.themeName.manaRed',
  [ThemeName.ManaGreen]: 'SettingsAppearance.themeName.manaGreen',
};

const THEME_GROUP_LABEL_KEYS: Record<ThemeGroupId, string> = {
  classic: 'SettingsAppearance.themeGroup.classic',
  red: 'SettingsAppearance.themeGroup.red',
  orange: 'SettingsAppearance.themeGroup.orange',
  yellow: 'SettingsAppearance.themeGroup.yellow',
  green: 'SettingsAppearance.themeGroup.green',
  teal: 'SettingsAppearance.themeGroup.teal',
  blue: 'SettingsAppearance.themeGroup.blue',
  purple: 'SettingsAppearance.themeGroup.purple',
  pink: 'SettingsAppearance.themeGroup.pink',
  brown: 'SettingsAppearance.themeGroup.brown',
  neutral: 'SettingsAppearance.themeGroup.neutral',
  style: 'SettingsAppearance.themeGroup.style',
  neon: 'SettingsAppearance.themeGroup.neon',
  magic: 'SettingsAppearance.themeGroup.magic',
};

const BROWSER_STATUS_KEYS: Record<BrowserThemeStatus, string> = {
  synced: 'SettingsAppearance.browserTheme.synced',
  'default-theme': 'SettingsAppearance.browserTheme.defaultTheme',
  unavailable: 'SettingsAppearance.browserTheme.unavailable',
};

/** Folds case and accents, so a search matches translated names however they are typed. */
function fold(text: string): string {
  return text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase();
}

export default function ThemeNameTiles({ id, labelId, describedBy, disabled }: CustomControlProps) {
  const { t } = useTranslation();
  const settings = useSettings();
  const current = useThemeName();
  const browserTheme = useBrowserTheme();
  const headingId = useId();
  const scheme = useColorScheme();
  const snapshotFor = (name: ThemeName) => (name === ThemeName.Browser ? browserTheme.snapshot : undefined);
  const accentOf = (name: ThemeName) =>
    `rgb(${hexToRgbTriplet(resolvePalette(name, scheme, snapshotFor(name))['accent-primary'])})`;
  const [query, setQuery] = useState('');
  // Classic and the current theme's group start open; the rest open on a click or when a search matches them.
  const [opened, setOpened] = useState<ReadonlySet<ThemeGroupId>>(() => new Set<ThemeGroupId>([
    'classic',
    ...THEME_GROUPS.filter((group) => group.names.includes(current)).map((group) => group.id),
  ]));
  const toggle = (groupId: ThemeGroupId) => setOpened((before) => {
    const after = new Set(before);
    if (!after.delete(groupId)) {
      after.add(groupId);
    }
    return after;
  });

  const themeCount = THEME_GROUPS.reduce((total, group) => total + group.names.length, 0);
  const needle = fold(query.trim());
  const searching = needle !== '';
  // A search matches a theme's own name or its group's name, so "blue" finds Ocean, Navy and Sky.
  const groups = THEME_GROUPS.map((group) => {
    const label = t(THEME_GROUP_LABEL_KEYS[group.id]);
    const groupMatches = needle !== '' && fold(label).includes(needle);
    const names = group.names.filter((name) => groupMatches || fold(t(THEME_NAME_LABEL_KEYS[name])).includes(needle));
    return { id: group.id, label, names };
  }).filter((group) => group.names.length > 0);

  return (
    <div className="flex flex-col gap-2">
      <label
        className={cx(
          'flex h-8 w-full max-w-[320px] items-center gap-2 rounded-ui border border-border-control bg-bg-sunken px-2.5',
          'text-text-muted focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/25',
        )}
      >
        <Search size={14} aria-hidden />
        <input
          type="search"
          value={query}
          disabled={disabled}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && query) {
              e.preventDefault();
              e.stopPropagation();
              setQuery('');
            }
          }}
          placeholder={t('SettingsAppearance.themeName.searchPlaceholder', { count: themeCount })}
          aria-label={t('SettingsAppearance.themeName.searchLabel')}
          className="min-w-0 flex-1 bg-transparent text-[13px] text-text-primary placeholder:text-text-muted focus:outline-none"
        />
      </label>
      <div role="radiogroup" aria-labelledby={labelId} aria-describedby={describedBy} className="flex flex-col gap-3">
        {groups.map(({ id: groupId, label: groupLabel, names }) => (
          <div key={groupId} role="group" aria-labelledby={`${headingId}-${groupId}`} className="flex flex-col gap-1.5">
            <button
              type="button"
              id={`${headingId}-${groupId}`}
              aria-expanded={searching || opened.has(groupId)}
              aria-controls={`${headingId}-${groupId}-tiles`}
              disabled={searching}
              onClick={() => toggle(groupId)}
              className={cx(
                'flex w-fit items-center gap-1.5 rounded-ui py-0.5 pr-1 text-[11px] font-semibold uppercase tracking-wide',
                'text-text-muted hover:text-text-primary disabled:cursor-default disabled:hover:text-text-muted',
                'focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent',
              )}
            >
              <ChevronRight
                size={13}
                aria-hidden
                className={cx('transition-transform', (searching || opened.has(groupId)) && 'rotate-90')}
              />
              {groupLabel}
              <span className="font-normal normal-case tracking-normal">({names.length})</span>
              {!searching && !opened.has(groupId) && (
                <span aria-hidden className="ml-1 flex gap-1">
                  {names.map((name) => (
                    <span
                      key={name}
                      className="h-2.5 w-2.5 rounded-full border border-border-subtle"
                      style={{ backgroundColor: accentOf(name) }}
                    />
                  ))}
                </span>
              )}
            </button>
            {(searching || opened.has(groupId)) && (
              <div id={`${headingId}-${groupId}-tiles`} className="flex flex-wrap gap-gap">
                {names.map((name) => (
                  <ThemeTile
                    key={name}
                    id={name === current ? id : undefined}
                    name={`${id}-theme-name`}
                    value={name}
                    checked={current === name}
                    disabled={disabled}
                    onSelect={() => {
                      if (name === ThemeName.Browser) {
                        requestBrowserThemeSync();
                      }
                      void settings.update({ themeName: name });
                    }}
                    icon={name === ThemeName.Browser ? Globe : undefined}
                    label={t(THEME_NAME_LABEL_KEYS[name])}
                    preview={
                      <ThemePreview
                        themeName={name}
                        shade="split"
                        browserSnapshot={snapshotFor(name)}
                      />
                    }
                  />
                ))}
              </div>
            )}
          </div>
        ))}
        {groups.length === 0 && (
          <p role="status" className="text-[12px] text-text-muted">
            {t('SettingsAppearance.themeName.noMatches', { query: query.trim() })}
          </p>
        )}
      </div>
      {current === ThemeName.Browser && (
        <div
          role="status"
          className={cx(
            'flex flex-wrap items-center gap-2 rounded-ui border border-border-subtle',
            'bg-bg-sunken/70 px-3 py-2 text-[12px] text-text-secondary',
          )}
        >
          <span
            aria-hidden
            className={cx(
              'h-2 w-2 shrink-0 rounded-full',
              browserTheme.status === 'synced' ? 'bg-status-success'
                : browserTheme.status === 'default-theme' ? 'bg-status-warning' : 'bg-text-muted',
            )}
          />
          <span className="flex-1">{t(BROWSER_STATUS_KEYS[browserTheme.status])}</span>
          <button
            type="button"
            disabled={disabled}
            onClick={() => requestBrowserThemeSync()}
            className={cx(
              'inline-flex items-center gap-1 rounded-ui border border-border-control bg-bg-surface',
              'px-2 py-1 text-[11px] font-medium text-text-primary transition-colors',
              'hover:border-border-strong hover:bg-bg-elevated disabled:cursor-not-allowed disabled:opacity-45',
            )}
          >
            <RefreshCw size={12} aria-hidden />
            {t('SettingsAppearance.browserTheme.refresh')}
          </button>
        </div>
      )}
    </div>
  );
}
