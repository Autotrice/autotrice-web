import { ZoneName } from '@autotrice/sockatrice';
import { CardAttribute } from '@autotrice/sockatrice/generated';
import type { LogDescriptor, LogParamsByKind, LogSegment } from '../../types/gameLog';
import { isMoveNoticeReason } from './moveNotice';
import { createLogContext, type LogContext } from './logContext';
import { plain, p, n, type FormattedLog } from './logTranslation';
import { translateEnglish, type Translate } from './translate';

function renderCardMoved(params: LogParamsByKind['cardMoved'], context: LogContext): FormattedLog | null {
  const { playerName, c, line, fromContext, label } = context;
  const sameOwner = params.sourceOwner.id === params.targetOwner.id;

  const actor = playerName(params.actor);
  const rawCardName = params.cardName;
  const actingIsSourceOwner = params.sourceOwner.id === params.actor.id;
  const { nameOverride, from } = fromContext(
    params,
    actingIsSourceOwner,
    !!rawCardName,
  );
  // `card` becomes either a card-name segment (linkable/hoverable) or
  // a plain descriptor phrase ("the top card of their library" / "a
  // card") — the descriptor case is not a real card name so the hover
  // preview shouldn't fire on it.
  const cardSeg: LogSegment = nameOverride ? plain(nameOverride) : c(rawCardName);
  const faceDown = params.faceDown ? label('faceDown') : '';

  // Cross-owner control-transfer stays out of the zone-specific
  // switch below — desktop logs this as a distinct event.
  if (!sameOwner && params.sourceOwner.id === params.actor.id) {
    return line('GameLog.cardMoved.control', { actor: p(actor), target: p(playerName(params.targetOwner)), card: cardSeg });
  }

  switch (params.targetZone) {
    case ZoneName.TABLE:
      return line('GameLog.cardMoved.play', { actor: p(actor), card: cardSeg, from, faceDown });
    case ZoneName.GRAVE:
      return line('GameLog.cardMoved.grave', { actor: p(actor), card: cardSeg, from, faceDown });
    case ZoneName.EXILE:
      return line('GameLog.cardMoved.exile', { actor: p(actor), card: cardSeg, from, faceDown });
    case ZoneName.HAND:
      return line('GameLog.cardMoved.hand', { actor: p(actor), card: cardSeg, from });
    case ZoneName.SIDEBOARD:
      return line('GameLog.cardMoved.sideboard', { actor: p(actor), card: cardSeg, from });
    case ZoneName.STACK:
      return line('GameLog.cardMoved.stack', { actor: p(actor), card: cardSeg, from, faceDown });
    case 'command':
      return line('GameLog.cardMoved.command', { actor: p(actor), card: cardSeg, from });
    case ZoneName.DECK: {
      const targetCount =
        params.targetCount;
      const x = params.targetPosition;
      if (x === -1) {
        return line('GameLog.cardMoved.library', { actor: p(actor), card: cardSeg, from });
      }
      if (targetCount > 0 && x >= targetCount - 1) {
        return line('GameLog.cardMoved.bottom', { actor: p(actor), card: cardSeg, from });
      }
      if (x === 0) {
        return line('GameLog.cardMoved.top', { actor: p(actor), card: cardSeg, from });
      }
      return line('GameLog.cardMoved.position', { actor: p(actor), card: cardSeg, from, position: n(x + 1) });
    }
    default:
      return faceDown
        ? line('GameLog.cardMoved.customFaceDown', { actor: p(actor), card: cardSeg, from, targetZone: params.targetZone })
        : line('GameLog.cardMoved.custom', { actor: p(actor), card: cardSeg, from, targetZone: params.targetZone });
  }

}

function renderCardFlipped(params: LogParamsByKind['cardFlipped'], context: LogContext): FormattedLog | null {
  const { playerName, c, line } = context;
  const actor = playerName(params.actor);
  const nameSeg = c(params.cardName);
  return params.faceDown
    ? line('GameLog.cardFlipped.down', { actor: p(actor), card: nameSeg })
    : line('GameLog.cardFlipped.up', { actor: p(actor), card: nameSeg });

}

function renderCardDestroyed(params: LogParamsByKind['cardDestroyed'], context: LogContext): FormattedLog | null {
  const { playerName, c, line } = context;
  return line('GameLog.cardDestroyed.message', { actor: p(playerName(params.actor)), card: c(params.cardName) });

}

function renderCardAttached(params: LogParamsByKind['cardAttached'], context: LogContext): FormattedLog | null {
  const { playerName, c, line } = context;
  const actor = playerName(params.actor);
  const sourceSeg = c(params.cardName);
  if (params.detached) {
    return line('GameLog.cardAttached.detach', { actor: p(actor), card: sourceSeg });
  }
  const targetPlayer = playerName(params.targetOwner);
  const targetCardSeg = c(
    params.targetCardName,
  );
  return line('GameLog.cardAttached.attach', { actor: p(actor), card: sourceSeg, target: p(targetPlayer), targetCard: targetCardSeg });

}

function renderTokenCreated(params: LogParamsByKind['tokenCreated'], context: LogContext): FormattedLog | null {
  const { playerName, c, line } = context;
  const actor = playerName(params.actor);
  if (params.faceDown) {
    return line('GameLog.tokenCreated.faceDown', { actor: p(actor) });
  }
  const nameSeg = c(params.cardName);
  return params.pt
    ? line('GameLog.tokenCreated.pt', { actor: p(actor), card: nameSeg, pt: params.pt })
    : line('GameLog.tokenCreated.name', { actor: p(actor), card: nameSeg });

}

