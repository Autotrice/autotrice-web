
import { ZoneName, type CardSupportToken, type ZoneNameValue } from '@cockatrice/sockatrice';
import type { MenuShortcut } from '@app/feature-widgets/shortcuts';
import type { LookupCardFace, LookupResult, RelatedCardRef } from '@app/services';
import type { TFunction } from 'i18next';

import { isLandFrontFace, resolveCardTableRow, STACK_TABLE_ROW } from '../../battlefield/Battlefield/cardPlacement';
import type { CreateTokenRequest } from '../../ui/PlayerBoard/playerBoard.types';
import type { ContextMenuItem } from '../ContextMenu/ContextMenu';

export function resolveTokenMeta(
  tokenMeta: ReadonlyMap<string, LookupResult>,
  ref: Pick<RelatedCardRef, 'name' | 'scryfallId'>,
): LookupResult | undefined {
  return (ref.scryfallId ? tokenMeta.get(ref.scryfallId) : undefined) ?? tokenMeta.get(ref.name);
}

export function buildRelatedViewItems(
  t: TFunction,
  related: readonly RelatedCardRef[],
  resolvable: (name: string, ref?: RelatedCardRef) => boolean,
  onView: (ref: RelatedCardRef) => void,
): ContextMenuItem[] {
  if (!related.some((ref) => resolvable(ref.name, ref))) {
    return [];
  }
  return [
    { divider: true },
    {
      label: t('CardMenu.viewRelated'),
      submenu: related.map((ref) => ({ label: ref.name, onClick: () => onView(ref) })),
    },
  ];
}

interface RelatedTokenAction {
  label: (t: TFunction) => string;
  requests: CreateTokenRequest[];
}

const isSet = (attribute: string | undefined): boolean => attribute !== undefined;

function relatedTokenAction(ref: RelatedCardRef, tok: LookupResult | undefined, annotate: boolean): RelatedTokenAction {
  const tokPT = tok?.power != null && tok.toughness != null
    ? `${tok.power}/${tok.toughness}`
    : undefined;
  const tokColor = tok?.colors && tok.colors.length > 0
    ? tok.colors.length > 1
      ? 'm'
      : tok.colors[0].toLowerCase()
    : '';
  const tokProviderId = tok?.pinnedPrintingId ?? ref.scryfallId ?? '';
  const countPrefix = ref.count === 'x'
    ? 'X '
    : ref.count && /^\d+$/.test(ref.count) && Number(ref.count) > 1
      ? `${ref.count}x `
      : '';
  const ptPart = tokPT ? `${tokPT} ` : '';
  const { variable, count } = relationCount(ref);
  const fireCount = variable ? 1 : count;
  const tokTypes = tok?.typeLine?.trim();
  const request: CreateTokenRequest = {
    name: tok?.name ?? ref.name,
    color: tokColor,
    pt: tokPT ?? '',
    annotation: annotate ? tok?.text ?? '' : '',
    destroyOnZoneChange: !isSet(ref.persistent),
    faceDown: false,
    providerId: tokProviderId,
    ...(tokTypes ? { types: tokTypes } : {}),
  };
  return {
    label: (t) => t('CardMenu.token', { description: `${countPrefix}${ptPart}${ref.name}` }),
    requests: Array.from({ length: fireCount }, () => request),
  };
}

const TOKEN_WORD_RE = /\s*\bToken\b\s*$/i;
const tokenKey = (name: string): string => name.replace(TOKEN_WORD_RE, '').trim().toLowerCase();

/** A related ref the server's token list replaces; attach and non-token relations stay as they are. */
const isTokenRef = (ref: RelatedCardRef): boolean => !isSet(ref.attach) && (!ref.component || ref.component === 'token');

/** The related ref that stands for a token the server listed, if any. */
const refForToken = (tok: CardSupportToken, related: readonly RelatedCardRef[]): RelatedCardRef | undefined =>
  related.find((ref) => isTokenRef(ref) && tokenKey(ref.name) === tokenKey(tok.name));

/**
 * The refs the server's list doesn't cover: the ones that aren't tokens, and tokens it can't list
 * (it reads only a script's TokenScript, so Investigate's Clue or an amass Army is missing from it).
 */
