import { useSyncExternalStore } from 'react';

import { usePreference, usePrefersReducedMotion } from '@app/hooks';

import { seasonalEffectFor } from './season';
import Snowfall from './Snowfall';

/** Looks at the date again whenever the tab is shown, so a tab left open doesn't outlast the season. */
function subscribeToTabShown(onChange: () => void): () => void {
  document.addEventListener('visibilitychange', onChange);
  return () => document.removeEventListener('visibilitychange', onChange);
}

/** Decoration for the time of year, unless the user turned it off or their system asks for less motion. */
export default function SeasonalEffects() {
  const effect = useSyncExternalStore(subscribeToTabShown, () => seasonalEffectFor(new Date()));
  const disabled = usePreference('disableSeasonalEffects');
  const reducedMotion = usePrefersReducedMotion();
  return effect === 'snow' && !disabled && !reducedMotion ? <Snowfall /> : null;
}
