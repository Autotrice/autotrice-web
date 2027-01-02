/* eslint-disable local-i18n/no-untranslated-text -- card rules text in test fixtures */
// The real tap decision, radial, mana and ability hooks wired over bare card elements, without mounting <Game />.
import { useCallback, useMemo, useRef, useState } from 'react';
import { fireEvent } from '@testing-library/react';
import { ZoneName } from '@autotrice/sockatrice';

import { createMockWebClient, renderWithProviders } from '../../../__test-utils__';
import type { GameDialogs } from '../hooks/useGameDialogs';
import type { SeatSelection } from '../hooks/useSeatSelection';
import { GameDialogsProvider } from '../components/ui/GameDialogsContext';
import { GameIdProvider } from '../components/ui/GameIdContext';
import { GameReadOnlyProvider } from '../components/ui/GameReadOnlyContext';
import { useManaCommands } from '../components/ui/GameBoardCell/useManaCommands';
import { useCardSupportQuery } from '../components/ui/GameBoardCell/useCardSupportCommands';
import type {
  BattlefieldCardViewModel,
  ManaSymbol,
  PlayerCardCommands,
  PlayerCounterCommands,
  PlayerTargetCommands,
  PlayerZoneCommands,
} from '../components/ui/PlayerBoard/playerBoard.types';
import { useBattlefieldCardOps } from '../components/ui/PlayerBoard/useBattlefieldCardOps';
import { useLandTapMana, type ServerManaCommands } from '../components/ui/PlayerBoard/useLandTapMana';
import { useSeatClickToPlay } from '../components/ui/PlayerBoard/useSeatClickToPlay';
import type { SeatCardMeta } from '../components/ui/PlayerBoard/useSeatCardMetadata';
import { useTapDecision } from '../components/ui/PlayerBoard/useTapDecision';
import { useTapActivatedAbility } from '../components/ui/PlayerBoard/useTapActivatedAbility';
import { useAbilityRadialSource } from '../components/ui/RadialMenu/abilities/useAbilityRadialSource';
import {
  RadialGestureProvider,
  useRegisterRadialSource,
} from '../components/ui/RadialMenu/activation/RadialGestureContext';
import type { RadialCardRef, RadialSource } from '../components/ui/RadialMenu/activation/radialSources';
import type { RadialGestures } from '../components/ui/RadialMenu/activation/useRadialGestures';
import { createManaRadialSource } from '../components/ui/RadialMenu/lands/manaRadialSource';
import { useLandRadialMana } from '../components/ui/RadialMenu/lands/useLandRadialMana';
import {
  Row,
  Mode,
  CARD_ID,
  gameSettings,
  setPrefs,
  sent,
  configureMocks,
  preloadedStateFor,
} from './tapDecisionFixtures';

export type UnitPath = 'click' | 'doubleClick' | 'toggleTapped';

export interface HarnessHandle {
  trigger: (path: UnitPath, cardId?: number) => void;
  openRequiredOn: (cardId: number, caption: string) => void;
}

const HARNESS_MANA_COUNTERS: Partial<Record<ManaSymbol, { id: number; count: number }>> = {
  W: { id: 1, count: 0 },
  U: { id: 2, count: 0 },
  B: { id: 3, count: 0 },
  R: { id: 4, count: 0 },
  G: { id: 5, count: 0 },
  C: { id: 6, count: 0 },
};

const NOOP_PROMPTS = {
  openAnnotationPrompt: () => undefined,
  openPTPrompt: () => undefined,
  openCardCounterPrompt: () => undefined,
  openAddCountersPrompt: () => undefined,
  openMoveXFromTopPrompt: () => undefined,
  openTokenCountPrompt: () => undefined,
};

const NOOP_ZONE_COMMANDS: PlayerZoneCommands = {
  move: () => undefined,
  moveCards: () => undefined,
  draw: () => undefined,
  undoDraw: () => undefined,
  mulligan: () => undefined,
  shuffleLibrary: () => undefined,
  reveal: () => undefined,
  lendLibrary: () => undefined,
  setAlwaysRevealTopCard: () => undefined,
  setAlwaysLookAtTopCard: () => undefined,
};

const NOOP_TARGET_COMMANDS: PlayerTargetCommands = {
  createArrow: () => undefined,
  playAndCreateArrow: () => undefined,
  attach: () => undefined,
  unattach: () => undefined,
  deleteArrow: () => undefined,
  clearOwnArrows: () => undefined,
};

