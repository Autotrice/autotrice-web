import { ZoneName } from '@autotrice/sockatrice';
import { CardAttribute } from '@autotrice/sockatrice/generated';
import { App } from '../../types';
import type { LegacyLogText, LogDescriptor, LogParamsByKind, LogPlayer, LogSegment } from '../../types/gameLog';
import { isMoveNoticeReason } from './moveNotice';

function playerName(player: LogPlayer): string {
  return player.name ?? (player.id === undefined ? 'Unknown player' : player.id < 0 ? 'The server' : `Player ${player.id}`);
}

// Segment builders. Kept short — they appear many times per format
// function and terse names make the templates readable.
const t = (text: string): LogSegment => ({ text, kind: 'plain' });
const p = (name: string): LogSegment => ({ text: name, kind: 'player' });
const n = (value: number | string): LogSegment => ({ text: String(value), kind: 'number' });

/** Card-name segment. Unknown card names ("a card") fall back to a
 *  plain segment — the preview hover expects a real name. */
function c(name: string | undefined | null): LogSegment {
  if (!name) {
    return { text: 'a card', kind: 'plain' };
  }
  return { text: name, kind: 'card' };
}

/**
 * Template-tag helper that builds a `LogEntry` from a mixed string /
 * segment template. String pieces (both from the template literal
 * itself and from interpolated string values) collapse into `plain`
 * segments; interpolated `LogSegment` values pass through. Adjacent
 * plain segments merge, keeping the segment list compact.
 *
 * Usage:
 *   L`${p(actor)} puts ${c(card)} into play${from}${faceDown}.`
 * where `from` / `faceDown` are plain strings.
 */
type LogPart = LogSegment | string;
function L(strings: TemplateStringsArray, ...values: LogPart[]): LegacyLogText {
  const raw: LogSegment[] = [];
  strings.forEach((str, i) => {
    if (str) {
      raw.push(t(str));
    }
    if (i < values.length) {
      const v = values[i];
      if (typeof v === 'string') {
        if (v) {
          raw.push(t(v));
        }
      } else {
        raw.push(v);
      }
    }
  });
  const merged: LogSegment[] = [];
  for (const s of raw) {
    const last = merged[merged.length - 1];
    if (last && last.kind === 'plain' && s.kind === 'plain') {
      last.text += s.text;
    } else {
      merged.push({ ...s });
    }
  }
  return {
    text: merged.map((s) => s.text).join(''),
    segments: merged,
  };
}

/** Cockatrice's per-zone translated label — used by reveal / dump /
 *  zone-properties logs. Matches `TranslatedName` case variants. */
function zoneLabelReveal(zoneName: string, isOwner: boolean): string {
  switch (zoneName) {
    case ZoneName.TABLE: return isOwner ? 'their battlefield' : 'the battlefield';
    case ZoneName.HAND: return isOwner ? 'their hand' : 'the hand';
    case ZoneName.GRAVE: return isOwner ? 'their graveyard' : 'the graveyard';
    case ZoneName.EXILE: return isOwner ? 'their exile' : 'the exile';
    case ZoneName.DECK: return isOwner ? 'their library' : 'the library';
    case ZoneName.SIDEBOARD: return isOwner ? 'their sideboard' : 'the sideboard';
    case ZoneName.STACK: return isOwner ? 'their stack' : 'the stack';
    case 'command': return isOwner ? 'their command zone' : 'the command zone';
    default: return `custom zone '${zoneName}'`;
  }
}

const PHASE_NAMES: Record<number, string> = {
  [App.Phase.Untap]: 'untap step',
  [App.Phase.Upkeep]: 'upkeep step',
  [App.Phase.Draw]: 'draw step',
  [App.Phase.FirstMain]: 'first main phase',
  [App.Phase.BeginCombat]: 'beginning of combat',
  [App.Phase.DeclareAttackers]: 'declare attackers step',
  [App.Phase.DeclareBlockers]: 'declare blockers step',
  [App.Phase.CombatDamage]: 'combat damage step',
  [App.Phase.EndCombat]: 'end of combat',
  [App.Phase.SecondMain]: 'second main phase',
  [App.Phase.EndCleanup]: 'end step',
};

function phaseName(phase: number): string {
  return PHASE_NAMES[phase] ?? `phase ${phase}`;
}

function fromContext(
  data: LogParamsByKind['cardMoved'],
  actingIsSourceOwner: boolean,
  hasCardName: boolean,
): { nameOverride?: string; from: string } {
  const sourceOwner = playerName(data.sourceOwner);
  const possessive = actingIsSourceOwner ? 'their' : `${sourceOwner}'s`;
  switch (data.startZone) {
    case ZoneName.TABLE:
      return { from: ' from play' };
    case ZoneName.GRAVE:
      return { from: ' from their graveyard' };
    case ZoneName.EXILE:
      return { from: ' from exile' };
    case ZoneName.HAND:
      return { from: ' from their hand' };
    case ZoneName.SIDEBOARD:
      return { from: ' from sideboard' };
    case ZoneName.STACK:
      return { from: ' from the stack' };
    case 'command':
      return { from: ' from the command zone' };
    case ZoneName.DECK: {
      const postCount =
        data.sourceCount;
      const position = data.position;
      if (position === 0) {
        if (!hasCardName) {
          return {
            nameOverride: actingIsSourceOwner
              ? 'the top card of their library'
              : `the top card of ${possessive} library`,
            from: '',
          };
        }
        return { from: ` from the top of ${possessive} library` };
      }
      if (postCount > 0 && position === postCount) {
        if (!hasCardName) {
          return {
            nameOverride: actingIsSourceOwner
              ? 'the bottom card of their library'
              : `the bottom card of ${possessive} library`,
            from: '',
          };
        }
        return { from: ` from the bottom of ${possessive} library` };
      }
      return { from: ` from ${possessive} library` };
    }
    default:
      return { from: ` from custom zone '${data.startZone}'` };
  }
}

/** Mirrors Cockatrice desktop's `TranslateCounterName::translated` map
 *  in `translate_counter_name.cpp` — converts the wire counter name
 *  (single lowercase letter for mana, or an explicit tag) to the
 *  chat-log display name. Unknown names fall through unchanged. */
