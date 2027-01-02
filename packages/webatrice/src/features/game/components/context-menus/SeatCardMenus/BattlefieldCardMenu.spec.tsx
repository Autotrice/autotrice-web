import { CardAttribute } from '@autotrice/sockatrice/generated';
import { ZoneName } from '@autotrice/sockatrice';
import { makeCard } from '@autotrice/data/testing';

import { act, screen, waitFor } from '@testing-library/react';
import { createMockWebClient, renderWithProviders } from '../../../../../__test-utils__';
import GameBoardCell from '../../ui/GameBoardCell/GameBoardCell';
import { GameReadOnlyProvider } from '../../ui/GameReadOnlyContext';
import { resetClientRules } from '../../ui/SeatCard/clientCardRules';
import {
  buildSeatGameState,
  cardEl,
  chooseMenuPath,
  menuLabels,
  openMenus,
  renderSeatCell,
  type SeatGameSpec,
} from '../../../__test-utils__/seatFixtures';

vi.mock('../../../../../services/cards/catalog/lookup', async () =>
  (await import('../../../__test-utils__/unknownCardCatalog')).unknownCardCatalog());

const BOLT = makeCard({ id: 10, name: 'Bolt', x: 3, y: 1 });
const BEAR = makeCard({ id: 20, name: 'Bear', x: 0, y: 0 });

const SPEC: SeatGameSpec = {
  localPlayerId: 1,
  seats: [
    { playerId: 1, table: [BOLT] },
    { playerId: 2, table: [BEAR] },
  ],
};

function renderMenu(playerId: number, cardId: number, spec: SeatGameSpec = SPEC) {
  const closeSeatCardMenu = vi.fn();
  const utils = renderSeatCell(spec, playerId, {
    gameDialogs: { seatCardMenu: { kind: 'battlefield', playerId, cardId: String(cardId), x: 10, y: 10 }, closeSeatCardMenu },
  });
  return { ...utils, closeSeatCardMenu };
}

describe('BattlefieldCardMenu', () => {
  it('renders nothing until this seat\'s battlefield menu is open', () => {
    renderSeatCell(SPEC, 1, { gameDialogs: { seatCardMenu: { kind: 'battlefield', playerId: 2, cardId: '20', x: 0, y: 0 } } });
    expect(openMenus()).toEqual([]);
  });

  it('gives the owner the full card menu, whose actions send the card\'s command and close it', () => {
    const { game, closeSeatCardMenu } = renderMenu(1, BOLT.id);
    expect(menuLabels(openMenus()[0]).slice(0, 2)).toEqual(['Tap / Untap', 'Skip untapping']);
    chooseMenuPath('Tap / Untap');
    expect(vi.mocked(game.setCardAttr).mock.calls[0][1]).toEqual({
      zone: ZoneName.TABLE,
      cardId: BOLT.id,
      attribute: CardAttribute.AttrTapped,
      attrValue: '1',
    });
    expect(closeSeatCardMenu).toHaveBeenCalled();
  });

  it('gives another player\'s card the viewer\'s menu, without the owner\'s actions', () => {
    renderMenu(2, BEAR.id);
    const labels = menuLabels(openMenus()[0]);
    expect(labels).toContain('Draw arrow...');
    expect(labels).not.toContain('Tap / Untap');
  });
});

