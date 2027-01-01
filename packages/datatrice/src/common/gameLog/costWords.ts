import type { Translate } from './translate';

/**
 * Turns the costs the server sends (a card script's `Cost$` string, e.g. `2 G T Sac<1/CARDNAME>`) into the words a card
 * would use (`{2}{G}, {T}, Sacrifice Rootbound Crag`). For display only: code that decides how a cost is paid keeps
 * reading the raw string.
 *
 * The grammar is the server's (`libcockatrice_rules/cost.cpp`): tokens separated by spaces outside `<...>`; a token is
 * mana, `T`, `Q`, a bare word, or `Kind<amount/selector/description>` where the description may hold spaces.
 */

const PART = /^([A-Za-z]+)<([\s\S]*?)>?$/;
const PLAIN_MANA = /^(?:\d+|[WUBRGCSXYZ])$/;
/** A symbol with a choice: hybrid, "two or a colour" and Phyrexian, its letters with or without `/` between them. */
const CHOICE_MANA = /^[2WUBRGCP](?:\/?[WUBRGCP]){1,2}$/;
/** Script notes that are not something to pay. */
const HIDDEN = /^(?:Mandatory|XMin\d+|XCantBe0)$/;
const SELF = /^(?:CARDNAME|NICKNAME|OriginalHost|Card\.Self)$/;

/** Types and words that cards write in lower case; every other type (Goblin, Food) keeps its capital. */
const LOWER_CASE_TYPES = new Set([
  'artifact', 'battle', 'card', 'creature', 'enchantment', 'instant', 'land', 'permanent', 'planeswalker', 'sorcery', 'spell',
]);
const ADJECTIVES: Readonly<Record<string, string>> = {
  White: 'white', Blue: 'blue', Black: 'black', Red: 'red', Green: 'green', Colorless: 'colorless',
  MultiColor: 'multicolored', Legendary: 'legendary', Snow: 'snow', Basic: 'basic', Historic: 'historic',
  tapped: 'tapped', untapped: 'untapped', attacking: 'attacking', blocking: 'blocking', unblocked: 'unblocked',
  modified: 'modified', faceDown: 'face-down', IsSuspected: 'suspected', suspended: 'suspended', warped: 'warped',
  EnchantedBy: 'enchanted', Attached: 'attached', '!token': 'nontoken', '!attacking': 'nonattacking', '!blocking': 'nonblocking',
};
/** Qualifiers that add nothing for the reader of a cost: whose card it is follows from paying it, or is said elsewhere. */
const SILENT = /^(?:YouCtrl|YouOwn|OppCtrl|OppOwn|YouDontCtrl|token|Other|StrictlyOther|inZone.*|IsRemembered|NotDefined.*)$/;

