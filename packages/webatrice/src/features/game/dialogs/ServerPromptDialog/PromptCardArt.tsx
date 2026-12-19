import { games, ScryfallImageSize } from '@cockatrice/datatrice';
import type { ServerInfo_Prompt } from '@cockatrice/sockatrice/generated';

import { CardImage } from '@app/components';
import { useArtPacks } from '@app/hooks';
import { cardImageUrlByIdOrExactName, cleanScryfallName } from '@app/services';
import { useAppSelector } from '@app/store';

import { useGameId } from '../../components/ui/GameIdContext';

/**
 * The Discover offer's own wording names the card it lets its player cast:
 * "Discover N: cast <name> without paying its mana cost, or put it into your hand?"
 */
const DISCOVER_CARD_RE = /^Discover \d+: cast (.+?) without paying its mana cost, or put it into your hand\?$/;

/** The card a prompt is about, when it names one: the Discover offer's card, else the prompt's source card. */
export function promptCardName(prompt: ServerInfo_Prompt): string | undefined {
  const discover = DISCOVER_CARD_RE.exec(prompt.text ?? '');
  return discover?.[1] || prompt.sourceCardName || undefined;
}

type Players = NonNullable<ReturnType<typeof games.Selectors.getPlayers>>;

/** The prompt's card in the local store: by id (its own player first), else by name. */
function findCard(players: Players | undefined, cardId: number, name: string, playerId: number) {
  if (!players) {
    return undefined;
  }
  const order = [playerId, ...Object.keys(players).map(Number).filter((id) => id !== playerId)];
  const zones = order.flatMap((id) => {
    const player = players[id];
    return player ? Object.values(player.zones) : [];
  });
  if (cardId >= 0) {
    for (const zone of zones) {
      const card = zone.byId[cardId];
      if (card) {
        return card;
      }
    }
  }
  const wanted = name.toLowerCase();
  // A double-faced card is stored under "Front // Back"; a prompt may name only its front face.
  const matches = (cardName: string) => {
    const lower = cardName.toLowerCase();
    return lower === wanted || lower.startsWith(`${wanted} //`);
  };
  for (const zone of zones) {
    const card = Object.values(zone.byId).find((c) => matches(c.name));
    if (card) {
      return card;
    }
  }
  return undefined;
}

/**
 * The card a server prompt is about, shown as a card image: the Discover offer shows the card its player
 * may cast (#1751), and every other prompt shows its source card when the server names one.
 */
export default function PromptCardArt({ prompt }: { prompt: ServerInfo_Prompt }) {
  const gameId = useGameId();
  const players = useAppSelector((state) => (gameId == null ? undefined : games.Selectors.getPlayers(state, gameId)));
  const artPacks = useArtPacks();
  const name = promptCardName(prompt);
  if (!name) {
    return null;
  }
  const discovered = prompt.sourceCardName !== name;
  const card = findCard(players, discovered ? -1 : prompt.sourceCardId, name, prompt.casterPlayerId);
  const src = cardImageUrlByIdOrExactName(
    { scryfallId: card?.providerId, name: cleanScryfallName(name) || name },
    ScryfallImageSize.Normal,
    artPacks,
  );
  return (
    <div className="flex items-center gap-3" data-testid="server-prompt-card" data-card-name={name}>
      <CardImage src={src} name={name} className="h-[84px] w-[60px] shrink-0 rounded-md shadow-md" />
      <div className="min-w-0">
        <div className="truncate text-sm font-semibold text-text-primary">{name}</div>
        {card?.pt && <div className="text-xs text-text-muted">{card.pt}</div>}
      </div>
    </div>
  );
}