function renderCardAttrChanged(params: LogParamsByKind['cardAttrChanged'], context: LogContext): FormattedLog | null {
  const { playerName, c, line } = context;
  const actor = playerName(params.actor);
  const cardSeg = c(params.cardName);
  switch (params.attribute as CardAttribute) {
    case CardAttribute.AttrTapped:
      return params.value === '1'
        ? line('GameLog.cardAttrChanged.tap', { actor: p(actor), card: cardSeg })
        : line('GameLog.cardAttrChanged.untap', { actor: p(actor), card: cardSeg });
    case CardAttribute.AttrAttacking:
      return params.value === '1'
        ? line('GameLog.cardAttrChanged.attack', { actor: p(actor), card: cardSeg })
        : null;
    case CardAttribute.AttrFaceDown:
      return null;
    case CardAttribute.AttrColor:
      return null;
    case CardAttribute.AttrPT: {
      if (!params.value) {
        return line('GameLog.cardAttrChanged.removePT', { actor: p(actor), card: cardSeg });
      }
      const oldPT = params.previousPT;
      if (!oldPT) {
        return line('GameLog.cardAttrChanged.setPT', { actor: p(actor), card: cardSeg, value: n(params.value) });
      }
      return line('GameLog.cardAttrChanged.changePT', { actor: p(actor), card: cardSeg, previous: n(oldPT), value: n(params.value) });
    }
    case CardAttribute.AttrAnnotation:
      return params.value
        ? line('GameLog.cardAttrChanged.annotation', { actor: p(actor), card: cardSeg, value: params.value })
        : line('GameLog.cardAttrChanged.clearAnnotation', { actor: p(actor), card: cardSeg });
    case CardAttribute.AttrDoesntUntap:
      return params.value === '1'
        ? line('GameLog.cardAttrChanged.doesntUntap', { actor: p(actor), card: cardSeg })
        : line('GameLog.cardAttrChanged.untaps', { actor: p(actor), card: cardSeg });
    case CardAttribute.AttrDamage: {
      const damage = Number.parseInt(params.value, 10);
      return damage > 0
        ? line('GameLog.cardAttrChanged.damage', { card: cardSeg, value: n(damage) })
        : line('GameLog.cardAttrChanged.clearDamage', { card: cardSeg });
    }
    default:
      return null;
  }

}

function renderCardAttrChangedBulk(params: LogParamsByKind['cardAttrChangedBulk'], context: LogContext): FormattedLog {
  const { playerName, line } = context;
  return params.tapped
    ? line('GameLog.cardAttrChangedBulk.tap', { actor: p(playerName(params.actor)) })
    : line('GameLog.cardAttrChangedBulk.untap', { actor: p(playerName(params.actor)) });
}

function renderCardCounterChanged(params: LogParamsByKind['cardCounterChanged'], context: LogContext): FormattedLog | null {
  const { playerName, c, line } = context;
  const actor = playerName(params.actor);
  const cardSeg = c(params.cardName);
  const delta = params.value - params.previousValue;
  if (delta > 0) {
    return line('GameLog.cardCounterChanged.add', { actor: p(actor), delta: n(delta), card: cardSeg, value: n(params.value) });
  }
  if (delta < 0) {
    return line('GameLog.cardCounterChanged.remove', { actor: p(actor), delta: n(-delta), card: cardSeg, value: n(params.value) });
  }
  return line('GameLog.cardCounterChanged.set', { actor: p(actor), card: cardSeg, value: n(params.value) });

}

function renderCounterSet(params: LogParamsByKind['counterSet'], context: LogContext): FormattedLog | null {
  const { playerName, line, displayCounterName } = context;
  const actor = playerName(params.actor);
  const displayName = displayCounterName(params.counterName);
  const delta = params.value - params.previousValue;
  const sign = delta > 0 ? '+' : '';
  return line('GameLog.counterSet.message', { actor: p(actor), displayName, value: n(params.value), delta: n(`${sign}${delta}`) });

}

function renderCardsDrawn(params: LogParamsByKind['cardsDrawn'], context: LogContext): FormattedLog | null {
  const { playerName, line } = context;
  const actor = playerName(params.actor);
  return params.count === 1
    ? line('GameLog.cardsDrawn.one', { actor: p(actor), count: n(1) })
    : line('GameLog.cardsDrawn.many', { actor: p(actor), count: n(params.count) });

}

function renderMulligan(params: LogParamsByKind['mulligan'], context: LogContext): FormattedLog | null {
  const { playerName, line } = context;
  const actor = playerName(params.actor);
  if (params.number === 0) {
    return line('GameLog.mulligan.noNumber', { actor: p(actor) });
  }
  return params.number === 1
    ? line('GameLog.mulligan.one', { actor: p(actor), number: n(1) })
    : line('GameLog.mulligan.many', { actor: p(actor), number: n(params.number) });

}

function renderCardUndoneDraw(params: LogParamsByKind['cardUndoneDraw'], context: LogContext): FormattedLog | null {
  const { playerName, c, line } = context;
  const actor = playerName(params.actor);
  if (params.cardName) {
    return line('GameLog.cardUndoneDraw.named', { actor: p(actor), card: c(params.cardName) });
  }
  return line('GameLog.cardUndoneDraw.unknown', { actor: p(actor) });

}

function renderUndoDrawFailed(params: LogParamsByKind['undoDrawFailed'], context: LogContext): FormattedLog | null {
  const { playerName, line } = context;
  return line('GameLog.undoDrawFailed.message', { actor: p(playerName(params.actor)) });

}

function renderCommanderDamageLethal(params: LogParamsByKind['commanderDamageLethal'], context: LogContext): FormattedLog | null {
  const { playerName, line } = context;
  return line('GameLog.commanderDamageLethal.message', { actor: p(playerName(params.actor)) });

}

function renderLifeLethal(params: LogParamsByKind['lifeLethal'], context: LogContext): FormattedLog | null {
  const { playerName, line } = context;
  return line('GameLog.lifeLethal.message', { actor: p(playerName(params.actor)) });
}

function renderPoisonLethal(params: LogParamsByKind['poisonLethal'], context: LogContext): FormattedLog | null {
  const { playerName, line } = context;
  return line('GameLog.poisonLethal.message', { actor: p(playerName(params.actor)) });
}

function renderHandSizeExceeded(params: LogParamsByKind['handSizeExceeded'], context: LogContext): FormattedLog | null {
  const { playerName, line } = context;
  if (params.limit == null) {
    return line('GameLog.handSizeExceeded.noLimit', { actor: p(playerName(params.actor)), count: n(params.count) });
  }
  return line('GameLog.handSizeExceeded.message', {
    actor: p(playerName(params.actor)), count: n(params.count), limit: n(params.limit),
  });
}

function renderHandSizeKept(params: LogParamsByKind['handSizeKept'], context: LogContext): FormattedLog | null {
  const { playerName, line } = context;
  if (params.limit == null) {
    return line('GameLog.handSizeKept.noLimit', { actor: p(playerName(params.actor)), count: n(params.count) });
  }
  return line('GameLog.handSizeKept.message', {
    actor: p(playerName(params.actor)), count: n(params.count), limit: n(params.limit),
  });
}

function renderGameEndEffect(params: LogParamsByKind['gameEndEffect'], context: LogContext): FormattedLog | null {
  const { playerName, line, c } = context;
  const actor = p(playerName(params.actor));
  return params.outcome === 'wins'
    ? line('GameLog.gameEndEffect.wins', { actor, card: c(params.cardName) })
    : line('GameLog.gameEndEffect.loses', { actor, card: c(params.cardName) });
}

