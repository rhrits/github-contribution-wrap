"use client";

import { ArrowLeft, Frame, Layers, LayoutGrid, Palette as PaletteIcon, Play, Share2, Sticker } from "lucide-react";
import { useCallback, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { Button, IconButton } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { Tabs } from "@/components/ui/tabs";
import { toast } from "@/components/ui/toast";
import { formatById, storyTimeline, type FormatId, type ShowFlags, type StoryId } from "@/engine";
import type { Palette } from "@/engine/palettes";
import type { VibeId } from "@/lib/audio";
import { useStudioState } from "@/lib/studio/store";
import type { StickerUnlock, WrapData } from "@/lib/wrap/types";
import { CardRail } from "./card-rail";
import { newStickerKey, type Selection } from "./customise";
import type { ExportWhat } from "./exporters";
import { buildFrame, narratorFacts, scopeOf, wrapUrl, yearLabel, type YearSelection } from "./frame";
import { LayersPanel } from "./layers-panel";
import { usePrintConfirm } from "./print-confirm";
import { SharePanel, destinationById } from "./share-panel";
import { Stage } from "./stage";
import { StickersPanel } from "./stickers-panel";
import { FormatPicker, PalettePicker, StylePanel } from "./style-panel";
import { useEngineAssets } from "./use-engine-assets";
import { useExporter } from "./use-exporter";
import styles from "./studio.module.css";

type StudioProps = {
  data: WrapData;
  yearIndex: number | "all";
  onYearChange: (index: number | "all") => void;
  palette: Palette;
  onPaletteChange: (id: string) => void;
  initialCardId: string | null;
  onExit: () => void;
};

type Section = "cards" | "style" | "layers" | "stickers" | "share";

const SECTION_META: Record<Section, { label: string; title: string; icon: ReactNode }> = {
  cards: { label: "Cards", title: "Pick a card", icon: <LayoutGrid size={19} aria-hidden="true" /> },
  style: { label: "Style", title: "Style", icon: <PaletteIcon size={19} aria-hidden="true" /> },
  layers: { label: "Layers", title: "Layers", icon: <Layers size={19} aria-hidden="true" /> },
  stickers: { label: "Stickers", title: "Stickers", icon: <Sticker size={19} aria-hidden="true" /> },
  share: { label: "Share", title: "Export & share", icon: <Share2 size={19} aria-hidden="true" /> },
};

function storyLast(storyId: StoryId) {
  return storyTimeline(storyId).at(-1)?.cardId ?? null;
}

const DESKTOP_QUERY = "(min-width: 1024px)";

function useIsDesktop() {
  return useSyncExternalStore(
    (cb) => {
      const mq = window.matchMedia(DESKTOP_QUERY);
      mq.addEventListener("change", cb);
      return () => mq.removeEventListener("change", cb);
    },
    () => window.matchMedia(DESKTOP_QUERY).matches,
    () => false,
  );
}

function unlockedStickers(data: WrapData, selection: YearSelection): StickerUnlock[] {
  if (selection !== "all") return (data.years[selection] ?? data.years[0])?.stickers ?? [];
  const seen = new Map<string, StickerUnlock>();
  data.years.forEach((y) => y.stickers.forEach((s) => (seen.has(s.id) ? null : seen.set(s.id, { ...s, reason: `${s.reason} (${y.year})` }))));
  return [...seen.values()];
}

export function Studio({ data, yearIndex, onYearChange, palette, onPaletteChange, initialCardId, onExit }: StudioProps) {
  const login = data.payload.user.login;
  const { state, update, updateCard } = useStudioState(login);
  const { ready, avatar } = useEngineAssets(data.payload.user.avatarUrl);
  const scope = useMemo(() => scopeOf(data, yearIndex), [data, yearIndex]);
  const isDesktop = useIsDesktop();
  const format = formatById(state.formatId);

  const [cardId, setCardId] = useState<string | null>(initialCardId);
  const card = scope.cards.find((c) => c.id === cardId) ?? scope.cards[0] ?? null;
  const [selection, setSelection] = useState<Selection | null>(null);
  const [replayToken, setReplayToken] = useState(0);
  const [animating, setAnimating] = useState(false);
  const [showSafe, setShowSafe] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [sheetSection, setSheetSection] = useState<Section>("cards");
  const openSheet = useCallback((id: Section) => {
    setSheetSection(id);
    setSheetOpen(true);
  }, []);
  // Arriving from the story's end screen (its last card) means "share"; from "Edit this card", "layers".
  const [inspector, setInspector] = useState<Exclude<Section, "cards">>(() => {
    if (!initialCardId) return "style";
    return storyLast(scope.storyId) === initialCardId ? "share" : "layers";
  });
  const [what, setWhat] = useState<ExportWhat>("image");
  const [destinationId, setDestinationId] = useState("download");
  const [music, setMusic] = useState(true);

  const exporter = useExporter();
  const printConfirm = usePrintConfirm(data);
  const facts = useMemo(() => narratorFacts(data, scope.year), [data, scope.year]);
  const url = wrapUrl(login);

  const selectCard = useCallback((id: string) => {
    setCardId(id);
    setSelection(null);
    setSheetOpen(false);
  }, []);

  const setShow = useCallback(
    (key: keyof ShowFlags, value: boolean) => update((s) => ({ ...s, show: { ...s.show, [key]: value } })),
    [update],
  );
  const setFormat = useCallback((id: FormatId) => update({ formatId: id }), [update]);
  const setVibe = useCallback((vibe: VibeId) => update({ vibe }), [update]);
  const setRoast = useCallback((roast: string | null) => update({ roast }), [update]);

  const placeSticker = useCallback(
    (stickerId: string) => {
      if (!card) return;
      const key = newStickerKey(stickerId);
      const tilt = ((Math.random() - 0.5) * 12 * Math.PI) / 180;
      updateCard(card.id, (cur) => ({ ...cur, stickers: [...cur.stickers, { key, stickerId, x: 0.5, y: 0.5, scale: 1, rotation: tilt }] }));
      if (!state.show.stickers) {
        setShow("stickers", true);
        toast("Stickers were switched off in Style; we turned them back on.", { tone: "info" });
      }
      setSelection({ kind: "sticker", id: key });
      if (!isDesktop) {
        setSheetOpen(false);
        toast("Sticker added. Drag, pinch or use the handles to place it.", { tone: "success" });
      }
    },
    [card, updateCard, state.show.stickers, setShow, isDesktop],
  );

  const startExport = useCallback(() => {
    if (!card) return;
    const effectiveWhat: ExportWhat = !format.video && what !== "image" ? "image" : what;
    printConfirm.confirmThen(() => {
      const latest = state;
      void exporter.start({
        what: effectiveWhat,
        format,
        frame: buildFrame({ format, w: format.w, h: format.h, palette, data, year: scope.year, state: latest, avatar, quality: 1 }),
        cardId: card.id,
        storyId: scope.storyId,
        musicYear: scope.year,
        login,
        fileYear: scope.fileYear,
        vibe: music ? state.vibe : null,
        destinationId,
      });
    });
  }, [card, format, what, printConfirm, state, exporter, palette, data, scope, avatar, login, music, destinationId]);

  const yearSelect = (
    <label className={styles.yearSelect}>
      <span className="sr-only">Year</span>
      <select
        value={String(yearIndex)}
        onChange={(e) => {
          const v = e.target.value;
          onYearChange(v === "all" ? "all" : Number(v));
          setSelection(null);
        }}
      >
        {data.years.map((y, i) => (
          <option key={y.year} value={i}>
            {yearLabel(y)}
          </option>
        ))}
        <option value="all">All time</option>
      </select>
    </label>
  );

  if (!card) {
    return (
      <div className={styles.studio}>
        <header className={styles.header}>
          <IconButton label="Back" variant="ghost" onClick={onExit}>
            <ArrowLeft size={20} aria-hidden="true" />
          </IconButton>
          <h1 className={styles.title}>Studio</h1>
          {yearSelect}
        </header>
        <p className={styles.empty}>The cards for {scope.label} are still at the printer. Try another year or come back in a moment.</p>
      </div>
    );
  }

  const panel = (section: Section) => {
    switch (section) {
      case "cards":
        return (
          <CardRail
            cards={scope.cards}
            perCard={state.perCard}
            selectedId={card.id}
            onSelect={selectCard}
            layout="grid"
            format={format}
            palette={palette}
            data={data}
            year={scope.year}
            show={state.show}
            avatar={avatar}
            ready={ready}
          />
        );
      case "style":
        return (
          <StylePanel
            data={data}
            show={state.show}
            onShow={setShow}
            palette={palette}
            onPalette={onPaletteChange}
            formatId={format.id}
            onFormat={setFormat}
          />
        );
      case "layers":
        return <LayersPanel card={card} custom={state.perCard[card.id]} selection={selection} onSelect={setSelection} updateCard={updateCard} />;
      case "stickers":
        return <StickersPanel unlocked={unlockedStickers(data, yearIndex)} palette={palette} ready={ready} onPlace={placeSticker} />;
      case "share":
        return (
          <SharePanel
            data={data}
            year={scope.year}
            login={login}
            card={card}
            storyId={scope.storyId}
            format={format}
            onFormat={setFormat}
            what={what}
            onWhat={setWhat}
            destinationId={destinationId}
            onDestination={setDestinationId}
            music={music}
            onMusic={setMusic}
            vibe={state.vibe}
            onVibe={setVibe}
            roast={state.roast}
            onRoast={setRoast}
            facts={facts}
            url={url}
            exporter={exporter}
            onExport={startExport}
            storyEmpty={scope.cards.length === 0}
          />
        );
    }
  };

  const stageTools = (
    <div className={styles.stageTools}>
      <div className={styles.cardInfo}>
        <span className={styles.cardTitle}>{card.title}</span>
        <span className={styles.cardIdea}>{card.idea}</span>
      </div>
      <div className={styles.toolButtons}>
        {format.id === "story" ? (
          <button type="button" className={styles.toolToggle} aria-pressed={showSafe} onClick={() => setShowSafe((v) => !v)} title="Show where Instagram and WhatsApp draw their own UI">
            <Frame size={16} aria-hidden="true" />
            <span>Safe zone</span>
          </button>
        ) : null}
        <button type="button" className={styles.toolToggle} onClick={() => setReplayToken((n) => n + 1)} disabled={animating || !ready} title="Replay the animation">
          <Play size={16} aria-hidden="true" />
          <span>{animating ? "Playing" : "Replay"}</span>
        </button>
      </div>
    </div>
  );

  const stage = (
    <Stage
      card={card}
      format={format}
      palette={palette}
      data={data}
      year={scope.year}
      state={state}
      avatar={avatar}
      ready={ready}
      selection={selection}
      onSelect={setSelection}
      updateCard={updateCard}
      showSafe={showSafe}
      replayToken={replayToken}
      onAnimatingChange={setAnimating}
    />
  );

  const destination = destinationById(destinationId);

  if (isDesktop) {
    return (
      <div className={[styles.studio, styles.desktop].join(" ")}>
        <header className={styles.header}>
          <Button variant="ghost" size="sm" icon={<ArrowLeft size={18} aria-hidden="true" />} onClick={onExit}>
            Back
          </Button>
          <h1 className={styles.title}>Studio</h1>
          {yearSelect}
          <div className={styles.headerFormat}>
            <FormatPicker formatId={format.id} onFormat={setFormat} size="sm" />
          </div>
          <PalettePicker palette={palette} onPalette={onPaletteChange} size={28} />
        </header>
        <div className={styles.columns}>
          <aside className={styles.railCol} aria-label="Cards">
            <CardRail
              cards={scope.cards}
              perCard={state.perCard}
              selectedId={card.id}
              onSelect={selectCard}
              layout="column"
              format={format}
              palette={palette}
              data={data}
              year={scope.year}
              show={state.show}
              avatar={avatar}
              ready={ready}
            />
          </aside>
          <main className={styles.stageCol}>
            <div className={styles.stageBox}>{stage}</div>
            {stageTools}
          </main>
          <aside className={styles.inspector} aria-label="Inspector">
            <Tabs
              label="Studio sections"
              value={inspector}
              onChange={setInspector}
              className={styles.tabs}
              panelClassName={styles.tabPanel}
              items={(["style", "layers", "stickers", "share"] as const).map((id) => ({
                id,
                label: SECTION_META[id].label,
                icon: SECTION_META[id].icon,
                content: panel(id),
              }))}
            />
          </aside>
        </div>
        {printConfirm.sheet}
      </div>
    );
  }

  return (
    <div className={styles.studio}>
      <header className={styles.header}>
        <IconButton label="Back to your almanac" variant="ghost" onClick={onExit}>
          <ArrowLeft size={20} aria-hidden="true" />
        </IconButton>
        <h1 className={styles.title}>Studio</h1>
        {yearSelect}
        <Button variant="ember" size="sm" icon={<Share2 size={16} aria-hidden="true" />} onClick={() => openSheet("share")}>
          Share
        </Button>
      </header>
      <div className={styles.formatRow}>
        <FormatPicker formatId={format.id} onFormat={setFormat} size="sm" compact />
      </div>
      <main className={styles.stageBox}>{stage}</main>
      {stageTools}
      <div className={styles.railRow}>
        <CardRail
          cards={scope.cards}
          perCard={state.perCard}
          selectedId={card.id}
          onSelect={selectCard}
          layout="row"
          format={format}
          palette={palette}
          data={data}
          year={scope.year}
          show={state.show}
          avatar={avatar}
          ready={ready}
        />
      </div>
      <nav className={styles.tabbar} aria-label="Studio sections">
        {(Object.keys(SECTION_META) as Section[]).map((id) => (
          <button key={id} type="button" className={styles.tab} aria-pressed={sheetOpen && sheetSection === id} onClick={() => openSheet(id)}>
            {SECTION_META[id].icon}
            <span>{SECTION_META[id].label}</span>
            {id === "share" && exporter.status.phase === "running" ? <span className={styles.tabDot} aria-label="exporting" /> : null}
          </button>
        ))}
      </nav>
      <Sheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title={SECTION_META[sheetSection].title}
        description={
          sheetSection === "share" ? `${card.title} · ${format.label} · ${destination.label}` : sheetSection === "layers" ? card.title : undefined
        }
      >
        {panel(sheetSection)}
      </Sheet>
      {printConfirm.sheet}
    </div>
  );
}
