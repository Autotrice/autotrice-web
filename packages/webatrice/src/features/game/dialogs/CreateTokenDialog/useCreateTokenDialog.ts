import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useCardOverride, usePreference } from '@app/hooks';
import { TokenDTO, dexieService } from '@app/services';

import type { CreateTokenSubmit } from './CreateTokenDialog';

export type ChooserScope = 'all' | 'deck';

export interface CreateTokenDialogState {
  name: string;
  color: string;
  pt: string;
  types: string;
  annotation: string;
  destroyOnZoneChange: boolean;
  faceDown: boolean;
  count: number;
  error: string | null;

  scope: ChooserScope;
  search: string;
  availableTokens: TokenDTO[];
  filteredTokens: TokenDTO[];
  selectedTokenName: string | null;

  setScope: (value: ChooserScope) => void;
  setSearch: (value: string) => void;
  selectPredefinedToken: (token: TokenDTO) => void;

  handleNameChange: (value: string) => void;
  setColor: (value: string) => void;
  setPT: (value: string) => void;
  setTypes: (value: string) => void;
  setAnnotation: (value: string) => void;
  setDestroyOnZoneChange: (value: boolean) => void;
  setFaceDown: (value: boolean) => void;
  setCount: (value: number) => void;
  handleSubmit: (e?: React.FormEvent<HTMLFormElement>) => void;
}

export const CREATE_TOKEN_DEFAULT_COLOR = 'w';

// Desktop server-side MAX_NAME_LENGTH is 0xff (255). Client-side caps on
// the other free-text fields mirror that to prevent oversize-payload
// round-trips that the server would reject anyway.
export const MAX_NAME_LEN = 255;
export const MAX_PT_LEN = 255;
export const MAX_TYPES_LEN = 255;
export const MAX_ANNOTATION_LEN = 255;
/**
 * Upper bound on one create-token submission's quantity. Command_CreateToken has
 * no count field (one command per token) and Servatrice's default
 * security/max_command_count_per_interval is 20 commands per 10 s, so a larger
 * batch would be dropped and flood-lock the player with RespChatFlood.
 */
export const MAX_TOKEN_COUNT = 20;

export function clampTokenCount(value: number): number {
  if (!Number.isFinite(value)) {
    return 1;
  }
  return Math.min(Math.max(Math.trunc(value), 1), MAX_TOKEN_COUNT);
}

export interface UseCreateTokenDialogArgs {
  isOpen: boolean;
  onSubmit: (args: CreateTokenSubmit) => void;
  initial?: CreateTokenSubmit | null;
  predefinedTokenNames?: string[];
}

function colorFromToken(token: TokenDTO): string {
  const raw = token.prop?.value?.colors?.value ?? '';
  if (!raw) {
    return '';
  }
  const colors = raw.toLowerCase().split('').filter((c) => 'wubrgm'.includes(c));
  if (colors.length === 0) {
    return '';
  }
  if (colors.length > 1) {
    return 'm';
  }
  const first = colors[0];
  if (first === 'm') {
    return 'm';
  }
  if (first === 'w' || first === 'u' || first === 'b' || first === 'r' || first === 'g') {
    return first;
  }
  return '';
}

