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
    body: "Your year as a short weather story. Tap to move on.",
    time: "About 1 minute",
    mascot: "ember",
  },
  {
    id: "studio",
    title: "Open the studio",
    cta: "Open the studio",
    body: "Pick a card, restyle it, download a picture or video.",
    time: "2 to 3 minutes",
    mascot: "sprout",
  },
  {
    id: "game",
    title: "Git GTA",
    cta: "Play Git GTA",
    body: "Drive, walk and fly a world paved with your commits: real repos to visit, planes, boxing rings, shops and coins.",
    time: "About 1 minute",
    mascot: "pip",
  },
];

export function stepInfo(id: GuideStep): GuideStepInfo {
  return GUIDE_STEPS.find((step) => step.id === id) ?? GUIDE_STEPS[0];
}
