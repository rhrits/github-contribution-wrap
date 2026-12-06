import type { HTMLAttributes, ReactNode } from "react";
import styles from "./hint.module.css";

type HintProps = HTMLAttributes<HTMLParagraphElement> & {
  tone?: "soft" | "ember" | "error";
  icon?: ReactNode;
  /** Use the handwritten face (short notes only). */
  hand?: boolean;
};

/** Inline helper text (we use these instead of hover-only tooltips so touch users see them too). */
export function Hint({ tone = "soft", icon, hand = false, className, children, ...rest }: HintProps) {
  return (
    <p className={[styles.hint, styles[tone], hand ? styles.hand : "", className ?? ""].join(" ")} {...rest}>
      {icon ? <span className={styles.icon}>{icon}</span> : null}
      <span>{children}</span>
    </p>
  );
}
