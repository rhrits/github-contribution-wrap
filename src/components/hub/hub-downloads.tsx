"use client";

import { Download, Link2 } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/segmented";
import { toast } from "@/components/ui/toast";
import { runExport } from "@/components/studio/exporters";
import { buildFrame, scopeOf, wrapUrl } from "@/components/studio/frame";
import { usePrintConfirm } from "@/components/studio/print-confirm";
import { FormatPicker } from "@/components/studio/style-panel";
import { useEngineAssets } from "@/components/studio/use-engine-assets";
import { FORMATS, type FormatId } from "@/engine";
import type { Palette } from "@/engine/palettes";
import { downloadBlob, fileName } from "@/lib/media";
import { useStudioState } from "@/lib/studio/store";
import type { WrapData } from "@/lib/wrap/types";
import styles from "./hub.module.css";

const YEAR_CARDS = [
  { value: "almanac", label: "Summary" },
  { value: "calendar", label: "Heatmap" },
  { value: "weekdays", label: "Weekdays" },
  { value: "cover", label: "Cover" },
];
const ALL_CARDS = [
  { value: "record", label: "Summary" },
  { value: "lifetime", label: "Lifetime" },
  { value: "ice-core", label: "Years" },
];

/** Save a finished card as a PNG straight from the hub, without opening the studio. */
export function HubDownloads({ data, yearIndex, palette }: { data: WrapData; yearIndex: number | "all"; palette: Palette }) {
  const login = data.payload.user.login;
  const { state } = useStudioState(login);
  const { ready, avatar } = useEngineAssets(data.payload.user.avatarUrl);
  const printConfirm = usePrintConfirm(data);
  const [formatId, setFormatId] = useState<FormatId>("portrait");
  const [picked, setPicked] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const scope = scopeOf(data, yearIndex);
  const options = (scope.storyId === "alltime" ? ALL_CARDS : YEAR_CARDS).filter((option) => scope.cards.some((card) => card.id === option.value));
  const cardId = options.some((option) => option.value === picked) ? (picked as string) : (options[0]?.value ?? "");
  const format = FORMATS.find((item) => item.id === formatId) ?? FORMATS[0];

  const save = () => {
    if (!cardId) return;
    printConfirm.confirmThen(async () => {
      setSaving(true);
      try {
        const out = await runExport({
          what: "image",
          format,
          frame: buildFrame({ format, w: format.w, h: format.h, palette, data, year: scope.year, state, avatar, quality: 1 }),
          cardId,
          storyId: scope.storyId,
          musicYear: scope.year,
          login,
          vibe: null,
          signal: new AbortController().signal,
          onProgress: () => undefined,
        });
        downloadBlob(out.blob, fileName(login, scope.fileYear, cardId, format.id, out.extension));
        toast("Card saved to your downloads.", { tone: "success" });
      } catch (error) {
        console.error("[hub] save failed", error);
        toast("Couldn't save the card. Try again from the studio.", { tone: "error" });
      } finally {
        setSaving(false);
      }
    });
  };

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(wrapUrl(login));
      toast("Link to this wrap copied.", { tone: "success" });
    } catch {
      toast("Couldn't copy the link.", { tone: "error" });
    }
  };

  return (
    <div className={styles.downloads}>
      <span className="t-label">Take it with you</span>
      <Segmented label="Card to save" size="sm" scroll options={options} value={cardId} onChange={setPicked} />
      <FormatPicker formatId={formatId} onFormat={setFormatId} size="sm" compact />
      <div className={styles.downloadRow}>
        <Button variant="ember" icon={<Download size={17} aria-hidden="true" />} onClick={save} loading={saving} loadingLabel="Printing…" disabled={!ready || !cardId}>
          Download card
        </Button>
        <Button variant="paper" icon={<Link2 size={17} aria-hidden="true" />} onClick={copyLink}>
          Copy link
        </Button>
      </div>
      {printConfirm.sheet}
    </div>
  );
}
