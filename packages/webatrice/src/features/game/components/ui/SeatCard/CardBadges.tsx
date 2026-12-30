import { memo } from 'react';
import { useTranslation } from 'react-i18next';

/**
 * Pill for until-end-of-turn buffs the server tracks for a card, e.g. "+2/+2, Trample".
 * The summary is shown on the card; the full wording is the hover title.
 */
export const EotBuffPill = memo(function EotBuffPill({ buffs }: { buffs: string }) {
  const { t } = useTranslation();
  const text = buffs.trim();
  if (!text) {
    return null;
  }
  return (
    <span
      data-eot-buffs={text}
      title={t('SeatCard.eotBuffsTitle', { buffs: text })}
      aria-label={t('SeatCard.eotBuffsTitle', { buffs: text })}
      className="inline-block max-w-full truncate rounded bg-status-warning px-1 py-[1px] font-bold leading-none text-black shadow"
      style={{ fontSize: 'calc(var(--card-width, 72px) * 0.13)' }}
    >
      {text}
    </span>
  );
});

/** Chip marking a stack object as an ability of `name` (the source), not a card. */
export const AbilityChip = memo(function AbilityChip({ name }: { name: string }) {
  const { t } = useTranslation();
  const text = name.trim();
  return (
    <span
      data-ability-chip={text}
      title={t('SeatCard.abilityTitle', { name: text })}
      className={[
        'inline-block max-w-full truncate rounded border border-dashed border-accent bg-over-art-backdrop px-1 py-[1px]',
        'font-bold leading-none text-over-art-text shadow',
      ].join(' ')}
      style={{ fontSize: 'calc(var(--card-width, 72px) * 0.13)' }}
    >
      {t('SeatCard.abilityChip', { name: text })}
    </span>
  );
});

/** Chip naming the card a permanent is a copy of ("Copy of Grizzly Bears"), from the server's `copy_of`. */
export const CopyOfChip = memo(function CopyOfChip({ name }: { name: string }) {
  const { t } = useTranslation();
  const text = name.trim();
  if (!text) {
    return null;
  }
  return (
    <span
      data-copy-of={text}
      title={t('SeatCard.copyOfTitle', { name: text })}
      aria-label={t('SeatCard.copyOfTitle', { name: text })}
      className={[
        'inline-block max-w-full truncate rounded bg-over-art-backdrop px-1 py-[1px]',
        'font-bold leading-none text-over-art-text shadow',
      ].join(' ')}
      style={{ fontSize: 'calc(var(--card-width, 72px) * 0.13)' }}
    >
      {t('SeatCard.copyOfChip', { name: text })}
    </span>
  );
});

/** Pill for the type and/or colour the server has chosen for a permanent (`chosen`), e.g. "Elf, Red". */
export const ChosenPill = memo(function ChosenPill({ text }: { text: string }) {
  const { t } = useTranslation();
  const label = text.trim();
  if (!label) {
    return null;
  }
  return (
    <span
      data-chosen={label}
      title={t('SeatCard.chosenTitle', { chosen: label })}
      aria-label={t('SeatCard.chosenTitle', { chosen: label })}
      className="inline-block max-w-full truncate rounded bg-accent px-1 py-[1px] font-bold leading-none text-bg-base shadow"
      style={{ fontSize: 'calc(var(--card-width, 72px) * 0.13)' }}
    >
      {label}
    </span>
  );
});

/**
 * One compact chip per keyword the server grants a permanent (`granted_keywords`), e.g. "Flying".
 * These are the keywords granted by continuous statics, never the card's printed ones.
 */
export const GrantedKeywordChips = memo(function GrantedKeywordChips({ keywords }: { keywords?: readonly string[] }) {
  const { t } = useTranslation();
  const items = (keywords ?? []).map((keyword) => keyword.trim()).filter(Boolean);
  if (items.length === 0) {
    return null;
  }
  return (
    <>
      {items.map((keyword, i) => (
        <span
          key={`${keyword}-${i}`}
          data-granted-keyword={keyword}
          title={t('SeatCard.grantedKeywordsTitle', { keywords: keyword })}
          aria-label={t('SeatCard.grantedKeywordsTitle', { keywords: keyword })}
          className={[
            'inline-block max-w-full truncate rounded bg-over-art-backdrop px-1 py-[1px]',
            'font-bold leading-none text-over-art-text shadow',
          ].join(' ')}
          style={{ fontSize: 'calc(var(--card-width, 72px) * 0.13)' }}
        >
          {keyword}
        </span>
      ))}
    </>
  );
});

/** Small "Phased out" badge for a permanent that has phased out (server `phased_out`). Informational only. */
export const PhasedOutBadge = memo(function PhasedOutBadge() {
  const { t } = useTranslation();
  return (
    <span
      data-phased-out="true"
      title={t('SeatCard.phasedOutTitle')}
      aria-label={t('SeatCard.phasedOutTitle')}
      role="img"
      className="inline-block rounded bg-over-art-backdrop px-1 py-[1px] font-bold leading-none text-over-art-text shadow"
      style={{ fontSize: 'calc(var(--card-width, 72px) * 0.13)' }}
    >
      {t('SeatCard.phasedOutBadge')}
    </span>
  );
});

/**
 * "Token" badge for a permanent the server marks with `destroy_on_zone_change`
 * (a token, including a token copy of a card). Informational only.
 */
export const TokenBadge = memo(function TokenBadge() {
  const { t } = useTranslation();
  return (
    <span
      data-token="true"
      title={t('SeatCard.tokenTitle')}
      aria-label={t('SeatCard.tokenTitle')}
      role="img"
      className={
        'inline-block rounded bg-over-art-backdrop px-1 py-[1px] '
        + 'font-bold leading-none text-over-art-text shadow'
      }
      style={{ fontSize: 'calc(var(--card-width, 72px) * 0.13)' }}
    >
      {t('SeatCard.tokenBadge')}
    </span>
  );
});

