import { server } from '@autotrice/data';
import { useWebClient } from '@autotrice/data/react';
import { useAppSelector } from '@app/store';

/**
 * True while a guest is logged in and their decks are kept in this browser (Sockatrice answers the deck storage
 * commands from the guest deck store). Server-only deck features (history, share links, public decks) are hidden.
 */
export function useGuestDecks(): boolean {
  const webClient = useWebClient();
  const connected = useAppSelector(server.Selectors.getIsConnected);
  const registered = useAppSelector(server.Selectors.getIsUserRegistered);
  const hasUser = useAppSelector((state) => server.Selectors.getUser(state) != null);
  return connected && hasUser && !registered && webClient.localDecks != null;
}