const COUNTER_DISPLAY_NAME: Record<string, string> = {
  life: 'Life',
  w: 'White',
  u: 'Blue',
  b: 'Black',
  r: 'Red',
  g: 'Green',
  x: 'Colorless',
  storm: 'Other',
};

function displayCounterName(name: string | undefined): string {
  if (!name) {
    return 'counter';
  }
  return COUNTER_DISPLAY_NAME[name.toLowerCase()] ?? name;
}

const LEAVE_REASON_MESSAGES: Record<number, string> = {
  1: 'reason unknown',
  2: 'kicked by game host or moderator',
  3: 'player left the game',
  4: 'player disconnected from server',
};

function renderCardMoved(params: LogParamsByKind['cardMoved']): LegacyLogText | null {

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
  const cardSeg: LogSegment = nameOverride ? t(nameOverride) : c(rawCardName);
  const faceDown = params.faceDown ? ' face down' : '';

  // Cross-owner control-transfer stays out of the zone-specific
  // switch below — desktop logs this as a distinct event.
  if (!sameOwner && params.sourceOwner.id === params.actor.id) {
    return L`${p(actor)} gives ${p(playerName(params.targetOwner))} control over ${cardSeg}.`;
  }

  switch (params.targetZone) {
    case ZoneName.TABLE:
      return L`${p(actor)} puts ${cardSeg} into play${from}${faceDown}.`;
    case ZoneName.GRAVE:
      return L`${p(actor)} puts ${cardSeg}${from} into their graveyard${faceDown}.`;
    case ZoneName.EXILE:
      return L`${p(actor)} exiles ${cardSeg}${from}${faceDown}.`;
    case ZoneName.HAND:
      return L`${p(actor)} moves ${cardSeg}${from} to their hand.`;
    case ZoneName.SIDEBOARD:
      return L`${p(actor)} moves ${cardSeg}${from} to sideboard.`;
    case ZoneName.STACK:
      return L`${p(actor)} plays ${cardSeg}${from}${faceDown}.`;
    case 'command':
      return L`${p(actor)} moves ${cardSeg}${from} to the command zone.`;
    case ZoneName.DECK: {
      const targetCount =
        params.targetCount;
      const x = params.targetPosition;
      if (x === -1) {
        return L`${p(actor)} puts ${cardSeg}${from} into their library.`;
      }
      if (targetCount > 0 && x >= targetCount - 1) {
        return L`${p(actor)} puts ${cardSeg}${from} onto the bottom of their library.`;
      }
      if (x === 0) {
        return L`${p(actor)} puts ${cardSeg}${from} on top of their library.`;
      }
      return L`${p(actor)} puts ${cardSeg}${from} into their library ${n(x + 1)} cards from the top.`;
    }
    default:
      return faceDown
        ? L`${p(actor)} moves ${cardSeg}${from} to custom zone '${params.targetZone}' face down.`
        : L`${p(actor)} moves ${cardSeg}${from} to custom zone '${params.targetZone}'.`;
  }

}

function renderCardFlipped(params: LogParamsByKind['cardFlipped']): LegacyLogText | null {

  const actor = playerName(params.actor);
  const nameSeg = c(params.cardName);
  return params.faceDown
    ? L`${p(actor)} turns ${nameSeg} face-down.`
    : L`${p(actor)} turns ${nameSeg} face-up.`;

}

function renderCardDestroyed(params: LogParamsByKind['cardDestroyed']): LegacyLogText | null {

  return L`${p(playerName(params.actor))} destroys ${c(params.cardName)}.`;

}

function renderCardAttached(params: LogParamsByKind['cardAttached']): LegacyLogText | null {

  const actor = playerName(params.actor);
  const sourceSeg = c(params.cardName);
  if (params.detached) {
    return L`${p(actor)} unattaches ${sourceSeg}.`;
  }
  const targetPlayer = playerName(params.targetOwner);
  const targetCardSeg = c(
    params.targetCardName,
  );
  return L`${p(actor)} attaches ${sourceSeg} to ${p(targetPlayer)}'s ${targetCardSeg}.`;

}

function renderTokenCreated(params: LogParamsByKind['tokenCreated']): LegacyLogText | null {

  const actor = playerName(params.actor);
  if (params.faceDown) {
    return L`${p(actor)} creates a face down token.`;
  }
  const nameSeg = c(params.cardName);
  return params.pt
    ? L`${p(actor)} creates token: ${nameSeg} (${params.pt}).`
    : L`${p(actor)} creates token: ${nameSeg}.`;

}

function renderCardAttrChanged(params: LogParamsByKind['cardAttrChanged']): LegacyLogText | null {

  const actor = playerName(params.actor);
  const cardSeg = c(params.cardName);
  switch (params.attribute as CardAttribute) {
    case CardAttribute.AttrTapped:
      return params.value === '1'
        ? L`${p(actor)} taps ${cardSeg}.`
        : L`${p(actor)} untaps ${cardSeg}.`;
    case CardAttribute.AttrAttacking:
      return params.value === '1'
        ? L`${p(actor)} declares ${cardSeg} as an attacker.`
        : null;
    case CardAttribute.AttrFaceDown:
      return null;
    case CardAttribute.AttrColor:
      return null;
    case CardAttribute.AttrPT: {
      if (!params.value) {
        return L`${p(actor)} removes the PT of ${cardSeg}.`;
      }
      const oldPT = params.previousPT;
      if (!oldPT) {
        return L`${p(actor)} changes the PT of ${cardSeg} from nothing to ${n(params.value)}.`;
      }
      return L`${p(actor)} changes the PT of ${cardSeg} from ${n(oldPT)} to ${n(params.value)}.`;
    }
    case CardAttribute.AttrAnnotation:
      return params.value
        ? L`${p(actor)} sets annotation of ${cardSeg} to "${params.value}".`
        : L`${p(actor)} sets annotation of ${cardSeg} to "".`;
    case CardAttribute.AttrDoesntUntap:
      return params.value === '1'
        ? L`${p(actor)} sets ${cardSeg} to not untap normally.`
        : L`${p(actor)} sets ${cardSeg} to untap normally.`;
    case CardAttribute.AttrDamage: {
      const damage = Number.parseInt(params.value, 10);
      return damage > 0
        ? L`${cardSeg} now has ${n(damage)} damage.`
        : L`Damage on ${cardSeg} is cleared.`;
    }
    default:
      return null;
  }

}

