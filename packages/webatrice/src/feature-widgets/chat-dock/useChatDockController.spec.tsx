import { CHAT_DOCK_MARGIN_PX, PAGE_KEEP_PX } from '../../hooks/chatDockState';
import { measureDockSpace, placeDock } from './useChatDockController';

const placeAt = (el: HTMLElement, left: number, top = 0) => {
  el.getBoundingClientRect = () => ({ left, top } as DOMRect);
};

const sidebarAt = (left: number) => {
  const el = document.createElement('div');
  el.setAttribute('data-chat-dock-avoid', '');
  placeAt(el, left);
  return el;
};

const trayAt = (left: number, top: number, keep: number) => {
  const el = document.createElement('div');
  el.setAttribute('data-chat-dock-keep', String(keep));
  placeAt(el, left, top);
  return el;
};

const viewport = { width: 1440, height: 900 };
const dockRight = viewport.width - CHAT_DOCK_MARGIN_PX;

describe('measureDockSpace', () => {
  it('reserves the page keep beside the viewport margin when nothing is in the way', () => {
    expect(measureDockSpace(document.createElement('div'), viewport)).toEqual({
      inset: 0,
      room: dockRight - PAGE_KEEP_PX,
      liftedRoom: dockRight - PAGE_KEEP_PX,
      lift: 0,
    });
  });

  it('clamps the inset and the room to the left edge of an avoid element', () => {
    const root = document.createElement('div');
    root.append(sidebarAt(1152));

    expect(measureDockSpace(root, viewport)).toEqual({
      inset: 288,
      room: 1152 - CHAT_DOCK_MARGIN_PX - PAGE_KEEP_PX,
      liftedRoom: 1152 - CHAT_DOCK_MARGIN_PX - PAGE_KEEP_PX,
      lift: 0,
    });
  });

  it('never pushes the inset past the viewport for an avoid element off-screen to the right', () => {
    const root = document.createElement('div');
    root.append(sidebarAt(viewport.width + 100));

    expect(measureDockSpace(root, viewport)).toMatchObject({ inset: 0, room: dockRight - PAGE_KEEP_PX });
  });

  it('subtracts what a keep element holds and lifts the dock to its top', () => {
    const root = document.createElement('div');
    root.append(sidebarAt(1152), trayAt(76, 740, 600));

    expect(measureDockSpace(root, viewport)).toEqual({
      inset: 288,
      room: 1152 - CHAT_DOCK_MARGIN_PX - 76 - 600,
      liftedRoom: 1152 - CHAT_DOCK_MARGIN_PX - 76 - CHAT_DOCK_MARGIN_PX,
      lift: 160,
    });
  });

  it('subtracts exactly the keep attribute value from the room, not from the lifted room', () => {
    const root = document.createElement('div');
    const tray = trayAt(76, 740, 0);
    root.append(tray);
    const without = measureDockSpace(root, viewport);

    tray.setAttribute('data-chat-dock-keep', '250');
    const withKeep = measureDockSpace(root, viewport);

    expect(without.room - withKeep.room).toBe(250);
    expect(withKeep.liftedRoom).toBe(without.liftedRoom);
    expect(withKeep.lift).toBe(without.lift);
  });

  it('clamps every measurement at zero', () => {
    const root = document.createElement('div');
    root.append(trayAt(viewport.width + 100, viewport.height + 100, 9999));

    expect(measureDockSpace(root, viewport)).toEqual({ inset: 0, room: 0, liftedRoom: 0, lift: 0 });
  });
});

describe('placeDock', () => {
  it('keeps the dock on the bottom edge when it fits beside the page', () => {
    expect(placeDock({ inset: 0, room: 100, liftedRoom: 100, lift: 0 }, 3)).toEqual({ room: 100, bottom: 0 });
    expect(placeDock({ inset: 288, room: 468, liftedRoom: 1052, lift: 160 }, 2)).toEqual({ room: 468, bottom: 0 });
  });

  it('returns the lifted room on the tray when the row no longer fits', () => {
    expect(placeDock({ inset: 288, room: 467, liftedRoom: 1052, lift: 160 }, 2)).toEqual({ room: 1052, bottom: 160 });
  });
});
