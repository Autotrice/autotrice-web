import { specialActionOffer, type SpecialActionTiming } from './specialActions';

const MAIN: SpecialActionTiming = { ownTurn: true, mainPhase: true, stackEmpty: true };
const OTHER_TURN: SpecialActionTiming = { ownTurn: false, mainPhase: true, stackEmpty: true };

const FORETELL = { typeLine: 'Sorcery', text: 'Scry 2, then draw two cards.\nForetell {1}{U} (Reminder.)' };
const PLOT = { typeLine: 'Sorcery', text: 'Draw a card.\nPlot {1}{R}' };
const COMPANION = { typeLine: 'Legendary Creature', text: 'Companion — Your deck is odd. (Reminder.)\nTrample' };
const BEAR = { typeLine: 'Creature — Bear', text: '' };
const FOREST = { typeLine: 'Basic Land — Forest', text: '({T}: Add {G}.)' };
const GRANTS_FORETELL = 'Each nonland card in your hand without foretell has foretell. Its foretell cost is reduced.';
const ANY_TURN = 'Foretelling cards from your hand costs {1} less and can be done on any player\'s turn.';
const PLOTS_LIBRARY = 'The top card of your library has plot.\nYou may plot nonland cards from the top of your library.';

describe('specialActionOffer', () => {
  it('offers the action a card has printed, and no other', () => {
    expect(specialActionOffer('foretell', FORETELL, [], MAIN)).toBe('ready');
    expect(specialActionOffer('plot', PLOT, [], MAIN)).toBe('ready');
    expect(specialActionOffer('companion', COMPANION, [], MAIN)).toBe('ready');
    expect(specialActionOffer('plot', FORETELL, [], MAIN)).toBe('hidden');
    expect(specialActionOffer('foretell', PLOT, [], MAIN)).toBe('hidden');
    expect(specialActionOffer('companion', BEAR, [], MAIN)).toBe('hidden');
    expect(specialActionOffer('foretell', undefined, [], MAIN)).toBe('hidden');
  });

  it('ignores a card that only mentions the word', () => {
    const mention = { typeLine: 'Creature', text: 'Whenever you foretell a card, draw a card.\nTarget companion gains haste.' };
    expect(specialActionOffer('foretell', mention, [], MAIN)).toBe('hidden');
    expect(specialActionOffer('companion', mention, [], MAIN)).toBe('hidden');
  });

  it('reads the faces of a card without a text of its own', () => {
    expect(specialActionOffer('foretell', { faces: [{ text: 'Flying' }, { text: 'Foretell {2}' }] }, [], MAIN)).toBe('ready');
  });

  it('offers a foretell one of your permanents grants, but not for a land', () => {
    expect(specialActionOffer('foretell', BEAR, [GRANTS_FORETELL], MAIN)).toBe('ready');
    expect(specialActionOffer('foretell', FOREST, [GRANTS_FORETELL], MAIN)).toBe('hidden');
    expect(specialActionOffer('foretell', BEAR, [ANY_TURN], MAIN)).toBe('hidden');
  });

  it('offers plotting the top card only with a permanent that allows it', () => {
    expect(specialActionOffer('plotTop', undefined, [], MAIN)).toBe('hidden');
    expect(specialActionOffer('plotTop', undefined, [GRANTS_FORETELL, PLOT.text], MAIN)).toBe('hidden');
    expect(specialActionOffer('plotTop', undefined, [PLOTS_LIBRARY], MAIN)).toBe('ready');
  });

  it('foretells on your own turn, or on any turn where a permanent says so', () => {
    const upkeep = { ownTurn: true, mainPhase: false, stackEmpty: false };
    expect(specialActionOffer('foretell', FORETELL, [], upkeep)).toBe('ready');
    expect(specialActionOffer('foretell', FORETELL, [], OTHER_TURN)).toBe('notNow');
    expect(specialActionOffer('foretell', FORETELL, [ANY_TURN], OTHER_TURN)).toBe('ready');
  });

  it.each([
    ['another turn', OTHER_TURN],
    ['outside a main phase', { ...MAIN, mainPhase: false }],
    ['with something on the stack', { ...MAIN, stackEmpty: false }],
  ])('plots and takes the companion only at sorcery speed: %s', (_label, timing) => {
    expect(specialActionOffer('plot', PLOT, [], timing)).toBe('notNow');
    expect(specialActionOffer('plotTop', undefined, [PLOTS_LIBRARY], timing)).toBe('notNow');
    expect(specialActionOffer('companion', COMPANION, [], timing)).toBe('notNow');
  });
});
