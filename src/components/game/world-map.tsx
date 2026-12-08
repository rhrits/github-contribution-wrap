"use client";

import { LocateFixed, Minus, Plane, Plus } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import type { Palette } from "@/engine/palettes";
import type { WorldData } from "@/game/world-data";
import { geoOf } from "@/game/geo";
import { islandRect, regionRect, type Region, type WorldMap } from "@/game/world-map";
import styles from "./game.module.css";
import { drawPlaneMark } from "./map-glyphs";
import { RealMap, type MapPin } from "./real-map";
import m from "./world-map.module.css";

type Props = {
  world: WorldMap;
  data: WorldData;
  palette: Palette;
  /** Player position, heading and the current objective, in world metres. */
  at: { x: number; z: number; heading: number; targetX: number; targetZ: number; hasTarget: boolean };
  /** False while a month's clock is running. */
  canTravel: boolean;
  onTravel: (regionId: string) => void;
  /** Fast travel to the airfield with this index in `world.airfields`. */
  onAirfield: (index: number) => void;
  onClose: () => void;
};

type View = { cx: number; cz: number; scale: number };

/** "islands": the schematic game world. "real": the same regions on a map of the real world. */
type Mode = "islands" | "real";

type Section = { key: string; name: string; regions: Region[] };

const MODE_KEY = "git-gta:map-view";
const TOP_ENTRIES = 3;
/** Radius of an airfield's plane mark on the Islands view, and how close a tap has to land to pick it. */
const FIELD_MARK = 10;
const FIELD_REACH = 20;

function storedMode(): Mode {
  try {
    return window.localStorage.getItem(MODE_KEY) === "real" ? "real" : "islands";
  } catch {
    return "islands";
  }
}

function storeMode(mode: Mode) {
  try {
    window.localStorage.setItem(MODE_KEY, mode);
  } catch {
    // Private mode: the choice just isn't remembered.
  }
}

