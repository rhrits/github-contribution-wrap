"use client";

import type { ButtonHTMLAttributes, ReactNode } from "react";
import styles from "./chip.module.css";

export type ChipProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "onChange"> & {
  /** When provided the chip is a toggle (aria-pressed). */
  selected?: boolean;
  icon?: ReactNode;
};

/** Small pill. A toggle when `selected` is set, a plain action otherwise. */
export function Chip({ selected, icon, className, children, type = "button", ...rest }: ChipProps) {
  return (
    <button
      type={type}
      aria-pressed={selected === undefined ? undefined : selected}
      className={[styles.chip, selected ? styles.selected : "", className ?? ""].join(" ")}
      {...rest}
    >
      {icon}
      <span>{children}</span>
    </button>
  );
}
