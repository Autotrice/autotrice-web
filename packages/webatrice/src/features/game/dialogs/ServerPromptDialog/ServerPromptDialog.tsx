import { useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { Timer, X } from 'lucide-react';

import { ServerInfo_Prompt_Kind } from '@cockatrice/sockatrice/generated';

import { useFloatingPanelGeometry } from '../shared/useFloatingPanelGeometry';
import CardPickBody from './CardPickBody';
import ConfirmBody from './ConfirmBody';
import DivideBody from './DivideBody';
import LibrarySearchBody, { isLibrarySearch } from './LibrarySearchBody';
import NameCardBody from './NameCardBody';
import OptionListBody from './OptionListBody';
import OrderCardsBody from './OrderCardsBody';
import PickAmountsBody from './PickAmountsBody';
import PromptCardArt from './PromptCardArt';
import { PromptFooterContext } from './PromptActions';
import UnlessPayBody from './UnlessPayBody';
import { PROMPT_BUTTON } from './promptStyles';
import { usePromptCountdown, useServerPrompt } from './useServerPrompt';

const STORAGE_KEY = 'webatrice.serverPrompt';
const MIN_SIZE = { w: 320, h: 160 };
const DEFAULT_SIZE = { w: 520, h: 300 };

/**
 * Non-modal floating panel for the question a server-resolved card effect is waiting on. Shown to the player
 * who must answer (or a judge); everyone else sees the ServerPromptBanner. Cancel is always available.
 */
export default function ServerPromptDialog() {
  const { prompt, canAnswer, canCancel, commands, timeReceived } = useServerPrompt();
  if (prompt == null || commands == null || !canAnswer) {
    return null;
  }
  return <ServerPromptPanel key={prompt.promptId} timeReceived={timeReceived} canCancel={canCancel} />;
}

function ServerPromptPanel({ timeReceived, canCancel }: { timeReceived: number; canCancel: boolean }) {
  const { t } = useTranslation();
  const { prompt, commands } = useServerPrompt();
  const [footer, setFooter] = useState<HTMLElement | null>(null);
  const secondsLeft = usePromptCountdown(prompt?.secondsLeft, timeReceived);
  const { panelRef, panelStyle, dragging, onHeaderPointerDown } = useFloatingPanelGeometry({
    storageKey: STORAGE_KEY,
    minSize: MIN_SIZE,
    initialSize: DEFAULT_SIZE,
    openKey: prompt?.promptId,
  });
  if (prompt == null || commands == null) {
    return null;
  }

  const title = prompt.sourceCardName
    ? t('ServerPromptDialog.title', { card: prompt.sourceCardName })
    : t('ServerPromptDialog.titleGeneric');

  let body;
  switch (prompt.kind) {
    case ServerInfo_Prompt_Kind.CONFIRM:
      body = <ConfirmBody prompt={prompt} onAnswer={(option) => commands.answer(option)} />;
      break;
    case ServerInfo_Prompt_Kind.UNLESS_PAY:
      body = prompt.options.length >= 2
        ? <UnlessPayBody prompt={prompt} onAnswer={(option) => commands.answer(option)} />
        : <ConfirmBody prompt={prompt} onAnswer={(option) => commands.answer(option)} />;
      break;
    case ServerInfo_Prompt_Kind.PICK_TEXT:
      // No options: the answer is a typed card name. With options it keeps the list below.
      if (prompt.options.length === 0) {
        body = <NameCardBody onAnswer={commands.answerText} />;
        break;
      }
      body = <OptionListBody prompt={prompt} onAnswer={(option) => commands.answer(option)} />;
      break;
    case ServerInfo_Prompt_Kind.PICK_PLAYER:
    case ServerInfo_Prompt_Kind.PICK_MODE:
      body = <OptionListBody prompt={prompt} onAnswer={(option) => commands.answer(option)} />;
      break;
    case ServerInfo_Prompt_Kind.PICK_CARDS:
      body = isLibrarySearch(prompt)
        ? <LibrarySearchBody prompt={prompt} onAnswer={(option) => commands.answer(option)} />
        : <CardPickBody prompt={prompt} onAnswer={(option) => commands.answer(option)} />;
      break;
    case ServerInfo_Prompt_Kind.ORDER_CARDS:
      body = <OrderCardsBody prompt={prompt} onAnswer={(option) => commands.answer(option)} />;
      break;
    case ServerInfo_Prompt_Kind.DIVIDE:
      body = <DivideBody prompt={prompt} onAnswer={(option, amount) => commands.answer(option, amount)} />;
      break;
    case ServerInfo_Prompt_Kind.PICK_AMOUNTS:
      body = <PickAmountsBody prompt={prompt} onAnswer={(amounts) => commands.answer([], amounts)} />;
      break;
    default:
      // Kinds newer than this client: the server cannot be answered from here.
      body = (
        <p className="text-sm text-text-muted" data-testid="server-prompt-unsupported">
          {t('ServerPromptDialog.unsupported')}
        </p>
      );
  }

  return createPortal(
    <div
      className="fixed inset-0 z-[1100] flex items-center justify-center p-6 pointer-events-none"
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div
        role="dialog"
        aria-label={title}
        ref={panelRef}
        className="bg-bg-surface border border-border-subtle rounded-lg shadow-glow flex flex-col pointer-events-auto overflow-hidden"
        style={panelStyle}
      >
        <div
          onPointerDown={onHeaderPointerDown}
          className={[
            'px-4 py-3 border-b border-border-subtle flex items-center gap-3 shrink-0 select-none',
            dragging ? 'cursor-grabbing' : 'cursor-grab',
          ].join(' ')}
        >
          <div className="min-w-0 flex-1">
            <h2 className="font-modern text-base font-semibold text-text-primary truncate">{title}</h2>
            {prompt.stepCount > 1 && (
              <p className="text-xs text-text-muted mt-0.5">
                {t('ServerPromptDialog.step', { step: prompt.step, count: prompt.stepCount })}
              </p>
            )}
          </div>
          {secondsLeft != null && (
            <span className="flex items-center gap-1 text-xs text-text-muted" data-testid="server-prompt-countdown">
              <Timer size={14} aria-hidden="true" />
              {t('ServerPromptDialog.secondsLeft', { count: secondsLeft })}
            </span>
          )}
          {canCancel && (
            <button
              type="button"
              onClick={commands.cancel}
              className="p-1 rounded hover:bg-bg-elevated text-text-muted hover:text-text-primary"
              aria-label={t('Common.action.cancel')}
            >
              <X size={18} />
            </button>
          )}
        </div>

        <PromptFooterContext.Provider value={footer}>
          <div className="flex-1 min-h-0 overflow-auto p-4 flex flex-col gap-3" data-testid="server-prompt-scroll">
            {prompt.text && <p className="text-sm text-text-primary">{prompt.text}</p>}
            <PromptCardArt prompt={prompt} />
            {body}
          </div>
        </PromptFooterContext.Provider>

        <div
          className="px-4 py-3 border-t border-border-subtle flex flex-wrap items-center justify-end gap-2 shrink-0"
          data-testid="server-prompt-footer"
        >
          {canCancel && (
            <button type="button" className={PROMPT_BUTTON} onClick={commands.cancel}>
              {t('Common.action.cancel')}
            </button>
          )}
          <div ref={setFooter} className="contents" />
        </div>
      </div>
    </div>,
    document.body,
  );
}
