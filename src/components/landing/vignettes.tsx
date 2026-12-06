import type { CSSProperties } from "react";
import { Mascot } from "@/components/brand/mascot";
import styles from "./vignettes.module.css";

/** Mini phone playing three forecast slides. */
export function StoryVignette() {
  return (
    <div className={styles.phone} aria-hidden="true">
      <div className={styles.bars}>
        {[0, 1, 2].map((index) => (
          <span key={index} style={{ "--i": index } as CSSProperties} />
        ))}
      </div>
      <div className={[styles.slide, styles.s1].join(" ")}>
        <span className="t-label">2026 forecast</span>
        <span className={["t-numeral", styles.slideBig].join(" ")}>1,204</span>
        <span className={styles.slideLine}>contributions fell on Commit Isle</span>
      </div>
      <div className={[styles.slide, styles.s2].join(" ")}>
        <Mascot id="ember" pose="cheer" size={58} still />
        <span className={["t-numeral", styles.slideMid].join(" ")}>47 days</span>
        <span className={styles.slideLine}>the longest heatwave</span>
      </div>
      <div className={[styles.slide, styles.s3].join(" ")}>
        <span className="t-label">Rainy season</span>
        <span className={styles.months}>
          {[3, 5, 9, 6, 4, 2, 3, 7, 5, 8, 4, 3].map((value, index) => (
            <i key={index} style={{ height: `${value * 10}%`, background: `var(--heat-${Math.min(4, Math.ceil(value / 2))})` }} />
          ))}
        </span>
        <span className={["t-numeral", styles.slideMid].join(" ")}>March</span>
      </div>
    </div>
  );
}

/** Three cards fanning out with stickers landing on them. */
export function StudioVignette() {
  return (
    <div className={styles.studio} aria-hidden="true">
      <div className={[styles.card, styles.c1].join(" ")}>
        <span className={styles.cardGrid}>
          {Array.from({ length: 35 }, (_, index) => (
            <i key={index} style={{ background: `var(--heat-${(index * 7 + (index % 3)) % 5})` }} />
          ))}
        </span>
      </div>
      <div className={[styles.card, styles.c2].join(" ")}>
        <span className="t-label">Climate type</span>
        <span className={["t-display", styles.cardTitle].join(" ")}>Trade Winds</span>
      </div>
      <div className={[styles.card, styles.c3].join(" ")}>
        <span className={["t-numeral", styles.cardNum].join(" ")}>47</span>
        <span className="t-label">day heatwave</span>
      </div>
      <span className={[styles.sticker, styles.st1].join(" ")}>Streak freak</span>
      <span className={[styles.sticker, styles.st2].join(" ")}>MP4</span>
    </div>
  );
}

/** Pip hopping down a perspective road of contribution tiles. */
export function GameVignette() {
  return (
    <div className={styles.game} aria-hidden="true">
      <div className={styles.road}>
        <div className={styles.tiles} />
      </div>
      <span className={styles.spark} style={{ "--x": "38%", "--d": "0s" } as CSSProperties} />
      <span className={styles.spark} style={{ "--x": "60%", "--d": "-0.9s" } as CSSProperties} />
      <span className={styles.spark} style={{ "--x": "50%", "--d": "-1.7s" } as CSSProperties} />
      <div className={styles.runner}>
        <Mascot id="pip" pose="cheer" size={64} still />
      </div>
      <span className={styles.note}>♪</span>
      <span className={[styles.note, styles.note2].join(" ")}>♫</span>
    </div>
  );
}
