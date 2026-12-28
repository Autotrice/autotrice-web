import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { create } from '@bufbuild/protobuf';
import { Loader2, PackageOpen, Play, RotateCw, Sparkles } from 'lucide-react';

import { Button } from '@app/components';
import { ArenaEventNotice } from '@app/feature-widgets/arena-events';
import { getScryfallUrlById } from '@app/services';
import { games, ScryfallImageSize } from '@autotrice/data';
import { useWebClient } from '@autotrice/data/react';
import {
  Event_DraftStartedSchema,
  Event_DraftStateSchema,
  Response_Draft_Status,
  type PrereleasePoolCard,
} from '@autotrice/sockatrice/generated';
import { useAppDispatch } from '@app/store';
import { RouteEnum } from '@app/types';

import { openCommanderPack } from '../../../feature-widgets/sealed/commanderPack';
import { boosterKindFor, openPack, seededRng } from '../../../feature-widgets/sealed/collation';
import { fetchDraftableSets, fetchSetPool, type PrereleaseSet } from '../../../feature-widgets/sealed/setPool';
import { useCurrentGame } from '../hooks/useCurrentGame';

const HEADING_CLASS = 'text-xs font-semibold uppercase tracking-widest text-text-muted text-center';
const PACKS = 3;
const PACK_SIZE = 15;

/** The Scryfall image of a pool card, by its printing id (the pool card itself carries no art). */
function cardImage(card: PrereleasePoolCard): string | undefined {
  return card.providerId ? getScryfallUrlById(card.providerId, ScryfallImageSize.Normal) : undefined;
}

function randomSeed(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0];
}