function renderCardAttrChangedBulk(params: LogParamsByKind['cardAttrChangedBulk']): LegacyLogText {
  return params.tapped
    ? L`${p(playerName(params.actor))} taps their permanents.`
    : L`${p(playerName(params.actor))} untaps their permanents.`;
}

function renderCardCounterChanged(params: LogParamsByKind['cardCounterChanged']): LegacyLogText | null {

  const actor = playerName(params.actor);
  const cardSeg = c(params.cardName);
  const delta = params.value - params.previousValue;
  if (delta > 0) {
    return L`${p(actor)} places ${n(delta)} counter(s) on ${cardSeg} (now ${n(params.value)}).`;
  }
  if (delta < 0) {
    return L`${p(actor)} removes ${n(-delta)} counter(s) from ${cardSeg} (now ${n(params.value)}).`;
  }
  return L`${p(actor)} sets counters on ${cardSeg} to ${n(params.value)}.`;

}

function renderCounterSet(params: LogParamsByKind['counterSet']): LegacyLogText | null {

  const actor = playerName(params.actor);
  const displayName = displayCounterName(params.counterName);
  const delta = params.value - params.previousValue;
  const sign = delta > 0 ? '+' : '';
  return L`${p(actor)} sets counter ${displayName} to ${n(params.value)} (${n(`${sign}${delta}`)}).`;

}

function renderCardsDrawn(params: LogParamsByKind['cardsDrawn']): LegacyLogText | null {

  const actor = playerName(params.actor);
  return params.count === 1
    ? L`${p(actor)} draws ${n(1)} card.`
    : L`${p(actor)} draws ${n(params.count)} cards.`;

}

function renderMulligan(params: LogParamsByKind['mulligan']): LegacyLogText | null {

  const actor = playerName(params.actor);
  if (params.number === 0) {
    return L`${p(actor)} shuffles their deck and draws a new hand.`;
  }
  return params.number === 1
    ? L`${p(actor)} shuffles their deck and draws a new hand of ${n(1)} card.`
    : L`${p(actor)} shuffles their deck and draws a new hand of ${n(params.number)} cards.`;

}

function renderCardUndoneDraw(params: LogParamsByKind['cardUndoneDraw']): LegacyLogText | null {

  const actor = playerName(params.actor);
  if (params.cardName) {
    return L`${p(actor)} undoes their last draw (${c(params.cardName)}).`;
  }
  return L`${p(actor)} undoes their last draw.`;

}

function renderUndoDrawFailed(params: LogParamsByKind['undoDrawFailed']): LegacyLogText | null {

  return L`${p(playerName(params.actor))} failed to undo their last draw.`;

}

function renderCommanderDamageLethal(params: LogParamsByKind['commanderDamageLethal']): LegacyLogText | null {

  return L`${p(playerName(params.actor))} has taken 21 or more damage from a single commander.`;

}

function renderLifeLethal(params: LogParamsByKind['lifeLethal']): LegacyLogText | null {

  return L`${p(playerName(params.actor))} is at 0 or less life.`;

}

function renderPoisonLethal(params: LogParamsByKind['poisonLethal']): LegacyLogText | null {

  return L`${p(playerName(params.actor))} has 10 or more poison counters.`;

}

function renderHandSizeExceeded(params: LogParamsByKind['handSizeExceeded']): LegacyLogText | null {

  if (params.limit == null) {
    return L`${p(playerName(params.actor))} ends the turn with ${n(params.count)} cards in hand and must discard down.`;
  }
  return L`${p(playerName(params.actor))} ends the turn with ${n(params.count)} cards in hand and must discard down to ${n(params.limit)}.`;

}

function renderHandSizeKept(params: LogParamsByKind['handSizeKept']): LegacyLogText | null {

  if (params.limit == null) {
    return L`${p(playerName(params.actor))} keeps ${n(params.count)} cards in hand.`;
  }
  return L`${p(playerName(params.actor))} keeps ${n(params.count)} cards in hand (limit ${n(params.limit)}).`;

}

function renderGameEndEffect(params: LogParamsByKind['gameEndEffect']): LegacyLogText | null {
  return params.outcome === 'wins'
    ? L`${p(playerName(params.actor))} wins the game (from ${c(params.cardName)}).`
    : L`${p(playerName(params.actor))} loses the game (from ${c(params.cardName)}).`;
}

function renderCommanderZoneChange(params: LogParamsByKind['commanderZoneChange']): LegacyLogText | null {
  const actor = p(playerName(params.actor));
  const zone = zoneLabelReveal(params.zoneName, true);
  return L`${actor} may return their commander ${c(params.cardName)} from ${zone} to the command zone.`;
}

function renderCommanderPairing(params: LogParamsByKind['commanderPairing']): LegacyLogText | null {
  const actor = p(playerName(params.actor));
  return params.paired
    ? L`${actor} added ${c(params.cardName)} as a second commander; the two may be a pair: ${params.reason}`
    : L`${actor} added ${c(params.cardName)} as a second commander, but the two may not be a pair: ${params.reason}`;
}

function renderCardResolved(params: LogParamsByKind['cardResolved']): LegacyLogText | null {

  return L`${p(playerName(params.actor))} resolved ${c(params.cardName)}.`;

}

function renderTriggerOffered(params: LogParamsByKind['triggerOffered']): LegacyLogText | null {
  return L`${p(playerName(params.actor))}'s ${c(params.cardName)} triggers. Resolve it to run, or move it off the stack to decline.`;
}

function renderAbilityActivated(params: LogParamsByKind['abilityActivated']): LegacyLogText | null {
  return L`${p(playerName(params.actor))} activates an ability of ${c(params.cardName)}.`;
}