function renderCommanderZoneChange(
  params: LogParamsByKind['commanderZoneChange'], context: LogContext,
): FormattedLog | null {
  const { playerName, line, c, zoneLabelReveal } = context;
  return line('GameLog.commanderZoneChange.message', {
    actor: p(playerName(params.actor)),
    card: c(params.cardName),
    zone: zoneLabelReveal(params.zoneName, true),
  });
}

function renderCommanderPairing(
  params: LogParamsByKind['commanderPairing'], context: LogContext,
): FormattedLog | null {
  const { playerName, line, c } = context;
  const key = params.paired ? 'paired' : 'unpaired';
  return line(`GameLog.commanderPairing.${key}`, {
    actor: p(playerName(params.actor)), card: c(params.cardName), reason: params.reason,
  });
}

function renderCardResolved(params: LogParamsByKind['cardResolved'], context: LogContext): FormattedLog | null {
  const { playerName, line, c } = context;
  return line('GameLog.cardResolved.message', { actor: p(playerName(params.actor)), card: c(params.cardName) });
}

/** ABILITY_ACTIVATED's reason in a player's words. The server joins its parts with '; ', and a part may hold one too. */
function activationReason(reason: string, label: LogContext['label']): string {
  return reason
    // Its prompt is open and nothing went wrong; in the log it would read like a problem.
    .replace(/(?:^|; )choose what pays the cost(?=; |$)/, '')
    .replace('cost not paid; pay it by hand or with Command_PayCost', () => label('abilityActivated.costNotPaid'))
    .replace('cost not checked or paid; pay it by hand or send pay_cost', () => label('abilityActivated.costNotChecked'))
    .replace(/^; /, '');
}

function renderAbilityActivated(params: LogParamsByKind['abilityActivated'], context: LogContext): FormattedLog | null {
  const { playerName, line, label, c } = context;
  const values = { actor: p(playerName(params.actor)), card: c(params.cardName) };
  const reason = activationReason(params.reason, label);
  return reason
    ? line('GameLog.abilityActivated.reason', { ...values, reason })
    : line('GameLog.abilityActivated.message', values);
}

function renderTriggerOffered(params: LogParamsByKind['triggerOffered'], context: LogContext): FormattedLog | null {
  const { playerName, line, c } = context;
  return line('GameLog.triggerOffered.message', { actor: p(playerName(params.actor)), card: c(params.cardName) });
}

function renderCardPartiallyResolved(
  params: LogParamsByKind['cardPartiallyResolved'],
  context: LogContext,
): FormattedLog | null {
  const { playerName, line, c } = context;
  return line('GameLog.cardPartiallyResolved.message', {
    actor: p(playerName(params.actor)),
    card: c(params.cardName),
    reason: params.reason,
  });
}

function renderResolveRefused(params: LogParamsByKind['resolveRefused'], context: LogContext): FormattedLog | null {
  const { line, c } = context;
  if (params.moveNotice ?? isMoveNoticeReason(params.reason)) {
    return params.cardName
      ? line('GameLog.resolveRefused.move', { card: c(params.cardName), reason: params.reason })
      : line('GameLog.resolveRefused.moveHidden', { reason: params.reason });
  }
  return line('GameLog.resolveRefused.message', { card: c(params.cardName), reason: params.reason });
}

function renderLethalDamage(params: LogParamsByKind['lethalDamage'], context: LogContext): FormattedLog | null {
  return context.line('GameLog.lethalDamage.message', { card: context.c(params.cardName) });
}

function renderSagaSacrifice(params: LogParamsByKind['sagaSacrifice'], context: LogContext): FormattedLog | null {
  return context.line('GameLog.sagaSacrifice.message', { card: context.c(params.cardName), chapters: n(params.chapters) });
}

function renderSbaLegendRule(params: LogParamsByKind['sbaLegendRule'], context: LogContext): FormattedLog | null {
  const { playerName, line, c } = context;
  const actor = p(playerName(params.actor));
  if (!params.cardName) {
    return line('GameLog.sbaLegendRule.more', { actor, count: n(params.count) });
  }
  return line('GameLog.sbaLegendRule.message', {
    actor, card: c(params.cardName), count: n(params.count), reason: params.reason,
  });
}

function renderSbaZeroToughness(params: LogParamsByKind['sbaZeroToughness'], context: LogContext): FormattedLog | null {
  const { playerName, line, c } = context;
  const actor = p(playerName(params.actor));
  if (!params.cardName) {
    return line('GameLog.sbaZeroToughness.more', { actor, count: n(params.count) });
  }
  return line('GameLog.sbaZeroToughness.message', {
    actor, card: c(params.cardName), count: n(params.count), reason: params.reason,
  });
}

function renderSbaUnattachedAura(params: LogParamsByKind['sbaUnattachedAura'], context: LogContext): FormattedLog | null {
  const { playerName, line, c } = context;
  const actor = p(playerName(params.actor));
  if (!params.cardName) {
    return line('GameLog.sbaUnattachedAura.more', { actor, count: n(params.count) });
  }
  return line('GameLog.sbaUnattachedAura.message', {
    actor, card: c(params.cardName), count: n(params.count), reason: params.reason,
  });
}

function renderZoneAllCapped(params: LogParamsByKind['zoneAllCapped'], context: LogContext): FormattedLog | null {
  const { line, c } = context;
  return line('GameLog.zoneAllCapped.message', { card: c(params.cardName), count: n(params.count) });
}

function renderGraveyardCardMoved(
  params: LogParamsByKind['graveyardCardMoved'],
  context: LogContext,
): FormattedLog | null {
  const { playerName, line, c, zoneLabelReveal } = context;
  const player = params.reason || playerName(params.actor);
  return line('GameLog.graveyardCardMoved.message', {
    card: c(params.cardName), player: p(player), zone: zoneLabelReveal(params.zoneName, true),
  });
}

function renderGraveyardRedirected(
  params: LogParamsByKind['graveyardRedirected'],
  context: LogContext,
): FormattedLog | null {
  const { line, c, zoneLabelBare } = context;
  const key = params.count === 1 ? 'one' : 'many';
  return line(`GameLog.graveyardRedirected.${key}`, {
    card: c(params.cardName),
    count: n(params.count),
    zone: zoneLabelBare(params.zoneName),
    reason: params.reason,
  });
}

function renderRegenerated(params: LogParamsByKind['regenerated'], context: LogContext): FormattedLog | null {
  const { line, c } = context;
  return line('GameLog.regenerated.message', { card: c(params.cardName), count: n(params.count) });
}