/** The whole world: islands, regions, bridges, the player and the mission gate, with fast travel. */
export function WorldMapView({ world, data, palette, at, canTravel, onTravel, onAirfield, onClose }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [view, setView] = useState<View | null>(null);
  const [selected, setSelected] = useState<string | null>(() => world.regionAt(at.x, at.z)?.source.id ?? null);
  const [filter, setFilter] = useState("");
  const [mode, setMode] = useState<Mode>(storedMode);
  const [notice, setNotice] = useState<string | null>(null);
  /** An airfield tapped on the map. It stays picked until a district is selected instead. */
  const [fieldPick, setFieldPick] = useState<{ index: number; selected: string | null } | null>(null);

  const pins = useMemo(() => {
    const out: MapPin[] = [];
    for (const region of world.regions) {
      const place = region.source.kind === "users" ? geoOf(region.source.id) : null;
      if (place) out.push({ id: region.source.id, title: region.source.title, city: place.city, lat: place.lat, lng: place.lng, count: region.source.count, tint: region.source.tint });
    }
    return out;
  }, [world]);
  const cityOf = useMemo(() => new Map(pins.map((pin) => [pin.id, pin.city])), [pins]);

  const pickMode = (next: Mode) => {
    setMode(next);
    setNotice(null);
    storeMode(next);
  };

  const onMapFail = useCallback((message: string) => {
    setMode("islands");
    setNotice(message);
    storeMode("islands");
  }, []);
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
    for (const field of world.airfields) {
      const r = field.rect;
      ctx.fillStyle = palette.dark ? "#8b8798" : "#f3ecdd";
      ctx.fillRect(sx(r.x0), sz(r.z0), Math.max(2, (r.x1 - r.x0) * view.scale), Math.max(2, (r.z1 - r.z0) * view.scale));
    }
    // Zoomed right out the marks shrink, so a dozen of them do not bury the islands.
    const mark = Math.max(5, Math.min(FIELD_MARK, 3 + view.scale * 70));
    for (const field of world.airfields) {
      const on = fieldPick !== null && fieldPick.index === field.index && fieldPick.selected === selected;
      drawPlaneMark(ctx, sx(field.x), sz(field.z), on ? mark + 3 : mark, on ? palette.accents[0] : "#fff7e6");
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
  }, [view, size, world, palette, at, selected, fieldPick, mode]);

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
    if (mode === "real") return;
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
    for (const field of world.airfields) {
      const dx = size.w / 2 + (field.x - view.cx) * view.scale - point.x;
      const dy = size.h / 2 + (field.z - view.cz) * view.scale - point.y;
      if (Math.hypot(dx, dy) <= FIELD_REACH) {
        setFieldPick({ index: field.index, selected });
        return;
      }
    }
    const region = world.regionAt(view.cx + (point.x - size.w / 2) / view.scale, view.cz + (point.y - size.h / 2) / view.scale);
    if (region) setSelected(region.source.id);
  };

  const chosen = selected ? world.region(selected) : null;
  const here = world.regionAt(at.x, at.z);
  const needle = filter.trim().toLowerCase();
  const real = mode === "real";
  const matches = (region: Region, groupName: string) =>
    !needle || region.source.title.toLowerCase().includes(needle) || groupName.toLowerCase().includes(needle) || (real && (cityOf.get(region.source.id) ?? "").toLowerCase().includes(needle));

  // The real map lists countries by continent, then the regions that have no place on it.
  const sections: Section[] = [];
  const tiers: Region[] = [];
  const adrift: Region[] = [];
  for (const island of world.islands) {
    const regions: Region[] = [];
    for (const index of island.regions) {
      const region = world.regions[index];
      if (real && region.source.kind === "repos") {
        if (matches(region, "Star tiers")) tiers.push(region);
      } else if (real && !cityOf.has(region.source.id)) {
        if (matches(region, "Off the map")) adrift.push(region);
      } else if (matches(region, island.name)) regions.push(region);
    }
    if (regions.length) sections.push({ key: island.id, name: island.name, regions });
  }
  if (tiers.length) sections.push({ key: "star-tiers", name: "Star tiers · no place on the real map", regions: tiers });
  if (adrift.length) sections.push({ key: "adrift", name: "Off the map", regions: adrift });

  const chosenCity = chosen ? (cityOf.get(chosen.source.id) ?? null) : null;
  const chosenRows = chosen ? data.peek(chosen.source.id) : null;
  const pickedField = !real && fieldPick !== null && fieldPick.selected === selected ? (world.airfields[fieldPick.index] ?? null) : null;
  /** The airfield on the chosen district's island. */
  const chosenField = chosen ? (world.airfields.find((field) => field.island === chosen.island) ?? null) : null;

  return (
    <div className={styles.overlay} role="dialog" aria-modal="true" aria-label="World map">
      <section className={`${styles.glass} ${styles.atlas} ${m.withFoot}`}>
        <header className={styles.atlasHead}>
          <div>
            <p className={styles.mono}>
              World map · {real ? `${pins.length} countries` : `${world.islands.length} islands`} · {world.regions.length} districts
            </p>
            <h2 className={styles.sheetTitle}>Where to?</h2>
          </div>
          <button type="button" className={`${styles.btn} ${styles.primary}`} onClick={onClose} autoFocus>
            Close
          </button>
        </header>
        <div className={styles.atlasBody}>
          <div ref={wrapRef} className={styles.atlasCanvas}>
            <div className={m.views} role="group" aria-label="Map view">
              <button type="button" className={m.view} aria-pressed={!real} onClick={() => pickMode("islands")}>
                Islands
              </button>
              <button type="button" className={m.view} aria-pressed={real} onClick={() => pickMode("real")}>
                Real world
              </button>
            </div>
            {real ? (
              <RealMap pins={pins} selected={selected} here={here && cityOf.has(here.source.id) ? here.source.id : null} dark={palette.dark} onSelect={setSelected} onFail={onMapFail} />
            ) : (
              <>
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
              </>
            )}
          </div>
          <aside className={styles.atlasSide}>
            <div className={`${styles.chip} ${styles.atlasPick}`}>
              {pickedField ? (
                <>
                  <span className={styles.mono}>{world.islands[pickedField.island].name}</span>
                  <b>Airfield</b>
                  <span>A runway on the shore with a plane you can fly. Climb in, take off, then jump and open your parachute.</span>
                  <button type="button" className={`${styles.btn} ${styles.primary} ${m.fieldBtn}`} disabled={!canTravel} onClick={() => onAirfield(pickedField.index)}>
                    <Plane size={15} aria-hidden />
                        <span>
                          <span className={m.fieldLong}>Go to the </span>airfield
                        </span>
                  </button>
                  {canTravel ? null : <span className={styles.mono}>Fast travel unlocks when the month on the clock ends.</span>}
                </>
              ) : chosen ? (
                <>
                  <span className={styles.mono}>
                    {world.islands[chosen.island].name}
                    {real && chosenCity ? ` · ${chosenCity}` : ""}
                  </span>
                  <b>{chosen.source.title}</b>
                  <span>
                    {chosen.source.kind === "repos" ? `${chosen.source.count.toLocaleString("en-US")} repositories · ${chosen.source.note}` : chosen.source.note}
                    {chosen.built < chosen.source.count ? ` · ${chosen.built.toLocaleString("en-US")} have a building` : ""}
                    {data.status(chosen.source.id) === "failed" ? " · data unavailable" : ""}
                  </span>
                  {chosenRows && chosenRows.length ? (
                    <ul className={m.top} aria-label={chosen.source.kind === "repos" ? "Top repositories" : "Top people"}>
                      {chosenRows.slice(0, TOP_ENTRIES).map((entry) => (
                        <li key={entry.name}>
                          {entry.kind === "repo" ? "★" : "@"} {entry.name}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  <div className={m.go}>
                    <button type="button" className={`${styles.btn} ${styles.primary}`} disabled={!canTravel} onClick={() => onTravel(chosen.source.id)}>
                      {here?.source.id === chosen.source.id ? "Back to the plaza" : real ? "Fly there" : "Fast travel"}
                    </button>
                    {chosenField ? (
                      <button type="button" className={`${styles.btn} ${styles.secondary} ${m.fieldBtn}`} disabled={!canTravel} onClick={() => onAirfield(chosenField.index)} aria-label={`Go to the airfield on ${world.islands[chosen.island].name}`}>
                        <Plane size={15} aria-hidden />
                        <span>
                          <span className={m.fieldLong}>Go to the </span>airfield
                        </span>
                      </button>
                    ) : null}
                  </div>
                  {canTravel ? null : <span className={styles.mono}>Fast travel unlocks when the month on the clock ends.</span>}
                </>
              ) : (
                <span>{real ? "Tap a country on the map or pick one from the list." : "Tap a district on the map or pick one from the list."}</span>
              )}
            </div>
            <input className={styles.search} type="search" value={filter} onChange={(event) => setFilter(event.target.value)} placeholder={real ? "Find a country or city" : "Find a district or country"} aria-label={real ? "Filter countries and cities" : "Filter districts"} autoComplete="off" spellCheck={false} />
            <div className={styles.atlasList}>
              {sections.map((section) => (
                <div key={section.key}>
                  <p className={styles.mono}>{section.name}</p>
                  <ul>
                    {section.regions.map((region) => {
                      const city = real ? cityOf.get(region.source.id) : undefined;
                      return (
                        <li key={region.source.id}>
                          <button type="button" className={styles.atlasRegion} aria-pressed={region.source.id === selected} aria-current={here?.source.id === region.source.id ? "location" : undefined} onClick={() => focus(region)}>
                            <i style={{ background: region.source.tint }} aria-hidden />
                            <span>
                              {region.source.title}
                              {here?.source.id === region.source.id ? " · you are here" : ""}
                              {city ? <span className={m.city}>{city}</span> : null}
                            </span>
                            <small>{region.source.count.toLocaleString("en-US")}</small>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </div>
          </aside>
        </div>
        {real || notice ? (
          <p className={m.foot} role={notice ? "status" : undefined}>
            {notice ?? "Map tiles are fetched from OpenFreeMap (OpenStreetMap data). Nothing about you or your game is sent."}
          </p>
        ) : null}
      </section>
    </div>
  );
}
