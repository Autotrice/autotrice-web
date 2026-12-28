import { fireEvent, render, screen } from '@testing-library/react';

import { CounterOverflow, CounterToken } from './CounterToken';

vi.mock('react-i18next', async () => {
  const { catalogT } = await import('../../../__test-utils__/catalogT');
  const { default: seatCardText } = await import('./SeatCard.i18n.json');
  return { useTranslation: () => ({ t: catalogT(seatCardText) }) };
});

describe('CounterToken', () => {
  it('draws a registry glyph token carrying data-counter-type', () => {
    const { container } = render(<CounterToken type="shield" value={1} />);
    const token = container.querySelector('[data-counter-type="shield"]');
    expect(token).not.toBeNull();
    expect(token?.querySelector('svg')).not.toBeNull();
    expect(token).not.toHaveAttribute('data-counter-fallback');
  });

  it('draws a Mana glyph path for stun', () => {
    const { container } = render(<CounterToken type="stun" value={1} />);
    expect(container.querySelector('[data-counter-type="stun"] svg path')?.getAttribute('d')).toMatch(/^M/);
  });

  it('shows the count badge only above 1', () => {
    const { container, rerender } = render(<CounterToken type="shield" value={1} />);
    expect(container.querySelector('[data-counter-count]')).toBeNull();
    rerender(<CounterToken type="shield" value={3} />);
    expect(container.querySelector('[data-counter-count]')).toHaveTextContent('3');
  });

  it('labels with the plural count and the localized type name', () => {
    render(<CounterToken type="Shield" value={2} />);
    const token = screen.getByRole('img');
    expect(token.getAttribute('aria-label')).toBe('2 shield counters');
    expect(token.getAttribute('title')).toBe(token.getAttribute('aria-label'));
  });

  it('draws oil with its registry glyph and localized name', () => {
    render(<CounterToken type="oil" value={1} />);
    const token = screen.getByRole('img');
    expect(token).toHaveAttribute('data-counter-type', 'oil');
    expect(token).not.toHaveAttribute('data-counter-fallback');
    expect(token.querySelector('svg')).not.toBeNull();
    expect(token.getAttribute('title')).toBe('1 oil counter');
    expect(token.getAttribute('aria-label')).toBe('1 oil counter');
  });

  it('shows the count badge on two oil counters', () => {
    const { container } = render(<CounterToken type="oil" value={2} />);
    expect(container.querySelector('[data-counter-count]')).toHaveTextContent('2');
    expect(screen.getByRole('img').getAttribute('aria-label')).toBe('2 oil counters');
  });

  it('draws an unknown type as a dashed two-letter fallback using the raw type', () => {
    render(<CounterToken type="bounty" value={1} />);
    const token = screen.getByRole('img');
    expect(token).toHaveAttribute('data-counter-type', 'bounty');
    expect(token).toHaveAttribute('data-counter-fallback', 'true');
    expect(token).toHaveTextContent('Bo');
    expect(token.style.outline).toContain('dashed');
    expect(token.getAttribute('aria-label')).toBe('1 bounty counter');
  });
});

describe('CounterOverflow', () => {
  const counters = [
    { id: 106, value: 1, counterType: 'shield' },
    { id: 107, value: 2, counterType: 'stun' },
    { id: 108, value: 1, counterType: 'oil' },
  ];

  it('expands to list every token, with aria-expanded, and collapses again', () => {
    const { container } = render(<CounterOverflow hidden={2} counters={counters} />);
    const button = screen.getByRole('button');
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(container.querySelector('[data-counter-panel]')).toBeNull();

    fireEvent.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    const panel = container.querySelector('[data-counter-panel]');
    expect(panel?.querySelectorAll('[data-counter-type]')).toHaveLength(3);
    expect(panel?.querySelector('[data-counter-type="oil"]')).not.toBeNull();

    fireEvent.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'false');
  });

  const escapeOn = (target: Element) => {
    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    fireEvent(target, event);
    return event;
  };

  it('closes on Escape while open, consuming the key only then', () => {
    render(<CounterOverflow hidden={2} counters={counters} />);
    const button = screen.getByRole('button');
    fireEvent.click(button);

    expect(escapeOn(button).defaultPrevented).toBe(true);
    expect(button).toHaveAttribute('aria-expanded', 'false');

    // Panel closed: a second Escape is not consumed.
    expect(escapeOn(button).defaultPrevented).toBe(false);
  });

  it('stops pointer, click and key events from reaching the card', () => {
    const onPointerDown = vi.fn();
    const onClick = vi.fn();
    const onKeyDown = vi.fn();
    const { container } = render(
      <div onPointerDown={onPointerDown} onClick={onClick} onKeyDown={onKeyDown}>
        <CounterOverflow hidden={2} counters={counters} />
      </div>,
    );
    const button = screen.getByRole('button');
    fireEvent.pointerDown(button);
    fireEvent.click(button);
    fireEvent.keyDown(button, { key: 'Enter' });
    fireEvent.click(container.querySelector('[data-counter-panel]')!);
    expect(onPointerDown).not.toHaveBeenCalled();
    expect(onClick).not.toHaveBeenCalled();
    expect(onKeyDown).not.toHaveBeenCalled();
  });
});