function TapDecisionInner({
  rows,
  automated,
  bridge,
  handleRef,
  onWire,
}: {
  rows: readonly Row[];
  automated: boolean;
  bridge: React.MutableRefObject<RadialGestures | null>;
  handleRef: React.MutableRefObject<HarnessHandle | null>;
  onWire: (cmd: string) => void;
}) {
  const playerId = 1;
  const gameId = 1;
  const battlefield = useMemo<BattlefieldCardViewModel[]>(
    () => rows.map((row, index) => ({
      id: String(CARD_ID + index),
      name: row.name,
      scryfallId: '',
      ownerPlayerId: playerId,
      tapped: false,
      faceDown: false,
      slot: { row: 0, col: index },
      subSlot: 0,
    })),
    [rows],
  );
  const [cardMetaByName, setCardMetaByName] = useState<Map<string, SeatCardMeta>>(
    () => new Map(rows.map((r) => [r.name, { typeLine: r.typeLine, text: r.text }])),
  );
  const [selection, setSelection] = useState<SeatSelection | null>(null);

  const cardCommands = useMemo<PlayerCardCommands>(() => ({
    setTapped: () => onWire('setCardAttr'),
    untapAll: () => undefined,
    flip: () => undefined,
    setDoesntUntap: () => undefined,
    setPhasedOut: () => undefined,
    clone: () => undefined,
    setPT: () => undefined,
    setAnnotation: () => undefined,
    setDamage: () => undefined,
    resolve: () => undefined,
    undoResolve: () => undefined,
    createToken: () => undefined,
  }), [onWire]);

  const counterCommands = useMemo<PlayerCounterCommands>(() => ({
    increment: () => onWire('incCounter'),
    set: () => undefined,
    setCardCounters: () => undefined,
    flipCoin: () => undefined,
  }), [onWire]);

  const manaCommands = useManaCommands(gameId);
  const queryCardSupport = useCardSupportQuery();

  const landManaContext = useMemo(
    () => ({
      cardMetaByName,
      ownBattlefield: battlefield,
      opponentBattlefield: [],
      commanderColorIdentity: [],
      ownPlayerId: playerId,
    }),
    [cardMetaByName, battlefield],
  );

  const serverMana = useMemo<ServerManaCommands | null>(
    () => (automated && manaCommands
      ? { ...manaCommands, tapByHand: (cardIds) => cardCommands.setTapped(cardIds, true) }
      : null),
    [automated, manaCommands, cardCommands],
  );

  const {
    onTapCards: onLandTapCards, tapForPick, tapForChoice, tapServerMana, paidManaApart, serverTaps, listsPaidMana,
    lastServerMana, undoServerMana, pendingManaChoiceCount,
  } =
    useLandTapMana({
      isSelf: true,
      manaCounters: HARNESS_MANA_COUNTERS,
      counterCommands,
      landManaContext,
      serverMana,
      listsAbilities: true,
      battlefield,
    });

  const { onTapCards: onTapActivatedAbilityCards } = useTapActivatedAbility({
    isSelf: true,
    enabled: automated,
    gameId,
    queryCardSupport,
    activateAbilityCommands: undefined,
  });

  const { onTapCards, onUntapCards } = useTapDecision({
    playerId,
    canDecide: true,
    onLandTapCards,
    onTapActivatedAbilityCards,
    setTapped: cardCommands.setTapped,
  });

  const tapLandsByHand = useCallback((cardIds: number[]) => cardCommands.setTapped(cardIds, true), [cardCommands]);
  const othersSelectedWith = useCallback(() => [], []);

  const landRadialMana = useLandRadialMana({
    canAct: true,
    manaChoicePending: pendingManaChoiceCount > 0,
    landManaContext,
    paidManaApart,
    serverTaps,
    tapForPick,
    tapForChoice,
    tapByHand: tapLandsByHand,
    othersSelectedWith,
  });

  const landRadialSource = useMemo<RadialSource>(() => createManaRadialSource({
    cardFor: (ref: RadialCardRef) => (ref.zone === ZoneName.TABLE && ref.playerId === playerId
      ? battlefield.find((c) => Number(c.id) === ref.cardId)
      : undefined),
    landRadialMana,
    lastServerMana,
    undoServerMana,
    canUndo: true,
    t: ((key: string) => key) as never,
  }), [battlefield, landRadialMana, lastServerMana, undoServerMana]);
  useRegisterRadialSource(landRadialSource);

  const toggleTappedRef = useRef<((card: BattlefieldCardViewModel) => void) | null>(null);
  const onAbilityToggleTapped = useCallback((card: BattlefieldCardViewModel) => toggleTappedRef.current?.(card), []);
  const soleManaOf = useCallback((card: BattlefieldCardViewModel) => landRadialMana.sole(card), [landRadialMana]);

  useAbilityRadialSource({
    playerId,
    enabled: true,
    battlefield,
    cardMetaByName,
    onToggleTapped: onAbilityToggleTapped,
    soleManaOf,
    onTapForMana: tapServerMana,
    listsPaidMana,
  });

  const { onCardClick, onCardDoubleClick, toggleTapped } = useSeatClickToPlay({
    playerId,
    canAct: true,
    selection,
    handDisplayList: [],
    stackDisplayList: [],
    battlefieldDisplayList: battlefield,
    cardMetaByName,
    setCardMetaByName,
    zoneCommands: NOOP_ZONE_COMMANDS,
    cardCommands,
    onTapCards,
  });
  toggleTappedRef.current = toggleTapped;

  const emptyTokens = useMemo(() => new Map(), []);
  const cardOps = useBattlefieldCardOps({
    playerId,
    cards: battlefield,
    selection,
    setSelection,
    cardMetaByName,
    tokenMetaByName: emptyTokens,
    deckCount: 40,
    lifeControl: undefined,
    cardCommands,
    counterCommands,
    targetCommands: NOOP_TARGET_COMMANDS,
    zoneCommands: NOOP_ZONE_COMMANDS,
    prompts: NOOP_PROMPTS,
    setLastToken: () => undefined,
    startAttach: () => undefined,
    startArrow: () => undefined,
    onTapCards,
    onUntapCards,
  });

  handleRef.current = {
    trigger: (path, cardId = CARD_ID) => {
      const card = battlefield.find((c) => Number(c.id) === cardId)!;
      const el = document.querySelector(`[data-card-id="${cardId}"][data-card-owner="1"][data-card-zone="table"]`)!;
      if (path === 'click') {
        fireEvent.pointerDown(el, { button: 0, clientX: 50, clientY: 50 });
        onCardClick(
          'battlefield',
          card,
          { shiftKey: false, altKey: false, ctrlKey: false, metaKey: false, target: el, clientX: 50, clientY: 50 } as never,
          null,
        );
      } else if (path === 'doubleClick') {
        fireEvent.pointerDown(el, { button: 0, clientX: 50, clientY: 50 });
        onCardClick(
          'battlefield',
          card,
          { shiftKey: false, altKey: false, ctrlKey: false, metaKey: false, target: el, clientX: 50, clientY: 50 } as never,
          null,
        );
        onCardDoubleClick(
          'battlefield',
          card,
          { shiftKey: false, altKey: false, ctrlKey: false, metaKey: false, target: el, clientX: 50, clientY: 50 } as never,
        );
      } else {
        cardOps.forCard(card.id)!.toggleTapped();
      }
    },
    openRequiredOn: (cardId, caption) => {
      bridge.current!.controller.open(
        { playerId, zone: ZoneName.TABLE, cardId },
        { left: 20, top: 20, width: 60, height: 80 },
        {
          pointer: { x: 50, y: 60 },
          takeFocus: true,
          required: true,
          initial: {
            caption,
            options: [{ id: 'skip', label: 'Skip', icon: null, chip: true }],
          },
        },
      );
    },
  };

  return (
    <div>
      {battlefield.map((card) => (
        <div
          key={card.id}
          data-card=""
          data-card-id={card.id}
          data-card-owner={String(playerId)}
          data-card-zone={ZoneName.TABLE}
        >
          {card.name}
        </div>
      ))}
    </div>
  );
}

