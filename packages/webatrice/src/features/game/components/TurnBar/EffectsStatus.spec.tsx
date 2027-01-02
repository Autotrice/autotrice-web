import { create } from '@bufbuild/protobuf';
import { fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  EffectStaticInfoSchema,
  EffectStaticInfo_DutyWhen,
  EffectStaticInfo_Kind,
  type EffectStaticInfo,
} from '@autotrice/sockatrice/generated';

import { createMockWebClient, renderWithProviders } from '../../../../__test-utils__';
import { buildSeatGameState, type SeatGameSpec } from '../../__test-utils__/seatFixtures';
import { createCardPreviewStore, type CardPreviewStore } from '../ui/CardPreviewContext';
import { GameIdProvider } from '../ui/GameIdContext';
import EffectsStatus from './EffectsStatus';

const SPEC: SeatGameSpec = {
  localPlayerId: 1,
  seats: [
    { playerId: 1, name: 'Alice' },
    { playerId: 2, name: 'Bob' },
  ],
};

function renderEffects(effects?: string[], previewStore?: CardPreviewStore, effectStaticDetails?: EffectStaticInfo[]) {
  const preloadedState = buildSeatGameState(SPEC);
  preloadedState.games.games[1].effects = effects;
  preloadedState.games.games[1].effectStaticDetails = effectStaticDetails;
  return renderWithProviders(
    <GameIdProvider value={1}>
      <EffectsStatus />
    </GameIdProvider>,
    { preloadedState, webClient: createMockWebClient(), previewStore },
  );
}

async function openEffects() {
  await userEvent.click(screen.getByTestId('effects-status'));
  return screen.getByRole('menu', { name: 'Lasting effects in force' });
}

function source(text: string): HTMLElement {
  const element = [...document.querySelectorAll<HTMLElement>('[data-effect-source]')]
    .find((candidate) => candidate.textContent === text);
  if (!element) {
    throw new Error(`no effect source "${text}"`);
  }
  return element;
}

