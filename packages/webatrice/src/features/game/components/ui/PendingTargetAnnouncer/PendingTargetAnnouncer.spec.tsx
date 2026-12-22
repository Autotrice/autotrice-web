import { render } from '@testing-library/react';
import i18n from 'i18next';
import ICU from 'i18next-icu';
import { I18nextProvider, initReactI18next } from 'react-i18next';
import { ZoneName } from '@autotrice/sockatrice';

import { createPendingPointerStore } from '../../../hooks/pendingPointerStore';
import type { PendingTarget, PendingTargetPicker } from '../../../hooks/usePendingTarget';
import type { ValidTargets } from '../../../hooks/useValidTargets';
import { PendingTargetProvider } from '../PendingTargetContext';
import messages from './PendingTargetAnnouncer.i18n.json';
import PendingTargetAnnouncer from './PendingTargetAnnouncer';

const testI18n = i18n.createInstance();
void testI18n.use(ICU).use(initReactI18next).init({
  lng: 'en-US',
  resources: { 'en-US': { translation: { ...messages } } },
  interpolation: { escapeValue: false },
});

function renderAnnouncer(pending: PendingTarget | null) {
  const picker = {
    pending,
    pointer: createPendingPointerStore(),
  } as PendingTargetPicker;
  const { container } = render(
    <I18nextProvider i18n={testI18n}>
      <PendingTargetProvider value={picker}>
        <PendingTargetAnnouncer />
      </PendingTargetProvider>
    </I18nextProvider>,
  );
  return container.querySelector('[aria-live="polite"]')?.textContent ?? '';
}

const makeTargets = (promptText: string): ValidTargets => ({
  cardKeys: new Set(),
  unknownCardKeys: new Set(),
  playerKeys: new Set(),
  wardCostsByCardKey: new Map(),
  minTargets: 1,
  maxTargets: 1,
  promptText,
  targetZones: [],
  allowDuplicateTargets: false,
});

describe('PendingTargetAnnouncer', () => {
  it('announces nothing when no target is pending', () => {
    expect(renderAnnouncer(null)).toBe('');
  });

  it('announces a single-target pick without prompt text', () => {
    expect(renderAnnouncer({
      kind: 'arrow',
      source: { playerId: 1, zone: ZoneName.STACK, cardId: 1, name: 'Bolt' },
      min: 1,
      max: 1,
      picked: 0,
    })).toContain('Bolt');
  });

  it('includes promptText when present on a single-target pick', () => {
    const text = renderAnnouncer({
      kind: 'arrow',
      source: { playerId: 1, zone: ZoneName.STACK, cardId: 1, name: 'Bolt' },
      min: 1,
      max: 1,
      picked: 0,
      targets: makeTargets('Choose target creature or player'),
    });
    expect(text).toContain('Choose target creature or player');
    expect(text).toContain('Bolt');
  });

  it('includes promptText and progress when present on a multi-target pick', () => {
    const text = renderAnnouncer({
      kind: 'arrow',
      source: { playerId: 1, zone: ZoneName.STACK, cardId: 1, name: 'Arc Trail' },
      min: 2,
      max: 2,
      picked: 1,
      targets: makeTargets('Choose two creatures'),
    });
    expect(text).toContain('Choose two creatures');
    expect(text).toContain('1 chosen');
  });

  it('announces attach picks', () => {
    expect(renderAnnouncer({
      kind: 'attach',
      source: { playerId: 1, zone: ZoneName.TABLE, cardId: 1, name: 'Sword' },
      extraSourceIds: [],
    })).toContain('Sword');
  });
});
