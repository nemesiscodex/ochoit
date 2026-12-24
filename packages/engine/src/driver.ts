import type { ControlSpec } from "./machine";

/**
 * Tricks game sound drivers did in software, once per video frame, by rewriting the pitch register. They work the same
 * on any chip, so every machine can offer them.
 */
export const arpeggioControl = {
  kind: "choice",
  id: "arp",
  label: "Chord",
  help: "Switches between the notes of a chord every frame, so one voice sounds like several.",
  initial: 0,
  options: [
    { value: 0, label: "Off" },
    { value: 1, label: "Oct" },
    { value: 2, label: "Maj" },
    { value: 3, label: "Min" },
    { value: 4, label: "Sus" },
  ],
} as const satisfies ControlSpec;

export const vibratoControl = {
  kind: "choice",
  id: "vibrato",
  label: "Vibrato",
  help: "Wobbles the pitch once the note has settled.",
  initial: 0,
  options: [
    { value: 0, label: "Off" },
    { value: 1, label: "Light" },
    { value: 2, label: "Deep" },
  ],
} as const satisfies ControlSpec;

export const slideControl = {
  kind: "choice",
  id: "slide",
  label: "Slide",
  help: "Moves the pitch a little every frame. A fast fall on a low note makes a kick drum.",
  initial: 0,
  options: [
    { value: 0, label: "Off" },
    { value: 1, label: "Fall" },
    { value: 2, label: "Kick" },
    { value: 3, label: "Rise" },
  ],
} as const satisfies ControlSpec;

const arpeggioSteps: Record<number, readonly number[]> = {
  0: [0],
  1: [0, 12],
  2: [0, 4, 7],
  3: [0, 3, 7],
  4: [0, 5, 7],
};
const vibratoDepths: Record<number, number> = { 0: 0, 1: 0.25, 2: 0.6 };
const slideSpeeds: Record<number, number> = { 0: 0, 1: -0.25, 2: -1.5, 3: 0.25 };
const vibratoDelayTicks = 14;
const vibratoPeriodTicks = 10;

/** The pitch, in semitones, that these effects give a note `ticks` frames after it started. */
export function getDrivenPitch(pitch: number, params: Readonly<Record<string, number>>, ticks: number, bend: number) {
  const chord = arpeggioSteps[params.arp ?? 0] ?? [0];
  const depth = vibratoDepths[params.vibrato ?? 0] ?? 0;
  const wobble =
    ticks > vibratoDelayTicks ? depth * Math.sin(((ticks - vibratoDelayTicks) / vibratoPeriodTicks) * 2 * Math.PI) : 0;

  return pitch + chord[ticks % chord.length]! + wobble + (slideSpeeds[params.slide ?? 0] ?? 0) * ticks + bend;
}
