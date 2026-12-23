import { render, screen } from '@testing-library/react';

import { getManaSymbolAspect, getManaSymbolUrl } from './manaSymbolUrls';
import { ManaSymbols, SymbolText } from './ManaSymbols';

describe('ManaSymbols', () => {
  it('draws each symbol of a cost at the given size', () => {
    render(<ManaSymbols cost="{2}{W/U}" size={11} className="extra" />);
    const symbols = screen.getAllByRole('img');
    expect(symbols.map((img) => img.getAttribute('src'))).toEqual([
      getManaSymbolUrl('{2}'),
      getManaSymbolUrl('{W/U}'),
    ]);
    for (const img of symbols) {
      expect(img.getAttribute('src')).toMatch(/^data:image\/svg\+xml/);
    }
    expect(symbols[0]).toHaveStyle({ width: '11px', height: '11px' });
    expect(symbols[0].parentElement).toHaveClass('extra');
  });

  it('keeps the height of the wide symbol and widens it to its natural ratio', () => {
    render(<ManaSymbols cost="{1000000}{100}{∞}" size={20} />);
    const [million, hundred, infinity] = screen.getAllByRole('img');
    expect(million).toHaveStyle({ width: `${20 * getManaSymbolAspect('{1000000}')}px`, height: '20px' });
    expect(hundred).toHaveStyle({ width: '20px', height: '20px' });
    expect(infinity).toHaveStyle({ width: '20px', height: '20px' });
    expect(million.getAttribute('src')).toBe(getManaSymbolUrl('{1000000}'));
  });

  it('scales the wide symbol from a CSS size too', () => {
    render(<ManaSymbols cost="{1000000}" size="1.5em" />);
    expect(screen.getByRole('img')).toHaveStyle({ height: '1.5em' });
    expect(screen.getByRole('img').style.width).toMatch(/^calc\(/);
  });

  it('shows the code as text, with no image, for a symbol it has no picture of', () => {
    const { container } = render(<ManaSymbols cost="{E}" />);
    expect(screen.queryByRole('img')).toBeNull();
    expect(container.textContent).toBe('{E}');
  });

  it('renders nothing for an empty cost', () => {
    const { container } = render(<ManaSymbols cost="" />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe('SymbolText', () => {
  it('inlines symbols within rules text', () => {
    const { container } = render(<p><SymbolText text="{T}: Add {G}." /></p>);
    expect(container.textContent).toBe(': Add .');
    expect(screen.getAllByRole('img').map((img) => img.getAttribute('alt'))).toEqual(['{T}', '{G}']);
  });
});
