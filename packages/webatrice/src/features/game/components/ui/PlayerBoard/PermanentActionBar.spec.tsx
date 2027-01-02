import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { CardAbility, CostPart } from '@autotrice/sockatrice';

import { setTargetingMode } from '../../../hooks/boardInteractionMode';
import { ESCAPE_SELECTION, registerEscape } from '../../../hooks/escapeStack';
import { GameIdProvider } from '../GameIdContext';
import { GameReadOnlyProvider } from '../GameReadOnlyContext';
import { GameViewportProvider, type GameViewportContextValue } from '../GameViewportContext';
import { PlayerSeatProvider } from './PlayerSeatContext';
import PermanentActionBar from './PermanentActionBar';

interface CombatStub {
  enabled: boolean;
  canDeclare: boolean;
  canBlock: boolean;
  opponents: { id: number; name: string }[];
  attackablePermanents: { playerId: number; playerName: string; cardId: number; cardName: string }[];
  blockableAttacks: { attack: { attackerPlayerId: number; attackerCardId: number }; attackerName: string }[];
}

const toggleArm = vi.fn();
const toggleBlockPick = vi.fn();
const activateAbility = vi.fn();
const openSeatCardMenu = vi.fn();
const toggleTapped = vi.fn();
let combat: CombatStub;
let abilities: CardAbility[] | null = null;

vi.mock('../../../hooks/useCombat', () => ({ useCombat: () => combat }));
vi.mock('../../../hooks/useCombatPick', () => ({
  useCombatPick: () => ({ toggleArm, toggleBlockPick }),
}));
const supportQueries: unknown[][] = [];
vi.mock('../../context-menus/SeatCardMenus/useCardSupportAbilities', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../context-menus/SeatCardMenus/useCardSupportAbilities')>()),
  useCardSupportAbilities: (...args: unknown[]) => {
    supportQueries.push(args);
    return abilities;
  },
}));
vi.mock('../../context-menus/SeatCardMenus/useAbilityBoardRevision', () => ({
  useAbilityBoardRevision: (_gameId: number, cardId: number, enabled: boolean) => (enabled ? `rev-${cardId}` : ''),
}));
vi.mock('../GameBoardCell/useActivateAbilityCommands', () => ({
  useActivateAbilityCommands: () => ({ activateAbility }),
}));

const DESKTOP_VIEWPORT: GameViewportContextValue = {
  viewport: 'desktop',
  isMobile: false,
  isTablet: false,
  isCompact: false,
  isCoarsePointer: false,
  dockDrawerOpen: false,
  setDockDrawerOpen: vi.fn(),
  toggleDockDrawer: vi.fn(),
};

const MOBILE_VIEWPORT: GameViewportContextValue = {
  ...DESKTOP_VIEWPORT,
  viewport: 'mobile',
  isMobile: true,
  isCompact: true,
  isCoarsePointer: true,
};

function emptyCombat(): CombatStub {
  return {
    enabled: true,
    canDeclare: false,
    canBlock: false,
    opponents: [],
    attackablePermanents: [],
    blockableAttacks: [],
  };
}

const part = (overrides: Partial<CostPart>): CostPart => ({
  kind: 'other',
  amount: 0,
  amountIsX: false,
  manaShards: [],
  selector: '',
  description: '',
  raw: '',
  text: '',
  ...overrides,
});
const G_MANA = part({ kind: 'mana', manaShards: ['G'], raw: 'G', text: '{G}' });
const TWO_MANA = part({ kind: 'mana', manaShards: ['2'], raw: '2', text: '{2}' });
const TAP = part({ kind: 'tap', raw: 'T', text: '{T}' });
const X_MANA = part({ kind: 'mana', amountIsX: true, manaShards: ['X'], raw: 'X', text: '{X}' });
const LOYALTY_MINUS_X = part({ kind: 'subCounter', amountIsX: true, selector: 'LOYALTY', text: '−X' });

function ability(costParts: CostPart[] = [], over: Partial<CardAbility> = {}): CardAbility {
  return {
    index: 1,
    text: 'Activate me.',
    cost: '',
    costParts,
    isManaAbility: false,
    isCycling: false,
    zone: 'table',
    abilityKey: '',
    automated: true,
    reason: '',
    ...over,
  };
}

function setWindowSize(width: number, height: number) {
  Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: width });
  Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: height });
}

const JSDOM_SIZE = { width: window.innerWidth, height: window.innerHeight };

const FOREST = { id: '20', name: 'Forest', scryfallId: 'def', tapped: false };
const BEAR = { id: '20', name: 'Bear', scryfallId: 'ghi', tapped: false, pt: '2/2' };