function renderDamagePrevented(params: LogParamsByKind['damagePrevented'], context: LogContext): FormattedLog | null {
  const { line, c } = context;
  const values = { card: c(params.cardName), count: n(params.count), reason: params.reason };
  return params.cardName
    ? line('GameLog.damagePrevented.message', values)
    : line('GameLog.damagePrevented.generic', values);
}

function renderAltCastExiled(params: LogParamsByKind['altCastExiled'], context: LogContext): FormattedLog | null {
  const { line, c } = context;
  const card = c(params.cardName);
  if (params.reason === 'flashback') {
    return line('GameLog.altCastExiled.flashback', { card });
  }
  if (params.reason === 'unearth') {
    return line('GameLog.altCastExiled.unearth', { card });
  }
  return params.reason
    ? line('GameLog.altCastExiled.other', { card, reason: params.reason })
    : line('GameLog.altCastExiled.message', { card });
}

function renderSpellLeftStack(params: LogParamsByKind['spellLeftStack'], context: LogContext): FormattedLog | null {
  const { line, c, zoneLabelReveal } = context;
  return params.zoneName
    ? line('GameLog.spellLeftStack.moved', { card: c(params.cardName), zone: zoneLabelReveal(params.zoneName, true) })
    : line('GameLog.spellLeftStack.message', { card: c(params.cardName) });
}

function renderCastRestricted(params: LogParamsByKind['castRestricted'], context: LogContext): FormattedLog | null {
  const { playerName, line, c } = context;
  return line('GameLog.castRestricted.message', {
    actor: p(playerName(params.actor)), card: c(params.cardName), reason: params.reason,
  });
}

function renderLibraryLooked(params: LogParamsByKind['libraryLooked'], context: LogContext): FormattedLog | null {
  const { playerName, line, c } = context;
  const actor = p(playerName(params.actor));
  const count = n(params.count);
  if (params.cardName) {
    const card = c(params.cardName);
    return params.reason
      ? line('GameLog.libraryLooked.named', { actor, card, count, reason: params.reason })
      : line('GameLog.libraryLooked.namedBare', { actor, card, count });
  }
  return params.reason
    ? line('GameLog.libraryLooked.message', { actor, count, reason: params.reason })
    : line('GameLog.libraryLooked.bare', { actor, count });
}

function renderAuraAttached(params: LogParamsByKind['auraAttached'], context: LogContext): FormattedLog | null {
  const { playerName, line, c, label } = context;
  const target = params.targetCardName ? c(params.targetCardName) : plain(label('card.unknown'));
  return line('GameLog.auraAttached.message', {
    actor: p(playerName(params.actor)), card: c(params.cardName), target,
  });
}

function renderPhaseStop(params: LogParamsByKind['phaseStop'], context: LogContext): FormattedLog | null {
  const { playerName, line, phaseName } = context;
  return line('GameLog.phaseStop.message', { actor: p(playerName(params.actor)), phase: phaseName(params.phase) });
}

function renderOfferGroupStopped(
  params: LogParamsByKind['offerGroupStopped'], context: LogContext,
): FormattedLog | null {
  const { line, c } = context;
  const values = {
    card: c(params.cardName), count: n(params.count), remaining: n(params.remaining), reason: params.reason,
  };
  return params.reason
    ? line('GameLog.offerGroupStopped.message', values)
    : line('GameLog.offerGroupStopped.noReason', values);
}

function renderOffersMerged(params: LogParamsByKind['offersMerged'], context: LogContext): FormattedLog | null {
  const { line, c } = context;
  const values = { card: c(params.cardName), merged: n(params.merged), remaining: n(params.remaining) };
  return params.merged === 1
    ? line('GameLog.offersMerged.one', values)
    : line('GameLog.offersMerged.message', values);
}

function renderShortcutDone(params: LogParamsByKind['shortcutDone'], context: LogContext): FormattedLog | null {
  const { line, c } = context;
  const card = c(params.cardName);
  if (params.count === 1) {
    return params.reason
      ? line('GameLog.shortcutDone.one', { card, reason: params.reason })
      : line('GameLog.shortcutDone.oneBare', { card });
  }
  return params.reason
    ? line('GameLog.shortcutDone.many', { card, count: n(params.count), reason: params.reason })
    : line('GameLog.shortcutDone.manyBare', { card, count: n(params.count) });
}

function renderShortcutRefused(params: LogParamsByKind['shortcutRefused'], context: LogContext): FormattedLog | null {
  return params.reason
    ? context.line('GameLog.shortcutRefused.message', { reason: params.reason })
    : context.line('GameLog.shortcutRefused.generic');
}

function renderLoyaltyZero(params: LogParamsByKind['loyaltyZero'], context: LogContext): FormattedLog | null {
  return context.line('GameLog.loyaltyZero.message', { card: context.c(params.cardName) });
}

function renderResolveUndone(params: LogParamsByKind['resolveUndone'], context: LogContext): FormattedLog | null {
  const { playerName, line, c } = context;
  return line('GameLog.resolveUndone.message', { actor: p(playerName(params.actor)), card: c(params.cardName) });
}

function renderUndoResolveFailed(params: LogParamsByKind['undoResolveFailed'], context: LogContext): FormattedLog | null {
  const { line, c } = context;
  if (params.cardName) {
    return line('GameLog.undoResolveFailed.named', { card: c(params.cardName), reason: params.reason });
  }
  return line('GameLog.undoResolveFailed.generic', { reason: params.reason });
}

function renderTriggerFloodCapped(params: LogParamsByKind['triggerFloodCapped'], context: LogContext): FormattedLog | null {
  return context.line('GameLog.triggerFloodCapped.message', { count: n(params.count) });
}

function renderEotBuffsCleared(params: LogParamsByKind['eotBuffsCleared'], context: LogContext): FormattedLog | null {
  return context.line('GameLog.eotBuffsCleared.message', { count: n(params.count) });
}

function renderEffectStaticsEnded(
  params: LogParamsByKind['effectStaticsEnded'], context: LogContext,
): FormattedLog | null {
  const key = params.count === 1 ? 'one' : 'many';
  return context.line(`GameLog.effectStaticsEnded.${key}`, { count: n(params.count) });
}

function renderLandPlayLimit(params: LogParamsByKind['landPlayLimit'], context: LogContext): FormattedLog | null {
  const { playerName, line, c } = context;
  return line('GameLog.landPlayLimit.message', {
    actor: p(playerName(params.actor)), card: c(params.cardName), count: n(params.count),
  });
}

