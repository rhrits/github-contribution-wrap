"use client";

import { LocateFixed, Minus, Plus } from "lucide-react";
import type { GeoJSONSource, Map as GlMap, Marker } from "maplibre-gl";
import { useEffect, useRef, useState } from "react";
import { prefersReducedMotion } from "@/game/quality";
import styles from "./game.module.css";
import m from "./world-map.module.css";

/** A country region at its real place. */
export type MapPin = { id: string; title: string; city: string; lat: number; lng: number; count: number; tint: string };

type Props = {
  pins: MapPin[];
  selected: string | null;
  /** Region the player is standing in; null when it has no real place. */
  here: string | null;
  dark: boolean;
  onSelect: (regionId: string) => void;
  /** The map cannot be shown (offline, no WebGL, tiles unreachable). Called at most once. */
  onFail: (message: string) => void;
};

/** OpenFreeMap's public styles: open data, no key. Attribution is drawn by this component. */
const STYLE_LIGHT = "https://tiles.openfreemap.org/styles/positron";
const STYLE_DARK = "https://tiles.openfreemap.org/styles/dark";
const LOAD_TIMEOUT_MS = 15_000;
const MIN_ZOOM = 0.6;
const MAX_ZOOM = 7;
const SOURCE = "regions";
const DOTS = "region-dots";
const RING = "region-ring";
const NAMES = "region-names";
/** Slack around a tap, in CSS pixels, so small dots are still easy to hit with a thumb. */
const TAP_SLACK = 14;

function dotRadius(count: number): number {
  return Math.max(4, Math.min(20, 3.5 + Math.sqrt(count) * 0.2));
}

function featuresOf(pins: MapPin[]): GeoJSON.FeatureCollection<GeoJSON.Point> {
  return {
    type: "FeatureCollection",
    features: pins.map((pin) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: [pin.lng, pin.lat] },
      properties: { id: pin.id, title: pin.title, tint: pin.tint, count: pin.count, r: dotRadius(pin.count) },
    })),
  };
}

/** Recolours land and sea to sit with the game and hides the base country names (the pins carry their own). */
function restyle(map: GlMap, dark: boolean) {
  for (const layer of map.getStyle().layers) {
    if (layer.type === "background") map.setPaintProperty(layer.id, "background-color", dark ? "#3a3644" : "#f3ecdd");
    else if (layer.type === "fill" && layer.id === "water") map.setPaintProperty(layer.id, "fill-color", dark ? "#141a30" : "#8fb3de");
    else if (layer.type === "symbol" && /country|state/.test(layer.id)) map.setLayoutProperty(layer.id, "visibility", "none");
  }
}

function addPins(map: GlMap, pins: MapPin[], selected: string | null, dark: boolean) {
  map.addSource(SOURCE, { type: "geojson", data: featuresOf(pins) });
  const radius = (scale: number, extra: number) => ["interpolate", ["linear"], ["zoom"], 1, ["+", ["*", scale, ["get", "r"]], extra], 6, ["+", ["*", scale * 2, ["get", "r"]], extra]];
  map.addLayer({
    id: DOTS,
    type: "circle",
    source: SOURCE,
    layout: { "circle-sort-key": ["-", ["get", "count"]] },
    paint: {
      "circle-radius": radius(1, 0) as unknown as number,
      "circle-color": ["get", "tint"],
      "circle-opacity": 0.88,
      "circle-stroke-width": 1.5,
      "circle-stroke-color": dark ? "#fff7e6" : "#1f1a2e",
    },
  });
  map.addLayer({
    id: RING,
    type: "circle",
    source: SOURCE,
    filter: ["==", ["get", "id"], selected ?? ""],
    paint: { "circle-radius": radius(1, 5) as unknown as number, "circle-color": "rgba(0,0,0,0)", "circle-stroke-width": 3, "circle-stroke-color": dark ? "#fff7e6" : "#1f1a2e" },
  });
  map.addLayer({
    id: NAMES,
    type: "symbol",
    source: SOURCE,
    layout: {
      "text-field": ["get", "title"],
      "text-font": ["Noto Sans Bold"],
      "text-size": 11.5,
      "text-anchor": "top",
      "text-offset": [0, 0.9],
      "text-max-width": 8,
      // Busier countries win when names would overlap.
      "symbol-sort-key": ["-", ["get", "count"]],
    },
    paint: { "text-color": dark ? "#fff7e6" : "#1f1a2e", "text-halo-color": dark ? "#17131f" : "#fff7e6", "text-halo-width": 1.4 },
  });
}

