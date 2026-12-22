import { useTranslation } from 'react-i18next';

import { usePendingTargetContext } from '../PendingTargetContext';

export default function PendingTargetAnnouncer() {
  const { t } = useTranslation();
  const { pending } = usePendingTargetContext();
  let message = '';
  if (pending) {
    const name = pending.source.name || t('PendingTargetAnnouncer.thisCard');
    if (pending.kind === 'arrow') {
      const details = pending.max > 1
        ? t('PendingTargetAnnouncer.arrowRange', { name, picked: pending.picked, min: pending.min, max: pending.max })
        : t('PendingTargetAnnouncer.arrow', { name });
      const prompt = pending.targets?.promptText?.trim();
      message = prompt ? t('PendingTargetAnnouncer.arrowWithPrompt', { prompt, details }) : details;
    } else {
      message = t('PendingTargetAnnouncer.attach', { name });
    }
  }
  return (
    <div aria-live="polite" className="sr-only">
      {message}
    </div>
  );
}
