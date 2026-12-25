import { render, screen } from '@testing-library/react';

import { Button, IconButton } from './ds';
import { TOUCH_HIT_44 } from './touch';

// Tailwind's `coarse:` variant compiles to `@media (pointer: coarse)`, which jsdom doesn't evaluate: these check the
// classes that carry the touch sizes (#573). How they look on a tablet is checked by the screenshot run (#578).
describe('touch sizing', () => {
  test('small and medium icon buttons grow to 40px and 44px on touch', () => {
    render(<><IconButton label="small" size="sm">x</IconButton><IconButton label="medium">x</IconButton></>);
    expect(screen.getByRole('button', { name: 'small' })).toHaveClass('h-7', 'w-7', 'coarse:h-10', 'coarse:w-10');
    expect(screen.getByRole('button', { name: 'medium' })).toHaveClass('h-9', 'w-9', 'coarse:h-11', 'coarse:w-11');
  });

  test('buttons grow on touch, and the large size is already 44px', () => {
    render(<><Button size="sm">small</Button><Button>medium</Button><Button size="lg">large</Button></>);
    expect(screen.getByRole('button', { name: 'small' })).toHaveClass('coarse:h-10');
    expect(screen.getByRole('button', { name: 'medium' })).toHaveClass('coarse:h-11');
    expect(screen.getByRole('button', { name: 'large' }).className).not.toMatch(/coarse:/);
  });

  test('the 44px hit square only applies under a coarse pointer', () => {
    expect(TOUCH_HIT_44.split(' ').every((c) => c.startsWith('coarse:'))).toBe(true);
    expect(TOUCH_HIT_44).toContain('coarse:after:h-11');
  });
});
