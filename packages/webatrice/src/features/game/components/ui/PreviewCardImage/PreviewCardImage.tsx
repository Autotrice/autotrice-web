import { useEffect, useState, type CSSProperties } from 'react';
import { CardImage, FoilLayer } from '@app/components';
import type { FoilFinish } from '@app/types';
import { usePreference } from '@app/hooks';
import { lookupCardsCached } from '@app/services';

function useLandscapeCard(name: string | undefined): boolean {
  const [landscape, setLandscape] = useState<{ name: string; value: boolean } | null>(null);
  useEffect(() => {
    if (!name) {
      return;
    }
    const controller = new AbortController();
    lookupCardsCached([name], controller.signal)
      .then((results) => {
        if (!controller.signal.aborted) {
          setLandscape({ name, value: !!results.get(name)?.landscape });
        }
      })
      .catch(() => {});
    return () => {
      controller.abort();
    };
  }, [name]);
  return !!name && landscape?.name === name && landscape.value;
}

interface PreviewCardImageProps {
  /** Null draws the plain card with its name. */
  src: string | null;
  name?: string;
  className?: string;
  style?: CSSProperties;
  /** The card's foil finish, laid over the image; absent for non-foil. */
  foil?: FoilFinish;
  /**
   * `auto` (default) turns a sideways-layout card's art a quarter so it reads upright, in a landscape frame.
   * `portrait` keeps the portrait card frame: the inspector's column is portrait-shaped, so a landscape
   * frame does not fit it (#1752).
   */
  orientation?: 'auto' | 'portrait';
}

export default function PreviewCardImage({
  src, name, className, style, foil, orientation = 'auto',
}: PreviewCardImageProps) {
  const autoRotate = usePreference('autoRotateSidewaysLayoutCards');
  const sideways = useLandscapeCard(autoRotate && orientation !== 'portrait' ? name : undefined);
  const foilLayer = foil && <FoilLayer finish={foil} style={{ borderRadius: style?.borderRadius }} />;

  const contain = orientation === 'portrait' ? { objectFit: 'contain' as const } : {};
  if (!sideways && !foil) {
    return (
      <CardImage
        src={src}
        name={name}
        draggable={false}
        className={className}
        style={{ ...style, aspectRatio: '5 / 7', ...contain }}
      />
    );
  }
  if (!sideways) {
    // The foil layer needs a positioned box the image's size, so the box takes the sizing and the image fills it.
    return (
      <span className={`relative block ${className ?? ''}`} style={{ ...style, aspectRatio: '5 / 7' }} data-foil-preview>
        <CardImage
          src={src}
          name={name}
          draggable={false}
          className="block h-full w-full"
          style={{ borderRadius: style?.borderRadius, imageRendering: style?.imageRendering, ...contain }}
        />
        {foilLayer}
      </span>
    );
  }
  return (
    <div
      className={`relative overflow-hidden ${className ?? ''}`}
      style={{ ...style, aspectRatio: '7 / 5' }}
      data-sideways
    >
      <CardImage
        src={src}
        name={name}
        draggable={false}
        className="absolute left-1/2 top-1/2 max-w-none"
        style={{
          width: `${(5 / 7) * 100}%`,
          height: `${(7 / 5) * 100}%`,
          transform: 'translate(-50%, -50%) rotate(90deg)',
          imageRendering: style?.imageRendering,
        }}
      />
      {foilLayer}
    </div>
  );
}
