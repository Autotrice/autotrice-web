import { useTranslation } from 'react-i18next';

import { games, ScryfallImageSize } from '@cockatrice/datatrice';
import { CardImage } from '@app/components';
import { useArtPacks } from '@app/hooks';
import { cardImageUrlByIdOrExactName, cleanScryfallName } from '@app/services';
import { useAppDispatch, useAppSelector } from '@app/store';

import { DecisionDockItem } from '../../components/ActionRail/DecisionDock';
import { useCardPreviewActions } from '../../components/ui/CardPreviewContext';
import { useGameId } from '../../components/ui/GameIdContext';
import { useGameReadOnly } from '../../components/ui/GameReadOnlyContext';
import PromptCard from '../ServerPromptDialog/PromptCard';
import { PROMPT_PRIMARY_BUTTON } from '../ServerPromptDialog/promptStyles';
import { zoneLabel } from '../shared/zoneLabels';

type DigReveal = NonNullable<ReturnType<typeof games.Selectors.getDigReveal>>;

/**
 * DIG-REVEAL (cockatrice-commander#636): shows the cards a reveal-until effect (Discover, Cascade, Dig Until)
 * turned up, top first, with the card it found marked. The reveal is public, so every client shows it; closing it
 * only hides it here.
 */
export default function DigRevealDialog() {
  const gameId = useGameId();
  const reveal = useAppSelector((state) => (gameId == null ? undefined : games.Selectors.getDigReveal(state, gameId)));
  if (!reveal || gameId == null) {
    return null;
  }
  return (
    <DecisionDockItem
      order={5}
      interactive={false}
      fallbackClassName="pointer-events-none fixed left-1/2 top-16 z-[400] flex max-w-[92vw] -translate-x-1/2 flex-col items-center"
    >
      <DigRevealCard gameId={gameId} reveal={reveal} />
    </DecisionDockItem>
  );
}

function DigRevealCard({ gameId, reveal }: { gameId: number; reveal: DigReveal }) {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const artPacks = useArtPacks();
  const readOnly = useGameReadOnly();
  const { setHoveredCard } = useCardPreviewActions();
  const playerName = useAppSelector((state) =>
    games.Selectors.getPlayer(state, gameId, reveal.playerId)?.properties.userInfo?.name,
  );

  const close = () => {
    setHoveredCard(null);
    dispatch(games.Actions.digRevealDismissed({ gameId }));
  };
  const found = reveal.cards.find((card) => card.id === reveal.foundId);
  const player = playerName ?? t('DigRevealDialog.somePlayer');

  return (
    <PromptCard
      title={t('DigRevealDialog.title', { player, number: reveal.cards.length })}
      testId="dig-reveal-dialog"
      className="max-w-md"
      footer={readOnly
        ? undefined
        : <button type="button" className={PROMPT_PRIMARY_BUTTON} onClick={close}>{t('Common.action.close')}</button>}
    >
      <p className="mb-3 text-[13px] text-text-secondary" data-testid="dig-reveal-outcome">
        {found
          ? t('DigRevealDialog.found', { name: found.name, zone: zoneLabel(t, reveal.foundZone, 'inline') })
          : t('DigRevealDialog.noneFound')}
      </p>
      <ol className="grid grid-cols-[repeat(auto-fill,minmax(110px,1fr))] gap-2" aria-label={t('DigRevealDialog.listLabel')}>
        {reveal.cards.map((card) => {
          const isFound = card.id === reveal.foundId;
          const src = cardImageUrlByIdOrExactName(
            { scryfallId: card.providerId, name: cleanScryfallName(card.name) || card.name },
            ScryfallImageSize.Normal,
            artPacks,
          );
          return (
            <li
              key={card.id}
              className="flex flex-col items-center gap-1"
              data-testid="dig-reveal-card"
              data-found={isFound || undefined}
              onMouseEnter={() => setHoveredCard({ name: card.name, scryfallId: card.providerId })}
              onMouseLeave={() => setHoveredCard(null)}
            >
              <CardImage
                src={src}
                name={card.name}
                className={`aspect-[5/7] w-full rounded-md object-cover ${
                  isFound ? 'ring-2 ring-accent' : 'opacity-75'
                }`}
              />
              <span
                className={`w-full truncate text-center text-[11px] ${isFound ? 'font-semibold text-text-primary' : 'text-text-muted'}`}
              >
                {isFound ? t('DigRevealDialog.foundBadge', { name: card.name }) : card.name}
              </span>
            </li>
          );
        })}
      </ol>
    </PromptCard>
  );
}
