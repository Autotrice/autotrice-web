import { create } from '@bufbuild/protobuf';
import { act, fireEvent, screen } from '@testing-library/react';
import { ZoneName } from '@autotrice/sockatrice';
import {
  ServerInfo_CardSchema,
  ServerInfo_Prompt_Kind,
  ServerInfo_PromptSchema,
  ServerInfo_Zone_ZoneType,
} from '@autotrice/sockatrice/generated';

import { games } from '@autotrice/data';
import { createMockWebClient, renderWithProviders } from '../../../../__test-utils__';
import { buildSeatGameState } from '../../__test-utils__/seatFixtures';
import ServerPromptBanner from '../../components/TurnBar/ServerPromptBanner';
import { GameIdProvider } from '../../components/ui/GameIdContext';
import ServerPromptDialog, { promptCardColumns } from './ServerPromptDialog';
import { useTypeChoiceOrder } from './useTypeChoiceOrder';

vi.mock('./useTypeChoiceOrder', () => ({ useTypeChoiceOrder: vi.fn(() => new Map<string, number>()) }));

type PromptInit = Parameters<typeof create<typeof ServerInfo_PromptSchema>>[1];

function renderPrompt(
  init: PromptInit,
  options: {
    localPlayerId?: number;
    judge?: boolean;
    mutateState?: (state: ReturnType<typeof buildSeatGameState>) => void;
  } = {},
) {
  const preloadedState = buildSeatGameState({
    localPlayerId: options.localPlayerId ?? 1,
    seats: [{ playerId: 1, name: 'Alice' }, { playerId: 2, name: 'Bob' }],
  });
  options.mutateState?.(preloadedState);
  const game = preloadedState.games.games[1];
  game.judge = options.judge ?? false;
  game.serverPrompt = {
    prompt: create(ServerInfo_PromptSchema, {
      promptId: 7, casterPlayerId: 1, responderPlayerId: 1, sourceCardName: 'Test Charm', ...init,
    }),
    timeReceived: Date.now(),
  };
  const webClient = createMockWebClient();
  renderWithProviders(
    <GameIdProvider value={1}><ServerPromptDialog /><ServerPromptBanner /></GameIdProvider>,
    { preloadedState, webClient },
  );
  return webClient.request.game;
}

function renderPromptWithStore(init: PromptInit) {
  const preloadedState = buildSeatGameState({
    localPlayerId: 1,
    seats: [{ playerId: 1, name: 'Alice' }, { playerId: 2, name: 'Bob' }],
  });
  preloadedState.games.games[1].serverPrompt = {
    prompt: create(ServerInfo_PromptSchema, {
      promptId: 7, casterPlayerId: 1, responderPlayerId: 1, sourceCardName: 'Test Charm', ...init,
    }),
    timeReceived: Date.now(),
  };
  return renderWithProviders(
    <GameIdProvider value={1}><ServerPromptDialog /></GameIdProvider>,
    { preloadedState, webClient: createMockWebClient() },
  );
}

const options = (...labels: string[]) => labels.map((label) => ({ label }));

