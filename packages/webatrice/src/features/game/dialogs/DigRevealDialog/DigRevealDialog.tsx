import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';

import { games, ScryfallImageSize } from '@autotrice/data';
import { CardImage } from '@app/components';
import { useArtPacks } from '@app/hooks';
import { cardImageUrlByIdOrExactName, cleanScryfallName } from '@app/services';
import { useAppDispatch, useAppSelector } from '@app/store';

import { useCardPreviewActions } from '../../components/ui/CardPreviewContext';
import { useGameId } from '../../components/ui/GameIdContext';
import { MinimisedChip, usePopupMinimise, ViewBoardButton } from '../../components/ui/MinimisablePopup/MinimisablePopup';
import PromptCard from '../ServerPromptDialog/PromptCard';
import { PROMPT_PRIMARY_BUTTON } from '../ServerPromptDialog/promptStyles';
import { zoneLabel } from '../shared/zoneLabels';

/** Below the server prompt (layer 2): a prompt that needs an answer is shown in front of the reveal. */
const DIG_REVEAL_LAYER = 1;

type DigReveal = NonNullable<ReturnType<typeof games.Selectors.getDigReveal>>;

/**
 * DIG-REVEAL (cockatrice-commander#636): shows the cards a reveal-until effect (Discover, Cascade, Dig Until)
 * turned up, top first, with the card it found marked. The reveal is public, so every client shows it; closing it
 * only hides it here. It is a pop-up in the centre of the board (not docked in the action rail) that "View board"
 * minimises to a chip.
 */
export default function DigRevealDialog() {
  const gameId = useGameId();
  const reveal = useAppSelector((state) => (gameId == null ? undefined : games.Selectors.getDigReveal(state, gameId)));
  if (!reveal || gameId == null) {
    return null;
  }
  return <DigRevealCard gameId={gameId} reveal={reveal} />;
}

function DigRevealCard({ gameId, reveal }: { gameId: number; reveal: DigReveal }) {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const artPacks = useArtPacks();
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
  const title = t('DigRevealDialog.title', { player, number: reveal.cards.length });
  const revealKey = `${reveal.timeReceived}:${reveal.playerId}:${reveal.cards.map((card) => card.id).join(',')}`;
  const popup = usePopupMinimise(revealKey, { layer: DIG_REVEAL_LAYER });

  return createPortal(
    <>
      {popup.minimised && <MinimisedChip title={title} onRestore={popup.restore} />}
      <div
        className={`pointer-events-none fixed inset-0 ${popup.raised ? 'z-[1110]' : 'z-[1090]'} flex items-center justify-center p-6`}
        style={popup.minimised ? { display: 'none' } : undefined}
      >
        <PromptCard
          title={title}
          badge={<ViewBoardButton onClick={popup.minimise} />}
          panelRef={popup.panelRef}
          focusable
          testId="dig-reveal-dialog"
          className="max-w-md"
          footer={<button type="button" className={PROMPT_PRIMARY_BUTTON} onClick={close}>{t('Common.action.close')}</button>}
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
      </div>
    </>,
    document.body,
  );
}