describe('BattlefieldCardMenu "Tap without mana" (autotrice#4161)', () => {
  const FOREST = makeCard({ id: 30, name: 'Forest', x: 0, y: 2 });
  const TAPPED_FOREST = makeCard({ id: 31, name: 'Forest', x: 1, y: 2, tapped: true });
  const MANA_SPEC: SeatGameSpec = {
    localPlayerId: 1,
    automateCardEffects: true,
    seats: [{ playerId: 1, table: [BOLT, FOREST, TAPPED_FOREST] }, { playerId: 2, table: [] }],
  };

  it('taps a card that makes mana on the server, without asking for the mana', () => {
    const { game, closeSeatCardMenu } = renderMenu(1, FOREST.id, MANA_SPEC);
    chooseMenuPath('Tap without mana');
    expect(vi.mocked(game.setCardAttr).mock.calls[0][1]).toEqual({
      zone: ZoneName.TABLE,
      cardId: FOREST.id,
      attribute: CardAttribute.AttrTapped,
      attrValue: '1',
    });
    expect(game.tapForMana).not.toHaveBeenCalled();
    expect(closeSeatCardMenu).toHaveBeenCalled();
  });

  it.each([
    ['a card that makes no mana', BOLT.id, MANA_SPEC],
    ['a tapped card', TAPPED_FOREST.id, MANA_SPEC],
    ['a game without automated effects', FOREST.id, { ...MANA_SPEC, automateCardEffects: false }],
  ])('is left out for %s', (_what, cardId, spec) => {
    renderMenu(1, cardId, spec);
    const labels = menuLabels(openMenus()[0]);
    expect(labels).toContain('Tap / Untap');
    expect(labels).not.toContain('Tap without mana');
  });
});

describe('BattlefieldCardMenu selection helpers', () => {
  const OWN_BOLT = makeCard({ id: 60, name: 'Bolt', x: 0, y: 0 });
  const OWN_TAPPED_BOLT = makeCard({ id: 61, name: 'Bolt', x: 1, y: 0, tapped: true });
  const OWN_BEAR = makeCard({ id: 62, name: 'Bear', x: 2, y: 0 });
  const OPP_BEAR = makeCard({ id: 70, name: 'Bear', x: 0, y: 0 });
  const SELECT_SPEC: SeatGameSpec = {
    localPlayerId: 1,
    seats: [
      { playerId: 1, table: [OWN_BOLT, OWN_TAPPED_BOLT, OWN_BEAR] },
      { playerId: 2, table: [OPP_BEAR] },
    ],
  };

  it('offers both entries on the owner menu and applies them to this seat', () => {
    const first = renderMenu(1, OWN_BOLT.id, SELECT_SPEC);
    const labels = menuLabels(openMenus()[0]);
    expect(labels).toContain('Select All Tapped');
    expect(labels).toContain('Select Same Name');

    chooseMenuPath('Select Same Name');
    expect(cardEl(OWN_BOLT.id)).toHaveAttribute('data-selected', 'true');
    expect(cardEl(OWN_TAPPED_BOLT.id)).toHaveAttribute('data-selected', 'true');
    expect(cardEl(OWN_BEAR.id)).not.toHaveAttribute('data-selected');
    first.unmount();

    renderMenu(1, OWN_BOLT.id, SELECT_SPEC);
    chooseMenuPath('Select All Tapped');
    expect(cardEl(OWN_BOLT.id)).not.toHaveAttribute('data-selected');
    expect(cardEl(OWN_TAPPED_BOLT.id)).toHaveAttribute('data-selected', 'true');
    expect(cardEl(OWN_BEAR.id)).not.toHaveAttribute('data-selected');
  });

  it('leaves both entries off another player\'s menu', () => {
    renderMenu(2, OPP_BEAR.id, SELECT_SPEC);
    const labels = menuLabels(openMenus()[0]);
    expect(labels).not.toContain('Select All Tapped');
    expect(labels).not.toContain('Select Same Name');
  });
});

