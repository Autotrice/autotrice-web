import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { cx } from '@app/utils';
import { parseArtCropUrl, peekArtist, requestArtist } from '@app/services';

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
  const [resolved, setResolved] = useState<{ id: string; face: string; artist: string | null }>();
  useEffect(() => {
    if (!id || !face || peekArtist({ id, face }) !== undefined) {
      return;
    }
    let active = true;
    void requestArtist({ id, face }).then((artist) => {
      if (active) {
        setResolved({ id, face, artist });
      }
    });
    return () => {
      active = false;
    };
  }, [id, face]);
  if (!id || !face) {
    return null;
  }
  const cached = peekArtist({ id, face });
  const fetched = resolved?.id === id && resolved.face === face ? resolved.artist : null;
  const artist = cached !== undefined ? cached : fetched;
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
