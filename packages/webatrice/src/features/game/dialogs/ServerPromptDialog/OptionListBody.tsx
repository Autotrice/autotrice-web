import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { ServerInfo_Prompt } from '@cockatrice/sockatrice/generated';

import { cx } from '@app/utils';

import { parseDungeonOptionLabel, roomIdFromName, type UndercityRoomId } from '../../components/ui/Undercity/undercityData';
import { usePromptSelection } from './promptSelection';
import PromptActions from './PromptActions';
import { PROMPT_PRIMARY_BUTTON } from './promptStyles';
import { orderTypeOptions } from './typeChoiceOrder';
import UndercityPromptSection, { isUndercityPrompt } from './UndercityPromptSection';
import { useTypeChoiceOrder } from './useTypeChoiceOrder';

/** Lists longer than this get a filter box. */
export const FILTER_THRESHOLD = 8;

/** PICK_PLAYER, PICK_MODE and PICK_TEXT: a labelled list of options with min/max selection. */
export default function OptionListBody({ prompt, onAnswer }: {
  prompt: ServerInfo_Prompt;
  onAnswer: (option: number[]) => void;
}) {
  const { t } = useTranslation();
  const { selected, toggle, valid, limits } = usePromptSelection(prompt.min, prompt.max);
  const single = limits.max === 1;
  const [filter, setFilter] = useState('');
  const [hoveredOption, setHoveredOption] = useState<number | null>(null);
  const [hoveredRoom, setHoveredRoom] = useState<UndercityRoomId | null>(null);
  const undercity = isUndercityPrompt(prompt);
  const filterable = prompt.options.length > FILTER_THRESHOLD;
  const needle = filter.trim().toLowerCase();
  const counts = useTypeChoiceOrder(prompt);
  const visible = orderTypeOptions(prompt.options, counts)
    .filter(({ option }) => !filterable || needle === '' || option.label.toLowerCase().includes(needle));
  // Enter confirms only when the choice is unambiguous: a valid selection (selection survives filtering),
  // or, for a single pick, exactly one visible match.
  const onFilterKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') {
      return;
    }
    e.preventDefault();
    if (valid) {
      onAnswer([...selected]);
    } else if (single && visible.length === 1) {
      onAnswer([visible[0].index]);
    }
  };

  return (
    <div className="flex flex-col gap-3" data-testid="server-prompt-options">
      {undercity && (
        <UndercityPromptSection
          prompt={prompt}
          selected={selected}
          hoveredOption={hoveredOption}
          hoveredRoom={hoveredRoom}
          onToggleOption={toggle}
          onHoverRoom={setHoveredRoom}
        />
      )}
      {!single && (
        <p className="text-xs text-text-muted">
          {t('ServerPromptDialog.chooseRange', { min: limits.min, max: limits.max, count: selected.length })}
        </p>
      )}
      {filterable && (
        <input
          type="search"
          autoFocus
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          onKeyDown={onFilterKeyDown}
          placeholder={t('ServerPromptDialog.optionFilter')}
          aria-label={t('ServerPromptDialog.optionFilter')}
          className="rounded-md border border-border-subtle bg-bg-base px-2 py-1.5 text-sm text-text-primary"
          data-testid="server-prompt-filter"
        />
      )}
      {filterable && visible.length === 0 && (
        <p className="text-sm text-text-muted">{t('ServerPromptDialog.optionNoMatch')}</p>
      )}
      <ul className="flex flex-col gap-1" role={single ? 'radiogroup' : 'group'}>
        {visible.map(({ option, index }) => {
          const parsed = option.group?.startsWith('dungeon:') ? parseDungeonOptionLabel(option.label) : null;
          const optionRoomId = parsed ? roomIdFromName(parsed.roomName) : null;
          const isMapHovered = hoveredRoom != null && optionRoomId === hoveredRoom;
          return (
            <li
              key={index}
              data-hovered={isMapHovered ? 'true' : undefined}
              onMouseEnter={() => setHoveredOption(index)}
              onMouseLeave={() => setHoveredOption((prev) => (prev === index ? null : prev))}
            >
              <label
                className={cx(
                  'flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 hover:bg-bg-elevated',
                  isMapHovered && 'bg-bg-elevated ring-1 ring-accent/50',
                )}
              >
                <input
                  type={single ? 'radio' : 'checkbox'}
                  name="server-prompt-option"
                  checked={selected.includes(index)}
                  onChange={() => toggle(index)}
                />
                <span className="text-sm text-text-primary">
                  {parsed?.description ? (
                    <>
                      <span className="font-semibold">{parsed.roomName}</span>
                      {' \u2014 '}
                      <span className="text-text-secondary">{parsed.description}</span>
                    </>
                  ) : (
                    option.label
                  )}
                </span>
              </label>
            </li>
          );
        })}
      </ul>
      <PromptActions>
        <button type="button" className={PROMPT_PRIMARY_BUTTON} disabled={!valid} onClick={() => onAnswer([...selected])}>
          {t('ServerPromptDialog.submit')}
        </button>
      </PromptActions>
    </div>
  );
}