/** Every key this file asks for, spelled out so the translation check sees each one. */
const COST_KEYS = {
  self: 'CostWords.self',
  that: 'CostWords.that',
  one: 'CostWords.one',
  another: 'CostWords.another',
  many: 'CostWords.many',
  all: 'CostWords.all',
  anyNumber: 'CostWords.anyNumber',
  oneOrMore: 'CostWords.oneOrMore',
  or: 'CostWords.or',
  youControl: 'CostWords.youControl',
  opponentControls: 'CostWords.opponentControls',
  untapped: 'CostWords.untapped',
  tapped: 'CostWords.tapped',
  card: 'CostWords.card',
  topOfGraveyard: 'CostWords.topOfGraveyard',
  lastDrawn: 'CostWords.lastDrawn',
  sameColor: 'CostWords.sameColor',
  differentNames: 'CostWords.differentNames',
  sameName: 'CostWords.sameName',
  chosenType: 'CostWords.chosenType',
  exiledWith: 'CostWords.exiledWith',
  named: 'CostWords.named',
  with: 'CostWords.with',
  stat: 'CostWords.stat',
  sacrifice: 'CostWords.sacrifice',
  discard: 'CostWords.discard',
  discardHand: 'CostWords.discardHand',
  discardRandom: 'CostWords.discardRandom',
  payLife: 'CostWords.payLife',
  payLifeText: 'CostWords.payLifeText',
  payEnergy: 'CostWords.payEnergy',
  payMana: 'CostWords.payMana',
  loyaltyAdd: 'CostWords.loyaltyAdd',
  loyaltyRemove: 'CostWords.loyaltyRemove',
  loyaltyZero: 'CostWords.loyaltyZero',
  removeCounter: 'CostWords.removeCounter',
  removeCounterAmong: 'CostWords.removeCounterAmong',
  addCounter: 'CostWords.addCounter',
  addCounterYou: 'CostWords.addCounterYou',
  counter: 'CostWords.counter',
  tapThing: 'CostWords.tapThing',
  untapThing: 'CostWords.untapThing',
  exile: 'CostWords.exile',
  exileFromGrave: 'CostWords.exileFromGrave',
  exileFromSameGrave: 'CostWords.exileFromSameGrave',
  exileFromAnyGrave: 'CostWords.exileFromAnyGrave',
  exileFromHand: 'CostWords.exileFromHand',
  exileFromStack: 'CostWords.exileFromStack',
  exileFromTop: 'CostWords.exileFromTop',
  exileBoardOrGrave: 'CostWords.exileBoardOrGrave',
  exiledToGrave: 'CostWords.exiledToGrave',
  return: 'CostWords.return',
  toLibrary: 'CostWords.toLibrary',
  reveal: 'CostWords.reveal',
  revealFromHand: 'CostWords.revealFromHand',
  revealHand: 'CostWords.revealHand',
  revealFromExile: 'CostWords.revealFromExile',
  revealChosen: 'CostWords.revealChosen',
  revealOrChoose: 'CostWords.revealOrChoose',
  behold: 'CostWords.behold',
  beholdExile: 'CostWords.beholdExile',
  choose: 'CostWords.choose',
  chooseCreatureType: 'CostWords.chooseCreatureType',
  draw: 'CostWords.draw',
  drawPlayer: 'CostWords.drawPlayer',
  mill: 'CostWords.mill',
  exert: 'CostWords.exert',
  waterbend: 'CostWords.waterbend',
  blight: 'CostWords.blight',
  collectEvidence: 'CostWords.collectEvidence',
  forage: 'CostWords.forage',
  damageYou: 'CostWords.damageYou',
  gainLife: 'CostWords.gainLife',
  gainControl: 'CostWords.gainControl',
  unattach: 'CostWords.unattach',
  flipCoin: 'CostWords.flipCoin',
  rollDice: 'CostWords.rollDice',
  addMana: 'CostWords.addMana',
  unknown: 'CostWords.unknown',
} as const;
type CostKey = keyof typeof COST_KEYS;

const lowerFirst = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);
const upperFirst = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
/** `ChosenColorSource_Now` → `chosen color source now`: the last resort for a word this file does not know. */
const spaced = (word: string) => word.replace(/_/g, ' ').replace(/([a-z\d])([A-Z])/g, '$1 $2').trim().toLowerCase();

function pluralWord(word: string): string {
  if (/^(?:merfolk|kithkin|eldrazi|samurai|myr|squid|sheep)$/i.test(word) || /[^aeiou]s$|ies$|es$/i.test(word)) {
    return word;
  }
  if (/(?:el|dwar|wol)f$/i.test(word)) {
    return word.replace(/f$/, 'ves');
  }
  if (/^sorcery$|[^aeiou]y$/i.test(word)) {
    return word.replace(/y$/, 'ies');
  }
  return /(?:s|x|ch|sh)$/i.test(word) ? `${word}es` : `${word}s`;
}

/** Splits a noun phrase before the words that describe it: "creature | with defender". */
function splitHead(text: string): [string, string] {
  const at = text.search(/ (?:that|with|without|named|other than|attached|exiled|of|from|on|in|you|an opponent|your)\b/);
  return at < 0 ? [text, ''] : [text.slice(0, at), text.slice(at)];
}

/** "artifact or creature" → "artifacts or creatures"; already plural words stay as they are. */
function pluralPhrase(text: string): string {
  const [head, rest] = splitHead(text);
  const nouns = / cards?$/.test(head)
    ? head.replace(/ cards?$/, ' cards')
    : head.replace(/([A-Za-z-]+)(?=,| or | and |$)/g, (word) => (/^(?:or|and)$/.test(word) ? word : pluralWord(word)));
  return nouns + rest;
}

