import type { Activators, SensorInstance, SensorProps } from '@dnd-kit/core';

import { TOUCH_SLOP_PX, touchPanAxisOf, type TouchPanAxis } from './touchGesture';

export interface Coordinates {
  x: number;
  y: number;
}

export interface GamePointerSensorOptions {
  activationDistance: number;
  instances?: Set<GamePointerSensor>;
}

export interface PointerGestureData {
  activationDistance?: number;
  onRelease?: (event: PointerEvent) => void;
}

function gestureData(props: SensorProps<GamePointerSensorOptions>): PointerGestureData | undefined {
  return props.activeNode.data.current as PointerGestureData | undefined;
}

function coordinatesOf(event: PointerEvent): Coordinates {
  return { x: event.clientX, y: event.clientY };
}

export class GamePointerSensor implements SensorInstance {
  static activators: Activators<GamePointerSensorOptions> = [
    {
      eventName: 'onPointerDown',
      handler: ({ nativeEvent }: { nativeEvent: PointerEvent }, _options, { active }) => {
        if (nativeEvent.button !== 0) {
          return false;
        }
        const seat = (active.data.current as PointerGestureData | undefined)?.activationDistance != null;
        return seat || nativeEvent.isPrimary;
      },
    },
  ];

  autoScrollEnabled: boolean;

  private activated = false;
  private readonly initial: Coordinates;
  private readonly distance: number;
  private readonly panAxis: TouchPanAxis | null;
  private readonly window: Window;
  private readonly pointerId: number;

  constructor(private readonly props: SensorProps<GamePointerSensorOptions>) {
    props.options.instances?.add(this);
    const event = props.event as PointerEvent;
    const data = gestureData(props);
    this.initial = coordinatesOf(event);
    const touch = event.pointerType === 'touch';
    const distance = data?.activationDistance ?? props.options.activationDistance;
    this.distance = touch && data?.activationDistance != null ? Math.max(distance, TOUCH_SLOP_PX) : distance;
    this.panAxis = touch ? touchPanAxisOf(event.target) : null;
    this.autoScrollEnabled = data?.activationDistance == null;
    this.pointerId = event.pointerId;
    this.window = (event.target as Node | null)?.ownerDocument?.defaultView ?? window;
    this.window.addEventListener('pointerdown', this.handleOtherPointer, true);
    this.window.addEventListener('pointermove', this.handleMove);
    this.window.addEventListener('pointerup', this.handleEnd);
    this.window.addEventListener('pointercancel', this.handleCancel);
    this.window.addEventListener('keydown', this.handleKeydown);
    this.window.addEventListener('resize', this.handleCancel);
    this.window.addEventListener('dragstart', preventDefault);
  }

  dispose() {
    this.detach();
  }

  /**
   * Ends a press that has not become a drag yet, as Escape does: it never becomes one, and its release is no click
   * either. A drag already under way is left alone.
   */
  cancelPress() {
    if (!this.activated) {
      this.handleCancel();
    }
  }

  private detach() {
    this.props.options.instances?.delete(this);
    this.window.removeEventListener('pointerdown', this.handleOtherPointer, true);
    this.window.removeEventListener('pointermove', this.handleMove);
    this.window.removeEventListener('pointerup', this.handleEnd);
    this.window.removeEventListener('pointercancel', this.handleCancel);
    this.window.removeEventListener('keydown', this.handleKeydown);
    this.window.removeEventListener('resize', this.handleCancel);
    this.window.removeEventListener('dragstart', preventDefault);
  }

  // A second finger makes it a pinch or two-finger pan of the board (#576), never a card drag: cancel the press, or
  // the drag if it already started, so nothing is dropped.
  private handleOtherPointer = (event: PointerEvent) => {
    if (event.pointerType === 'touch' && event.pointerId !== this.pointerId) {
      this.handleCancel();
    }
  };

  private handleMove = (event: PointerEvent) => {
    if (event.pointerId !== this.pointerId) {
      return;
    }
    const coordinates = coordinatesOf(event);
    if (!this.activated) {
      const dx = Math.abs(coordinates.x - this.initial.x);
      const dy = Math.abs(coordinates.y - this.initial.y);
      if (dx <= this.distance && dy <= this.distance) {
        return;
      }
      // Movement along the pan axis belongs to the browser's scroll, which ends this press with pointercancel.
      if ((this.panAxis === 'x' && dx >= dy) || (this.panAxis === 'y' && dy >= dx)) {
        return;
      }
      this.activated = true;
      this.props.onStart(this.initial);
    }
    if (event.cancelable) {
      event.preventDefault();
    }
    this.props.onMove(coordinates);
  };

  private handleEnd = (event: PointerEvent) => {
    if (event.pointerId !== this.pointerId) {
      return;
    }
    this.detach();
    if (!this.activated) {
      this.props.onAbort(this.props.active);
      gestureData(this.props)?.onRelease?.(event);
    }
    this.props.onEnd();
  };

  private handleCancel = () => {
    this.detach();
    if (!this.activated) {
      this.props.onAbort(this.props.active);
    }
    this.props.onCancel();
  };

  private handleKeydown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      this.handleCancel();
    }
  };
}

function preventDefault(event: Event) {
  event.preventDefault();
}