describe('ServerPromptDialog', () => {
  describe('View board', () => {
    const confirm = { kind: ServerInfo_Prompt_Kind.CONFIRM, text: 'Pay 2?', options: options('Yes', 'No') };

    it('minimises to a chip, keeps the prompt pending, and the chip restores it', () => {
      const game = renderPrompt(confirm);
      fireEvent.click(screen.getByRole('button', { name: 'MinimisablePopup.viewBoard' }));
      const dialog = screen.getByRole('dialog', { hidden: true, name: 'Test Charm: your choice' });
      expect(dialog.parentElement).toHaveStyle({ display: 'none' });
      expect(screen.getByTestId('popup-minimised-chip')).toHaveTextContent('Test Charm: your choice');
      expect(game.promptResponse).not.toHaveBeenCalled();
      fireEvent.click(screen.getByTestId('popup-minimised-chip'));
      expect(screen.queryByTestId('popup-minimised-chip')).toBeNull();
      expect(screen.getByRole('dialog', { name: 'Test Charm: your choice' })).toHaveFocus();
    });

    it('keeps the countdown on the minimised chip', () => {
      renderPrompt({ ...confirm, secondsLeft: 90 });
      expect(screen.getByTestId('server-prompt-countdown')).toHaveTextContent('90 seconds left');
      fireEvent.click(screen.getByRole('button', { name: 'MinimisablePopup.viewBoard' }));
      expect(screen.getByTestId('popup-chip-detail')).toHaveTextContent('90 seconds left');
    });

    it('Escape minimises a required prompt without answering or cancelling it, and again restores it', () => {
      const game = renderPrompt(confirm);
      fireEvent.keyDown(window, { key: 'Escape' });
      expect(screen.getByTestId('popup-minimised-chip')).toBeInTheDocument();
      expect(game.promptResponse).not.toHaveBeenCalled();
      fireEvent.keyDown(window, { key: 'Escape' });
      expect(screen.queryByTestId('popup-minimised-chip')).toBeNull();
      expect(game.promptResponse).not.toHaveBeenCalled();
    });

    it('reopens when a later step of the same prompt arrives', () => {
      const multi = { ...confirm, step: 1, stepCount: 2 };
      const preloaded = renderPromptWithStore(multi);
      fireEvent.click(screen.getByRole('button', { name: 'MinimisablePopup.viewBoard' }));
      expect(screen.getByTestId('popup-minimised-chip')).toBeInTheDocument();
      act(() => {
        preloaded.store.dispatch(games.Actions.serverPromptReceived({
          gameId: 1,
          prompt: create(ServerInfo_PromptSchema, {
            promptId: 7, casterPlayerId: 1, responderPlayerId: 1, sourceCardName: 'Test Charm', ...multi, step: 2,
          }),
          timeReceived: Date.now(),
        }));
      });
      expect(screen.queryByTestId('popup-minimised-chip')).toBeNull();
      expect(screen.getByRole('dialog', { name: 'Test Charm: your choice' })).toBeVisible();
    });

    it('reopens when a new prompt arrives', () => {
      const preloaded = renderPromptWithStore(confirm);
      fireEvent.click(screen.getByRole('button', { name: 'MinimisablePopup.viewBoard' }));
      expect(screen.getByTestId('popup-minimised-chip')).toBeInTheDocument();
      act(() => {
        preloaded.store.dispatch(games.Actions.serverPromptReceived({
          gameId: 1,
          prompt: create(ServerInfo_PromptSchema, {
            promptId: 8, casterPlayerId: 1, responderPlayerId: 1, sourceCardName: 'Other Charm', ...confirm,
          }),
          timeReceived: Date.now(),
        }));
      });
      expect(screen.queryByTestId('popup-minimised-chip')).toBeNull();
      expect(screen.getByRole('dialog', { name: 'Other Charm: your choice' })).toBeVisible();
    });
  });

  it('answers a CONFIRM with the index of the clicked option', () => {
    const game = renderPrompt({ kind: ServerInfo_Prompt_Kind.CONFIRM, text: 'Pay 2?', options: options('Yes', 'No') });
    expect(screen.getByText('Pay 2?')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'No' }));
    expect(game.promptResponse).toHaveBeenCalledWith(1, { promptId: 7, option: [1] });
  });

  it('cancels the prompt', () => {
    const game = renderPrompt({ kind: ServerInfo_Prompt_Kind.CONFIRM, options: options('Yes', 'No') });
    fireEvent.click(screen.getAllByRole('button', { name: 'Common.action.cancel' })[0]);
    expect(game.promptResponse).toHaveBeenCalledWith(1, { promptId: 7, cancel: true });
  });

  it('keeps Confirm disabled until a PICK_MODE selection satisfies min/max', () => {
    const game = renderPrompt({ kind: ServerInfo_Prompt_Kind.PICK_MODE, min: 2, max: 2, options: options('A', 'B', 'C') });
    const confirm = screen.getByRole('button', { name: 'Confirm' });
    expect(confirm).toBeDisabled();
    fireEvent.click(screen.getByLabelText('A'));
    expect(confirm).toBeDisabled();
    fireEvent.click(screen.getByLabelText('C'));
    expect(confirm).toBeEnabled();
    // At the maximum a further pick is ignored.
    fireEvent.click(screen.getByLabelText('B'));
    expect(screen.getByLabelText('B')).not.toBeChecked();
    fireEvent.click(confirm);
    expect(game.promptResponse).toHaveBeenCalledWith(1, { promptId: 7, option: [0, 2] });
  });

  it('picks a single player with a radio list', () => {
    const game = renderPrompt({ kind: ServerInfo_Prompt_Kind.PICK_PLAYER, min: 1, max: 1, options: options('Alice', 'Bob') });
    fireEvent.click(screen.getByLabelText('Bob'));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(game.promptResponse).toHaveBeenCalledWith(1, { promptId: 7, option: [1] });
  });

  it('shows an UNLESS_PAY prompt with its cost text and answers pay as option 0', () => {
    const game = renderPrompt({
      kind: ServerInfo_Prompt_Kind.UNLESS_PAY,
      text: 'Pay 2, or the effect of Test Tithe happens?',
      options: options('Pay 2', 'Don\'t pay'),
    });
    expect(screen.getByText('Pay 2, or the effect of Test Tithe happens?')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Pay 2' }));
    expect(game.promptResponse).toHaveBeenCalledWith(1, { promptId: 7, option: [0] });
  });

  it('puts a raw cost in the question and the answers in words, and still answers by position', () => {
    const game = renderPrompt({
      kind: ServerInfo_Prompt_Kind.UNLESS_PAY,
      text: 'Pay Discard<1/Card>, or the effect of Test Tithe happens?',
      options: options('Pay Discard<1/Card>', 'Don\'t pay'),
    });
    expect(screen.getByText('Pay Discard 1 card, or the effect of Test Tithe happens?')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Pay Discard 1 card' }));
    expect(game.promptResponse).toHaveBeenCalledWith(1, { promptId: 7, option: [0] });
  });

  it('answers decline as option 1 for an UNLESS_PAY prompt', () => {
    const game = renderPrompt({
      kind: ServerInfo_Prompt_Kind.UNLESS_PAY,
      text: 'Pay 1 W, or the effect of Test Tax happens?',
      options: options('Pay 1 W', 'Don\'t pay'),
    });
    fireEvent.click(screen.getByRole('button', { name: 'Don\'t pay' }));
    expect(game.promptResponse).toHaveBeenCalledWith(1, { promptId: 7, option: [1] });
  });

  it('shows a text box for a PICK_TEXT prompt without options and keeps the list when it has options', () => {
    renderPrompt({ kind: ServerInfo_Prompt_Kind.PICK_TEXT, text: 'Choose a nonland card name for Pithing Needle' });
    expect(screen.getByTestId('server-prompt-name-input')).toBeInTheDocument();
  });

  it('lists the options of a PICK_TEXT prompt that has them', () => {
    renderPrompt({ kind: ServerInfo_Prompt_Kind.PICK_TEXT, min: 1, max: 1, options: options('Sol Ring', 'Mana Crypt') });
    expect(screen.queryByTestId('server-prompt-name-input')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Mana Crypt')).toBeInTheDocument();
  });

  it('tells the responder to resolve by hand for kinds it cannot show', () => {
    renderPrompt({ kind: 99 as ServerInfo_Prompt_Kind, options: options('x') });
    expect(screen.getByTestId('server-prompt-unsupported')).toBeInTheDocument();
  });

  it('answers an ORDER_CARDS with the option indexes in the order they were clicked', () => {
    const game = renderPrompt({ kind: ServerInfo_Prompt_Kind.ORDER_CARDS, min: 3, max: 3, options: options('A', 'B', 'C') });
    const confirm = screen.getByRole('button', { name: 'Confirm' });
    expect(confirm).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'C' }));
    fireEvent.click(screen.getByRole('button', { name: 'A' }));
    expect(confirm).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'B' }));
    expect(confirm).toBeEnabled();
    fireEvent.click(confirm);
    expect(game.promptResponse).toHaveBeenCalledWith(1, { promptId: 7, option: [2, 0, 1] });
  });

  describe('card art', () => {
    const discover = {
      kind: ServerInfo_Prompt_Kind.PICK_MODE,
      min: 1,
      max: 1,
      options: options('Cast it without paying its mana cost', 'Put it into your hand'),
      text: 'Discover 4: cast Grizzly Bears without paying its mana cost, or put it into your hand?',
    };
    const withExiledBears = (state: ReturnType<typeof buildSeatGameState>) => {
      const exile = state.games!.games![1]!.players[1]!.zones[ZoneName.EXILE]!;
      exile.byId[12] = create(ServerInfo_CardSchema, {
        id: 12, name: 'Grizzly Bears', providerId: '77c6fa74-5543-42ac-9ead-0e890b188e99',
      });
      exile.order = [12];
      exile.cardCount = 1;
    };

    it('shows the Discover offer\'s card from its text when the source is the discovering spell (#1751)', () => {
      renderPrompt(
        { ...discover, sourceCardId: 7, sourceCardName: 'Pantlaza, Sun-Favored' },
        { mutateState: withExiledBears },
      );
      const art = screen.getByTestId('server-prompt-card');
      expect(art).toHaveAttribute('data-card-name', 'Grizzly Bears');
      expect(art.querySelector('img')?.getAttribute('src')).toContain('77c6fa74-5543-42ac-9ead-0e890b188e99');
    });

    it('shows a prompt\'s source card by id when it is not a Discover', () => {
      renderPrompt(
        { kind: ServerInfo_Prompt_Kind.CONFIRM, sourceCardId: 12, sourceCardName: 'Grizzly Bears', options: options('Yes', 'No') },
        { mutateState: withExiledBears },
      );
      const art = screen.getByTestId('server-prompt-card');
      expect(art).toHaveAttribute('data-card-name', 'Grizzly Bears');
      expect(art.querySelector('img')?.getAttribute('src')).toContain('77c6fa74-5543-42ac-9ead-0e890b188e99');
    });

    it('draws no card art when the prompt names no card', () => {
      renderPrompt({ kind: ServerInfo_Prompt_Kind.CONFIRM, sourceCardName: '', options: options('Yes', 'No') });
      expect(screen.queryByTestId('server-prompt-card')).not.toBeInTheDocument();
    });
  });

  describe('pinned footer', () => {
    it('renders Confirm and Cancel together in the footer, outside the scrolling body', () => {
      renderPrompt({ kind: ServerInfo_Prompt_Kind.PICK_MODE, min: 1, max: 1, options: options('A', 'B') });
      const scroll = screen.getByTestId('server-prompt-scroll');
      const footer = screen.getByTestId('server-prompt-footer');
      const confirm = screen.getByRole('button', { name: 'Confirm' });
      const cancel = screen.getAllByRole('button', { name: 'Common.action.cancel' }).find((b) => footer.contains(b));
      expect(scroll).not.toContainElement(confirm);
      expect(footer).toContainElement(confirm);
      expect(cancel).toBeDefined();
      expect(scroll).not.toContainElement(cancel!);
    });
  });

  describe('option filter', () => {
    const many = options(...Array.from({ length: 12 }, (_, i) => `Type ${i}`), 'Zombie');
    const pick = { kind: ServerInfo_Prompt_Kind.PICK_MODE, min: 1, max: 1, options: many };

    it('has no filter box for a short list', () => {
      renderPrompt({ ...pick, options: options('A', 'B', 'C') });
      expect(screen.queryByTestId('server-prompt-filter')).not.toBeInTheDocument();
    });

    it('autofocuses the filter and narrows the options case-insensitively', () => {
      renderPrompt(pick);
      const filter = screen.getByTestId('server-prompt-filter');
      expect(filter).toHaveFocus();
      fireEvent.change(filter, { target: { value: 'ZOMB' } });
      expect(screen.getAllByRole('radio')).toHaveLength(1);
      expect(screen.getByLabelText('Zombie')).toBeInTheDocument();
    });

    it('shows an empty state when nothing matches', () => {
      renderPrompt(pick);
      fireEvent.change(screen.getByTestId('server-prompt-filter'), { target: { value: 'nope' } });
      expect(screen.queryAllByRole('radio')).toHaveLength(0);
      expect(screen.getByText('No option matches that filter.')).toBeInTheDocument();
    });

    it('keeps the selection when it is filtered out of view', () => {
      const game = renderPrompt(pick);
      fireEvent.click(screen.getByLabelText('Type 3'));
      fireEvent.change(screen.getByTestId('server-prompt-filter'), { target: { value: 'zomb' } });
      expect(screen.getByRole('button', { name: 'Confirm' })).toBeEnabled();
      fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
      expect(game.promptResponse).toHaveBeenCalledWith(1, { promptId: 7, option: [3] });
    });

    it('Enter confirms the only match', () => {
      const game = renderPrompt(pick);
      fireEvent.change(screen.getByTestId('server-prompt-filter'), { target: { value: 'zomb' } });
      fireEvent.keyDown(screen.getByTestId('server-prompt-filter'), { key: 'Enter' });
      expect(game.promptResponse).toHaveBeenCalledWith(1, { promptId: 7, option: [12] });
    });

    it('Enter does nothing while several options match', () => {
      const game = renderPrompt(pick);
      fireEvent.change(screen.getByTestId('server-prompt-filter'), { target: { value: 'type' } });
      fireEvent.keyDown(screen.getByTestId('server-prompt-filter'), { key: 'Enter' });
      expect(game.promptResponse).not.toHaveBeenCalled();
    });
  });

  describe('creature type ordering', () => {
    const typePrompt = {
      kind: ServerInfo_Prompt_Kind.PICK_TEXT,
      min: 1,
      max: 1,
      text: 'Choose a creature type',
      options: options('Bird', 'Elf', 'Goblin', 'Merfolk', 'Zombie', 'Cat', 'Dog', 'Bear', 'Snake', 'Wall'),
    };

    beforeEach(() => {
      vi.mocked(useTypeChoiceOrder).mockReturnValue(new Map([['elf', 2]]));
    });

    afterEach(() => {
      vi.mocked(useTypeChoiceOrder).mockReturnValue(new Map());
    });

    it('lists the deck\'s types first and answers with the original index', () => {
      const game = renderPrompt(typePrompt);
      const radios = screen.getAllByRole('radio');
      expect(radios[0]).toHaveAccessibleName('Elf');
      fireEvent.click(radios[0]);
      fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
      expect(game.promptResponse).toHaveBeenCalledWith(1, { promptId: 7, option: [1] });
    });

    it('keeps the filter by label and Enter on the single match\'s original index', () => {
      const game = renderPrompt(typePrompt);
      const filter = screen.getByTestId('server-prompt-filter');
      fireEvent.change(filter, { target: { value: 'goblin' } });
      expect(screen.getAllByRole('radio')).toHaveLength(1);
      fireEvent.keyDown(filter, { key: 'Enter' });
      expect(game.promptResponse).toHaveBeenCalledWith(1, { promptId: 7, option: [2] });
    });
  });

  describe('divide', () => {
    const targets = [{ label: 'Alice', suggested: 2 }, { label: 'Grizzly Bears', suggested: 2 }, { label: 'Bob', suggested: 1 }];
    const divide = { kind: ServerInfo_Prompt_Kind.DIVIDE, min: 1, total: 5, options: targets };

    it('starts at the suggested split and answers the amounts in option order', () => {
      const game = renderPrompt(divide);
      expect(screen.getByLabelText('Alice')).toHaveValue(2);
      expect(screen.getByTestId('server-prompt-divide-progress')).toHaveTextContent('Divided 5 of 5');
      fireEvent.change(screen.getByLabelText('Alice'), { target: { value: '3' } });
      fireEvent.change(screen.getByLabelText('Grizzly Bears'), { target: { value: '1' } });
      fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
      expect(game.promptResponse).toHaveBeenCalledWith(1, { promptId: 7, option: [], amount: [3, 1, 1] });
    });

    it('refuses a split that does not add up to the total', () => {
      const game = renderPrompt(divide);
      fireEvent.change(screen.getByLabelText('Bob'), { target: { value: '2' } });
      expect(screen.getByRole('button', { name: 'Confirm' })).toBeDisabled();
      expect(screen.getByTestId('server-prompt-divide-progress')).toHaveTextContent('Divided 6 of 5');
      expect(game.promptResponse).not.toHaveBeenCalled();
    });

    it('refuses an amount under the minimum even when the sum is right', () => {
      renderPrompt(divide);
      fireEvent.change(screen.getByLabelText('Alice'), { target: { value: '3' } });
      fireEvent.change(screen.getByLabelText('Bob'), { target: { value: '0' } });
      expect(screen.getByTestId('server-prompt-divide-progress')).toHaveTextContent('Divided 5 of 5');
      expect(screen.getByRole('button', { name: 'Confirm' })).toBeDisabled();
    });

    it('treats an empty or non-numeric amount as zero', () => {
      renderPrompt({ ...divide, min: 0 });
      fireEvent.change(screen.getByLabelText('Alice'), { target: { value: '' } });
      expect(screen.getByTestId('server-prompt-divide-progress')).toHaveTextContent('Divided 3 of 5');
    });
  });

  it('answers a PICK_AMOUNTS prompt with per-option bounded amounts', () => {
    const game = renderPrompt({
      kind: ServerInfo_Prompt_Kind.PICK_AMOUNTS,
      text: 'Choose one or more counters to move',
      min: 1,
      max: 5,
      options: [
        { label: '+1/+1', max: 3, suggested: 1 },
        { label: 'oil', max: 2, suggested: 0 },
      ],
    });
    const confirm = screen.getByRole('button', { name: 'Confirm' });
    expect(confirm).toBeEnabled();

    // Clearing below min disables Confirm.
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(confirm).toBeDisabled();

    // Increase +1/+1 to 2 and oil to 1.
    fireEvent.click(screen.getByRole('button', { name: 'Increase +1/+1' }));
    fireEvent.click(screen.getByRole('button', { name: 'Increase +1/+1' }));
    fireEvent.click(screen.getByRole('button', { name: 'Increase oil' }));
    expect(confirm).toBeEnabled();
    fireEvent.click(confirm);
    expect(game.promptResponse).toHaveBeenCalledWith(1, { promptId: 7, option: [], amount: [2, 1] });
  });

  it('clamps an impossible PICK_AMOUNTS minimum to what the options offer', () => {
    const game = renderPrompt({
      kind: ServerInfo_Prompt_Kind.PICK_AMOUNTS,
      min: 3,
      max: 5,
      options: [{ label: 'a', max: 1 }, { label: 'b', max: 1 }],
    });
    expect(screen.getByText(/Choose 2–2 total/)).toBeInTheDocument();
    expect(screen.getByTestId('server-prompt-amounts-clamped'))
      .toHaveTextContent('The server asked for at least 3; only 2 is available.');
    const confirm = screen.getByRole('button', { name: 'Confirm' });
    expect(confirm).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Increase a' }));
    fireEvent.click(screen.getByRole('button', { name: 'Increase b' }));
    expect(confirm).toBeEnabled();
    fireEvent.click(confirm);
    expect(game.promptResponse).toHaveBeenCalledWith(1, { promptId: 7, option: [], amount: [1, 1] });
  });

  it('seeds suggested PICK_AMOUNTS within the total cap', () => {
    renderPrompt({
      kind: ServerInfo_Prompt_Kind.PICK_AMOUNTS,
      min: 1,
      max: 4,
      options: [{ label: 'a', max: 3, suggested: 2 }, { label: 'b', max: 3, suggested: 2 }],
    });
    expect(screen.getByText(/Choose 1–4 total \(4 selected\)/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Confirm' })).toBeEnabled();
  });

  it('treats a PICK_AMOUNTS max of 0 as no cap so every option reaches its max', () => {
    const game = renderPrompt({
      kind: ServerInfo_Prompt_Kind.PICK_AMOUNTS,
      min: 1,
      max: 0,
      options: [{ label: 'a', max: 3 }, { label: 'b', max: 5 }],
    });
    fireEvent.click(screen.getByRole('button', { name: 'All' }));
    expect(screen.getByText(/Choose 1–8 total \(8 selected\)/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Increase a' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Increase b' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(game.promptResponse).toHaveBeenCalledWith(1, { promptId: 7, option: [], amount: [3, 5] });
  });

  it('keeps PICK_AMOUNTS Confirm disabled at total 0 when the minimum is 1', () => {
    renderPrompt({
      kind: ServerInfo_Prompt_Kind.PICK_AMOUNTS,
      min: 1,
      max: 5,
      options: [{ label: 'a', max: 3 }],
    });
    const confirm = screen.getByRole('button', { name: 'Confirm' });
    expect(confirm).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Increase a' }));
    expect(confirm).toBeEnabled();
  });

  it('disables PICK_AMOUNTS Increase at the option max and at the remaining room', () => {
    renderPrompt({
      kind: ServerInfo_Prompt_Kind.PICK_AMOUNTS,
      min: 0,
      max: 2,
      options: [{ label: 'a', max: 1 }, { label: 'b', max: 5 }],
    });
    fireEvent.click(screen.getByRole('button', { name: 'Increase a' }));
    expect(screen.getByRole('button', { name: 'Increase a' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Increase b' }));
    expect(screen.getByRole('button', { name: 'Increase b' })).toBeDisabled();
  });

  it('clamps a typed PICK_AMOUNTS value to the remaining room', () => {
    renderPrompt({
      kind: ServerInfo_Prompt_Kind.PICK_AMOUNTS,
      min: 0,
      max: 3,
      options: [{ label: 'a', max: 5 }, { label: 'b', max: 5 }],
    });
    const inputA = screen.getByLabelText('a');
    const inputB = screen.getByLabelText('b');
    fireEvent.change(inputA, { target: { value: '9' } });
    expect(inputA).toHaveValue(3);
    fireEvent.change(inputB, { target: { value: '9' } });
    expect(inputB).toHaveValue(0);
    fireEvent.change(inputA, { target: { value: '0' } });
    fireEvent.change(inputB, { target: { value: '9' } });
    expect(inputB).toHaveValue(3);
  });

  it('shows other players a banner with cancel for the caster instead of the dialog', () => {
    const game = renderPrompt({ kind: ServerInfo_Prompt_Kind.CONFIRM, responderPlayerId: 2 });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByTestId('server-prompt-banner')).toHaveTextContent('Waiting for Bob to choose for Test Charm');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel resolve' }));
    expect(game.promptResponse).toHaveBeenCalledWith(1, { promptId: 7, cancel: true });
  });

  it('shows a countdown from seconds_left', () => {
    renderPrompt({ kind: ServerInfo_Prompt_Kind.CONFIRM, secondsLeft: 90, options: options('Yes') });
    expect(screen.getByTestId('server-prompt-countdown')).toHaveTextContent('90 seconds left');
  });

  describe('library search', () => {
    const library = ['Plains', 'Forest', 'Island'].map((label, i) => ({ label, zoneName: 'deck', cardId: i * 7 }));
    const search = { kind: ServerInfo_Prompt_Kind.PICK_CARDS, min: 0, max: 1, options: library };

    it('lists the candidates by name, filters them and answers with the picked index', () => {
      const game = renderPrompt(search);
      expect(screen.getByTestId('server-prompt-library-search')).toBeInTheDocument();
      fireEvent.change(screen.getByLabelText('Filter by name'), { target: { value: 'isl' } });
      expect(screen.queryByLabelText('Plains')).not.toBeInTheDocument();
      fireEvent.click(screen.getByLabelText('Island'));
      fireEvent.click(screen.getByRole('button', { name: 'Take card' }));
      expect(game.promptResponse).toHaveBeenCalledWith(1, { promptId: 7, option: [2] });
    });

    it('marks a card the server could not check', () => {
      const card = { id: 3, name: 'Sisters of the Undead' };
      const game = renderPrompt({
        ...search,
        options: [...library, { label: 'Sisters of the Undead (not checked)', zoneName: 'deck', cardId: 3, card }],
      });
      expect(screen.getAllByText('(not checked)')).toHaveLength(1);
      fireEvent.click(screen.getByLabelText('Sisters of the Undead (not checked)'));
      fireEvent.click(screen.getByRole('button', { name: 'Take card' }));
      expect(game.promptResponse).toHaveBeenCalledWith(1, { promptId: 7, option: [3] });
    });

    it('lets the searcher find nothing', () => {
      const game = renderPrompt(search);
      fireEvent.click(screen.getByRole('button', { name: 'Find nothing' }));
      expect(game.promptResponse).toHaveBeenCalledWith(1, { promptId: 7, option: [] });
    });

    describe.each([
      ['Scry', 'Move to bottom'],
      ['Surveil', 'Move to graveyard'],
    ])('%s', (word, moveLabel) => {
      const look = {
        ...search,
        max: 3,
        text: `${word} 3: choose any cards to put somewhere`,
        options: ['Plains', 'Forest', 'Island'].map((label, i) => ({ label, zoneName: 'deck', cardId: i })),
      };

      it('sends the selected cards with the move button', () => {
        const game = renderPrompt(look);
        expect(screen.queryByRole('button', { name: 'Take card' })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Find nothing' })).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: moveLabel })).toBeDisabled();
        fireEvent.click(screen.getByLabelText('Island'));
        fireEvent.click(screen.getByLabelText('Plains'));
        fireEvent.click(screen.getByRole('button', { name: moveLabel }));
        expect(game.promptResponse).toHaveBeenCalledWith(1, { promptId: 7, option: [2, 0] });
      });

      it('leaves everything on top with the other button', () => {
        const game = renderPrompt(look);
        fireEvent.click(screen.getByLabelText('Forest'));
        fireEvent.click(screen.getByRole('button', { name: 'Leave on top' }));
        expect(game.promptResponse).toHaveBeenCalledWith(1, { promptId: 7, option: [] });
      });

      it('keeps the cards in library order', () => {
        renderPrompt(look);
        const names = screen.getAllByRole('button', { pressed: false }).map((b) => b.getAttribute('aria-label'));
        expect(names.slice(0, 3)).toEqual(['Plains', 'Forest', 'Island']);
      });
    });

    it('keeps the generic card picker for cards outside the library', () => {
      renderPrompt({ ...search, options: [{ label: 'Plains', zoneName: 'hand', cardId: 1 }] });
      expect(screen.queryByTestId('server-prompt-library-search')).not.toBeInTheDocument();
      expect(screen.getByTestId('server-prompt-cards')).toBeInTheDocument();
    });
  });

  describe('player options', () => {
    const mixed = {
      kind: ServerInfo_Prompt_Kind.PICK_CARDS,
      min: 2,
      max: 2,
      options: [{ label: 'Bob', playerId: 2 }, { label: 'Island', zoneName: 'battlefield', cardId: 5 }, { label: 'Alice', playerId: 1 }],
    };

    it('renders players by name and counts them with cards against min/max', () => {
      const game = renderPrompt(mixed);
      const submit = screen.getByRole('button', { name: 'Confirm' });
      expect(submit).toBeDisabled();
      fireEvent.click(screen.getByTestId('server-prompt-player-2'));
      fireEvent.click(screen.getByLabelText('Island'));
      // At the maximum a third pick is ignored.
      fireEvent.click(screen.getByTestId('server-prompt-player-1'));
      expect(screen.getByTestId('server-prompt-player-1')).toHaveAttribute('aria-pressed', 'false');
      expect(submit).toBeEnabled();
      fireEvent.click(submit);
      expect(game.promptResponse).toHaveBeenCalledWith(1, { promptId: 7, option: [0, 1] });
    });

    it('picks a player by clicking their life block while the prompt is open', () => {
      const game = renderPrompt({ ...mixed, min: 1, max: 1, options: [mixed.options[0]] });
      const seat = document.createElement('div');
      seat.setAttribute('data-arrow-target-kind', 'player');
      seat.setAttribute('data-arrow-target-player-id', '2');
      document.body.appendChild(seat);
      const other = document.createElement('div');
      other.setAttribute('data-arrow-target-kind', 'player');
      other.setAttribute('data-arrow-target-player-id', '9');
      document.body.appendChild(other);
      fireEvent.click(other);
      expect(screen.getByRole('button', { name: 'Confirm' })).toBeDisabled();
      fireEvent.click(seat);
      expect(screen.getByTestId('server-prompt-player-2')).toHaveAttribute('aria-pressed', 'true');
      fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
      expect(game.promptResponse).toHaveBeenCalledWith(1, { promptId: 7, option: [0] });
      seat.remove();
      other.remove();
    });
  });

  describe('Undercity room choice prompt', () => {
    it('shows rich room descriptions, current room badge, and syncs map clicks with confirmation', () => {
      const game = renderPrompt(
        {
          kind: ServerInfo_Prompt_Kind.PICK_MODE,
          min: 1,
          max: 1,
          text: 'Venture into the Undercity',
          options: [
            { label: 'Forge \u2014 Put two +1/+1 counters on target creature.', group: 'dungeon:undercity' },
            { label: 'Lost Well \u2014 Scry 2.', group: 'dungeon:undercity' },
          ],
        },
        {
          mutateState: (state) => {
            const seat1 = state.games.games[1].players[1];
            seat1.zones.command = {
              name: 'command',
              type: ServerInfo_Zone_ZoneType.PublicZone,
              withCoords: false,
              cardCount: 1,
              order: [901],
              byId: {
                901: create(ServerInfo_CardSchema, {
                  id: 901,
                  name: 'Undercity',
                  providerId: '',
                  annotation: 'Room: Secret Entrance',
                }),
              },
              alwaysRevealTopCard: false,
              alwaysLookAtTopCard: false,
            };
          },
        },
      );

      // The real card is shown first; jsdom never loads it, so fall back to the drawn map for these assertions.
      fireEvent.error(screen.getByTestId('undercity-panel-art'));
      expect(screen.getByTestId('undercity-prompt-section')).toBeInTheDocument();
      expect(screen.getByTestId('undercity-current-1')).toBeInTheDocument();
      expect(screen.getAllByText('Put two +1/+1 counters on target creature.')).toHaveLength(2);

      const mapChoice3 = screen.getByTestId('undercity-map-choice-3');
      fireEvent.click(mapChoice3);
      expect(mapChoice3).toHaveAttribute('aria-pressed', 'true');

      fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
      expect(game.promptResponse).toHaveBeenCalledWith(1, { promptId: 7, option: [1] });
    });

    it('previews downstream path and highlights the matching option when hovering a room on the map or list', () => {
      renderPrompt(
        {
          kind: ServerInfo_Prompt_Kind.PICK_MODE,
          min: 1,
          max: 1,
          text: 'Venture into the Undercity',
          options: [
            { label: 'Forge \u2014 Put two +1/+1 counters on target creature.', group: 'dungeon:undercity' },
            { label: 'Lost Well \u2014 Scry 2.', group: 'dungeon:undercity' },
          ],
        },
        {
          mutateState: (state) => {
            const seat1 = state.games.games[1].players[1];
            seat1.zones.command = {
              name: 'command',
              type: ServerInfo_Zone_ZoneType.PublicZone,
              withCoords: false,
              cardCount: 1,
              order: [901],
              byId: {
                901: create(ServerInfo_CardSchema, {
                  id: 901,
                  name: 'Undercity',
                  providerId: '',
                  annotation: 'Room: Secret Entrance',
                }),
              },
              alwaysRevealTopCard: false,
              alwaysLookAtTopCard: false,
            };
          },
        },
      );

      fireEvent.error(screen.getByTestId('undercity-panel-art'));
      const trapRoom = screen.getByTestId('undercity-map-room-4');
      const stashRoom = screen.getByTestId('undercity-map-room-6');
      const mapChoiceForge = screen.getByTestId('undercity-map-choice-2');
      const mapChoiceWell = screen.getByTestId('undercity-map-choice-3');
      const wellOptionItem = screen.getByRole('radio', { name: /Lost Well/ }).closest('li')!;
      const forgeOptionItem = screen.getByRole('radio', { name: /Forge/ }).closest('li')!;

      // Before hovering, both branches from Secret Entrance are reachable.
      expect(trapRoom).toHaveClass('border-accent/45');
      expect(stashRoom).toHaveClass('border-accent/45');
      expect(wellOptionItem).not.toHaveAttribute('data-hovered', 'true');

      // Hovering Lost Well (room 3) on the map highlights its option and narrows the path to Lost Well's branch.
      fireEvent.mouseEnter(mapChoiceWell);
      expect(wellOptionItem).toHaveAttribute('data-hovered', 'true');
      expect(forgeOptionItem).not.toHaveAttribute('data-hovered', 'true');
      expect(stashRoom).toHaveClass('border-accent/45');
      expect(trapRoom).toHaveClass('opacity-75');

      fireEvent.mouseLeave(mapChoiceWell);
      expect(wellOptionItem).not.toHaveAttribute('data-hovered', 'true');
      expect(trapRoom).toHaveClass('border-accent/45');

      // Hovering Forge (option 0) in the list highlights the Forge map button and narrows the path to Forge's branch.
      fireEvent.mouseEnter(forgeOptionItem);
      expect(mapChoiceForge).toHaveClass('border-accent', 'bg-accent/15');
      expect(trapRoom).toHaveClass('border-accent/45');
      expect(stashRoom).toHaveClass('opacity-75');
    });

    it('lets the player pick a legal room on the real card and sends the same response', () => {
      const game = renderPrompt(
        {
          kind: ServerInfo_Prompt_Kind.PICK_MODE,
          min: 1,
          max: 1,
          text: 'Venture into the Undercity',
          options: [
            { label: 'Forge \u2014 Put two +1/+1 counters on target creature.', group: 'dungeon:undercity' },
            { label: 'Lost Well \u2014 Scry 2.', group: 'dungeon:undercity' },
          ],
        },
        {
          mutateState: (state) => {
            state.games.games[1].players[1].zones.command = {
              name: 'command',
              type: ServerInfo_Zone_ZoneType.PublicZone,
              withCoords: false,
              cardCount: 1,
              order: [901],
              byId: {
                901: create(ServerInfo_CardSchema, { id: 901, name: 'Undercity', providerId: '', annotation: 'Room: Secret Entrance' }),
              },
              alwaysRevealTopCard: false,
              alwaysLookAtTopCard: false,
            };
          },
        },
      );

      expect(screen.getByTestId('undercity-hotspot-1')).toHaveAttribute('data-active', 'true');
      expect(screen.getByTestId('undercity-hotspot-2')).toHaveAttribute('data-choosable', 'true');
      expect(screen.getByTestId('undercity-hotspot-4')).not.toHaveAttribute('data-choosable');
      const well = screen.getByTestId('undercity-hotspot-3');
      expect(well.tagName).toBe('BUTTON');
      fireEvent.click(well);
      expect(well).toHaveAttribute('aria-pressed', 'true');
      fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
      expect(game.promptResponse).toHaveBeenCalledWith(1, { promptId: 7, option: [1] });
    });
  });
});

// #629: card prompts open wide enough for their cards in one row; the rest stay compact.
describe('promptCardColumns', () => {
  const card = (id: number) => ({ card: create(ServerInfo_CardSchema, { id, name: `Card ${id}` }), cardId: id });

  it('counts the card options of a pick or an order', () => {
    const cards = [card(1), card(2), card(3)];
    expect(promptCardColumns(create(ServerInfo_PromptSchema, { kind: ServerInfo_Prompt_Kind.PICK_CARDS, options: cards })))
      .toBe(3);
    expect(promptCardColumns(create(ServerInfo_PromptSchema, { kind: ServerInfo_Prompt_Kind.ORDER_CARDS, options: cards })))
      .toBe(3);
  });

  it('leaves out the player options of a pick', () => {
    const player = { playerId: 2, cardId: -1, label: 'Bob' };
    expect(promptCardColumns(create(ServerInfo_PromptSchema, {
      kind: ServerInfo_Prompt_Kind.PICK_CARDS, options: [card(1), player],
    }))).toBe(1);
  });

  it('has none for yes/no, mode and amount prompts', () => {
    for (const kind of [
      ServerInfo_Prompt_Kind.CONFIRM,
      ServerInfo_Prompt_Kind.PICK_MODE,
      ServerInfo_Prompt_Kind.PICK_AMOUNTS,
      ServerInfo_Prompt_Kind.DIVIDE,
    ]) {
      expect(promptCardColumns(create(ServerInfo_PromptSchema, { kind, options: [card(1), card(2)] }))).toBe(0);
    }
  });
});

describe('ServerPromptDialog sizing', () => {
  it('lets the height of a prompt follow its content, up to 85vh', () => {
    renderPrompt({ kind: ServerInfo_Prompt_Kind.CONFIRM, text: 'Shuffle?', options: options('Yes', 'No') });
    const panel = screen.getByRole('dialog', { name: 'Test Charm: your choice' });
    expect(panel.style.height).toBe('');
    expect(panel.style.maxHeight).toBe('85dvh');
    expect(panel.style.width).toBe('520px');
    expect(panel).toHaveClass('resize');
  });

  it('restores the size stored for its kind, clamped to the viewport: card prompts apart from compact ones', () => {
    window.localStorage.setItem('webatrice.serverPromptCards.v2Size', JSON.stringify({ w: 5000, h: 500 }));
    window.localStorage.setItem('webatrice.serverPrompt.v2Size', JSON.stringify({ w: 600, h: 200 }));
    try {
      renderPrompt({
        kind: ServerInfo_Prompt_Kind.PICK_CARDS,
        min: 0,
        max: 1,
        options: [{ card: create(ServerInfo_CardSchema, { id: 3, name: 'Forest' }), cardId: 3 }],
      });
      const panel = screen.getByRole('dialog', { name: 'Test Charm: your choice' });
      expect(panel.style.width).toBe(`${window.innerWidth - 32}px`);
      expect(panel.style.height).toBe('500px');
      expect(panel.style.maxHeight).toBe('100dvh');
    } finally {
      window.localStorage.clear();
    }
  });

  it('opens a compact prompt at its own stored size', () => {
    window.localStorage.setItem('webatrice.serverPromptCards.v2Size', JSON.stringify({ w: 900, h: 500 }));
    window.localStorage.setItem('webatrice.serverPrompt.v2Size', JSON.stringify({ w: 600, h: 200 }));
    try {
      renderPrompt({ kind: ServerInfo_Prompt_Kind.CONFIRM, text: 'Shuffle?', options: options('Yes', 'No') });
      const panel = screen.getByRole('dialog', { name: 'Test Charm: your choice' });
      expect(panel.style.width).toBe('600px');
      expect(panel.style.height).toBe('200px');
    } finally {
      window.localStorage.clear();
    }
  });
});