function renderCardPartiallyResolved(params: LogParamsByKind['cardPartiallyResolved']): LegacyLogText | null {
  return L`${p(playerName(params.actor))} partially resolved ${c(params.cardName)} (${params.reason}).`;
}

function renderResolveRefused(params: LogParamsByKind['resolveRefused']): LegacyLogText | null {

  if (isMoveNoticeReason(params.reason)) {
    return params.cardName ? L`${c(params.cardName)}: ${params.reason}` : L`Card move: ${params.reason}`;
  }
  return L`${c(params.cardName)} wasn't resolved: ${params.reason}`;

}

function renderResolveUndone(params: LogParamsByKind['resolveUndone']): LegacyLogText | null {
  return L`${p(playerName(params.actor))} undid the resolution of ${c(params.cardName)}.`;
}

function renderLethalDamage(params: LogParamsByKind['lethalDamage']): LegacyLogText | null {
  return L`${c(params.cardName)} has lethal damage.`;
}

function renderLoyaltyZero(params: LogParamsByKind['loyaltyZero']): LegacyLogText | null {
  return L`${c(params.cardName)} has no loyalty left.`;
}

function renderSagaSacrifice(params: LogParamsByKind['sagaSacrifice']): LegacyLogText | null {
  return L`${c(params.cardName)} has all ${n(params.chapters)} chapters done; sacrifice it.`;
}

function renderSbaLegendRule(params: LogParamsByKind['sbaLegendRule']): LegacyLogText | null {
  const actor = p(playerName(params.actor));
  if (!params.cardName) {
    return L`${n(params.count)} more legend-rule cases were left out (${actor}).`;
  }
  return L`Legend rule: ${actor} controls ${n(params.count)} legendary permanents named ${c(params.cardName)}: ${params.reason}`;
}

function renderSbaZeroToughness(params: LogParamsByKind['sbaZeroToughness']): LegacyLogText | null {
  const actor = p(playerName(params.actor));
  if (!params.cardName) {
    return L`${n(params.count)} more creatures have toughness 0 or less (${actor}).`;
  }
  return L`${actor}'s ${c(params.cardName)} has toughness ${n(params.count)}: ${params.reason}`;
}

function renderSbaUnattachedAura(params: LogParamsByKind['sbaUnattachedAura']): LegacyLogText | null {
  const actor = p(playerName(params.actor));
  if (!params.cardName) {
    return L`${n(params.count)} more Auras are attached to nothing (${actor}).`;
  }
  return L`${actor}'s ${c(params.cardName)} is an Aura attached to nothing: ${params.reason}`;
}

function renderZoneAllCapped(params: LogParamsByKind['zoneAllCapped']): LegacyLogText | null {
  return L`${c(params.cardName)} moved only the first 100 cards; ${n(params.count)} more were left where they are. Move them by hand.`;
}

function renderGraveyardCardMoved(params: LogParamsByKind['graveyardCardMoved']): LegacyLogText | null {
  const player = params.reason || playerName(params.actor);
  const zone = zoneLabelReveal(params.zoneName, true);
  return L`${c(params.cardName)} left ${p(player)}'s graveyard for ${zone}.`;
}

function renderGraveyardRedirected(params: LogParamsByKind['graveyardRedirected']): LegacyLogText | null {
  const zone = zoneLabelReveal(params.zoneName, false).replace(/^the /, '');
  return params.count === 1
    ? L`${c(params.cardName)} sent 1 card to ${zone} instead of the graveyard: ${params.reason}`
    : L`${c(params.cardName)} sent ${n(params.count)} cards to ${zone} instead of the graveyard: ${params.reason}`;
}

function renderRegenerated(params: LogParamsByKind['regenerated']): LegacyLogText | null {
  return L`${c(params.cardName)} used a regeneration shield: ${n(params.count)} damage removed.`;
}

function renderDamagePrevented(params: LogParamsByKind['damagePrevented']): LegacyLogText | null {
  return params.cardName
    ? L`${n(params.count)} damage to ${c(params.cardName)} was prevented by ${params.reason}.`
    : L`${n(params.count)} damage was prevented by ${params.reason}.`;
}

function renderAltCastExiled(params: LogParamsByKind['altCastExiled']): LegacyLogText | null {
  if (params.reason === 'flashback') {
    return L`${c(params.cardName)} was exiled after its flashback cast.`;
  }
  if (params.reason === 'unearth') {
    return L`${c(params.cardName)} was exiled at the beginning of the end step (unearth).`;
  }
  if (params.reason) {
    return L`${c(params.cardName)} was exiled by its alternative cast (${params.reason}).`;
  }
  return L`${c(params.cardName)} was exiled by its alternative cast.`;
}

function renderSpellLeftStack(params: LogParamsByKind['spellLeftStack']): LegacyLogText | null {
  if (!params.zoneName) {
    return L`${c(params.cardName)} left the stack without resolving.`;
  }
  return L`${c(params.cardName)} left the stack for ${zoneLabelReveal(params.zoneName, true)} without resolving.`;
}

function renderCastRestricted(params: LogParamsByKind['castRestricted']): LegacyLogText | null {
  return L`${p(playerName(params.actor))} cast ${c(params.cardName)} despite a cast restriction: ${params.reason}. It stays on the stack.`;
}

function renderLibraryLooked(params: LogParamsByKind['libraryLooked']): LegacyLogText | null {
  const actor = p(playerName(params.actor));
  const count = n(params.count);
  if (params.cardName) {
    return params.reason
      ? L`${actor} looked at ${count} card(s) from the top of their library with ${c(params.cardName)} — ${params.reason}`
      : L`${actor} looked at ${count} card(s) from the top of their library with ${c(params.cardName)}.`;
  }
  return params.reason
    ? L`${actor} looked at ${count} card(s) from the top of their library — ${params.reason}`
    : L`${actor} looked at ${count} card(s) from the top of their library.`;
}

function renderAuraAttached(params: LogParamsByKind['auraAttached']): LegacyLogText | null {
  const target = params.targetCardName ? c(params.targetCardName) : c(undefined);
  return L`${p(playerName(params.actor))} attaches ${c(params.cardName)} to ${target}.`;
}

