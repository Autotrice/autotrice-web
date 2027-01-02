import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import { games } from '@autotrice/data';
import { ZoneName, resolveCostParts, type GameCommands } from '@autotrice/sockatrice';
import { usePreference } from '@app/hooks';
import { useAppSelector } from '@app/store';
import { costPartsManaTokens } from '@app/utils';

import { useManaCommands } from './GameBoardCell/useManaCommands';
import { useIncrementCounterFor } from './GameBoardCell/usePlayerCounterCommands';
import CastManaDialog, { castManaPreviewParamsKey, type CastManaPreviewParams } from './PlayerBoard/CastManaDialog';
import PayCostDialog, { CastRefusedPanel } from './PlayerBoard/PayCostDialog';
import { initialKickerChoice, kickerParams, type KickerChoice } from './PlayerBoard/kickerOptions';
import { eligibleAutoTapSteps, useServerPayCostSession } from './PlayerBoard/useServerPayCostSession';
import { PayCostColorsContext, manaColorsThatHelp } from './RadialMenu/lands/payCostColors';
import { parseManaCostPips } from './SeatCard/manaIndicators';
import { useCastRefusalWatcher } from './castRestrictionWatcher';
import { poolSnapshotKey, readCounterSnapshot } from './manaCastGate.helpers';
import type { ManaCastGate, ManaCastGateController } from './manaCastGate.types';
import { useGateServerPayCost } from './useGateServerPayCost';
import { usePreCastGate } from './usePreCastGate';

export { CAST_REFUSAL_FALLBACK_MS, findCastRestriction } from './castRestrictionWatcher';
export type {
  CastRefusal,
  FacePlay,
  GateCardPlayArgs,
  GateCommitFn,
  ManaCastGate,
  ManaCastGateController,
  MoveCommitCallbacks,
} from './manaCastGate.types';

const ManaCastGateContext = createContext<ManaCastGate | null>(null);

export function useManaCastGate(): ManaCastGate | null {
  return useContext(ManaCastGateContext);
}

export function useManaCastGateController({
  gameId,
  readOnly = false,
}: {
  gameId: number | undefined;
  readOnly?: boolean;
}): ManaCastGateController {
  const manaCommands = useManaCommands(gameId);
  const incrementCounter = useIncrementCounterFor(gameId);
  const clearServerForCardRef = useRef<(cardId: number) => void>(() => undefined);
  const onOfferRefusal = useCallback((stackCardId: number) => {
    clearServerForCardRef.current(stackCardId);
  }, []);

  const refusalWatcher = useCastRefusalWatcher({
    gameId,
    readOnly,
    manaCommands,
    incrementCounter,
    onOfferRefusal,
  });

  const serverPay = useGateServerPayCost({
    gameId,
    readOnly,
    manaCommands,
    claimedNoticesRef: refusalWatcher.claimedNoticesRef,
    offerCastRefusal: refusalWatcher.offerCastRefusal,
  });
  clearServerForCardRef.current = serverPay.clearServerPayCostForCard;

  const preCast = usePreCastGate({
    gameId,
    readOnly,
    manaCommands,
    incrementCounter,
    claimedNoticesRef: refusalWatcher.claimedNoticesRef,
    commanderTaxOf: refusalWatcher.commanderTaxOf,
    offerCastRefusal: refusalWatcher.offerCastRefusal,
    commitWatchingRestriction: refusalWatcher.commitWatchingRestriction,
    setServerPayCost: serverPay.setServerPayCost,
  });

  return useMemo<ManaCastGateController>(
    () => ({
      gameId,
      gate: preCast.gate,
      pending: preCast.pending,
      serverPayCost: serverPay.serverPayCost,
      serverPreviewInFlight: serverPay.serverPreviewInFlight,
      confirmPayment: preCast.confirmPayment,
      autoTapAndCast: preCast.autoTapAndCast,
      castFree: preCast.castFree,
      playLand: preCast.playLand,
      cancel: preCast.cancel,
      confirmServerPayCost: serverPay.confirmServerPayCost,
      confirmServerAutoTap: serverPay.confirmServerAutoTap,
      serverExcludedSourceIds: serverPay.serverExcludedSourceIds,
      toggleServerExcludeSource: serverPay.toggleServerExcludeSource,
      clearServerExcludedSources: serverPay.clearServerExcludedSources,
      chooseServerKicker: serverPay.chooseServerKicker,
      chooseServerPayCostX: serverPay.chooseServerPayCostX,
      refreshServerPayCost: serverPay.refreshServerPayCost,
      dismissServerPayCost: serverPay.dismissServerPayCost,
      castRefusal: refusalWatcher.castRefusal,
      returnRefusedCast: refusalWatcher.returnRefusedCast,
      keepRefusedCast: refusalWatcher.keepRefusedCast,
      manaCommands,
    }),
    [
      gameId,
      preCast.gate,
      preCast.pending,
      preCast.confirmPayment,
      preCast.autoTapAndCast,
      preCast.castFree,
      preCast.playLand,
      preCast.cancel,
      serverPay.serverPayCost,
      serverPay.serverPreviewInFlight,
      serverPay.confirmServerPayCost,
      serverPay.confirmServerAutoTap,
      serverPay.serverExcludedSourceIds,
      serverPay.toggleServerExcludeSource,
      serverPay.clearServerExcludedSources,
      serverPay.chooseServerKicker,
      serverPay.chooseServerPayCostX,
      serverPay.refreshServerPayCost,
      serverPay.dismissServerPayCost,
      refusalWatcher.castRefusal,
      refusalWatcher.returnRefusedCast,
      refusalWatcher.keepRefusedCast,
      manaCommands,
    ],
  );
}

