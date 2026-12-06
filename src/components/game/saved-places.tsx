"use client";

import { DoorOpen, Trash2 } from "lucide-react";
import { useSyncExternalStore } from "react";
import { getSaved, getSavedServer, subscribeSaved, toggleSaved, type Place } from "@/game/storage";
import styles from "./game.module.css";

/** The player's saved repositories and people (kept in localStorage), each one a door. */
export function SavedPlaces({ onEnter, onClose }: { onEnter: (place: Place) => void; onClose: () => void }) {
  const saved = useSyncExternalStore(subscribeSaved, getSaved, getSavedServer);
  return (
    <div className={styles.overlay} role="dialog" aria-modal="true" aria-label="Saved places">
      <section className={`${styles.glass} ${styles.directory}`}>
        <p className={styles.mono}>Saved places · kept on this device</p>
        <h2 className={styles.sheetTitle}>Your address book</h2>
        <p className={styles.lede}>{saved.length ? "Walk back into any place you saved from a lobby." : "Nothing saved yet. Enter a building and press Save in its lobby."}</p>
        <ul className={styles.list}>
          {saved.map((place) => (
            <li key={`${place.kind}:${place.name}`} className={styles.row}>
              <div className={styles.rowText}>
                <b>{place.name}</b>
                <span>{place.kind === "repo" ? "Repository" : place.kind === "org" ? "Organisation" : "Person"}</span>
              </div>
              <div className={styles.rowActions}>
                <button type="button" className={styles.rowBtn} onClick={() => onEnter({ kind: place.kind, name: place.name })}>
                  <DoorOpen size={14} aria-hidden /> Enter
                </button>
                <button type="button" className={styles.rowBtn} onClick={() => toggleSaved(place)} aria-label={`Remove ${place.name}`}>
                  <Trash2 size={14} aria-hidden />
                </button>
              </div>
            </li>
          ))}
        </ul>
        <div className={styles.actions}>
          <button type="button" className={`${styles.btn} ${styles.primary}`} onClick={onClose} autoFocus>
            Back
          </button>
        </div>
      </section>
    </div>
  );
}
