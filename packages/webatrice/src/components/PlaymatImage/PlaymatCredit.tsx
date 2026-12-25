import { useEffect, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';

import { cx } from '@app/utils';
import { parseArtCropUrl, peekArtist, requestArtist, subscribeArtists } from '@app/services';

interface Props { src: string | null; isArtCrop: boolean }

/**
 * Scryfall's image guidelines: an `art_crop` shown without its card keeps the artist and copyright visible.
 * Nothing for art that is not Scryfall's (an art pack's, a user's own image).
 */
export default function PlaymatCredit({ src, isArtCrop }: Props) {
  const { t } = useTranslation();
  const source = isArtCrop ? parseArtCropUrl(src) : undefined;
  const id = source?.id;
  const face = source?.face;
  // A subscription, not a state set by our own request: the artist can arrive (asked for by another playmat) between
  // this render and its effect, and a check in the effect would then never show it.
  const artist = useSyncExternalStore(subscribeArtists, () => (id && face ? peekArtist({ id, face }) : undefined));
  useEffect(() => {
    if (id && face) {
      void requestArtist({ id, face });
    }
  }, [id, face]);
  if (!id || !face) {
    return null;
  }
  return (
    <span
      data-testid="playmat-credit"
      className={cx(
        'pointer-events-none absolute bottom-0.5 right-1 z-10 max-w-[80%] select-none truncate',
        'text-[10px] leading-tight text-text-muted opacity-70',
      )}
    >
      {artist ? t('PlaymatCredit.withArtist', { artist }) : t('PlaymatCredit.copyright')}
    </span>
  );
}