function renderControlChanged(params: LogParamsByKind['controlChanged'], context: LogContext): FormattedLog | null {
  const { playerName, line, c } = context;
  const key = params.reason === 'returned' || params.reason === 'undone' ? params.reason : 'gained';
  return line(`GameLog.controlChanged.${key}`, { card: c(params.cardName), player: p(playerName(params.controller)) });
}

function renderSpellCountered(params: LogParamsByKind['spellCountered'], context: LogContext): FormattedLog | null {
  const { line, c } = context;
  if (params.zoneName) {
    return line('GameLog.spellCountered.moved', { card: c(params.cardName), zone: params.zoneName });
  }
  return line('GameLog.spellCountered.removed', { card: c(params.cardName) });
}

function renderEnteredTapped(params: LogParamsByKind['enteredTapped'], context: LogContext): FormattedLog | null {
  return context.line('GameLog.enteredTapped.message', { card: context.c(params.cardName) });
}

function renderPhasedOut(params: LogParamsByKind['phasedOut'], context: LogContext): FormattedLog | null {
  const key = params.count > 0 ? 'withMore' : 'message';
  return context.line(`GameLog.phasedOut.${key}`, { card: context.c(params.cardName), count: String(params.count) });
}

function renderPhasedIn(params: LogParamsByKind['phasedIn'], context: LogContext): FormattedLog | null {
  const key = params.count > 0 ? 'withMore' : 'message';
  return context.line(`GameLog.phasedIn.${key}`, { card: context.c(params.cardName), count: String(params.count) });
}

function renderEnteredAttacking(params: LogParamsByKind['enteredAttacking'], context: LogContext): FormattedLog | null {
  return context.line('GameLog.enteredAttacking.message', { card: context.c(params.cardName), defender: params.defender });
}

function renderAltCostPaid(params: LogParamsByKind['altCostPaid'], context: LogContext): FormattedLog | null {
  const { playerName, line, c } = context;
  const values = { actor: p(playerName(params.actor)), card: c(params.cardName), cost: params.cost };
  return line(params.cost ? 'GameLog.altCostPaid.withCost' : 'GameLog.altCostPaid.message', values);
}

/** COST_PAID's reason lists what was spent; advisory issues follow the first ';'. */
function splitCostReason(reason: string): { spent: string; advisory: string } {
  const separator = reason.indexOf(';');
  if (separator < 0) {
    return { spent: reason.trim(), advisory: '' };
  }
  return { spent: reason.slice(0, separator).trim(), advisory: reason.slice(separator + 1).trim() };
}

function renderCostPaid(params: LogParamsByKind['costPaid'], context: LogContext): FormattedLog | null {
  const { playerName, line, c } = context;
  const { spent, advisory } = splitCostReason(params.reason);
  const values = {
    actor: p(playerName(params.actor)), card: c(params.cardName), count: n(params.count), spent, advisory,
  };
  if (advisory) {
    return line('GameLog.costPaid.advisory', values);
  }
  return spent ? line('GameLog.costPaid.spent', values) : line('GameLog.costPaid.message', values);
}

function renderManaAdded(params: LogParamsByKind['manaAdded'], context: LogContext): FormattedLog | null {
  const { playerName, line, c } = context;
  return line('GameLog.manaAdded.message', {
    actor: p(playerName(params.actor)), card: c(params.cardName), reason: params.reason,
  });
}

function renderCycled(params: LogParamsByKind['cycled'], context: LogContext): FormattedLog | null {
  const { playerName, line, c } = context;
  const key = params.count === 1 ? 'drewOne' : params.count > 1 ? 'drewMany' : 'message';
  return line(`GameLog.cycled.${key}`, {
    actor: p(playerName(params.actor)), card: c(params.cardName), count: String(params.count),
  });
}

function renderLibrarySearched(params: LogParamsByKind['librarySearched'], context: LogContext): FormattedLog | null {
  const { playerName, line } = context;
  if (params.reason) {
    return line('GameLog.librarySearched.reason', { reason: params.reason });
  }
  return line(`GameLog.librarySearched.${params.found ? 'found' : 'notFound'}`, { actor: p(playerName(params.actor)) });
}

function renderManaRefused(params: LogParamsByKind['manaRefused'], context: LogContext): FormattedLog | null {
  const { line, c } = context;
  return line('GameLog.manaRefused.message', { card: c(params.cardName), reason: params.reason });
}

function renderManaUndone(params: LogParamsByKind['manaUndone'], context: LogContext): FormattedLog | null {
  const { playerName, line, c } = context;
  return line('GameLog.manaUndone.message', { actor: p(playerName(params.actor)), card: c(params.cardName) });
}

function renderUndoManaFailed(params: LogParamsByKind['undoManaFailed'], context: LogContext): FormattedLog | null {
  const { line, c } = context;
  if (params.cardName) {
    return line('GameLog.undoManaFailed.named', { card: c(params.cardName), reason: params.reason });
  }
  return line('GameLog.undoManaFailed.generic', { reason: params.reason });
}

function renderCombatRefused(params: LogParamsByKind['combatRefused'], context: LogContext): FormattedLog | null {
  const { line, c } = context;
  if (params.cardName) {
    return line('GameLog.combatRefused.named', { card: c(params.cardName), reason: params.reason });
  }
  return line('GameLog.combatRefused.generic', { reason: params.reason });
}

function renderCombatDamageDealt(params: LogParamsByKind['combatDamageDealt'], context: LogContext): FormattedLog | null {
  const { playerName, line } = context;
  return line(params.step === 1 ? 'GameLog.combatDamageDealt.firstStrike' : 'GameLog.combatDamageDealt.regular', {
    actor: p(playerName(params.actor)), reason: params.reason,
  });
}

function renderCombatDamageUndone(params: LogParamsByKind['combatDamageUndone'], context: LogContext): FormattedLog | null {
  return context.line('GameLog.combatDamageUndone.message', { actor: p(context.playerName(params.actor)) });
}

function renderMonarchDraw(params: LogParamsByKind['monarchDraw'], context: LogContext): FormattedLog | null {
  const { playerName, line } = context;
  return line('GameLog.monarchDraw.message', { actor: p(playerName(params.actor)) });
}

function renderEmptyLibraryDraw(params: LogParamsByKind['emptyLibraryDraw'], context: LogContext): FormattedLog | null {
  const { playerName, line } = context;
  return line('GameLog.emptyLibraryDraw.message', { actor: p(playerName(params.actor)) });
}

