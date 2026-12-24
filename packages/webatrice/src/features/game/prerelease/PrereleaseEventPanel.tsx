import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { generatePath, useNavigate } from 'react-router-dom';
import { create } from '@bufbuild/protobuf';
import { ArrowRight, Eye, Loader2, PackageOpen, Pencil, Play } from 'lucide-react';

import { Button } from '@app/components';
import { LocalPrereleaseLink } from '@app/feature-widgets/arena-events';
import { games } from '@autotrice/data';
import { useWebClient } from '@autotrice/data/react';
import type { PrereleasePoolEntry } from '@autotrice/sockatrice';
import { Response_ResponseCode, ServerInfo_GameSchema } from '@autotrice/sockatrice/generated';
import { useJoinGame, useNavigateOnGameJoined } from '@app/hooks';
import { useAppSelector } from '@app/store';
import { RouteEnum } from '@app/types';

import { useCurrentGame } from '../hooks/useCurrentGame';

/** Decks page parameters that open the event's kit (kept in step with features/decks/Decks.tsx). */
const PRERELEASE_EVENT_PARAM = 'prereleaseEvent';
const RETURN_GAME_PARAM = 'game';
const SEALED_COMMANDER_PARAM = 'sealedCommander';

const HEADING_CLASS = 'text-xs font-semibold uppercase tracking-widest text-text-muted text-center';
const CELL = 'px-2 py-1.5';

const percent = (value: number) => `${Math.round(value * 1000) / 10}%`;

const NUMBER_INPUT = 'w-12 rounded-md border border-border-subtle bg-bg-elevated px-1.5 py-0.5 text-sm text-text-primary';
const SELECT_INPUT = 'rounded-md border border-border-subtle bg-bg-elevated px-1.5 py-0.5 text-sm text-text-primary';

interface ResultDraft { table: number; winsA: number; winsB: number; draws: number; winner?: string; draw?: boolean }
const RESULT_FIELDS = ['winsA', 'winsB', 'draws'] as const;
type ResultField = typeof RESULT_FIELDS[number];

/** The players of a table: the pod list, or the two fields of a 1v1 prerelease table. */
function tablePlayers(table: { players: string[]; playerA: string; playerB: string }): string[] {
  if (table.players.length > 0) {
    return table.players;
  }
  return [table.playerA, table.playerB].filter((name) => name !== '');
}

/** One line for a table's players: "A vs B", or "A vs B vs C vs D" in a pod. */
function tableLabel(names: readonly string[]): string {
  return names.join(' vs ');
}

/** Host only: records or corrects a Commander pod's result: its winner, or a draw (webatrice#269). */
function PodResultEditor({
  draft, players, saving, onChange, onSave, onCancel,
}: {
  draft: ResultDraft;
  players: readonly string[];
  saving: boolean;
  onChange: (draft: ResultDraft) => void;
  onSave: () => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const value = draft.draw ? '' : (draft.winner ?? players[0] ?? '');
  return (
    <div
      className="flex flex-wrap items-center gap-2 py-1"
      role="group"
      aria-label={t('PrereleaseEventPanel.result.label', { table: draft.table })}
    >
      <label className="flex items-center gap-1 text-xs text-text-muted">
        {t('PrereleaseEventPanel.result.winner')}
        <select
          className={SELECT_INPUT}
          value={value}
          disabled={draft.draw}
          onChange={(e) => onChange({ ...draft, winner: e.target.value, draw: false })}
        >
          {players.map((name) => <option key={name} value={name}>{name}</option>)}
        </select>
      </label>
      <label className="flex items-center gap-1 text-xs text-text-muted">
        <input
          type="checkbox"
          checked={draft.draw === true}
          onChange={(e) => onChange({ ...draft, draw: e.target.checked })}
        />
        {t('PrereleaseEventPanel.result.draw')}
      </label>
      <Button size="sm" onClick={onSave} disabled={saving}>{t('PrereleaseEventPanel.result.save')}</Button>
      <Button size="sm" onClick={onCancel}>{t('Common.action.cancel')}</Button>
    </div>
  );
}

/** Host only: records or corrects one table's result for the current round (webatrice#269). */
function ResultEditor({
  draft, playerA, playerB, saving, onChange, onSave, onCancel,
}: {
  draft: ResultDraft;
  playerA: string;
  playerB: string;
  saving: boolean;
  onChange: (draft: ResultDraft) => void;
  onSave: () => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const labels: Record<ResultField, string> = {
    winsA: t('PrereleaseEventPanel.result.wins', { name: playerA }),
    winsB: t('PrereleaseEventPanel.result.wins', { name: playerB }),
    draws: t('PrereleaseEventPanel.result.draws'),
  };
  const field = (key: ResultField, label: string) => (
    <label key={key} className="flex items-center gap-1 text-xs text-text-muted">
      {label}
      <input
        type="number"
        min={0}
        max={3}
        value={draft[key]}
        onChange={(e) => onChange({ ...draft, [key]: Math.max(0, Math.min(3, Number(e.target.value) || 0)) })}
        className={NUMBER_INPUT}
      />
    </label>
  );
  return (
    <div
      className="flex flex-wrap items-center gap-2 py-1"
      role="group"
      aria-label={t('PrereleaseEventPanel.result.label', { table: draft.table })}
    >
      {RESULT_FIELDS.map((key) => field(key, labels[key]))}
      <Button size="sm" onClick={onSave} disabled={saving}>{t('PrereleaseEventPanel.result.save')}</Button>
      <Button size="sm" onClick={onCancel}>{t('Common.action.cancel')}</Button>
    </div>
  );
}

/** The round clock sent with the pairings: display only, the host still ends the round. */
function RoundClock({ endsAt }: { endsAt: number }) {
  const { t } = useTranslation();
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    if (endsAt <= 0) {
      return;
    }
    const id = window.setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000);
    return () => window.clearInterval(id);
  }, [endsAt]);
  if (endsAt <= 0) {
    return null;
  }
  const left = Math.max(0, endsAt - now);
  if (left === 0) {
    return <p role="timer" className="text-xs font-semibold text-warning">{t('PrereleaseEventPanel.timeUp')}</p>;
  }
  return (
    <p role="timer" className="text-xs text-text-muted">
      {t('PrereleaseEventPanel.timeLeft', { minutes: Math.floor(left / 60), seconds: String(left % 60).padStart(2, '0') })}
    </p>
  );
}

