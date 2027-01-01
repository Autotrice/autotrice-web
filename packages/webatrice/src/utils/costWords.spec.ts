import { describe, expect, it } from 'vitest';

import { testI18n } from '../__test-utils__/renderWithProviders';
import {
  abilityEffectInWords,
  abilityTextInWords,
  costManaTokens,
  costPartsInWords,
  costSelectorInWords,
  costTextInWords,
  formatAbilityCost,
} from '@autotrice/data';

const t = testI18n.t;

describe('formatAbilityCost', () => {
  // The forms the card scripts use, the most common first within each group; every line is a real script's cost.
  it.each([
    ['', ''],
    ['T', '{T}'],
    ['Q', '{Q}'],
    ['U T', '{U}, {T}'],
    ['2 G T', '{2}{G}, {T}'],
    ['X X S C 0', '{X}{X}{S}{C}{0}'],
    ['WB 2W UP', '{W/B}{2/W}{U/P}'],
    ['{2}{W/U} T', '{2}{W/U}, {T}'],
    ['T Sac<1/CARDNAME>', '{T}, Sacrifice Beacon'],
    ['Sac<1/CARDNAME/this land>', 'Sacrifice this land'],
    ['Sac<1/NICKNAME>', 'Sacrifice Beacon'],
    ['Sac<1/OriginalHost/Blazing Torch>', 'Sacrifice Blazing Torch'],
    ['Sac<1/Creature>', 'Sacrifice a creature'],
    ['Sac<1/Artifact>', 'Sacrifice an artifact'],
    ['Sac<1/Food>', 'Sacrifice a Food'],
    ['Sac<1/Creature.Other/another creature>', 'Sacrifice another creature'],
    ['Sac<1/Artifact;Creature/artifact or creature>', 'Sacrifice an artifact or creature'],
    ['Sac<1/Creature.Other+Black>', 'Sacrifice another black creature'],
    ['Sac<1/Permanent.nonLand>', 'Sacrifice a nonland permanent'],
    ['Sac<1/Creature.nonOoze>', 'Sacrifice a non-Ooze creature'],
    ['Sac<1/Aura.Attached/Aura attached to CARDNAME>', 'Sacrifice an Aura attached to Beacon'],
    ['Sac<1/Card.Eldrazi+Scion>', 'Sacrifice an Eldrazi Scion'],
    ['Sac<1/Creature.cmcGT3>', 'Sacrifice a creature with mana value 4 or greater'],
    ['Sac<1/Creature.White/White Creature>', 'Sacrifice a white creature'],
    ['Sac<2/Land>', 'Sacrifice 2 lands'],
    ['Sac<13/Blood.token>', 'Sacrifice 13 Blood tokens'],
    ['Sac<3/Creature.Other/other creature>', 'Sacrifice 3 other creatures'],
    ['Sac<X/Land/land(s)>', 'Sacrifice X lands'],
    ['Sac<X/Creature/any number of creatures>', 'Sacrifice any number of creatures'],
    ['Sac<All/Permanent>', 'Sacrifice all permanents'],
    ['Discard<1/Card>', 'Discard a card'],
    ['Discard<1/CARDNAME>', 'Discard Beacon'],
    ['Discard<1/CARDNAME/this card>', 'Discard this card'],
    ['Discard<1/Hand>', 'Discard your hand'],
    ['Discard<0/Hand>', 'Discard your hand'],
    ['Discard<1/Random>', 'Discard a card at random'],
    ['Discard<1/Land>', 'Discard a land card'],
    ['Discard<1/Card.namedPage, Loose Leaf>', 'Discard a card named Page, Loose Leaf'],
    ['Discard<X/Creature/creature(s)>', 'Discard X creature cards'],
    ['Discard<3/Card+WithDifferentNames>', 'Discard 3 cards with different names'],
    ['PayLife<2>', 'Pay 2 life'],
    ['PayLife<X/half your life, rounded up>', 'Pay half your life, rounded up'],
    ['PayLife<ConvertedManaCost>', 'Pay X life'],
    ['PayEnergy<3>', 'Pay 3 energy'],
    ['SubCounter<3/LOYALTY>', '−3'],
    ['AddCounter<1/LOYALTY>', '+1'],
    ['AddCounter<0/LOYALTY>', '0'],
    ['SubCounter<1/CHARGE>', 'Remove a charge counter from Beacon'],
    ['SubCounter<1/OIL/NICKNAME>', 'Remove an oil counter from Beacon'],
    ['SubCounter<2/P1P1>', 'Remove 2 +1/+1 counters from Beacon'],
    ['SubCounter<All/PAIN>', 'Remove all pain counters from Beacon'],
    ['SubCounter<X1+/DREAM/NICKNAME>', 'Remove one or more dream counters from Beacon'],
    ['SubCounter<1/P1P1/Creature.YouCtrl/a creature you Control>', 'Remove a +1/+1 counter from a creature you control'],
    ['AddCounter<1/M1M1>', 'Put a -1/-1 counter on Beacon'],
    ['AddCounter<1/Stun/Card.targetedBy/stun counter on targeted creature>', 'Put a stun counter on targeted creature'],
    ['RemoveAnyCounter<1/Any/CARDNAME/this creature>', 'Remove a counter from this creature'],
    ['RemoveAnyCounter<2/P1P1/Creature>', 'Remove 2 +1/+1 counters from among creatures you control'],
    ['tapXType<1/Creature>', 'Tap an untapped creature you control'],
    ['tapXType<1/Creature.Other>', 'Tap another untapped creature you control'],
    ['tapXType<2/Artifact;Creature/artifacts and/or creatures>', 'Tap 2 untapped artifacts and/or creatures you control'],
    ['tapXType<5/Elf>', 'Tap 5 untapped Elves you control'],
    ['tapXType<1/Card.Self/CARDNAME>', 'Tap Beacon'],
    ['untapYType<1/Land.OppCtrl/land>', 'Untap a tapped land an opponent controls'],
    ['Exile<1/CARDNAME>', 'Exile Beacon'],
    ['Exile<1/Creature>', 'Exile a creature you control'],
    ['ExileFromGrave<1/CARDNAME>', 'Exile Beacon from your graveyard'],
    ['ExileFromGrave<5/Card.Other/other>', 'Exile 5 other cards from your graveyard'],
    ['ExileFromGrave<1/Instant;Sorcery>', 'Exile an instant or sorcery card from your graveyard'],
    ['ExileFromGrave<1/Card.TopGraveyardCreature>', 'Exile the top creature card of your graveyard'],
    ['ExileFromHand<1/Card.Blue+Other>', 'Exile another blue card from your hand'],
    ['ExileFromHand<1/All>', 'Exile all cards from your hand'],
    ['ExileFromTop<1/Card>', 'Exile the top card of your library'],
    ['ExileFromTop<10/Card>', 'Exile the top 10 cards of your library'],
    ['ExileAnyGrave<1/Fungus>', 'Exile a Fungus card from a graveyard'],
    ['ExileSameGrave<2/Creature>', 'Exile 2 creature cards from a single graveyard'],
    ['ExileFromStack<1/Card.YouCtrl/spell you control>', 'Exile a spell you control from the stack'],
    ['ExileCtrlOrGrave<1/Artifact.Other>', 'Exile another artifact from the battlefield or your graveyard'],
    ['ExiledMoveToGrave<1/Card.OppOwn/card an opponent owns>', 'Put a card an opponent owns from exile into its owner\'s graveyard'],
    ['Return<1/CARDNAME>', 'Return Beacon to its owner\'s hand'],
    ['Return<1/Land>', 'Return a land you control to its owner\'s hand'],
    ['Return<2/Forest>', 'Return 2 Forests you control to their owners\' hands'],
    ['PutCardToLibFromHand<1/0/Card>', 'Put a card from your hand on the top of its owner\'s library'],
    ['PutCardToLibFromGrave<1/-1/CARDNAME/this card>', 'Put this card from your graveyard on the bottom of its owner\'s library'],
    ['Reveal<1/Dragon>', 'Reveal a Dragon card from your hand'],
    ['Reveal<1/Hand>', 'Reveal your hand'],
    ['RevealChosen<Type/creature type>', 'Reveal the chosen creature type'],
    ['Behold<1/Elemental>', 'Behold an Elemental'],
    ['Draw<1/You>', 'Draw a card'],
    ['Draw<3/Player.targetedBy>', 'That player draws 3 cards'],
    ['Mill<4>', 'Mill 4 cards'],
    ['Exert<1/CARDNAME>', 'Exert Beacon'],
    ['Waterbend<5>', 'Waterbend {5}'],
    ['Blight<1>', 'Blight 1'],
    ['CollectEvidence<8>', 'Collect evidence 8'],
    ['Forage', 'Forage'],
    ['Mana<1 G\\NumTimes>', 'Pay {1}{G}'],
    ['GainLife<3/Player.Opponent>', 'An opponent gains 3 life'],
    ['DamageYou<4>', 'Beacon deals 4 damage to you'],
    ['GainControl<1/Land.YouDontCtrl/land you don\'t control>', 'Gain control of a land you don\'t control'],
    ['Unattach<OriginalHost/Leonin Bola>', 'Unattach Leonin Bola'],
    ['FlipCoin<1>', 'Flip a coin'],
    ['RollDice<1/8/X>', 'Roll a d8'],
    // Notes for the rules engine are left out.
    ['1 T Mandatory', '{1}, {T}'],
    ['X SubCounter<X/CHARGE> XMin1', '{X}, Remove X charge counters from Beacon'],
    // Forms nothing here knows still read as words.
    ['ShuffleAway<2/Creature.Other/other creatures>', 'Shuffle away 2 other creatures'],
    ['ChooseColor<2>', 'Choose color 2'],
    ['SpendFavour<Player.Opponent>', 'Spend favour player.opponent'],
    ['PonderDeeply', 'Ponder deeply'],
    // Already written out.
    ['Sacrifice a creature', 'Sacrifice a creature'],
    ['2 B T Discard<1/Card> PayLife<1>', '{2}{B}, {T}, Discard a card, Pay 1 life'],
  ])('%s reads "%s"', (cost, words) => {
    expect(formatAbilityCost(cost, t, 'Beacon')).toBe(words);
  });

  it('says "this card" when the card is not known', () => {
    expect(formatAbilityCost('T Sac<1/CARDNAME>', t)).toBe('{T}, Sacrifice this card');
  });

  it('reads a cost the server cut short', () => {
    expect(formatAbilityCost('T Sac<1/Creature.Other/another crea', t)).toBe('{T}, Sacrifice another crea');
  });
});