/** "Suspected" badge for a permanent the server reports as `suspected` (menace, can't block). Informational only. */
export const SuspectedBadge = memo(function SuspectedBadge() {
  const { t } = useTranslation();
  return (
    <span
      data-suspected="true"
      title={t('SeatCard.suspectedTitle')}
      aria-label={t('SeatCard.suspectedTitle')}
      role="img"
      className={
        'inline-block rounded border border-status-warning bg-over-art-backdrop px-1 py-[1px] '
        + 'font-bold leading-none text-over-art-text shadow'
      }
      style={{ fontSize: 'calc(var(--card-width, 72px) * 0.13)' }}
    >
      {t('SeatCard.suspectedBadge')}
    </span>
  );
});

/** "Exerted" badge for a permanent the server reports as `exerted` (it skipped its next untap step). Informational only. */
export const ExertedBadge = memo(function ExertedBadge() {
  const { t } = useTranslation();
  return (
    <span
      data-exerted="true"
      title={t('SeatCard.exertedTitle')}
      aria-label={t('SeatCard.exertedTitle')}
      role="img"
      className={
        'inline-block rounded bg-status-warning px-1 py-[1px] '
        + 'font-bold leading-none text-black shadow'
      }
      style={{ fontSize: 'calc(var(--card-width, 72px) * 0.13)' }}
    >
      {t('SeatCard.exertedBadge')}
    </span>
  );
});

/** Pill naming a Room permanent's unlocked doors (server `unlocked_doors`), joined with ", ". Informational only. */
export const UnlockedDoorsPill = memo(function UnlockedDoorsPill({ doors }: { doors?: readonly string[] }) {
  const { t } = useTranslation();
  const items = (doors ?? []).map((door) => door.trim()).filter(Boolean);
  if (items.length === 0) {
    return null;
  }
  const text = items.join(', ');
  return (
    <span
      data-unlocked-doors={text}
      title={t('SeatCard.unlockedDoorsTitle', { doors: text })}
      aria-label={t('SeatCard.unlockedDoorsTitle', { doors: text })}
      className={
        'inline-block max-w-full truncate rounded bg-over-art-backdrop px-1 py-[1px] '
        + 'font-bold leading-none text-over-art-text shadow'
      }
      style={{ fontSize: 'calc(var(--card-width, 72px) * 0.13)' }}
    >
      {text}
    </span>
  );
});

/** "Prepared" badge for a permanent the server reports as `prepared` (its prepare spell may be cast). Informational only. */
export const PreparedBadge = memo(function PreparedBadge() {
  const { t } = useTranslation();
  return (
    <span
      data-prepared="true"
      title={t('SeatCard.preparedTitle')}
      aria-label={t('SeatCard.preparedTitle')}
      role="img"
      className={
        'inline-block rounded border border-accent bg-over-art-backdrop px-1 py-[1px] '
        + 'font-bold leading-none text-over-art-text shadow'
      }
      style={{ fontSize: 'calc(var(--card-width, 72px) * 0.13)' }}
    >
      {t('SeatCard.preparedBadge')}
    </span>
  );
});

/** Pill naming the players goading a permanent (server `goaded_by`, #4306), e.g. "goaded (by Alice)". */
export const GoadedPill = memo(function GoadedPill({ names }: { names?: readonly string[] }) {
  const { t } = useTranslation();
  const items = (names ?? []).map((name) => name.trim()).filter(Boolean);
  if (items.length === 0) {
    return null;
  }
  const text = items.join(', ');
  const label = t('SeatCard.goadedBadge', { names: text });
  const className = 'inline-block max-w-full truncate rounded border border-status-warning bg-over-art-backdrop '
    + 'px-1 py-[1px] font-bold leading-none text-over-art-text shadow';
  return (
    <span
      data-goaded-by={text}
      title={t('SeatCard.goadedTitle', { names: text })}
      aria-label={t('SeatCard.goadedTitle', { names: text })}
      className={className}
      style={{ fontSize: 'calc(var(--card-width, 72px) * 0.13)' }}
    >
      {label}
    </span>
  );
});

/** "must attack" badge for a permanent that must attack if able (server `must_attack`, #4306). Informational only. */
export const MustAttackBadge = memo(function MustAttackBadge() {
  const { t } = useTranslation();
  return (
    <span
      data-must-attack="true"
      title={t('SeatCard.mustAttackTitle')}
      aria-label={t('SeatCard.mustAttackTitle')}
      role="img"
      className="inline-block rounded bg-status-warning px-1 py-[1px] font-bold leading-none text-black shadow"
      style={{ fontSize: 'calc(var(--card-width, 72px) * 0.13)' }}
    >
      {t('SeatCard.mustAttackBadge')}
    </span>
  );
});

/** Small "zz" marker for a creature that is summoning sick (server `summoning_sick`, no haste). Informational only. */
export const SummoningSickMarker = memo(function SummoningSickMarker() {
  const { t } = useTranslation();
  return (
    <span
      data-summoning-sick="true"
      title={t('SeatCard.summoningSickTitle')}
      aria-label={t('SeatCard.summoningSickTitle')}
      role="img"
      className="inline-block rounded bg-over-art-backdrop px-[2px] py-[1px] font-bold leading-none text-over-art-text opacity-80 shadow"
      style={{ fontSize: 'calc(var(--card-width, 72px) * 0.13)' }}
    >
      {t('SeatCard.summoningSickBadge')}
    </span>
  );
});
