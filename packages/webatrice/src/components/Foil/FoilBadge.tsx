import { useTranslation } from 'react-i18next';
import { Sparkles } from 'lucide-react';

import type { FoilFinish } from '@app/types';

import { FOIL_FINISH_KEYS } from './foilLabels';
import './Foil.css';

/** A small mark beside a card's name that says it is foil; its tooltip names the finish. */
export function FoilBadge({ finish, className = '' }: { finish: FoilFinish; className?: string }) {
  const { t } = useTranslation();
  const label = t(FOIL_FINISH_KEYS[finish]);
  return (
    <span role="img" aria-label={label} title={label} className={`foil-badge ${className}`}>
      <Sparkles size={10} strokeWidth={2.5} aria-hidden />
    </span>
  );
}
