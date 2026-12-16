import { TRAY_DOCK_GAP_PX, TRAY_HAND_MIN_PX, TRAY_MOBILE_TOGGLE_PX, trayCardSize, trayKeepPx } from './BoardTray';

describe('trayCardSize', () => {
  it('sizes the card from the room left under the tray chrome, and the mobile toggle above the hand', () => {
    expect(trayCardSize(170).height).toBe(108);
    expect(trayCardSize(170, TRAY_MOBILE_TOGGLE_PX).height).toBe(76);
    expect(trayCardSize(20, TRAY_MOBILE_TOGGLE_PX).height).toBe(0);
  });
});

describe('trayKeepPx', () => {
  it('keeps everything but the flexible hand, plus a minimum hand and a gap before the chat dock', () => {
    expect(trayKeepPx({ trayWidth: 1000, paddingRight: 320, flexWidth: 200, hasHand: true }))
      .toBe(1000 - 320 - 200 + TRAY_HAND_MIN_PX + TRAY_DOCK_GAP_PX);
  });

  it('keeps only the fixed parts for a spectator, whose tray has no hand', () => {
    expect(trayKeepPx({ trayWidth: 1000, paddingRight: 8, flexWidth: 700, hasHand: false })).toBe(292 + TRAY_DOCK_GAP_PX);
  });
});
