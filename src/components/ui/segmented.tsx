"use client";

import { useRef, type KeyboardEvent, type ReactNode } from "react";
import styles from "./segmented.module.css";

export type SegmentedOption<T extends string | number> = {
  value: T;
  label: ReactNode;
  icon?: ReactNode;
  disabled?: boolean;
  /** Accessible name when `label` is not plain text. */
  ariaLabel?: string;
};

type SegmentedProps<T extends string | number> = {
  options: SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  /** Accessible group name. */
  label: string;
  size?: "sm" | "md";
  /** Let the pills scroll horizontally instead of wrapping. */
  scroll?: boolean;
  className?: string;
};

/** Single-select pill group (radiogroup with roving focus and arrow keys). */
export function Segmented<T extends string | number>({
  options,
  value,
  onChange,
  label,
  size = "md",
  scroll = false,
  className,
}: SegmentedProps<T>) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const enabled = options.map((option, index) => (option.disabled ? -1 : index)).filter((index) => index >= 0);
  const selectedIndex = options.findIndex((option) => option.value === value);
  const focusIndex = selectedIndex >= 0 && !options[selectedIndex].disabled ? selectedIndex : enabled[0];

  const move = (event: KeyboardEvent, from: number) => {
    const keys: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };
    let target: number | undefined;
    if (event.key in keys) {
      const position = enabled.indexOf(from);
      target = enabled[(position + keys[event.key] + enabled.length) % enabled.length];
    } else if (event.key === "Home") target = enabled[0];
    else if (event.key === "End") target = enabled[enabled.length - 1];
    if (target === undefined) return;
    event.preventDefault();
    onChange(options[target].value);
    const node = refs.current[target];
    node?.focus();
    node?.scrollIntoView({ block: "nearest", inline: "nearest" });
  };

  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={[styles.group, styles[size], scroll ? styles.scroll : "", className ?? ""].join(" ")}
    >
      {options.map((option, index) => {
        const checked = option.value === value;
        return (
          <button
            key={String(option.value)}
            ref={(node) => {
              refs.current[index] = node;
            }}
            type="button"
            role="radio"
            aria-checked={checked}
            aria-label={option.ariaLabel}
            disabled={option.disabled}
            tabIndex={index === focusIndex ? 0 : -1}
            className={[styles.option, checked ? styles.checked : ""].join(" ")}
            onClick={() => onChange(option.value)}
            onKeyDown={(event) => move(event, index)}
          >
            {option.icon}
            <span>{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}
