import { render, screen, waitFor } from '@testing-library/react';
import type { CardSupport } from '@autotrice/sockatrice';

const state = vi.hoisted(() => ({ game: undefined as unknown }));
vi.mock('@app/store', () => ({
  useAppSelector: (fn: (s: unknown) => unknown) => fn({ games: { games: { 3: state.game } } }),
}));

import { WebClientContext } from '@autotrice/data/react';
import CardSupportBadge, { CardSupportPill, supportsCardSupportQuery } from './CardSupportBadge';

const verdict = (status: CardSupport['status'], reasons: string[] = [], summary = ''): CardSupport =>
  ({ status, reasons, summary, faceNames: [], abilities: [], altCosts: [] });

function renderBadge(query: ReturnType<typeof vi.fn>, faceName?: string) {
  const client = { request: { game: { queryCardSupport: query } } } as never;
  return render(
    <WebClientContext value={client}>
      <CardSupportBadge gameId={3} cardName="Some Card" faceName={faceName} />
    </WebClientContext>,
  );
}

describe('supportsCardSupportQuery', () => {
  it('reads bit 10 of rules_capabilities', () => {
    expect(supportsCardSupportQuery(undefined)).toBe(false);
    expect(supportsCardSupportQuery(0n)).toBe(false);
    expect(supportsCardSupportQuery(1n << 9n)).toBe(false);
    expect(supportsCardSupportQuery(1n << 10n)).toBe(true);
    expect(supportsCardSupportQuery((1n << 10n) | 3n)).toBe(true);
  });
});

describe('CardSupportPill', () => {
  it.each([
    ['automated', 'CardPreviewPane.supportAutomated'],
    ['partial', 'CardPreviewPane.supportPartial'],
    ['manual', 'CardPreviewPane.supportManual'],
    ['no_script', 'CardPreviewPane.supportManual'],
  ] as const)('%s shows %s', (status, label) => {
    render(<CardSupportPill support={verdict(status)} />);
    const pill = screen.getByTestId('card-support-pill');
    expect(pill).toHaveTextContent(label);
    expect(pill).toHaveAttribute('data-status', status);
  });

  it('puts the summary and reasons in the hover title', () => {
    render(<CardSupportPill support={verdict('partial', ['api:Tap', 'trigger:Attacks'], '1 of 3 abilities automated')} />);
    expect(screen.getByTestId('card-support-pill'))
      .toHaveAttribute('title', '1 of 3 abilities automated\napi:Tap\ntrigger:Attacks');
  });

  it('shows scoped-veto partial cards (e.g. Evendo, Waking Haven) as partly automated with static warning', () => {
    const evendoVerdict = verdict(
      'partial',
      ['static-param:Continuous.Station'],
      '1 of 1 abilities are automated; unsupported static/replacement stays manual',
    );
    render(<CardSupportPill support={evendoVerdict} />);
    const pill = screen.getByTestId('card-support-pill');
    expect(pill).toHaveAttribute('data-status', 'partial');
    expect(pill).toHaveTextContent('CardPreviewPane.supportPartial');
    expect(pill.className).toContain('text-amber-300');
    expect(pill).toHaveAttribute(
      'title',
      '1 of 1 abilities are automated; unsupported static/replacement stays manual\nstatic-param:Continuous.Station',
    );
    expect(pill).toHaveAttribute(
      'aria-label',
      'CardPreviewPane.supportPartial: 1 of 1 abilities are automated; unsupported static/replacement stays manual, '
      + 'static-param:Continuous.Station',
    );
  });

  it('explains a missing script on hover', () => {
    render(<CardSupportPill support={verdict('no_script')} />);
    expect(screen.getByTestId('card-support-pill')).toHaveAttribute('title', 'CardPreviewPane.supportNoScript');
  });

  it('has no title for a fully automated card without reasons', () => {
    render(<CardSupportPill support={verdict('automated')} />);
    expect(screen.getByTestId('card-support-pill')).not.toHaveAttribute('title');
  });
});

describe('CardSupportBadge', () => {
  it('queries the server and shows the verdict when the server advertises the query', async () => {
    state.game = { info: { rulesCapabilities: 1n << 10n } };
    const query = vi.fn().mockResolvedValue(verdict('partial', ['api:Tap']));
    renderBadge(query, 'Back Face');
    expect(query).toHaveBeenCalledWith(3, { cardName: 'Some Card', faceName: 'Back Face' });
    await waitFor(() => expect(screen.getByTestId('card-support-pill')).toHaveAttribute('data-status', 'partial'));
  });

  it('stays silent on servers without the capability bit', () => {
    state.game = { info: { rulesCapabilities: 0n } };
    const query = vi.fn();
    const { container } = renderBadge(query);
    expect(query).not.toHaveBeenCalled();
    expect(container).toBeEmptyDOMElement();
  });

  it('stays silent in replays', () => {
    state.game = { replay: true, info: { rulesCapabilities: 1n << 10n } };
    const query = vi.fn();
    renderBadge(query);
    expect(query).not.toHaveBeenCalled();
  });

  it('shows nothing when the query fails', async () => {
    state.game = { info: { rulesCapabilities: 1n << 10n } };
    const query = vi.fn().mockResolvedValue(null);
    const { container } = renderBadge(query);
    await waitFor(() => expect(query).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });
});
