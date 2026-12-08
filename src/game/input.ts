export type InputAction = "menu" | "enter" | "foot" | "map" | "weather" | "daytime" | "taunt" | "photo";

/**
 * Driving and walking input. Keyboard is read here; the on-screen joystick and pedals write into `touch`.
 * `steer` is -1 (left) … 1 (right), `throttle` is -1 (brake / reverse) … 1 (accelerate).
 */
export class InputController {
  readonly touch = { steer: 0, gas: false, brake: false, fire: false };
  private keys = new Set<string>();
  private boostQueued = false;
  private disposed = false;

  constructor(
    private readonly surface: HTMLElement,
    private readonly onAction: (action: InputAction) => void,
    private readonly onTap: (clientX: number, clientY: number) => void,
  ) {
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("blur", this.reset);
    surface.addEventListener("pointerdown", this.onPointerDown);
    surface.addEventListener("pointerup", this.onPointerUp);
    surface.addEventListener("touchmove", this.preventDefault, { passive: false });
    surface.addEventListener("contextmenu", this.preventDefault);
  }

  get steer() {
    const keyboard = (this.has("arrowright", "d") ? 1 : 0) - (this.has("arrowleft", "a") ? 1 : 0);
    return keyboard !== 0 ? keyboard : this.touch.steer;
  }

  get throttle() {
    const gas = this.has("arrowup", "w") || this.touch.gas;
    const brake = this.has("arrowdown", "s") || this.touch.brake;
    return (gas ? 1 : 0) - (brake ? 1 : 0);
  }

  /** In the car: boost. */
  get boostHeld() {
    return this.has(" ", "shift");
  }

  /** On foot: Shift runs, Space (or J, or the touch button) fires the zapper. */
  get runHeld() {
    return this.has("shift");
  }

  get fireHeld() {
    return this.has(" ", "j") || this.touch.fire;
  }

  /** In the ring: J or Space jabs (`fireHeld`), K hooks, L or the brake key holds the guard up. */
  get hookHeld() {
    return this.has("k");
  }

  get guardHeld() {
    return this.has("l");
  }

  requestBoost() {
    this.boostQueued = true;
  }

  consumeBoost() {
    const queued = this.boostQueued;
    this.boostQueued = false;
    return queued;
  }

  reset = () => {
    this.keys.clear();
    this.touch.steer = 0;
    this.touch.gas = false;
    this.touch.brake = false;
    this.touch.fire = false;
  };

  private has(...names: string[]) {
    return names.some((name) => this.keys.has(name));
  }

  private onKeyDown = (event: KeyboardEvent) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const key = event.key.toLowerCase();
    // Escape always reaches the menu handler, so it can close an overlay even from a search field.
    if (key === "escape") {
      if (!event.repeat) this.onAction("menu");
      return;
    }
    const target = event.target instanceof HTMLElement ? event.target : null;
    if (target?.closest("input, textarea, select, [role=dialog]")) return;
    if (key === "p" || key === "m" || key === "f") {
      if (!event.repeat) this.onAction(key === "p" ? "menu" : key === "m" ? "map" : "foot");
      return;
    }
    const extra: Record<string, InputAction> = { v: "weather", n: "daytime", q: "taunt", c: "photo" };
    if (extra[key]) {
      if (!event.repeat) this.onAction(extra[key]);
      return;
    }
    if (key === "enter" || key === "e") {
      // Enter on a focused button or link is a click on it, not "walk in".
      if (key === "enter" && target?.closest("button, a")) return;
      // Without this the key's own keypress would "click" whatever the opened overlay focuses next.
      event.preventDefault();
      if (!event.repeat) this.onAction("enter");
      return;
    }
    if (["arrowup", "arrowdown", "arrowleft", "arrowright", "w", "a", "s", "d", " ", "shift", "j", "k", "l"].includes(key)) {
      // Space on a focused HUD button would also click it; driving keys never activate buttons.
      if (key === " " || key.startsWith("arrow")) event.preventDefault();
      this.keys.add(key);
    }
  };

  private onKeyUp = (event: KeyboardEvent) => {
    this.keys.delete(event.key.toLowerCase());
  };

  private down: { id: number; x: number; y: number; t: number } | null = null;

  private onPointerDown = (event: PointerEvent) => {
    this.down = { id: event.pointerId, x: event.clientX, y: event.clientY, t: event.timeStamp };
  };

  private onPointerUp = (event: PointerEvent) => {
    const down = this.down;
    this.down = null;
    if (!down || down.id !== event.pointerId) return;
    if (event.timeStamp - down.t > 400 || Math.hypot(event.clientX - down.x, event.clientY - down.y) > 12) return;
    this.onTap(event.clientX, event.clientY);
  };

  private preventDefault = (event: Event) => {
    event.preventDefault();
  };

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
    window.removeEventListener("blur", this.reset);
    this.surface.removeEventListener("pointerdown", this.onPointerDown);
    this.surface.removeEventListener("pointerup", this.onPointerUp);
    this.surface.removeEventListener("touchmove", this.preventDefault);
    this.surface.removeEventListener("contextmenu", this.preventDefault);
  }
}
