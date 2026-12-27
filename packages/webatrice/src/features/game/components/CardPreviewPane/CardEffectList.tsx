import { memo } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle, BookOpen, Copy, Flame, Ghost, HeartCrack, Hexagon, Hourglass, Link, Link2, Sparkles, Swords, Tag,
  Unlock, User, Zap, type LucideIcon,
} from 'lucide-react';

import type { PreviewCard } from '../ui/CardPreviewContext';

function signed(n: number): string {
  return n >= 0 ? `+${n}` : `${n}`;
}

/**
 * Signed P/T delta between the in-game stats and the printed base, e.g. "+1/+0" or "-1/+0".
 * Returns null when either side is missing, non-numeric (`*`, `1+*`) or unchanged.
 */
export function formatPtDelta(pt?: string, basePT?: string): string | null {
  if (!pt || !basePT) {
    return null;
  }
  const [power, toughness] = pt.split('/');
  const [basePower, baseToughness] = basePT.split('/');
  const [p, t, bp, bt] = [power, toughness, basePower, baseToughness].map((value) => (
    value == null || value.trim() === '' ? Number.NaN : Number(value)
  ));
  if ([p, t, bp, bt].some((value) => !Number.isFinite(value))) {
    return null;
  }
  if (p === bp && t === bt) {
    return null;
  }
  return `${signed(p - bp)}/${signed(t - bt)}`;
}

/**
 * Read-only list of the modifiers a battlefield card carries, shown under its counters in the info
 * panel. Rows keep a fixed order so the list does not reshuffle as effects come and go:
 * P/T delta, end-of-turn buffs, granted keywords, chosen, unlocked doors, copy, token, prepared, suspected,
 * exerted, phased out, summoning sick, damage, owner.
 */
export const CardEffectList = memo(function CardEffectList({ card }: { card?: PreviewCard | null }) {
  const { t } = useTranslation();
  if (!card) {
    return null;
  }
  const rows: { kind: string; icon: LucideIcon; label: string; value?: string }[] = [];
  const ptDelta = formatPtDelta(card.pt, card.basePT);
  if (ptDelta) {
    // Current P/T with its change: the enlarged card image still prints the base value.
    rows.push({ kind: 'pt-delta', icon: Swords, label: t('CardPreviewPane.effectPt'), value: `${card.pt} (${ptDelta})` });
  }
  if (card.eotBuffs?.trim()) {
    rows.push({ kind: 'eot-buffs', icon: Flame, label: t('CardPreviewPane.effectEotBuffs'), value: card.eotBuffs.trim() });
  }
  if (card.grantedKeywords?.length) {
    rows.push({
      kind: 'granted-keywords',
      icon: Sparkles,
      label: t('CardPreviewPane.effectGrantedKeywords'),
      value: card.grantedKeywords.join(', '),
    });
  }
  if (card.goadedBy?.length) {
    rows.push({
      kind: 'goaded',
      icon: Swords,
      label: t('CardPreviewPane.effectGoaded'),
      value: card.goadedBy.join(', '),
    });
  }
  if (card.mustAttack) {
    rows.push({ kind: 'must-attack', icon: Swords, label: t('CardPreviewPane.effectMustAttack') });
  }
  if (card.chosen?.trim()) {
    rows.push({ kind: 'chosen', icon: Tag, label: t('CardPreviewPane.effectChosen'), value: card.chosen.trim() });
  }
  if (card.unlockedDoors?.length) {
    rows.push({
      kind: 'unlocked-doors',
      icon: Unlock,
      label: t('CardPreviewPane.effectUnlockedDoors'),
      value: card.unlockedDoors.join(', '),
    });
  }
  if (card.copyOf?.trim()) {
    rows.push({ kind: 'copy-of', icon: Copy, label: t('CardPreviewPane.effectCopyOf'), value: card.copyOf.trim() });
  }
  if (card.token) {
    rows.push({ kind: 'token', icon: Hexagon, label: t('CardPreviewPane.effectToken') });
  }
  if (card.prepared) {
    rows.push({ kind: 'prepared', icon: BookOpen, label: t('CardPreviewPane.effectPrepared') });
  }
  if (card.suspected) {
    rows.push({ kind: 'suspected', icon: AlertTriangle, label: t('CardPreviewPane.effectSuspected') });
  }
  if (card.exerted) {
    rows.push({ kind: 'exerted', icon: Zap, label: t('CardPreviewPane.effectExerted') });
  }
  if (card.phasedOut) {
    rows.push({ kind: 'phased-out', icon: Ghost, label: t('CardPreviewPane.effectPhasedOut') });
  }
  if (card.summoningSick) {
    rows.push({ kind: 'summoning-sick', icon: Hourglass, label: t('CardPreviewPane.effectSummoningSick') });
  }
  if (card.damage != null && card.damage > 0) {
    rows.push({ kind: 'damage', icon: HeartCrack, label: t('CardPreviewPane.effectDamage'), value: String(card.damage) });
  }
  if (card.originalOwnerName?.trim()) {
    rows.push({ kind: 'owner', icon: User, label: t('CardPreviewPane.effectOwner'), value: card.originalOwnerName.trim() });
  }
  if (card.attachedNames?.length) {
    rows.push({
      kind: 'attached',
      icon: Link2,
      label: t('CardPreviewPane.effectAttached'),
      value: card.attachedNames.join(', '),
    });
  }
  if (card.attachedToName?.trim()) {
    rows.push({
      kind: 'attached-to',
      icon: Link,
      label: t('CardPreviewPane.effectAttachedTo'),
      value: card.attachedToName.trim(),
    });
  }
  if (rows.length === 0) {
    return null;
  }
  return (
    <ul
      aria-label={t('CardPreviewPane.effects')}
      data-effect-list="true"
      className="m-0 flex w-full shrink-0 list-none flex-col gap-0.5 p-0 text-[11.5px] text-text-primary"
    >
      {rows.map(({ kind, icon: Icon, label, value }) => (
        <li key={kind} data-effect={kind} className="flex min-w-0 items-center gap-1.5">
          <Icon size={12} aria-hidden className="shrink-0 text-text-muted" />
          <span className="truncate">
            {label}
            {value && <span className="ml-1 font-medium text-text-secondary">{value}</span>}
          </span>
        </li>
      ))}
    </ul>
  );
});
