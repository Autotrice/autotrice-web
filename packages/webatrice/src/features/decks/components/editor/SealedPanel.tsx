import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Minus, Plus } from 'lucide-react';

import { IconButton, SectionLabel } from '@app/components';
import type { PrereleasePoolMeta } from '@app/types';

import { BASIC_LANDS, fetchBasicPrintings, type BasicLandName, type BasicPrintings } from '../../prerelease/basicPrintings';
import { basicIdentity } from '../../prerelease/commanderSealed';
import { sealedShape, type ShapeLine } from '../../prerelease/sealedCurve';
import type { DeckCard } from '../../types';

export interface SealedPanelProps {
  cards: readonly DeckCard[];
  prerelease: PrereleasePoolMeta | undefined;
  /** Adds one basic to the main deck in the given printing (none: the default printing). */
  onAddBasic: (name: BasicLandName, scryfallId?: string) => void;
  /** Removes one basic of this name from the main deck. */
  onRemoveBasic: (name: BasicLandName) => void;
  /** For tests: skips the Scryfall lookup. */
  printings?: BasicPrintings;
}

const VERDICT_KEYS = { under: 'SealedPanel.verdict.under', over: 'SealedPanel.verdict.over' } as const;

const TOTAL_KEYS: Record<string, 'SealedPanel.total.lands' | 'SealedPanel.total.spells' | 'SealedPanel.total.creatures'> = {
  lands: 'SealedPanel.total.lands',
  spells: 'SealedPanel.total.spells',
  creatures: 'SealedPanel.total.creatures',
};

const VERDICT_CLASS: Record<ShapeLine['verdict'], string> = {
  under: 'text-warning',
  ok: 'text-success',
  over: 'text-warning',
};

function ShapeRow({ line, label }: { line: ShapeLine; label: string }) {
  const { t } = useTranslation();
  return (
    <li className="flex items-center justify-between gap-2 text-xs">
      <span className="text-text-secondary">{label}</span>
      <span className="tabular-nums">
        <span className={VERDICT_CLASS[line.verdict]}>{line.count}</span>
        <span className="text-text-muted">
          {' '}
          {t('SealedPanel.target', { min: line.min, max: line.max })}
          {line.verdict !== 'ok' && ` · ${t(VERDICT_KEYS[line.verdict])}`}
        </span>
      </span>
    </li>
  );
}

/**
 * Prerelease decks: the deck against the usual 40-card sealed shape (advice only, #265) and steppers that add basics
 * from the event set's own printings (#266). Basics are unlimited and never count against the pool.
 */
export function SealedPanel({ cards, prerelease, onAddBasic, onRemoveBasic, printings: given }: SealedPanelProps) {
  const { t } = useTranslation();
  const commander = prerelease?.commander === true;
  const shape = useMemo(() => sealedShape(cards), [cards]);
  const [printings, setPrintings] = useState<BasicPrintings | undefined>(given);
  const [chosen, setChosen] = useState<Partial<Record<BasicLandName, string>>>({});
  const set = prerelease?.set;
  const mainCount = cards.filter((c) => c.category === 'main').reduce((n, c) => n + c.quantity, 0);
  const commanderName = cards.find((c) => c.isCommander)?.name;
  const identity = prerelease?.identity;
  const identitySet = new Set(identity ?? []);
  const basicAllowed = (name: BasicLandName) =>
    !commander || identity === undefined || basicIdentity(name) === '' || identitySet.has(basicIdentity(name));

  useEffect(() => {
    if (given || !set) {
      return;
    }
    const controller = new AbortController();
    fetchBasicPrintings(set, controller.signal).then(setPrintings).catch(() => undefined);
    return () => controller.abort();
  }, [given, set]);

  const inMain = (name: string) => cards
    .filter((c) => c.category === 'main' && c.name === name)
    .reduce((n, c) => n + c.quantity, 0);

  return (
    <section className="flex flex-col gap-3 border-t border-border-subtle pt-4" aria-label={t('SealedPanel.title')}>
      <SectionLabel>{t('SealedPanel.title')}</SectionLabel>
      {commander ? (
        <ul className="flex flex-col gap-1 text-xs text-text-secondary" aria-label={t('SealedPanel.commanderSummary')}>
          <li className="tabular-nums">{t('SealedPanel.commanderCount', { count: mainCount, size: 100 })}</li>
          <li>
            {commanderName
              ? t('SealedPanel.commanderName', { name: commanderName })
              : t('SealedPanel.commanderMissing')}
          </li>
        </ul>
      ) : (
        <>
          <ul className="flex flex-col gap-1" aria-label={t('SealedPanel.shape')}>
            {shape.totals.map((line) => <ShapeRow key={line.key} line={line} label={t(TOTAL_KEYS[line.key])} />)}
          </ul>
          <ul className="flex flex-col gap-1" aria-label={t('SealedPanel.curve')}>
            {shape.curve.map((line) => (
              <ShapeRow key={line.key} line={line} label={t('SealedPanel.manaValue', { value: line.key })} />
            ))}
          </ul>
          <p className="text-[11px] text-text-muted">{t('SealedPanel.adviceOnly')}</p>
        </>
      )}
      <ul className="flex flex-col gap-1.5" aria-label={t('SealedPanel.basics')}>
        {BASIC_LANDS.map((name) => {
          const options = printings?.[name] ?? [];
          const pick = chosen[name] ?? options[0]?.scryfallId;
          const count = inMain(name);
          return (
            <li key={name} className="flex items-center gap-1.5 text-xs">
              <span className="w-16 text-text-secondary">{name}</span>
              <IconButton
                size="sm"
                label={t('SealedPanel.removeBasic', { name })}
                disabled={count === 0}
                onClick={() => onRemoveBasic(name)}
              >
                <Minus size={12} />
              </IconButton>
              <span className="w-5 text-center tabular-nums" aria-label={t('SealedPanel.basicCount', { name, count })}>{count}</span>
              <IconButton
                size="sm"
                label={t('SealedPanel.addBasic', { name })}
                disabled={!basicAllowed(name)}
                onClick={() => onAddBasic(name, pick)}
              >
                <Plus size={12} />
              </IconButton>
              {options.length > 1 && (
                <select
                  aria-label={t('SealedPanel.printing', { name })}
                  value={pick}
                  onChange={(e) => setChosen((c) => ({ ...c, [name]: e.target.value }))}
                  className="min-w-0 flex-1 rounded-ui-sm border border-border-subtle bg-bg-elevated px-1 py-0.5 text-[11px]"
                >
                  {options.map((o) => (
                    <option key={o.scryfallId} value={o.scryfallId}>
                      {o.fullArt ? t('SealedPanel.fullArtPrinting', { number: o.collectorNumber }) : `#${o.collectorNumber}`}
                    </option>
                  ))}
                </select>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
