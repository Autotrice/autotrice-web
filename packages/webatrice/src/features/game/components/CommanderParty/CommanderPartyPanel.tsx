import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronDown, ChevronLeft, ChevronRight, Minus, PartyPopper, Plus } from 'lucide-react';

import { games } from '@autotrice/data';
import { SectionLabel } from '@app/components';
import { useAppSelector } from '@app/store';
import { cx } from '@app/utils';

import { useLocalIdentity } from '../../hooks/useLocalIdentity';
import { useGameId } from '../ui/GameIdContext';
import { useGameActionsLocked } from '../ui/GameReadOnlyContext';
import { GAME_FOCUS_RING } from '../ui/focusRing';
import { useCommanderPartyCommands } from '../ui/GameBoardCell/useCommanderPartyCommands';

const chipClass = cx(
  'flex h-6 min-w-6 shrink-0 items-center justify-center rounded-ui-sm border border-border-subtle bg-bg-elevated',
  'px-1 text-[11.5px] tabular-nums text-text-primary',
);
const stepButtonClass = cx(
  'flex h-6 w-6 shrink-0 items-center justify-center rounded-ui-sm border border-border-subtle bg-bg-elevated',
  'text-text-secondary hover:border-accent hover:text-text-primary board-motion transition-colors',
  'disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-border-subtle disabled:hover:text-text-secondary',
  GAME_FOCUS_RING,
);
const sectionClass = 'flex flex-col gap-1.5 border-t border-border-subtle pt-2.5';
const selectClass =
  'h-6 min-w-0 flex-1 rounded-ui-sm border border-border-control bg-bg-sunken px-1 text-[11.5px] text-text-primary';
const selectDisabledClass = `${selectClass} disabled:opacity-60`;
const takeButtonClass =
  'shrink-0 rounded-ui-sm border border-accent/50 px-1.5 py-0.5 text-[10.5px] font-medium text-text-primary hover:bg-accent/10';
const cardChipClass = 'shrink-0 rounded-full bg-bg-elevated px-1.5 text-[10.5px] text-text-secondary';

/**
 * The Commander Party play aid for one game, shown as a dock tab: the party card
 * picked (or pickable) by the local player, the shared board's position, the
 * table's counters and each player's status and counters. Everything is driven
 * by the server's state; this panel never keeps its own copy.
 */
