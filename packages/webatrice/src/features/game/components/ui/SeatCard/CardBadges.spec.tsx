import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import Card from './SeatCard';
import {
  ChosenPill, CopyOfChip, EotBuffPill, ExertedBadge, GoadedPill, GrantedKeywordChips, MustAttackBadge, PreparedBadge,
  SuspectedBadge, TokenBadge, UnlockedDoorsPill,
} from './CardBadges';

describe('CardBadges', () => {
  it('shows the end-of-turn buffs with the detail as hover title', () => {
    const { container } = render(<EotBuffPill buffs="+2/+2, Trample" />);
    const pill = container.querySelector('[data-eot-buffs]');
    expect(pill).toHaveTextContent('+2/+2, Trample');
    expect(pill).toHaveAttribute('title');
  });

  it('renders nothing for empty buffs', () => {
    const { container } = render(<EotBuffPill buffs="  " />);
    expect(container).toBeEmptyDOMElement();
  });

  it('SeatCard shows a label for named counters and a colour circle for unnamed ones', () => {
    const { container } = render(
      <Card
        name="Grizzly Bears"
        eotBuffs="+1/+1"
        counters={[{ id: 0, value: 3, counterType: '' }, { id: 7, value: 1, counterType: 'stun' }]}
      />,
    );
    expect(container.querySelector('[data-counter-type="stun"]')).toBeInTheDocument();
    expect(container.querySelectorAll('[data-counter-type]')).toHaveLength(1);
    expect(container.querySelector('[data-eot-buffs="+1/+1"]')).toBeInTheDocument();
    expect(screen.getByText('3')).toBeInTheDocument();
  });

  it('shows a copy-of chip for a copied permanent and omits it otherwise', () => {
    const { container } = render(<CopyOfChip name="Grizzly Bears" />);
    expect(container.querySelector('[data-copy-of="Grizzly Bears"]')).toHaveAttribute('title');
    const card = render(<Card name="Clone" copyOf="Grizzly Bears" />);
    expect(card.container.querySelector('[data-copy-of]')).toBeInTheDocument();
    const plain = render(<Card name="Clone" />);
    expect(plain.container.querySelector('[data-copy-of]')).toBeNull();
  });

  it('SeatCard omits the pill when there are no buffs', () => {
    const { container } = render(<Card name="Grizzly Bears" eotBuffs="" />);
    expect(container.querySelector('[data-eot-buffs]')).toBeNull();
  });

  it('SeatCard shows the summoning-sickness marker only when asked, and never face-down', () => {
    const sick = render(<Card name="Grizzly Bears" summoningSick />);
    expect(sick.container.querySelector('[data-summoning-sick]')).toHaveAttribute('title');
    const down = render(<Card name="Grizzly Bears" summoningSick faceDown />);
    expect(down.container.querySelector('[data-summoning-sick]')).toBeNull();
    const plain = render(<Card name="Grizzly Bears" />);
    expect(plain.container.querySelector('[data-summoning-sick]')).toBeNull();
  });

  it('shows the suspected badge only for a suspected, face-up permanent', () => {
    const badge = render(<SuspectedBadge />);
    expect(badge.container.querySelector('[data-suspected]')).toHaveAttribute('title');
    const suspected = render(<Card name="Grizzly Bears" suspected />);
    expect(suspected.container.querySelector('[data-suspected]')).toBeInTheDocument();
    const down = render(<Card name="Grizzly Bears" suspected faceDown />);
    expect(down.container.querySelector('[data-suspected]')).toBeNull();
    const plain = render(<Card name="Grizzly Bears" />);
    expect(plain.container.querySelector('[data-suspected]')).toBeNull();
  });

  it('keeps the summoning-sick marker beside the suspected badge', () => {
    const { container } = render(<Card name="Grizzly Bears" suspected summoningSick />);
    expect(container.querySelector('[data-suspected]')).toBeInTheDocument();
    expect(container.querySelector('[data-summoning-sick]')).toBeInTheDocument();
  });

  it('shows the goaded pill with the goader names and the must-attack badge for a face-up permanent (#4306)', () => {
    const pill = render(<GoadedPill names={['Alice', 'Bob']} />);
    const el = pill.container.querySelector('[data-goaded-by="Alice, Bob"]');
    expect(el).toHaveTextContent('SeatCard.goadedBadge');
    expect(el).toHaveAttribute('title', 'SeatCard.goadedTitle');
    expect(render(<GoadedPill names={[]} />).container).toBeEmptyDOMElement();
    const badge = render(<MustAttackBadge />);
    expect(badge.container.querySelector('[data-must-attack="true"]')).toHaveAttribute('title', 'SeatCard.mustAttackTitle');
    const card = render(<Card name="Kambal" goadedBy={['Alice']} mustAttack />);
    expect(card.container.querySelector('[data-goaded-by="Alice"]')).toBeInTheDocument();
    expect(card.container.querySelector('[data-must-attack="true"]')).toBeInTheDocument();
    const down = render(<Card name="Kambal" goadedBy={['Alice']} mustAttack faceDown />);
    expect(down.container.querySelector('[data-goaded-by]')).toBeNull();
    expect(down.container.querySelector('[data-must-attack]')).toBeNull();
    const plain = render(<Card name="Kambal" />);
    expect(plain.container.querySelector('[data-goaded-by]')).toBeNull();
    expect(plain.container.querySelector('[data-must-attack]')).toBeNull();
  });

  it('shows a token badge with a title for a token permanent, but not face-down or for a plain card', () => {
    const badge = render(<TokenBadge />);
    const el = badge.container.querySelector('[data-token="true"]');
    expect(el).toHaveAttribute('title', 'SeatCard.tokenTitle');
    expect(el).toHaveAttribute('aria-label', 'SeatCard.tokenTitle');
    expect(el).toHaveAttribute('role', 'img');
    const token = render(<Card name="Grizzly Bears" destroyOnZoneChange />);
    expect(token.container.querySelector('[data-token="true"]')).toBeInTheDocument();
    const down = render(<Card name="Grizzly Bears" destroyOnZoneChange faceDown />);
    expect(down.container.querySelector('[data-token="true"]')).toBeNull();
    const plain = render(<Card name="Grizzly Bears" />);
    expect(plain.container.querySelector('[data-token="true"]')).toBeNull();
  });

  it('shows the prepared badge only for a prepared, face-up permanent', () => {
    const badge = render(<PreparedBadge />);
    const el = badge.container.querySelector('[data-prepared="true"]');
    expect(el).toHaveAttribute('title', 'SeatCard.preparedTitle');
    expect(el).toHaveAttribute('aria-label', 'SeatCard.preparedTitle');
    expect(el).toHaveAttribute('role', 'img');
    const prepared = render(<Card name="Grizzly Bears" prepared />);
    expect(prepared.container.querySelector('[data-prepared="true"]')).toBeInTheDocument();
    const down = render(<Card name="Grizzly Bears" prepared faceDown />);
    expect(down.container.querySelector('[data-prepared="true"]')).toBeNull();
    const plain = render(<Card name="Grizzly Bears" />);
    expect(plain.container.querySelector('[data-prepared="true"]')).toBeNull();
  });

  it('shows the exerted badge with its title only for an exerted, face-up permanent', () => {
    const badge = render(<ExertedBadge />);
    const el = badge.container.querySelector('[data-exerted="true"]');
    expect(el).toHaveAttribute('title', 'SeatCard.exertedTitle');
    expect(el).toHaveAttribute('aria-label', 'SeatCard.exertedTitle');
    const exerted = render(<Card name="Grizzly Bears" exerted />);
    expect(exerted.container.querySelector('[data-exerted="true"]')).toBeInTheDocument();
    const down = render(<Card name="Grizzly Bears" exerted faceDown />);
    expect(down.container.querySelector('[data-exerted="true"]')).toBeNull();
    const plain = render(<Card name="Grizzly Bears" />);
    expect(plain.container.querySelector('[data-exerted="true"]')).toBeNull();
  });

  it('keeps the prepared badge alongside suspected and summoning-sick markers', () => {
    const { container } = render(<Card name="Grizzly Bears" prepared suspected summoningSick />);
    expect(container.querySelector('[data-prepared="true"]')).toBeInTheDocument();
    expect(container.querySelector('[data-suspected="true"]')).toBeInTheDocument();
    expect(container.querySelector('[data-summoning-sick="true"]')).toBeInTheDocument();
  });

  it('shows the chosen type or colour in a pill with a title, and nothing for an empty choice', () => {
    const { container } = render(<ChosenPill text="Elf, Red" />);
    const pill = container.querySelector('[data-chosen="Elf, Red"]');
    expect(pill).toHaveTextContent('Elf, Red');
    expect(pill).toHaveAttribute('title', 'SeatCard.chosenTitle');
    expect(pill).toHaveAttribute('aria-label', 'SeatCard.chosenTitle');
    const empty = render(<ChosenPill text="  " />);
    expect(empty.container).toBeEmptyDOMElement();
  });

  it('shows one chip per granted keyword, with a title, and nothing for an empty list', () => {
    const { container } = render(<GrantedKeywordChips keywords={['Flying', 'Trample']} />);
    const chips = [...container.querySelectorAll('[data-granted-keyword]')];
    expect(chips.map((chip) => chip.getAttribute('data-granted-keyword'))).toEqual(['Flying', 'Trample']);
    expect(chips[0]).toHaveAttribute('title', 'SeatCard.grantedKeywordsTitle');
    expect(chips[0]).toHaveAttribute('aria-label', 'SeatCard.grantedKeywordsTitle');
    const empty = render(<GrantedKeywordChips keywords={[]} />);
    expect(empty.container).toBeEmptyDOMElement();
  });

  it('SeatCard shows the granted keyword chips only for a face-up card', () => {
    const shown = render(<Card name="Grizzly Bears" grantedKeywords={['Flying']} />);
    expect(shown.container.querySelector('[data-granted-keyword="Flying"]')).toBeInTheDocument();
    const down = render(<Card name="Grizzly Bears" grantedKeywords={['Flying']} faceDown />);
    expect(down.container.querySelector('[data-granted-keyword]')).toBeNull();
  });

  it('shows the unlocked doors joined with ", " and nothing for an empty list', () => {
    const { container } = render(<UnlockedDoorsPill doors={['Left Door', 'Right Door']} />);
    const pill = container.querySelector('[data-unlocked-doors]');
    expect(pill).toHaveTextContent('Left Door, Right Door');
    expect(pill).toHaveAttribute('title', 'SeatCard.unlockedDoorsTitle');
    expect(pill).toHaveAttribute('aria-label', 'SeatCard.unlockedDoorsTitle');
    const empty = render(<UnlockedDoorsPill doors={[]} />);
    expect(empty.container).toBeEmptyDOMElement();
  });

  it('SeatCard shows the unlocked doors pill only for a face-up card', () => {
    const shown = render(<Card name="Room" unlockedDoors={['Left Door']} />);
    expect(shown.container.querySelector('[data-unlocked-doors="Left Door"]')).toBeInTheDocument();
    const down = render(<Card name="Room" unlockedDoors={['Left Door']} faceDown />);
    expect(down.container.querySelector('[data-unlocked-doors]')).toBeNull();
  });

  it('SeatCard shows the chosen pill only for a face-up card', () => {
    const shown = render(<Card name="Grizzly Bears" chosen="Elf, Red" />);
    expect(shown.container.querySelector('[data-chosen="Elf, Red"]')).toBeInTheDocument();
    const down = render(<Card name="Grizzly Bears" chosen="Elf, Red" faceDown />);
    expect(down.container.querySelector('[data-chosen]')).toBeNull();
  });
});