function renderBecameMonarch(params: LogParamsByKind['becameMonarch'], context: LogContext): FormattedLog | null {
  const { playerName, line } = context;
  return line('GameLog.becameMonarch.message', { actor: p(playerName(params.actor)) });
}

function renderTookInitiative(params: LogParamsByKind['tookInitiative'], context: LogContext): FormattedLog | null {
  const { playerName, line } = context;
  return line('GameLog.tookInitiative.message', { actor: p(playerName(params.actor)) });
}

function renderGainedCitysBlessing(
  params: LogParamsByKind['gainedCitysBlessing'],
  context: LogContext,
): FormattedLog | null {
  const { playerName, line } = context;
  return line('GameLog.gainedCitysBlessing.message', { actor: p(playerName(params.actor)) });
}

function renderZoneShuffled(params: LogParamsByKind['zoneShuffled'], context: LogContext): FormattedLog | null {
  const { playerName, line } = context;
  return line('GameLog.zoneShuffled.message', { actor: p(playerName(params.actor)) });

}

function renderCardPeeked(params: LogParamsByKind['cardPeeked'], context: LogContext): FormattedLog | null {
  const { playerName, c, line } = context;
  const actor = playerName(params.actor);
  if (params.cardName) {
    return line('GameLog.cardPeeked.named', { actor: p(actor), cardId: n(params.cardId), card: c(params.cardName) });
  }
  return line('GameLog.cardPeeked.unknown', { actor: p(actor), cardId: n(params.cardId) });

}

function renderCardsRevealed(params: LogParamsByKind['cardsRevealed'], context: LogContext): FormattedLog | null {
  const { playerName, line, zoneLabelReveal, label } = context;
  const actor = playerName(params.actor);
  const zone = zoneLabelReveal(params.zoneName, true);
  const isLend = params.lend;
  const hasTarget = params.target !== null;
  const targetName = hasTarget ? playerName(params.target!) : null;

  if (params.mode === 'zone') {
    if (isLend) {
      if (!targetName) {
        return line('GameLog.cardsRevealed.lendAll', { actor: p(actor), zone });
      }
      return line('GameLog.cardsRevealed.lendTarget', { actor: p(actor), zone, target: p(targetName) });
    }
    if (targetName) {
      return line('GameLog.cardsRevealed.zoneTarget', { actor: p(actor), zone, target: p(targetName) });
    }
    return line('GameLog.cardsRevealed.zone', { actor: p(actor), zone });
  }

  const isTopNReveal = params.mode === 'top';
  if (isTopNReveal) {
    const count = params.count;
    if (count <= 0) {
      return null;
    }
    if (targetName) {
      return count === 1
        ? line('GameLog.cardsRevealed.oneTarget', { actor: p(actor), count: n(1), zone, target: p(targetName) })
        : line('GameLog.cardsRevealed.manyTarget', { actor: p(actor), count: n(count), zone, target: p(targetName) });
    }
    return count === 1
      ? line('GameLog.cardsRevealed.one', { actor: p(actor), count: n(1), zone })
      : line('GameLog.cardsRevealed.many', { actor: p(actor), count: n(count), zone });
  }

  // Observer-side peek log. When the source peeks their own face-down
  // card, Servatrice sends the fully-populated Event_RevealCards to
  // the recipient (source == target) — that path emits per-card
  // "peeks at face down card #N" logs from the listener via
  // formatCardPeeked. Observers receive the same event with card
  // details stripped (empty `cards[]`), only card ids and the reveal
  // target. Cockatrice's `logRevealCards` "else if (otherPlayer)"
  // branch (message_log_widget.cpp:558-566) is what produces the
  // "SonicBliss reveals 1 card(s) from play to SonicBliss." line on
  // observer clients — that's this branch.
  if (params.mode === 'cards') {
    const count = params.count;
    const fromLabel = params.zoneName === ZoneName.TABLE ? label('zone.play') : zoneLabelReveal(params.zoneName, false);
    if (targetName) {
      return line('GameLog.cardsRevealed.cardsTarget', { actor: p(actor), count: n(count), fromLabel, target: p(targetName) });
    }
    return line('GameLog.cardsRevealed.cards', { actor: p(actor), count: n(count), fromLabel });
  }

  return null;

}

function renderZoneDumped(params: LogParamsByKind['zoneDumped'], context: LogContext): FormattedLog | null {
  const { playerName, line, zoneLabelReveal, zoneLabelBare, label } = context;
  const actor = playerName(params.actor);
  const isOwner = params.owner.id === params.actor.id;
  const zoneLabel = zoneLabelReveal(params.zoneName, isOwner);
  if (params.count < 0) {
    if (isOwner) {
      return line('GameLog.zoneDumped.own', { actor: p(actor), zoneLabel });
    }
    const ownerName = playerName(params.owner);
    return line('GameLog.zoneDumped.other', { actor: p(actor), owner: p(ownerName), zone: zoneLabelBare(params.zoneName) });
  }
  const countSeg = n(params.count);
  const noun = label(params.count === 1 ? 'card.one' : 'card.many');
  if (isOwner) {
    return line('GameLog.zoneDumped.topOwn', { actor: p(actor), count: countSeg, noun, zoneLabel });
  }
  const ownerName = playerName(params.owner);
  return line('GameLog.zoneDumped.topOther', {
    actor: p(actor),
    count: countSeg,
    noun,
    owner: p(ownerName),
    zone: zoneLabelBare(params.zoneName),
  });

}

function renderZonePropertiesChanged(params: LogParamsByKind['zonePropertiesChanged'], context: LogContext): FormattedLog | null {
  const { playerName, line, zoneLabelReveal } = context;
  const actor = playerName(params.actor);
  const zone = zoneLabelReveal(params.zoneName, true);
  if (params.reveal) {
    return line('GameLog.zonePropertiesChanged.reveal', { actor: p(actor), zone });
  }
  if (params.look) {
    return line('GameLog.zonePropertiesChanged.look', { actor: p(actor), zone });
  }
  return line('GameLog.zonePropertiesChanged.hide', { actor: p(actor), zone });

}

function renderActivePhaseSet(params: LogParamsByKind['activePhaseSet'], context: LogContext): FormattedLog | null {
  const { line, phaseName } = context;
  return line('GameLog.activePhaseSet.message', { phase: phaseName(params.phase) });

}

function renderActivePlayerSet(params: LogParamsByKind['activePlayerSet'], context: LogContext): FormattedLog | null {
  const { playerName, line } = context;
  return line('GameLog.activePlayerSet.message', { actor: p(playerName(params.actor)) });

}

