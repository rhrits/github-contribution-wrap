type Job = { key: object; run: () => void };

const queue: Job[] = [];
let scheduled = false;

type IdleWindow = Window & {
  requestIdleCallback?: (cb: (deadline: { timeRemaining: () => number; didTimeout: boolean }) => void, o?: { timeout: number }) => number;
};

function pump() {
  scheduled = false;
  const w = window as IdleWindow;
  const work = (deadline?: { timeRemaining: () => number }) => {
    const until = performance.now() + 12;
    while (queue.length) {
      const job = queue.shift();
      job?.run();
      const left = deadline ? deadline.timeRemaining() : until - performance.now();
      if (left < 4) break;
    }
    if (queue.length) schedule();
  };
  if (w.requestIdleCallback) w.requestIdleCallback(work, { timeout: 400 });
  else window.setTimeout(() => work(), 16);
}

function schedule() {
  if (scheduled || typeof window === "undefined") return;
  scheduled = true;
  pump();
}

/**
 * Run `run` when the main thread is idle. A newer job with the same `key` replaces a queued one,
 * so rapid palette/toggle changes only render each thumbnail once. Returns a cancel function.
 */
export function idle(key: object, run: () => void): () => void {
  const existing = queue.findIndex((job) => job.key === key);
  if (existing >= 0) queue.splice(existing, 1);
  const job = { key, run };
  queue.push(job);
  schedule();
  return () => {
    const index = queue.indexOf(job);
    if (index >= 0) queue.splice(index, 1);
  };
}