/** Splits a cost at the spaces outside `<...>`. */
export function costTokens(cost: string): string[] {
  const tokens: string[] = [];
  let token = '';
  let depth = 0;
  for (const ch of cost) {
    if (ch === '<') {
      depth += 1;
    } else if (ch === '>') {
      depth = Math.max(0, depth - 1);
    }
    if (depth === 0 && /\s/.test(ch)) {
      tokens.push(token);
      token = '';
    } else {
      token += ch;
    }
  }
  tokens.push(token);
  return tokens.filter(Boolean);
}

function manaSymbol(token: string): string | null {
  if (/^(?:\{[^{}]+\})+$/.test(token) || PLAIN_MANA.test(token)) {
    return token.startsWith('{') ? token : `{${token}}`;
  }
  return choiceSymbol(token);
}

/** `BP` → `{B/P}`, `2W` → `{2/W}`. The server takes the P in any place (`PRG`); it is printed last (`{R/G/P}`). */
function choiceSymbol(token: string): string | null {
  if (!CHOICE_MANA.test(token)) {
    return null;
  }
  const letters = token.replace(/\//g, '').split('');
  const sides = letters.filter((letter) => letter !== 'P');
  const phyrexian = letters.length - sides.length;
  const isChoice = phyrexian === 1 ? sides.join('') !== '2' : phyrexian === 0 && sides.length === 2;
  return isChoice ? `{${[...sides, ...(phyrexian ? ['P'] : [])].join('/')}}` : null;
}

interface Amount { value: string; plural: boolean; kind: 'one' | 'many' | 'all' | 'anyNumber' | 'oneOrMore' }

function amountOf(raw: string): Amount {
  const text = raw.trim();
  if (text === '1') {
    return { value: text, plural: false, kind: 'one' };
  }
  if (text === 'All' || text === 'Any') {
    return { value: text, plural: true, kind: text === 'All' ? 'all' : 'anyNumber' };
  }
  if (/^(?:X?1)\+$/.test(text)) {
    return { value: 'X', plural: true, kind: 'oneOrMore' };
  }
  // A script variable with its own name (`ConvertedManaCost`) is worked out by the server: the reader sees an X.
  return { value: /^(?:\d+|[A-Z])$/.test(text) ? text : 'X', plural: true, kind: 'many' };
}

interface ThingOptions {
  /** The cost takes cards rather than permanents: "creature card", not "creature". */
  cards?: boolean;
  /** The state the thing must be in: only an untapped creature can be tapped for a cost. */
  state?: 'untapped' | 'tapped';
  /** Say whose it is ("a land you control"). */
  controller?: boolean;
}

/** The words for one cost, for one card. */
class CostWriter {
  constructor(private readonly t: Translate, private readonly cardName: string | undefined) {}

  say(key: CostKey, values: Record<string, string> = {}): string {
    return this.t(COST_KEYS[key], values);
  }

  self(): string {
    return this.cardName || this.say('self');
  }

  /** Puts the card's name where a script's words say CARDNAME. */
  named(text: string): string {
    return text.replace(/\b(?:CARDNAME|NICKNAME|OriginalHost)\b/g, () => this.self());
  }

  /** The words for a type or qualifier such as `nonLand` or `Legendary`. */
  private adjective(qualifier: string): string | null {
    if (qualifier in ADJECTIVES) {
      return ADJECTIVES[qualifier];
    }
    const negated = /^non([A-Z][a-z]+)$/.exec(qualifier);
    if (negated) {
      const word = ADJECTIVES[negated[1]] ?? typeWord(negated[1]);
      return /^[a-z]/.test(word) ? `non${word}` : `non-${word}`;
    }
    return /^[A-Z][a-z]+$/.test(qualifier) ? typeWord(qualifier) : null;
  }

  /** The words that follow the noun, or null when the qualifier is not known. */
  private suffix(qualifier: string): string | null {
    const name = /^named([\s\S]+)$/.exec(qualifier);
    if (name) {
      return this.say('named', { name: name[1] });
    }
    const stat = /^(?:with)?(cmc|power|toughness|TotalCMC|TotalPower)(EQ|GE|LE|GT|LT)(\w+)$/.exec(qualifier);
    if (stat) {
      // "Greater than 3" reads as "4 or greater"; with an X there is no number to raise.
      const value = Number(stat[3]);
      const strict = stat[2] === 'GT' ? 1 : stat[2] === 'LT' ? -1 : 0;
      if (strict !== 0 && Number.isNaN(value)) {
        return null;
      }
      const compare = strict === 1 ? 'GE' : strict === -1 ? 'LE' : stat[2];
      return this.say('stat', { stat: lowerFirst(stat[1]), compare, value: strict === 0 ? stat[3] : String(value + strict) });
    }
    switch (qualifier) {
      case 'WithDifferentNames': return this.say('differentNames');
      case 'WithSameName': return this.say('sameName');
      case 'ChosenType': return this.say('chosenType');
      case 'ExiledWithSource': return this.say('exiledWith', { card: this.self() });
      default: {
        const keyword = /^with([A-Z][a-z]+)$/.exec(qualifier);
        return keyword ? this.say('with', { what: keyword[1].toLowerCase() }) : null;
      }
    }
  }

  /** The noun phrase for a selector, without its article: `Creature.Other+Red;Artifact` → "red creature or artifact". */
  selector(selector: string, plural: boolean, cards: boolean): string {
    const after = new Set<string>();
    let hasCardNoun = false;
    const nouns = selector.split(';').filter(Boolean).map((alternative) => {
      const dot = alternative.indexOf('.');
      const base = (dot < 0 ? alternative : alternative.slice(0, dot)).split('+');
      const qualifiers = [...base.slice(1), ...(dot < 0 ? [] : alternative.slice(dot + 1).split('+'))];
      const before: string[] = [];
      let noun = typeWord(base[0]);
      if (noun === 'card' && !cards) {
        noun = 'permanent';
      }
      if (!LOWER_CASE_TYPES.has(noun) && !/^[A-Z][a-z]+$/.test(base[0])) {
        noun = spaced(base[0]);
      }
      for (const qualifier of qualifiers) {
        if (SILENT.test(qualifier)) {
          continue;
        }
        const suffix = this.suffix(qualifier);
        const adjective = suffix ? null : this.adjective(qualifier);
        if (suffix) {
          after.add(suffix);
        } else if (!adjective) {
          after.add(`(${spaced(qualifier.replace(/^!/, 'not '))})`);
        } else if (/^[A-Z]/.test(noun) && /^[A-Z]/.test(adjective)) {
          // Eldrazi Spawn
          noun = `${noun} ${adjective}`;
        } else {
          before.push(adjective);
        }
      }
      if (qualifiers.includes('token')) {
        noun = noun === 'card' || noun === 'permanent' ? 'token' : `${noun} token`;
      }
      if (noun === 'permanent' && before.some((word) => /^[A-Z]/.test(word))) {
        // Card.Eldrazi+Scion: the last subtype is the noun
        noun = before.pop()!;
      }
      hasCardNoun ||= noun === 'card' || noun === 'token' || noun === 'spell';
      // Colours and the like come before a card type: "black artifact creature".
      before.sort((a, b) => Number(isTypeWord(a)) - Number(isTypeWord(b)));
      return [...before, noun].join(' ');
    });
    const asCards = cards && !hasCardNoun;
    const joined = nouns
      .map((noun) => (plural && !asCards ? pluralPhrase(noun) : noun))
      .reduce((left, right) => this.say('or', { left, right }));
    return [joined, ...(asCards ? [this.say('card', { plural: String(plural) })] : []), ...after].join(' ');
  }

  /** The words a script wrote for what a cost takes, in the number the cost needs and without the article. */
  private described(description: string, plural: boolean, cards: boolean): string {
    let text = description
      .replace(/\(s\)/g, plural && !(cards && !/\bcard/.test(description)) ? 's' : '')
      .replace(/^select /i, '')
      .replace(/^(?:an? (?:other )?|another |other )(?=\S)/i, '');
    text = /^other$/i.test(text) ? '' : text;
    if (cards && !/\b(?:cards?|spells?|tokens?)\b/.test(text)) {
      const [head, rest] = splitHead(text);
      text = `${head} ${this.say('card', { plural: String(plural) })}${rest}`.trim();
    }
    return plural ? pluralPhrase(text) : text;
  }

  /** What a cost takes, with its amount: "a creature", "another artifact", "2 lands", "this artifact". */
  thing(amountText: string, selector: string, rawDescription: string, options: ThingOptions = {}): string {
    const { cards = false, state, controller = false } = options;
    // Some scripts write "White Creature" or "you Control"; a card's own name keeps its capitals.
    const description = this.named(/\bnamed\b/.test(rawDescription)
      ? rawDescription.trim()
      : rawDescription.trim().replace(/\b(?:Creature|Land|White|Snow|Control)\b/g, (word) => word.toLowerCase()));
    if (SELF.test(selector)) {
      return this.named(rawDescription.trim()) || this.self();
    }
    const triggered = /\.(?:Triggered(?:Source|Card|NewCard)s?|targetedBy|AttachedBy)\b/.test(selector);
    if (/^(?:this|that|the|enchanted|targeted|your|two|three|any number of|one or more)\b/i.test(description)) {
      return lowerFirst(description);
    }
    if (triggered && !description) {
      const noun = this.selector(selector.split('.')[0], false, cards);
      return this.say('that', { what: noun });
    }
    if (selector === 'LastDrawn') {
      return this.say('lastDrawn');
    }
    const amount = amountOf(selector === 'All' ? 'All' : amountText);
    if (selector === 'SameColor') {
      return this.say('sameColor', { amount: amount.value });
    }
    const top = /\.TopGraveyard(\w*)$/.exec(selector);
    if (top && !description) {
      return this.say('topOfGraveyard', { what: this.selector(top[1] || 'Card', false, true) });
    }
    let what = description
      ? this.described(description, amount.plural, cards)
      : this.selector(selector === 'All' ? 'Card' : selector || 'Card', amount.plural, cards);
    if (state && !/\b(?:un)?tapped\b/.test(what)) {
      what = `${this.say(state)} ${what}`;
    }
    if (controller && !/\b(?:control|controls|own)\b/.test(what)) {
      const [head, rest] = splitHead(what);
      what = `${head} ${this.say(/\.(?:.*\+)?(?:OppCtrl|YouDontCtrl)/.test(selector) ? 'opponentControls' : 'youControl')}${rest}`;
    }
    const other = description
      ? /^(?:an )?(?:an)?other\b/i.test(description)
      : selector.split(';').every((alternative) => /[.+](?:Strictly)?Other\b/.test(alternative));
    if (amount.kind === 'one') {
      return other
        ? this.say('another', { what })
        : this.say('one', { article: /^(?:[aeio]|u(?!ni))/i.test(what) ? 'an' : 'a', what });
    }
    return this.say(amount.kind, { amount: amount.value, what: other ? `other ${what}` : what });
  }

  counters(amountText: string, type: string): string {
    const amount = amountOf(amountText);
    const stat = /^([PM])(\d+)([PM])(\d+)$/.exec(type);
    const sign = (letter: string) => (letter === 'P' ? '+' : '-');
    const name = stat ? `${sign(stat[1])}${stat[2]}/${sign(stat[3])}${stat[4]}` : type === 'Any' ? 'none' : spaced(type.toLowerCase());
    const what = this.say('counter', { type: name, plural: String(amount.plural) });
    return amount.kind === 'one'
      ? this.say('one', { article: /^[aeio]/.test(what) ? 'an' : 'a', what })
      : this.say(amount.kind, { amount: amount.value, what });
  }

  /** The words for one `Kind<...>` token. */
  part(kind: string, content: string): string {
    // Everything after the second slash is the description, which may hold slashes of its own ("and/or").
    const [first = '', selector = '', ...rest] = content.split('/');
    const description = rest.join('/');
    const amount = amountOf(first);
    const plural = String(amount.plural);
    const count = { amount: amount.value, plural };
    const isSelf = SELF.test(selector);
    const thing = (options?: ThingOptions) => this.thing(first, selector, description, options);
    const simple = (key: CostKey, options?: ThingOptions) =>
      this.say(key, { what: thing(options), plural: String(!isSelf && amount.plural) });
    /** Descriptions sometimes say the zone themselves. */
    const fromGrave = (key: CostKey) => (/graveyard/.test(description) || /TopGraveyard/.test(selector)
      ? simple('exile', { cards: true })
      : simple(key, { cards: true }));

    switch (kind) {
      case 'Sac': return simple('sacrifice');
      case 'Discard':
        if (selector === 'Hand') {
          return this.say('discardHand');
        }
        return selector === 'Random'
          ? this.say('discardRandom', { what: this.thing(first, 'Card', description, { cards: true }) })
          : simple('discard', { cards: true });
      case 'PayLife': {
        const words = [selector, ...rest].filter(Boolean).join('/');
        return words ? this.say('payLifeText', { what: this.named(words) }) : this.say('payLife', count);
      }
      case 'PayEnergy': return this.say('payEnergy', count);
      case 'SubCounter':
      case 'AddCounter': {
        const add = kind === 'AddCounter';
        const [holder = '', ...words] = rest;
        if (selector === 'LOYALTY' && !holder) {
          return first === '0' ? this.say('loyaltyZero') : this.say(add ? 'loyaltyAdd' : 'loyaltyRemove', count);
        }
        // A fifth field lists zones (`.../Battlefield,Exile`), which the description already says.
        const what = holder
          ? this.thing('1', holder, (words[0] ?? '').replace(/^.* counter on /, ''), { controller: true })
          : this.self();
        return this.say(add ? 'addCounter' : 'removeCounter', { counters: this.counters(first, selector), what });
      }
      case 'AddCounterYou': return this.say('addCounterYou', { counters: this.counters(first, selector) });
      case 'RemoveAnyCounter': {
        const [holder = '', ...words] = rest;
        const counters = this.counters(first, selector);
        // One counter comes from one permanent; several may come from several.
        const among = amount.plural && !SELF.test(holder);
        const what = this.thing(among ? 'Any' : '1', holder, words.join('/'), { controller: true });
        return this.say(among ? 'removeCounterAmong' : 'removeCounter', {
          counters,
          what: among ? what.replace(/^any number of /, '') : what,
        });
      }
      case 'tapXType': return simple('tapThing', { state: 'untapped', controller: true });
      case 'untapYType': return simple('untapThing', { state: 'tapped', controller: true });
      case 'Exile': return simple('exile', { controller: true });
      case 'ExileFromGrave': return fromGrave('exileFromGrave');
      case 'ExileSameGrave': return fromGrave('exileFromSameGrave');
      case 'ExileAnyGrave': return fromGrave('exileFromAnyGrave');
      case 'ExileFromHand': return simple('exileFromHand', { cards: true });
      case 'ExileFromStack': return simple('exileFromStack');
      case 'ExileFromTop': return this.say('exileFromTop', count);
      case 'ExileCtrlOrGrave': return simple('exileBoardOrGrave');
      case 'ExiledMoveToGrave': return simple('exiledToGrave', { cards: true });
      case 'Return': return simple('return', { controller: true });
      case 'PutCardToLibFromHand':
      case 'PutCardToLibFromGrave':
      case 'PutCardToLibFromSameGrave':
      case 'PutCardToLibFromBattlefield': {
        // `amount/position/selector/description`: position 0 is the top of the library, -1 the bottom.
        const [holder = 'Card', ...words] = rest;
        const zone = kind.slice('PutCardToLibFrom'.length);
        return this.say('toLibrary', {
          what: this.thing(first, holder, words.join('/'), { cards: zone !== 'Battlefield' }),
          zone: lowerFirst(zone),
          position: selector === '0' ? 'top' : 'bottom',
          plural: String(!SELF.test(holder) && amount.plural),
        });
      }
      case 'Reveal':
        return selector === 'Hand' ? this.say('revealHand') : simple(isSelf ? 'reveal' : 'revealFromHand', { cards: true });
      case 'RevealFromExile': return simple('revealFromExile', { cards: true });
      case 'RevealChosen': return this.say('revealChosen', { what: selector || spaced(first) });
      case 'RevealOrChoose': return simple('revealOrChoose', { cards: true });
      case 'Behold': return simple('behold');
      case 'BeholdExile': return simple('beholdExile');
      case 'ChooseCard': return simple('choose');
      case 'ChooseCreatureType': return this.say('chooseCreatureType');
      case 'Draw':
        return /^(?:You|Player\.Activator)?$/.test(selector)
          ? this.say('draw', count)
          : this.say('drawPlayer', { ...count, who: /Opponent/.test(selector) ? 'opponent' : 'that' });
      case 'GainLife':
        return this.say('gainLife', {
          ...count, who: /Opponent/.test(selector) ? 'opponent' : /Other/.test(selector) ? 'each' : 'that',
        });
      case 'Mill': return this.say('mill', count);
      case 'Exert': return simple('exert');
      case 'Waterbend': return this.say('waterbend', { mana: `{${amount.value}}` });
      case 'Blight': return this.say('blight', count);
      case 'CollectEvidence': return this.say('collectEvidence', count);
      case 'DamageYou': return this.say('damageYou', { ...count, card: this.self() });
      case 'GainControl': return simple('gainControl', { controller: true });
      case 'Unattach': {
        const words = [selector, ...rest].filter(Boolean).join('/');
        return this.say('unattach', { what: words ? this.named(words) : this.self() });
      }
      case 'FlipCoin': return this.say('flipCoin', count);
      case 'RollDice': return this.say('rollDice', { ...count, sides: selector });
      case 'Mana': return this.say('payMana', { mana: this.mana(content.split('\\')[0]) });
      case 'AddMana': return this.say('addMana', { mana: this.mana(selector) });
      default: {
        // A kind this file does not know still reads as words: its own name, then what it takes.
        const words = !selector
          ? (/^\d+$/.test(first) || !first ? first : spaced(first))
          : /^(?:\d+\+?|[A-Z]\d?\+?|All|Any)$/.test(first) ? thing() : spaced(this.named(content.replace(/\//g, ' ')));
        return this.say('unknown', { kind: upperFirst(spaced(kind)), what: words }).trim();
      }
    }
  }

  private mana(cost: string): string {
    return costTokens(cost).map((token) => manaSymbol(token) ?? token).join('');
  }

  /** The parts of a whole cost: its mana first, then the rest in the order written. */
  parts(tokens: readonly string[]): string[] {
    const mana: string[] = [];
    const other: string[] = [];
    for (const token of tokens) {
      const symbol = manaSymbol(token);
      const part = PART.exec(token);
      if (token === 'T' || token === 'Q') {
        other.push(`{${token}}`);
      } else if (symbol) {
        (/^\{[TQ]\}$/.test(symbol) ? other : mana).push(symbol);
      } else if (part) {
        other.push(this.part(part[1], part[2]));
      } else if (!HIDDEN.test(token)) {
        other.push(token === 'Forage' ? this.say('forage') : upperFirst(spaced(token)));
      }
    }
    return [...(mana.length > 0 ? [mana.join('')] : []), ...other];
  }
}

function typeWord(type: string): string {
  const lower = type.toLowerCase();
  return LOWER_CASE_TYPES.has(lower) ? lower : type;
}

function isTypeWord(word: string): boolean {
  return LOWER_CASE_TYPES.has(word) || /^[A-Z]/.test(word);
}

/** A cost as a card would print it: `2 G T Sac<1/CARDNAME>` → `{2}{G}, {T}, Sacrifice Rootbound Crag`. */
export function formatAbilityCost(cost: string, t: Translate, cardName?: string): string {
  const tokens = costTokens(cost);
  // Lower-case words mean the cost is already written out ("Sacrifice a creature").
  if (tokens.some((token) => /^[a-z]/.test(token) && !token.includes('<'))) {
    return costTextInWords(cost, t, cardName);
  }
  return new CostWriter(t, cardName).parts(tokens).join(', ');
}

/**
 * Only the mana of a cost ("2 B Discard<1/Card>" → "2 B"), so the letters of its other parts are not read as mana.
 * Scripts write a symbol with a choice as one word ("BP", "WU", "2W"); it is braced ("{B/P}"), because the mana
 * parser reads the bare letters as separate symbols.
 */
export function costManaTokens(cost: string): string {
  return costTokens(cost)
    .filter((token) => !token.includes('<'))
    .map((token) => choiceSymbol(token) ?? token)
    .join(' ');
}

/** Everything in a cost but its mana, in words; empty when mana is all there is. */
export function costPartsInWords(cost: string, t: Translate, cardName?: string): string {
  return new CostWriter(t, cardName).parts(costTokens(cost).filter((token) => token.includes('<'))).join(', ');
}

/** One or more script parts in a row inside a sentence, with a "Pay " before them that the words may not need. */
const PART_PATTERN = '(?:[A-Z][a-z]+[A-Za-z]*|tapXType|untapYType)<[\\w-][^<>]*(?:>|$)';
const PARTS_IN_TEXT = new RegExp(`(\\bPay | )?(\\b${PART_PATTERN}(?:\\s*${PART_PATTERN})*)`, 'g');

/** Replaces the raw cost parts inside a text the server wrote ("Cycling PayLife<2>"), leaving everything else alone. */
export function costTextInWords(text: string, t: Translate, cardName?: string): string {
  if (!text.includes('<')) {
    return text;
  }
  const writer = new CostWriter(t, cardName);
  return text.replace(PARTS_IN_TEXT, (_match, lead: string | undefined, run: string, offset: number) => {
    const words = writer.parts(costTokens(run.replace(/>(?=\S)/g, '> '))).join(', ');
    const before = text.slice(0, offset);
    if (lead === 'Pay ') {
      return words;
    }
    // After mana the part is the next item of the same cost: "2 B, Discard a card".
    if (/(?:\}|(?:^|[\s(:])(?:\d+|[WUBRGCSXTQP]{1,3}))$/.test(before)) {
      return `, ${words}`;
    }
    if (/cycling$/i.test(before)) {
      return `—${words}`;
    }
    return (lead ?? '') + (/(?:^|[:—])$/.test(before) || (!lead && /\($/.test(before)) ? words : lowerFirst(words));
  });
}

/** The words for a selector or description sent on its own (what a mana ability's cost takes): `Creature.Other` → "other creature". */
export function costSelectorInWords(text: string, t: Translate, cardName?: string): string {
  const [, lead, what] = /^((?:cards? to \w+: |untapped )?)([\s\S]*)$/.exec(text)!;
  const writer = new CostWriter(t, cardName);
  if (SELF.test(what)) {
    return lead + writer.self();
  }
  // A selector is a type with nothing after it, or with qualifiers; a description is written with spaces.
  if (!/^[A-Z][a-z]+(?:[.;][\s\S]+)?$/.test(what)) {
    return lead + writer.named(what);
  }
  const other = what.split(';').every((alternative) => /[.+](?:Strictly)?Other\b/.test(alternative));
  const words = writer.selector(what, false, lead.startsWith('card'));
  return lead + (other ? writer.say('another', { what: words }) : words);
}

interface AbilityWords { text: string; cost: string }

/** The server writes `<cost>: <script name>` for an ability whose script has no description. */
function scriptedEffect({ text, cost }: AbilityWords): string | null {
  const lead = `${cost.trim()}: `;
  const effect = cost.trim() !== '' && text.startsWith(lead) ? text.slice(lead.length).trim() : '';
  return /^[A-Za-z]+$/.test(effect) ? upperFirst(spaced(effect)) : null;
}

/** What an ability does, without its cost: for a label that shows the cost itself. Empty when the server sent no text. */
export function abilityEffectInWords(ability: AbilityWords, t: Translate, cardName?: string): string {
  return scriptedEffect(ability) ?? costTextInWords(ability.text, t, cardName);
}

/** An ability's text for a label that shows nothing else; its cost when the server sent no text. */
export function abilityTextInWords(ability: AbilityWords, t: Translate, cardName?: string): string {
  const effect = scriptedEffect(ability);
  if (effect) {
    return t('CostWords.abilityText', { cost: formatAbilityCost(ability.cost, t, cardName), effect });
  }
  return costTextInWords(ability.text, t, cardName) || formatAbilityCost(ability.cost, t, cardName);
}