function renderTurnReversed(params: LogParamsByKind['turnReversed'], context: LogContext): FormattedLog | null {
  const { playerName, line } = context;
  const actor = playerName(params.actor);
  return params.reversed
    ? line('GameLog.turnReversed.reversed', { actor: p(actor) })
    : line('GameLog.turnReversed.normal', { actor: p(actor) });

}

function renderDieRolled(params: LogParamsByKind['dieRolled'], context: LogContext): FormattedLog | null {
  const { playerName, line, label } = context;
  const actor = playerName(params.actor);
  const rolls = params.rolls;
  if (rolls.length === 0) {
    return line('GameLog.dieRolled.none', { actor: p(actor), sides: n(params.sides) });
  }
  if (rolls.length === 1) {
    const roll = rolls[0];
    if (params.sides === 2) {
      const face = label(roll === 1 ? 'coin.heads' : 'coin.tails');
      return line('GameLog.dieRolled.coin', { actor: p(actor), face: n(face) });
    }
    return line('GameLog.dieRolled.single', { actor: p(actor), roll: n(roll), sides: n(params.sides) });
  }
  if (params.sides === 2) {
    const heads = rolls.filter((r) => r === 1).length;
    const tails = rolls.filter((r) => r === 2).length;
    return line('GameLog.dieRolled.coins', { actor: p(actor), count: n(rolls.length), heads: n(heads), tails: n(tails) });
  }
  return line('GameLog.dieRolled.multiple', {
    actor: p(actor),
    sides: n(params.sides),
    count: n(rolls.length),
    rolls: n(rolls.join(', ')),
  });

}

function renderPlayerJoined(params: LogParamsByKind['playerJoined'], context: LogContext): FormattedLog | null {
  const { playerName, line } = context;
  return line('GameLog.playerJoined.message', { actor: p(playerName(params.actor)) });

}

function renderLeaveMessage(params: LogParamsByKind['playerLeft'], context: LogContext): FormattedLog | null {
  const { playerName, line, label } = context;
  const reasonText = label(`leaveReason.${params.reason >= 1 && params.reason <= 4 ? params.reason : 1}`);
  return line('GameLog.leaveMessage.message', { actor: p(playerName(params.actor)), reasonText });

}

function renderArrowCreated(params: LogParamsByKind['arrowCreated'], context: LogContext): FormattedLog | null {
  const { playerName, c, line } = context;
  const actor = playerName(params.actor);
  const sourcePlayerName = playerName(params.sourceOwner);
  const targetPlayerName = playerName(params.targetOwner);
  const sourceCardSeg = c(
    params.sourceCardName,
  );
  const isPlayerTarget = params.playerTarget;
  const actorIsSource = params.actor.id === params.sourceOwner.id;
  const actorIsTarget = params.actor.id === params.targetOwner.id;

  if (isPlayerTarget) {
    if (actorIsSource && actorIsTarget) {
      return line('GameLog.arrowCreated.selfPlayer', { actor: p(actor), sourceCard: sourceCardSeg });
    }
    if (actorIsSource) {
      return line('GameLog.arrowCreated.ownPlayer', { actor: p(actor), sourceCard: sourceCardSeg, target: p(targetPlayerName) });
    }
    if (actorIsTarget) {
      return line('GameLog.arrowCreated.otherSelf', { actor: p(actor), source: p(sourcePlayerName), sourceCard: sourceCardSeg });
    }
    return line('GameLog.arrowCreated.otherPlayer', {
      actor: p(actor),
      source: p(sourcePlayerName),
      sourceCard: sourceCardSeg,
      target: p(targetPlayerName),
    });
  }

  const targetCardSeg = c(
    params.targetCardName,
  );
  if (actorIsSource && actorIsTarget) {
    return line('GameLog.arrowCreated.selfCard', { actor: p(actor), sourceCard: sourceCardSeg, targetCard: targetCardSeg });
  }
  if (actorIsSource) {
    return line('GameLog.arrowCreated.ownCard', {
      actor: p(actor),
      sourceCard: sourceCardSeg,
      target: p(targetPlayerName),
      targetCard: targetCardSeg,
    });
  }
  if (actorIsTarget) {
    return line('GameLog.arrowCreated.otherOwnCard', {
      actor: p(actor),
      source: p(sourcePlayerName),
      sourceCard: sourceCardSeg,
      targetCard: targetCardSeg,
    });
  }
  return line('GameLog.arrowCreated.otherCard', {
    actor: p(actor),
    source: p(sourcePlayerName),
    sourceCard: sourceCardSeg,
    target: p(targetPlayerName),
    targetCard: targetCardSeg,
  });

}

