import { ServerInfo_Zone_ZoneType } from '@autotrice/sockatrice/generated';
import type { ZoneEntry } from '@autotrice/data';

export function isHiddenZone(zone: Pick<ZoneEntry, 'type'> | undefined): boolean {
  return zone?.type === ServerInfo_Zone_ZoneType.HiddenZone;
}