function refsNotListed(related: readonly RelatedCardRef[], supportTokens: readonly CardSupportToken[]): RelatedCardRef[] {
  const listed = new Set(supportTokens.map((tok) => tokenKey(tok.name)));
  return related.filter((ref) => !isTokenRef(ref) || !listed.has(tokenKey(ref.name)));
}

/**
 * The action for a token the server listed: it creates exactly that token (`tokenScript`), sending the
 * rest of its description too so an older server, which ignores the script, still makes the right thing.
 * The matching related ref, if any, supplies the count and whether it persists.
 */
function scriptTokenAction(tok: CardSupportToken, related: readonly RelatedCardRef[]): RelatedTokenAction {
  const ref = refForToken(tok, related);
  const { variable, count } = ref ? relationCount(ref) : { variable: false, count: 1 };
  const countPrefix = ref?.count === 'x'
    ? 'X '
    : ref?.count && /^\d+$/.test(ref.count) && Number(ref.count) > 1
      ? `${ref.count}x `
      : '';
  const request: CreateTokenRequest = {
    name: tok.name,
    color: tok.color,
    pt: tok.pt,
    annotation: tok.annotation,
    destroyOnZoneChange: !ref || !isSet(ref.persistent),
    faceDown: false,
    providerId: '',
    tokenScript: tok.script,
    ...(tok.types ? { types: tok.types } : {}),
  };
  const shown = tok.name.replace(TOKEN_WORD_RE, '').trim() || tok.name;
  return {
    label: (t) => t('CardMenu.token', { description: `${countPrefix}${tok.pt ? `${tok.pt} ` : ''}${shown}` }),
    requests: Array.from({ length: variable ? 1 : count }, () => request),
  };
}

/**
 * The "Token:" actions for a card. With the server's token list: one per listed token plus the refs
 * the list doesn't cover. Without one (older server, face with none, not loaded): one per
 * related ref, exactly as before.
 */
function tokenActions(
  related: readonly RelatedCardRef[],
  tokenMeta: ReadonlyMap<string, LookupResult>,
  annotate: boolean,
  supportTokens: readonly CardSupportToken[] | null | undefined,
): RelatedTokenAction[] {
  const byName = (ref: RelatedCardRef) => relatedTokenAction(ref, resolveTokenMeta(tokenMeta, ref), annotate);
  if (!supportTokens || supportTokens.length === 0) {
    return related.map(byName);
  }
  return [
    ...supportTokens.map((tok) => scriptTokenAction(tok, related)),
    ...refsNotListed(related, supportTokens).map(byName),
  ];
}

const actionItem = (t: TFunction, action: RelatedTokenAction, onCreateToken: CreateTokenHandler | undefined): ContextMenuItem => ({
  label: action.label(t),
  onClick: () => {
    if (onCreateToken) {
      action.requests.forEach((request) => onCreateToken(request));
    }
  },
});

export function buildRelatedTokenItems(
  t: TFunction,
  related: readonly RelatedCardRef[],
  tokenMeta: ReadonlyMap<string, LookupResult>,
  onCreateToken: CreateTokenHandler | undefined,
  annotate = false,
  supportTokens?: readonly CardSupportToken[] | null,
): ContextMenuItem[] {
  return tokenActions(related, tokenMeta, annotate, supportTokens).map((action) => actionItem(t, action, onCreateToken));
}

export type CreateTokenHandler = (request: CreateTokenRequest) => void;

/**
 * Scryfall layouts we treat as transformable (present two physical
 * faces the user can flip between via Command_CreateToken.
 * TRANSFORM_INTO). Adventure / split / flip layouts DON'T qualify —
 * they have two "faces" in the data model but the physical card
 * doesn't flip in play. Reversible cards (Zendikar Rising) DO
 * qualify: both faces are legal at once and the player can decide
 * which one is "up."
 */
const TRANSFORMABLE_LAYOUTS = new Set(['transform', 'modal_dfc', 'reversible_card']);

type TransformMeta = { layout?: string; faces?: LookupCardFace[] } | undefined;

export interface TransformItemOptions {
  targetZone?: ZoneNameValue;
  zone?: ZoneNameValue;
  providerId?: string;
  labelKey?: 'CardMenu.transform' | 'CardMenu.playFlipside';
  playToStack?: boolean;
}

