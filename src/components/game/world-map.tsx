"use client";

import { LocateFixed, Minus, Plus } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import type { Palette } from "@/engine/palettes";
import type { WorldData } from "@/game/world-data";
import { islandRect, regionRect, type Region, type WorldMap } from "@/game/world-map";
import styles from "./game.module.css";

type Props = {
  world: WorldMap;
  data: WorldData;
  palette: Palette;
  /** Player position, heading and the current objective, in world metres. */
  at: { x: number; z: number; heading: number; targetX: number; targetZ: number; hasTarget: boolean };
  /** False while a month's clock is running. */
  canTravel: boolean;
  onTravel: (regionId: string) => void;
  onClose: () => void;
};

type View = { cx: number; cz: number; scale: number };

/** The whole world: islands, regions, bridges, the player and the mission gate, with fast travel. */
export function WorldMapView({ world, data, palette, at, canTravel, onTravel, onClose }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [view, setView] = useState<View | null>(null);
  const [selected, setSelected] = useState<string | null>(() => world.regionAt(at.x, at.z)?.source.id ?? null);
  const [filter, setFilter] = useState("");
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const drag = useRef<{ moved: number; pinch: number } | null>(null);

  const land = useMemo(() => {
    const rects = world.islands.map(islandRect);
    return { x0: Math.min(...rects.map((r) => r.x0)), z0: Math.min(...rects.map((r) => r.z0)), x1: Math.max(...rects.map((r) => r.x1)), z1: Math.max(...rects.map((r) => r.z1)) };
  }, [world]);

  const fit = useCallback(
    (w: number, h: number): View => ({ cx: (land.x0 + land.x1) / 2, cz: (land.z0 + land.z1) / 2, scale: Math.min(w / (land.x1 - land.x0 + 300), h / (land.z1 - land.z0 + 300)) }),
    [land],
  );

  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const measure = () => {
      const w = wrap.clientWidth;
      const h = wrap.clientHeight;
      setSize({ w, h });
      setView((current) => current ?? (w > 0 && h > 0 ? fit(w, h) : null));
    };
    const observer = new ResizeObserver(measure);
    observer.observe(wrap);
    return () => observer.disconnect();
  }, [fit]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx || !view || !size.w || !size.h) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (canvas.width !== Math.round(size.w * dpr) || canvas.height !== Math.round(size.h * dpr)) {
      canvas.width = Math.round(size.w * dpr);
      canvas.height = Math.round(size.h * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const sx = (x: number) => size.w / 2 + (x - view.cx) * view.scale;
    const sz = (z: number) => size.h / 2 + (z - view.cz) * view.scale;
    ctx.fillStyle = palette.dark ? "#141a30" : "#3b5f9a";
    ctx.fillRect(0, 0, size.w, size.h);

    ctx.fillStyle = palette.dark ? "#3a3644" : "#ecdfc3";
    for (const island of world.islands) {
      const r = islandRect(island);
      const pad = 40 * view.scale + 2;
      ctx.beginPath();
      ctx.roundRect(sx(r.x0) - pad, sz(r.z0) - pad, (r.x1 - r.x0) * view.scale + pad * 2, (r.z1 - r.z0) * view.scale + pad * 2, Math.min(14, pad * 2));
      ctx.fill();
    }
    ctx.fillStyle = palette.dark ? "#8b8798" : "#f3ecdd";
    for (const b of world.bridges) {
      const w = Math.max(2, (b.x1 - b.x0) * view.scale);
      const h = Math.max(2, (b.z1 - b.z0) * view.scale);
      ctx.fillRect(sx((b.x0 + b.x1) / 2) - w / 2, sz((b.z0 + b.z1) / 2) - h / 2, w, h);
    }
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (const region of world.regions) {
      const r = regionRect(region);
      const x = sx(r.x0);
      const y = sz(r.z0);
      const w = (r.x1 - r.x0) * view.scale;
      const h = (r.z1 - r.z0) * view.scale;
      if (x > size.w || y > size.h || x + w < 0 || y + h < 0) continue;
      const on = region.source.id === selected;
      ctx.fillStyle = region.source.tint;
      ctx.globalAlpha = on ? 1 : 0.78;
      ctx.fillRect(x + 0.5, y + 0.5, Math.max(1, w - 1), Math.max(1, h - 1));
      ctx.globalAlpha = 1;
      if (on) {
        ctx.strokeStyle = "#fff7e6";
        ctx.lineWidth = 3;
        ctx.strokeRect(x, y, w, h);
      }
      if (w > 64 && h > 22) {
        ctx.fillStyle = "#1f1a2e";
        ctx.font = `700 ${Math.max(10, Math.min(15, w / 9))}px ui-monospace, monospace`;
        let label = region.source.title;
        while (ctx.measureText(label).width > w - 8 && label.length > 3) label = `${label.slice(0, -2)}…`;
        ctx.fillText(label, x + w / 2, y + h / 2);
      }
    }
    for (const island of world.islands) {
      const r = islandRect(island);
      const w = (r.x1 - r.x0) * view.scale;
      if (w < 70) continue;
      ctx.font = "600 11px ui-monospace, monospace";
      ctx.fillStyle = "#fff7e6";
      ctx.fillText(island.name.toUpperCase(), sx((r.x0 + r.x1) / 2), sz(r.z0) - 40 * view.scale - 10);
    }

    if (at.hasTarget) {
      const tx = sx(at.targetX);
      const tz = sz(at.targetZ);
      ctx.fillStyle = palette.accents[0];
      ctx.strokeStyle = "#fff7e6";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(tx, tz, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.font = "700 10px ui-monospace, monospace";
      ctx.fillStyle = "#fff7e6";
      ctx.fillText("GATE", tx, tz - 14);
    }
    ctx.save();
    ctx.translate(sx(at.x), sz(at.z));
    ctx.rotate(-at.heading);
    ctx.fillStyle = "#fff7e6";
    ctx.strokeStyle = "#1f1a2e";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, 11);
    ctx.lineTo(7, -7);
    ctx.lineTo(0, -3);
    ctx.lineTo(-7, -7);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }, [view, size, world, palette, at, selected]);

  const zoom = (factor: number, px = size.w / 2, py = size.h / 2) => {
    setView((v) => {
      if (!v) return v;
      const min = fit(size.w, size.h).scale * 0.6;
      const scale = Math.max(min, Math.min(1.2, v.scale * factor));
      const wx = v.cx + (px - size.w / 2) / v.scale;
      const wz = v.cz + (py - size.h / 2) / v.scale;
      return { scale, cx: wx - (px - size.w / 2) / scale, cz: wz - (py - size.h / 2) / scale };
    });
  };

  const focus = (region: Region) => {
    const r = regionRect(region);
    setSelected(region.source.id);
    setView((v) => (v ? { ...v, cx: (r.x0 + r.x1) / 2, cz: (r.z0 + r.z1) / 2, scale: Math.max(v.scale, Math.min(0.5, (Math.min(size.w, size.h) * 0.5) / (r.x1 - r.x0))) } : v));
  };

  const local = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };

  const onDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, local(event));
    const points = [...pointers.current.values()];
    drag.current = { moved: drag.current?.moved ?? 0, pinch: points.length === 2 ? Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y) : 0 };
  };

  const onMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const previous = pointers.current.get(event.pointerId);
    const state = drag.current;
    if (!previous || !state) return;
    const now = local(event);
    pointers.current.set(event.pointerId, now);
    const points = [...pointers.current.values()];
    if (points.length === 2) {
      const span = Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y);
      if (state.pinch > 0 && span > 0) zoom(span / state.pinch, (points[0].x + points[1].x) / 2, (points[0].y + points[1].y) / 2);
      state.pinch = span;
      state.moved += 10;
      return;
    }
    const dx = now.x - previous.x;
    const dy = now.y - previous.y;
    state.moved += Math.abs(dx) + Math.abs(dy);
    setView((v) => (v ? { ...v, cx: v.cx - dx / v.scale, cz: v.cz - dy / v.scale } : v));
  };

  const onUp = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const state = drag.current;
    const point = pointers.current.get(event.pointerId);
    pointers.current.delete(event.pointerId);
    if (pointers.current.size > 0) return;
    drag.current = null;
    if (!state || !point || !view || state.moved > 8) return;
    const region = world.regionAt(view.cx + (point.x - size.w / 2) / view.scale, view.cz + (point.y - size.h / 2) / view.scale);
    if (region) setSelected(region.source.id);
  };

  const chosen = selected ? world.region(selected) : null;
  const here = world.regionAt(at.x, at.z);
  const needle = filter.trim().toLowerCase();

  return (
    <div className={styles.overlay} role="dialog" aria-modal="true" aria-label="World map">
      <section className={`${styles.glass} ${styles.atlas}`}>
        <header className={styles.atlasHead}>
          <div>
            <p className={styles.mono}>
              World map · {world.islands.length} islands · {world.regions.length} districts
            </p>
            <h2 className={styles.sheetTitle}>Where to?</h2>
          </div>
          <button type="button" className={`${styles.btn} ${styles.primary}`} onClick={onClose} autoFocus>
            Close
          </button>
        </header>
        <div className={styles.atlasBody}>
          <div ref={wrapRef} className={styles.atlasCanvas}>
            <canvas
              ref={canvasRef}
              onPointerDown={onDown}
              onPointerMove={onMove}
              onPointerUp={onUp}
              onPointerCancel={onUp}
              onWheel={(event) => {
                const rect = event.currentTarget.getBoundingClientRect();
                zoom(event.deltaY < 0 ? 1.2 : 1 / 1.2, event.clientX - rect.left, event.clientY - rect.top);
              }}
              aria-label="Map of the world. Use the district list to pick a destination."
            />
            <div className={styles.atlasZoom}>
              <button type="button" className={styles.iconBtn} onClick={() => zoom(1.5)} aria-label="Zoom in">
                <Plus size={18} aria-hidden />
              </button>
              <button type="button" className={styles.iconBtn} onClick={() => zoom(1 / 1.5)} aria-label="Zoom out">
                <Minus size={18} aria-hidden />
              </button>
              <button type="button" className={styles.iconBtn} onClick={() => (here ? focus(here) : setView((v) => (v ? { ...v, cx: at.x, cz: at.z } : v)))} aria-label="Centre on me">
                <LocateFixed size={18} aria-hidden />
              </button>
            </div>
          </div>
          <aside className={styles.atlasSide}>
            <div className={`${styles.chip} ${styles.atlasPick}`}>
              {chosen ? (
                <>
                  <span className={styles.mono}>{world.islands[chosen.island].name}</span>
                  <b>{chosen.source.title}</b>
                  <span>
                    {chosen.source.kind === "repos" ? `${chosen.source.count.toLocaleString("en-US")} repositories · ${chosen.source.note}` : chosen.source.note}
                    {chosen.built < chosen.source.count ? ` · ${chosen.built.toLocaleString("en-US")} have a building` : ""}
                    {data.status(chosen.source.id) === "failed" ? " · data unavailable" : ""}
                  </span>
                  <button type="button" className={`${styles.btn} ${styles.primary}`} disabled={!canTravel} onClick={() => onTravel(chosen.source.id)}>
                    {here?.source.id === chosen.source.id ? "Back to the plaza" : "Fast travel"}
                  </button>
                  {canTravel ? null : <span className={styles.mono}>Fast travel unlocks when the month on the clock ends.</span>}
                </>
              ) : (
                <span>Tap a district on the map or pick one from the list.</span>
              )}
            </div>
            <input className={styles.search} type="search" value={filter} onChange={(event) => setFilter(event.target.value)} placeholder="Find a district or country" aria-label="Filter districts" autoComplete="off" spellCheck={false} />
            <div className={styles.atlasList}>
              {world.islands.map((island) => {
                const regions = island.regions.map((index) => world.regions[index]).filter((region) => !needle || region.source.title.toLowerCase().includes(needle) || island.name.toLowerCase().includes(needle));
                if (!regions.length) return null;
                return (
                  <div key={island.id}>
                    <p className={styles.mono}>{island.name}</p>
                    <ul>
                      {regions.map((region) => (
                        <li key={region.source.id}>
                          <button type="button" className={styles.atlasRegion} aria-pressed={region.source.id === selected} onClick={() => focus(region)}>
                            <i style={{ background: region.source.tint }} aria-hidden />
                            <span>{region.source.title}</span>
                            <small>{region.source.count.toLocaleString("en-US")}</small>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                );
              })}
            </div>
          </aside>
        </div>
      </section>
    </div>
  );
}