describe('EffectsStatus', () => {
  it('renders nothing while no effect is in force', () => {
    renderEffects(undefined);
    expect(screen.queryByTestId('effects-status')).not.toBeInTheDocument();
  });

  it('shows the count, and lists every line when opened', async () => {
    const lines = [
      'Emblem — Elspeth, Sun\'s Champion: Creatures you control get +2/+2 and have flying.',
      'Giant Growth: Test Bear gets +3/+3 until end of turn.',
    ];
    renderEffects(lines);
    const chip = screen.getByTestId('effects-status');
    expect(chip).toHaveTextContent('2 effects');
    expect(chip).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(chip);
    const menu = screen.getByRole('menu', { name: 'Lasting effects in force' });
    for (const line of lines) {
      expect(menu).toHaveTextContent(line);
    }
    expect(chip).toHaveAttribute('aria-expanded', 'true');
  });

  it('says "1 effect" for a single line', () => {
    renderEffects(['Emblem — Test: something.']);
    expect(screen.getByTestId('effects-status')).toHaveTextContent('1 effect');
  });

  it('renders each source in its own span with the description after it', async () => {
    renderEffects([
      'Giant Growth: Test Bear gets +3/+3.',
      'Emblem — Elspeth: Creatures you control get +2/+2.',
    ]);
    await openEffects();
    expect([...document.querySelectorAll('[data-effect-source]')].map((element) => element.textContent))
      .toEqual(['Emblem — Elspeth', 'Giant Growth']);
    expect(screen.getByText(/: Test Bear gets \+3\/\+3\./)).toBeInTheDocument();
    expect(screen.getByText(/: Creatures you control get \+2\/\+2\./)).toBeInTheDocument();
  });

  it('previews a hovered source and clears it when the pointer leaves', async () => {
    const preview = createCardPreviewStore();
    renderEffects(['Giant Growth: Test Bear gets +3/+3.'], preview);
    await openEffects();
    fireEvent.mouseEnter(source('Giant Growth'));
    expect(preview.getPreviewCard()).toEqual({ name: 'Giant Growth' });
    fireEvent.mouseLeave(source('Giant Growth'));
    expect(preview.getPreviewCard()).toBeNull();
  });

  it('previews a focused source and clears it on blur', async () => {
    const preview = createCardPreviewStore();
    renderEffects(['Giant Growth: Test Bear gets +3/+3.'], preview);
    await openEffects();
    source('Giant Growth').focus();
    expect(preview.getPreviewCard()).toEqual({ name: 'Giant Growth' });
    source('Giant Growth').blur();
    expect(preview.getPreviewCard()).toBeNull();
  });

  it('never previews an emblem source', async () => {
    const preview = createCardPreviewStore();
    renderEffects([
      'Emblem — Elspeth: Creatures you control get +2/+2.',
      'Giant Growth: Test Bear gets +3/+3.',
    ], preview);
    await openEffects();
    fireEvent.mouseEnter(source('Emblem — Elspeth'));
    fireEvent.focus(source('Emblem — Elspeth'));
    expect(preview.getPreviewCard()).toBeNull();
  });

  it('does not clear another source\'s preview when a row that never set it is left', async () => {
    const preview = createCardPreviewStore();
    renderEffects([
      'Giant Growth: Test Bear gets +3/+3.',
      'Emblem — Elspeth: Creatures you control get +2/+2.',
    ], preview);
    await openEffects();
    fireEvent.mouseEnter(source('Giant Growth'));
    fireEvent.mouseLeave(source('Emblem — Elspeth'));
    expect(preview.getPreviewCard()).toEqual({ name: 'Giant Growth' });
  });

  it('opens the card info of a clicked source', async () => {
    const preview = createCardPreviewStore();
    const showCardInfo = vi.spyOn(preview, 'showCardInfo');
    renderEffects(['Giant Growth: Test Bear gets +3/+3.'], preview);
    await openEffects();
    fireEvent.click(source('Giant Growth'));
    expect(showCardInfo).toHaveBeenCalledWith({ name: 'Giant Growth' });
    expect(preview.getCardInfoRequest()).toEqual({ card: { name: 'Giant Growth' } });
  });

  it('still renders a line without a ": " separator', async () => {
    renderEffects(['Fog Bank']);
    await openEffects();
    expect(source('Fog Bank')).toBeInTheDocument();
    expect(screen.getByTestId('effects-status')).toHaveTextContent('1 effect');
  });

  it('keeps the chip count and the full title unchanged', () => {
    const lines = ['Giant Growth: Test Bear gets +3/+3.', 'A: B: C'];
    renderEffects(lines);
    const chip = screen.getByTestId('effects-status');
    expect(chip).toHaveTextContent('2 effects');
    expect(chip).toHaveAttribute('title', lines.join('\n'));
  });

  it('renders one source row for several lines of one source, keeping every description', async () => {
    renderEffects(['Giant Growth: Test Bear gets +3/+3.', 'Giant Growth: Test Bear gains trample.']);
    await openEffects();
    expect([...document.querySelectorAll('[data-effect-source]')].map((element) => element.textContent))
      .toEqual(['Giant Growth']);
    expect(screen.getByText(/Test Bear gets \+3\/\+3\./)).toBeInTheDocument();
    expect(screen.getByText(/Test Bear gains trample\./)).toBeInTheDocument();
  });

  it('renders an emblem sent second first, marked as an emblem and without a preview', async () => {
    const preview = createCardPreviewStore();
    renderEffects([
      'Giant Growth: Test Bear gets +3/+3.',
      'Emblem — Elspeth: Creatures you control get +2/+2.',
    ], preview);
    await openEffects();
    expect([...document.querySelectorAll('[data-effect-source]')].map((element) => element.textContent))
      .toEqual(['Emblem — Elspeth', 'Giant Growth']);
    const emblemRow = document.querySelector<HTMLElement>('[data-effect-emblem]')!;
    expect(emblemRow).toHaveTextContent('Emblem — Elspeth');
    fireEvent.mouseEnter(source('Emblem — Elspeth'));
    fireEvent.focus(source('Emblem — Elspeth'));
    expect(preview.getPreviewCard()).toBeNull();
  });

  it('labels an until-end-of-turn effect with its duration and a permanent effect with none', async () => {
    renderEffects([
      'Giant Growth: Test Bear gets +3/+3 until end of turn.',
      'Emblem — Elspeth: Creatures you control get +2/+2.',
    ]);
    await openEffects();
    const pump = source('Giant Growth').closest<HTMLElement>('[role="menuitem"]')!;
    expect(pump.querySelector('[data-effect-duration]')).toHaveTextContent('End of turn');
    const anthem = source('Emblem — Elspeth').closest<HTMLElement>('[role="menuitem"]')!;
    expect(anthem.querySelector('[data-effect-duration]')).toBeNull();
  });

  it('uses typed effect_static_details for colon names, lookupName, authoritative emblem state, and duty timing', async () => {
    const preview = createCardPreviewStore();
    renderEffects(
      [
        'Circle of Protection: Red: Prevent the next 1 damage.',
        'Combat fog: Prevent all combat damage.',
        'Emblem Maker: Creatures get +1/+1.',
        'Elspeth: Creatures you control get +2/+2.',
        'Sneak Attack: Sacrifice Bear.',
      ],
      preview,
      [
        create(EffectStaticInfoSchema, {
          kind: EffectStaticInfo_Kind.STATIC,
          sourceCardName: 'Circle of Protection: Red',
        }),
        create(EffectStaticInfoSchema, {
          kind: EffectStaticInfo_Kind.COMBAT_FOG,
          sourceCardName: 'Fog',
        }),
        create(EffectStaticInfoSchema, {
          kind: EffectStaticInfo_Kind.STATIC,
          sourceCardName: 'Emblem Maker',
        }),
        create(EffectStaticInfoSchema, {
          kind: EffectStaticInfo_Kind.EMBLEM,
          sourceCardName: 'Elspeth',
        }),
        create(EffectStaticInfoSchema, {
          kind: EffectStaticInfo_Kind.END_STEP_DUTY,
          sourceCardName: 'Sneak Attack',
          dutyWhen: EffectStaticInfo_DutyWhen.WHEN_NEXT_END_STEP,
        }),
      ],
    );
    await openEffects();
    expect([...document.querySelectorAll('[data-effect-source]')].map((element) => element.textContent))
      .toEqual(['Elspeth', 'Circle of Protection: Red', 'Combat fog', 'Emblem Maker', 'Sneak Attack']);

    fireEvent.mouseEnter(source('Elspeth'));
    expect(preview.getPreviewCard()).toBeNull();

    fireEvent.mouseEnter(source('Circle of Protection: Red'));
    expect(preview.getPreviewCard()).toEqual({ name: 'Circle of Protection: Red' });

    fireEvent.mouseEnter(source('Combat fog'));
    expect(preview.getPreviewCard()).toEqual({ name: 'Fog' });
    expect(source('Combat fog')).toHaveAttribute('title', 'Look up Fog');

    fireEvent.mouseEnter(source('Emblem Maker'));
    expect(preview.getPreviewCard()).toEqual({ name: 'Emblem Maker' });

    const dutyRow = source('Sneak Attack').closest<HTMLElement>('[role="menuitem"]')!;
    expect(dutyRow.querySelector('[data-effect-duration]')).toHaveTextContent('End of turn');
    expect(dutyRow.querySelector('[data-effect-kind="endStepDuty"]')).toBeInTheDocument();

    const staticRow = source('Circle of Protection: Red').closest<HTMLElement>('[role="menuitem"]')!;
    expect(staticRow.querySelector('[data-effect-duration]')).toBeNull();
    expect(staticRow.querySelector('[data-effect-kind="static"]')).toBeInTheDocument();
  });
});