describe('BattlefieldCardMenu generic Activate entries', () => {
  const support = (abilities: object[]) => ({
    status: 'automated', reasons: [], summary: '', faceNames: ['Bolt'], abilities,
  });
  const ABILITIES = [
    {
      index: 0, text: 'Add G.', cost: 'T',
      costParts: [{ kind: 'tap', amount: 0, amountIsX: false, manaShards: [], selector: '', description: '', raw: 'T', text: '{T}' }],
      isManaAbility: true, isCycling: false, zone: 'table', automated: true, reason: '',
    },
    {
      index: 1, text: 'Draw a card.', cost: '2 T',
      costParts: [
        { kind: 'mana', amount: 0, amountIsX: false, manaShards: ['2'], selector: '', description: '', raw: '2', text: '{2}' },
        { kind: 'tap', amount: 0, amountIsX: false, manaShards: [], selector: '', description: '', raw: 'T', text: '{T}' },
      ],
      isManaAbility: false, isCycling: false, zone: 'table', automated: true, reason: '',
    },
    {
      index: 2, text: 'Destroy target land.', cost: 'T',
      costParts: [{ kind: 'tap', amount: 0, amountIsX: false, manaShards: [], selector: '', description: '', raw: 'T', text: '{T}' }],
      isManaAbility: false, isCycling: false, zone: 'table',
      automated: false, reason: 'not automated yet',
    },
  ];

  function renderActivate(
    abilities: object[],
    { automate = true, playerId = 1, cardId = BOLT.id }: { automate?: boolean; playerId?: number; cardId?: number } = {},
  ) {
    const closeSeatCardMenu = vi.fn();
    const utils = renderSeatCell({ ...SPEC, automateCardEffects: automate }, playerId, {
      gameDialogs: { seatCardMenu: { kind: 'battlefield', playerId, cardId: String(cardId), x: 10, y: 10 }, closeSeatCardMenu },
      setupGame: (game) => {
        vi.mocked(game.queryCardSupport).mockResolvedValue(support(abilities) as never);
      },
    });
    return { ...utils, closeSeatCardMenu };
  }

  it('lists the server ability list, automated, non-mana abilities as "Activate: <text>" without card names', async () => {
    const { game } = renderActivate(ABILITIES);
    await waitFor(() => expect(menuLabels(openMenus()[0])).toContain('Activate: Draw a card.'));
    const labels = menuLabels(openMenus()[0]);
    expect(labels).not.toContain('Activate: Add G.');
    expect(labels).not.toContain('Activate: Destroy target land.');
    expect(labels).toContain('Tap / Untap');
    // The Activate entries ask by card id (gained abilities); the token entries still ask by name.
    expect(game.queryCardSupport).toHaveBeenCalledWith(1, { cardName: 'Bolt', cardId: BOLT.id });
  });

  it('lists and activates an ability the permanent gained, sending its key (Urza\'s Saga chapter II)', async () => {
    const granted = {
      index: 0, text: 'Create a Construct token.', cost: '2 T',
      costParts: [
        { kind: 'mana', amount: 0, amountIsX: false, manaShards: ['2'], selector: '', description: '', raw: '2', text: '{2}' },
        { kind: 'tap', amount: 0, amountIsX: false, manaShards: [], selector: '', description: '', raw: 'T', text: '{T}' },
      ],
      isManaAbility: false, isCycling: false,
      zone: 'table', abilityKey: 'G:7:0:AB', automated: true, reason: '',
    };
    // The server lists a granted ability only for a query that names the card.
    const { game } = renderSeatCell({ ...SPEC, automateCardEffects: true }, 1, {
      gameDialogs: {
        seatCardMenu: { kind: 'battlefield', playerId: 1, cardId: String(BOLT.id), x: 10, y: 10 },
        closeSeatCardMenu: vi.fn(),
      },
      setupGame: (g) => {
        vi.mocked(g.queryCardSupport).mockImplementation((_id, args) => Promise.resolve(
          support(args.cardId === BOLT.id ? [granted] : []) as never,
        ));
      },
    });
    await waitFor(() => expect(menuLabels(openMenus()[0])).toContain('Activate: Create a Construct token.'));
    chooseMenuPath('Activate: Create a Construct token.');
    expect(game.activateAbility).toHaveBeenCalledWith(
      1, { cardId: BOLT.id, abilityIndex: 0, abilityKey: 'G:7:0:AB', payCost: true }, expect.any(Function),
    );
  });

  it('sends the ability index of the chosen entry and closes the menu', async () => {
    const { game, closeSeatCardMenu } = renderActivate(ABILITIES);
    await waitFor(() => expect(menuLabels(openMenus()[0])).toContain('Activate: Draw a card.'));
    chooseMenuPath('Activate: Draw a card.');
    expect(game.activateAbility).toHaveBeenCalledWith(
      1, { cardId: BOLT.id, abilityIndex: 1, payCost: true }, expect.any(Function),
    );
    expect(closeSeatCardMenu).toHaveBeenCalled();
  });

  it('shows a refusal the server sent no notice for', async () => {
    const { game } = renderActivate(ABILITIES);
    vi.mocked(game.activateAbility).mockImplementation((_id, _params, onResult) => onResult({ status: 'unsupported' }));
    await waitFor(() => expect(menuLabels(openMenus()[0])).toContain('Activate: Draw a card.'));
    chooseMenuPath('Activate: Draw a card.');
    expect(await screen.findByText(/could not activate that ability/)).toBeTruthy();
  });

  it('leaves a server refusal to its own notice (no extra toast)', async () => {
    const { game } = renderActivate(ABILITIES);
    vi.mocked(game.activateAbility).mockImplementation((_id, _params, onResult) => onResult({ status: 'refused' }));
    await waitFor(() => expect(menuLabels(openMenus()[0])).toContain('Activate: Draw a card.'));
    chooseMenuPath('Activate: Draw a card.');
    expect(screen.queryByText(/could not activate that ability/)).toBeNull();
  });

  it('offers nothing when automation is off, and never asks the server', async () => {
    const { game } = renderActivate(ABILITIES, { automate: false });
    await Promise.resolve();
    expect(menuLabels(openMenus()[0]).some((l) => l.startsWith('Activate:'))).toBe(false);
    expect(game.queryCardSupport).not.toHaveBeenCalled();
  });

  it('offers nothing on an opponent permanent', async () => {
    const { game } = renderActivate(ABILITIES, { playerId: 2, cardId: BEAR.id });
    await Promise.resolve();
    expect(menuLabels(openMenus()[0]).some((l) => l.startsWith('Activate:'))).toBe(false);
    expect(game.queryCardSupport).not.toHaveBeenCalled();
  });

  it('excludes hand-only abilities like Suspend and Ninjutsu from battlefield permanent menus', async () => {
    const abilities = [
      {
        index: 0,
        text: 'Remove a time counter from Greater Gargadon. Activate only if Greater Gargadon is suspended.',
        cost: 'Sac<1/Artifact;Creature;Land>',
        isManaAbility: false,
        isCycling: false,
        zone: 'table',
        automated: true,
        reason: '',
      },
      {
        index: 1,
        text: 'Suspend 10 (Exile this card from your hand with 10 time counters on it.)',
        cost: 'R',
        isManaAbility: false,
        isCycling: false,
        zone: 'hand',
        automated: true,
        reason: '',
      },
      {
        index: 2,
        text: 'Ninjutsu',
        cost: '1 U',
        isManaAbility: false,
        isCycling: false,
        zone: 'hand',
        automated: true,
        reason: '',
      },
    ];
    renderActivate(abilities);
    await waitFor(() => expect(menuLabels(openMenus()[0])).toContain(
      'Activate: Remove a time counter from Greater Gargadon. Activate only if Greater Gargadon is suspended.',
    ));
    const labels = menuLabels(openMenus()[0]);
    expect(labels.some((l) => l.includes('Suspend 10'))).toBe(false);
    expect(labels.some((l) => l.includes('Ninjutsu'))).toBe(false);
  });

  it('omits duplicate Crack & Search entry when activateEntries already lists an automated ability', async () => {
    const FETCHLAND = makeCard({ id: 50, name: 'Flooded Strand', x: 0, y: 2 });
    const fetchSpec: SeatGameSpec = {
      localPlayerId: 1,
      automateCardEffects: true,
      seats: [{ playerId: 1, table: [FETCHLAND] }],
    };
    const fetchAbility = {
      index: 0,
      text: 'Search your library for a Plains or Island card.',
      cost: 'T PayLife<1> Sac<1/CARDNAME>',
      isManaAbility: false,
      isCycling: false,
      zone: 'table',
      automated: true,
      reason: '',
    };
    renderSeatCell(fetchSpec, 1, {
      gameDialogs: {
        seatCardMenu: { kind: 'battlefield', playerId: 1, cardId: String(FETCHLAND.id), x: 10, y: 10 },
      },
      setupGame: (game) => {
        vi.mocked(game.queryCardSupport).mockResolvedValue({
          status: 'partial',
          reasons: [],
          summary: '',
          faceNames: ['Flooded Strand'],
          abilities: [fetchAbility],
          altCosts: [],
        } as never);
      },
    });
    await waitFor(() =>
      expect(menuLabels(openMenus()[0])).toContain('Activate: Search your library for a Plains or Island card.'),
    );
    expect(menuLabels(openMenus()[0])).not.toContain('Crack & Search (Plains / Island)');
    resetClientRules();
  });
});

