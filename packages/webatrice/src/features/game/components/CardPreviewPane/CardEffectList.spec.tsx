import { render } from '@testing-library/react';

import { CardEffectList } from './CardEffectList';

const ALL = {
  name: 'Grizzly Bears',
  pt: '4/5',
  basePT: '2/4',
  eotBuffs: '+2/+2, trample',
  grantedKeywords: ['Flying', 'Trample'],
  chosen: 'Elf, Red',
  unlockedDoors: ['Left Door', 'Right Door'],
  copyOf: 'Grizzly Bears',
  prepared: true,
  suspected: true,
  exerted: true,
  phasedOut: true,
  summoningSick: true,
  damage: 3,
  originalOwnerName: 'Alice',
};

const kinds = (container: HTMLElement) => (
  [...container.querySelectorAll('[data-effect]')].map((el) => el.getAttribute('data-effect'))
);
const row = (container: HTMLElement, kind: string) => container.querySelector(`[data-effect="${kind}"]`) as HTMLElement;

describe('CardEffectList', () => {
  it('renders nothing without an effect', () => {
    const { container, rerender } = render(<CardEffectList card={{ name: 'Grizzly Bears' }} />);
    expect(container).toBeEmptyDOMElement();
    rerender(<CardEffectList />);
    expect(container).toBeEmptyDOMElement();
  });

  it('lists every effect in a fixed order, with its values', () => {
    const { container } = render(<CardEffectList card={ALL} />);
    expect(kinds(container)).toEqual([
      'pt-delta', 'eot-buffs', 'granted-keywords', 'chosen', 'unlocked-doors', 'copy-of', 'prepared', 'suspected',
      'exerted', 'phased-out', 'summoning-sick', 'damage', 'owner',
    ]);
    expect(row(container, 'pt-delta')).toHaveTextContent('+2/+1');
    expect(row(container, 'eot-buffs')).toHaveTextContent('+2/+2, trample');
    expect(row(container, 'granted-keywords')).toHaveTextContent('Flying, Trample');
    expect(row(container, 'chosen')).toHaveTextContent('Elf, Red');
    expect(row(container, 'unlocked-doors')).toHaveTextContent('Left Door, Right Door');
    expect(row(container, 'copy-of')).toHaveTextContent('Grizzly Bears');
    expect(row(container, 'owner')).toHaveTextContent('Alice');
    expect(row(container, 'damage')).toHaveTextContent('3');
  });

  it.each([
    ['3/4', '2/4', '+1/+0'],
    ['1/2', '2/2', '-1/+0'],
    ['2/1', '2/2', '+0/-1'],
  ])('shows %s against %s as the current P/T with its delta %s', (pt, basePT, expected) => {
    const { container } = render(<CardEffectList card={{ name: 'Bears', pt, basePT }} />);
    expect(kinds(container)).toEqual(['pt-delta']);
    expect(row(container, 'pt-delta')).toHaveTextContent(`${pt} (${expected})`);
  });

  it.each([
    ['3/4', '3/4'],
    ['3/4', undefined],
    [undefined, '2/4'],
    ['*', '2/2'],
  ])('shows no delta row for %s against %s', (pt, basePT) => {
    const { container } = render(<CardEffectList card={{ name: 'Bears', pt, basePT }} />);
    expect(container.querySelector('[data-effect="pt-delta"]')).toBeNull();
  });

  it('renders the unlocked doors after chosen and before copy-of, joined with ", "', () => {
    const { container } = render(
      <CardEffectList card={{ name: 'Room', chosen: 'Elf', unlockedDoors: ['Left Door', 'Right Door'], copyOf: 'Bear' }} />,
    );
    expect(kinds(container)).toEqual(['chosen', 'unlocked-doors', 'copy-of']);
    expect(row(container, 'unlocked-doors')).toHaveTextContent('Left Door, Right Door');
  });

  it('drops the unlocked-doors row when the list is empty', () => {
    const { container } = render(<CardEffectList card={{ name: 'Room', unlockedDoors: [] }} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('drops the chosen row when the choice is empty', () => {
    const { container } = render(<CardEffectList card={{ name: 'Bears', chosen: '  ' }} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('drops the granted-keywords row when the list is empty', () => {
    const { container } = render(<CardEffectList card={{ name: 'Bears', grantedKeywords: [] }} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('lists the goaded players and the must-attack marker (#4306)', () => {
    const { container } = render(
      <CardEffectList card={{ name: 'Kambal', goadedBy: ['Alice', 'Bob'], mustAttack: true }} />,
    );
    expect(kinds(container)).toEqual(['goaded', 'must-attack']);
    expect(row(container, 'goaded')).toHaveTextContent(/CardPreviewPane\.effectGoaded\s*Alice, Bob/);
    expect(row(container, 'must-attack')).toHaveTextContent('CardPreviewPane.effectMustAttack');
  });

  it('renders the exerted row only when set', () => {
    const shown = render(<CardEffectList card={{ name: 'Bears', exerted: true }} />);
    expect(kinds(shown.container)).toEqual(['exerted']);
    const hidden = render(<CardEffectList card={{ name: 'Bears', exerted: false }} />);
    expect(hidden.container).toBeEmptyDOMElement();
  });

  it('renders one effect on its own', () => {
    const { container } = render(<CardEffectList card={{ name: 'Bears', suspected: true }} />);
    expect(kinds(container)).toEqual(['suspected']);
  });

  it('names the attached cards joined with ", " and the host it is attached to', () => {
    const { container } = render(
      <CardEffectList card={{ name: 'Host', attachedNames: ['Aura', 'Equipment'], attachedToName: 'Bear' }} />,
    );
    expect(kinds(container)).toEqual(['attached', 'attached-to']);
    expect(row(container, 'attached')).toHaveTextContent(/CardPreviewPane\.effectAttached\s*Aura, Equipment/);
    expect(row(container, 'attached-to')).toHaveTextContent(/CardPreviewPane\.effectAttachedTo\s*Bear/);
  });

  it('renders nothing for an empty attachment list', () => {
    const { container } = render(<CardEffectList card={{ name: 'Bears', attachedNames: [] }} />);
    expect(container).toBeEmptyDOMElement();
  });
});
