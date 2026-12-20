import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, Minus, Plus } from 'lucide-react';

import { BASIC_LANDS, type BasicLandName } from '../../prerelease/basicPrintings';
import type { OpenedCard, SealedCard } from '../../prerelease/collation';
import {
  basicIdentity, canBeCommander, canPairCommanders, commanderEligible, commanderIdentity, mayAddToDeck,
} from '../../prerelease/commanderSealed';
import {
  COLOR_ORDER, CURVE_COLUMNS, deckColumns, mainDeckCount, poolOrder, type BasicCounts, type ColorKey,
} from '../../prerelease/sealedBuild';
import { COMMANDER_DECK_SIZE, SEALED_MIN_MAIN } from '../../prerelease/sealedValidation';
import { SealedCardImage } from './SealedCardImage';
import { SealedCardZoom, useSealedCardZoom } from './SealedCardZoom';
import './PackOpening.css';

export interface SealedCommanderProps {
  /** Index in `cards` of the card chosen as commander, if any. */
  commanderIndex: number | null;
  onCommander: (index: number | null) => void;
  /** Second commander of a partner pair, when maxCommanders is 2. */
  partnerIndex?: number | null;
  onPartner?: (index: number | null) => void;
  /** Commanders allowed: 1 (default) or 2. */
  maxCommanders?: number;
  /** Limited Partner Variant: mono-coloured and colourless legendaries count as partners. */
  limitedPartner?: boolean;
  /** Main-deck size to aim for, commander included. Defaults to 100. A Commander draft uses 60. */
  deckSize?: number;
  /** One copy of each non-basic (default true). A Commander draft allows duplicates. */
  singleton?: boolean;
  /** Commander Box League ignores colour identity while building (it still applies in game). */
  ignoreColorIdentity?: boolean;
  /** Allow any creature as commander: for sets whose Commander pack had no legendary creature at all. */
  allowAnyCommander?: boolean;
}

export interface SealedBuildScreenProps {
  /** Every opened card, in kitCards order; indices below point into it. */
  cards: readonly OpenedCard[];
  inDeck: ReadonlySet<number>;
  basics: BasicCounts;
  basicPrintings: Partial<Record<BasicLandName, SealedCard>>;
  onToggle: (index: number) => void;
  onBasic: (name: BasicLandName, delta: number) => void;
  /** Back to the packs; left out when there are none to go back to (a pool restored from the event). */
  onBack?: () => void;
  /** Sealed Commander: the commander picker, 100-card target, singleton and colour identity. */
  commander?: SealedCommanderProps;
  /** Name field, save button and status, rendered in the footer. */
  footer: React.ReactNode;
}

const BACK_CLASS = [
  'inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-text-secondary',
  'hover:bg-bg-elevated hover:text-text-primary',
].join(' ');
const COLUMN_HEAD_CLASS = 'mb-1 flex items-baseline justify-between text-[11px] font-semibold uppercase tracking-wider text-text-secondary';
const POOL_CARD_CLASS = [
  'block w-full rounded-md transition-transform hover:-translate-y-1',
  'focus:outline-none focus-visible:ring-2 focus-visible:ring-accent',
].join(' ');

type PoolFilter = ColorKey | 'L' | 'all';

const FILTERS: readonly PoolFilter[] = ['all', ...COLOR_ORDER, 'L'];

const FILTER_KEYS = {
  all: 'SealedBuildScreen.filter.all',
  W: 'SealedBuildScreen.filter.W',
  U: 'SealedBuildScreen.filter.U',
  B: 'SealedBuildScreen.filter.B',
  R: 'SealedBuildScreen.filter.R',
  G: 'SealedBuildScreen.filter.G',
  M: 'SealedBuildScreen.filter.M',
  C: 'SealedBuildScreen.filter.C',
  L: 'SealedBuildScreen.filter.L',
} as const;

