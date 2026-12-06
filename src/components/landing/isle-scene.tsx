"use client";

import { useEffect, useRef } from "react";
import { Mascot } from "@/components/brand/mascot";
import { StickerTag } from "@/components/ui/sticker-tag";
import { createIslePainter, readIsleTokens } from "./isle-painter";
import { useLive, useReducedMotion } from "./use-live";
import styles from "./isle-scene.module.css";

const HEAT_WORDS = ["Clear", "Drizzle", "Rain", "Storm", "Thunder"];

/**
 * PLATE I: Commit Isle seen from the kiln. Canvas floor + volcano underneath, DOM glass lanterns,
 * mascots and stickers on top, all moving in parallax with the pointer or device tilt.
 */
export function IsleScene() {
  const rootRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const live = useLive(rootRef);
  const reduced = useReducedMotion();

  useEffect(() => {
    const canvas = canvasRef.current;
    const stage = stageRef.current;
    if (!canvas || !stage) return;
    const painter = createIslePainter(canvas);
    painter.setTokens(readIsleTokens(stage));
    const target = { x: 0, y: 0 };
    const eased = { x: 0, y: 0 };
    let raf = 0;
    let last = performance.now();
    let start = last;

    const fit = () => {
      const rect = stage.getBoundingClientRect();
      const ratio = Math.min(window.devicePixelRatio || 1, rect.width < 600 ? 1.75 : 2);
      painter.resize(rect.width, rect.height, ratio);
    };
    fit();
    const resizer = new ResizeObserver(() => {
      fit();
      if (reduced || !live) painter.frame((last - start) / 1000, 0, eased.x, eased.y, false);
    });
    resizer.observe(stage);

    const scope = stage.closest("[data-palette]");
    const paletteWatch = new MutationObserver(() => {
      painter.setTokens(readIsleTokens(stage));
      painter.frame((last - start) / 1000, 0, eased.x, eased.y, false);
    });
    if (scope) paletteWatch.observe(scope, { attributes: true, attributeFilter: ["data-palette"] });

    if (reduced || !live) {
      if (reduced) painter.warm(2.5);
      painter.frame(1.2, 0, 0, 0, false);
      stage.style.setProperty("--px", "0");
      stage.style.setProperty("--py", "0");
      return () => {
        resizer.disconnect();
        paletteWatch.disconnect();
      };
    }

    const onPointer = (event: PointerEvent) => {
      if (event.pointerType === "touch") return;
      target.x = (event.clientX / window.innerWidth) * 2 - 1;
      target.y = (event.clientY / window.innerHeight) * 2 - 1;
    };
    const onTilt = (event: DeviceOrientationEvent) => {
      if (event.gamma === null || event.beta === null) return;
      target.x = Math.max(-1, Math.min(1, event.gamma / 25));
      target.y = Math.max(-1, Math.min(1, (event.beta - 45) / 25));
    };
    window.addEventListener("pointermove", onPointer, { passive: true });
    window.addEventListener("deviceorientation", onTilt, { passive: true });

    start = performance.now() - 1200;
    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      eased.x += (target.x - eased.x) * Math.min(1, dt * 4);
      eased.y += (target.y - eased.y) * Math.min(1, dt * 4);
      stage.style.setProperty("--px", eased.x.toFixed(3));
      stage.style.setProperty("--py", eased.y.toFixed(3));
      painter.frame((now - start) / 1000, dt, eased.x, eased.y, true);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(raf);
      resizer.disconnect();
      paletteWatch.disconnect();
      window.removeEventListener("pointermove", onPointer);
      window.removeEventListener("deviceorientation", onTilt);
    };
  }, [live, reduced]);

  return (
    <figure ref={rootRef} className={styles.plate} data-anim={live && !reduced ? "running" : "paused"}>
      <figcaption className={styles.caption}>
        <span>Plate I</span>
        <span className={styles.captionTitle}>Commit Isle, as seen from the kiln</span>
        <span aria-hidden="true">★</span>
      </figcaption>
      <div ref={stageRef} className={styles.stage}>
        <div className={styles.sky} aria-hidden="true" />
        <canvas
          ref={canvasRef}
          className={styles.canvas}
          role="img"
          aria-label="A riso-printed volcanic island with a glowing kiln at its peak. A floor of contribution squares in ember colours drifts toward the horizon while sparks rise from the crater."
        />

        <div className={[styles.layer, styles.lanternA].join(" ")} style={{ ["--depth" as string]: "16" }} aria-hidden="true">
          <div className={["glass", styles.lantern].join(" ")}>
            <span className="t-label">Today&apos;s reading</span>
            <span className={["t-numeral", styles.big].join(" ")}>1,204</span>
            <span className={styles.small}>contributions, storm category</span>
          </div>
        </div>

        <div className={[styles.layer, styles.lanternB].join(" ")} style={{ ["--depth" as string]: "24" }} aria-hidden="true">
          <div className={["glass", styles.lantern, styles.legend].join(" ")}>
            <span className="t-label">Heat key</span>
            <span className={styles.ramp}>
              {HEAT_WORDS.map((word, level) => (
                <span key={word} className={styles.rampStep}>
                  <i style={{ background: `var(--heat-${level})` }} />
                  <span>{word}</span>
                </span>
              ))}
            </span>
          </div>
        </div>

        <div className={[styles.layer, styles.moteSpot].join(" ")} style={{ ["--depth" as string]: "-10" }} aria-hidden="true">
          <Mascot id="mote" pose="sleepy" size={86} className={styles.mascot} />
        </div>
        <div className={[styles.layer, styles.emberSpot].join(" ")} style={{ ["--depth" as string]: "12" }} aria-hidden="true">
          <Mascot id="ember" pose="cheer" size={78} className={styles.mascot} />
        </div>
        <div className={[styles.layer, styles.pipSpot].join(" ")} style={{ ["--depth" as string]: "30" }} aria-hidden="true">
          <Mascot id="pip" pose="happy" size={104} className={styles.mascot} />
        </div>
        <div className={[styles.layer, styles.sproutSpot].join(" ")} style={{ ["--depth" as string]: "26" }} aria-hidden="true">
          <Mascot id="sprout" pose="idle" size={92} className={styles.mascot} />
        </div>
      </div>

      <div className={styles.stickers} aria-hidden="true">
        <StickerTag tone="pink" rotate={-8} size="sm" className={styles.stickerA}>
          100% chance of shipping
        </StickerTag>
        <StickerTag tone="sun" shape="star" rotate={10} size="sm" className={styles.stickerB}>
          Hot isle
        </StickerTag>
        <StickerTag tone="ink" rotate={5} size="sm" className={styles.stickerC}>
          no green squares
        </StickerTag>
      </div>
      <span className={["tape", styles.tapeA].join(" ")} aria-hidden="true" />
      <span className={["tape", styles.tapeB].join(" ")} aria-hidden="true" />
    </figure>
  );
}