export function ManaCastGateProvider({
  controller,
  children,
}: {
  controller: ManaCastGateController;
  children: ReactNode;
}) {
  const {
    gameId,
    gate,
    pending,
    serverPayCost,
    serverPreviewInFlight,
    confirmPayment,
    autoTapAndCast,
    castFree,
    playLand,
    cancel,
    confirmServerPayCost,
    confirmServerAutoTap,
    serverExcludedSourceIds,
    toggleServerExcludeSource,
    clearServerExcludedSources,
    chooseServerKicker,
    chooseServerPayCostX,
    refreshServerPayCost,
    dismissServerPayCost,
    castRefusal,
    returnRefusedCast,
    keepRefusedCast,
    manaCommands,
  } = controller;

  const autoTapMode = usePreference('autoTapMode');
  const autoTapEnabled = autoTapMode !== 'off';
  const [previewState, setPreviewState] = useState<{
    cardId: number;
    activeFace?: string;
    isLandFace?: boolean;
    kickerChoice: KickerChoice;
    x: number | null;
    paramsKey?: string;
  } | null>(null);
  const [serverPreview, setServerPreview] = useState<{
    cardId: number;
    key: string;
    paramsKey: string;
    plan: GameCommands.PayCostPlan | null;
  } | null>(null);
  const [castDialogAutoTapSteps, setCastDialogAutoTapSteps] = useState<readonly GameCommands.PayCostAutoTapStep[] | null>(null);

  // Read live counters and verify the pending card is still in its source zone.
  const countersMap = useAppSelector((state) =>
    gameId != null && pending != null
      ? games.Selectors.getPlayer(state, gameId, pending.playerId)?.counters
      : undefined,
  );
  const serverCountersMap = useAppSelector((state) =>
    gameId != null && serverPayCost != null
      ? games.Selectors.getPlayer(state, gameId, serverPayCost.playerId)?.counters
      : undefined,
  );
  const cardStillPresent = useAppSelector((state) =>
    gameId != null && pending != null
      ? games.Selectors.getZone(state, gameId, pending.playerId, pending.startZone)?.byId[pending.cardId] != null
      : false,
  );
  const stackCardStillPresent = useAppSelector((state) =>
    gameId != null && serverPayCost != null
      ? games.Selectors.getZone(state, gameId, serverPayCost.playerId, ZoneName.STACK)?.byId[serverPayCost.cardId] != null
      : false,
  );

  useEffect(() => {
    if (pending != null && !cardStillPresent) {
      cancel();
    }
  }, [pending, cardStillPresent, cancel]);

  useEffect(() => {
    if (serverPayCost != null && !stackCardStillPresent) {
      dismissServerPayCost();
    }
  }, [serverPayCost, stackCardStillPresent, dismissServerPayCost]);

  // An unwatched refusal says the spell is still on the stack: once it has left (resolved, countered, moved by hand),
  // the panel has nothing left to say.
  // Keyed on the refusal itself, so a queued one whose spell is gone too closes after the head does.
  const goneUnwatchedRefusal = useAppSelector((state) =>
    gameId != null && castRefusal?.unwatched === true && castRefusal.stackCardId >= 0
      && games.Selectors.getZone(state, gameId, castRefusal.playerId, ZoneName.STACK)?.byId[castRefusal.stackCardId] == null
      ? castRefusal
      : null,
  );
  useEffect(() => {
    if (goneUnwatchedRefusal != null) {
      keepRefusedCast();
    }
  }, [goneUnwatchedRefusal, keepRefusedCast]);

  const liveSnapshot = useMemo(() => readCounterSnapshot(countersMap), [countersMap]);
  const livePoolKey = pending != null ? poolSnapshotKey(liveSnapshot) : null;
  const pendingCardId = pending?.cardId;
  const pendingStartZone = pending?.startZone;
  const pendingTargetZone = pending?.targetZone;
  const pendingFaceDown = pending?.faceDown ?? false;
  const activePreviewState = previewState?.cardId === pendingCardId ? previewState : null;
  const previewIsLand = activePreviewState?.isLandFace ?? Boolean(pending?.faces[0]?.isLand);
  const previewFace = previewIsLand
    ? undefined
    : (activePreviewState
      ? activePreviewState.activeFace
      : (pending && pending.faces.length > 1 ? pending.faces[0]?.label : undefined));
  const previewKicker = activePreviewState?.kickerChoice ?? initialKickerChoice(pending?.kickerOptions);
  const previewX = activePreviewState?.x ?? null;
  const expectedParamsKey = activePreviewState?.paramsKey
    ?? castManaPreviewParamsKey(previewFace, previewIsLand, previewKicker, previewX);

  const pendingAutoTapSteps = autoTapEnabled
    && pending
    && cardStillPresent
    && !pendingFaceDown
    && !previewIsLand
    && castDialogAutoTapSteps
    && castDialogAutoTapSteps.length > 0
    ? castDialogAutoTapSteps
    : null;
  const serverAutoTapSteps = eligibleAutoTapSteps(serverPayCost?.plan, {
    enabled: autoTapEnabled && serverPayCost != null && stackCardStillPresent,
    previewInFlight: serverPreviewInFlight,
    hasX: serverPayCost?.hasX,
    x: serverPayCost?.x,
    error: serverPayCost?.error,
  });
  const activeHighlight = pending && pendingAutoTapSteps
    ? { playerId: pending.playerId, steps: pendingAutoTapSteps, suppressWhileInFlight: true }
    : serverPayCost && serverAutoTapSteps
      ? { playerId: serverPayCost.playerId, steps: serverAutoTapSteps, suppressWhileInFlight: false }
      : null;

  const pendingSession = useServerPayCostSession({
    commands: manaCommands,
    ownerTag: 'mana-cast-gate',
    sessionKey: pendingCardId ?? null,
    highlight: activeHighlight,
  });
  const {
    excludedSourceIds: pendingExcludedIds,
    toggleSourceExcluded: togglePendingExcludeSource,
    clearExcludedSources: clearPendingExcludedSources,
    repreview: repreviewPending,
    invalidatePreview: invalidatePendingPreview,
  } = pendingSession;

  const expectedPreviewKey = `${pendingCardId ?? ''}|${expectedParamsKey}|${livePoolKey ?? ''}|${pendingExcludedIds.join(',')}`;

  useEffect(() => {
    setCastDialogAutoTapSteps(null);
  }, [pendingCardId]);

  useEffect(() => {
    if (
      pendingCardId == null
      || pendingStartZone == null
      || !cardStillPresent
      || pendingTargetZone !== ZoneName.STACK
      || pendingFaceDown
      || previewIsLand
      || !manaCommands
    ) {
      invalidatePendingPreview();
      setServerPreview(null);
      return;
    }
    const cardId = pendingCardId;
    const reqKey = expectedPreviewKey;
    const reqParamsKey = expectedParamsKey;
    repreviewPending(
      {
        cardId,
        zone: pendingStartZone,
        ...(previewFace ? { activeFace: previewFace } : {}),
        ...kickerParams(previewKicker),
        ...(previewX != null ? { x: previewX } : {}),
        ...(pendingExcludedIds.length > 0 ? { excludedSourceIds: [...pendingExcludedIds] } : {}),
      },
      (result) => {
        if (result.status === 'plan' && !result.plan.paid) {
          setServerPreview({ cardId, key: reqKey, paramsKey: reqParamsKey, plan: result.plan });
        } else {
          setServerPreview(null);
        }
      },
    );
  }, [
    pendingCardId,
    pendingStartZone,
    pendingTargetZone,
    pendingFaceDown,
    previewIsLand,
    cardStillPresent,
    manaCommands,
    previewFace,
    previewKicker,
    previewX,
    livePoolKey,
    pendingExcludedIds,
    expectedParamsKey,
    expectedPreviewKey,
    repreviewPending,
    invalidatePendingPreview,
  ]);

  const handlePreviewChange = useCallback(
    (params: CastManaPreviewParams) => {
      if (pending == null) {
        return;
      }
      const nextCardId = pending.cardId;
      const nextIsLand = Boolean(params.isLandFace);
      const nextParamsKey = params.paramsKey
        ?? castManaPreviewParamsKey(params.activeFace, nextIsLand, params.kickerChoice, params.x);
      setPreviewState((prev) => (
        prev
        && prev.cardId === nextCardId
        && prev.activeFace === params.activeFace
        && Boolean(prev.isLandFace) === nextIsLand
        && prev.kickerChoice.kicks === params.kickerChoice.kicks
        && prev.kickerChoice.buyback === params.kickerChoice.buyback
        && prev.kickerChoice.altCost === params.kickerChoice.altCost
        && Boolean(prev.kickerChoice.sendsZeroKicks) === Boolean(params.kickerChoice.sendsZeroKicks)
        && prev.x === params.x
        && prev.paramsKey === nextParamsKey
          ? prev
          : { cardId: nextCardId, ...params, isLandFace: nextIsLand, paramsKey: nextParamsKey }
      ));
    },
    [pending],
  );

  const handleServerXChange = useCallback(
    (x: number | null) => {
      if (pending == null) {
        return;
      }
      const nextCardId = pending.cardId;
      setPreviewState((prev) => {
        const nextActiveFace = prev?.cardId === nextCardId ? prev.activeFace : previewFace;
        const nextIsLand = prev?.cardId === nextCardId ? Boolean(prev.isLandFace) : previewIsLand;
        const nextKicker = prev?.cardId === nextCardId ? prev.kickerChoice : initialKickerChoice(pending.kickerOptions);
        return {
          cardId: nextCardId,
          activeFace: nextActiveFace,
          isLandFace: nextIsLand,
          kickerChoice: nextKicker,
          x,
          paramsKey: castManaPreviewParamsKey(nextActiveFace, nextIsLand, nextKicker, x),
        };
      });
    },
    [pending, previewFace, previewIsLand],
  );

  const serverSnapshot = useMemo(() => readCounterSnapshot(serverCountersMap), [serverCountersMap]);
  const serverPoolKey = serverPayCost != null ? poolSnapshotKey(serverSnapshot) : null;
  const lastServerPoolRef = useRef<{ cardId: number; key: string } | null>(null);
  useEffect(() => {
    if (serverPayCost == null || serverPoolKey == null) {
      lastServerPoolRef.current = null;
      return;
    }
    const prev = lastServerPoolRef.current;
    lastServerPoolRef.current = { cardId: serverPayCost.cardId, key: serverPoolKey };
    if (prev && prev.cardId === serverPayCost.cardId && prev.key !== serverPoolKey) {
      refreshServerPayCost();
    }
  }, [serverPayCost, serverPoolKey, refreshServerPayCost]);

  const pendingPreviewStale = Boolean(
    pending != null
    && !previewIsLand
    && (!serverPreview || serverPreview.cardId !== pending.cardId || serverPreview.key !== expectedPreviewKey),
  );

  // The radial menu dims colours the open cost can't use.
  const pendingFaces = pending?.faces;
  const pendingTax = pending?.commanderTax ?? 0;
  const serverPlan = serverPayCost?.plan;
  const payCostColors = useMemo(() => {
    if (pendingFaces && cardStillPresent) {
      const costs = pendingFaces.filter((face) => !face.isLand).map((face) => parseManaCostPips(face.manaCost));
      return manaColorsThatHelp(costs, liveSnapshot.pool, pendingTax);
    }
    if (serverPlan != null && stackCardStillPresent) {
      return manaColorsThatHelp([parseManaCostPips(costPartsManaTokens(resolveCostParts(serverPlan)))], serverSnapshot.pool);
    }
    return null;
  }, [pendingFaces, pendingTax, cardStillPresent, liveSnapshot.pool, serverPlan, stackCardStillPresent, serverSnapshot.pool]);

  return (
    <ManaCastGateContext.Provider value={gate}>
      <PayCostColorsContext.Provider value={payCostColors}>
        {children}
      </PayCostColorsContext.Provider>
      {pending && cardStillPresent && (
        <CastManaDialog
          key={pending.cardId}
          cardName={pending.cardName}
          faces={pending.faces}
          commanderTax={pending.commanderTax}
          pool={liveSnapshot.pool}
          availableLife={liveSnapshot.lifeCounter?.value}
          kickerOptions={pending.kickerOptions}
          kickerManaCosts={pending.kickerManaCosts}
          serverPlan={serverPreview?.cardId === pending.cardId ? serverPreview.plan : null}
          autoTapStale={pendingPreviewStale}
          serverPreviewParamsKey={serverPreview?.cardId === pending.cardId ? serverPreview.paramsKey : undefined}
          serverX={previewX}
          onServerXChange={handleServerXChange}
          onPreviewChange={handlePreviewChange}
          onAutoTapStepsChange={setCastDialogAutoTapSteps}
          onPayAndCast={confirmPayment}
          onCastFree={castFree}
          onPlayLand={playLand}
          autoTapEnabled={autoTapEnabled}
          excludedSourceIds={pendingExcludedIds}
          onToggleExcludeSource={togglePendingExcludeSource}
          onClearExcludedSources={clearPendingExcludedSources}
          onAutoTapAndCast={autoTapAndCast}
          onCancel={cancel}
        />
      )}
      {serverPayCost && stackCardStillPresent && (
        <PayCostDialog
          cardName={serverPayCost.cardName}
          plan={serverPayCost.plan}
          error={serverPayCost.error}
          kickerOptions={serverPayCost.kickerOptions}
          kickerChoice={serverPayCost.kickerChoice}
          onKickerChange={chooseServerKicker}
          altCostRefused={serverPayCost.altCostRefused}
          hasX={serverPayCost.hasX}
          x={serverPayCost.x ?? null}
          onXChange={chooseServerPayCostX}
          onConfirm={confirmServerPayCost}
          onPayByHand={dismissServerPayCost}
          autoTapEnabled={autoTapEnabled}
          autoTapStale={serverPreviewInFlight}
          excludedSourceIds={serverExcludedSourceIds}
          onToggleExcludeSource={toggleServerExcludeSource}
          onClearExcludedSources={clearServerExcludedSources}
          onAutoTapAndPay={confirmServerAutoTap}
          onCancel={dismissServerPayCost}
        />
      )}
      {castRefusal && (
        <CastRefusedPanel
          key={`${castRefusal.stackCardId}:${castRefusal.unwatched ? 'unwatched' : 'watched'}`}
          cardName={castRefusal.cardName}
          reason={castRefusal.reason}
          onReturn={castRefusal.unwatched ? undefined : returnRefusedCast}
          onKeep={keepRefusedCast}
        />
      )}
    </ManaCastGateContext.Provider>
  );
}
