import type { TFunction } from 'i18next';
import { ZoneName, type ZoneNameValue } from '@autotrice/sockatrice';

export type ZoneLabelForm = 'title' | 'inline';

export const ZONE_LABEL_KEYS: Record<ZoneNameValue, Record<ZoneLabelForm, string>> = {
  [ZoneName.TABLE]: { title: 'ZoneLabel.title.table', inline: 'ZoneLabel.inline.table' },
  [ZoneName.GRAVE]: { title: 'ZoneLabel.title.grave', inline: 'ZoneLabel.inline.grave' },
  [ZoneName.EXILE]: { title: 'ZoneLabel.title.rfg', inline: 'ZoneLabel.inline.rfg' },
  [ZoneName.HAND]: { title: 'ZoneLabel.title.hand', inline: 'ZoneLabel.inline.hand' },
  [ZoneName.DECK]: { title: 'ZoneLabel.title.deck', inline: 'ZoneLabel.inline.deck' },
  [ZoneName.SIDEBOARD]: { title: 'ZoneLabel.title.sb', inline: 'ZoneLabel.inline.sb' },
  [ZoneName.STACK]: { title: 'ZoneLabel.title.stack', inline: 'ZoneLabel.inline.stack' },
};

const EXTRA_ZONE_LABEL_KEYS: Record<string, Record<ZoneLabelForm, string>> = {
  command: { title: 'ZoneLabel.title.command', inline: 'ZoneLabel.inline.command' },
};

export function zoneLabel(t: TFunction, zoneName: string | undefined, form: ZoneLabelForm = 'title'): string {
  const keys = zoneName
    ? (ZONE_LABEL_KEYS[zoneName as ZoneNameValue] ?? EXTRA_ZONE_LABEL_KEYS[zoneName])
    : undefined;
  return keys ? t(keys[form]) : zoneName ?? '';
}
