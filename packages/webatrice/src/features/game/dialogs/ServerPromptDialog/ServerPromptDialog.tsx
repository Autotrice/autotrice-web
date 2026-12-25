import { useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { Timer, X } from 'lucide-react';

import { ServerInfo_Prompt_Kind, type ServerInfo_Prompt } from '@autotrice/sockatrice/generated';

import { useDecisionDock } from '../../components/ActionRail/DecisionDock';
import { MinimisedChip, usePopupMinimise, ViewBoardButton } from '../../components/ui/MinimisablePopup/MinimisablePopup';
import { PanelResizeHandle } from '../shared/PanelResizeHandle';
import { cardPanelWidth, readCardWidthPx, useFloatingPanelGeometry } from '../shared/useFloatingPanelGeometry';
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

/** Where a prompt's resized size and dragged position are stored: card prompts and compact ones apart (#629). */
export const STORAGE_KEY = 'webatrice.serverPrompt';
export const CARDS_STORAGE_KEY = 'webatrice.serverPromptCards';
/** Above the dig reveal (layer 1): a prompt that needs an answer shows in front of it. */
const SERVER_PROMPT_LAYER = 2;
const MIN_SIZE = { w: 320, h: 160 };
/** Width of a yes/no, mode or amount prompt, and the narrowest a card prompt opens (at a 16px root font). */
const COMPACT_W = 520;
/** The body's p-4 on both sides, the panel's border and a scrollbar's room. */
const BODY_CHROME_PX = 32 + 2 + 16;
/** gap-2 between the cards of a prompt's card row. */
const CARD_GAP_PX = 8;

/**
 * Cards a prompt lays out in a row: the card options of a pick (library search, dig, scry, surveil, discard) or
 * an order. Yes/no, mode, player, amount and divide prompts have none and stay compact (#629).
 */
export function promptCardColumns(prompt: Pick<ServerInfo_Prompt, 'kind' | 'options'>): number {
  if (prompt.kind !== ServerInfo_Prompt_Kind.PICK_CARDS && prompt.kind !== ServerInfo_Prompt_Kind.ORDER_CARDS) {
    return 0;
  }
  return prompt.options.filter((option) => option.card != null || option.cardId >= 0).length;
}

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

/** The ticking countdown lives in its own leaf, so the once-a-second re-render never reaches the prompt body. */
function PromptCountdown({ secondsLeft, timeReceived }: { secondsLeft: number; timeReceived: number }) {
  const { t } = useTranslation();
  const left = usePromptCountdown(secondsLeft, timeReceived);
  if (left == null) {
    return null;
  }
  return (
    <span className="flex items-center gap-1 text-xs text-text-muted" data-testid="server-prompt-countdown">
      <Timer size={14} aria-hidden="true" />
      {t('ServerPromptDialog.secondsLeft', { count: left })}
    </span>
  );
}

/** The minimised prompt's chip, with the countdown ticking in this leaf and the waiting count passed in. */
function PromptChip({ title, secondsLeft, timeReceived, waitingCount, onRestore }: {
  title: string;
  secondsLeft: number;
  timeReceived: number;
  waitingCount: number;
  onRestore: () => void;
}) {
  const { t } = useTranslation();
  const left = usePromptCountdown(secondsLeft, timeReceived);
  const detail = [
    left != null ? t('ServerPromptDialog.secondsLeft', { count: left }) : null,
    waitingCount > 0 ? t('ServerPromptDialog.waiting', { count: waitingCount }) : null,
  ].filter(Boolean).join(' · ') || undefined;
  return <MinimisedChip title={title} detail={detail} onRestore={onRestore} />;
}

function ServerPromptPanel({ timeReceived, canCancel }: { timeReceived: number; canCancel: boolean }) {
  const { t } = useTranslation();
  const { prompt, commands, testPlayerName } = useServerPrompt();
  const [footer, setFooter] = useState<HTMLElement | null>(null);
  const { panelRef, panelStyle, dragging, onHeaderPointerDown, pinPosition } = useFloatingPanelGeometry({
    storageKey: prompt && promptCardColumns(prompt) > 0 ? CARDS_STORAGE_KEY : STORAGE_KEY,
    minSize: MIN_SIZE,
    // A card prompt opens wide enough for its cards in one row, up to min(1100px, 92vw); every prompt's height
    // follows its content up to 85vh, the body scrolling past that (#629).
    initialSize: {
      fitWidth: (panel) => cardPanelWidth({
        columns: prompt ? promptCardColumns(prompt) : 0,
        cardWidthPx: readCardWidthPx(panel),
        gapPx: CARD_GAP_PX,
        chromePx: BODY_CHROME_PX,
        minW: COMPACT_W,
      }),
    },
    openKey: prompt?.promptId,
  });
  // A multi-step prompt keeps its id and moves `step` on (each step is a new question), so the key carries both.
  // Decisions queued behind this prompt: the dock's player-initiated item stays visible beside it, the rest wait.
  const dock = useDecisionDock();
  const waitingCount = dock == null ? 0 : dock.hasPlayerInitiated ? Math.max(0, dock.count - 1) : dock.count;
  const popup = usePopupMinimise(prompt ? `${prompt.promptId}:${prompt.step}` : '', {
    layer: SERVER_PROMPT_LAYER,
    enabled: prompt != null && commands != null,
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
    <>
      {popup.minimised && (
        <PromptChip
          title={title}
          secondsLeft={prompt.secondsLeft}
          timeReceived={timeReceived}
          waitingCount={waitingCount}
          onRestore={popup.restore}
        />
      )}
      <div
        className={`fixed inset-0 ${popup.raised ? 'z-[1115]' : 'z-[1100]'} flex items-center justify-center p-6 pointer-events-none`}
        style={popup.minimised ? { display: 'none' } : undefined}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <div
          role="dialog"
          aria-label={title}
          ref={(el) => {
            panelRef.current = el;
            popup.panelRef.current = el;
          }}
          tabIndex={-1}
          className={[
            'bg-bg-surface border border-border-subtle rounded-lg shadow-glow',
            'relative flex flex-col pointer-events-auto resize overflow-hidden focus:outline-none',
          ].join(' ')}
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
              {testPlayerName !== undefined && (
                <p className="text-xs font-semibold text-warning mt-0.5" data-testid="server-prompt-test-player">
                  {t('TestPlayers.answeringAs', { name: testPlayerName })}
                </p>
              )}
              {prompt.stepCount > 1 && (
                <p className="text-xs text-text-muted mt-0.5">
                  {t('ServerPromptDialog.step', { step: prompt.step, count: prompt.stepCount })}
                </p>
              )}
            </div>
            <PromptCountdown secondsLeft={prompt.secondsLeft} timeReceived={timeReceived} />
            {waitingCount > 0 && (
              <span className="text-xs text-text-muted tabular-nums" data-testid="server-prompt-waiting" data-count={waitingCount}>
                {t('ServerPromptDialog.waiting', { count: waitingCount })}
              </span>
            )}
            <ViewBoardButton onClick={popup.minimise} />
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
            className="px-4 py-3 coarse:pr-12 border-t border-border-subtle flex flex-wrap items-center justify-end gap-2 shrink-0"
            data-testid="server-prompt-footer"
          >
            {canCancel && (
              <button type="button" className={PROMPT_BUTTON} onClick={commands.cancel}>
                {t('Common.action.cancel')}
              </button>
            )}
            <div ref={setFooter} className="contents" />
          </div>
          <PanelResizeHandle panelRef={panelRef} minSize={MIN_SIZE} onResizeStart={pinPosition} />
        </div>
      </div>
    </>,
    document.body,
  );
}