const mountedCardElements: HTMLElement[] = [];
const escapeUnregisters: Array<() => void> = [];

function mountCardElement(rect = { left: 40, top: 300, width: 100, height: 140 }): HTMLElement {
  const element = document.createElement('div');
  element.setAttribute('data-card-id', '20');
  element.setAttribute('data-card-owner', '1');
  element.setAttribute('data-card-zone', 'table');
  element.getBoundingClientRect = () => new DOMRect(rect.left, rect.top, rect.width, rect.height);
  document.body.appendChild(element);
  mountedCardElements.push(element);
  return element;
}

function seatValue(over: Record<string, unknown> = {}) {
  return {
    isSelf: true,
    canAct: true,
    menuOwnerId: 1,
    cardMetaByName: new Map(),
    battlefieldDisplayList: [FOREST],
    selection: { zone: 'battlefield', ids: new Set(['20']) },
    cardOps: { forSelection: () => ({ toggleTapped }) },
    openSeatCardMenu,
    ...over,
  } as unknown as Parameters<typeof PlayerSeatProvider>[0]['value'];
}

function renderBar({
  viewport = DESKTOP_VIEWPORT,
  readOnly = false,
  seat = {},
  cardRect,
}: {
  viewport?: GameViewportContextValue;
  readOnly?: boolean;
  seat?: Record<string, unknown>;
  cardRect?: { left: number; top: number; width: number; height: number };
} = {}) {
  mountCardElement(cardRect);
  render(
    <GameIdProvider value={1}>
      <GameReadOnlyProvider value={readOnly}>
        <GameViewportProvider value={viewport}>
          <PlayerSeatProvider value={seatValue(seat)}>
            <PermanentActionBar />
          </PlayerSeatProvider>
        </GameViewportProvider>
      </GameReadOnlyProvider>
    </GameIdProvider>,
  );
}

