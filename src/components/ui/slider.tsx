"use client";

import { useId, type CSSProperties } from "react";
import styles from "./slider.module.css";

type SliderProps = {
  label: string;
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  /** Formats the visible value and aria-valuetext. */
  format?: (value: number) => string;
  disabled?: boolean;
  className?: string;
};

/** Labelled range input with an ember-filled track. */
export function Slider({ label, value, onChange, min = 0, max = 100, step = 1, format, disabled, className }: SliderProps) {
  const id = useId();
  const share = max > min ? (value - min) / (max - min) : 0;
  const text = format ? format(value) : String(value);
  return (
    <div className={[styles.slider, className ?? ""].join(" ")}>
      <div className={styles.head}>
        <label htmlFor={id} className={styles.label}>
          {label}
        </label>
        <output htmlFor={id} className={styles.value}>
          {text}
        </output>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        aria-valuetext={text}
        className={styles.input}
        style={{ "--fill": `${Math.max(0, Math.min(1, share)) * 100}%` } as CSSProperties}
        onChange={(event) => onChange(Number(event.target.value))}
      />
    </div>
  );
}
