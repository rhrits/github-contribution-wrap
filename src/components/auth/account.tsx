"use client";

import { ArrowRight, LockKeyhole, LogIn, LogOut } from "lucide-react";
import type { MouseEvent } from "react";
import { Button } from "@/components/ui/button";
import { Toggle } from "@/components/ui/toggle";
import type { Viewer } from "@/lib/auth/viewer";
import { avatarProxyUrl } from "@/lib/github/avatar";
import type { PrivateActivity } from "@/lib/wrap/types";
import styles from "./account.module.css";

/** Sign-in state and actions, handed down from `WrapApp`. Absent when the site has no sign-in configured. */
export type AuthUi = {
  viewer: Viewer | null;
  includePrivate: boolean;
  onIncludePrivate: (on: boolean) => void;
  onSignOut: () => void;
};

const LOGIN_PATH = "/api/auth/login";
const REVOKE_URL = "https://github.com/settings/applications";

function fmt(value: number) {
  return value.toLocaleString("en-US");
}

/** Points the sign-in link back at the page the visitor is on, just before the browser follows it. */
function rememberPage(event: MouseEvent<HTMLAnchorElement>) {
  const here = `${window.location.pathname}${window.location.search}`;
  event.currentTarget.href = `${LOGIN_PATH}?returnTo=${encodeURIComponent(here)}`;
}

/** Plain-language account of what signing in does, shown wherever the sign-in entry is. */
export function PrivacyNote() {
  return (
    <details className={styles.note}>
      <summary className={styles.noteSummary}>
        <LockKeyhole size={14} aria-hidden="true" />
        What signing in does, and what we keep (nothing)
      </summary>
      <ul className={styles.noteList}>
        <li>
          <strong>It is optional.</strong> Everything on this site works without it.
        </li>
        <li>
          <strong>One read-only permission.</strong> We ask GitHub for read access to your profile data (<code>read:user</code>). We
          cannot see your code or repositories, and we cannot change anything on your account.
        </li>
        <li>
          <strong>What it unlocks.</strong> Your private contribution counts and your private repository count, in your own wrap
          only. Numbers only, never repository names or code. You can switch them off again with one toggle.
        </li>
        <li>
          <strong>Nothing is saved.</strong> Your sign-in lives only in an encrypted cookie in this browser, for up to 8 hours. Our
          server keeps no account, no database and no record of who signed in.
        </li>
        <li>
          <strong>Leaving is easy.</strong> Sign out clears the cookie and asks GitHub to cancel the access. You can also remove the
          app yourself at{" "}
          <a href={REVOKE_URL} target="_blank" rel="noopener noreferrer">
            github.com/settings/applications
          </a>
          .
        </li>
        <li>
          <strong>Sharing is your call.</strong> Cards and videos you export with private counts switched on will show those totals.
        </li>
        <li>
          <strong>Page counts.</strong> We count visits with Cloudflare Web Analytics, which sets no cookies and does not follow you
          around the web.
        </li>
      </ul>
    </details>
  );
}

export function ViewerChip({ viewer, onSignOut }: { viewer: Viewer; onSignOut: () => void }) {
  return (
    <div className={styles.chip}>
      {/* eslint-disable-next-line @next/next/no-img-element -- same-origin proxied avatar, fixed size */}
      <img src={avatarProxyUrl(viewer.avatar, 64)} alt="" width={28} height={28} className={styles.chipAvatar} decoding="async" />
      <span className={styles.chipText}>
        <span className="t-label">Signed in</span>
        <span className={styles.chipLogin}>@{viewer.login}</span>
      </span>
      <Button variant="ghost" size="sm" className={styles.chipOut} icon={<LogOut size={15} aria-hidden="true" />} onClick={onSignOut}>
        Sign out
      </Button>
    </div>
  );
}

type AccountPanelProps = {
  auth: AuthUi;
  /** Login of the wrap on screen, when there is one. */
  wrapLogin?: string;
  /** Private numbers of the wrap on screen, when it was loaded with them. */
  privateActivity?: PrivateActivity;
  /** Year on screen; omit for all time. */
  year?: number;
  /** Opens the signed-in visitor's own wrap (landing page). */
  onOpenMine?: (login: string) => void;
  className?: string;
};

function privateLine(activity: PrivateActivity, year: number | undefined): string {
  const counts = activity.restrictedByYear;
  const restricted = year === undefined ? Object.values(counts).reduce((sum, value) => sum + value, 0) : counts[String(year)] ?? 0;
  const span = year === undefined ? "all time" : `in ${year}`;
  const parts = [
    restricted > 0
      ? `${fmt(restricted)} private ${restricted === 1 ? "contribution" : "contributions"} counted ${span}`
      : `GitHub reported no private contributions ${span}`,
  ];
  if (activity.privateRepos !== null) {
    parts.push(`${fmt(activity.privateRepos)} private ${activity.privateRepos === 1 ? "repository" : "repositories"}`);
  }
  return `${parts.join(" · ")}.`;
}

/** The optional sign-in entry (signed out) or the signed-in chip with the private-activity switch. */
export function AccountPanel({ auth, wrapLogin, privateActivity, year, onOpenMine, className }: AccountPanelProps) {
  const { viewer } = auth;
  const own = Boolean(viewer && wrapLogin && viewer.login.toLowerCase() === wrapLogin.toLowerCase());

  return (
    <section className={[styles.panel, className ?? ""].join(" ")} aria-label="GitHub sign-in">
      {viewer ? (
        <>
          <ViewerChip viewer={viewer} onSignOut={auth.onSignOut} />
          {own ? (
            <Toggle
              className={styles.toggle}
              checked={auth.includePrivate}
              onChange={auth.onIncludePrivate}
              label="Include my private contributions"
              description="Counts only. Repository names and code are never read."
            />
          ) : null}
          {own && privateActivity ? (
            <p className={styles.status} role="status">
              <LockKeyhole size={14} aria-hidden="true" />
              <span>{privateLine(privateActivity, year)}</span>
            </p>
          ) : null}
          {!own && wrapLogin ? <p className={styles.status}>Private counts only ever appear in your own wrap. This one is public data.</p> : null}
          {!own && onOpenMine ? (
            <Button variant="paper" size="md" block iconRight={<ArrowRight size={18} aria-hidden="true" />} onClick={() => onOpenMine(viewer.login)}>
              Open my wrap
            </Button>
          ) : null}
        </>
      ) : (
        <a className={styles.signIn} href={LOGIN_PATH} onClick={rememberPage} rel="nofollow">
          <LogIn size={18} aria-hidden="true" />
          <span className={styles.signInLabel}>Sign in with GitHub</span>
          <span className={["t-label", styles.optional].join(" ")}>optional</span>
        </a>
      )}
      <PrivacyNote />
    </section>
  );
}
