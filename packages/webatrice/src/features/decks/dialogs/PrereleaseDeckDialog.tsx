import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PackageOpen, X } from 'lucide-react';
import type { PrereleasePoolEntry, PrereleasePoolResult } from '@autotrice/sockatrice';

import { ArenaEventNotice, LocalPrereleaseLink } from '@app/feature-widgets/arena-events';

import { BASIC_LANDS, type BasicLandName } from '../prerelease/basicPrintings';
import {
  boosterKindFor, kitCards, openPrereleaseKit, PACKS_PER_KIT, seededRng, type PrereleaseKit, type SealedCard,
} from '../prerelease/collation';
import { basicIdentity, canPairCommanders, commanderIdentity, pruneToIdentity } from '../prerelease/commanderSealed';
import { eventSetCode, kitFromPoolEntries, kitToPoolEntries } from '../prerelease/eventPool';
import { defaultBasicPrintings, NO_BASICS, packArt, type BasicCounts } from '../prerelease/sealedBuild';
import { sealedPoolCod } from '../prerelease/sealedCod';
import {
  commanderSetsFirst, fetchDraftableSets, fetchPrereleaseSets, fetchSetPool, poolSize, type PrereleaseSet,
} from '../prerelease/setPool';
import { openCommanderPack } from '../../../feature-widgets/sealed/commanderPack';
import { SELECT_CHEVRON_BACKGROUND } from '../selectChevron';
import { DeckDialogFrame } from './DeckDialogFrame';
import { PackShelf } from './prerelease/PackShelf';
import { SealedBuildScreen } from './prerelease/SealedBuildScreen';

export interface PrereleaseDeckDialogProps {
  open: boolean;
  onClose: () => void;
  /** Receives the finished `.cod`; returns whether it was sent to the server. */
  onCreate: (xml: string) => boolean;
  /** Seed for the pack RNG; tests pin it, the app leaves it random. */
  seed?: number;
  /**
   * A prerelease event (webatrice#267): the server keeps the opened pool. An existing pool is restored instead of
   * opening a new kit, and a new kit is submitted the moment it is opened, so it can't be rerolled.
   */
  event?: PrereleaseEventPool;
  /**
   * Sealed Commander: build a Commander deck (commander, colour identity). `deckSize` (100) includes the commander;
   * `singleton` defaults on, and a Commander draft turns it off.
   */
  commander?: SealedCommanderMode;
}

export interface SealedCommanderMode {
  deckSize?: number;
  atLeast?: boolean;
  singleton?: boolean;
  ignoreColorIdentity?: boolean;
  /** Allow any creature as commander (a set whose Commander pack had no legendary creature). */
  allowAnyCommander?: boolean;
  /** Commanders allowed: 1 (default) or 2. */
  maxCommanders?: number;
  /** Limited Partner Variant: mono-coloured and colourless legendaries count as partners. */
  limitedPartner?: boolean;
}

export interface PrereleaseEventPool {
  /** The caller's pool for the event, if one was opened already. */
  fetch: () => Promise<PrereleasePoolResult>;
  /** Hands a freshly opened pool to the server, which keeps the first one. */
  submit: (entries: PrereleasePoolEntry[]) => Promise<PrereleasePoolResult>;
}

type Step =
  | { kind: 'pick' }
  | { kind: 'checking' }
  | { kind: 'opening' }
  | { kind: 'error'; reason: 'sets' | 'pool' | 'empty' | 'event' | 'submit' }
  | {
    kind: 'reveal';
    /** Opening packs, then building the deck from what they held. */
    phase: 'packs' | 'build';
    set: PrereleaseSet;
    kit: PrereleaseKit;
    art: (string | undefined)[];
    basicPrintings: Partial<Record<BasicLandName, SealedCard>>;
  };

const inputClass = [
  'mt-1 w-full bg-bg-base border border-border-subtle rounded-md px-3 py-2',
  'text-sm text-text-primary placeholder:text-text-muted',
  'focus:outline-none focus:border-accent focus:ring-1 focus:ring-accent transition-colors',
].join(' ');

const ERROR_TEXT_KEYS = {
  sets: 'PrereleaseDeckDialog.error.sets',
  pool: 'PrereleaseDeckDialog.error.pool',
  empty: 'PrereleaseDeckDialog.error.empty',
  event: 'PrereleaseDeckDialog.error.event',
  submit: 'PrereleaseDeckDialog.error.submit',
} as const;

