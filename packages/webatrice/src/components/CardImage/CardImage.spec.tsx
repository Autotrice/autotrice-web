import { act, fireEvent, render } from '@testing-library/react';

import { Images } from '@app/images';
import { resetAppIconStoreForTests, setServerDefaultIcon } from '@app/services';

import CardImage from './CardImage';

describe('CardImage', () => {
  beforeEach(() => {
    resetAppIconStoreForTests();
  });

  it('uses the built-in icon by default and swaps to the server icon when configured', () => {
    const { container } = render(<CardImage src={null} name="Missing Card" />);
    const img = () => container.querySelector('img') as HTMLImageElement;
    expect(img().getAttribute('src')).toBe(Images.Logo);

    act(() => setServerDefaultIcon('https://server.example/custom.png'));
    expect(img().getAttribute('src')).toBe('https://server.example/custom.png');
  });

  it('falls back to built-in icon if the server icon fails to load', () => {
    setServerDefaultIcon('https://broken.example/missing.png');
    const { container } = render(<CardImage src={null} name="Broken Fallback" />);
    const img = () => container.querySelector('img') as HTMLImageElement;
    expect(img().getAttribute('src')).toBe('https://broken.example/missing.png');

    fireEvent.error(img());
    expect(img().getAttribute('src')).toBe(Images.Logo);
  });
});
