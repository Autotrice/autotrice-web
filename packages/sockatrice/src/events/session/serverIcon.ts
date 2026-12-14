import type { Event_ServerIcon } from '../../generated';
import { WebClient } from '../../WebClient';

export function serverIcon(event: Event_ServerIcon): void {
  WebClient.instance.response.session.serverIcon?.({
    hash: event.hash ?? '',
    image: event.image?.length ? event.image : undefined,
    url: event.url || undefined,
  });
}