describe('costTextInWords', () => {
  it.each([
    ['Add {G}.', 'Add {G}.'],
    ['x < 3 and y > 2', 'x < 3 and y > 2'],
    ['PayLife<1> ExileFromHand<1/Card.Blue+Other/blue card>', 'Pay 1 life, Exile a blue card from your hand'],
    ['2 B Discard<1/Card>', '2 B, Discard a card'],
    ['Cycling PayLife<2>', 'Cycling—Pay 2 life'],
    ['Cycling {1}PayLife<2>', 'Cycling {1}, Pay 2 life'],
    ['Alternative cost: Return<3/Island>', 'Alternative cost: Return 3 Islands you control to their owners\' hands'],
    ['Pay Discard<1/Card>, or Bolt is countered?', 'Discard a card, or Bolt is countered?'],
    ['Pay PayLife<3>', 'Pay 3 life'],
    ['Cast it for PayLife<3>', 'Cast it for pay 3 life'],
    ['Splice (Sac<1/Land>)', 'Splice (Sacrifice a land)'],
  ])('%s → %s', (text, words) => {
    expect(costTextInWords(text, t, 'Beacon')).toBe(words);
  });
});

describe('costSelectorInWords', () => {
  it.each([
    ['Creature', 'creature'],
    ['Goblin', 'Goblin'],
    ['Creature.Other', 'another creature'],
    ['Artifact;Creature.Red', 'artifact or red creature'],
    ['another creature or artifact', 'another creature or artifact'],
    ['untapped Creature.White', 'untapped white creature'],
    ['card to discard: Card.nonLand', 'card to discard: nonland card'],
    ['cards to exile: total mana value 4 or more', 'cards to exile: total mana value 4 or more'],
    ['CARDNAME', 'Beacon'],
  ])('%s → %s', (text, words) => {
    expect(costSelectorInWords(text, t, 'Beacon')).toBe(words);
  });
});