function renderPhaseStop(params: LogParamsByKind['phaseStop']): LegacyLogText | null {
  return L`${p(playerName(params.actor))} has a stop set for the ${phaseName(params.phase)}.`;
}

function renderOfferGroupStopped(params: LogParamsByKind['offerGroupStopped']): LegacyLogText | null {
  const card = c(params.cardName);
  return params.reason
    ? L`${card}: ${n(params.count)} resolved, ${n(params.remaining)} still grouped (${params.reason})`
    : L`${card}: ${n(params.count)} resolved, ${n(params.remaining)} still grouped.`;
}

function renderOffersMerged(params: LogParamsByKind['offersMerged']): LegacyLogText | null {
  const card = c(params.cardName);
  return params.merged === 1
    ? L`Merged ${n(params.merged)} offer of ${card} (${n(params.remaining)} total).`
    : L`Merged ${n(params.merged)} offers of ${card} (${n(params.remaining)} total).`;
}

function renderShortcutDone(params: LogParamsByKind['shortcutDone']): LegacyLogText | null {
  const card = c(params.cardName);
  if (params.count === 1) {
    return params.reason
      ? L`Shortcut: ${card} ran once: ${params.reason} (one undo takes the whole run back)`
      : L`Shortcut: ${card} ran once (one undo takes the whole run back).`;
  }
  return params.reason
    ? L`Shortcut: ${card} ran ${n(params.count)} times: ${params.reason} (one undo takes the whole run back)`
    : L`Shortcut: ${card} ran ${n(params.count)} times (one undo takes the whole run back).`;
}

function renderShortcutRefused(params: LogParamsByKind['shortcutRefused']): LegacyLogText | null {
  return params.reason ? L`Shortcut refused: ${params.reason}` : L`Shortcut refused.`;
}

function renderUndoResolveFailed(params: LogParamsByKind['undoResolveFailed']): LegacyLogText | null {
  if (params.cardName) {
    return L`Couldn't undo ${c(params.cardName)}: ${params.reason}`;
  }
  return L`Couldn't undo last resolve: ${params.reason}`;
}

function renderTriggerFloodCapped(params: LogParamsByKind['triggerFloodCapped']): LegacyLogText | null {
  return L`${n(params.count)} more triggers were not offered; resolve them by hand.`;
}

function renderEotBuffsCleared(params: LogParamsByKind['eotBuffsCleared']): LegacyLogText | null {
  return L`${n(params.count)} until-end-of-turn effects wore off.`;
}

function renderEffectStaticsEnded(params: LogParamsByKind['effectStaticsEnded']): LegacyLogText | null {
  return params.count === 1
    ? L`A static ability ended with the turn.`
    : L`${n(params.count)} static abilities ended with the turn.`;
}

function renderLandPlayLimit(params: LogParamsByKind['landPlayLimit']): LegacyLogText | null {
  const actor = p(playerName(params.actor));
  return L`${actor} has played ${n(params.count)} lands this turn (${c(params.cardName)}); the land stays where they put it.`;
}

function renderControlChanged(params: LogParamsByKind['controlChanged']): LegacyLogText | null {
  if (params.reason === 'returned') {
    return L`${c(params.cardName)} returned to ${p(playerName(params.controller))}.`;
  }
  if (params.reason === 'undone') {
    return L`Control of ${c(params.cardName)} went back to ${p(playerName(params.controller))} (undo).`;
  }
  return L`${p(playerName(params.controller))} gained control of ${c(params.cardName)}.`;
}

function renderSpellCountered(params: LogParamsByKind['spellCountered']): LegacyLogText | null {
  if (params.zoneName) {
    return L`${c(params.cardName)} was countered and put into ${params.zoneName}.`;
  }
  return L`${c(params.cardName)} was countered.`;
}

function renderEnteredTapped(params: LogParamsByKind['enteredTapped']): LegacyLogText | null {
  return L`${c(params.cardName)} entered tapped.`;
}

function phasedMore(count: number): string {
  return count > 0 ? ` (with ${count} more)` : '';
}

function renderPhasedOut(params: LogParamsByKind['phasedOut']): LegacyLogText | null {
  return L`${c(params.cardName)} phased out${phasedMore(params.count)}.`;
}

function renderPhasedIn(params: LogParamsByKind['phasedIn']): LegacyLogText | null {
  return L`${c(params.cardName)} phased in${phasedMore(params.count)}.`;
}

function renderEnteredAttacking(params: LogParamsByKind['enteredAttacking']): LegacyLogText | null {
  return L`${c(params.cardName)} enters attacking ${params.defender}.`;
}

function renderManaAdded(params: LogParamsByKind['manaAdded']): LegacyLogText | null {
  return L`${p(playerName(params.actor))} tapped ${c(params.cardName)} for mana: ${params.reason}`;
}

function renderAltCostPaid(params: LogParamsByKind['altCostPaid']): LegacyLogText | null {
  const cost = params.cost ? ` (${params.cost})` : '';
  return L`${p(playerName(params.actor))} cast ${c(params.cardName)} for its alternative cost${cost}.`;
}

/** COST_PAID's reason lists what was spent; advisory issues follow the first ';'. */
function splitCostReason(reason: string): { spent: string; advisory: string } {
  const separator = reason.indexOf(';');
  if (separator < 0) {
    return { spent: reason.trim(), advisory: '' };
  }
  return { spent: reason.slice(0, separator).trim(), advisory: reason.slice(separator + 1).trim() };
}

function renderCostPaid(params: LogParamsByKind['costPaid']): LegacyLogText | null {
  const actor = p(playerName(params.actor));
  const card = c(params.cardName);
  const mana = n(params.count);
  const { spent, advisory } = splitCostReason(params.reason);
  if (advisory) {
    return L`${actor} paid ${mana} mana for ${card}: ${spent} (advisory: ${advisory})`;
  }
  if (spent) {
    return L`${actor} paid ${mana} mana for ${card}: ${spent}`;
  }
  return L`${actor} paid ${mana} mana for ${card}.`;
}

