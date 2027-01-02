import { act, fireEvent, render, screen } from '@testing-library/react';

import { getSettings, settingsStore } from '../../../../../hooks/useSettings';

import { useHighlightedAbilitySource } from '../abilitySourceHighlight';
import { CardPreviewProvider, createCardPreviewStore } from '../CardPreviewContext';
import Card from './SeatCard';
import { rememberNameImage, resetNameImagesForTests } from '@app/services';

const cardFaceRender = vi.hoisted(() => vi.fn());
vi.mock('@app/hooks', async (importOriginal) => {
  const original = await importOriginal<typeof import('@app/hooks')>();
  return {
    ...original,
    usePreference: (...args: Parameters<typeof original.usePreference>) => {
      cardFaceRender(...args);
      return original.usePreference(...args);
    },
  };
});

describe('SeatCard', () => {
  describe('finger tap zoom', () => {
    const touch = { pointerType: 'touch', pointerId: 7, button: 0, clientX: 30, clientY: 40 };
    const renderInStore = (props: Partial<Parameters<typeof Card>[0]> = {}) => {
      const store = createCardPreviewStore();
      const { container } = render(
        <CardPreviewProvider store={store}>
          <Card name="Grizzly Bears" pt="2/2" {...props} />
        </CardPreviewProvider>,
      );
      return { store, card: container.querySelector<HTMLElement>('.seat-card')! };
    };

    it('asks for the hover zoom when a finger taps the card, with no hover from the browser', () => {
      const { store, card } = renderInStore();
      fireEvent.pointerDown(card, touch);
      expect(store.getHoverZoom()).toBeNull();
      fireEvent.pointerUp(window, { ...touch, clientX: 34, clientY: 43 });
      expect(store.getHoverZoom()?.card).toMatchObject({ name: 'Grizzly Bears', pt: '2/2' });
    });

    it('carries the token flag into the hover preview of a token copy (#1765)', () => {
      const { store, card } = renderInStore({ destroyOnZoneChange: true, copyOf: 'Grizzly Bears' });
      fireEvent.mouseEnter(card);
      expect(store.getPreviewCard()).toMatchObject({ name: 'Grizzly Bears', copyOf: 'Grizzly Bears', token: true });
    });

    it('ignores a finger that slides away, a mouse press, and a face-down card', () => {
      const { store, card } = renderInStore();
      fireEvent.pointerDown(card, touch);
      fireEvent.pointerUp(window, { ...touch, clientY: 80 });
      fireEvent.pointerDown(card, { ...touch, pointerType: 'mouse' });
      fireEvent.pointerUp(window, { ...touch, pointerType: 'mouse' });
      expect(store.getHoverZoom()).toBeNull();

      const faceDown = renderInStore({ faceDown: true, id: '3' });
      fireEvent.pointerDown(faceDown.card, touch);
      fireEvent.pointerUp(window, touch);
      expect(faceDown.store.getHoverZoom()).toBeNull();
    });
  });

  it('rerenders only card faces whose shallow props change', () => {
    const counters = [{ id: 0, value: 2 }];
    const Faces = ({ changedName, stableCounters }: { changedName: string; stableCounters: typeof counters }) => (
      <>
        <Card name="Grizzly Bears" counters={stableCounters} />
        <Card name={changedName} />
      </>
    );
    const view = render(<Faces changedName="Shock" stableCounters={counters} />);
    cardFaceRender.mockClear();

    view.rerender(<Faces changedName="Lightning Bolt" stableCounters={counters} />);

    expect(cardFaceRender).toHaveBeenCalledOnce();
    expect(screen.queryByText('Shock')).not.toBeInTheDocument();
    expect(screen.getByText('Lightning Bolt')).toBeInTheDocument();

    cardFaceRender.mockClear();
    view.rerender(<Faces changedName="Lightning Bolt" stableCounters={[{ id: 0, value: 3 }]} />);

    expect(cardFaceRender).toHaveBeenCalledOnce();
    expect(screen.getByText('3')).toBeInTheDocument();
  });

  it('shows a damage badge beside the P/T and outlines the card only when damage is lethal', () => {
    const { container, rerender } = render(<Card name="Grizzly Bears" pt="2/3" damage={2} />);
    expect(screen.getByTestId('damage-badge')).toHaveTextContent('-2');
    expect(container.querySelector('[data-lethal-damage]')).toBeNull();
    rerender(<Card name="Grizzly Bears" pt="2/3" damage={3} />);
    expect(screen.getByTestId('damage-badge')).toHaveTextContent('-3');
    expect(container.querySelector('[data-lethal-damage="true"]')).not.toBeNull();
  });

  it('shows no damage badge without damage', () => {
    render(<Card name="Grizzly Bears" pt="2/3" damage={0} />);
    expect(screen.queryByTestId('damage-badge')).toBeNull();
  });

  it('draws its name, P/T and annotation in the over-art colours, whatever the theme', () => {
    render(<Card name="Grizzly Bears" pt="2/2" basePT="2/2" annotation="token" />);
    for (const text of ['Grizzly Bears', '2/2', 'token']) {
      expect(screen.getByText(text)).toHaveClass('bg-over-art-backdrop', 'text-over-art-text');
    }
  });

  it('renders an explicit owner badge independent of annotation', () => {
    render(<Card name="Grizzly Bears" originalOwnerName="Alice" />);
    expect(screen.getByTestId('card-owner-badge')).toHaveTextContent('SeatCard.ownerBadge');
  });

  it('shows the prepared badge and title when face-up and prepared, and hides both when face-down', () => {
    const { container, rerender } = render(<Card name="Grizzly Bears" prepared />);
    expect(container.querySelector('[data-prepared="true"]')).toBeInTheDocument();
    expect(container.querySelector('.seat-card')?.getAttribute('title')).toContain('SeatCard.preparedTitle');

    rerender(<Card name="Grizzly Bears" prepared faceDown />);
    expect(container.querySelector('[data-prepared="true"]')).toBeNull();
    expect(container.querySelector('.seat-card')?.getAttribute('title')).not.toContain('SeatCard.preparedTitle');
  });

  it('marks a token copy with both the token badge and the copy-of chip', () => {
    const { container } = render(<Card name="Grizzly Bears" destroyOnZoneChange copyOf="Grizzly Bears" />);
    expect(container.querySelector('[data-token="true"]')).toBeInTheDocument();
    expect(container.querySelector('[data-copy-of="Grizzly Bears"]')).toBeInTheDocument();
  });

  it('shows no token badge on a normal creature or a face-down token', () => {
    const plain = render(<Card name="Grizzly Bears" />);
    expect(plain.container.querySelector('[data-token="true"]')).toBeNull();
    const morph = render(<Card name="Morph" id="12" destroyOnZoneChange faceDown />);
    expect(morph.container.querySelector('[data-token="true"]')).toBeNull();
  });

  it('keeps the token badge alongside the suspected badge', () => {
    const { container } = render(<Card name="Grizzly Bears" destroyOnZoneChange suspected />);
    expect(container.querySelector('[data-token="true"]')).toBeInTheDocument();
    expect(container.querySelector('[data-suspected="true"]')).toBeInTheDocument();
  });

  it('names each counter in its tooltip, where the badge shows its type only as a colour', () => {
    const { container } = render(<Card name="Grizzly Bears" counters={[{ id: 0, value: 2 }, { id: 3, value: 1 }]} />);
    expect(container.querySelector('.seat-card')?.getAttribute('title')?.split('\n')).toHaveLength(3);
  });

  it('draws a modified P/T in desktop\'s orange, from its token', () => {
    render(<Card name="Grizzly Bears" pt="3/3" basePT="2/2" />);
    expect(screen.getByText('3/3')).toHaveClass('text-pt-modified');
    expect(screen.getByText('3/3')).not.toHaveClass('text-over-art-text');
  });

  describe('named counters', () => {
    const named = (types: string[]) => types.map((counterType, i) => ({ id: 100 + i, value: 1, counterType }));
    const tokens = (container: HTMLElement) => container.querySelectorAll('[data-counter-stack] [data-counter-type]');

    it('draws token types down the left edge, not as text labels', () => {
      const { container } = render(<Card name="Grizzly Bears" counters={named(['shield', 'stun'])} />);
      const stack = container.querySelector('[data-counter-stack]');
      expect(stack).toHaveClass('left-1');
      expect([...tokens(container)].map((el) => el.getAttribute('data-counter-type'))).toEqual(['shield', 'stun']);
    });

    it('shows at most 3 tokens, then a +N token that lists every counter', () => {
      const { container } = render(
        <Card name="Grizzly Bears" counters={named(['shield', 'stun', 'charge', 'time', 'oil'])} />,
      );
      expect(tokens(container)).toHaveLength(3);
      const overflow = container.querySelector('[data-counter-overflow]') as HTMLElement;
      expect(overflow).toHaveTextContent('SeatCard.moreCountersBadge');
      fireEvent.click(overflow);
      expect(container.querySelectorAll('[data-counter-panel] [data-counter-type]')).toHaveLength(5);
    });

    it('keeps the stack clear of the bottom-left badge by showing two tokens before +N', () => {
      const { container } = render(
        <Card
          name="Grizzly Bears"
          landMana={{ colors: ['G'] }}
          counters={named(['shield', 'stun', 'charge', 'time'])}
        />,
      );
      expect(tokens(container)).toHaveLength(2);
      expect(container.querySelector('[data-counter-overflow]')).not.toBeNull();
    });

    it('draws a token for an unknown type', () => {
      const { container } = render(<Card name="Grizzly Bears" counters={named(['oil'])} />);
      expect(container.querySelector('[data-counter-stack] [data-counter-type="oil"]')).not.toBeNull();
    });

    it('leaves lore to the saga chapter display, and draws a token without it', () => {
      const { container, rerender } = render(
        <Card name="Grizzly Bears" saga={{ currentLore: 1, finalChapter: 3 }} counters={named(['lore'])} />,
      );
      expect(container.querySelector('[data-counter-type="lore"]')).toBeNull();
      rerender(<Card name="Grizzly Bears" counters={named(['lore'])} />);
      expect(container.querySelector('[data-counter-stack] [data-counter-type="lore"]')).not.toBeNull();
    });

    it('draws corner types as corner badges and pt types in the P/T box, never as tokens', () => {
      const { container } = render(
        <Card name="Grizzly Bears" counters={named(['+1/+1', '-1/-1', 'loyalty', 'defense'])} />,
      );
      for (const type of ['loyalty', 'defense']) {
        const badge = container.querySelector('[data-counter-corner][data-counter-type="' + type + '"]');
        expect(badge).not.toBeNull();
        expect(badge?.closest('[data-counter-stack]')).toBeNull();
      }
      for (const type of ['+1/+1', '-1/-1']) {
        expect(container.querySelector('[data-counter-type="' + type + '"]')).toBeNull();
      }
      expect(container.querySelector('[data-counter-stack]')).toBeNull();
    });

    it('indexes the colour circles over unnamed counters only', () => {
      render(
        <Card
          name="Grizzly Bears"
          counters={[{ id: 100, value: 1, counterType: '+1/+1' }, { id: 3, value: 2 }, { id: 4, value: 7 }]}
        />,
      );
      const circle = screen.getByText('2');
      expect(circle.style.left).toBe('8%');
      expect(circle.style.right).toBe('');
    });

    it('puts circles in the right-hand column when tokens are shown', () => {
      render(
        <Card
          name="Grizzly Bears"
          counters={[
            { id: 0, value: 4 },
            { id: 1, value: 5 },
            { id: 106, value: 1, counterType: 'shield' },
          ]}
        />,
      );
      for (const text of ['4', '5']) {
        expect(screen.getByText(text).style.left).toBe('');
        expect(screen.getByText(text).style.right).not.toBe('');
      }
    });
  });

  describe('six-counter card', () => {
    it('keeps every counter reachable: three tokens, a +N overflow, a corner badge and the P/T tag', () => {
      const { container } = render(
        <Card
          name="Grizzly Bears"
          pt="4/4"
          basePT="2/2"
          counters={[
            { id: 106, value: 1, counterType: 'shield' },
            { id: 107, value: 2, counterType: 'stun' },
            { id: 105, value: 1, counterType: 'charge' },
            { id: 108, value: 1, counterType: 'flying' },
            { id: 100, value: 2, counterType: '+1/+1' },
            { id: 102, value: 5, counterType: 'loyalty' },
          ]}
        />,
      );
      expect(container.querySelectorAll('[data-counter-stack] [data-counter-type]')).toHaveLength(3);
      expect(container.querySelector('[data-counter-overflow]')).toHaveTextContent('SeatCard.moreCountersBadge');
      expect(container.querySelector('[data-counter-corner][data-counter-type="loyalty"]')).toHaveTextContent('5');
      expect(container.querySelector('[data-pt-delta-tag]')).toHaveTextContent('+2');
    });
  });

  describe('+1/+1 and -1/-1 in the P/T box', () => {
    const named = (counterType: string, value: number) => [{ id: 100, value, counterType }];

    it('tints green with a +N tag and a breakdown tooltip', () => {
      const { container } = render(
        <Card name="Grizzly Bears" pt="5/5" basePT="2/2" counters={named('+1/+1', 3)} />,
      );
      const box = container.querySelector('[data-pt-box]') as HTMLElement;
      expect(box).toHaveClass('text-status-success');
      expect(box.querySelector('[data-pt-delta-tag]')).toHaveTextContent('+3');
      expect(box.getAttribute('title')).toContain('SeatCard.ptBreakdownPlus');
    });

    it('tints red with a -N tag, and nets +1/+1 against -1/-1', () => {
      const { container, rerender } = render(
        <Card name="Grizzly Bears" pt="0/0" basePT="2/2" counters={named('-1/-1', 2)} />,
      );
      const box = () => container.querySelector('[data-pt-box]') as HTMLElement;
      expect(box()).toHaveClass('text-danger');
      expect(box().querySelector('[data-pt-delta-tag]')).toHaveTextContent('-2');
      rerender(
        <Card
          name="Grizzly Bears"
          pt="2/2"
          basePT="2/2"
          counters={[{ id: 100, value: 1, counterType: '+1/+1' }, { id: 101, value: 1, counterType: '-1/-1' }]}
        />,
      );
      expect(box().querySelector('[data-pt-delta-tag]')).toBeNull();
    });
  });

  describe('"Display card names on cards having a picture"', () => {
    afterEach(() => {
      settingsStore.reset();
    });

    const namesOff = async () => {
      const settings = await getSettings();
      await act(async () => {
        settingsStore.setValue(Object.assign(settings, { displayCardNames: false }));
      });
    };

    it('names a card with a picture only while the option is on', async () => {
      const { container } = render(<Card name="Grizzly Bears" />);
      fireEvent.load(container.querySelector('img')!);
      expect(screen.getByText('Grizzly Bears')).toBeInTheDocument();
      await namesOff();
      expect(screen.queryByText('Grizzly Bears')).not.toBeInTheDocument();
    });

    it('always names a face-down card, and a card whose picture is loading or failed to load', async () => {
      await namesOff();
      const { container } = render(<Card name="Morph" id="12" faceDown />);
      expect(screen.getByText('# 12')).toBeInTheDocument();

      container.remove();
      const { container: loading } = render(<Card name="Grizzly Bears" />);
      expect(screen.getByText('Grizzly Bears')).toBeInTheDocument();
      fireEvent.load(loading.querySelector('img')!);
      expect(screen.queryByText('Grizzly Bears')).not.toBeInTheDocument();

      loading.remove();
      const { container: missing } = render(<Card name="Homemade Token" />);
      fireEvent.error(missing.querySelector('img')!);
      expect(screen.getByText('Homemade Token')).toBeInTheDocument();
    });
  });
});