/** Shuffles a cube and cuts it into packs; every client builds its own packs from the same cube. */
function cubePacks(cube: readonly PrereleasePoolCard[], packs: number, packSize: number): PrereleasePoolCard[][] {
  const rng = seededRng(randomSeed());
  const shuffled = [...cube];
  for (let i = shuffled.length - 1; i > 0; --i) {
    const j = Math.floor(rng() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return Array.from({ length: packs }, (_, pack) => shuffled.slice(pack * packSize, (pack + 1) * packSize));
}

function clock(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

/** A pasted cube list: one card per line, or "4 Sol Ring"; blank lines and # comments are skipped. */
export function parseCube(text: string, cap = 2000): { name: string }[] {
  const out: { name: string }[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#') || out.length >= cap) {
      continue;
    }
    const match = /^(\d+)\s+(.+)$/.exec(line);
    const count = Math.min(match ? Number(match[1]) : 1, cap - out.length);
    const name = (match ? match[2] : line).trim();
    for (let i = 0; i < count && name; i++) {
      out.push({ name });
    }
  }
  return out;
}

/**
 * The draft of a Draft Commander game: the host starts it with a set or a cube, every seated client collates
 * its packs and submits them, then players pick and pass until the pools are done. Afterwards everyone builds a
 * Commander deck from their pool and the lobby starts one Commander pod.
 */
export function DraftEventPanel({ gameId }: { gameId: number }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const dispatch = useAppDispatch();
  const webClient = useWebClient();
  const { game, localPlayer, isHost, isSpectator, isJudge } = useCurrentGame(gameId);
  const roomId = game?.info.roomId ?? -1;
  const seated = !!localPlayer && !isSpectator && !isJudge;

  const started = game?.draftStarted;
  const state = game?.draftState;
  // A Draft Commander lobby drafts Commander decks; a regular draft event is the same draft with normal decks.
  const commander = game?.info.commanderRules ?? false;

  const [sets, setSets] = useState<PrereleaseSet[] | null>(null);
  const [setCode, setSetCode] = useState('');
  const [cubeText, setCubeText] = useState('');
  const [source, setSource] = useState<'set' | 'cube'>('set');
  const [starting, setStarting] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitFailed, setSubmitFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [picking, setPicking] = useState(false);
  const [pickedCards, setPickedCards] = useState<PrereleasePoolCard[]>([]);
  const submitted = useRef<string | null>(null);

  // A new draft starts empty.
  useEffect(() => setPickedCards([]), [started]);

  // The host picks the set; everyone else gets it from Event_DraftStarted.
  useEffect(() => {
    if (!isHost || started) {
      return;
    }
    const controller = new AbortController();
    fetchDraftableSets(controller.signal).then((list) => {
      setSets(list);
      setSetCode((code) => code || list[0]?.code || '');
    }, () => setSets([]));
    return () => controller.abort();
  }, [isHost, started]);

  // (Re)joining the lobby mid-draft: ask for the caller's state, the events may have gone by.
  useEffect(() => {
    if (!game?.info.draftEvent || roomId < 0) {
      return;
    }
    void webClient.request.rooms.draftStatus(roomId, gameId).then((result) => {
      if (result.draft) {
        const { packRound, pickNumber, pack, picked, waiting, complete, pool, setCode: set, packs, seat } = result.draft;
        // An in-progress draft needs the started snapshot too, so a reconnected client submits its packs again
        // (the server refuses a second submission).
        if (!complete && set) {
          dispatch(games.Actions.draftStarted({ gameId, started: create(Event_DraftStartedSchema, { setCode: set, packs, seat }) }));
        }
        dispatch(games.Actions.draftState({
          gameId,
          state: create(Event_DraftStateSchema, { packRound, pickNumber, pack, picked, waiting, complete, pool }),
        }));
      }
    });
  }, [dispatch, game?.info.draftEvent, gameId, roomId, webClient]);

  // The draft is on: open this client's packs and submit them, once (a retry reopens them).
  useEffect(() => {
    if (!started || !seated || roomId < 0) {
      return;
    }
    const key = `${gameId}:${started.setCode}:${started.packs}:${retry}`;
    if (submitted.current === key) {
      return;
    }
    submitted.current = key;
    const controller = new AbortController();
    setSubmitting(true);
    setSubmitFailed(false);
    const packs = started.cube.length > 0
      ? Promise.resolve(cubePacks(started.cube, started.packs, started.packSize || PACK_SIZE))
      : Promise.all([
        fetchSetPool(started.setCode, controller.signal),
        fetchDraftableSets(controller.signal),
      ]).then(([pool, sets]) => {
        const rng = seededRng(randomSeed());
        const count = started.packs || PACKS;
        const releasedAt = sets.find((set) => set.code === started.setCode)?.releasedAt;
        if (commander) {
          return Array.from({ length: count }, () => openCommanderPack({
            setCode: started.setCode, pool, rng, ...(releasedAt ? { releasedAt } : {}),
          }));
        }
        return Array.from({ length: count }, () => openPack(pool, boosterKindFor(releasedAt), rng));
      });
    packs
      .then((opened) => webClient.request.rooms.draftSubmitPacks(
        roomId,
        gameId,
        opened.map((pack) => pack.map((card) => ({
          name: card.name,
          set: card.set,
          collectorNumber: card.collectorNumber,
          providerId: 'scryfallId' in card ? card.scryfallId : card.providerId,
          foil: card.foil,
        }))),
      ))
      .then((result) => {
        setSubmitting(false);
        if (!result.ok && result.draft?.status !== Response_Draft_Status.ALREADY_SUBMITTED) {
          setSubmitFailed(true);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setSubmitFailed(true);
          setSubmitting(false);
        }
      });
    return () => controller.abort();
  }, [started, seated, roomId, gameId, webClient, retry, commander]);

  // The pick clock: counts down from the last state's seconds_left. Shown, not enforced.
  useEffect(() => {
    if (!state || state.complete || !state.secondsLeft) {
      setSecondsLeft(0);
      return;
    }
    const deadline = Date.now() + state.secondsLeft * 1000;
    setSecondsLeft(state.secondsLeft);
    const id = setInterval(() => setSecondsLeft(Math.max(0, Math.ceil((deadline - Date.now()) / 1000))), 1000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the clock restarts only when a new pick state arrives
  }, [state?.secondsLeft, state?.pickNumber, state?.packRound, state?.complete]);

  const pool = useMemo(() => {
    const counts = new Map<string, { count: number; card: PrereleasePoolCard }>();
    for (const card of state?.pool ?? []) {
      const entry = counts.get(card.name);
      if (entry) {
        entry.count += 1;
      } else {
        counts.set(card.name, { count: 1, card });
      }
    }
    return [...counts.values()].sort((a, b) => a.card.name.localeCompare(b.card.name));
  }, [state?.pool]);

  if (!game) {
    return null;
  }

  const cubeEntries = parseCube(cubeText);
  const cubeTooSmall = source === 'cube' && cubeEntries.length < PACKS * PACK_SIZE;

  const startDraft = () => {
    setStarting(true);
    setRefusal(null);
    void webClient.request.rooms.draftStart(roomId, gameId, source === 'set' ? setCode : '', {
      packs: PACKS,
      ...(source === 'cube' ? { cube: cubeEntries, packSize: PACK_SIZE } : {}),
    }).then((result) => {
      setStarting(false);
      if (!result.ok) {
        setRefusal(result.draft?.message || t('DraftEventPanel.refused.start'));
      }
    });
  };

  const pick = (index: number) => {
    if (state?.picked || picking) {
      return;
    }
    const card = state?.pack[index];
    setPicking(true);
    void webClient.request.rooms.draftPick(roomId, gameId, index).then((result) => {
      setPicking(false);
      if (result.ok && card) {
        setPickedCards((cards) => [...cards, card]);
      } else if (!result.ok) {
        setRefusal(result.draft?.message || t('DraftEventPanel.refused.pick'));
      }
    });
  };

  const retrySubmit = () => {
    submitted.current = null;
    setRetry((value) => value + 1);
  };

  const buildDeck = () => {
    const params = new URLSearchParams({ draftPool: String(gameId), game: String(gameId) });
    if (commander) {
      params.set('draftCommander', '1');
    }
    navigate(`${RouteEnum.DECKS}?${params.toString()}`);
  };

  const resolve = (name: string) => {
    void webClient.request.rooms.draftPick(roomId, gameId, 0, name).then((result) => {
      if (!result.ok) {
        setRefusal(result.draft?.message || t('DraftEventPanel.refused.pick'));
      }
    });
  };

  const presentNames = new Set(
    (game.seatOrder ?? [])
      .map((id) => game.players[id]?.properties.userInfo?.name)
      .filter((name): name is string => !!name),
  );
  const absentSeats = started && !state?.complete && isHost
    ? started.seat.filter((name) => !presentNames.has(name))
    : [];

  const waiting = started && !state?.complete && (state?.picked || state?.waiting);

  return (
    <section className="border-t border-border-strong pt-6 space-y-4" aria-label={t('DraftEventPanel.heading')}>
      <div className="space-y-2 text-center">
        <div className={HEADING_CLASS}>{commander ? t('DraftEventPanel.commanderHeading') : t('DraftEventPanel.heading')}</div>
        <p className="text-sm text-text-secondary" role="status" aria-live="polite">
          {!started
            ? t('DraftEventPanel.notStarted')
            : state?.complete
              ? commander ? t('DraftEventPanel.commanderComplete') : t('DraftEventPanel.complete')
              : state && state.packRound > 0
                ? t('DraftEventPanel.round', { round: state.packRound, pick: state.pickNumber })
                : t('DraftEventPanel.submitting')}
        </p>
        {started && !state?.complete && state && state.packRound > 0 && state.secondsLeft !== undefined && (
          <p className="text-xs tabular-nums text-text-muted" aria-label={t('DraftEventPanel.clock')}>
            {clock(secondsLeft)}
          </p>
        )}
        {started && !state?.complete && pickedCards.length > 0 && (
          <p className="text-xs text-text-muted">{t('DraftEventPanel.pickedCount', { count: pickedCards.length })}</p>
        )}
      </div>

      {!started && isHost && (
        <div className="space-y-2">
          <div className="flex items-center justify-center gap-3 text-xs text-text-muted">
            <label className="flex items-center gap-1">
              <input type="radio" checked={source === 'set'} onChange={() => setSource('set')} />
              {t('DraftEventPanel.sourceSet')}
            </label>
            <label className="flex items-center gap-1">
              <input type="radio" checked={source === 'cube'} onChange={() => setSource('cube')} />
              {t('DraftEventPanel.sourceCube')}
            </label>
          </div>
          {source === 'set' ? (
            <div className="flex flex-wrap items-end justify-center gap-2">
              <label className="text-xs text-text-muted">
                {t('DraftEventPanel.set')}
                <select
                  value={setCode}
                  onChange={(e) => setSetCode(e.target.value)}
                  disabled={!sets || sets.length === 0}
                  className="mt-1 block rounded-md border border-border-subtle bg-bg-elevated px-2 py-1 text-sm text-text-primary"
                >
                  {(sets ?? []).map((set) => (
                    <option key={set.code} value={set.code}>{set.name} ({set.code.toUpperCase()})</option>
                  ))}
                </select>
              </label>
              <Button size="sm" icon={<Play size={13} aria-hidden />} onClick={startDraft} disabled={starting || !setCode}>
                {t('DraftEventPanel.start')}
              </Button>
              <div className="basis-full">
                <ArenaEventNotice
                  setCode={setCode}
                  setName={sets?.find((set) => set.code === setCode)?.name}
                  format="draft"
                />
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              <textarea
                value={cubeText}
                onChange={(e) => setCubeText(e.target.value)}
                rows={5}
                placeholder={t('DraftEventPanel.cubePlaceholder')}
                className="w-full rounded-md border border-border-subtle bg-bg-elevated px-2 py-1 text-sm text-text-primary"
                aria-label={t('DraftEventPanel.cube')}
              />
              <div className="flex items-center justify-center gap-2">
                <span className="text-xs text-text-muted">
                  {t('DraftEventPanel.cubeCount', { count: cubeEntries.length, needed: PACKS * PACK_SIZE })}
                </span>
                <Button
                  size="sm"
                  icon={<Play size={13} aria-hidden />}
                  onClick={startDraft}
                  disabled={starting || cubeTooSmall}
                >
                  {t('DraftEventPanel.start')}
                </Button>
              </div>
            </div>
          )}
        </div>
      )}
      {!started && !isHost && <p className="text-xs text-text-muted text-center">{t('DraftEventPanel.waitingHost')}</p>}

      {waiting && (
        <div className="flex items-center justify-center gap-2 text-xs text-text-muted" role="status">
          {submitting
            ? <Loader2 size={12} className="board-motion animate-spin" aria-hidden />
            : <PackageOpen size={12} aria-hidden />}
          <span>
            {submitFailed
              ? t('DraftEventPanel.submitFailed')
              : state?.picked
                ? t('DraftEventPanel.waitingOthers')
                : t('DraftEventPanel.submitting')}
          </span>
          {submitFailed && (
            <Button size="sm" icon={<RotateCw size={12} aria-hidden />} onClick={retrySubmit}>
              {t('DraftEventPanel.retry')}
            </Button>
          )}
        </div>
      )}

      {state && state.pack.length > 0 && !state.complete && (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2" role="list" aria-label={t('DraftEventPanel.pack')}>
          {state.pack.map((card, index) => {
            const image = cardImage(card);
            return (
              <button
                key={`${index}:${card.providerId}:${card.name}`}
                type="button"
                role="listitem"
                onClick={() => pick(index)}
                disabled={state.picked || picking}
                className={[
                  'group rounded-lg overflow-hidden border border-border-subtle bg-bg-surface text-left',
                  'hover:border-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent',
                  'disabled:opacity-50 transition-colors board-motion',
                ].join(' ')}
                title={card.name}
              >
                {image ? (
                  <img src={image} alt="" loading="lazy" className="w-full aspect-[5/7] object-cover" />
                ) : (
                  <div className="w-full aspect-[5/7] flex items-center justify-center text-xs text-text-muted px-1 text-center">
                    {card.name}
                  </div>
                )}
                <span className="block px-1.5 py-1 text-[11px] leading-tight text-text-primary truncate">{card.name}</span>
              </button>
            );
          })}
        </div>
      )}

      {state?.complete && (
        <div className="space-y-2">
          <div className={HEADING_CLASS}>{t('DraftEventPanel.yourPool', { count: state.pool.length })}</div>
          <ul className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2" aria-label={t('DraftEventPanel.pool')}>
            {pool.map(({ count, card }) => {
              const image = cardImage(card);
              return (
                <li key={card.name} className="rounded-lg overflow-hidden border border-border-subtle bg-bg-surface">
                  {image ? (
                    <img src={image} alt="" loading="lazy" className="w-full aspect-[5/7] object-cover" />
                  ) : (
                    <div className="w-full aspect-[5/7] flex items-center justify-center text-xs text-text-muted px-1 text-center">
                      {card.name}
                    </div>
                  )}
                  <span className="block px-1.5 py-1 text-[11px] leading-tight text-text-primary truncate">
                    <span className="text-text-muted tabular-nums mr-1">{count}×</span>{card.name}
                  </span>
                </li>
              );
            })}
          </ul>
          <div className="flex justify-center">
            <Button size="sm" icon={<Sparkles size={13} aria-hidden />} onClick={buildDeck}>
              {t('DraftEventPanel.buildDeck')}
            </Button>
          </div>
        </div>
      )}

      {absentSeats.length > 0 && (
        <div className="space-y-1 text-center">
          <p className="text-xs text-text-muted">{t('DraftEventPanel.absent')}</p>
          <div className="flex flex-wrap justify-center gap-1">
            {absentSeats.map((name) => (
              <Button key={name} size="sm" onClick={() => resolve(name)}>
                {t('DraftEventPanel.resolve', { name })}
              </Button>
            ))}
          </div>
        </div>
      )}

      {refusal && <p role="alert" className="text-xs text-danger text-center">{refusal}</p>}
    </section>
  );
}