export function formatLogDescriptor(entry: LogDescriptor, t: Translate = translateEnglish): FormattedLog {
  const context = createLogContext(t);
  const { line, playerName } = context;
  switch (entry.kind) {
    case 'cardMoved': return renderCardMoved(entry.params, context)!;
    case 'cardFlipped': return renderCardFlipped(entry.params, context)!;
    case 'cardDestroyed': return renderCardDestroyed(entry.params, context)!;
    case 'cardAttached': return renderCardAttached(entry.params, context)!;
    case 'tokenCreated': return renderTokenCreated(entry.params, context)!;
    case 'cardAttrChanged': return renderCardAttrChanged(entry.params, context)!;
    case 'cardAttrChangedBulk': return renderCardAttrChangedBulk(entry.params, context)!;
    case 'cardCounterChanged': return renderCardCounterChanged(entry.params, context)!;
    case 'counterSet': return renderCounterSet(entry.params, context)!;
    case 'cardsDrawn': return renderCardsDrawn(entry.params, context)!;
    case 'mulligan': return renderMulligan(entry.params, context)!;
    case 'cardUndoneDraw': return renderCardUndoneDraw(entry.params, context)!;
    case 'undoDrawFailed': return renderUndoDrawFailed(entry.params, context)!;
    case 'commanderDamageLethal': return renderCommanderDamageLethal(entry.params, context)!;
    case 'lifeLethal': return renderLifeLethal(entry.params, context)!;
    case 'poisonLethal': return renderPoisonLethal(entry.params, context)!;
    case 'handSizeExceeded': return renderHandSizeExceeded(entry.params, context)!;
    case 'handSizeKept': return renderHandSizeKept(entry.params, context)!;
    case 'gameEndEffect': return renderGameEndEffect(entry.params, context)!;
    case 'commanderZoneChange': return renderCommanderZoneChange(entry.params, context)!;
    case 'commanderPairing': return renderCommanderPairing(entry.params, context)!;
    case 'cardResolved': return renderCardResolved(entry.params, context)!;
    case 'cardPartiallyResolved': return renderCardPartiallyResolved(entry.params, context)!;
    case 'resolveRefused': return renderResolveRefused(entry.params, context)!;
    case 'triggerOffered': return renderTriggerOffered(entry.params, context)!;
    case 'abilityActivated': return renderAbilityActivated(entry.params, context)!;
    case 'resolveUndone': return renderResolveUndone(entry.params, context)!;
    case 'lethalDamage': return renderLethalDamage(entry.params, context)!;
    case 'loyaltyZero': return renderLoyaltyZero(entry.params, context)!;
    case 'sagaSacrifice': return renderSagaSacrifice(entry.params, context)!;
    case 'sbaLegendRule': return renderSbaLegendRule(entry.params, context)!;
    case 'sbaZeroToughness': return renderSbaZeroToughness(entry.params, context)!;
    case 'sbaUnattachedAura': return renderSbaUnattachedAura(entry.params, context)!;
    case 'zoneAllCapped': return renderZoneAllCapped(entry.params, context)!;
    case 'graveyardCardMoved': return renderGraveyardCardMoved(entry.params, context)!;
    case 'graveyardRedirected': return renderGraveyardRedirected(entry.params, context)!;
    case 'regenerated': return renderRegenerated(entry.params, context)!;
    case 'damagePrevented': return renderDamagePrevented(entry.params, context)!;
    case 'altCastExiled': return renderAltCastExiled(entry.params, context)!;
    case 'spellLeftStack': return renderSpellLeftStack(entry.params, context)!;
    case 'castRestricted': return renderCastRestricted(entry.params, context)!;
    case 'libraryLooked': return renderLibraryLooked(entry.params, context)!;
    case 'auraAttached': return renderAuraAttached(entry.params, context)!;
    case 'phaseStop': return renderPhaseStop(entry.params, context)!;
    case 'offerGroupStopped': return renderOfferGroupStopped(entry.params, context)!;
    case 'offersMerged': return renderOffersMerged(entry.params, context)!;
    case 'shortcutDone': return renderShortcutDone(entry.params, context)!;
    case 'shortcutRefused': return renderShortcutRefused(entry.params, context)!;
    case 'undoResolveFailed': return renderUndoResolveFailed(entry.params, context)!;
    case 'monarchDraw': return renderMonarchDraw(entry.params, context)!;
    case 'triggerFloodCapped': return renderTriggerFloodCapped(entry.params, context)!;
    case 'eotBuffsCleared': return renderEotBuffsCleared(entry.params, context)!;
    case 'effectStaticsEnded': return renderEffectStaticsEnded(entry.params, context)!;
    case 'landPlayLimit': return renderLandPlayLimit(entry.params, context)!;
    case 'controlChanged': return renderControlChanged(entry.params, context)!;
    case 'spellCountered': return renderSpellCountered(entry.params, context)!;
    case 'enteredTapped': return renderEnteredTapped(entry.params, context)!;
    case 'phasedOut': return renderPhasedOut(entry.params, context)!;
    case 'phasedIn': return renderPhasedIn(entry.params, context)!;
    case 'enteredAttacking': return renderEnteredAttacking(entry.params, context)!;
    case 'manaAdded': return renderManaAdded(entry.params, context)!;
    case 'cycled': return renderCycled(entry.params, context)!;
    case 'altCostPaid': return renderAltCostPaid(entry.params, context);
    case 'costPaid': return renderCostPaid(entry.params, context)!;
    case 'librarySearched': return renderLibrarySearched(entry.params, context)!;
    case 'manaRefused': return renderManaRefused(entry.params, context)!;
    case 'manaUndone': return renderManaUndone(entry.params, context)!;
    case 'undoManaFailed': return renderUndoManaFailed(entry.params, context)!;
    case 'combatRefused': return renderCombatRefused(entry.params, context)!;
    case 'combatDamageDealt': return renderCombatDamageDealt(entry.params, context)!;
    case 'combatDamageUndone': return renderCombatDamageUndone(entry.params, context)!;
    case 'emptyLibraryDraw': return renderEmptyLibraryDraw(entry.params, context)!;
    case 'becameMonarch': return renderBecameMonarch(entry.params, context)!;
    case 'tookInitiative': return renderTookInitiative(entry.params, context)!;
    case 'gainedCitysBlessing': return renderGainedCitysBlessing(entry.params, context)!;
    case 'zoneShuffled': return renderZoneShuffled(entry.params, context)!;
    case 'cardPeeked': return renderCardPeeked(entry.params, context)!;
    case 'cardsRevealed': return renderCardsRevealed(entry.params, context)!;
    case 'zoneDumped': return renderZoneDumped(entry.params, context)!;
    case 'zonePropertiesChanged': return renderZonePropertiesChanged(entry.params, context)!;
    case 'activePhaseSet': return renderActivePhaseSet(entry.params, context)!;
    case 'activePlayerSet': return renderActivePlayerSet(entry.params, context)!;
    case 'turnReversed': return renderTurnReversed(entry.params, context)!;
    case 'dieRolled': return renderDieRolled(entry.params, context)!;
    case 'playerJoined': return renderPlayerJoined(entry.params, context)!;
    case 'playerLeft': return renderLeaveMessage(entry.params, context)!;
    case 'gameStarted': return line('GameLog.gameStarted.message');
    case 'gameClosed': return line('GameLog.gameClosed.message');
    case 'replayStarted': return line('GameLog.replayStarted.message', { gameId: String(entry.params.gameId) });
    case 'arrowCreated': return renderArrowCreated(entry.params, context)!;
    case 'playerConceded': return line('GameLog.playerConceded.message', { actor: p(playerName(entry.params.actor)) });
    case 'playerUnconceded': return line('GameLog.playerUnconceded.message', { actor: p(playerName(entry.params.actor)) });
    case 'playerReady': return line('GameLog.playerReady.message', { actor: p(playerName(entry.params.actor)) });
    case 'playerUnready': return line('GameLog.playerUnready.message', { actor: p(playerName(entry.params.actor)) });
    case 'sideboardLocked': return line('GameLog.sideboardLocked.message', { actor: p(playerName(entry.params.actor)) });
    case 'sideboardUnlocked': return line('GameLog.sideboardUnlocked.message', { actor: p(playerName(entry.params.actor)) });
    case 'deckLoaded': return line('GameLog.deckLoaded.message', {
      actor: p(playerName(entry.params.actor)),
      hash: entry.params.hash,
    });
  }
}
