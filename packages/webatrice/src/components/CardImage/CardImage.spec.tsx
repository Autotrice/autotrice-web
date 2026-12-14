import { act, fireEvent, render } from '@testing-library/react';

import { Images } from '@app/images';
import { resetAppIconStoreForTests, setServerDefaultIcon, setUserCustomIcon } from '@app/services';

import CardImage from './CardImage';

describe('CardImage', () => {
  beforeEach(() => {
    resetAppIconStoreForTests();
  });

  it('uses built-in Cockatrice logo by default and swaps to server/user icon when configured', () => {
    const { container } = render(<CardImage src={null} name="Missing Card" />);
    const img = () => container.querySelector('img') as HTMLImageElement;
    expect(img().getAttribute('src')).toBe(Images.Logo);

    act(() => setServerDefaultIcon('https://server.example/custom.png'));
    expect(img().getAttribute('src')).toBe('https://server.example/custom.png');

    act(() => setUserCustomIcon('https://user.example/override.png'));
    expect(img().getAttribute('src')).toBe('https://user.example/override.png');
  });

  it('falls back to built-in logo if a custom fallback URL fails to load', () => {
    setUserCustomIcon('https://broken.example/missing.png');
    const { container } = render(<CardImage src={null} name="Broken Fallback" />);
    const img = () => container.querySelector('img') as HTMLImageElement;
    expect(img().getAttribute('src')).toBe('https://broken.example/missing.png');

    fireEvent.error(img());
    expect(img().getAttribute('src')).toBe(Images.Logo);
  });
});
