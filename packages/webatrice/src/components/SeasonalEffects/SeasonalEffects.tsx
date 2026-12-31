import { useSyncExternalStore } from 'react';

import { LoadingState, usePrefersReducedMotion, useSettings } from '@app/hooks';

import { seasonalEffectFor } from './season';
import Snowfall from './Snowfall';

/** Looks at the date again at midnight and whenever the tab is shown, so an open tab doesn't outlast the season. */
function subscribeToDate(onChange: () => void): () => void {
  let timer: ReturnType<typeof setTimeout>;
  const waitForMidnight = () => {
    const now = new Date();
    const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    timer = setTimeout(() => {
      onChange();
      waitForMidnight();
    }, midnight.getTime() - now.getTime() + 1000);
  };
  waitForMidnight();
  document.addEventListener('visibilitychange', onChange);
  return () => {
    clearTimeout(timer);
    document.removeEventListener('visibilitychange', onChange);
  };
}

/**
 * Decoration for the time of year, unless the user turned it off or their system asks for less motion.
 * `VITE_DISABLE_SEASONAL_EFFECTS=true` leaves it out of a build: the browser tests run without a GPU, where the snow
 * takes most of the processor time.
 */
export default function SeasonalEffects() {
  const effect = useSyncExternalStore(subscribeToDate, () => seasonalEffectFor(new Date()));
  // Waits for the saved settings: until then a user who turned this off would see it for a moment.
  const { status, value: settings } = useSettings();
  const wanted = status === LoadingState.READY && !settings?.disableSeasonalEffects;
  const reducedMotion = usePrefersReducedMotion();
  const allowed = import.meta.env.VITE_DISABLE_SEASONAL_EFFECTS !== 'true';
  return allowed && effect === 'snow' && wanted && !reducedMotion ? <Snowfall /> : null;
}
