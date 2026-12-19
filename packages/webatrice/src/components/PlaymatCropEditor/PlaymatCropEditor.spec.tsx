import { fireEvent, render, screen } from '@testing-library/react';
import { games } from '@cockatrice/datatrice';

import PlaymatCropEditor from './PlaymatCropEditor';

vi.mock('../PlaymatImage/PlaymatImage', () => ({ default: () => null }));

it('exposes all four desktop crop parameters and commits only the changed parameter', () => {
  const onChange = vi.fn();
  render(<PlaymatCropEditor playmat={{ cardName: 'Island', cardProviderId: 'id', params: games.DEFAULT_PLAYMAT_PARAMS }}
    onChange={onChange} />);
  expect(screen.getAllByRole('slider')).toHaveLength(4);
  const zoom = screen.getByRole('slider', { name: 'PlaymatSettings.crop.zoom' });
  expect(zoom).toHaveAttribute('min', '0.1');
  expect(zoom).toHaveAttribute('max', '4');
  fireEvent.change(zoom, { target: { value: '2' } });
  expect(onChange).toHaveBeenCalledWith({ ...games.DEFAULT_PLAYMAT_PARAMS, zoom: 2 });
});

it('commits one preview drag on release', () => {
  const onChange = vi.fn();
  render(<PlaymatCropEditor playmat={{ cardName: 'Island', cardProviderId: 'id', params: games.DEFAULT_PLAYMAT_PARAMS }}
    onChange={onChange} />);
  const preview = screen.getByRole('img', { name: 'PlaymatSettings.crop.preview' });
  fireEvent.pointerDown(preview, { clientX: 0, clientY: 100, pointerId: 1 });
  fireEvent.pointerMove(preview, { clientX: 0, clientY: 40, pointerId: 1 });
  expect(onChange).not.toHaveBeenCalled();
  fireEvent.pointerUp(preview, { clientX: 0, clientY: 40, pointerId: 1 });
  expect(onChange).toHaveBeenCalledTimes(1);
  expect(onChange).toHaveBeenCalledWith({ ...games.DEFAULT_PLAYMAT_PARAMS, verticalOffset: 0.83 });
});
