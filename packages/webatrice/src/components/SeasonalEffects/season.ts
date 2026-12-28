export type SeasonalEffect = 'snow';

const DECEMBER = 11;
const JANUARY = 0;

/** The effect for the date where the viewer is: snow through December and January, nothing otherwise. */
export function seasonalEffectFor(date: Date): SeasonalEffect | null {
  const month = date.getMonth();
  return month === DECEMBER || month === JANUARY ? 'snow' : null;
}