function renderCycled(params: LogParamsByKind['cycled']): LegacyLogText | null {
  const drew = params.count > 0
    ? ` and drew ${params.count === 1 ? 'a card' : `${params.count} cards`}`
    : '';
  return L`${p(playerName(params.actor))} cycled ${c(params.cardName)}${drew}.`;
}

function renderManaRefused(params: LogParamsByKind['manaRefused']): LegacyLogText | null {
  return L`${c(params.cardName)} wasn't tapped for mana: ${params.reason}`;
}

function renderManaUndone(params: LogParamsByKind['manaUndone']): LegacyLogText | null {
  return L`${p(playerName(params.actor))} undid tapping ${c(params.cardName)} for mana.`;
}

function renderUndoManaFailed(params: LogParamsByKind['undoManaFailed']): LegacyLogText | null {
  if (params.cardName) {
    return L`Couldn't undo mana from ${c(params.cardName)}: ${params.reason}`;
  }
  return L`Couldn't undo last mana: ${params.reason}`;
}

function renderCombatRefused(params: LogParamsByKind['combatRefused']): LegacyLogText | null {
  if (params.cardName) {
    return L`Combat: ${c(params.cardName)} can't do that: ${params.reason}`;
  }
  return L`Combat command refused: ${params.reason}`;
}

function renderLibrarySearched(params: LogParamsByKind['librarySearched']): LegacyLogText | null {
  if (params.reason) {
    return L`${params.reason}`;
  }
  return params.found
    ? L`${p(playerName(params.actor))} searched their library and found a card.`
    : L`${p(playerName(params.actor))} searched their library and found nothing.`;
}

function renderCombatDamageDealt(params: LogParamsByKind['combatDamageDealt']): LegacyLogText | null {
  if (params.step === 1) {
    return L`${p(playerName(params.actor))} dealt first-strike combat damage: ${params.reason}`;
  }
  return L`${p(playerName(params.actor))} dealt combat damage: ${params.reason}`;
}

function renderCombatDamageUndone(params: LogParamsByKind['combatDamageUndone']): LegacyLogText | null {
  return L`${p(playerName(params.actor))} undid the last combat damage.`;
}

function renderMonarchDraw(params: LogParamsByKind['monarchDraw']): LegacyLogText | null {

  return L`${p(playerName(params.actor))} draws a card for being the monarch.`;

}

function renderEmptyLibraryDraw(params: LogParamsByKind['emptyLibraryDraw']): LegacyLogText | null {

  return L`${p(playerName(params.actor))} attempted to draw from an empty library and loses the game.`;

}

function renderBecameMonarch(params: LogParamsByKind['becameMonarch']): LegacyLogText | null {

  return L`${p(playerName(params.actor))} becomes the monarch.`;

}

function renderTookInitiative(params: LogParamsByKind['tookInitiative']): LegacyLogText | null {

  return L`${p(playerName(params.actor))} takes the initiative.`;

}

function renderGainedCitysBlessing(params: LogParamsByKind['gainedCitysBlessing']): LegacyLogText | null {

  return L`${p(playerName(params.actor))} gets the city's blessing.`;

}

function renderZoneShuffled(params: LogParamsByKind['zoneShuffled']): LegacyLogText | null {

  return L`${p(playerName(params.actor))} shuffles their library.`;

}

function renderCardPeeked(params: LogParamsByKind['cardPeeked']): LegacyLogText | null {

  const actor = playerName(params.actor);
  if (params.cardName) {
    return L`${p(actor)} peeks at face down card #${n(params.cardId)}: ${c(params.cardName)}.`;
  }
  return L`${p(actor)} peeks at face down card #${n(params.cardId)}.`;

}

function renderCardsRevealed(params: LogParamsByKind['cardsRevealed']): LegacyLogText | null {

  const actor = playerName(params.actor);
  const zone = zoneLabelReveal(params.zoneName, true);
  const isLend = params.lend;
  const hasTarget = params.target !== null;
  const targetName = hasTarget ? playerName(params.target!) : null;

  if (params.mode === 'zone') {
    if (isLend) {
      if (!targetName) {
        return L`${p(actor)} reveals ${zone}.`;
      }
      return L`${p(actor)} lends ${zone} to ${p(targetName)}.`;
    }
    if (targetName) {
      return L`${p(actor)} reveals ${zone} to ${p(targetName)}.`;
    }
    return L`${p(actor)} reveals ${zone}.`;
  }

  if (params.mode === 'top') {
    const count = params.count;
    if (count <= 0) {
      return null;
    }
    if (targetName) {
      return count === 1
        ? L`${p(actor)} reveals ${n(1)} card from ${zone} to ${p(targetName)}.`
        : L`${p(actor)} reveals ${n(count)} cards from ${zone} to ${p(targetName)}.`;
    }
    return count === 1
      ? L`${p(actor)} reveals ${n(1)} card from ${zone}.`
      : L`${p(actor)} reveals ${n(count)} cards from ${zone}.`;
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
    const fromLabel = params.zoneName === ZoneName.TABLE ? 'play' : zoneLabelReveal(params.zoneName, false);
    if (targetName) {
      return L`${p(actor)} reveals ${n(count)} card(s) from ${fromLabel} to ${p(targetName)}.`;
    }
    return L`${p(actor)} reveals ${n(count)} card(s) from ${fromLabel}.`;
  }

  params.mode satisfies never;
  return null;

}

function renderZoneDumped(params: LogParamsByKind['zoneDumped']): LegacyLogText | null {

  const actor = playerName(params.actor);
  const isOwner = params.owner.id === params.actor.id;
  const zoneLabel = zoneLabelReveal(params.zoneName, isOwner);
  if (params.count < 0) {
    if (isOwner) {
      return L`${p(actor)} is looking at ${zoneLabel}.`;
    }
    const ownerName = playerName(params.owner);
    return L`${p(actor)} is looking at ${p(ownerName)}'s ${zoneLabel.replace(/^the /, '')}.`;
  }
  const countSeg = n(params.count);
  const noun = params.count === 1 ? 'card' : 'cards';
  if (isOwner) {
    return L`${p(actor)} is looking at the top ${countSeg} ${noun} of ${zoneLabel}.`;
  }
  const ownerName = playerName(params.owner);
  return L`${p(actor)} is looking at the top ${countSeg} ${noun} of ${p(ownerName)}'s ${zoneLabel.replace(/^the /, '')}.`;

}