function resolveTransformZone(target: LookupCardFace, options?: TransformItemOptions): ZoneNameValue | undefined {
  if (options?.zone) {
    return options.zone;
  }
  if (options?.targetZone !== ZoneName.HAND || !target.typeLine) {
    return undefined;
  }
  const tableRow = resolveCardTableRow({ typeLine: target.typeLine });
  // A land face is played as a land, never cast onto the stack.
  return (!isLandFrontFace({ typeLine: target.typeLine }) && (options.playToStack ? tableRow !== 0 : tableRow === STACK_TABLE_ROW))
    ? ZoneName.STACK
    : ZoneName.TABLE;
}

function transformAction(
  parentMeta: TransformMeta,
  sourceCardId: number | undefined,
  parentName: string,
  annotate: boolean,
  options?: TransformItemOptions,
): RelatedTokenAction | null {
  if (!parentMeta || sourceCardId == null) {
    return null;
  }
  if (!parentMeta.layout || !TRANSFORMABLE_LAYOUTS.has(parentMeta.layout)) {
    return null;
  }
  const faces = parentMeta.faces ?? [];
  if (faces.length < 2) {
    return null;
  }
  // Determine which face is currently showing. Simplest heuristic:
  // Scryfall's `card_faces[0]` is the front. The parent card's
  // display name here is `parentName` (whichever face the server
  // currently reports); if it matches the front-face name, target
  // the back. Otherwise target the front. Handles the case where
  // an already-transformed card should flip back.
  const front = faces[0];
  const back = faces[1];
  const target = parentName === front.name ? back : front;
  const targetPT = target.power != null && target.toughness != null
    ? `${target.power}/${target.toughness}`
    : undefined;
  const targetColor = target.colors && target.colors.length > 0
    ? target.colors.length > 1
      ? 'm'
      : target.colors[0].toLowerCase()
    : '';
  const zone = resolveTransformZone(target, options);
  return {
    label: (t) => options?.labelKey === 'CardMenu.playFlipside'
      ? t('CardMenu.playFlipside', { name: target.name })
      : t('CardMenu.transform', { name: target.name }),
    requests: [{
      name: target.name,
      color: targetColor,
      pt: targetPT ?? '',
      annotation: annotate ? target.text ?? '' : '',
      destroyOnZoneChange: false,
      faceDown: false,
      ...(options?.providerId ? { providerId: options.providerId } : {}),
      ...(zone ? { zone } : {}),
      ...(options?.targetZone ? { targetZone: options.targetZone } : {}),
      targetCardId: sourceCardId,
      targetMode: 'transform_into',
    }],
  };
}

export function buildTransformItems(
  t: TFunction,
  parentMeta: TransformMeta,
  sourceCardId: number | undefined,
  parentName: string,
  onCreateToken: CreateTokenHandler | undefined,
  annotate = false,
  options?: TransformItemOptions,
): ContextMenuItem[] {
  const action = onCreateToken ? transformAction(parentMeta, sourceCardId, parentName, annotate, options) : null;
  return action ? [actionItem(t, action, onCreateToken)] : [];
}

export interface RelatedCardSource {
  related: readonly RelatedCardRef[];
  tokenMeta: ReadonlyMap<string, LookupResult>;
  parentMeta: TransformMeta;
  sourceCardId: number | undefined;
  parentName: string;
  annotate?: boolean;
  /** Response_CardSupport.tokens for the source card; null, undefined or empty keeps the name-based items. */
  supportTokens?: readonly CardSupportToken[] | null;
}

export function relationCount(ref: Pick<RelatedCardRef, 'count'>): { variable: boolean; count: number } {
  const raw = ref.count;
  if (raw == null) {
    return { variable: false, count: 1 };
  }
  const variable = raw.startsWith('x');
  const parsed = parseInt(raw.startsWith('x=') ? raw.slice(2) : variable ? '' : raw, 10);
  return { variable, count: Number.isFinite(parsed) && parsed >= 1 ? parsed : 1 };
}

export interface CreateAllRelated {
  requests: CreateTokenRequest[];
  prompt?: { request: CreateTokenRequest; defaultCount: number };
  lastToken?: CreateTokenRequest;
}

function repeatTokenRequest(ref: RelatedCardRef, tok: LookupResult | undefined, annotate: boolean): CreateTokenRequest {
  return {
    name: tok?.name ?? ref.name,
    color: tok?.colors?.[0]?.toLowerCase() ?? '',
    pt: tok?.power != null && tok.toughness != null ? `${tok.power}/${tok.toughness}` : '',
    annotation: annotate ? tok?.text ?? '' : '',
    destroyOnZoneChange: true,
    faceDown: false,
    providerId: tok?.pinnedPrintingId ?? ref.scryfallId ?? '',
  };
}