export default function CommanderPartyPanel() {
  const { t } = useTranslation();
  const gameId = useGameId();
  const readOnly = useGameActionsLocked();
  const { localPlayerId, isSpectator, isJudge } = useLocalIdentity();
  const commands = useCommanderPartyCommands();
  const [showCardText, setShowCardText] = useState(true);

  const party = useAppSelector((state) =>
    gameId != null ? games.Selectors.getGame(state, gameId)?.commanderParty : undefined,
  );
  const seated = useAppSelector((state) => (gameId != null ? games.Selectors.getSeatedPlayers(state, gameId) : undefined));
  const started = useAppSelector((state) => (gameId != null ? games.Selectors.getGame(state, gameId)?.started ?? false : false));
  const localConceded = useAppSelector((state) =>
    gameId != null && localPlayerId != null
      ? games.Selectors.getPlayer(state, gameId, localPlayerId)?.properties.conceded ?? false
      : false,
  );

  if (!party || !party.rulesetId) {
    return null;
  }
  const canAct = !readOnly && !isSpectator && started && !localConceded && commands != null;
  const myEntry = party.players.find((player) => player.playerId === localPlayerId);
  const myCard = party.cards.find((card) => card.cardId === myEntry?.cardId);
  const currentSpace = party.spaces[party.position];
  const nameOf = (playerId: number) => {
    const player = seated?.find((entry) => entry.properties.playerId === playerId);
    return player?.properties.userInfo?.name ?? t('GameLog.player.number', { id: playerId });
  };
  const valueOf = (list: typeof party.counters, key: string, fallback: number) =>
    list.find((counter) => counter.key === key)?.value ?? fallback;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto p-3 text-[12px]">
      <header className="flex items-start gap-2">
        <PartyPopper size={16} className="mt-0.5 shrink-0 text-accent" aria-hidden />
        <div className="min-w-0">
          <h2 className="text-[13px] font-semibold text-text-primary">{party.name}</h2>
          {party.summary && <p className="text-[11.5px] leading-snug text-text-muted">{party.summary}</p>}
        </div>
      </header>

      {myCard ? (
        <section className={sectionClass} aria-label={t('CommanderParty.section.myCard')}>
          <SectionLabel>{t('CommanderParty.section.myCard')}</SectionLabel>
          <button
            type="button"
            onClick={() => setShowCardText((shown) => !shown)}
            aria-expanded={showCardText}
            className={cx('flex items-center gap-1.5 rounded-ui-sm bg-accent/10 px-2 py-1.5 text-left', GAME_FOCUS_RING)}
          >
            <span className="text-[12.5px] font-semibold text-text-primary">{myCard.name}</span>
            {myCard.subtitle && <span className="text-[11px] text-text-muted">{myCard.subtitle}</span>}
            <ChevronDown
              size={13}
              aria-hidden
              className={cx('ml-auto shrink-0 text-text-muted board-motion transition-transform', !showCardText && '-rotate-90')}
            />
          </button>
          {showCardText && (
            <p className="whitespace-pre-line px-2 text-[11.5px] leading-snug text-text-secondary">{myCard.text}</p>
          )}
        </section>
      ) : (
        canAct && party.cards.length > 0 && (
          <section className={sectionClass} aria-label={t('CommanderParty.section.chooseCard')}>
            <SectionLabel>{t('CommanderParty.section.chooseCard')}</SectionLabel>
            <p className="text-[11.5px] text-text-muted">{t('CommanderParty.chooseHint')}</p>
            <div className="flex flex-col gap-1">
              {party.cards.map((card) => (
                <button
                  key={card.cardId}
                  type="button"
                  onClick={() => commands?.chooseCard(card.cardId)}
                  className={cx(
                    'flex flex-col rounded-ui-sm border border-border-subtle bg-bg-elevated px-2 py-1.5 text-left',
                    'hover:border-accent board-motion transition-colors',
                    GAME_FOCUS_RING,
                  )}
                >
                  <span className="flex items-baseline gap-1.5">
                    <span className="text-[12.5px] font-semibold text-text-primary">{card.name}</span>
                    {card.subtitle && <span className="text-[11px] text-text-muted">{card.subtitle}</span>}
                  </span>
                  <span className="line-clamp-2 text-[11px] leading-snug text-text-secondary">{card.text}</span>
                </button>
              ))}
            </div>
          </section>
        )
      )}

      {party.spaces.length > 0 && (
        <section className={sectionClass} aria-label={party.boardName || t('CommanderParty.section.board')}>
          <div className="flex items-center gap-1.5">
            <SectionLabel>{party.boardName || t('CommanderParty.section.board')}</SectionLabel>
            {party.positionEnabled && !party.positionPerPlayer && (
              <span className="ml-auto text-[10.5px] uppercase tracking-wide text-text-muted">
                {party.positionLabel} {party.position + 1}/{party.spaces.length}
              </span>
            )}
          </div>
          {party.setup && (
            <details className="text-[11px] text-text-muted">
              <summary className="cursor-pointer select-none">{t('CommanderParty.board.setup')}</summary>
              <p className="mt-1 whitespace-pre-line leading-snug">{party.setup}</p>
            </details>
          )}
          {party.positionEnabled && !party.positionPerPlayer && (
            <>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  className={stepButtonClass}
                  aria-label={t('CommanderParty.board.previous')}
                  disabled={!canAct}
                  onClick={() => commands?.advancePosition(-1)}
                >
                  <ChevronLeft size={14} />
                </button>
                <div className="min-w-0 flex-1 rounded-ui-sm border border-accent/50 bg-accent/10 px-2 py-1">
                  <span className="block truncate text-[12.5px] font-semibold text-text-primary">
                    {currentSpace?.name ?? t('CommanderParty.board.empty')}
                  </span>
                </div>
                <button
                  type="button"
                  className={stepButtonClass}
                  aria-label={t('CommanderParty.board.next')}
                  disabled={!canAct}
                  onClick={() => commands?.advancePosition(1)}
                >
                  <ChevronRight size={14} />
                </button>
              </div>
              {currentSpace?.text && (
                <p className="whitespace-pre-line text-[11.5px] leading-snug text-text-secondary">
                  {currentSpace.text}
                  {!currentSpace.documented && (
                    <span className="ml-1 text-[10px] uppercase tracking-wide text-warning">{t('CommanderParty.summaryOnly')}</span>
                  )}
                </p>
              )}
              {canAct && (
                <label className="flex items-center gap-1.5 text-[11px] text-text-muted">
                  <span className="shrink-0">{t('CommanderParty.board.jump')}</span>
                  <select
                    value={party.position}
                    onChange={(e) => commands?.setPosition(Number(e.target.value))}
                    className={selectClass}
                  >
                    {party.spaces.map((space, index) => (
                      <option key={space.spaceId} value={index}>{space.name}</option>
                    ))}
                  </select>
                </label>
              )}
            </>
          )}
          {!party.positionEnabled && (
            <ul className="flex flex-col gap-1">
              {party.spaces.map((space) => (
                <li key={space.spaceId} className="rounded-ui-sm bg-bg-elevated/60 px-2 py-1">
                  <span className="text-[12px] font-semibold text-text-primary">{space.name}</span>
                  {!space.documented && (
                    <span className="ml-1 text-[10px] uppercase tracking-wide text-warning">{t('CommanderParty.summaryOnly')}</span>
                  )}
                  <p className="whitespace-pre-line text-[11px] leading-snug text-text-secondary">{space.text}</p>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {party.counterDefs.some((def) => !def.perPlayer) && (
        <section className={sectionClass} aria-label={t('CommanderParty.section.sharedCounters')}>
          <SectionLabel>{t('CommanderParty.section.sharedCounters')}</SectionLabel>
          {party.counterDefs.filter((def) => !def.perPlayer).map((def) => {
            const value = valueOf(party.counters, def.key, def.initial);
            return (
              <div key={def.key} className="flex items-center gap-1.5">
                <span className="min-w-0 flex-1 truncate text-[11.5px] text-text-secondary">{def.label}</span>
                <button type="button" className={stepButtonClass} aria-label={t('CommanderParty.counter.minus', { name: def.label })}
                  disabled={!canAct || value <= def.min} onClick={() => commands?.changeCounter(def.key, -1)}>
                  <Minus size={12} />
                </button>
                <span className={chipClass}>{value}</span>
                <button type="button" className={stepButtonClass} aria-label={t('CommanderParty.counter.plus', { name: def.label })}
                  disabled={!canAct || value >= def.max} onClick={() => commands?.changeCounter(def.key, 1)}>
                  <Plus size={12} />
                </button>
                {def.movesTo && myEntry && (
                  <button
                    type="button"
                    className={takeButtonClass}
                    disabled={!canAct || value <= 0}
                    onClick={() => commands?.moveCounters(def.key, def.movesTo, myEntry.playerId, -1)}
                  >
                    {t('CommanderParty.counter.takeAll')}
                  </button>
                )}
              </div>
            );
          })}
        </section>
      )}

      <section className={sectionClass} aria-label={t('CommanderParty.section.players')}>
        <SectionLabel>{t('CommanderParty.section.players')}</SectionLabel>
        <ul className="flex flex-col gap-1.5">
          {party.players.map((entry) => {
            const card = party.cards.find((c) => c.cardId === entry.cardId);
            const isMe = entry.playerId === localPlayerId;
            const mayEdit = canAct && (isMe || isJudge);
            return (
              <li key={entry.playerId} className="rounded-ui-sm border border-border-subtle px-2 py-1.5">
                <div className="flex items-center gap-1.5">
                  <span className={cx('min-w-0 flex-1 truncate text-[12px] font-medium', isMe ? 'text-accent' : 'text-text-primary')}>
                    {nameOf(entry.playerId)}
                  </span>
                  {card && <span className={cardChipClass}>{card.name}</span>}
                </div>
                {party.positionPerPlayer && party.spaces.length > 0 && (
                  <div className="mt-1 flex items-center gap-1.5">
                    <span className="shrink-0 text-[11px] text-text-muted">{party.positionLabel}</span>
                    <button type="button" className={stepButtonClass} aria-label={t('CommanderParty.board.previous')}
                      disabled={!mayEdit} onClick={() => commands?.advancePosition(-1, entry.playerId)}>
                      <ChevronLeft size={12} />
                    </button>
                    <select
                      value={Math.max(0, entry.position)}
                      disabled={!mayEdit}
                      title={party.spaces[Math.max(0, entry.position)]?.text}
                      onChange={(e) => commands?.setPosition(Number(e.target.value), entry.playerId)}
                      className={selectDisabledClass}
                    >
                      {party.spaces.map((space, index) => (
                        <option key={space.spaceId} value={index}>{space.name}</option>
                      ))}
                    </select>
                    <button type="button" className={stepButtonClass} aria-label={t('CommanderParty.board.next')}
                      disabled={!mayEdit} onClick={() => commands?.advancePosition(1, entry.playerId)}>
                      <ChevronRight size={12} />
                    </button>
                  </div>
                )}
                {party.statusDefs.length > 0 && (
                  <label className="mt-1 flex items-center gap-1.5">
                    <span className="sr-only">{t('CommanderParty.status.label', { player: nameOf(entry.playerId) })}</span>
                    <select
                      value={entry.statusId}
                      disabled={!mayEdit}
                      onChange={(e) => commands?.setStatus(entry.playerId, e.target.value)}
                      className={selectDisabledClass}
                    >
                      <option value="">{t('CommanderParty.status.none')}</option>
                      {party.statusDefs.map((status) => (
                        <option key={status.statusId} value={status.statusId}>{status.label}</option>
                      ))}
                    </select>
                  </label>
                )}
                {party.counterDefs.filter((def) => def.perPlayer).map((def) => {
                  const value = valueOf(entry.counters, def.key, def.initial);
                  return (
                    <div key={def.key} className="mt-1 flex items-center gap-1.5">
                      <span className="min-w-0 flex-1 truncate text-[11px] text-text-muted">{def.label}</span>
                      <button type="button" className={stepButtonClass} aria-label={t('CommanderParty.counter.minus', { name: def.label })}
                        disabled={!mayEdit || value <= def.min} onClick={() => commands?.changePlayerCounter(entry.playerId, def.key, -1)}>
                        <Minus size={12} />
                      </button>
                      <span className={chipClass}>{value}</span>
                      <button type="button" className={stepButtonClass} aria-label={t('CommanderParty.counter.plus', { name: def.label })}
                        disabled={!mayEdit || value >= def.max} onClick={() => commands?.changePlayerCounter(entry.playerId, def.key, 1)}>
                        <Plus size={12} />
                      </button>
                    </div>
                  );
                })}
                {entry.counters.filter((counter) => !party.counterDefs.some((d) => d.key === counter.key && d.perPlayer)).length > 0 && (
                  <div className="mt-1 flex flex-wrap items-center gap-1">
                    {entry.counters
                      .filter((counter) => !party.counterDefs.some((d) => d.key === counter.key && d.perPlayer))
                      .map((counter) => (
                        <span key={counter.key} className={chipClass}>
                          {counter.key}: {counter.value}
                        </span>
                      ))}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      {readOnly && <p className="text-[11px] text-text-muted">{t('CommanderParty.readOnly')}</p>}
    </div>
  );
}