describe('PermanentActionBar', () => {
  beforeEach(() => {
    combat = emptyCombat();
    abilities = null;
    supportQueries.length = 0;
  });

  afterEach(() => {
    setTargetingMode(1, null);
    mountedCardElements.splice(0).forEach((element) => element.remove());
    escapeUnregisters.splice(0).forEach((unregister) => unregister());
    setWindowSize(JSDOM_SIZE.width, JSDOM_SIZE.height);
  });

  it('shows Tap and More for one selected own permanent on a desktop viewport, and taps it', () => {
    renderBar();

    fireEvent.click(screen.getByRole('button', { name: 'PermanentActionBar.tap' }));

    expect(toggleTapped).toHaveBeenCalledOnce();
    expect(screen.getByRole('button', { name: 'PermanentActionBar.more' })).toBeInTheDocument();
  });

  it('opens the defender menu on Attack in the attackers step and arms the chosen opponent', () => {
    combat = {
      ...emptyCombat(),
      canDeclare: true,
      opponents: [{ id: 2, name: 'Bob' }, { id: 3, name: 'Carol' }],
    };
    renderBar({ seat: { battlefieldDisplayList: [BEAR] } });

    fireEvent.click(screen.getByRole('button', { name: 'PermanentActionBar.attack' }));

    expect(screen.getByRole('menuitem', { name: 'Bob' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Carol' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('menuitem', { name: 'Bob' }));
    expect(toggleArm).toHaveBeenCalledWith(2);
  });

  it('lists blockable attacks on Block in the blockers step and picks the chosen attacker', () => {
    combat = {
      ...emptyCombat(),
      canBlock: true,
      blockableAttacks: [{ attack: { attackerPlayerId: 2, attackerCardId: 9 }, attackerName: 'Bear' }],
    };
    renderBar({ seat: { battlefieldDisplayList: [BEAR] } });

    fireEvent.click(screen.getByRole('button', { name: 'PermanentActionBar.block' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Bear' }));

    expect(toggleBlockPick).toHaveBeenCalledWith(2, 9);
  });

  it('activates the only automated ability directly, paying its cost when it has one', () => {
    abilities = [ability([G_MANA])];
    renderBar();

    fireEvent.click(screen.getByRole('button', { name: 'PermanentActionBar.activate' }));

    expect(activateAbility).toHaveBeenCalledWith(
      { cardId: 20, abilityIndex: 1, zone: 'table', payCost: true },
      expect.any(Function),
    );
  });

  it('queries the selected card by id with the board revision, so gained abilities are listed', () => {
    renderBar();

    expect(supportQueries.at(-1)).toEqual([1, true, 'Forest', 20, 'rev-20', { keepStale: true }]);
  });

  it('sends the ability key of a gained ability, such as Urza\'s Saga chapter II', () => {
    abilities = [ability([TWO_MANA, TAP], { index: 0, text: 'Create a Construct token.', abilityKey: 'G:7:0:AB' })];
    renderBar();

    fireEvent.click(screen.getByRole('button', { name: 'PermanentActionBar.activate' }));

    expect(activateAbility).toHaveBeenCalledWith(
      { cardId: 20, abilityIndex: 0, zone: 'table', abilityKey: 'G:7:0:AB', payCost: true },
      expect.any(Function),
    );
  });

  it.each([
    ['mana X', [X_MANA, TAP]],
    ['loyalty -X', [LOYALTY_MINUS_X]],
  ])('opens the card menu, which asks for X, for %s', (_label, parts) => {
    abilities = [ability(parts)];
    renderBar();

    fireEvent.click(screen.getByRole('button', { name: 'PermanentActionBar.activate' }));

    expect(activateAbility).not.toHaveBeenCalled();
    expect(openSeatCardMenu).toHaveBeenCalledWith(expect.objectContaining({ kind: 'battlefield', cardId: '20' }));
  });

  it('opens the card menu when several abilities are listed', () => {
    abilities = [ability([]), ability([], { index: 2 })];
    renderBar();

    fireEvent.click(screen.getByRole('button', { name: 'PermanentActionBar.activateCount' }));

    expect(openSeatCardMenu).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'battlefield', playerId: 1, cardId: '20' }),
    );
  });

  it('opens the battlefield card menu at the card from More', () => {
    renderBar();

    fireEvent.click(screen.getByRole('button', { name: 'PermanentActionBar.more' }));

    expect(openSeatCardMenu).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'battlefield', playerId: 1, cardId: '20' }),
    );
  });

  it.each([
    ['a multi-selection', { seat: { selection: { zone: 'battlefield', ids: new Set(['20', '21']) } } }],
    ['an opponent seat', { seat: { isSelf: false } }],
    ['a read-only game', { readOnly: true }],
    ['a mobile viewport', { viewport: MOBILE_VIEWPORT }],
    ['a coarse pointer', { viewport: { ...DESKTOP_VIEWPORT, isCoarsePointer: true } }],
  ])('renders nothing for %s', (_, options) => {
    renderBar(options);
    expect(screen.queryByTestId('permanent-action-bar')).not.toBeInTheDocument();
  });

  it('consumes Escape while its menu is open, keeping the game selection', () => {
    combat = { ...emptyCombat(), canDeclare: true, opponents: [{ id: 2, name: 'Bob' }] };
    const selection = vi.fn(() => true);
    escapeUnregisters.push(registerEscape(ESCAPE_SELECTION, selection));
    renderBar({ seat: { battlefieldDisplayList: [BEAR] } });
    fireEvent.click(screen.getByRole('button', { name: 'PermanentActionBar.attack' }));

    const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    fireEvent(screen.getByTestId('permanent-action-bar'), escape);

    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(escape.defaultPrevented).toBe(true);
    expect(selection).not.toHaveBeenCalled();
  });

  it('leaves Escape to the game stack when no menu is open', () => {
    const selection = vi.fn(() => true);
    escapeUnregisters.push(registerEscape(ESCAPE_SELECTION, selection));
    renderBar();

    fireEvent.keyDown(screen.getByTestId('permanent-action-bar'), { key: 'Escape' });

    expect(selection).toHaveBeenCalledTimes(1);
  });

  it('keeps the bar within the viewport for a card near the right edge', () => {
    setWindowSize(800, 600);
    renderBar({ cardRect: { left: 760, top: 300, width: 100, height: 140 } });

    const bar = screen.getByTestId('permanent-action-bar');
    expect(parseFloat(bar.style.left)).toBeGreaterThanOrEqual(8);
    expect(parseFloat(bar.style.left)).toBeLessThanOrEqual(800 - 8);
  });

  it('disables Activate while keeping Tap unlocked during arrow targeting', () => {
    setTargetingMode(1, 'arrow');
    abilities = [ability([G_MANA])];
    renderBar();

    const activateBtn = screen.getByRole('button', { name: 'PermanentActionBar.activate' });
    const tapBtn = screen.getByRole('button', { name: 'PermanentActionBar.tap' });
    expect(activateBtn).toBeDisabled();
    expect(activateBtn).toHaveAttribute('title', 'CardMenu.targetingLocked');
    expect(tapBtn).not.toBeDisabled();

    fireEvent.click(tapBtn);
    expect(toggleTapped).toHaveBeenCalledOnce();
    expect(activateAbility).not.toHaveBeenCalled();
  });
});
