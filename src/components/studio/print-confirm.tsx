"use client";

import { useCallback, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { useStudioState } from "@/lib/studio/store";
import type { WrapData } from "@/lib/wrap/types";
import { ShowToggles } from "./show-toggles";
import styles from "./panels.module.css";

const key = (login: string) => `wrap:print-confirmed:${login.toLowerCase()}`;

function isConfirmed(login: string) {
  try {
    return window.localStorage.getItem(key(login)) === "1";
  } catch {
    return false;
  }
}

function remember(login: string) {
  try {
    window.localStorage.setItem(key(login), "1");
  } catch {
    // Storage blocked: we'll simply ask again next session.
  }
}

/**
 * Product requirement: before the first export we ask what personal info goes into the image.
 * `confirmThen(run)` runs immediately once the user has confirmed (ever, per login); otherwise it
 * opens the "What should we print?" sheet and runs after they agree.
 */
export function usePrintConfirm(data: WrapData) {
  const login = data.payload.user.login;
  const { state, update } = useStudioState(login);
  const [open, setOpen] = useState(false);
  const pending = useRef<(() => void) | null>(null);

  const confirmThen = useCallback(
    (run: () => void) => {
      if (isConfirmed(login)) {
        run();
        return;
      }
      pending.current = run;
      setOpen(true);
    },
    [login],
  );

  const close = useCallback(() => {
    pending.current = null;
    setOpen(false);
  }, []);

  const accept = useCallback(() => {
    remember(login);
    const run = pending.current;
    pending.current = null;
    setOpen(false);
    run?.();
  }, [login]);

  const sheet = (
    <Sheet
      open={open}
      onClose={close}
      title="What should we print?"
      description="Your card can carry a few details from your public profile. Pick what goes on the image; you can change this any time in Style."
      footer={
        <div className={styles.sheetActions}>
          <Button variant="ghost" onClick={close}>
            Not now
          </Button>
          <Button variant="ember" onClick={accept} data-autofocus>
            Looks right, export
          </Button>
        </div>
      }
    >
      <ShowToggles show={state.show} data={data} onChange={(k, v) => update((s) => ({ ...s, show: { ...s.show, [k]: v } }))} />
    </Sheet>
  );

  return { confirmThen, sheet };
}