const ID = '0f1a2b3c-4d5e-4f60-8a7b-9c0d1e2f3a4b';

const imgSrc = (container: HTMLElement) => container.querySelector('img')?.getAttribute('src');

describe('SeatCard image', () => {
  it('loads the chosen printing by Scryfall id', () => {
    const { container } = render(<Card name="Rhino, Warrior Token" scryfallId={ID} />);
    expect(imgSrc(container)).toBe(`https://cards.scryfall.io/large/front/${ID[0]}/${ID[1]}/${ID}.jpg`);
  });

  it('loads a name-only token by its token picture, not that of a real card with the name', () => {
    resetNameImagesForTests();
    rememberNameImage('Rhino, Warrior', '1f1a2b3c-4d5e-4f60-8a7b-9c0d1e2f3a4b');
    rememberNameImage('Rhino, Warrior Token', ID);
    const { container } = render(<Card name="Rhino, Warrior Token" />);
    expect(imgSrc(container)).toBe(`https://cards.scryfall.io/large/front/${ID[0]}/${ID[1]}/${ID}.jpg`);
    resetNameImagesForTests();
  });

  it('marks an ability token with an "Ability: <source>" chip and hides the duplicate annotation', () => {
    const { container } = render(<Card name="Llanowar Elves" abilityToken annotation="Ability: Llanowar Elves" />);
    expect(container.querySelector('[data-ability-chip="Llanowar Elves"]')).toHaveTextContent('SeatCard.abilityChip');
    expect(container.querySelector('[data-ability-token]')).not.toBeNull();
    expect(screen.queryByText('Ability: Llanowar Elves')).toBeNull();
  });

  it('publishes the source while an ability token is hovered, and clears it on leave', () => {
    const { container } = render(<Card name="Llanowar Elves" abilityToken abilitySource={{ playerId: 2, cardId: 7 }} />);
    const Probe = () => <span>{String(useHighlightedAbilitySource(2))}</span>;
    render(<Probe />);
    expect(screen.getByText('null')).toBeInTheDocument();
    const root = container.querySelector('.seat-card') as HTMLElement;
    act(() => {
      fireEvent.mouseEnter(root);
    });
    expect(screen.getByText('7')).toBeInTheDocument();
    act(() => {
      fireEvent.mouseLeave(root);
    });
    expect(screen.getByText('null')).toBeInTheDocument();
  });

  it('draws a generated token with no by-name art lookup, keeping its name and P/T', () => {
    const { container } = render(
      <Card name="Treasure Token" generated annotation="{T}, Sacrifice this token: Add one mana of any color." />,
    );
    expect(container.querySelector('img[src*="scryfall"]')).toBeNull();
    expect(screen.getByText('Treasure Token')).toBeInTheDocument();
    const human = render(<Card name="Human Token" generated pt="1/1" />);
    expect(human.container.querySelector('img[src*="named"]')).toBeNull();
    expect(human.getByText('1/1')).toBeInTheDocument();
  });

  it('keeps a name that is only the word Token', () => {
    resetNameImagesForTests();
    rememberNameImage('Token', ID);
    const { container } = render(<Card name="Token" scryfallId="" />);
    expect(imgSrc(container)).toBe(`https://cards.scryfall.io/large/front/${ID[0]}/${ID[1]}/${ID}.jpg`);
    resetNameImagesForTests();
  });
});

