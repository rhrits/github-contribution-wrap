"use client";

import { X } from "lucide-react";
import { useEffect, useSyncExternalStore } from "react";
import styles from "./toast.module.css";

export type ToastTone = "info" | "success" | "error";

export type ToastOptions = {
  tone?: ToastTone;
  /** Milliseconds before auto-dismiss; 0 keeps it until closed. */
  duration?: number;
};

type ToastItem = { id: number; message: string; tone: ToastTone; duration: number };

let items: ToastItem[] = [];
let nextId = 1;
const listeners = new Set<() => void>();
const EMPTY: ToastItem[] = [];

function emit() {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function dismissToast(id: number) {
  items = items.filter((item) => item.id !== id);
  emit();
}

/** Shows a short message in the nearest mounted `<Toaster />`. Returns the toast id. */
export function toast(message: string, options: ToastOptions = {}) {
  const item: ToastItem = {
    id: nextId++,
    message,
    tone: options.tone ?? "info",
    duration: options.duration ?? (options.tone === "error" ? 6000 : 3200),
  };
  items = [...items.slice(-2), item];
  emit();
  return item.id;
}

/** Mount once inside the palette wrapper. Messages are announced politely (errors assertively). */
export function Toaster() {
  const list = useSyncExternalStore(subscribe, () => items, () => EMPTY);
  return (
    <div className={styles.region}>
      <div role="status" aria-live="polite" className={styles.stack}>
        {list
          .filter((item) => item.tone !== "error")
          .map((item) => (
            <ToastCard key={item.id} item={item} />
          ))}
      </div>
      <div role="alert" aria-live="assertive" className={styles.stack}>
        {list
          .filter((item) => item.tone === "error")
          .map((item) => (
            <ToastCard key={item.id} item={item} />
          ))}
      </div>
    </div>
  );
}

function ToastCard({ item }: { item: ToastItem }) {
  useEffect(() => {
    if (!item.duration) return;
    const timer = window.setTimeout(() => dismissToast(item.id), item.duration);
    return () => window.clearTimeout(timer);
  }, [item.id, item.duration]);

  return (
    <div className={[styles.toast, styles[item.tone]].join(" ")}>
      <span className={styles.dot} aria-hidden="true" />
      <span className={styles.message}>{item.message}</span>
      <button type="button" className={styles.close} onClick={() => dismissToast(item.id)} aria-label="Dismiss">
        <X size={16} aria-hidden="true" />
      </button>
    </div>
  );
}
