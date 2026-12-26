import { isFieldSet } from '@bufbuild/protobuf';
import { Gamepad2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { ServerInfo_PlayerPropertiesSchema, type ServerInfo_PlayerProperties } from '@autotrice/sockatrice/generated';

/** Marks, wherever players are listed, one whose turn another player controls (CR 722). */
export default function TurnControlBadge({ properties }: { properties: ServerInfo_PlayerProperties }) {
  const { t } = useTranslation();
  if (!isFieldSet(properties, ServerInfo_PlayerPropertiesSchema.field.turnControllerId)) {
    return null;
  }
  return (
    <span
      data-testid="turn-control-badge"
      title={t('TurnControl.badgeTitle')}
      className={
        'inline-flex shrink-0 items-center gap-0.5 rounded-full border border-warning/60 bg-warning/10 px-1.5 py-px '
        + 'text-[9.5px] font-bold uppercase tracking-wide text-warning'
      }
    >
      <Gamepad2 size={9} aria-hidden />
      {t('TurnControl.badge')}
    </span>
  );
}