const LABEL_CLASS = 'text-xs font-medium text-text-secondary uppercase tracking-wider';
const SELECT_STYLE = { backgroundImage: SELECT_CHEVRON_BACKGROUND, backgroundRepeat: 'no-repeat', backgroundPosition: 'right 10px center' };
const QUIET_BUTTON_CLASS = [
  'px-3 py-1.5 rounded-md text-sm font-medium text-text-secondary',
  'hover:text-text-primary hover:bg-bg-elevated transition-colors',
].join(' ');

function randomSeed(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0];
}

export function PrereleaseDeckDialog({ open, onClose, onCreate, seed, event, commander }: PrereleaseDeckDialogProps) {
  const { t } = useTranslation();
  const titleId = useId();
  const [sets, setSets] = useState<PrereleaseSet[] | null>(null);
  const [setCode, setSetCode] = useState('');
  const [packs, setPacks] = useState(PACKS_PER_KIT);
  const [step, setStep] = useState<Step>({ kind: 'pick' });
  const [opened, setOpened] = useState<ReadonlySet<number>>(new Set());
  const [inDeck, setInDeck] = useState<ReadonlySet<number>>(new Set());
  const [basics, setBasics] = useState<BasicCounts>(NO_BASICS);
  const [commanderIndex, setCommanderIndex] = useState<number | null>(null);
  const [partnerIndex, setPartnerIndex] = useState<number | null>(null);
  const [name, setName] = useState('');
  const [saveFailed, setSaveFailed] = useState(false);
  /** The pool came back from the event's server copy rather than from opening packs here. */
  const [restored, setRestored] = useState(false);
  const knownSets = useRef<PrereleaseSet[]>([]);
  /** Bumped on every open and close so a pool fetch from an earlier opening is ignored. */
  const session = useRef(0);
  const poolFetch = useRef<AbortController | null>(null);

  useEffect(() => {
    session.current += 1;
    if (!open) {
      return;
    }
    // An opened but unsaved kit survives closing, so a pool can't be rerolled by reopening.
    setStep((current) => (current.kind === 'reveal' ? current : { kind: 'pick' }));
    setSaveFailed(false);
    const controller = new AbortController();
    // Commander sealed may use any draftable set; a plain prerelease kit only exists for expansion and core sets.
    (commander ? fetchDraftableSets : fetchPrereleaseSets)(controller.signal).then((list) => {
      const ordered = commander ? commanderSetsFirst(list) : list;
      knownSets.current = ordered;
      setSets(ordered);
      setSetCode((code) => code || ordered[0]?.code || '');
    }, (error: unknown) => {
      if (!controller.signal.aborted && (error as { name?: string })?.name !== 'AbortError') {
        setStep((current) => (current.kind === 'checking' || current.kind === 'reveal' ? current : { kind: 'error', reason: 'sets' }));
      }
    });
    if (event) {
      const mine = session.current;
      setStep((current) => (current.kind === 'reveal' ? current : { kind: 'checking' }));
      void event.fetch().then((result) => {
        if (mine !== session.current) {
          return;
        }
        if (result.kind === 'ok') {
          void restore(result.cards, mine);
        } else {
          const next: Step = result.kind === 'no-pool' ? { kind: 'pick' } : { kind: 'error', reason: 'event' };
          setStep((current) => (current.kind === 'reveal' ? current : next));
        }
      });
    }
    return () => {
      controller.abort();
      poolFetch.current?.abort();
      session.current += 1;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs per opening; `event` and `restore` are read then
  }, [open]);

  if (!open) {
    return null;
  }

  const chosen = sets?.find((s) => s.code === setCode);
  const allCards = step.kind === 'reveal' ? kitCards(step.kit) : [];
  const toggleCard = (index: number) => {
    if (commander && !inDeck.has(index)) {
      const card = allCards[index];
      const commanderNames = new Set(
        [commanderIndex, partnerIndex]
          .filter((i): i is number => i !== null)
          .map((i) => allCards[i]?.name),
      );
      const already = commander.singleton !== false
        && allCards.some((c, i) => i !== index && inDeck.has(i) && c.name === card.name);
      if (already || (commander.singleton !== false && commanderNames.has(card.name))) {
        return;
      }
    }
    setInDeck((current) => {
      const next = new Set(current);
      if (!next.delete(index)) {
        next.add(index);
      }
      return next;
    });
  };
  /** Sets the commander(s), drops a no-longer-legal partner and prunes the deck to the pair's identity. */
  const applyCommanders = (nextCommander: number | null, nextPartner: number | null) => {
    setCommanderIndex(nextCommander);
    setPartnerIndex(nextPartner);
    const indices = [nextCommander, nextPartner].filter((i): i is number => i !== null);
    const identity = commander?.ignoreColorIdentity === true || indices.length === 0
      ? null
      : commanderIdentity(allCards, indices);
    setInDeck((current) => {
      const next = pruneToIdentity(current, allCards, identity);
      for (const i of indices) {
        next.delete(i);
      }
      return next;
    });
    if (identity) {
      // Basic lands carry their own colour identity: keep only what the commander may play.
      setBasics((b) => Object.fromEntries(BASIC_LANDS.map((land) => {
        const color = basicIdentity(land);
        return [land, color === '' || identity.has(color) ? b[land] : 0];
      })) as BasicCounts);
    }
  };
  const chooseCommander = (index: number | null) => {
    const partner = partnerIndex !== null && index !== null
      && canPairCommanders(allCards[index], allCards[partnerIndex], commander?.limitedPartner === true)
      ? partnerIndex
      : null;
    applyCommanders(index, partner);
  };
  const choosePartner = (index: number | null) => {
    if (index !== null && commanderIndex !== null
      && !canPairCommanders(allCards[commanderIndex], allCards[index], commander?.limitedPartner === true)) {
      return;
    }
    applyCommanders(commanderIndex, index);
  };

  /** Shows the event pool the server kept: straight to building, nothing to reopen. */
  const restore = async (entries: PrereleasePoolEntry[], mine: number) => {
    const code = eventSetCode(entries);
    const set = knownSets.current.find((s) => s.code === code) ?? { code, name: code.toUpperCase(), releasedAt: '' };
    const controller = new AbortController();
    poolFetch.current = controller;
    try {
      const pool = await fetchSetPool(code, controller.signal);
      if (mine !== session.current) {
        return;
      }
      const kit = kitFromPoolEntries(entries, pool);
      setName(t('PrereleaseDeckDialog.defaultName', { set: set.name }));
      setOpened(new Set([0]));
      setInDeck(new Set());
      setBasics(NO_BASICS);
      setCommanderIndex(null);
      setPartnerIndex(null);
      setRestored(true);
      setStep({
        kind: 'reveal',
        phase: 'build',
        set,
        kit,
        art: packArt(pool, kit.packs.length, seededRng(seed ?? randomSeed())),
        basicPrintings: defaultBasicPrintings(pool),
      });
    } catch {
      if (mine === session.current) {
        setStep({ kind: 'error', reason: 'pool' });
      }
    }
  };

  const openKit = async () => {
    if (!chosen) {
      return;
    }
    setStep({ kind: 'opening' });
    const mine = session.current;
    const controller = new AbortController();
    poolFetch.current = controller;
    try {
      const pool = await fetchSetPool(chosen.code, controller.signal);
      if (mine !== session.current) {
        return;
      }
      if (poolSize(pool) === 0) {
        setStep({ kind: 'error', reason: 'empty' });
        return;
      }
      const rng = seededRng(seed ?? randomSeed());
      // 20-card Commander boosters for the 6-pack Commander sealed rule set; other limited modes open regular
      // packs (the shared recipe's own guidance).
      const kit = commander && packs === PACKS_PER_KIT
        ? {
          packs: Array.from({ length: packs }, () =>
            openCommanderPack({ setCode: chosen.code, pool, rng, ...(chosen.releasedAt ? { releasedAt: chosen.releasedAt } : {}) })),
          promo: null,
        }
        : openPrereleaseKit(pool, boosterKindFor(chosen.releasedAt), rng, packs);
      if (event) {
        // The server keeps the first pool: hand it over before showing a single card.
        const submitted = await event.submit(kitToPoolEntries(kit));
        if (mine !== session.current) {
          return;
        }
        if (submitted.kind === 'already-submitted') {
          const kept = await event.fetch();
          if (mine !== session.current) {
            return;
          }
          if (kept.kind === 'ok') {
            await restore(kept.cards, mine);
            return;
          }
        }
        if (submitted.kind !== 'ok') {
          setStep({ kind: 'error', reason: 'submit' });
          return;
        }
      }
      setRestored(false);
      setName(t('PrereleaseDeckDialog.defaultName', { set: chosen.name }));
      setOpened(new Set());
      setInDeck(new Set());
      setBasics(NO_BASICS);
      setCommanderIndex(null);
      setPartnerIndex(null);
      setStep({
        kind: 'reveal',
        phase: 'packs',
        set: chosen,
        kit,
        art: packArt(pool, kit.packs.length, rng),
        basicPrintings: defaultBasicPrintings(pool),
      });
    } catch {
      if (mine === session.current) {
        setStep({ kind: 'error', reason: 'pool' });
      }
    }
  };

  const create = () => {
    if (step.kind !== 'reveal') {
      return;
    }
    const deckName = name.trim() || t('PrereleaseDeckDialog.defaultName', { set: step.set.name });
    const description = t('PrereleaseDeckDialog.description', {
      set: step.set.name, code: step.set.code.toUpperCase(), packs: step.kit.packs.length,
    });
    const sent = onCreate(sealedPoolCod(deckName, description, step.kit, step.set.code, {
      inDeck,
      basics: BASIC_LANDS.map((land) => ({ name: land, count: basics[land], printing: step.basicPrintings[land] })),
      commander: commander !== undefined,
      commanderIndices: [commanderIndex, partnerIndex].filter((i): i is number => i !== null),
      ...(commander?.ignoreColorIdentity === true ? { ignoreIdentity: true } : {}),
      ...(commander ? {
        rules: {
          ...(commander.deckSize !== undefined ? { deckSize: commander.deckSize } : {}),
          ...(commander.atLeast !== undefined ? { atLeast: commander.atLeast } : {}),
          ...(commander.singleton !== undefined ? { singleton: commander.singleton } : {}),
          ...(commander.maxCommanders !== undefined ? { maxCommanders: commander.maxCommanders } : {}),
        },
      } : {}),
    }));
    setSaveFailed(!sent);
    if (sent) {
      setStep({ kind: 'pick' });
    }
  };

  // A restored pool can arrive before the set list: name the set once the list knows it.
  const shownSetName = step.kind === 'reveal' ? (sets?.find((s) => s.code === step.set.code)?.name ?? step.set.name) : '';

  return (
    <DeckDialogFrame onClose={onClose} titleId={titleId}>
      <div
        className={[
          'relative w-full rounded-xl bg-bg-surface border border-border-subtle shadow-glow overflow-hidden flex flex-col',
          step.kind === 'reveal' ? 'max-w-[1400px] h-[94vh]' : 'max-w-md',
        ].join(' ')}
      >
        <div className="px-5 py-4 border-b border-border-subtle flex items-center justify-between">
          <h2 id={titleId} className="font-modern text-lg font-semibold text-text-primary">
            {step.kind !== 'reveal'
              ? t('PrereleaseDeckDialog.title')
              : step.phase === 'packs'
                ? t('PrereleaseDeckDialog.revealTitle', { set: shownSetName })
                : t('PrereleaseDeckDialog.buildTitle', { set: shownSetName })}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded text-text-muted hover:text-text-primary hover:bg-bg-elevated transition-colors"
            aria-label={t('Common.action.close')}
          >
            <X size={16} />
          </button>
        </div>

        {step.kind === 'reveal' && step.phase === 'packs' && (
          <PackShelf
            set={step.set}
            kit={step.kit}
            art={step.art}
            opened={opened}
            onOpen={(indices) => setOpened((current) => new Set([...current, ...indices]))}
            onBuild={() => setStep({ ...step, phase: 'build' })}
          />
        )}
        {step.kind === 'reveal' && step.phase === 'build' && (
          <SealedBuildScreen
            cards={allCards}
            inDeck={inDeck}
            basics={basics}
            basicPrintings={step.basicPrintings}
            onToggle={toggleCard}
            onBasic={(land, delta) => setBasics((b) => ({ ...b, [land]: Math.max(0, b[land] + delta) }))}
            onBack={restored ? undefined : () => setStep({ ...step, phase: 'packs' })}
            commander={commander ? {
              commanderIndex,
              onCommander: chooseCommander,
              partnerIndex,
              onPartner: choosePartner,
              ...(commander.deckSize !== undefined ? { deckSize: commander.deckSize } : {}),
              ...(commander.singleton !== undefined ? { singleton: commander.singleton } : {}),
              ...(commander.maxCommanders !== undefined ? { maxCommanders: commander.maxCommanders } : {}),
              ...(commander.limitedPartner !== undefined ? { limitedPartner: commander.limitedPartner } : {}),
              ...(commander.ignoreColorIdentity !== undefined ? { ignoreColorIdentity: commander.ignoreColorIdentity } : {}),
              ...(commander.allowAnyCommander !== undefined ? { allowAnyCommander: commander.allowAnyCommander } : {}),
            } : undefined}
            footer={(
              <div className="px-5 py-3 border-t border-border-subtle flex flex-wrap items-end gap-3">
                <label className="block min-w-[240px] flex-1">
                  <span className={LABEL_CLASS}>{t('PrereleaseDeckDialog.deckName')}</span>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        create();
                      }
                    }}
                    maxLength={80}
                    className={inputClass}
                  />
                </label>
                {saveFailed ? (
                  <p role="alert" className="text-xs text-danger basis-full sm:basis-auto sm:max-w-xs">
                    {t('PrereleaseDeckDialog.error.save')}
                  </p>
                ) : (
                  <p className="text-xs text-text-muted basis-full sm:basis-auto sm:max-w-xs">
                    {restored ? t('PrereleaseDeckDialog.restored') : t('PrereleaseDeckDialog.poolHint')}
                  </p>
                )}
                <button
                  type="button"
                  onClick={create}
                  className={[
                    'inline-flex items-center gap-1.5 px-4 py-1.5 rounded-md text-sm font-semibold bg-accent text-on-accent',
                    'hover:bg-accent-hover shadow-glow transition-colors',
                  ].join(' ')}
                >
                  {t('PrereleaseDeckDialog.createDeck')}
                </button>
              </div>
            )}
          />
        )}
        {step.kind !== 'reveal' && (
          <>
            <div className="px-5 py-4 space-y-3">
              <p className="text-sm text-text-secondary">
                {t(commander ? 'PrereleaseDeckDialog.introCommander' : 'PrereleaseDeckDialog.intro', { packs })}
              </p>
              {step.kind === 'error' && (
                <p role="alert" className="text-sm text-danger">{t(ERROR_TEXT_KEYS[step.reason])}</p>
              )}
              {step.kind === 'checking' && (
                <p role="status" className="text-sm text-text-muted">{t('PrereleaseDeckDialog.checking')}</p>
              )}
              {step.kind !== 'error' && step.kind !== 'checking' && (
                <label className="block">
                  <span className={LABEL_CLASS}>{t('PrereleaseDeckDialog.set')}</span>
                  <select
                    value={setCode}
                    onChange={(e) => setSetCode(e.target.value)}
                    disabled={!sets || step.kind === 'opening'}
                    className={`${inputClass} appearance-none pr-8`}
                    style={SELECT_STYLE}
                  >
                    {!sets && <option value="">{t('PrereleaseDeckDialog.loadingSets')}</option>}
                    {sets?.map((s) => (
                      <option key={s.code} value={s.code}>{`${s.name} (${s.code.toUpperCase()})`}</option>
                    ))}
                  </select>
                </label>
              )}
              {step.kind !== 'error' && step.kind !== 'checking' && (
                <ArenaEventNotice setCode={setCode} setName={chosen?.name} format="sealed" />
              )}
              {step.kind !== 'error' && step.kind !== 'checking' && !commander && <LocalPrereleaseLink />}
              {step.kind !== 'error' && step.kind !== 'checking' && (
                <label className="block">
                  <span className={LABEL_CLASS}>{t('PrereleaseDeckDialog.packs')}</span>
                  <input
                    type="number"
                    min={1}
                    max={36}
                    value={packs}
                    disabled={step.kind === 'opening'}
                    onChange={(e) => setPacks(Math.max(1, Math.min(36, Number(e.target.value) || 1)))}
                    className={inputClass}
                  />
                </label>
              )}
            </div>
            <div className="px-5 py-3 border-t border-border-subtle flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className={QUIET_BUTTON_CLASS}
              >
                {t('Common.action.cancel')}
              </button>
              {step.kind === 'error' && step.reason !== 'sets' ? (
                <button
                  type="button"
                  onClick={() => setStep({ kind: 'pick' })}
                  className="px-3 py-1.5 rounded-md text-sm font-medium text-text-primary hover:bg-bg-elevated transition-colors"
                >
                  {t('Common.action.back')}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void openKit()}
                  disabled={!chosen || step.kind !== 'pick'}
                  className={[
                    'inline-flex items-center gap-1.5 px-4 py-1.5 rounded-md text-sm font-semibold bg-accent text-on-accent',
                    'hover:bg-accent-hover shadow-glow disabled:opacity-40 disabled:cursor-not-allowed transition-colors',
                  ].join(' ')}
                >
                  <PackageOpen size={14} />
                  {step.kind === 'opening' ? t('PrereleaseDeckDialog.opening') : t('PrereleaseDeckDialog.open')}
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </DeckDialogFrame>
  );
}
