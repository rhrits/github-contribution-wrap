/** Abort plumbing shared by the model paths so nothing can hang the UI. */

export class NarratorAbort extends Error {
  constructor(reason: string) {
    super(reason);
    this.name = "NarratorAbort";
  }
}

export type Watchdog = {
  signal: AbortSignal;
  /** Restart the inactivity timer (call on every progress event). */
  poke: () => void;
  /** Switch to a fixed deadline, e.g. once generation starts. */
  deadline: (ms: number) => void;
  dispose: () => void;
};

/** Aborts on the caller's signal, on `stallMs` without a poke, or after `hardMs` in total. */
export function watchdog(outer: AbortSignal | undefined, stallMs: number, hardMs: number): Watchdog {
  const controller = new AbortController();
  const abort = (reason: string) => {
    if (!controller.signal.aborted) controller.abort(new NarratorAbort(reason));
  };
  const onOuter = () => abort("cancelled");
  if (outer?.aborted) abort("cancelled");
  outer?.addEventListener("abort", onOuter, { once: true });

  let stall: ReturnType<typeof setTimeout> | undefined = setTimeout(() => abort("stalled"), stallMs);
  let fixed: ReturnType<typeof setTimeout> | undefined;
  const hard = setTimeout(() => abort("timed out"), hardMs);
  return {
    signal: controller.signal,
    poke() {
      if (stall === undefined) return;
      clearTimeout(stall);
      stall = setTimeout(() => abort("stalled"), stallMs);
    },
    deadline(ms) {
      if (stall !== undefined) clearTimeout(stall);
      stall = undefined;
      if (fixed !== undefined) clearTimeout(fixed);
      fixed = setTimeout(() => abort("timed out"), ms);
    },
    dispose() {
      if (stall !== undefined) clearTimeout(stall);
      if (fixed !== undefined) clearTimeout(fixed);
      clearTimeout(hard);
      outer?.removeEventListener("abort", onOuter);
    },
  };
}

/** Rejects as soon as `signal` aborts, even if `promise` never settles. */
export function raceAbort<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(signal.reason);
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener("abort", onAbort);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener("abort", onAbort);
        reject(error);
      },
    );
  });
}