describe('BattlefieldCardMenu Morph/Disguise Turn Face Up (pay cost)', () => {
  const FACE_DOWN_MORPH = makeCard({ id: 30, name: 'Exalted Angel', faceDown: true, x: 0, y: 0 });
  const MORPH_SPEC: SeatGameSpec = {
    localPlayerId: 1,
    automateCardEffects: true,
    seats: [{ playerId: 1, table: [FACE_DOWN_MORPH] }],
  };

  it('sends Command_FlipCard with faceDown: false and payCost: true while keeping free manual flip intact', () => {
    const closeSeatCardMenu = vi.fn();
    const { game } = renderSeatCell(MORPH_SPEC, 1, {
      gameDialogs: { seatCardMenu: { kind: 'battlefield', playerId: 1, cardId: '30', x: 10, y: 10 }, closeSeatCardMenu },
    });
    const labels = menuLabels(openMenus()[0]);
    expect(labels).toContain('Turn Over (face up)');
    expect(labels).toContain('Turn Face Up (pay cost)');

    chooseMenuPath('Turn Face Up (pay cost)');
    expect(game.flipCard).toHaveBeenCalledWith(1, {
      zone: ZoneName.TABLE,
      cardId: 30,
      faceDown: false,
      payCost: true,
    });
    expect(closeSeatCardMenu).toHaveBeenCalled();

    chooseMenuPath('Turn Over (face up)');
    expect(game.flipCard).toHaveBeenLastCalledWith(1, {
      zone: ZoneName.TABLE,
      cardId: 30,
      faceDown: false,
    });
  });

  it('hides Turn Face Up (pay cost) when automation is off', () => {
    renderSeatCell({ ...MORPH_SPEC, automateCardEffects: false }, 1, {
      gameDialogs: { seatCardMenu: { kind: 'battlefield', playerId: 1, cardId: '30', x: 10, y: 10 } },
    });
    const labels = menuLabels(openMenus()[0]);
    expect(labels).toContain('Turn Over (face up)');
    expect(labels).not.toContain('Turn Face Up (pay cost)');
  });
});

