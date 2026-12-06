import type { MascotId } from "@/components/brand/mascot";
import type { GuideStep } from "./guide-store";

export type GuideStepInfo = {
  id: GuideStep;
  title: string;
  /** Primary button label when this is the next step. */
  cta: string;
  body: string;
  time: string;
  mascot: MascotId;
};

export const GUIDE_STEPS: readonly GuideStepInfo[] = [
  {
    id: "story",
    title: "Watch the forecast",
    cta: "Watch the forecast",
    body: "Start here. Your year plays as a short weather story: tap to move on, hold to pause.",
    time: "About 1 minute",
    mascot: "ember",
  },
  {
    id: "studio",
    title: "Open the studio",
    cta: "Open the studio",
    body: "Pick a card, change the colours, add stickers, then download it as a picture or a video.",
    time: "2 to 3 minutes",
    mascot: "sprout",
  },
  {
    id: "game",
    title: "Chase the storm",
    cta: "Play the game",
    body: "Git GTA: drive a city paved with your own calendar, collect each month and visit top open-source repos.",
    time: "About 1 minute",
    mascot: "pip",
  },
];

export function stepInfo(id: GuideStep): GuideStepInfo {
  return GUIDE_STEPS.find((step) => step.id === id) ?? GUIDE_STEPS[0];
}
