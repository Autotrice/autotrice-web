import i18next from 'i18next';
import ICU from 'i18next-icu';
import { CardAttribute } from '@autotrice/sockatrice/generated';
import type { LogDescriptor } from '@autotrice/data';
import logText from '../../../../datatrice/src/common/gameLog/formatLogDescriptor.i18n.json';
import costText from '../../../../datatrice/src/common/gameLog/costWords.i18n.json';
import phaseText from '../../../../datatrice/src/common/gameLog/phaseLabels.i18n.json';
import { phaseLabel } from '@app/utils';
import { formatLogDescriptor } from './formatLogDescriptor';
import { logCaseDescriptors } from '../../../../datatrice/src/common/gameLog/logCases.fixture';
import snapshot from '../../../../datatrice/src/common/gameLog/logCases.snapshot.json';
import { translatedLog, p, n } from '@autotrice/data';

const actor = { id: 1, name: 'Alice' };
const other = { id: 2, name: 'Bob' };
const card = { actor, cardName: 'Bolt' };
const cases: [LogDescriptor, string][] = [
  [{ kind: 'cardMoved', params: {
    ...card, sourceOwner: actor, targetOwner: actor, startZone: 'hand', targetZone: 'table',
    position: -1, targetPosition: 0, sourceCount: 2, targetCount: 1, faceDown: false,
  } }, 'Alice puts Bolt into play from their hand.'],
  [{ kind: 'cardFlipped', params: { ...card, faceDown: true } }, 'Alice turns Bolt face-down.'],
  [{ kind: 'cardDestroyed', params: card }, 'Alice destroys Bolt.'],
  [{ kind: 'cardAttached', params: { ...card, detached: false, targetOwner: other, targetCardName: 'Bear' } },
    'Alice attaches Bolt to Bob\'s Bear.'],
  [{ kind: 'tokenCreated', params: { ...card, faceDown: false, pt: '2/2' } }, 'Alice creates token: Bolt (2/2).'],
  [{ kind: 'cardAttrChanged', params: { ...card, attribute: CardAttribute.AttrPT, value: '3/3', previousPT: '2/2' } },
    'Alice changes the PT of Bolt from 2/2 to 3/3.'],
  [{ kind: 'cardAttrChangedBulk', params: { actor, tapped: false } }, 'Alice untaps their permanents.'],
  [{ kind: 'cardCounterChanged', params: { ...card, counterId: 0, value: 1, previousValue: 3 } },
    'Alice removes 2 counter(s) from Bolt (now 1).'],
  [{ kind: 'counterSet', params: { actor, counterId: 0, counterName: 'life', value: 19, previousValue: 20 } },
    'Alice sets counter Life to 19 (-1).'],
  [{ kind: 'cardsDrawn', params: { actor, count: 2 } }, 'Alice draws 2 cards.'],
  [{ kind: 'mulligan', params: { actor, number: 7 } }, 'Alice shuffles their deck and draws a new hand of 7 cards.'],
  [{ kind: 'mulligan', params: { actor, number: 1 } }, 'Alice shuffles their deck and draws a new hand of 1 card.'],
  [{ kind: 'mulligan', params: { actor, number: 0 } }, 'Alice shuffles their deck and draws a new hand.'],
  [{ kind: 'cardUndoneDraw', params: card }, 'Alice undoes their last draw (Bolt).'],
  [{ kind: 'undoDrawFailed', params: { actor } }, 'Alice failed to undo their last draw.'],
  [{ kind: 'cardResolved', params: { actor, cardName: 'Lightning Bolt' } }, 'Alice resolved Lightning Bolt'],
  [{ kind: 'triggerOffered', params: { actor, cardName: 'Soulherder' } },
    'Alice\'s Soulherder triggers. Resolve it to run, or move it off the stack to decline.'],
  [{ kind: 'abilityActivated', params: { actor, cardName: 'Llanowar Elves', reason: '' } },
    'Alice activates an ability of Llanowar Elves.'],
  [{ kind: 'cardPartiallyResolved', params: { actor, cardName: 'Opt', reason: 'finish by hand: Scry' } },
    'Alice partially resolved Opt — finish by hand: Scry'],
  [{ kind: 'resolveRefused', params: { actor, cardName: 'Lightning Bolt', reason: 'No target' } },
    'Lightning Bolt wasn\'t resolved: No target'],
  [{ kind: 'resolveUndone', params: { actor, cardName: 'Lightning Bolt' } },
    'Alice undid the resolution of Lightning Bolt.'],
  [{ kind: 'lethalDamage', params: { actor, cardName: 'Grizzly Bears' } }, 'Grizzly Bears has lethal damage.'],
  [{ kind: 'loyaltyZero', params: { actor, cardName: 'Jace' } }, 'Jace has no loyalty left.'],
  [{ kind: 'cardAttrChanged', params: { actor, cardName: 'Bears', attribute: CardAttribute.AttrDamage, value: '2', previousPT: '' } },
    'Bears now has 2 damage.'],
  [{ kind: 'cardAttrChanged', params: { actor, cardName: 'Bears', attribute: CardAttribute.AttrDamage, value: '0', previousPT: '' } },
    'Damage on Bears is cleared.'],
  [{ kind: 'undoResolveFailed', params: { actor, cardName: 'Lightning Bolt', reason: 'card moved' } },
    'Couldn\'t undo Lightning Bolt: card moved'],
  [{ kind: 'undoResolveFailed', params: { actor, cardName: '', reason: 'nothing to undo' } },
    'Couldn\'t undo last resolve: nothing to undo'],
  [{ kind: 'triggerFloodCapped', params: { actor, count: 3 } }, '3 more triggers were not offered; resolve them by hand.'],
  [{ kind: 'eotBuffsCleared', params: { actor, count: 2 } }, '2 until-end-of-turn effects wore off.'],
  [{ kind: 'gameEndEffect', params: { actor, cardName: 'Bolt', outcome: 'loses' } }, 'Alice loses the game (from Bolt).'],
  [{ kind: 'gameEndEffect', params: { actor, cardName: 'Bolt', outcome: 'wins' } }, 'Alice wins the game (from Bolt).'],
  [{ kind: 'sbaLegendRule', params: { actor, cardName: 'Jace', count: 2, reason: 'put one into the graveyard' } },
    'Legend rule: Alice controls 2 legendary permanents named Jace: put one into the graveyard'],
  [{ kind: 'sbaLegendRule', params: { actor, cardName: '', count: 3, reason: '' } },
    '3 more legend-rule cases were left out (Alice).'],
  [{ kind: 'sbaZeroToughness', params: { actor, cardName: 'Grizzly Bears', count: 0, reason: 'moved to its owner\'s graveyard' } },
    'Alice\'s Grizzly Bears has toughness 0: moved to its owner\'s graveyard'],
  [{ kind: 'sbaZeroToughness', params: { actor, cardName: '', count: 3, reason: '' } },
    '3 more creatures have toughness 0 or less (Alice).'],
  [{ kind: 'sbaUnattachedAura', params: { actor, cardName: 'Rancor', count: 0, reason: 'attach it or sacrifice it' } },
    'Alice\'s Rancor is an Aura attached to nothing: attach it or sacrifice it'],
  [{ kind: 'sbaUnattachedAura', params: { actor, cardName: '', count: 3, reason: '' } },
    '3 more Auras are attached to nothing (Alice).'],
  [{ kind: 'zoneAllCapped', params: { actor, cardName: 'Wrath of God', count: 5 } },
    'Wrath of God moved only the first 100 cards; 5 more were left where they are. Move them by hand.'],
  [{ kind: 'graveyardCardMoved', params: { actor, cardName: 'Bolt', zoneName: 'hand', reason: 'Alice' } },
    'Bolt left Alice\'s graveyard for their hand.'],
  [{ kind: 'graveyardRedirected', params: { actor, cardName: 'Rest in Peace', zoneName: 'rfg', count: 3, reason: 'Bolt, Bear' } },
    'Rest in Peace sent 3 cards to exile instead of the graveyard: Bolt, Bear'],
  [{ kind: 'graveyardRedirected', params: { actor, cardName: 'Rest in Peace', zoneName: 'hand', count: 1, reason: 'Bolt' } },
    'Rest in Peace sent 1 card to hand instead of the graveyard: Bolt'],
  [{ kind: 'regenerated', params: { actor, cardName: 'Bear', count: 3 } },
    'Bear used a regeneration shield: 3 damage removed.'],
  [{ kind: 'damagePrevented', params: { actor, cardName: 'Bear', count: 2, reason: 'Shield of Duty' } },
    '2 damage to Bear was prevented by Shield of Duty.'],
  [{ kind: 'damagePrevented', params: { actor, cardName: '', count: 2, reason: 'Shield of Duty' } },
    '2 damage was prevented by Shield of Duty.'],
  [{ kind: 'altCastExiled', params: { actor, cardName: 'Think Twice', reason: 'flashback' } },
    'Think Twice was exiled after its flashback cast.'],
  [{ kind: 'altCastExiled', params: { actor, cardName: 'Rotting Giant', reason: 'unearth' } },
    'Rotting Giant was exiled at the beginning of the end step (unearth).'],
  [{ kind: 'altCastExiled', params: { actor, cardName: 'Bonecrusher Giant', reason: 'adventure' } },
    'Bonecrusher Giant was exiled by its alternative cast (adventure).'],
  [{ kind: 'spellLeftStack', params: { actor, cardName: 'Bolt', zoneName: 'hand' } },
    'Bolt left the stack for their hand without resolving.'],
  [{ kind: 'controlChanged', params: { actor, cardName: 'Bear', controller: actor, reason: 'gained' } }, 'Alice gained control of Bear.'],
  [{ kind: 'controlChanged', params: { actor, cardName: 'Bear', controller: actor, reason: 'returned' } }, 'Bear returned to Alice.'],
  [{ kind: 'spellCountered', params: { actor, cardName: 'Bolt', zoneName: 'grave' } }, 'Bolt was countered and put into grave.'],
  [{ kind: 'spellCountered', params: { actor, cardName: 'Bolt', zoneName: '' } }, 'Bolt was countered.'],
  [{ kind: 'enteredTapped', params: { actor, cardName: 'Tapland' } }, 'Tapland entered tapped.'],
  [{ kind: 'enteredAttacking', params: { actor, cardName: 'Soldier', defender: 'Bob' } }, 'Soldier enters attacking Bob.'],
  [{ kind: 'manaAdded', params: { actor, cardName: 'Forest', count: 1, reason: 'G' } }, 'Alice tapped Forest for mana: G'],
  [{ kind: 'cycled', params: { actor, cardName: 'Forest', count: 1 } }, 'Alice cycled Forest and drew a card.'],
  [{ kind: 'altCostPaid', params: { actor, cardName: 'Force', cost: 'PayLife<1>' } },
    'Alice cast Force for its alternative cost (Pay 1 life).'],
  [{ kind: 'altCostPaid', params: { actor, cardName: 'Force', cost: '' } }, 'Alice cast Force for its alternative cost.'],
  [{ kind: 'resolveRefused', params: { actor, cardName: 'Bolt', reason: 'cannot pay Sac<1/CARDNAME>' } },
    'Bolt wasn\'t resolved: cannot pay Sac 1 Bolt'],
  [{ kind: 'manaRefused', params: { actor, cardName: 'Forest', reason: 'already tapped' } },
    'Forest wasn\'t tapped for mana: already tapped'],
  [{ kind: 'manaUndone', params: { actor, cardName: 'Forest' } }, 'Alice undid tapping Forest for mana.'],
  [{ kind: 'undoManaFailed', params: { actor, cardName: 'Forest', reason: 'card moved' } },
    'Couldn\'t undo mana from Forest: card moved'],
  [{ kind: 'undoManaFailed', params: { actor, cardName: '', reason: 'nothing to undo' } },
    'Couldn\'t undo last mana: nothing to undo'],
  [{ kind: 'combatRefused', params: { actor, cardName: 'Bears', reason: 'summoning sick' } },
    'Combat: Bears can\'t do that: summoning sick'],
  [{ kind: 'combatRefused', params: { actor, cardName: '', reason: 'no attackers' } },
    'Combat command refused: no attackers'],
  [{ kind: 'combatDamageDealt', params: { actor, step: 1, reason: 'Bob took 2' } },
    'Alice dealt first-strike combat damage: Bob took 2'],
  [{ kind: 'combatDamageDealt', params: { actor, step: 2, reason: 'Bob took 3' } },
    'Alice dealt combat damage: Bob took 3'],
  [{ kind: 'librarySearched', params: { actor, cardName: 'Test Ramp', found: true, reason: '' } },
    'Alice searched their library and found a card.'],
  [{ kind: 'librarySearched', params: { actor, cardName: 'Test Ramp', found: false, reason: '' } },
    'Alice searched their library and found nothing.'],
  [{ kind: 'librarySearched', params: { actor, cardName: 'Test Ramp', found: true, reason: 'Alice finds Forest' } },
    'Alice finds Forest'],
  [{ kind: 'combatDamageUndone', params: { actor } }, 'Alice undid the last combat damage.'],
  [{ kind: 'zoneShuffled', params: { actor } }, 'Alice shuffles their library.'],
  [{ kind: 'cardPeeked', params: { ...card, cardId: 5 } }, 'Alice peeks at face down card #5: Bolt.'],
  [{ kind: 'cardsRevealed', params: { actor, zoneName: 'hand', target: other, mode: 'top', count: 2, lend: false } },
    'Alice reveals 2 cards from their hand to Bob.'],
  [{ kind: 'zoneDumped', params: { actor, owner: other, zoneName: 'deck', count: 1 } },
    'Alice is looking at the top 1 card of Bob\'s library.'],
  [{ kind: 'zonePropertiesChanged', params: { actor, zoneName: 'deck', reveal: true, look: false } },
    'Alice is now keeping the top card of their library revealed.'],
  [{ kind: 'activePhaseSet', params: { phase: 3 } }, 'It is now the first main phase.'],
  [{ kind: 'activePlayerSet', params: { actor } }, 'Alice\'s turn.'],
  [{ kind: 'turnReversed', params: { actor, reversed: true } }, 'Alice reversed turn order, now it\'s reversed.'],
  [{ kind: 'dieRolled', params: { actor, sides: 2, rolls: [1, 2] } }, 'Alice flips 2 coins. There are 1 heads and 1 tails.'],
  [{ kind: 'playerJoined', params: { actor } }, 'Alice has joined the game.'],
  [{ kind: 'playerLeft', params: { actor, reason: 2 } }, 'Alice has left the game (kicked by game host or moderator).'],
  [{ kind: 'gameStarted', params: {} }, 'The game has started.'],
  [{ kind: 'gameClosed', params: {} }, 'The game has been closed.'],
  [{ kind: 'replayStarted', params: { gameId: 7 } }, 'You are watching a replay of game #7.'],
  [{ kind: 'arrowCreated', params: {
    actor, sourceOwner: actor, targetOwner: other, sourceCardName: 'Bolt', targetCardName: 'Bear', playerTarget: false,
  } }, 'Alice points from their Bolt to Bob\'s Bear.'],
  [{ kind: 'playerConceded', params: { actor } }, 'Alice has conceded the game.'],
  [{ kind: 'playerUnconceded', params: { actor } }, 'Alice has unconceded the game.'],
  [{ kind: 'playerReady', params: { actor } }, 'Alice is ready to start the game.'],
  [{ kind: 'playerUnready', params: { actor } }, 'Alice is not ready to start the game any more.'],
  [{ kind: 'sideboardLocked', params: { actor } }, 'Alice has locked their sideboard.'],
  [{ kind: 'sideboardUnlocked', params: { actor } }, 'Alice has unlocked their sideboard.'],
  [{ kind: 'deckLoaded', params: { actor, hash: 'abc123' } }, 'Alice has loaded a deck (abc123).'],
  [{ kind: 'commanderPairing', params: { actor, cardName: 'Kediss', paired: true, reason: 'both are commanders' } },
    'Alice added Kediss as a second commander; the two may be a pair: both are commanders'],
  [{ kind: 'commanderPairing', params: { actor, cardName: 'Kediss', paired: false, reason: 'color identity mismatch' } },
    'Alice added Kediss as a second commander, but the two may not be a pair: color identity mismatch'],
  [{ kind: 'costPaid', params: { actor, cardName: 'Force', count: 2, reason: '2 life; you control no Islands' } },
    'Alice paid 2 mana for Force: 2 life (advisory: you control no Islands)'],
  [{ kind: 'costPaid', params: { actor, cardName: 'Force', count: 2, reason: '2 life' } },
    'Alice paid 2 mana for Force: 2 life'],
  [{ kind: 'costPaid', params: { actor, cardName: 'Force', count: 2, reason: '' } },
    'Alice paid 2 mana for Force.'],
  [{ kind: 'effectStaticsEnded', params: { actor, count: 1 } }, 'A static ability ended with the turn.'],
  [{ kind: 'effectStaticsEnded', params: { actor, count: 3 } }, '3 static abilities ended with the turn.'],
  [{ kind: 'landPlayLimit', params: { actor, cardName: 'Forest', count: 2 } },
    'Alice has played 2 lands this turn (Forest); the land stays where they put it.'],
  [{ kind: 'castRestricted', params: { actor, cardName: 'Bolt', reason: 'Rule of Law: one spell per turn' } },
    'Alice cast Bolt despite a cast restriction: Rule of Law: one spell per turn. It stays on the stack.'],
  [{ kind: 'libraryLooked', params: { actor, cardName: 'Opt', count: 3, reason: 'Scry: 1 to hand, 2 to bottom' } },
    'Alice looked at 3 card(s) from the top of their library with Opt — Scry: 1 to hand, 2 to bottom'],
  [{ kind: 'auraAttached', params: { actor, cardName: 'Rancor', targetCardName: 'Grizzly Bears', targetCardId: 12 } },
    'Alice attaches Rancor to Grizzly Bears.'],
  [{ kind: 'phaseStop', params: { actor, phase: 3 } }, 'Alice has a stop set for the first main phase.'],
  [{ kind: 'offerGroupStopped', params: { actor, cardName: 'Soulherder', count: 2, remaining: 3, reason: 'a refusal' } },
    'Soulherder: 2 resolved, 3 still grouped (a refusal)'],
  [{ kind: 'offersMerged', params: { actor, cardName: 'Watcher', merged: 2, remaining: 3 } },
    'Merged 2 offers of Watcher (3 total).'],
  [{ kind: 'shortcutDone', params: { actor, cardName: 'Top', count: 4, reason: 'hit the limit' } },
    'Shortcut: Top ran 4 times: hit the limit (one undo takes the whole run back)'],
  [{ kind: 'shortcutRefused', params: { actor, reason: 'not your turn' } }, 'Shortcut refused: not your turn'],
  [{ kind: 'cardDestroyed', params: { actor, cardName: '' } }, 'Alice destroys a card.'],
  [{ kind: 'cardMoved', params: {
    ...card, cardName: '', sourceOwner: actor, targetOwner: actor, startZone: 'deck', targetZone: 'hand',
    position: 0, targetPosition: -1, sourceCount: 3, targetCount: 1, faceDown: false,
  } }, 'Alice moves the top card of their library to their hand.'],
];