const STUB_DIALOGS = { openPrompt: () => undefined } as unknown as GameDialogs;

export function mountUnitHarness(mode: Mode, doubleClickToPlay: boolean, automated: boolean, ...rows: Row[]) {
  setPrefs(mode, doubleClickToPlay);
  gameSettings.automation = automated;
  const webClient = createMockWebClient();
  configureMocks(webClient);
  const localWire: string[] = [];
  const onWire = (cmd: string) => localWire.push(cmd);
  const bridge: React.MutableRefObject<RadialGestures | null> = { current: null };
  const handleRef: React.MutableRefObject<HarnessHandle | null> = { current: null };
  const preloadedState = preloadedStateFor(false, ...rows);

  const utils = renderWithProviders(
    <GameIdProvider value={1}>
      <GameReadOnlyProvider value={false}>
        <GameDialogsProvider value={STUB_DIALOGS}>
          <RadialGestureProvider enabled blocked={false} bridge={bridge}>
            <TapDecisionInner rows={rows} automated={automated} bridge={bridge} handleRef={handleRef} onWire={onWire} />
          </RadialGestureProvider>
        </GameDialogsProvider>
      </GameReadOnlyProvider>
    </GameIdProvider>,
    { preloadedState, webClient },
  );

  const allWire = () => [
    ...localWire,
    ...sent(webClient.request.game).map((c) => c[0] as string),
  ];

  return { webClient, utils, handleRef, allWire, localWire };
}
