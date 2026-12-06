"use client";

import { ArrowUpToLine, EyeOff, RotateCcw, RotateCw, Trash2 } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { SETTLED_T, hitTest, renderCard, type CardDef, type ElementTransform, type Format, type HitBox, type PlacedSticker } from "@/engine";
import type { Palette } from "@/engine/palettes";
import type { CardCustomisation, StudioState } from "@/lib/studio/store";
import type { WrapData, YearStats } from "@/lib/wrap/types";
import {
  clampScale,
  perCardWithDraft,
  stickerOf,
  transformOf,
  wrapAngle,
  type Draft,
  type Selection,
} from "./customise";
import { backingSize, buildFrame, fitAspect, prefersReducedMotion } from "./frame";
import styles from "./stage.module.css";

type StageProps = {
  card: CardDef;
  format: Format;
  palette: Palette;
  data: WrapData;
  year: YearStats;
  state: StudioState;
  avatar: CanvasImageSource | null;
  ready: boolean;
  selection: Selection | null;
  onSelect: (selection: Selection | null) => void;
  updateCard: (cardId: string, change: (current: CardCustomisation) => CardCustomisation) => void;
  showSafe: boolean;
  /** Bump to replay the intro animation. */
  replayToken: number;
  onAnimatingChange?: (animating: boolean) => void;
};

type Pt = { x: number; y: number };

type Gesture = {
  mode: "move" | "scale" | "rotate" | "pinch";
  sel: Selection;
  cardId: string;
  start: Pt;
  centre: Pt;
  hitRotation: number;
  base: ElementTransform | PlacedSticker;
  pinch: { dist: number; angle: number; mid: Pt } | null;
  moved: boolean;
};

const SNAP_CSS = 8;
const ROTATE_SNAP = (4 * Math.PI) / 180;
const MAX_BACKING = 1600;

function isSticker(value: ElementTransform | PlacedSticker): value is PlacedSticker {
  return "key" in value;
}