describe('BattlefieldCardMenu Cast prepared spell', () => {
  const PREPARED_MAGE = makeCard({ id: 40, name: 'Prepared Mage', prepared: true, x: 0, y: 0 });
  const OPP_PREPARED = makeCard({ id: 41, name: 'Opp Mage', prepared: true, x: 0, y: 0 });
  const PREPARED_FACE_DOWN = makeCard({ id: 42, name: 'Hidden Mage', prepared: true, faceDown: true, x: 0, y: 0 });
  const UNPREPARED_MAGE = makeCard({ id: 43, name: 'Plain Mage', x: 3, y: 0 });

  const PREPARED_SPEC: SeatGameSpec = {
    localPlayerId: 1,
    automateCardEffects: true,
    seats: [
      { playerId: 1, table: [PREPARED_MAGE, PREPARED_FACE_DOWN, UNPREPARED_MAGE] },
      { playerId: 2, table: [OPP_PREPARED] },
    ],
  };

  function renderPrepared(
    cardId: number,
    { automate = true, playerId = 1 }: { automate?: boolean; playerId?: number } = {},
  ) {
    const closeSeatCardMenu = vi.fn();
    const utils = renderSeatCell({ ...PREPARED_SPEC, automateCardEffects: automate }, playerId, {
      gameDialogs: { seatCardMenu: { kind: 'battlefield', playerId, cardId: String(cardId), x: 10, y: 10 }, closeSeatCardMenu },
    });
    return { ...utils, closeSeatCardMenu };
  }

  it('shows Cast prepared spell for own face-up prepared permanent with automation on and sends castPrepared + payCost', () => {
    const { game, closeSeatCardMenu } = renderPrepared(PREPARED_MAGE.id);
    expect(menuLabels(openMenus()[0])).toContain('Cast prepared spell');

    chooseMenuPath('Cast prepared spell');
    expect(game.activateAbility).toHaveBeenCalledWith(
      1,
      { cardId: PREPARED_MAGE.id, abilityIndex: 0, castPrepared: true, payCost: true },
      expect.any(Function),
    );
    expect(closeSeatCardMenu).toHaveBeenCalled();
  });

  it('shows a failure toast on unsupported or failure refusal, and stays quiet on plain refusal', async () => {
    const { game } = renderPrepared(PREPARED_MAGE.id);
    vi.mocked(game.activateAbility).mockImplementationOnce((_id, _params, onResult) => onResult({ status: 'unsupported' }));
    chooseMenuPath('Cast prepared spell');
    expect(await screen.findByText(/Prepared Mage: the server could not activate that ability/)).toBeTruthy();

    vi.mocked(game.activateAbility).mockImplementationOnce((_id, _params, onResult) => onResult({ status: 'refused' }));
    chooseMenuPath('Cast prepared spell');
    expect(screen.queryAllByText(/Prepared Mage: the server could not activate that ability/)).toHaveLength(1);
  });

  it('hides Cast prepared spell when unprepared, face-down, automation off, or on an opponent card', () => {
    const a = renderPrepared(UNPREPARED_MAGE.id);
    expect(menuLabels(openMenus()[0])).not.toContain('Cast prepared spell');
    a.unmount();

    const b = renderPrepared(PREPARED_FACE_DOWN.id);
    expect(menuLabels(openMenus()[0])).not.toContain('Cast prepared spell');
    b.unmount();

    const c = renderPrepared(PREPARED_MAGE.id, { automate: false });
    expect(menuLabels(openMenus()[0])).not.toContain('Cast prepared spell');
    c.unmount();

    renderPrepared(OPP_PREPARED.id, { playerId: 2 });
    expect(menuLabels(openMenus()[0])).not.toContain('Cast prepared spell');
  });

  it('hides Cast prepared spell in read-only mode', () => {
    const webClient = createMockWebClient();
    renderWithProviders(
      <GameReadOnlyProvider value>
        <GameBoardCell
          cell={{ playerId: 1, isLocal: true, mirrored: false, canAct: true, showHand: true, row: 0, col: 0 }}
          totalPlayers={2}
        />
      </GameReadOnlyProvider>,
      {
        preloadedState: buildSeatGameState(PREPARED_SPEC),
        webClient,
        gameDialogs: {
          seatCardMenu: { kind: 'battlefield', playerId: 1, cardId: String(PREPARED_MAGE.id), x: 10, y: 10 },
        },
      },
    );
    expect(menuLabels(openMenus()[0])).not.toContain('Cast prepared spell');
  });
});

