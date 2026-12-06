import type { LanguageShare } from "@/lib/wrap/types";
import { FALLBACK_LANGUAGE_COLOR, languageColor } from "./language-colors";

const KEEP_TOP = 6;
/** Anything below this share is folded into "Other" even if it ranks in the top six. */
const MIN_SHARE = 0.02;

export class LanguageTally {
  private readonly bytes = new Map<string, number>();
  private readonly colors = new Map<string, string>();

  add(name: string, amount: number, color?: string | null): void {
    if (!name || !(amount > 0)) return;
    this.bytes.set(name, (this.bytes.get(name) ?? 0) + amount);
    if (color && !this.colors.has(name)) this.colors.set(name, color);
  }

  get total(): number {
    let sum = 0;
    for (const value of this.bytes.values()) sum += value;
    return sum;
  }

  /** Top languages plus "Other", rounded to 4 decimals and summing to exactly 1. */
  toShares(): LanguageShare[] {
    const total = this.total;
    if (!(total > 0)) return [];
    const ranked = [...this.bytes.entries()].sort((a, b) => b[1] - a[1]);
    const kept: LanguageShare[] = [];
    let other = 0;
    for (const [name, value] of ranked) {
      const share = value / total;
      if (kept.length < KEEP_TOP && share >= MIN_SHARE) {
        kept.push({ name, share, color: languageColor(name, this.colors.get(name)) });
      } else {
        other += share;
      }
    }
    if (!kept.length) return [{ name: "Other", share: 1, color: FALLBACK_LANGUAGE_COLOR }];
    if (other > 0) kept.push({ name: "Other", share: other, color: FALLBACK_LANGUAGE_COLOR });

    const rounded = kept.map((entry) => ({ ...entry, share: Math.round(entry.share * 10_000) / 10_000 }));
    const drift = 1 - rounded.reduce((sum, entry) => sum + entry.share, 0);
    rounded[0].share = Math.round((rounded[0].share + drift) * 10_000) / 10_000;
    return rounded.filter((entry) => entry.share > 0);
  }
}
