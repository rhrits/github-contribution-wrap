"use client";

import { CalendarDays, Clock, CloudFog, CloudLightning, CloudRain, Moon, Snowflake, Sun, Sunset, type LucideIcon } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { DAY_TIMES, WEATHER_MODES, type DayTime, type WeatherMode } from "@/game/types";
import styles from "./game.module.css";

const MODE_ICON: Record<WeatherMode, LucideIcon> = { auto: CalendarDays, clear: Sun, rain: CloudRain, storm: CloudLightning, snow: Snowflake, fog: CloudFog };
const TIME_ICON: Record<DayTime, LucideIcon> = { auto: Clock, day: Sun, sunset: Sunset, night: Moon };

type Props = {
  mode: WeatherMode;
  time: DayTime;
  /** What the sky is showing right now, e.g. "Monsoon". */
  label: string;
  onMode: (mode: WeatherMode) => void;
  onTime: (time: DayTime) => void;
};

/** A round button that opens a small pane to pick the weather and the time of day. */
export function WeatherSwitch({ mode, time, label, onMode, onTime }: Props) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const id = useId();
  const Icon = MODE_ICON[mode] ?? CalendarDays;

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener("pointerdown", outside, true);
    return () => document.removeEventListener("pointerdown", outside, true);
  }, [open]);

  return (
    <div ref={rootRef} className={styles.weather} data-guide="weather">
      <button
        type="button"
        className={`${styles.iconBtn} ${open ? styles.iconBtnOn : ""}`}
        onClick={() => setOpen((value) => !value)}
        aria-label={`Weather and time of day. Now: ${label}`}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
      >
        <Icon size={18} aria-hidden />
      </button>
      {open ? (
        <div id={id} className={`${styles.glass} ${styles.weatherPop}`} role="group" aria-label="Weather and time of day">
          <p className={styles.mono}>Sky · {label}</p>
          <div className={styles.weatherGrid}>
            {WEATHER_MODES.map((option) => {
              const OptionIcon = MODE_ICON[option.id];
              return (
                <button key={option.id} type="button" className={styles.weatherOpt} aria-pressed={mode === option.id} onClick={() => onMode(option.id)}>
                  <OptionIcon size={16} aria-hidden />
                  {option.label}
                </button>
              );
            })}
          </div>
          <p className={styles.mono}>Time of day</p>
          <div className={`${styles.weatherGrid} ${styles.weatherTimes}`}>
            {DAY_TIMES.map((option) => {
              const OptionIcon = TIME_ICON[option.id];
              return (
                <button key={option.id} type="button" className={styles.weatherOpt} aria-pressed={time === option.id} onClick={() => onTime(option.id)}>
                  <OptionIcon size={16} aria-hidden />
                  {option.label}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
}
