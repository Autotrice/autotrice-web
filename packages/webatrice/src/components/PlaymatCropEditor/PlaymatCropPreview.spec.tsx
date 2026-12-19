import { fireEvent, render, screen } from '@testing-library/react';
import { games } from '@cockatrice/datatrice';

import PlaymatCropPreview from './PlaymatCropPreview';

const image = vi.hoisted(() => ({ params: [] as unknown[] }));

vi.mock('../PlaymatImage/PlaymatImage', () => ({
  default: ({ playmat }: { playmat: { params: unknown } }) => {
    image.params.push(playmat.params);
    return null;
  },
}));

const PARAMS = { marginPctL: 0.07, marginPctR: 0.07, verticalOffset: 0.33, zoom: 1 };
const PLAYMAT = { cardName: 'Island', cardProviderId: '', params: PARAMS };
const AREA = { width: 320, height: 120 };

const preview = () => screen.getByRole('img', { name: 'PlaymatSettings.crop.preview' });
const lastParams = () => image.params.at(-1) as games.PlaymatParams;

function renderPreview(onChange = vi.fn()) {
  render(<PlaymatCropPreview playmat={PLAYMAT} params={PARAMS} area={AREA} onChange={onChange} />);
  return onChange;
}

function startDrag(from = { x: 100, y: 100 }, to = { x: 100, y: 40 }) {
  fireEvent.pointerDown(preview(), { clientX: from.x, clientY: from.y, pointerId: 1 });
  fireEvent.pointerMove(preview(), { clientX: to.x, clientY: to.y, pointerId: 1 });
}

beforeEach(() => {
  image.params.length = 0;
});

describe('PlaymatCropPreview', () => {
  it('keeps its accessible name and explains the drag', () => {
    renderPreview();
    expect(preview()).toHaveAttribute('aria-label', 'PlaymatSettings.crop.preview');
    expect(screen.getByText('PlaymatSettings.crop.previewHint')).toBeInTheDocument();
  });

  it('shows the draft while dragging and commits it exactly once on release', () => {
    const onChange = renderPreview();
    startDrag();

    expect(onChange).not.toHaveBeenCalled();
    expect(lastParams()).toEqual({ ...PARAMS, verticalOffset: 0.83 });

    fireEvent.pointerUp(preview(), { clientX: 100, clientY: 40, pointerId: 1 });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith({ ...PARAMS, verticalOffset: 0.83 });
  });

  it('drops the draft on Escape without committing', () => {
    const onChange = renderPreview();
    startDrag();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(lastParams()).toEqual(PARAMS);

    fireEvent.pointerUp(preview(), { clientX: 100, clientY: 40, pointerId: 1 });
    expect(onChange).not.toHaveBeenCalled();
  });

  it('drops the draft on pointercancel without committing', () => {
    const onChange = renderPreview();
    startDrag();

    fireEvent.pointerCancel(preview(), { pointerId: 1 });
    fireEvent.pointerUp(preview(), { clientX: 100, clientY: 40, pointerId: 1 });
    expect(onChange).not.toHaveBeenCalled();
  });

  it('commits nothing when the pointer does not move', () => {
    const onChange = renderPreview();
    fireEvent.pointerDown(preview(), { clientX: 10, clientY: 10, pointerId: 1 });
    fireEvent.pointerMove(preview(), { clientX: 10, clientY: 10, pointerId: 1 });
    fireEvent.pointerUp(preview(), { clientX: 10, clientY: 10, pointerId: 1 });
    expect(onChange).not.toHaveBeenCalled();
  });
});
