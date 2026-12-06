import styles from "./credit.module.css";

/** "Built by Hritik" maker's mark, linking to the author's GitHub profile. */
export function Credit({ className }: { className?: string }) {
  return (
    <a className={[styles.credit, className ?? ""].join(" ")} href="https://github.com/rhrits" target="_blank" rel="noopener noreferrer">
      <span className={styles.by}>Built by</span> <span className={styles.name}>Hritik</span>
      <span className="sr-only"> (opens GitHub in a new tab)</span>
    </a>
  );
}