const FILTER_SWATCH: Record<PoolFilter, string> = {
  all: 'bg-gradient-to-br from-amber-100 via-sky-400 to-emerald-500',
  W: 'bg-amber-100',
  U: 'bg-sky-500',
  B: 'bg-zinc-700',
  R: 'bg-red-500',
  G: 'bg-emerald-600',
  M: 'bg-gradient-to-br from-amber-300 to-orange-500',
  C: 'bg-slate-400',
  L: 'bg-amber-800',
};

/**
 * Sealed deck building after the packs are open: the deck on top as curve columns (mana value 1…6+ and lands,
 * sorted by colour), the unused pool underneath. Clicking a card moves it across; basics are added with steppers.
 */
export function SealedBuildScreen({
  cards, inDeck, basics, basicPrintings, onToggle, onBasic, onBack, commander, footer,
}: SealedBuildScreenProps) {
  const { t } = useTranslation();
  const [filter, setFilter] = useState<PoolFilter>('all');
  const commanderIndex = commander?.commanderIndex ?? null;
  const partnerIndex = commander?.partnerIndex ?? null;
  const maxCommanders = commander?.maxCommanders ?? 1;
  // An old set may open no legal commander at all: then any creature may fill the slot (the pack recipe's
  // commanderCreature). The fallback is automatic so those sets stay playable.
  const allowAnyCommander = commander?.allowAnyCommander === true || !cards.some(canBeCommander);
  const commanderIndices = [commanderIndex, partnerIndex].filter((i): i is number => i !== null);
  // A partner pair's identity is the union; a card can only join when it pairs with the first commander.
  const commanderIdentitySet = commanderIdentity(cards, commanderIndices);
  const identity = commander?.ignoreColorIdentity === true ? new Set<string>() : commanderIdentitySet;
  const partnerOptions = commanderIndex === null
    ? []
    : cards
      .map((c, i) => ({ c, i }))
      .filter(({ c }) => canPairCommanders(cards[commanderIndex], c, commander?.limitedPartner === true));
  const singleton = commander?.singleton !== false;
  const takenNames = useMemo(() => {
    const names = new Set<string>();
    if (!singleton) {
      return names;
    }
    for (const i of inDeck) {
      names.add(cards[i].name);
    }
    for (const i of commanderIndices) {
      names.add(cards[i].name);
    }
    return names;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the indices are read as a key
  }, [cards, inDeck, singleton, commanderIndices.join(',')]);
  const columns = useMemo(() => deckColumns(cards, inDeck), [cards, inDeck]);
  const hidden = useMemo(() => {
    const set = new Set(inDeck);
    for (const i of commanderIndices) {
      set.add(i);
    }
    return set;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the indices are read as a key
  }, [inDeck, commanderIndices.join(',')]);
  const pool = useMemo(() => poolOrder(cards, hidden, filter === 'all' ? undefined : filter), [cards, hidden, filter]);
  const count = mainDeckCount(inDeck, basics) + commanderIndices.length;
  const target = commander ? (commander.deckSize ?? COMMANDER_DECK_SIZE) : SEALED_MIN_MAIN;
  const creatures = [...inDeck].filter((i) => /\bCreature\b/.test((cards[i].typeLine ?? '').split('//')[0])).length;
  const lands = columns.lands.length + BASIC_LANDS.reduce((n, b) => n + basics[b], 0);
  const columnLabel = (key: (typeof CURVE_COLUMNS)[number]) => (key === 'lands' ? t('SealedBuildScreen.lands') : key);
  const basicAllowed = (name: BasicLandName) => {
    if (commander?.ignoreColorIdentity === true || commanderIndices.length === 0) {
      return true;
    }
    const color = basicIdentity(name);
    return color === '' || identity.has(color);
  };
  const enforceIdentity = commander?.ignoreColorIdentity !== true && commanderIndices.length > 0;
  const cardAllowed = (index: number) => !commander || mayAddToDeck(cards[index], takenNames, identity, enforceIdentity);

  const zoom = useSealedCardZoom();

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <section className="flex min-h-0 flex-[1.1] flex-col border-b border-border-subtle" aria-label={t('SealedBuildScreen.deck')}>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-2">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className={BACK_CLASS}
            >
              <ArrowLeft size={13} />
              {t('SealedBuildScreen.backToPacks')}
            </button>
          )}
          <span role="status" className={`text-sm font-semibold ${count >= target ? 'text-success' : 'text-text-primary'}`}>
            {t('SealedBuildScreen.count', { count, min: target })}
          </span>
          <span className="text-xs text-text-muted">
            {commander
              ? t('SealedBuildScreen.shapeCommander', { creatures, lands })
              : t('SealedBuildScreen.shape', { creatures, lands })}
          </span>
          <ul className="ml-auto flex flex-wrap items-center gap-2" aria-label={t('SealedBuildScreen.basics')}>
            {BASIC_LANDS.map((name) => (
              <li key={name} className="flex items-center gap-0.5 rounded-md border border-border-subtle px-1 py-0.5 text-xs">
                <button
                  type="button"
                  className="rounded p-0.5 text-text-muted hover:text-text-primary disabled:opacity-30"
                  aria-label={t('SealedBuildScreen.removeBasic', { name })}
                  disabled={basics[name] === 0}
                  onClick={() => onBasic(name, -1)}
                >
                  <Minus size={11} />
                </button>
                <span className="min-w-[4.5rem] text-center tabular-nums">
                  {t('SealedBuildScreen.basicCount', { name, count: basics[name] })}
                </span>
                <button
                  type="button"
                  className="rounded p-0.5 text-text-muted hover:text-text-primary"
                  aria-label={t('SealedBuildScreen.addBasic', { name })}
                  disabled={!basicAllowed(name)}
                  onClick={() => onBasic(name, 1)}
                >
                  <Plus size={11} />
                </button>
              </li>
            ))}
          </ul>
        </div>
        {commander && (
          <div className="flex flex-wrap items-center gap-2 px-5 pb-2" aria-label={t('SealedBuildScreen.commander')}>
            <span className="text-xs font-semibold uppercase tracking-wider text-text-secondary">
              {t('SealedBuildScreen.commander')}
            </span>
            <select
              value={commanderIndex ?? ''}
              onChange={(e) => commander.onCommander(e.target.value === '' ? null : Number(e.target.value))}
              className="min-w-0 max-w-[22rem] rounded-md border border-border-subtle bg-bg-elevated px-2 py-1 text-xs text-text-primary"
              aria-label={t('SealedBuildScreen.commander')}
            >
              <option value="">{t('SealedBuildScreen.noCommander')}</option>
              {cards.map((c, i) => (commanderEligible(c, allowAnyCommander) ? <option key={i} value={i}>{c.name}</option> : null))}
            </select>
            {maxCommanders > 1 && commanderIndex !== null && (
              <select
                value={partnerIndex ?? ''}
                onChange={(e) => commander.onPartner?.(e.target.value === '' ? null : Number(e.target.value))}
                className="min-w-0 max-w-[22rem] rounded-md border border-border-subtle bg-bg-elevated px-2 py-1 text-xs text-text-primary"
                aria-label={t('SealedBuildScreen.partner')}
              >
                <option value="">{t('SealedBuildScreen.noPartner')}</option>
                {partnerOptions.map(({ c, i }) => <option key={i} value={i}>{c.name}</option>)}
              </select>
            )}
            {commanderIndices.length > 0 && (
              <span className="text-xs text-text-muted">
                {t('SealedBuildScreen.identity', {
                  colors: [...commanderIdentitySet].join('') || t('SealedBuildScreen.colorless'),
                })}
              </span>
            )}
          </div>
        )}
        <div className="grid min-h-0 flex-1 grid-cols-7 gap-2 overflow-y-auto px-5 pb-4">
          {CURVE_COLUMNS.map((key) => {
            const basicEntries = key === 'lands' ? BASIC_LANDS.filter((b) => basics[b] > 0) : [];
            const size = columns[key].length + basicEntries.reduce((n, b) => n + basics[b], 0);
            return (
              <div key={key} className="flex min-w-0 flex-col">
                <h3 className={COLUMN_HEAD_CLASS}>
                  <span>{columnLabel(key)}</span>
                  <span className="tabular-nums text-text-muted">{size}</span>
                </h3>
                <ul className="sealed-stack" aria-label={t('SealedBuildScreen.column', { column: columnLabel(key) })}>
                  {columns[key].map((i) => (
                    <li key={i}>
                      <button
                        type="button"
                        className="block w-full rounded-md focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                        aria-label={t('SealedBuildScreen.remove', { name: cards[i].name })}
                        onClick={() => {
                          zoom.clear();
                          onToggle(i);
                        }}
                        {...zoom.bind(cards[i])}
                      >
                        <SealedCardImage card={cards[i]} />
                      </button>
                    </li>
                  ))}
                  {basicEntries.map((name) => {
                    const printing = basicPrintings[name];
                    return (
                      <li key={name}>
                        <button
                          type="button"
                          className="relative block w-full rounded-md focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                          aria-label={t('SealedBuildScreen.removeBasic', { name })}
                          onClick={() => onBasic(name, -1)}
                          {...zoom.bind({ name, imageUri: printing?.imageUri, foil: false })}
                        >
                          <SealedCardImage card={{ name, imageUri: printing?.imageUri, foil: false }} />
                          <span className="absolute right-1 top-1 rounded bg-black/75 px-1.5 text-[11px] font-bold text-white">
                            ×{basics[name]}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </div>
      </section>

      <section className="flex min-h-0 flex-1 flex-col" aria-label={t('SealedBuildScreen.pool')}>
        <div className="flex flex-wrap items-center gap-2 px-5 py-2">
          <span className="text-sm font-semibold text-text-primary">
            {t('SealedBuildScreen.poolCount', { count: cards.length - inDeck.size })}
          </span>
          <div className="ml-auto flex flex-wrap gap-1" role="group" aria-label={t('SealedBuildScreen.filterBy')}>
            {FILTERS.map((f) => (
              <button
                key={f}
                type="button"
                aria-pressed={filter === f}
                onClick={() => setFilter(f)}
                title={t(FILTER_KEYS[f])}
                className={[
                  'inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs transition-colors',
                  filter === f ? 'bg-accent text-on-accent' : 'text-text-secondary hover:bg-bg-elevated hover:text-text-primary',
                ].join(' ')}
              >
                <span className={`h-2.5 w-2.5 rounded-full ${FILTER_SWATCH[f]}`} aria-hidden />
                {t(FILTER_KEYS[f])}
              </button>
            ))}
          </div>
        </div>
        <ul className="grid min-h-0 flex-1 auto-rows-min grid-cols-4 gap-2 overflow-y-auto px-5 pb-4 sm:grid-cols-6 lg:grid-cols-9">
          {pool.map((i) => (
            <li key={i}>
              <button
                type="button"
                className={`${POOL_CARD_CLASS} ${cardAllowed(i) ? '' : 'cursor-not-allowed opacity-40'}`}
                aria-label={t('SealedBuildScreen.add', { name: cards[i].name })}
                disabled={!cardAllowed(i)}
                onClick={() => {
                  zoom.clear();
                  onToggle(i);
                }}
                {...zoom.bind(cards[i])}
              >
                <SealedCardImage card={cards[i]} />
              </button>
            </li>
          ))}
          {pool.length === 0 && (
            <li className="col-span-full py-6 text-center text-xs text-text-muted">{t('SealedBuildScreen.poolEmpty')}</li>
          )}
        </ul>
      </section>
      {footer}
      <SealedCardZoom zoom={zoom.zoom} />
    </div>
  );
}

