import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import { cx } from '@app/utils';

import { DecisionDockItem } from '../../ActionRail/DecisionDock';
import PromptCard from '../../../dialogs/ServerPromptDialog/PromptCard';
import { PROMPT_BUTTON, PROMPT_OPTION } from '../../../dialogs/ServerPromptDialog/promptStyles';
import { GAME_FOCUS_RING } from '../focusRing';
import { formatAbilityCost, type TapAbilityChoiceRequest } from './useTapActivatedAbility';

export interface TapAbilityChoiceDialogProps {
  choice: TapAbilityChoiceRequest;
  remainingCount: number;
  onChoose: (abilityIndex: number) => void;
  onDismiss: () => void;
  onDismissAll: () => void;
}

export default function TapAbilityChoiceDialog(props: TapAbilityChoiceDialogProps) {
  return (
    <DecisionDockItem
      order={1}
      pendingCount={props.remainingCount}
      playerInitiated
      fallbackClassName="flex w-full max-w-md flex-col items-center"
    >
      <TapAbilityChoiceCard {...props} />
    </DecisionDockItem>
  );
}

function TapAbilityChoiceCard({
  choice,
  remainingCount,
  onChoose,
  onDismiss,
  onDismissAll,
}: TapAbilityChoiceDialogProps) {
  const { t } = useTranslation();
  const firstBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    firstBtnRef.current?.focus();
  }, [choice]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey) {
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onDismiss();
        return;
      }
      const num = Number(e.key);
      if (Number.isInteger(num) && num >= 1 && num <= choice.abilities.length) {
        e.preventDefault();
        e.stopPropagation();
        onChoose(choice.abilities[num - 1].index);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [choice, onChoose, onDismiss]);

  const title = t('TapAbilityChoiceDialog.title', { card: choice.cardName });
  const subtitle = choice.abilities.length > 1
    ? t('TapAbilityChoiceDialog.chooseMany')
    : t('TapAbilityChoiceDialog.chooseOne');

  return (
    <PromptCard
      title={title}
      subtitle={subtitle}
      testId="tap-ability-choice-dialog"
      className="max-w-md"
      footer={(
        <>
          {remainingCount > 1 && (
            <button type="button" onClick={onDismissAll} className={PROMPT_BUTTON}>
              {t('TapAbilityChoiceDialog.skipAll')}
            </button>
          )}
          <button type="button" onClick={onDismiss} className={PROMPT_BUTTON}>
            {t('TapAbilityChoiceDialog.justTap')}
          </button>
        </>
      )}
    >
      <div className="flex flex-col gap-2">
        {choice.abilities.map((ability, idx) => {
          const costLabel = formatAbilityCost(ability.cost);
          const description = ability.text || costLabel || String(ability.index);
          return (
            <button
              key={ability.index}
              ref={idx === 0 ? firstBtnRef : undefined}
              type="button"
              onClick={() => onChoose(ability.index)}
              className={cx('flex items-start gap-2.5 px-3 py-2', PROMPT_OPTION, GAME_FOCUS_RING)}
            >
              <kbd className="mt-0.5 shrink-0 rounded bg-bg-sunken px-1.5 py-0.5 font-mono text-[10px] text-text-muted">
                {idx + 1}
              </kbd>
              <div className="min-w-0 flex-1">
                {costLabel && (
                  <span className={cx(
                    'mr-1.5 inline-block rounded bg-bg-elevated px-1.5 py-0.5 font-mono text-[11px]',
                    'font-semibold text-accent',
                  )}>
                    {costLabel}
                  </span>
                )}
                <span className="text-xs leading-snug text-text-primary">{description}</span>
              </div>
            </button>
          );
        })}
      </div>
    </PromptCard>
  );
}
