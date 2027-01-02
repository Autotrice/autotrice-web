// Every place that shows a cost shows it in a card's words, preferring C2 ServerInfo_CostPart / ServerInfo_Prose (#856).

import { screen } from '@testing-library/react';
import type { CardAbility, CostPart, GameCommands } from '@autotrice/sockatrice';
import { describe, expect, it, vi } from 'vitest';

import { renderWithProviders, testI18n } from '../../../../../__test-utils__/renderWithProviders';
import { formatHandAbilityLabel } from '../../context-menus/SeatCardMenus/useHandAbilityEntries';
import { abilityRadialOptions } from '../RadialMenu/abilities/abilityRadialOptions';
import radialText from '../RadialMenu/abilities/AbilityRadial.i18n.json';
import landText from '../RadialMenu/lands/LandRadialMana.i18n.json';
import manaText from '../RadialMenu/lands/ManaChoice.i18n.json';
import CastManaDialog from './CastManaDialog';
import { EMPTY_MANA_POOL } from './manaPayment';
import PayCostDialog from './PayCostDialog';
import { manaChoiceDecision, tapAbilityDecision } from './seatChoiceDecisions';

testI18n.addResourceBundle('en-US', 'translation', { ...radialText, ...landText, ...manaText }, true, true);
const t = testI18n.t;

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

const NONE = { w: 0, u: 0, b: 0, r: 0, g: 0, c: 0 };
const plan: GameCommands.PayCostPlan = {
  status: 'forced',
  paid: false,
  cost: '1 B Discard<1/Card>',
  baseCost: '3 B Discard<1/Card>',
  costParts: [
    part({ kind: 'mana', manaShards: ['1', 'B'], raw: '1 B', text: '{1}{B}' }),
    part({ kind: 'discard', amount: 1, selector: 'Card', raw: 'Discard<1/Card>', text: 'Discard a card' }),
  ],
  baseCostParts: [
    part({ kind: 'mana', manaShards: ['3', 'B'], raw: '3 B', text: '{3}{B}' }),
    part({ kind: 'discard', amount: 1, selector: 'Card', raw: 'Discard<1/Card>', text: 'Discard a card' }),
  ],
  commanderTax: 0,
  pool: { ...NONE, b: 2 },
  spend: { ...NONE, b: 2 },
  life: 0,
  shortfall: 0,
  reasons: [],
  issues: ['legacy issue'],
  issueDetails: [{ code: 'mana.note', args: ['coded issue'], text: 'coded issue' }],
  sources: [],
  needsTap: false,
  adjustments: [{ cardId: 9, cardName: 'Medallion', raise: false }],
};

const ability = (over: Partial<CardAbility> = {}): CardAbility => ({
  index: 1,
  text: 'Put your commander into your hand.',
  cost: 'T Sac<1/CARDNAME>',
  costParts: [
    part({ kind: 'tap', raw: 'T', text: '{T}' }),
    part({ kind: 'sacrifice', amount: 1, selector: 'CARDNAME', raw: 'Sac<1/CARDNAME>', text: 'Sacrifice Command Beacon' }),
  ],
  isManaAbility: false,
  isCycling: false,
  zone: 'table',
  abilityKey: '',
  automated: true,
  reason: '',
  ...over,
});

