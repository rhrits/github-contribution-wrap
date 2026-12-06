import { MONTH_SHORT, formatDay, weeksFromDays } from "@/lib/wrap/stats";
import { monthColumns } from "@/lib/platforms/merge";
import type { ContributionDay } from "@/lib/wrap/types";
import styles from "./platforms.module.css";

const CELL = 11;
const PITCH = 14;
const TOP = 16;

type HeatmapProps = {
  days: ContributionDay[];
  /** Accessible summary, e.g. "LeetCode 2026: 142 submissions on 50 days". */
  label: string;
  unit: string;
};

/** GitHub-style year grid (Sunday-first week columns) that scrolls inside its own frame on narrow screens. */
export function Heatmap({ days, label, unit }: HeatmapProps) {
  const weeks = weeksFromDays(days);
  const width = Math.max(1, weeks.length) * PITCH - (PITCH - CELL);
  const height = TOP + 7 * PITCH - (PITCH - CELL);
  const months = monthColumns(weeks);

  return (
    <div className={styles.scroller} tabIndex={0} role="group" aria-label={`${label}. Scroll sideways for the whole year.`}>
      <svg className={styles.map} width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label}>
        {weeks.map((week, column) => {
          const month = months[column];
          return (
            <g key={column} transform={`translate(${column * PITCH} 0)`}>
              {month !== null ? (
                <text className={styles.month} x={0} y={10}>
                  {MONTH_SHORT[month]}
                </text>
              ) : null}
              {week.map((day, row) =>
                day ? (
                  <rect
                    key={day.date}
                    x={0}
                    y={TOP + row * PITCH}
                    width={CELL}
                    height={CELL}
                    rx={2.5}
                    style={{ fill: `var(--heat-${Math.max(0, Math.min(4, day.level))})` }}
                  >
                    <title>{`${formatDay(day.date, { month: "short", day: "numeric", year: "numeric" })}: ${day.count.toLocaleString("en-US")} ${unit}`}</title>
                  </rect>
                ) : null,
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
