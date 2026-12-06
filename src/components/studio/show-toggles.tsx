"use client";

import { Toggle } from "@/components/ui/toggle";
import type { ShowFlags } from "@/engine";
import type { WrapData } from "@/lib/wrap/types";
import styles from "./panels.module.css";

type Row = { key: keyof ShowFlags; label: string; description: (data: WrapData) => string };

const PERSONAL: Row[] = [
  { key: "avatar", label: "Avatar photo", description: () => "Your GitHub profile picture." },
  { key: "name", label: "Name", description: (d) => d.payload.user.name || "Your display name (you have none set, so the handle is used)." },
  { key: "handle", label: "Handle", description: (d) => `@${d.payload.user.login}` },
  { key: "followers", label: "Followers", description: (d) => `${d.payload.user.followers.toLocaleString("en-US")} followers` },
  { key: "stars", label: "Stars", description: (d) => `${d.payload.totalStars.toLocaleString("en-US")} stars across public repos` },
  { key: "languages", label: "Languages", description: (d) => d.payload.languages.slice(0, 3).map((l) => l.name).join(", ") || "Top languages of your repos" },
  {
    key: "repoCount",
    label: "Show how many repos you have",
    description: (d) => `Off by default. Would print ${d.payload.user.publicRepos.toLocaleString("en-US")} public repos.`,
  },
];

const DECOR: Row[] = [
  { key: "mascot", label: "Mascot", description: () => "Pip, Ember, Sprout or Mote, by climate type." },
  { key: "stickers", label: "Stickers", description: () => "Decorative stickers and the ones you place." },
  { key: "watermark", label: "Watermark", description: () => "A small site credit in the footer." },
];

/** The "what appears on your cards" switches, bound to store.show. */
export function ShowToggles({
  show,
  data,
  onChange,
  compact = false,
}: {
  show: ShowFlags;
  data: WrapData;
  onChange: (key: keyof ShowFlags, value: boolean) => void;
  compact?: boolean;
}) {
  return (
    <div className={styles.toggleGroups}>
      <fieldset className={styles.fieldset}>
        <legend className={styles.legend}>About you</legend>
        {PERSONAL.map((row) => (
          <Toggle
            key={row.key}
            checked={show[row.key]}
            onChange={(value) => onChange(row.key, value)}
            label={row.label}
            description={compact ? undefined : row.description(data)}
          />
        ))}
      </fieldset>
      <fieldset className={styles.fieldset}>
        <legend className={styles.legend}>Decoration</legend>
        {DECOR.map((row) => (
          <Toggle
            key={row.key}
            checked={show[row.key]}
            onChange={(value) => onChange(row.key, value)}
            label={row.label}
            description={compact ? undefined : row.description(data)}
          />
        ))}
      </fieldset>
    </div>
  );
}