export function Stage({
  card,
  format,
  palette,
  data,
  year,
  state,
  avatar,
  ready,
  selection,
  onSelect,
  updateCard,
  showSafe,
  replayToken,
  onAnimatingChange,
}: StageProps) {
  const areaRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const surfaceRef = useRef<HTMLDivElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const guideVRef = useRef<HTMLDivElement>(null);
  const guideHRef = useRef<HTMLDivElement>(null);
  const [area, setArea] = useState({ w: 0, h: 0 });

  const css = useMemo(() => (area.w > 0 && area.h > 0 ? fitAspect(format, area.w, area.h) : { w: 0, h: 0 }), [format, area]);
  const backing = useMemo(() => (css.w ? backingSize(format, css.w, css.h, MAX_BACKING) : { w: 1, h: 1 }), [format, css]);

  // Everything the imperative draw loop needs, refreshed every React render.
  const live = useRef({ card, format, palette, data, year, state, avatar, ready, selection, backing, css });
  useLayoutEffect(() => {
    live.current = { card, format, palette, data, year, state, avatar, ready, selection, backing, css };
  });

  const hitsRef = useRef<HitBox[]>([]);
  const draftRef = useRef<Draft | null>(null);
  const gestureRef = useRef<Gesture | null>(null);
  const pointersRef = useRef(new Map<number, Pt>());
  const pointerFocus = useRef(false);
  const animRef = useRef<{ start: number } | null>(null);
  const rafRef = useRef(0);
  const guidesRef = useRef({ v: false, h: false });
  const animatingCb = useRef(onAnimatingChange);
  useLayoutEffect(() => {
    animatingCb.current = onAnimatingChange;
  });

  useEffect(() => {
    const node = areaRef.current;
    if (!node) return;
    const measure = () => setArea({ w: node.clientWidth, h: node.clientHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(node);
    return () => ro.disconnect();
  }, []);

  /* ---------------------------------------------------------------- overlay (imperative) */

  const syncOverlay = useCallback(() => {
    const { selection: sel, backing: b, css: c } = live.current;
    const box = boxRef.current;
    const bar = toolbarRef.current;
    const k = c.w / b.w;
    const hit = sel ? hitsRef.current.find((hb) => hb.id === sel.id && hb.kind === sel.kind) : null;
    if (guideVRef.current) guideVRef.current.style.opacity = guidesRef.current.v ? "1" : "0";
    if (guideHRef.current) guideHRef.current.style.opacity = guidesRef.current.h ? "1" : "0";
    if (!box || !bar) return;
    if (!hit || !k) {
      box.style.display = "none";
      bar.style.display = "none";
      return;
    }
    const w = hit.rect.w * k;
    const h = hit.rect.h * k;
    const cx = (hit.rect.x + hit.rect.w / 2) * k;
    const cy = (hit.rect.y + hit.rect.h / 2) * k;
    box.style.display = "block";
    box.style.width = `${w}px`;
    box.style.height = `${h}px`;
    box.style.transform = `translate(${cx - w / 2}px, ${cy - h / 2}px) rotate(${hit.rotation}rad)`;
    // Axis-aligned bounds of the rotated box, for placing the toolbar clear of it.
    const cos = Math.abs(Math.cos(hit.rotation));
    const sin = Math.abs(Math.sin(hit.rotation));
    const halfH = (w * sin + h * cos) / 2;
    bar.style.display = gestureRef.current ? "none" : "flex";
    const barW = bar.offsetWidth || 160;
    const barH = bar.offsetHeight || 40;
    let top = cy - halfH - barH - 34;
    if (top < 4) top = Math.min(c.h - barH - 4, cy + halfH + 14);
    const left = Math.max(4, Math.min(c.w - barW - 4, cx - barW / 2));
    bar.style.transform = `translate(${left}px, ${Math.max(4, top)}px)`;
  }, []);

  /* ---------------------------------------------------------------- drawing */

  const drawNow = useCallback(() => {
    const canvas = canvasRef.current;
    const L = live.current;
    if (!canvas || !L.ready || !L.css.w) return;
    if (canvas.width !== L.backing.w || canvas.height !== L.backing.h) {
      canvas.width = L.backing.w;
      canvas.height = L.backing.h;
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const draft = draftRef.current;
    const frame = buildFrame({
      format: L.format,
      w: L.backing.w,
      h: L.backing.h,
      palette: L.palette,
      data: L.data,
      year: L.year,
      state: { show: L.state.show, perCard: perCardWithDraft(L.state.perCard, draft) },
      avatar: L.avatar,
      quality: 0.8,
    });
    const anim = animRef.current;
    const t = anim ? (performance.now() - anim.start) / 1000 : SETTLED_T;
    const hits: HitBox[] = [];
    renderCard(ctx, L.card.id, frame, { t, still: !anim, hits });
    hitsRef.current = hits;
    syncOverlay();
    return t;
  }, [syncOverlay]);

  const requestDraw = useCallback(() => {
    if (rafRef.current) return;
    const step = () => {
      rafRef.current = 0;
      const t = drawNow();
      const anim = animRef.current;
      if (anim && t !== undefined && t >= SETTLED_T) {
        animRef.current = null;
        animatingCb.current?.(false);
        drawNow();
        return;
      }
      if (anim) rafRef.current = requestAnimationFrame(step);
    };
    rafRef.current = requestAnimationFrame(step);
  }, [drawNow]);

  const stopAnimation = useCallback(() => {
    if (!animRef.current) return;
    animRef.current = null;
    animatingCb.current?.(false);
  }, []);

  // Replay the intro whenever the card changes or the user asks for it.
  useEffect(() => {
    if (!ready || prefersReducedMotion()) {
      requestDraw();
      return;
    }
    animRef.current = { start: performance.now() };
    animatingCb.current?.(true);
    requestDraw();
  }, [card.id, replayToken, ready, requestDraw]);

  // Redraw when any input changes.
  useEffect(() => {
    requestDraw();
  }, [requestDraw, format, palette, data, year, state, avatar, selection, backing, css]);

  useEffect(
    () => () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    },
    [],
  );

  /* ---------------------------------------------------------------- editing helpers */

  const baseOf = useCallback((sel: Selection, cardId: string): ElementTransform | PlacedSticker | null => {
    const s = live.current.state;
    return sel.kind === "element" ? transformOf(s, cardId, sel.id) : stickerOf(s, cardId, sel.id);
  }, []);

  const setDraft = useCallback(
    (g: Gesture, value: ElementTransform | PlacedSticker) => {
      draftRef.current = isSticker(value)
        ? { cardId: g.cardId, kind: "sticker", id: g.sel.id, sticker: value }
        : { cardId: g.cardId, kind: "element", id: g.sel.id, transform: value };
      requestDraw();
    },
    [requestDraw],
  );

  const commit = useCallback(
    (cardId: string, sel: Selection, value: ElementTransform | PlacedSticker) => {
      updateCard(cardId, (current) =>
        isSticker(value)
          ? { ...current, stickers: current.stickers.map((st) => (st.key === sel.id ? value : st)) }
          : { ...current, transforms: { ...current.transforms, [sel.id]: value } },
      );
    },
    [updateCard],
  );

  const toCanvas = useCallback((clientX: number, clientY: number): Pt => {
    const rect = canvasRef.current?.getBoundingClientRect();
    const b = live.current.backing;
    if (!rect || !rect.width) return { x: 0, y: 0 };
    return { x: ((clientX - rect.left) * b.w) / rect.width, y: ((clientY - rect.top) * b.h) / rect.height };
  }, []);

  const beginGesture = useCallback(
    (mode: Gesture["mode"], sel: Selection, start: Pt): Gesture | null => {
      const cardId = live.current.card.id;
      const base = baseOf(sel, cardId);
      const hit = hitsRef.current.find((hb) => hb.id === sel.id && hb.kind === sel.kind);
      if (!base || !hit) return null;
      return {
        mode,
        sel,
        cardId,
        start,
        centre: { x: hit.rect.x + hit.rect.w / 2, y: hit.rect.y + hit.rect.h / 2 },
        hitRotation: hit.rotation,
        base,
        pinch: null,
        moved: false,
      };
    },
    [baseOf],
  );

  const startPinch = useCallback((g: Gesture) => {
    const pts = [...pointersRef.current.values()];
    if (pts.length < 2) return;
    const [a, b] = pts;
    g.mode = "pinch";
    g.pinch = { dist: Math.hypot(b.x - a.x, b.y - a.y) || 1, angle: Math.atan2(b.y - a.y, b.x - a.x), mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
    // Continue from wherever the one-finger drag left the item.
    const d = draftRef.current;
    if (d) g.base = d.kind === "sticker" ? d.sticker : d.transform;
    const hit = hitsRef.current.find((hb) => hb.id === g.sel.id && hb.kind === g.sel.kind);
    if (hit) {
      g.centre = { x: hit.rect.x + hit.rect.w / 2, y: hit.rect.y + hit.rect.h / 2 };
      g.hitRotation = hit.rotation;
    }
  }, []);

  const moved = useCallback((base: ElementTransform | PlacedSticker, ddx: number, ddy: number): ElementTransform | PlacedSticker => {
    const b = live.current.backing;
    if (isSticker(base)) return { ...base, x: base.x + ddx / b.w, y: base.y + ddy / b.h };
    return { ...base, dx: base.dx + ddx / b.w, dy: base.dy + ddy / b.h };
  }, []);

  /* ---------------------------------------------------------------- pointer handling */

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    if (!live.current.ready) return;
    const target = event.target as HTMLElement;
    if (target.closest("[data-toolbar]")) return;
    // Mouse users get keyboard nudging right after a click; touch users never see a focus ring.
    if (event.pointerType === "mouse") {
      pointerFocus.current = true;
      surfaceRef.current?.focus({ preventScroll: true });
      pointerFocus.current = false;
    }
    const p = toCanvas(event.clientX, event.clientY);
    pointersRef.current.set(event.pointerId, p);
    event.currentTarget.setPointerCapture(event.pointerId);

    if (animRef.current) {
      stopAnimation();
      drawNow();
    }

    const g = gestureRef.current;
    if (g && pointersRef.current.size === 2) {
      startPinch(g);
      return;
    }
    if (pointersRef.current.size > 1) return;

    const handle = target.closest<HTMLElement>("[data-handle]")?.dataset.handle;
    const sel = live.current.selection;
    if (handle && sel) {
      gestureRef.current = beginGesture(handle === "rotate" ? "rotate" : "scale", sel, p);
      syncOverlay();
      return;
    }
    const b = live.current.backing;
    const pad = (event.pointerType === "touch" ? 14 : 4) * (b.w / Math.max(1, live.current.css.w));
    const hit = hitTest(hitsRef.current, p.x, p.y, pad);
    if (!hit) {
      gestureRef.current = null;
      if (sel) onSelect(null);
      return;
    }
    const next: Selection = { kind: hit.kind, id: hit.id };
    if (!sel || sel.id !== next.id || sel.kind !== next.kind) onSelect(next);
    gestureRef.current = beginGesture("move", next, p);
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!pointersRef.current.has(event.pointerId)) return;
    const p = toCanvas(event.clientX, event.clientY);
    pointersRef.current.set(event.pointerId, p);
    const g = gestureRef.current;
    if (!g) return;
    const b = live.current.backing;
    const kpx = b.w / Math.max(1, live.current.css.w);

    if (g.mode === "pinch" && g.pinch) {
      const [a, c] = [...pointersRef.current.values()];
      if (!a || !c) return;
      const dist = Math.hypot(c.x - a.x, c.y - a.y) || 1;
      const angle = Math.atan2(c.y - a.y, c.x - a.x);
      const mid = { x: (a.x + c.x) / 2, y: (a.y + c.y) / 2 };
      const next = moved(g.base, mid.x - g.pinch.mid.x, mid.y - g.pinch.mid.y);
      next.scale = clampScale((g.base.scale > 0 ? g.base.scale : 1) * (dist / g.pinch.dist));
      next.rotation = g.base.rotation + wrapAngle(angle - g.pinch.angle);
      g.moved = true;
      guidesRef.current = { v: false, h: false };
      setDraft(g, next);
      return;
    }

    const dx = p.x - g.start.x;
    const dy = p.y - g.start.y;
    if (!g.moved && Math.hypot(dx, dy) < 3 * kpx) return;
    g.moved = true;

    if (g.mode === "move") {
      const snap = SNAP_CSS * kpx;
      let ddx = dx;
      let ddy = dy;
      const cx = g.centre.x + dx;
      const cy = g.centre.y + dy;
      const v = Math.abs(cx - b.w / 2) < snap;
      const h = Math.abs(cy - b.h / 2) < snap;
      if (v) ddx += b.w / 2 - cx;
      if (h) ddy += b.h / 2 - cy;
      guidesRef.current = { v, h };
      setDraft(g, moved(g.base, ddx, ddy));
      return;
    }
    if (g.mode === "scale") {
      const d0 = Math.hypot(g.start.x - g.centre.x, g.start.y - g.centre.y) || 1;
      const d1 = Math.hypot(p.x - g.centre.x, p.y - g.centre.y);
      setDraft(g, { ...g.base, scale: clampScale((g.base.scale > 0 ? g.base.scale : 1) * (d1 / d0)) });
      return;
    }
    if (g.mode === "rotate") {
      const a0 = Math.atan2(g.start.y - g.centre.y, g.start.x - g.centre.x);
      const a1 = Math.atan2(p.y - g.centre.y, p.x - g.centre.x);
      let delta = wrapAngle(a1 - a0);
      // Snap the on-screen angle to upright / quarter turns.
      const total = g.hitRotation + delta;
      const quarter = Math.round(total / (Math.PI / 2)) * (Math.PI / 2);
      if (!event.shiftKey && Math.abs(total - quarter) < ROTATE_SNAP) delta += quarter - total;
      setDraft(g, { ...g.base, rotation: g.base.rotation + delta });
    }
  };

  const endPointer = (event: PointerEvent<HTMLDivElement>) => {
    if (!pointersRef.current.has(event.pointerId)) return;
    pointersRef.current.delete(event.pointerId);
    const g = gestureRef.current;
    if (!g) return;
    if (g.mode === "pinch" && pointersRef.current.size === 1) {
      // One finger lifted: keep dragging with the other from the current pose.
      const [rest] = [...pointersRef.current.values()];
      const d = draftRef.current;
      if (d) g.base = d.kind === "sticker" ? d.sticker : d.transform;
      const hit = hitsRef.current.find((hb) => hb.id === g.sel.id && hb.kind === g.sel.kind);
      g.mode = "move";
      g.pinch = null;
      g.start = rest;
      if (hit) g.centre = { x: hit.rect.x + hit.rect.w / 2, y: hit.rect.y + hit.rect.h / 2 };
      return;
    }
    if (pointersRef.current.size > 0) return;
    gestureRef.current = null;
    guidesRef.current = { v: false, h: false };
    const d = draftRef.current;
    if (g.moved && d) {
      commit(d.cardId, g.sel, d.kind === "sticker" ? d.sticker : d.transform);
      // The store write re-renders us with the committed value; drop the draft in the same tick.
      draftRef.current = null;
    } else {
      draftRef.current = null;
    }
    requestDraw();
  };

  /* ---------------------------------------------------------------- actions */

  const resetSelected = useCallback(() => {
    const sel = live.current.selection;
    const cardId = live.current.card.id;
    if (!sel) return;
    if (sel.kind === "element") {
      updateCard(cardId, (cur) => {
        const transforms = { ...cur.transforms };
        delete transforms[sel.id];
        return { ...cur, transforms };
      });
    } else {
      updateCard(cardId, (cur) => ({ ...cur, stickers: cur.stickers.map((st) => (st.key === sel.id ? { ...st, scale: 1, rotation: 0 } : st)) }));
    }
  }, [updateCard]);

  const removeSelected = useCallback(() => {
    const sel = live.current.selection;
    const cardId = live.current.card.id;
    if (!sel) return;
    if (sel.kind === "sticker") {
      updateCard(cardId, (cur) => ({ ...cur, stickers: cur.stickers.filter((st) => st.key !== sel.id) }));
    } else {
      updateCard(cardId, (cur) => ({
        ...cur,
        transforms: { ...cur.transforms, [sel.id]: { ...transformOf(live.current.state, cardId, sel.id), hidden: true } },
      }));
    }
    onSelect(null);
  }, [onSelect, updateCard]);

  const bringForward = useCallback(() => {
    const sel = live.current.selection;
    if (!sel || sel.kind !== "sticker") return;
    updateCard(live.current.card.id, (cur) => {
      const target = cur.stickers.find((st) => st.key === sel.id);
      return target ? { ...cur, stickers: [...cur.stickers.filter((st) => st.key !== sel.id), target] } : cur;
    });
  }, [updateCard]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const sel = live.current.selection;
    if (event.key === "Escape" && sel) {
      event.preventDefault();
      onSelect(null);
      return;
    }
    if (!sel) return;
    if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      removeSelected();
      return;
    }
    const step = event.shiftKey ? 0.02 : 0.004;
    const delta: Record<string, Pt> = { ArrowLeft: { x: -step, y: 0 }, ArrowRight: { x: step, y: 0 }, ArrowUp: { x: 0, y: -step }, ArrowDown: { x: 0, y: step } };
    const d = delta[event.key];
    if (!d) return;
    event.preventDefault();
    const cardId = live.current.card.id;
    const base = baseOf(sel, cardId);
    if (!base) return;
    const b = live.current.backing;
    commit(cardId, sel, moved(base, d.x * b.w, d.y * b.h));
  };

  const safe = format.safe;
  const kf = css.w / format.w;
  const selLabel = selection?.kind === "sticker" ? "sticker" : "element";

  return (
    <div ref={areaRef} className={styles.area}>
      {css.w > 0 ? (
        <div className={styles.frame} style={{ width: css.w, height: css.h }}>
          <canvas ref={canvasRef} className={styles.canvas} aria-hidden="true" />
          {!ready ? <div className={styles.loading}>Inking the press…</div> : null}
          <div
            ref={surfaceRef}
            className={styles.surface}
            tabIndex={0}
            role="application"
            aria-roledescription="card editor"
            aria-label={`${card.title} card. Tap an element or sticker to select it; drag to move, arrow keys nudge, Delete removes.`}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={endPointer}
            onPointerCancel={endPointer}
            onLostPointerCapture={endPointer}
            onKeyDown={onKeyDown}
            onFocus={(e) => {
              // Only show the focus ring when the stage was reached with the keyboard.
              e.currentTarget.dataset.kb = pointerFocus.current ? "" : "true";
            }}
          >
            {showSafe && format.id === "story" ? (
              <div
                className={styles.safe}
                style={{ top: safe.top * kf, right: safe.right * kf, bottom: safe.bottom * kf, left: safe.left * kf }}
                aria-hidden="true"
              >
                <span className={styles.safeLabel}>Safe zone</span>
              </div>
            ) : null}
            <div ref={guideVRef} className={styles.guideV} aria-hidden="true" />
            <div ref={guideHRef} className={styles.guideH} aria-hidden="true" />
            <div ref={boxRef} className={styles.box} style={{ display: "none" }} aria-hidden="true">
              <span className={styles.stem} />
              <span className={[styles.handle, styles.rotate].join(" ")} data-handle="rotate">
                <RotateCw size={12} strokeWidth={2.6} />
              </span>
              <span className={[styles.handle, styles.tl].join(" ")} data-handle="scale" />
              <span className={[styles.handle, styles.tr].join(" ")} data-handle="scale" />
              <span className={[styles.handle, styles.bl].join(" ")} data-handle="scale" />
              <span className={[styles.handle, styles.br].join(" ")} data-handle="scale" />
            </div>
            <div ref={toolbarRef} className={styles.toolbar} style={{ display: "none" }} data-toolbar role="toolbar" aria-label={`Selected ${selLabel}`}>
              <button type="button" className={styles.tool} onClick={resetSelected} title="Reset position, size and angle">
                <RotateCcw size={15} aria-hidden="true" />
                <span>Reset</span>
              </button>
              {selection?.kind === "sticker" ? (
                <button type="button" className={styles.tool} onClick={bringForward} title="Bring to front">
                  <ArrowUpToLine size={15} aria-hidden="true" />
                  <span>Front</span>
                </button>
              ) : null}
              <button
                type="button"
                className={[styles.tool, styles.danger].join(" ")}
                onClick={removeSelected}
                title={selection?.kind === "sticker" ? "Remove sticker" : "Hide this element"}
              >
                {selection?.kind === "sticker" ? <Trash2 size={15} aria-hidden="true" /> : <EyeOff size={15} aria-hidden="true" />}
                <span>{selection?.kind === "sticker" ? "Delete" : "Hide"}</span>
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
