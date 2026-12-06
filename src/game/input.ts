import { ROAD_HALF_WIDTH } from "./track";

/**
 * Keyboard (A/D, arrows, Space) and relative drag-to-steer on a touch surface. Dragging maps
 * finger travel to a lateral target relative to where the glider was when the finger went down,
 * so the thumb never covers the vehicle.
 */
export class InputController {
  axis = 0;
  dragTarget: number | null = null;
  /** Set on any player input; the engine clears it after reading. */
  touched = false;
  private flareQueued = false;
  private left = false;
  private right = false;
  private pointerId: number | null = null;
  private startX = 0;
  private startLat = 0;
  private disposed = false;

  constructor(
    private readonly surface: HTMLElement,
    private readonly getLat: () => number,
    private readonly onPauseKey: () => void,
  ) {
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("blur", this.onBlur);
    surface.addEventListener("pointerdown", this.onPointerDown);
    surface.addEventListener("pointermove", this.onPointerMove);
    surface.addEventListener("pointerup", this.onPointerUp);
    surface.addEventListener("pointercancel", this.onPointerUp);
    surface.addEventListener("touchmove", this.preventDefault, { passive: false });
    surface.addEventListener("contextmenu", this.preventDefault);
  }

  /** Requests a flare from an on-screen button. */
  requestFlare() {
    this.flareQueued = true;
    this.touched = true;
  }

  consumeFlare() {
    const queued = this.flareQueued;
    this.flareQueued = false;
    return queued;
  }

  private updateAxis() {
    this.axis = (this.right ? 1 : 0) - (this.left ? 1 : 0);
    if (this.axis !== 0) this.dragTarget = null;
  }

  private onKeyDown = (event: KeyboardEvent) => {
    if (event.target instanceof HTMLElement && event.target.closest("input, textarea, select")) return;
    const key = event.key.toLowerCase();
    if (key === "arrowleft" || key === "a") this.left = true;
    else if (key === "arrowright" || key === "d") this.right = true;
    else if (key === " " || key === "spacebar") {
      // Space on a focused HUD button would also click it; the flare is the only Space action.
      event.preventDefault();
      if (!event.repeat) this.flareQueued = true;
    } else if (key === "escape" || key === "p") {
      if (!event.repeat) this.onPauseKey();
      return;
    } else return;
    event.preventDefault();
    this.touched = true;
    this.updateAxis();
  };

  private onKeyUp = (event: KeyboardEvent) => {
    const key = event.key.toLowerCase();
    if (key === "arrowleft" || key === "a") this.left = false;
    else if (key === "arrowright" || key === "d") this.right = false;
    else return;
    this.updateAxis();
  };

  private onBlur = () => {
    this.left = false;
    this.right = false;
    this.pointerId = null;
    this.updateAxis();
  };

  private onPointerDown = (event: PointerEvent) => {
    if (event.button !== 0 && event.pointerType === "mouse") return;
    this.pointerId = event.pointerId;
    this.startX = event.clientX;
    this.startLat = this.getLat();
    this.dragTarget = this.startLat;
    this.touched = true;
    try {
      this.surface.setPointerCapture(event.pointerId);
    } catch {
      // Capture can fail if the pointer is already gone; steering still works without it.
    }
  };

  private onPointerMove = (event: PointerEvent) => {
    if (event.pointerId !== this.pointerId) return;
    const width = Math.max(240, this.surface.clientWidth);
    const metresPerPixel = (ROAD_HALF_WIDTH * 2) / (width * 0.8);
    this.dragTarget = this.startLat + (event.clientX - this.startX) * metresPerPixel;
    this.touched = true;
  };

  private onPointerUp = (event: PointerEvent) => {
    if (event.pointerId !== this.pointerId) return;
    this.pointerId = null;
    this.dragTarget = null;
  };

  private preventDefault = (event: Event) => {
    if (event.cancelable) event.preventDefault();
  };

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
    window.removeEventListener("blur", this.onBlur);
    this.surface.removeEventListener("pointerdown", this.onPointerDown);
    this.surface.removeEventListener("pointermove", this.onPointerMove);
    this.surface.removeEventListener("pointerup", this.onPointerUp);
    this.surface.removeEventListener("pointercancel", this.onPointerUp);
    this.surface.removeEventListener("touchmove", this.preventDefault);
    this.surface.removeEventListener("contextmenu", this.preventDefault);
  }
}