async function translator() {
  const instance = i18next.createInstance().use(ICU);
  await instance.init({
    lng: 'en', resources: { en: { translation: { ...logText, ...phaseText, ...costText } } }, interpolation: { escapeValue: false },
  });
  return instance;
}

describe('translated game-log descriptors', () => {
  it.each(cases)('preserves the English text and span text for %j', async (descriptor, expected) => {
    const instance = await translator();
    const result = formatLogDescriptor(descriptor, instance.t);
    expect(result.text).toBe(expected);
    expect(result.segments.map(segment => segment.text).join('')).toBe(expected);
  });

  it('highlights the card name in a merge line and uses the singular wording for one merged offer', async () => {
    const instance = await translator();
    const plural = formatLogDescriptor(
      { kind: 'offersMerged', params: { actor, cardName: 'Watcher', merged: 2, remaining: 3 } }, instance.t);
    expect(plural.text).toBe('Merged 2 offers of Watcher (3 total).');
    expect(plural.segments.find((segment) => segment.kind === 'card')).toEqual({ kind: 'card', text: 'Watcher' });

    const one = formatLogDescriptor(
      { kind: 'offersMerged', params: { actor, cardName: 'Watcher', merged: 1, remaining: 3 } }, instance.t);
    expect(one.text).toBe('Merged 1 offer of Watcher (3 total).');
  });

  it('words the hand size lines without a number when the server sent no limit', async () => {
    const instance = await translator();
    expect(formatLogDescriptor({ kind: 'handSizeExceeded', params: { actor, count: 9 } }, instance.t).text)
      .toBe('Alice ends the turn with 9 cards in hand and must discard down.');
    expect(formatLogDescriptor({ kind: 'handSizeKept', params: { actor, count: 9 } }, instance.t).text)
      .toBe('Alice keeps 9 cards in hand.');
    expect(formatLogDescriptor({ kind: 'handSizeExceeded', params: { actor, count: 2, limit: 0 } }, instance.t).text)
      .toBe('Alice ends the turn with 2 cards in hand and must discard down to 0.');
  });

  it('highlights the mulligan actor and renders the count as a number segment', async () => {
    const instance = await translator();
    const result = formatLogDescriptor({ kind: 'mulligan', params: { actor, number: 7 } }, instance.t);
    expect(result.segments.find((segment) => segment.kind === 'player')).toEqual({ kind: 'player', text: 'Alice' });
    expect(result.segments.find((segment) => segment.kind === 'number')).toEqual({ kind: 'number', text: '7' });
  });

  it('shares every phase name with the phase track and translates unknown phases', async () => {
    const instance = await translator();
    for (let phase = 0; phase < 11; phase++) {
      expect(formatLogDescriptor({ kind: 'activePhaseSet', params: { phase } }, instance.t).text)
        .toBe(`It is now the ${phaseLabel(instance.t, phase, 'log')}.`);
    }
    expect(formatLogDescriptor({ kind: 'activePhaseSet', params: { phase: 99 } }, instance.t).text).toBe('It is now the phase 99.');
  });

  it('supports reordered/repeated placeholders and treats markup and token-like user names literally', async () => {
    const instance = await translator();
    instance.addResource('en', 'translation', 'sentence', '{value}: {actor}, {actor}.');
    const name = '<b>Alice</b>\uE0000\uE001';
    const result = translatedLog(instance.t, 'sentence', { actor: p(name), value: n(19) });
    expect(result.text).toBe(`19: ${name}, ${name}.`);
    expect(result.segments.filter(segment => segment.kind === 'player')).toEqual([p(name), p(name)]);
    expect(result.segments[0]).toEqual(n(19));
  });

  it('localizes counter and fallback labels while keeping real card names hoverable', async () => {
    const instance = await translator();
    instance.addResourceBundle('fr', 'translation', { GameLog: {
      player: { number: 'Joueur {id}' }, cardDestroyed: { message: '{actor} détruit {card}.' },
    } });
    await instance.changeLanguage('fr');
    const result = formatLogDescriptor({ kind: 'cardDestroyed', params: { actor: { id: 9 }, cardName: 'Bolt' } }, instance.t);
    expect(result.text).toBe('Joueur 9 détruit Bolt.');
    expect(result.segments.find(segment => segment.kind === 'card')).toEqual({ kind: 'card', text: 'Bolt' });
  });
});

describe('pinned log output', () => {
  it('formats every kind and branch exactly as pinned', async () => {
    const { t } = await translator();
    expect(logCaseDescriptors().map((descriptor) => formatLogDescriptor(descriptor, t))).toEqual(snapshot);
  });
});
