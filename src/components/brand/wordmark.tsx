import styles from "./wordmark.module.css";

type WordmarkProps = {
  /** Font size in px of the letters. */
  size?: number;
  /** Show "The Commit Almanac" under the mark. */
  tagline?: boolean;
  className?: string;
};

/** "WRAP." set in the display serif; the full stop is a glowing ember. */
export function Wordmark({ size = 28, tagline = false, className }: WordmarkProps) {
  return (
    <span className={[styles.mark, className ?? ""].join(" ")} style={{ fontSize: size }}>
      <span className={styles.word} aria-label="WRAP.">
        <span aria-hidden="true" className={styles.letters}>
          WRAP
        </span>
        <span aria-hidden="true" className={styles.ember} />
      </span>
      {tagline ? <span className={styles.tagline}>The Commit Almanac</span> : null}
    </span>
  );
}