export function useCreateTokenDialog({
  isOpen,
  onSubmit,
  initial,
  predefinedTokenNames,
}: UseCreateTokenDialogArgs): CreateTokenDialogState {
  const { t } = useTranslation();
  const [name, setName] = useState('');
  const { pinnedPrintingId } = useCardOverride(name.trim());
  const [color, setColor] = useState(CREATE_TOKEN_DEFAULT_COLOR);
  const [pt, setPT] = useState('');
  const [types, setTypes] = useState('');
  const [annotation, setAnnotation] = useState('');
  const [destroyOnZoneChange, setDestroyOnZoneChange] = useState(true);
  const [faceDown, setFaceDown] = useState(false);
  const [count, setCountState] = useState(1);
  const [error, setError] = useState<string | null>(null);

  const [scope, setScope] = useState<ChooserScope>(predefinedTokenNames?.length ? 'deck' : 'all');
  const [search, setSearch] = useState('');
  const [availableTokens, setAvailableTokens] = useState<TokenDTO[]>([]);
  const [selectedTokenName, setSelectedTokenName] = useState<string | null>(null);
  const annotateTokens = usePreference('annotateTokens');

  useEffect(() => {
    if (isOpen) {
      setName(initial?.name ?? '');
      setColor(initial?.color ?? CREATE_TOKEN_DEFAULT_COLOR);
      setPT(initial?.pt ?? '');
      setTypes(initial?.types ?? '');
      setAnnotation(initial?.annotation ?? '');
      setDestroyOnZoneChange(initial?.destroyOnZoneChange ?? true);
      setFaceDown(initial?.faceDown ?? false);
      setCountState(1);
      setError(null);
      setSearch('');
      setSelectedTokenName(null);
      setScope(predefinedTokenNames?.length ? 'deck' : 'all');
    }
  }, [isOpen, initial, predefinedTokenNames]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    let cancelled = false;
    dexieService.tokens.toArray().then((tokens: TokenDTO[]) => {
      if (!cancelled) {
        setAvailableTokens(tokens);
      }
    }).catch(() => {
      if (!cancelled) {
        setAvailableTokens([]);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  const filteredTokens = useMemo(() => {
    const allowByScope = scope === 'deck' && predefinedTokenNames?.length
      ? new Set(predefinedTokenNames.map((n) => n.toLowerCase()))
      : null;
    const needle = search.trim().toLowerCase();
    return availableTokens.filter((token) => {
      const tokenName = token.name?.value ?? '';
      if (allowByScope && !allowByScope.has(tokenName.toLowerCase())) {
        return false;
      }
      if (needle && !tokenName.toLowerCase().includes(needle)) {
        return false;
      }
      return true;
    });
  }, [availableTokens, scope, search, predefinedTokenNames]);

  const handleNameChange = (value: string) => {
    setName(value.slice(0, MAX_NAME_LEN));
    if (error) {
      setError(null);
    }
  };

  const selectPredefinedToken = (token: TokenDTO) => {
    const tokenName = token.name?.value ?? '';
    setSelectedTokenName(tokenName);
    setName(tokenName.slice(0, MAX_NAME_LEN));
    setColor(colorFromToken(token));
    const ptRaw = token.prop?.value?.pt?.value ?? '';
    setPT(ptRaw.slice(0, MAX_PT_LEN));
    const typesRaw = token.prop?.value?.type?.value ?? '';
    setTypes(typesRaw.slice(0, MAX_TYPES_LEN));
    if (annotateTokens) {
      setAnnotation((token.text?.value ?? '').slice(0, MAX_ANNOTATION_LEN));
    }
    if (error) {
      setError(null);
    }
  };

  const setCount = (value: number) => setCountState(clampTokenCount(value));

  const handleSubmit = (e?: React.FormEvent<HTMLFormElement>) => {
    e?.preventDefault();
    if (name.trim().length === 0) {
      setError(t('CreateTokenDialog.validation.nameRequired'));
      return;
    }
    const payload: CreateTokenSubmit = {
      name: name.trim(),
      color,
      pt: pt.trim(),
      annotation: annotation.trim(),
      destroyOnZoneChange,
      faceDown,
    };
    const trimmedTypes = types.trim();
    if (!faceDown && trimmedTypes.length > 0) {
      payload.types = trimmedTypes;
    }
    payload.providerId = pinnedPrintingId ?? '';
    if (count > 1) {
      payload.count = count;
    }
    onSubmit(payload);
  };

  return {
    name,
    color,
    pt,
    types,
    annotation,
    destroyOnZoneChange,
    faceDown,
    count,
    error,
    scope,
    search,
    availableTokens,
    filteredTokens,
    selectedTokenName,
    setScope,
    setSearch,
    selectPredefinedToken,
    handleNameChange,
    setColor,
    setPT,
    setTypes,
    setAnnotation,
    setDestroyOnZoneChange,
    setFaceDown,
    setCount,
    handleSubmit,
  };
}