export function createAllRelated(source: RelatedCardSource): CreateAllRelated {
  const annotate = source.annotate ?? false;
  const repeatToken = (ref: RelatedCardRef) => repeatTokenRequest(ref, resolveTokenMeta(source.tokenMeta, ref), annotate);
  const runOne = (ref: RelatedCardRef): CreateAllRelated => {
    const { requests } = relatedTokenAction(ref, resolveTokenMeta(source.tokenMeta, ref), annotate);
    const { variable, count } = relationCount(ref);
    const lastToken = isSet(ref.attach) ? undefined : repeatToken(ref);
    return variable
      ? { requests: [], prompt: { request: requests[0], defaultCount: count }, lastToken }
      : { requests, lastToken };
  };
  const createEach = (refs: readonly RelatedCardRef[]): CreateAllRelated => {
    const created = refs.filter((ref) => !isSet(ref.attach) && !relationCount(ref).variable);
    return {
      requests: created.flatMap((ref) => relatedTokenAction(ref, resolveTokenMeta(source.tokenMeta, ref), annotate).requests),
      lastToken: created.length > 0 ? repeatToken(created[0]) : undefined,
    };
  };

  const transform = transformAction(source.parentMeta, source.sourceCardId, source.parentName, annotate);
  const listed = source.supportTokens && source.supportTokens.length > 0 ? source.supportTokens : undefined;
  if (listed) {
    // The same rules as below, with each listed token standing in for its related ref.
    const scripted = listed.map((tok) => {
      const ref = refForToken(tok, source.related);
      return {
        requests: scriptTokenAction(tok, source.related).requests,
        ...(ref ? relationCount(ref) : { variable: false, count: 1 }),
        excluded: !!ref && isSet(ref.exclude),
      };
    });
    const rest = refsNotListed(source.related, listed);
    const wanted = scripted.filter((tok) => !tok.excluded);
    const wantedRefs = rest.filter((ref) => !isSet(ref.exclude) && !isSet(ref.attach));
    if (wanted.length === 1 && wantedRefs.length === 0) {
      const [{ requests, variable, count }] = wanted;
      return variable
        ? { requests: [], prompt: { request: requests[0], defaultCount: count }, lastToken: requests[0] }
        : { requests, lastToken: requests[0] };
    }
    if (wanted.length === 0 && wantedRefs.length === 1) {
      return runOne(wantedRefs[0]);
    }
    const allExcluded = wanted.length + wantedRefs.length === 0;
    const made = (allExcluded ? scripted : wanted).filter((tok) => !tok.variable).flatMap((tok) => tok.requests);
    const others = createEach(allExcluded ? rest : wantedRefs);
    return { requests: [...made, ...others.requests], lastToken: made[0] ?? others.lastToken };
  }
  if (source.related.length + (transform ? 1 : 0) === 1) {
    return transform ? { requests: transform.requests } : runOne(source.related[0]);
  }
  const nonExcluded = source.related.filter((ref) => !isSet(ref.exclude) && !isSet(ref.attach));
  if (nonExcluded.length === 1) {
    return runOne(nonExcluded[0]);
  }
  return createEach(nonExcluded.length === 0 ? source.related : nonExcluded);
}

export function buildRelatedActionItems(
  t: TFunction,
  source: RelatedCardSource,
  onCreateToken: CreateTokenHandler | undefined,
  createAllShortcut: MenuShortcut,
  onCreateAll: () => void,
): ContextMenuItem[] {
  const items = [
    ...buildRelatedTokenItems(t, source.related, source.tokenMeta, onCreateToken, source.annotate, source.supportTokens),
    ...buildTransformItems(t, source.parentMeta, source.sourceCardId, source.parentName, onCreateToken, source.annotate),
  ];
  const shortcut = createAllShortcut.shortcut ? createAllShortcut : null;
  if (items.length === 1) {
    return [{ ...items[0], ...shortcut, onClick: onCreateAll }];
  }
  if (items.length === 0) {
    return items;
  }
  return [
    ...items,
    {
      label: t('CardMenu.allTokens'),
      ...shortcut,
      onClick: onCreateAll,
    },
  ];
}