describe('ability text', () => {
  const scripted = { cost: '1 T Sac<1/CARDNAME>', text: '1 T Sac<1/CARDNAME>: ChangeZone' };

  it('words the "<cost>: <script name>" the server writes for a script with no description', () => {
    expect(abilityTextInWords(scripted, t, 'Beacon')).toBe('{1}, {T}, Sacrifice Beacon: Change zone');
  });

  it('leaves that cost out for a label that shows it already', () => {
    expect(abilityEffectInWords(scripted, t, 'Beacon')).toBe('Change zone');
  });

  it('shows the cost when there is no text, and a real text as it is', () => {
    expect(abilityTextInWords({ cost: 'T', text: '' }, t)).toBe('{T}');
    expect(abilityTextInWords({ cost: 'T', text: 'Draw a card.' }, t)).toBe('Draw a card.');
  });
});

describe('a cost split into mana and the rest', () => {
  it('keeps the letters of other parts out of the mana', () => {
    expect(costManaTokens('3 B Discard<1/Card>')).toBe('3 B');
    expect(costPartsInWords('3 B Discard<1/Card>', t)).toBe('Discard a card');
    expect(costPartsInWords('3 B', t)).toBe('');
  });

  it('braces a symbol that has a choice, so it stays one symbol', () => {
    expect(costManaTokens('3 B BP')).toBe('3 B {B/P}');
    expect(costManaTokens('WU 2R GUP Sac<1/Creature>')).toBe('{W/U} {2/R} {G/U/P}');
  });

  it.each([
    ['BP', '{B/P}'], ['PB', '{B/P}'], ['B/P', '{B/P}'],
    ['RWP', '{R/W/P}'], ['PRG', '{R/G/P}'], ['RPG', '{R/G/P}'], ['R/G/P', '{R/G/P}'],
    ['CW', '{C/W}'], ['2/R', '{2/R}'],
  ])('reads %s in every spelling the server accepts', (token, symbol) => {
    expect(costManaTokens(`2 ${token} G`)).toBe(`2 ${symbol} G`);
  });

  it('leaves words that are not one symbol alone', () => {
    expect(costManaTokens('10 X PP 2P WUB XX')).toBe('10 X PP 2P WUB XX');
  });
});
