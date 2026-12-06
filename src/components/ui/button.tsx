"use client";

import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from "react";
import { LoaderCircle } from "lucide-react";
import styles from "./button.module.css";

export type ButtonVariant = "ink" | "ember" | "paper" | "ghost";
export type ButtonSize = "sm" | "md" | "lg";

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  /** Text announced and shown while loading. */
  loadingLabel?: string;
  icon?: ReactNode;
  iconRight?: ReactNode;
  block?: boolean;
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant = "ink",
    size = "md",
    loading = false,
    loadingLabel,
    icon,
    iconRight,
    block = false,
    className,
    children,
    disabled,
    type = "button",
    ...rest
  },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      className={[styles.button, styles[variant], styles[size], block ? styles.block : "", className ?? ""].join(" ")}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      {loading ? <LoaderCircle className={styles.spin} aria-hidden="true" size={size === "sm" ? 15 : 18} /> : icon}
      <span className={styles.label}>{loading && loadingLabel ? loadingLabel : children}</span>
      {loading ? null : iconRight}
    </button>
  );
});

export type IconButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  /** Accessible name (required, the button shows only an icon). */
  label: string;
  variant?: ButtonVariant;
  size?: ButtonSize;
  children: ReactNode;
};

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { label, variant = "paper", size = "md", className, children, type = "button", ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      aria-label={label}
      title={label}
      className={[styles.button, styles.icon, styles[variant], styles[size], className ?? ""].join(" ")}
      {...rest}
    >
      {children}
    </button>
  );
});