function renderZonePropertiesChanged(params: LogParamsByKind['zonePropertiesChanged']): LegacyLogText | null {

  const actor = playerName(params.actor);
  const zone = zoneLabelReveal(params.zoneName, true);
  if (params.reveal) {
    return L`${p(actor)} is now keeping the top card of ${zone} revealed.`;
  }
  if (params.look) {
    return L`${p(actor)} can now look at top card of ${zone} at any time.`;
  }
  return L`${p(actor)} is not revealing the top card of ${zone} any longer.`;

}

function renderActivePhaseSet(params: LogParamsByKind['activePhaseSet']): LegacyLogText | null {

  return L`It is now the ${phaseName(params.phase)}.`;

}

function renderActivePlayerSet(params: LogParamsByKind['activePlayerSet']): LegacyLogText | null {

  return L`${p(playerName(params.actor))}'s turn.`;

}

function renderTurnReversed(params: LogParamsByKind['turnReversed']): LegacyLogText | null {

  const actor = playerName(params.actor);
  return params.reversed
    ? L`${p(actor)} reversed turn order, now it's reversed.`
    : L`${p(actor)} reversed turn order, now it's normal.`;

}

function renderDieRolled(params: LogParamsByKind['dieRolled']): LegacyLogText | null {

  const actor = playerName(params.actor);
  const rolls = params.rolls;
  if (rolls.length === 0) {
    return L`${p(actor)} rolls a ${n(params.sides)}-sided die.`;
  }
  if (rolls.length === 1) {
    const roll = rolls[0];
    if (params.sides === 2) {
      const face = roll === 1 ? 'Heads (1)' : 'Tails (2)';
      return L`${p(actor)} flipped a coin. It landed as ${n(face)}.`;
    }
    return L`${p(actor)} rolls a ${n(roll)} with a ${n(params.sides)}-sided die.`;
  }
  if (params.sides === 2) {
    const heads = rolls.filter((r) => r === 1).length;
    const tails = rolls.filter((r) => r === 2).length;
    return L`${p(actor)} flips ${n(rolls.length)} coins. There are ${n(heads)} heads and ${n(tails)} tails.`;
  }
  return L`${p(actor)} rolls a ${n(params.sides)}-sided dice ${n(rolls.length)} times: ${n(rolls.join(', '))}.`;

}

function renderPlayerJoined(params: LogParamsByKind['playerJoined']): LegacyLogText | null {

  return L`${p(playerName(params.actor))} has joined the game.`;

}

function renderLeaveMessage(params: LogParamsByKind['playerLeft']): LegacyLogText | null {

  const reasonText = LEAVE_REASON_MESSAGES[params.reason] ?? LEAVE_REASON_MESSAGES[1];
  return L`${p(playerName(params.actor))} has left the game (${reasonText}).`;

}

function renderArrowCreated(params: LogParamsByKind['arrowCreated']): LegacyLogText | null {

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
      return L`${p(actor)} points from their ${sourceCardSeg} to themselves.`;
    }
    if (actorIsSource) {
      return L`${p(actor)} points from their ${sourceCardSeg} to ${p(targetPlayerName)}.`;
    }
    if (actorIsTarget) {
      return L`${p(actor)} points from ${p(sourcePlayerName)}'s ${sourceCardSeg} to themselves.`;
    }
    return L`${p(actor)} points from ${p(sourcePlayerName)}'s ${sourceCardSeg} to ${p(targetPlayerName)}.`;
  }

  const targetCardSeg = c(
    params.targetCardName,
  );
  if (actorIsSource && actorIsTarget) {
    return L`${p(actor)} points from their ${sourceCardSeg} to their ${targetCardSeg}.`;
  }
  if (actorIsSource) {
    return L`${p(actor)} points from their ${sourceCardSeg} to ${p(targetPlayerName)}'s ${targetCardSeg}.`;
  }
  if (actorIsTarget) {
    return L`${p(actor)} points from ${p(sourcePlayerName)}'s ${sourceCardSeg} to their own ${targetCardSeg}.`;
  }
  return L`${p(actor)} points from ${p(sourcePlayerName)}'s ${sourceCardSeg} to ${p(targetPlayerName)}'s ${targetCardSeg}.`;

}