describe('SeatCard hover preview', () => {
  const enter = (container: HTMLElement) => {
    act(() => {
      fireEvent.mouseEnter(container.querySelector('.seat-card') as HTMLElement);
    });
  };

  it('publishes every modifier the card carries', () => {
    const store = createCardPreviewStore();
    const counters = [{ id: 100, value: 2, counterType: '+1/+1' }];
    const { container } = render(
      <CardPreviewProvider store={store}>
        <Card
          name="Grizzly Bears"
          scryfallId={ID}
          imageUri="https://example.test/bears.png"
          pt="4/4"
          basePT="2/2"
          annotation="buff"
          originalOwnerName="Alice"
          foil="surge"
          counters={counters}
          eotBuffs="+2/+2, trample"
          copyOf="Grizzly Bears"
          summoningSick
          suspected
          prepared
          phasedOut
          damage={2}
        />
      </CardPreviewProvider>,
    );
    enter(container);
    expect(store.getPreviewCard()).toMatchObject({
      name: 'Grizzly Bears',
      scryfallId: ID,
      imageUri: 'https://example.test/bears.png',
      pt: '4/4',
      basePT: '2/2',
      annotation: 'buff',
      originalOwnerName: 'Alice',
      foil: 'surge',
      counters,
      eotBuffs: '+2/+2, trample',
      copyOf: 'Grizzly Bears',
      summoningSick: true,
      suspected: true,
      prepared: true,
      phasedOut: true,
      damage: 2,
    });
  });

  it('shows the chosen type or colour, in the title too, and publishes it on hover', () => {
    const store = createCardPreviewStore();
    const { container } = render(
      <CardPreviewProvider store={store}>
        <Card name="Grizzly Bears" chosen="Elf, Red" />
      </CardPreviewProvider>,
    );
    expect(container.querySelector('[data-chosen="Elf, Red"]')).toHaveTextContent('Elf, Red');
    expect(container.querySelector('.seat-card')?.getAttribute('title')).toContain('SeatCard.chosenTitle');
    enter(container);
    expect(store.getPreviewCard()).toMatchObject({ chosen: 'Elf, Red' });
  });

  it('shows the granted keywords, in the title too, and publishes them on hover', () => {
    const store = createCardPreviewStore();
    const { container } = render(
      <CardPreviewProvider store={store}>
        <Card name="Grizzly Bears" grantedKeywords={['Flying', 'Trample']} />
      </CardPreviewProvider>,
    );
    expect(container.querySelectorAll('[data-granted-keyword]')).toHaveLength(2);
    expect(container.querySelector('[data-granted-keyword="Flying"]')).toHaveTextContent('Flying');
    expect(container.querySelector('.seat-card')?.getAttribute('title')).toContain('SeatCard.grantedKeywordsTitle');
    enter(container);
    expect(store.getPreviewCard()).toMatchObject({ grantedKeywords: ['Flying', 'Trample'] });
  });

  it('drops a granted keyword the card already prints, in its chips, title and hover payload', () => {
    const store = createCardPreviewStore();
    const { container } = render(
      <CardPreviewProvider store={store}>
        <Card name="Grizzly Bears" cardText="Flying" grantedKeywords={['Flying', 'Trample']} />
      </CardPreviewProvider>,
    );
    expect(container.querySelectorAll('[data-granted-keyword]')).toHaveLength(1);
    expect(container.querySelector('[data-granted-keyword="Trample"]')).toHaveTextContent('Trample');
    expect(container.querySelector('[data-granted-keyword="Flying"]')).toBeNull();
    expect(container.querySelector('.seat-card')?.getAttribute('title')).toContain('SeatCard.grantedKeywordsTitle');
    enter(container);
    expect(store.getPreviewCard()).toMatchObject({ grantedKeywords: ['Trample'] });
  });

  it('leaves out the granted-keyword chips and title when the card prints them all', () => {
    const { container } = render(<Card name="Grizzly Bears" cardText="Flying" grantedKeywords={['Flying']} />);
    expect(container.querySelector('[data-granted-keyword]')).toBeNull();
    expect(container.querySelector('.seat-card')?.getAttribute('title')).not.toContain('SeatCard.grantedKeywordsTitle');
  });

  it('publishes no granted keywords for a card without them', () => {
    const store = createCardPreviewStore();
    const { container } = render(
      <CardPreviewProvider store={store}>
        <Card name="Grizzly Bears" grantedKeywords={[]} />
      </CardPreviewProvider>,
    );
    enter(container);
    expect(store.getPreviewCard()).not.toHaveProperty('grantedKeywords');
  });

  it('shows the exerted badge, in the title too, and publishes it on hover', () => {
    const store = createCardPreviewStore();
    const { container } = render(
      <CardPreviewProvider store={store}>
        <Card name="Grizzly Bears" exerted />
      </CardPreviewProvider>,
    );
    expect(container.querySelector('[data-exerted="true"]')).toBeInTheDocument();
    expect(container.querySelector('.seat-card')?.getAttribute('title')).toContain('SeatCard.exertedTitle');
    enter(container);
    expect(store.getPreviewCard()).toMatchObject({ exerted: true });
  });

  it('shows the unlocked doors, in the title too, and publishes them on hover', () => {
    const store = createCardPreviewStore();
    const { container } = render(
      <CardPreviewProvider store={store}>
        <Card name="Room" unlockedDoors={['Left Door', 'Right Door']} />
      </CardPreviewProvider>,
    );
    expect(container.querySelector('[data-unlocked-doors="Left Door, Right Door"]')).toBeInTheDocument();
    expect(container.querySelector('.seat-card')?.getAttribute('title')).toContain('SeatCard.unlockedDoorsTitle');
    enter(container);
    expect(store.getPreviewCard()).toMatchObject({ unlockedDoors: ['Left Door', 'Right Door'] });
  });

  it('publishes nothing for a face-down card', () => {
    const store = createCardPreviewStore();
    const { container } = render(
      <CardPreviewProvider store={store}>
        <Card name="Morph" faceDown eotBuffs="+2/+2" prepared />
      </CardPreviewProvider>,
    );
    enter(container);
    expect(store.getPreviewCard()).toBeNull();
  });

  it('keeps the plain payload for a card with no modifiers', () => {
    const store = createCardPreviewStore();
    const { container } = render(
      <CardPreviewProvider store={store}>
        <Card name="Grizzly Bears" />
      </CardPreviewProvider>,
    );
    enter(container);
    expect(store.getPreviewCard()).toEqual({ name: 'Grizzly Bears' });
  });

  it('publishes the permanents attached to it and the host it is attached to', () => {
    const store = createCardPreviewStore();
    const { container } = render(
      <CardPreviewProvider store={store}>
        <Card name="Host" attachedNames={['Aura', 'Equipment']} attachedToName="Bear" />
      </CardPreviewProvider>,
    );
    enter(container);
    expect(store.getPreviewCard()).toMatchObject({
      attachedNames: ['Aura', 'Equipment'],
      attachedToName: 'Bear',
    });
  });

  it('publishes neither attachment field for a card without attachments', () => {
    const store = createCardPreviewStore();
    const { container } = render(
      <CardPreviewProvider store={store}>
        <Card name="Grizzly Bears" attachedNames={[]} />
      </CardPreviewProvider>,
    );
    enter(container);
    expect(store.getPreviewCard()).not.toHaveProperty('attachedNames');
    expect(store.getPreviewCard()).not.toHaveProperty('attachedToName');
  });
});
