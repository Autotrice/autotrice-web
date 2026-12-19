import { CardCounterList } from '../../CardPreviewPane/CardCounterList';
import { CardEffectList } from '../../CardPreviewPane/CardEffectList';
import type { PreviewCard } from '../CardPreviewContext';

/**
 * A card's in-game state for the enlarged previews: its annotation, counters and effects (P/T change, damage,
 * granted keywords, attachments...), the same lists the info panel shows. Renders nothing when the card has none.
 */
export function CardStateLists({ card, compact = false }: { card: PreviewCard; compact?: boolean }) {
  return (
    <>
      {card.annotation?.trim() ? <div className="text-[11.5px] italic text-text-secondary">{card.annotation.trim()}</div> : null}
      <CardCounterList counters={card.counters} tokenCardWidth={compact ? '64px' : undefined} />
      <CardEffectList card={card} />
    </>
  );
}

/**
 * The state laid over the enlarged card's art, between the name bar and the type line, so the rules text box
 * below stays readable. It starts under the name bar and hides when there is nothing to show; a card with more
 * state than the art holds loses its last rows, never the first.
 */
export function CardStateOverlay({ card }: { card: PreviewCard }) {
  return (
    <div
      data-testid="zoom-card-state"
      className={[
        'absolute inset-x-[5%] top-[11%] flex max-h-[44%] flex-col gap-1 overflow-hidden',
        'rounded-md border border-border-subtle bg-bg-surface/90 p-1.5 shadow-lg backdrop-blur-sm empty:hidden',
      ].join(' ')}
    >
      <CardStateLists card={card} compact />
    </div>
  );
}