/**
 * The lobby of a prerelease event (webatrice#268). The event lobby never starts: players open their kit and build a
 * deck from here, the host starts each round, and every player is sent on to their own match table.
 */
export function PrereleaseEventPanel({ gameId }: { gameId: number }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const webClient = useWebClient();
  const { game, localPlayer, isHost } = useCurrentGame(gameId);
  const join = useJoinGame();
  useNavigateOnGameJoined();
  const [starting, setStarting] = useState(false);
  const [startRefusal, setStartRefusal] = useState<number | null>(null);
  const [poolText, setPoolText] = useState<string | null>(null);
  /** The server pool the editor text was built from: its printings are kept for unchanged names. */
  const poolEntries = useRef<PrereleasePoolEntry[]>([]);
  const [poolState, setPoolState] = useState<'idle' | 'sending' | 'saved' | 'failed'>('idle');
  const joinedRound = useRef(0);
  const activeGameIds = useAppSelector(games.Selectors.getActiveGameIds);
  const [draft, setDraft] = useState<ResultDraft | null>(null);
  const [savingResult, setSavingResult] = useState(false);
  const [resultFailed, setResultFailed] = useState(false);

  const roomId = game?.info.roomId ?? -1;
  // The server names an event by its lobby's game id (match games carry it as prereleaseEventId).
  const eventId = gameId;
  const sealedCommander = game?.info.sealedCommander ?? false;
  // A regular draft event: the pool comes from the draft, and the rounds wait for it.
  const draftEvent = game?.info.draftEvent ?? false;
  const draftComplete = game?.draftState?.complete ?? false;
  const eventCode = game?.info.prereleaseEventCode ?? '';
  const pairings = game?.prereleasePairings;
  const standings = game?.prereleaseStandings;
  const myName = localPlayer?.properties.userInfo?.name ?? '';
  const myTable = pairings?.tables.find((table) => myName !== '' && tablePlayers(table).includes(myName));
  const finished = standings?.finished ?? false;
  const tradingWindow = game?.tradingWindow ?? false;

  const goToTable = (tableGameId: number, asSpectator: boolean) => {
    join.beginJoin(
      roomId,
      create(ServerInfo_GameSchema, { gameId: tableGameId, roomId, maxPlayers: sealedCommander ? 4 : 2 }),
      asSpectator,
      false,
    );
  };

  // A new round sends every paired player to their table once; a bye has no game to go to. The server seats players
  // at their table itself, so this only joins someone who isn't there yet: coming back to the lobby, or reconnecting
  // into it, mustn't bounce them off to the table again.
  useEffect(() => {
    if (!pairings || !myTable || myTable.gameId <= 0 || joinedRound.current >= pairings.round || draftEvent) {
      return;
    }
    if (activeGameIds.includes(myTable.gameId)) {
      joinedRound.current = pairings.round;
      return;
    }
    joinedRound.current = pairings.round;
    goToTable(myTable.gameId, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per round, when the pairings arrive
  }, [pairings?.round, myTable?.gameId]);

  // Opening the trading window (or resuming into it) loads the player's pool once, ready to edit after trading.
  useEffect(() => {
    if (!tradingWindow || poolText !== null) {
      return;
    }
    void webClient.request.session.prereleasePoolGet(eventId).then((result) => {
      if (result.kind === 'ok') {
        poolEntries.current = result.cards;
        setPoolText(result.cards.map((c) => `${c.count ?? 1} ${c.name}`).join('\n'));
      } else {
        poolEntries.current = [];
        setPoolText('');
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per opened window
  }, [tradingWindow]);

  if (!game) {
    return null;
  }

  const startNextRound = () => {
    setStarting(true);
    setStartRefusal(null);
    void webClient.request.rooms.prereleaseNextRound(roomId, eventId).then((result) => {
      setStarting(false);
      setStartRefusal(result.ok ? null : result.responseCode);
    });
  };

  const saveResult = () => {
    if (!draft || !pairings) {
      return;
    }
    setSavingResult(true);
    setResultFailed(false);
    void webClient.request.rooms.prereleaseSetResult(roomId, sealedCommander
      ? {
        eventId,
        round: pairings.round,
        table: draft.table,
        agreedDraw: draft.draw === true,
        winners: draft.draw ? [] : [draft.winner ?? ''],
      }
      : {
        eventId,
        round: pairings.round,
        table: draft.table,
        winsA: draft.winsA,
        winsB: draft.winsB,
        draws: draft.draws,
        agreedDraw: false,
      }).then((result) => {
      setSavingResult(false);
      if (result.ok) {
        setDraft(null);
      } else {
        setResultFailed(true);
      }
    });
  };

  const openKit = () => {
    const params = new URLSearchParams({ [PRERELEASE_EVENT_PARAM]: String(eventId), [RETURN_GAME_PARAM]: String(gameId) });
    if (sealedCommander) {
      params.set(SEALED_COMMANDER_PARAM, '1');
    }
    navigate(`${generatePath(RouteEnum.DECKS)}?${params.toString()}`);
  };

  const toggleTradingWindow = () => {
    void webClient.request.rooms.prereleaseTradingWindow(roomId, eventId, !tradingWindow);
  };

  const submitTradedPool = () => {
    if (poolText === null) {
      return;
    }
    const known = new Map(poolEntries.current.map((entry) => [entry.name, entry]));
    const entries = poolText
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line !== '')
      .map((line) => {
        const match = /^(\d+)\s+(.+)$/.exec(line);
        const name = match ? match[2].trim() : line;
        const count = match ? Number(match[1]) : 1;
        // Keep the printing of a card that was already in the pool; a traded-in name has none to keep.
        return { ...(known.get(name) ?? {}), name, count };
      })
      .filter((entry) => entry.name !== '');
    setPoolState('sending');
    void webClient.request.session.prereleasePoolUpdate(eventId, entries).then((result) => {
      setPoolState(result.kind === 'ok' ? 'saved' : 'failed');
    });
  };

  const round = pairings?.round ?? 0;
  const maxRounds = pairings?.maxRounds ?? 0;
  // The server pairs whoever is seated in this lobby; round 1 needs at least two of them.
  const seatedCount = game.seatOrder.filter((id) => {
    const player = game.players[id];
    return player && !player.properties.spectator && !player.properties.judge;
  }).length;
  const needsPlayers = round === 0 && seatedCount < 2;
  const refusalText = startRefusal == null
    ? null
    : startRefusal === Response_ResponseCode.RespFunctionNotAllowed
      ? t('PrereleaseEventPanel.refused.notHost')
      : round === 0
        ? t('PrereleaseEventPanel.refused.players')
        : t('PrereleaseEventPanel.refused.roundOpen');

  return (
    <section className="border-t border-border-strong pt-6 space-y-6" aria-label={t('PrereleaseEventPanel.heading')}>
      <div className="space-y-2 text-center">
        <div className={HEADING_CLASS}>
          {draftEvent
            ? t('PrereleaseEventPanel.headingDraft')
            : sealedCommander ? t('PrereleaseEventPanel.headingCommander') : t('PrereleaseEventPanel.heading')}
        </div>
        <p className="text-sm text-text-secondary" role="status">
          {finished
            ? t('PrereleaseEventPanel.finished')
            : round === 0
              ? (draftEvent ? t('PrereleaseEventPanel.notStartedDraft') : t('PrereleaseEventPanel.notStarted'))
              : t('PrereleaseEventPanel.round', { round, max: maxRounds })}
        </p>
        {!finished && round > 0 && <RoundClock endsAt={Number(pairings?.roundEndTime ?? 0)} />}
        {eventCode !== '' && (
          <p className="text-xs text-text-muted">{t('PrereleaseEventPanel.eventCode', { code: eventCode })}</p>
        )}
        {round === 0 && !finished && (
          <p className="text-xs text-text-muted">{draftEvent
            ? (draftComplete ? t('PrereleaseEventPanel.draftDone') : t('PrereleaseEventPanel.draftFirst'))
            : t('PrereleaseEventPanel.outsideDeck')}</p>
        )}
        {round === 0 && !finished && !draftEvent && !sealedCommander && (
          <p><LocalPrereleaseLink /></p>
        )}
        <div className="flex flex-wrap items-center justify-center gap-2">
          {!finished && !draftEvent && (
            <Button size="sm" icon={<PackageOpen size={13} aria-hidden />} onClick={openKit}>
              {t('PrereleaseEventPanel.openKit')}
            </Button>
          )}
          {isHost && !finished && (
            <Button
              size="sm"
              icon={starting ? <Loader2 size={13} className="board-motion animate-spin" aria-hidden /> : <Play size={13} aria-hidden />}
              onClick={startNextRound}
              disabled={starting || needsPlayers || (draftEvent && !draftComplete)}
            >
              {t('PrereleaseEventPanel.startRound', { round: round + 1 })}
            </Button>
          )}
          {isHost && !finished && !draftEvent && (
            <Button size="sm" onClick={toggleTradingWindow}>
              {tradingWindow ? t('PrereleaseEventPanel.trading.close') : t('PrereleaseEventPanel.trading.open')}
            </Button>
          )}
        </div>
        {isHost && needsPlayers && (
          <p className="text-xs text-text-muted">{t('PrereleaseEventPanel.needsPlayers', { count: seatedCount })}</p>
        )}
        {refusalText && <p role="alert" className="text-xs text-danger">{refusalText}</p>}
        {myTable && myTable.gameId > 0 && (
          <Button size="sm" icon={<ArrowRight size={13} aria-hidden />} onClick={() => goToTable(myTable.gameId, false)}>
            {t('PrereleaseEventPanel.goToTable', { table: myTable.table })}
          </Button>
        )}
        {myTable && myTable.gameId <= 0 && (
          <p className="text-xs text-text-muted">{t('PrereleaseEventPanel.bye')}</p>
        )}
      </div>

      {tradingWindow && (
        <div className="space-y-2" aria-label={t('PrereleaseEventPanel.trading.title')}>
          <div className={HEADING_CLASS}>{t('PrereleaseEventPanel.trading.title')}</div>
          <p className="text-xs text-text-muted">{t('PrereleaseEventPanel.trading.hint')}</p>
          <textarea
            value={poolText ?? ''}
            onChange={(e) => {
              setPoolText(e.target.value);
              setPoolState('idle');
            }}
            rows={8}
            aria-label={t('PrereleaseEventPanel.trading.pool')}
            className="w-full rounded-md border border-border-subtle bg-bg-elevated px-2 py-1 font-mono text-xs text-text-primary"
          />
          <div className="flex items-center gap-2">
            <Button size="sm" onClick={submitTradedPool} disabled={poolState === 'sending' || poolText === null}>
              {t('PrereleaseEventPanel.trading.submit')}
            </Button>
            {poolState === 'saved' && <span className="text-xs text-success">{t('PrereleaseEventPanel.trading.saved')}</span>}
            {poolState === 'failed' && <span className="text-xs text-danger">{t('PrereleaseEventPanel.trading.failed')}</span>}
          </div>
        </div>
      )}

      {pairings && pairings.tables.length > 0 && (
        <div className="space-y-2">
          <div className={HEADING_CLASS}>{t('PrereleaseEventPanel.pairings', { round })}</div>
          <table className="w-full text-sm text-text-secondary">
            <thead className="text-xs text-text-muted">
              <tr>
                <th className={`${CELL} text-left`}>{t('PrereleaseEventPanel.table')}</th>
                <th className={`${CELL} text-left`}>{t('PrereleaseEventPanel.players')}</th>
                <th className={CELL}><span className="sr-only">{t('PrereleaseEventPanel.watch')}</span></th>
              </tr>
            </thead>
            <tbody>
              {pairings.tables.map((table) => {
                const names = tablePlayers(table);
                return (
                  <tr key={table.table} className={table === myTable ? 'text-text-primary font-semibold' : undefined}>
                    <td className={CELL}>{table.table}</td>
                    <td className={CELL}>
                      {names.length > 2
                        ? tableLabel(names)
                        : names.length === 2
                          ? t('PrereleaseEventPanel.versus', { a: names[0], b: names[1] })
                          : t('PrereleaseEventPanel.byeFor', { name: names[0] ?? '' })}
                    </td>
                    <td className={`${CELL} text-right whitespace-nowrap`}>
                      {!table.hasResult && names.length > 1 && (
                        <span className="mr-2 text-xs text-text-muted">{t('PrereleaseEventPanel.resultPending')}</span>
                      )}
                      {isHost && !finished && names.length > 1 && (
                        <Button
                          size="sm"
                          icon={<Pencil size={12} aria-hidden />}
                          onClick={() => {
                            setResultFailed(false);
                            setDraft(sealedCommander
                              ? { table: table.table, winsA: 0, winsB: 0, draws: 0, winner: names[0], draw: false }
                              : { table: table.table, winsA: 0, winsB: 0, draws: 0 });
                          }}
                          aria-label={t('PrereleaseEventPanel.result.edit', { table: table.table })}
                        >
                          {t('PrereleaseEventPanel.result.open')}
                        </Button>
                      )}
                      {table.gameId > 0 && table !== myTable && (
                        <Button
                          size="sm"
                          icon={<Eye size={12} aria-hidden />}
                          onClick={() => goToTable(table.gameId, true)}
                          aria-label={t('PrereleaseEventPanel.watchTable', { table: table.table })}
                        >
                          {t('PrereleaseEventPanel.watch')}
                        </Button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {draft && (() => {
            const table = pairings.tables.find((row) => row.table === draft.table);
            return table && (sealedCommander
              ? (
                <PodResultEditor
                  draft={draft}
                  players={tablePlayers(table)}
                  saving={savingResult}
                  onChange={setDraft}
                  onSave={saveResult}
                  onCancel={() => setDraft(null)}
                />
              )
              : (
                <ResultEditor
                  draft={draft}
                  playerA={table.playerA}
                  playerB={table.playerB}
                  saving={savingResult}
                  onChange={setDraft}
                  onSave={saveResult}
                  onCancel={() => setDraft(null)}
                />
              ));
          })()}
          {resultFailed && (
            <p role="alert" className="text-xs text-danger">{t('PrereleaseEventPanel.result.failed')}</p>
          )}
        </div>
      )}

      {standings && standings.standings.length > 0 && (
        <div className="space-y-2">
          <div className={HEADING_CLASS}>{t('PrereleaseEventPanel.standings')}</div>
          <table className="w-full text-sm text-text-secondary">
            <thead className="text-xs text-text-muted">
              <tr>
                <th className={`${CELL} text-left`}>#</th>
                <th className={`${CELL} text-left`}>{t('PrereleaseEventPanel.player')}</th>
                <th className={`${CELL} text-right`}>{t('PrereleaseEventPanel.points')}</th>
                <th className={`${CELL} text-right`}>{t('PrereleaseEventPanel.played')}</th>
                <th className={`${CELL} text-right`} title={t('PrereleaseEventPanel.omwTitle')}>{t('PrereleaseEventPanel.omw')}</th>
                <th className={`${CELL} text-right`} title={t('PrereleaseEventPanel.gwTitle')}>{t('PrereleaseEventPanel.gw')}</th>
                <th className={`${CELL} text-right`} title={t('PrereleaseEventPanel.ogwTitle')}>{t('PrereleaseEventPanel.ogw')}</th>
              </tr>
            </thead>
            <tbody>
              {standings.standings.map((row) => (
                <tr key={row.name} className={row.name === myName ? 'text-text-primary font-semibold' : undefined}>
                  <td className={CELL}>{row.rank}</td>
                  <td className={CELL}>
                    {row.name}
                    {row.dropped && <span className="ml-1 text-xs text-text-muted">{t('PrereleaseEventPanel.dropped')}</span>}
                  </td>
                  <td className={`${CELL} text-right`}>{row.matchPoints}</td>
                  <td className={`${CELL} text-right`}>{row.matchesPlayed}</td>
                  <td className={`${CELL} text-right`}>{percent(row.opponentMatchWinPercent)}</td>
                  <td className={`${CELL} text-right`}>{percent(row.gameWinPercent)}</td>
                  <td className={`${CELL} text-right`}>{percent(row.opponentGameWinPercent)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