function herePin(): HTMLElement {
  const el = document.createElement("div");
  el.className = m.here;
  el.textContent = "You are here";
  return el;
}

/**
 * The real world with one dot per country region, drawn by MapLibre GL from OpenFreeMap vector tiles.
 * The library is fetched only when this mounts and the map (with its WebGL context) is removed on unmount.
 */
export function RealMap({ pins, selected, here, dark, onSelect, onFail }: Props) {
  const boxRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<GlMap | null>(null);
  const markerRef = useRef<Marker | null>(null);
  const [ready, setReady] = useState(false);
  const live = useRef({ pins, selected, here, onSelect, onFail });

  useEffect(() => {
    live.current = { pins, selected, here, onSelect, onFail };
  });

  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    let dead = false;
    let failed = false;
    let styled = false;
    let map: GlMap | null = null;
    const fail = (message: string) => {
      if (dead || failed) return;
      failed = true;
      live.current.onFail(message);
    };
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      fail("You are offline, so the real map can't load. Here is the island map instead.");
      return;
    }
    const timer = window.setTimeout(() => fail("The real map took too long to load. Here is the island map instead."), LOAD_TIMEOUT_MS);

    import("maplibre-gl")
      .then((gl) => {
        if (dead || failed) return;
        // The worker is served from this site (public/vendor), named after the library version it belongs to.
        gl.setWorkerUrl(`/vendor/maplibre-gl-worker-${gl.getVersion()}.mjs`);
        const { pins: startPins, selected: startSelected, here: startHere } = live.current;
        const start = startPins.find((pin) => pin.id === (startSelected ?? startHere)) ?? startPins.find((pin) => pin.id === startHere);
        map = new gl.Map({
          container: box,
          style: dark ? STYLE_DARK : STYLE_LIGHT,
          center: start ? [start.lng, start.lat] : [15, 25],
          zoom: box.clientWidth < 480 ? 1 : 1.6,
          minZoom: MIN_ZOOM,
          maxZoom: MAX_ZOOM,
          attributionControl: false,
          dragRotate: false,
          pitchWithRotate: false,
          touchPitch: false,
          maxPitch: 0,
          fadeDuration: 0,
        });
        mapRef.current = map;
        const made = map;
        made.touchZoomRotate.disableRotation();
        made.keyboard.disableRotation();
        made.once("styledata", () => {
          styled = true;
        });
        made.on("error", () => {
          // Before the style arrives an error means the tile host is unreachable. Later ones are single tiles.
          if (!styled) fail("The map tiles couldn't be reached. Here is the island map instead.");
        });
        made.getCanvas().addEventListener("webglcontextlost", () => fail("The real map lost its graphics context. Here is the island map instead."));
        made.on("load", () => {
          if (dead || failed) return;
          window.clearTimeout(timer);
          try {
            restyle(made, dark);
            made.setProjection({ type: "globe" });
            addPins(made, live.current.pins, live.current.selected, dark);
          } catch {
            fail("The real map couldn't be drawn. Here is the island map instead.");
            return;
          }
          made.getCanvas().setAttribute("aria-label", "Map of the real world. Use the country list to pick a destination.");
          setReady(true);
        });
        made.on("click", (event) => {
          if (!made.getLayer(DOTS)) return;
          const { x, y } = event.point;
          const hits = made.queryRenderedFeatures([[x - TAP_SLACK, y - TAP_SLACK], [x + TAP_SLACK, y + TAP_SLACK]], { layers: [DOTS] });
          let best: string | null = null;
          let bestD = Infinity;
          for (const hit of hits) {
            const id: unknown = hit.properties.id;
            if (typeof id !== "string" || hit.geometry.type !== "Point") continue;
            const at = made.project([hit.geometry.coordinates[0], hit.geometry.coordinates[1]]);
            const d = Math.hypot(at.x - x, at.y - y);
            if (d < bestD) {
              bestD = d;
              best = id;
            }
          }
          if (best) live.current.onSelect(best);
        });
        made.on("mousemove", (event) => {
          if (made.getLayer(DOTS)) made.getCanvas().style.cursor = made.queryRenderedFeatures(event.point, { layers: [DOTS] }).length ? "pointer" : "";
        });
      })
      .catch(() => fail("The real map couldn't be loaded. Here is the island map instead."));

    return () => {
      dead = true;
      window.clearTimeout(timer);
      markerRef.current = null;
      mapRef.current = null;
      setReady(false);
      // Frees the WebGL context; the game holds one too and phones allow only a few.
      map?.remove();
    };
  }, [dark]);

  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    (map.getSource(SOURCE) as GeoJSONSource | undefined)?.setData(featuresOf(pins));
  }, [ready, pins]);

  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    map.setFilter(RING, ["==", ["get", "id"], selected ?? ""]);
    const pin = live.current.pins.find((item) => item.id === selected);
    if (pin) map.easeTo({ center: [pin.lng, pin.lat], zoom: Math.max(map.getZoom(), 2.6), duration: prefersReducedMotion() ? 0 : 900 });
  }, [ready, selected]);

  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    const pin = live.current.pins.find((item) => item.id === here);
    markerRef.current?.remove();
    markerRef.current = null;
    if (!pin) return;
    let cancelled = false;
    void import("maplibre-gl").then((gl) => {
      if (cancelled || mapRef.current !== map) return;
      markerRef.current = new gl.Marker({ element: herePin(), anchor: "bottom", offset: [0, -20] }).setLngLat([pin.lng, pin.lat]).addTo(map);
    });
    return () => {
      cancelled = true;
    };
  }, [ready, here]);

  const zoomBy = (delta: number) => mapRef.current?.easeTo({ zoom: mapRef.current.getZoom() + delta, duration: prefersReducedMotion() ? 0 : 250 });
  const centre = () => {
    const pin = pins.find((item) => item.id === here);
    if (pin) mapRef.current?.easeTo({ center: [pin.lng, pin.lat], zoom: 3, duration: prefersReducedMotion() ? 0 : 900 });
  };

  return (
    <>
      <div ref={boxRef} className={m.map} />
      {ready ? null : (
        <p className={m.loading} role="status">
          Unrolling the real map…
        </p>
      )}
      <p className={m.credit}>
        <a href="https://openfreemap.org" target="_blank" rel="noopener noreferrer">
          OpenFreeMap
        </a>{" "}
        <a href="https://www.openmaptiles.org/" target="_blank" rel="noopener noreferrer">
          © OpenMapTiles
        </a>{" "}
        Data from{" "}
        <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">
          OpenStreetMap
        </a>
      </p>
      <div className={styles.atlasZoom}>
        <button type="button" className={styles.iconBtn} onClick={() => zoomBy(1)} aria-label="Zoom in">
          <Plus size={18} aria-hidden />
        </button>
        <button type="button" className={styles.iconBtn} onClick={() => zoomBy(-1)} aria-label="Zoom out">
          <Minus size={18} aria-hidden />
        </button>
        <button type="button" className={styles.iconBtn} onClick={centre} disabled={!pins.some((item) => item.id === here)} aria-label="Centre on me">
          <LocateFixed size={18} aria-hidden />
        </button>
      </div>
    </>
  );
}