describe('BattlefieldCardMenu pay to ignore a search ban', () => {
  const ENTRY = 'Pay {2} to ignore this effect this turn';
  const OWN = makeCard({ id: 50, name: 'Leonin Arbiter', x: 0, y: 0 });
  const THEIRS = makeCard({ id: 51, name: 'Leonin Arbiter', x: 0, y: 0 });
  const PLAIN = makeCard({ id: 52, name: 'Bear', x: 3, y: 0 });
  const HIDDEN = makeCard({ id: 53, name: 'Leonin Arbiter', faceDown: true, x: 6, y: 0 });
  const ARBITER_SPEC: SeatGameSpec = {
    localPlayerId: 1,
    automateCardEffects: true,
    rulesCapabilities: 1n << 10n,
    seats: [{ playerId: 1, table: [OWN] }, { playerId: 2, table: [THEIRS, PLAIN, HIDDEN] }],
  };

  async function renderArbiter(playerId: number, cardId: number, spec: Partial<SeatGameSpec> = {}) {
    const closeSeatCardMenu = vi.fn();
    const utils = renderSeatCell({ ...ARBITER_SPEC, ...spec }, playerId, {
      gameDialogs: { seatCardMenu: { kind: 'battlefield', playerId, cardId: String(cardId), x: 10, y: 10 }, closeSeatCardMenu },
      setupGame: (g) => {
        vi.mocked(g.queryCardSupport).mockImplementation((_id, args) => Promise.resolve({
          status: 'automated',
          reasons: [],
          summary: '',
          faceNames: [],
          abilities: [],
          altCosts: [],
          tokens: [],
          ...(args.cardName === 'Leonin Arbiter' ? { ignoreEffectCost: 2 } : {}),
        } as never));
      },
    });
    if (cardId !== HIDDEN.id) {
      await waitFor(() => expect(utils.game.queryCardSupport).toHaveBeenCalled());
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
    }
    return { ...utils, closeSeatCardMenu };
  }

  it.each([
    [1, OWN.id],
    [2, THEIRS.id],
  ])('sends the payment for the Arbiter of player %i, naming its controller', async (playerId, cardId) => {
    const { game, closeSeatCardMenu } = await renderArbiter(playerId, cardId);
    vi.mocked(game.activateAbility).mockImplementation((_id, _params, onResult) => onResult({ status: 'activated' }));
    expect(menuLabels(openMenus()[0])[0]).toBe(ENTRY);
    chooseMenuPath(ENTRY);
    expect(game.activateAbility).toHaveBeenCalledWith(
      1, { cardId, abilityIndex: 0, playerId, ignoreEffect: true }, expect.any(Function),
    );
    expect(closeSeatCardMenu).toHaveBeenCalled();
    expect(await screen.findByText('Leonin Arbiter: you ignore its effect until end of turn.')).toBeTruthy();
  });

  it('says so when the server cannot take the payment, and leaves a refusal to the server\'s notice', async () => {
    const { game } = await renderArbiter(2, THEIRS.id);
    vi.mocked(game.activateAbility).mockImplementationOnce((_id, _params, onResult) => onResult({ status: 'refused' }));
    chooseMenuPath(ENTRY);
    expect(screen.queryByText(/could not take that payment/)).toBeNull();
    vi.mocked(game.activateAbility).mockImplementationOnce((_id, _params, onResult) => onResult({ status: 'unsupported' }));
    chooseMenuPath(ENTRY);
    expect(await screen.findByText('Leonin Arbiter: the server could not take that payment.')).toBeTruthy();
  });

  it.each<[string, number, Partial<SeatGameSpec>]>([
    ['another card', PLAIN.id, {}],
    ['a face-down card', HIDDEN.id, {}],
    ['a game without automation', THEIRS.id, { automateCardEffects: false }],
    ['a spectator', THEIRS.id, { spectator: true }],
  ])('is not offered for %s', async (_case, cardId, spec) => {
    await renderArbiter(2, cardId, spec);
    expect(menuLabels(openMenus()[0])).toContain('Draw arrow...');
    expect(menuLabels(openMenus()[0])).not.toContain(ENTRY);
  });
});