export function renderLegacyLog(entry: LogDescriptor): LegacyLogText {
  switch (entry.kind) {
    case 'cardMoved': return renderCardMoved(entry.params)!;
    case 'cardFlipped': return renderCardFlipped(entry.params)!;
    case 'cardDestroyed': return renderCardDestroyed(entry.params)!;
    case 'cardAttached': return renderCardAttached(entry.params)!;
    case 'tokenCreated': return renderTokenCreated(entry.params)!;
    case 'cardAttrChanged': return renderCardAttrChanged(entry.params)!;
    case 'cardAttrChangedBulk': return renderCardAttrChangedBulk(entry.params)!;
    case 'cardCounterChanged': return renderCardCounterChanged(entry.params)!;
    case 'counterSet': return renderCounterSet(entry.params)!;
    case 'cardsDrawn': return renderCardsDrawn(entry.params)!;
    case 'mulligan': return renderMulligan(entry.params)!;
    case 'cardUndoneDraw': return renderCardUndoneDraw(entry.params)!;
    case 'undoDrawFailed': return renderUndoDrawFailed(entry.params)!;
    case 'commanderDamageLethal': return renderCommanderDamageLethal(entry.params)!;
    case 'lifeLethal': return renderLifeLethal(entry.params)!;
    case 'poisonLethal': return renderPoisonLethal(entry.params)!;
    case 'handSizeExceeded': return renderHandSizeExceeded(entry.params)!;
    case 'handSizeKept': return renderHandSizeKept(entry.params)!;
    case 'gameEndEffect': return renderGameEndEffect(entry.params)!;
    case 'commanderZoneChange': return renderCommanderZoneChange(entry.params)!;
    case 'commanderPairing': return renderCommanderPairing(entry.params)!;
    case 'cardResolved': return renderCardResolved(entry.params)!;
    case 'cardPartiallyResolved': return renderCardPartiallyResolved(entry.params)!;
    case 'resolveRefused': return renderResolveRefused(entry.params)!;
    case 'triggerOffered': return renderTriggerOffered(entry.params)!;
    case 'abilityActivated': return renderAbilityActivated(entry.params)!;
    case 'resolveUndone': return renderResolveUndone(entry.params)!;
    case 'lethalDamage': return renderLethalDamage(entry.params)!;
    case 'loyaltyZero': return renderLoyaltyZero(entry.params)!;
    case 'sagaSacrifice': return renderSagaSacrifice(entry.params)!;
    case 'sbaLegendRule': return renderSbaLegendRule(entry.params)!;
    case 'sbaZeroToughness': return renderSbaZeroToughness(entry.params)!;
    case 'sbaUnattachedAura': return renderSbaUnattachedAura(entry.params)!;
    case 'zoneAllCapped': return renderZoneAllCapped(entry.params)!;
    case 'graveyardCardMoved': return renderGraveyardCardMoved(entry.params)!;
    case 'graveyardRedirected': return renderGraveyardRedirected(entry.params)!;
    case 'regenerated': return renderRegenerated(entry.params)!;
    case 'damagePrevented': return renderDamagePrevented(entry.params)!;
    case 'altCastExiled': return renderAltCastExiled(entry.params)!;
    case 'spellLeftStack': return renderSpellLeftStack(entry.params)!;
    case 'castRestricted': return renderCastRestricted(entry.params)!;
    case 'libraryLooked': return renderLibraryLooked(entry.params)!;
    case 'auraAttached': return renderAuraAttached(entry.params)!;
    case 'phaseStop': return renderPhaseStop(entry.params)!;
    case 'offerGroupStopped': return renderOfferGroupStopped(entry.params)!;
    case 'offersMerged': return renderOffersMerged(entry.params)!;
    case 'shortcutDone': return renderShortcutDone(entry.params)!;
    case 'shortcutRefused': return renderShortcutRefused(entry.params)!;
    case 'undoResolveFailed': return renderUndoResolveFailed(entry.params)!;
    case 'monarchDraw': return renderMonarchDraw(entry.params)!;
    case 'triggerFloodCapped': return renderTriggerFloodCapped(entry.params)!;
    case 'eotBuffsCleared': return renderEotBuffsCleared(entry.params)!;
    case 'effectStaticsEnded': return renderEffectStaticsEnded(entry.params)!;
    case 'landPlayLimit': return renderLandPlayLimit(entry.params)!;
    case 'controlChanged': return renderControlChanged(entry.params)!;
    case 'spellCountered': return renderSpellCountered(entry.params)!;
    case 'enteredTapped': return renderEnteredTapped(entry.params)!;
    case 'phasedOut': return renderPhasedOut(entry.params)!;
    case 'phasedIn': return renderPhasedIn(entry.params)!;
    case 'enteredAttacking': return renderEnteredAttacking(entry.params)!;
    case 'manaAdded': return renderManaAdded(entry.params)!;
    case 'cycled': return renderCycled(entry.params)!;
    case 'altCostPaid': return renderAltCostPaid(entry.params)!;
    case 'costPaid': return renderCostPaid(entry.params)!;
    case 'manaRefused': return renderManaRefused(entry.params)!;
    case 'manaUndone': return renderManaUndone(entry.params)!;
    case 'undoManaFailed': return renderUndoManaFailed(entry.params)!;
    case 'combatRefused': return renderCombatRefused(entry.params)!;
    case 'librarySearched': return renderLibrarySearched(entry.params)!;
    case 'combatDamageDealt': return renderCombatDamageDealt(entry.params)!;
    case 'combatDamageUndone': return renderCombatDamageUndone(entry.params)!;
    case 'emptyLibraryDraw': return renderEmptyLibraryDraw(entry.params)!;
    case 'becameMonarch': return renderBecameMonarch(entry.params)!;
    case 'tookInitiative': return renderTookInitiative(entry.params)!;
    case 'gainedCitysBlessing': return renderGainedCitysBlessing(entry.params)!;
    case 'zoneShuffled': return renderZoneShuffled(entry.params)!;
    case 'cardPeeked': return renderCardPeeked(entry.params)!;
    case 'cardsRevealed': return renderCardsRevealed(entry.params)!;
    case 'zoneDumped': return renderZoneDumped(entry.params)!;
    case 'zonePropertiesChanged': return renderZonePropertiesChanged(entry.params)!;
    case 'activePhaseSet': return renderActivePhaseSet(entry.params)!;
    case 'activePlayerSet': return renderActivePlayerSet(entry.params)!;
    case 'turnReversed': return renderTurnReversed(entry.params)!;
    case 'dieRolled': return renderDieRolled(entry.params)!;
    case 'playerJoined': return renderPlayerJoined(entry.params)!;
    case 'playerLeft': return renderLeaveMessage(entry.params)!;
    case 'gameStarted': return L`The game has started.`;
    case 'gameClosed': return L`The game has been closed.`;
    case 'replayStarted': return L`You are watching a replay of game #${String(entry.params.gameId)}.`;
    case 'arrowCreated': return renderArrowCreated(entry.params)!;
    case 'playerConceded': return L`${p(playerName(entry.params.actor))} has conceded the game.`;
    case 'playerUnconceded': return L`${p(playerName(entry.params.actor))} has unconceded the game.`;
    case 'playerReady': return L`${p(playerName(entry.params.actor))} is ready to start the game.`;
    case 'playerUnready': return L`${p(playerName(entry.params.actor))} is not ready to start the game any more.`;
    case 'sideboardLocked': return L`${p(playerName(entry.params.actor))} has locked their sideboard.`;
    case 'sideboardUnlocked': return L`${p(playerName(entry.params.actor))} has unlocked their sideboard.`;
    case 'deckLoaded': return L`${p(playerName(entry.params.actor))} has loaded a deck (${entry.params.hash}).`;
  }
}
