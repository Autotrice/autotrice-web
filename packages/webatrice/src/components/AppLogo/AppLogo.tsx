import { useEffect, useState } from 'react';
import { useAppIcon } from '@app/hooks';
import { Images } from '@app/images';

export interface AppLogoProps {
  className?: string;
}

/**
 * The site's logo: the icon the server's admin configured (or the player's own custom icon) when there is one, else
 * the built-in Autotrice logo. The same icon the browser tab and the card placeholder use (#397), so changing it on
 * Administration changes it everywhere. A broken icon falls back to the built-in logo.
 */
export default function AppLogo({ className }: AppLogoProps) {
  const { src } = useAppIcon();
  const [errored, setErrored] = useState(false);
  useEffect(() => {
    setErrored(false);
  }, [src]);
  const shown = src && !errored ? src : Images.Logo;
  return (
    <img
      src={shown}
      alt=""
      data-testid="app-logo"
      className={['object-contain', className].filter(Boolean).join(' ')}
      onError={shown === Images.Logo ? undefined : () => setErrored(true)}
    />
  );
}
