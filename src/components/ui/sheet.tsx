"use client";

import { X } from "lucide-react";
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import styles from "./sheet.module.css";

type SheetProps = {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  /** Short line under the title. */
  description?: ReactNode;
  children: ReactNode;
  /** Sticky footer (actions). */
  footer?: ReactNode;
  /** Desktop side panel width in px. */
  width?: number;
};

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
const EXIT_MS = 220;

/**
 * Bottom sheet on phones, side panel from 760px up. Focus is trapped while open and restored on
 * close; Escape, the scrim, the close button or a downward swipe on the grip close it.
 */
export function Sheet({ open, onClose, title, description, children, footer, width = 420 }: SheetProps) {
  const anchorRef = useRef<HTMLSpanElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const restoreRef = useRef<HTMLElement | null>(null);
  const dragRef = useRef<{ y: number; t: number; dy: number } | null>(null);
  const titleId = useId();
  const descId = useId();
  const [present, setPresent] = useState(open);
  const [closing, setClosing] = useState(false);
  const [palette, setPalette] = useState<string | null>(null);
  const [drag, setDrag] = useState(0);

  // Derive mount/exit state from `open` during render so the exit animation can play before unmount.
  if (open && !present) setPresent(true);
  if (open && closing) setClosing(false);
  if (!open && present && !closing) setClosing(true);

  useEffect(() => {
    if (!closing) return;
    const timer = window.setTimeout(() => {
      setPresent(false);
      setClosing(false);
      setDrag(0);
    }, EXIT_MS);
    return () => window.clearTimeout(timer);
  }, [closing]);

  useEffect(() => {
    if (!open) return;
    restoreRef.current = document.activeElement as HTMLElement | null;
    setPalette(anchorRef.current?.closest("[data-palette]")?.getAttribute("data-palette") ?? null);
    const root = document.documentElement;
    const previous = root.style.overflow;
    root.style.overflow = "hidden";
    const frame = window.requestAnimationFrame(() => {
      const panel = panelRef.current;
      const first = panel?.querySelector<HTMLElement>("[data-autofocus]") ?? panel?.querySelector<HTMLElement>(FOCUSABLE);
      (first ?? panel)?.focus({ preventScroll: true });
    });
    return () => {
      window.cancelAnimationFrame(frame);
      root.style.overflow = previous;
      restoreRef.current?.focus?.({ preventScroll: true });
    };
  }, [open]);

  const onKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLDivElement>) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onClose();
        return;
      }
      if (event.key !== "Tab") return;
      const nodes = Array.from(panelRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []).filter(
        (node) => node.offsetParent !== null,
      );
      if (!nodes.length) {
        event.preventDefault();
        return;
      }
      const first = nodes[0];
      const last = nodes[nodes.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    },
    [onClose],
  );

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    dragRef.current = { y: event.clientY, t: performance.now(), dy: 0 };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const state = dragRef.current;
    if (!state) return;
    state.dy = Math.max(0, event.clientY - state.y);
    setDrag(state.dy);
  };
  const onPointerUp = () => {
    const state = dragRef.current;
    dragRef.current = null;
    if (!state) return;
    const velocity = state.dy / Math.max(1, performance.now() - state.t);
    if (state.dy > 90 || velocity > 0.6) onClose();
    else setDrag(0);
  };

  return (
    <>
      <span ref={anchorRef} hidden />
      {present
        ? createPortal(
            <div
              className={[styles.root, closing ? styles.closing : ""].join(" ")}
              data-palette={palette ?? undefined}
              onKeyDown={onKeyDown}
            >
              <div className={styles.scrim} onClick={onClose} aria-hidden="true" />
              <div
                ref={panelRef}
                role="dialog"
                aria-modal="true"
                aria-labelledby={titleId}
                aria-describedby={description ? descId : undefined}
                tabIndex={-1}
                className={[styles.panel, "paper"].join(" ")}
                style={{ "--sheet-w": `${width}px`, transform: drag ? `translateY(${drag}px)` : undefined } as CSSProperties}
              >
                <div
                  className={styles.grip}
                  onPointerDown={onPointerDown}
                  onPointerMove={onPointerMove}
                  onPointerUp={onPointerUp}
                  onPointerCancel={onPointerUp}
                >
                  <span className={styles.handle} aria-hidden="true" />
                  <div className={styles.header}>
                    <div className={styles.titles}>
                      <h2 id={titleId} className={styles.title}>
                        {title}
                      </h2>
                      {description ? (
                        <p id={descId} className={styles.description}>
                          {description}
                        </p>
                      ) : null}
                    </div>
                    <button type="button" className={styles.close} onClick={onClose} aria-label="Close">
                      <X size={20} aria-hidden="true" />
                    </button>
                  </div>
                </div>
                <div className={styles.body}>{children}</div>
                {footer ? <div className={styles.footer}>{footer}</div> : null}
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
