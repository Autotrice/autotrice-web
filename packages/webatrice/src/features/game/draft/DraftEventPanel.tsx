import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { create } from '@bufbuild/protobuf';
import { Loader2, PackageOpen, Play, Sparkles } from 'lucide-react';

import { Button } from '@app/components';
import { games } from '@cockatrice/datatrice';
import { useWebClient } from '@cockatrice/datatrice/react';
import {
  Event_DraftStartedSchema,
  Event_DraftStateSchema,
  Response_Draft_Status,
  type PrereleasePoolCard,
} from '@cockatrice/sockatrice/generated';
import { useAppDispatch } from '@app/store';
import { RouteEnum } from '@app/types';

import { boosterKindFor, openPack, seededRng } from '../../../feature-widgets/sealed/collation';
import { fetchPrereleaseSets, fetchSetPool, type PrereleaseSet } from '../../../feature-widgets/sealed/setPool';
import { useCurrentGame } from '../hooks/useCurrentGame';

const HEADING_CLASS = 'text-xs font-semibold uppercase tracking-widest text-text-muted text-center';
const PACKS = 3;

/** The Scryfall image of a pool card, by its printing id (the pool card itself carries no art). */
function cardImage(card: PrereleasePoolCard): string | undefined {
  return card.providerId ? `https://api.scryfall.com/cards/${card.providerId}?format=image&version=normal` : undefined;
}

/**
 * The draft of a Draft Commander game: the host starts it with a set, every seated client collates its packs
 * (the same collation as a prerelease kit) and submits them, then players pick and pass until the pools are done.
 * Afterwards everyone builds a Commander deck from their pool and the lobby starts one Commander pod.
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

  const [sets, setSets] = useState<PrereleaseSet[] | null>(null);
  const [setCode, setSetCode] = useState('');
  const [starting, setStarting] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitFailed, setSubmitFailed] = useState(false);
  const submitted = useRef<string | null>(null);

  // The host picks the set; everyone else gets it from Event_DraftStarted.
  useEffect(() => {
    if (!isHost || started) {
      return;
    }
    const controller = new AbortController();
    fetchPrereleaseSets(controller.signal).then((list) => {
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

  // The draft is on: open this client's packs from the set and submit them, once.
  useEffect(() => {
    if (!started || !seated || roomId < 0) {
      return;
    }
    const key = `${gameId}:${started.setCode}`;
    if (submitted.current === key) {
      return;
    }
    submitted.current = key;
    const controller = new AbortController();
    setSubmitting(true);
    setSubmitFailed(false);
    fetchSetPool(started.setCode, controller.signal)
      .then((pool) => {
        // Draft boosters for every set: the pack size is the same for every client, whichever set is drafted.
        const kind = boosterKindFor(undefined);
        const rng = seededRng(crypto.getRandomValues(new Uint32Array(1))[0]);
        const packs = Array.from({ length: started.packs || PACKS }, () =>
          openPack(pool, kind, rng).map((card) => ({
            name: card.name,
            set: card.set,
            collectorNumber: card.collectorNumber,
            providerId: card.scryfallId,
            foil: card.foil,
          })),
        );
        return webClient.request.rooms.draftSubmitPacks(roomId, gameId, packs);
      })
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
  }, [started, seated, roomId, gameId, webClient]);

  const pool = useMemo(() => {
    const counts = new Map<string, number>();
    for (const card of state?.pool ?? []) {
      counts.set(card.name, (counts.get(card.name) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [state?.pool]);

  if (!game) {
    return null;
  }

  const startDraft = () => {
    setStarting(true);
    setRefusal(null);
    void webClient.request.rooms.draftStart(roomId, gameId, setCode, PACKS).then((result) => {
      setStarting(false);
      if (!result.ok) {
        setRefusal(result.draft?.message || t('DraftEventPanel.refused.start'));
      }
    });
  };

  const pick = (index: number) => {
    if (state?.picked) {
      return;
    }
    void webClient.request.rooms.draftPick(roomId, gameId, index).then((result) => {
      if (!result.ok) {
        setRefusal(result.draft?.message || t('DraftEventPanel.refused.pick'));
      }
    });
  };

  const buildDeck = () => {
    navigate(`${RouteEnum.DECKS}?draftPool=${gameId}`);
  };

  const waiting = started && !state?.complete && (state?.picked || state?.waiting);

  return (
    <section className="border-t border-border-strong pt-6 space-y-4" aria-label={t('DraftEventPanel.heading')}>
      <div className="space-y-2 text-center">
        <div className={HEADING_CLASS}>{t('DraftEventPanel.heading')}</div>
        <p className="text-sm text-text-secondary" role="status">
          {!started
            ? t('DraftEventPanel.notStarted')
            : state?.complete
              ? t('DraftEventPanel.complete')
              : state && state.packRound > 0
                ? t('DraftEventPanel.round', { round: state.packRound, pick: state.pickNumber })
                : t('DraftEventPanel.submitting')}
        </p>
      </div>

      {!started && isHost && (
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
        </div>
      )}
      {!started && !isHost && <p className="text-xs text-text-muted text-center">{t('DraftEventPanel.waitingHost')}</p>}

      {waiting && (
        <p className="flex items-center justify-center gap-2 text-xs text-text-muted" role="status">
          {submitting || submitFailed
            ? <Loader2 size={12} className="board-motion animate-spin" aria-hidden />
            : <PackageOpen size={12} aria-hidden />}
          {submitFailed
            ? t('DraftEventPanel.submitFailed')
            : state?.picked
              ? t('DraftEventPanel.waitingOthers')
              : t('DraftEventPanel.submitting')}
        </p>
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
                disabled={state.picked}
                className={[
                  'group rounded-lg overflow-hidden border border-border-subtle bg-bg-surface text-left',
                  'hover:border-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent',
                  'disabled:opacity-50 transition-colors',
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
          <ul className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-0.5 text-sm text-text-secondary">
            {pool.map(([name, count]) => (
              <li key={name} className="truncate">
                <span className="text-text-muted tabular-nums mr-1">{count}×</span>{name}
              </li>
            ))}
          </ul>
          <div className="flex justify-center">
            <Button size="sm" icon={<Sparkles size={13} aria-hidden />} onClick={buildDeck}>
              {t('DraftEventPanel.buildDeck')}
            </Button>
          </div>
        </div>
      )}

      {refusal && <p role="alert" className="text-xs text-danger text-center">{refusal}</p>}
    </section>
  );
}