describe('costs in words where they are shown', () => {
  it.each([
    [ability(), '{T}, Sacrifice Command Beacon: Put your commander into your hand.'],
    [ability({ text: '' }), '{T}, Sacrifice Command Beacon'],
    [ability({ text: 'T Sac<1/CARDNAME>: ChangeZone' }), '{T}, Sacrifice Command Beacon: Change zone'],
  ])('labels the pop-out chip and the tap question the same way (%#)', (entry, words) => {
    expect(abilityRadialOptions([entry], t, {}, false, 'Command Beacon')[0].label).toBe(words);
    const handlers = { onChoose: vi.fn(), onDismiss: vi.fn(), onDismissAll: vi.fn() };
    const choice = { cardId: 5, cardName: 'Command Beacon', abilities: [entry] };
    const label = tapAbilityDecision(choice, 1, 1, handlers, t).step.options[0].label;
    expect(label).toBe(words);
  });

  it('words the reason a chip is disabled using the server sentence', () => {
    const [option] = abilityRadialOptions(
      [ability({ automated: false, reason: 'cannot pay exert Command Beacon' })], t, {}, false, 'Command Beacon',
    );
    expect(option.disabledReason).toBe('cannot pay exert Command Beacon');
  });

  it('words a hand ability from costParts', () => {
    expect(formatHandAbilityLabel(ability({
      text: 'Ninjutsu',
      cost: '1 U PayLife<1>',
      costParts: [
        part({ kind: 'mana', manaShards: ['1', 'U'], raw: '1 U', text: '{1}{U}' }),
        part({ kind: 'payLife', amount: 1, raw: 'PayLife<1>', text: 'Pay 1 life' }),
      ],
    }), t, 'Yuriko')).toBe('Ninjutsu ({1}{U}, Pay 1 life)');
  });

  it('humanizes raw sacrifice selectors and prefers sacrificeCostParts text when present', () => {
    const handlers = {
      onChoose: vi.fn(), onChooseForAll: vi.fn(), onUnpick: vi.fn(), onChooseX: vi.fn(), onChooseSacrifice: vi.fn(),
      onChooseSpend: vi.fn(), onDismiss: vi.fn(), onDismissAll: vi.fn(),
    };
    const base = { cardId: '5', cardName: 'Master of Dark Rites', options: ['B' as const], amount: 1 };
    const pick = manaChoiceDecision(
      { ...base, sacrifice: { candidates: [{ cardId: 1, name: 'Bear' }], cost: 'Creature.Other' } }, 1, 1, handlers, t,
    );
    expect(pick.step.caption).toBe('Master of Dark Rites · choose what to sacrifice (another creature)');
    const pickFromParts = manaChoiceDecision(
      {
        ...base,
        sacrifice: {
          candidates: [{ cardId: 1, name: 'Bear' }],
          cost: 'Creature.Other',
          costParts: [part({ kind: 'sacrifice', amount: 1, selector: 'Creature.Other', text: 'Sacrifice a non-Vampire creature' })],
        },
      },
      1,
      1,
      handlers,
      t,
    );
    expect(pickFromParts.step.caption).toBe('Master of Dark Rites · choose what to sacrifice (a non-Vampire creature)');
    const color = manaChoiceDecision(
      { ...base, options: ['B', 'G'], optionDetails: [{ color: 'B', sacrificeCost: 'Artifact;Creature' }] }, 1, 1, handlers, t,
    );
    expect(color.step.options[0].label).toContain('Sacrifice: artifact or creature');
    const colorFromParts = manaChoiceDecision(
      {
        ...base,
        options: ['B', 'G'],
        optionDetails: [{
          color: 'B',
          sacrificeCost: 'Creature.Other',
          sacrificeCostParts: [part({ kind: 'sacrifice', amount: 1, selector: 'Creature.Other', text: 'Sacrifice another creature' })],
        }],
      },
      1,
      1,
      handlers,
      t,
    );
    expect(colorFromParts.step.options[0].label).toContain('Sacrifice: another creature');
    const nounPhrasePick = manaChoiceDecision(
      {
        ...base,
        sacrifice: {
          candidates: [{ cardId: 1, name: 'Bear' }],
          cost: '',
          costParts: [part({ kind: 'sacrifice', amount: 1, selector: 'Creature.Other', text: 'a non-Vampire creature' })],
        },
      },
      1,
      1,
      handlers,
      t,
    );
    expect(nounPhrasePick.step.caption).toBe('Master of Dark Rites · choose what to sacrifice (a non-Vampire creature)');
    const emptyPartsPick = manaChoiceDecision(
      {
        ...base,
        sacrifice: {
          candidates: [{ cardId: 1, name: 'Bear' }],
          cost: '',
          costParts: [part({ kind: 'sacrifice', amount: 1, selector: 'Creature.Other', text: '' })],
        },
      },
      1,
      1,
      handlers,
      t,
    );
    expect(emptyPartsPick.step.caption).toBe('Master of Dark Rites · choose what to sacrifice (permanent)');
    const emptyPartsColor = manaChoiceDecision(
      {
        ...base,
        options: ['B'],
        optionDetails: [{
          color: 'B',
          sacrificeCost: '',
          sacrificeCostParts: [part({ kind: 'sacrifice', amount: 1, selector: 'Creature.Other', text: '' })],
        }],
      },
      1,
      1,
      handlers,
      t,
    );
    expect(emptyPartsColor.step.options[0].label).toBe('Black');
    const selectorTextPick = manaChoiceDecision(
      {
        ...base,
        sacrifice: {
          candidates: [{ cardId: 1, name: 'Bear' }],
          cost: 'Creature.Other',
          costParts: [part({
            kind: 'sacrifice',
            amount: 1,
            selector: 'Creature.Other',
            text: 'Sacrifice another creature',
            selectorText: 'a non-Vampire creature',
          })],
        },
      },
      1,
      1,
      handlers,
      t,
    );
    expect(selectorTextPick.step.caption).toBe('Master of Dark Rites · choose what to sacrifice (a non-Vampire creature)');
    const selectorTextColor = manaChoiceDecision(
      {
        ...base,
        options: ['B'],
        optionDetails: [{
          color: 'B',
          sacrificeCost: 'Creature.Other',
          sacrificeCostParts: [part({
            kind: 'sacrifice',
            amount: 1,
            selector: 'Creature.Other',
            text: 'Sacrifice another creature',
            selectorText: 'a non-Vampire creature',
          })],
        }],
      },
      1,
      1,
      handlers,
      t,
    );
    expect(selectorTextColor.step.options[0].label).toContain('Sacrifice: a non-Vampire creature');
  });

  it('words the cost, coded issues, and alternative cost in the pay panel', () => {
    renderWithProviders(
      <PayCostDialog
        cardName="Snuff Out"
        plan={plan}
        kickerOptions={{ kicker: false, multikicker: false, buyback: false, altCost: true, altCostLabel: 'Alternative cost: Pay 4 life' }}
        onConfirm={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    expect(screen.getByTestId('pay-cost-cost')).toHaveTextContent('{1}{B}, Discard a card');
    expect(screen.getByText('coded issue')).toBeInTheDocument();
    expect(screen.getByTestId('pay-cost-alt-label')).toHaveTextContent('Alternative cost: Pay 4 life');
  });

  it('shows only the mana as symbols in the cast panel, and the rest from costParts', () => {
    renderWithProviders(
      <CastManaDialog
        cardName="Snuff Out"
        faces={[{ label: 'Snuff Out', manaCost: '{3}{B}', isLand: false }]}
        commanderTax={0}
        pool={{ ...EMPTY_MANA_POOL, B: 2 }}
        serverPlan={plan}
        onPayAndCast={vi.fn()}
        onCastFree={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    expect(screen.getByTestId('cast-mana-cost').children).toHaveLength(2);
    expect(screen.getByTestId('cast-mana-cost-parts')).toHaveTextContent('Discard a card');
    expect(screen.getByTestId('cast-mana-base-cost')).toHaveTextContent('{3}{B}, Discard a card');
  });
});
