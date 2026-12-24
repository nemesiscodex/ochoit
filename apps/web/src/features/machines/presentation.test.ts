import { getTrack, machines, parseSongText, renderSong, serializeSong } from "@ochoit/engine";
import { describe, expect, it } from "vitest";

import { presentations } from "./presentation";

const examples = machines.flatMap(({ spec }) =>
  presentations[spec.id].examples.map((example) => ({ machineId: spec.id, title: example.title, song: example.load() })),
);

describe.each(examples)("$title on the $machineId", ({ machineId, song }) => {
  it("belongs to its machine and survives being saved", () => {
    expect(song.machine).toBe(machineId);
    expect(parseSongText(serializeSong(song))).toEqual(song);
  });

  it("is loud enough and never clips", () => {
    const { left, right } = renderSong(song, 1, 24_000);
    const peak = [left, right].reduce(
      (top, side) => side.reduce((loudest, value) => Math.max(loudest, Math.abs(value)), top),
      0,
    );

    expect(peak).toBeGreaterThan(0.15);
    expect(peak).toBeLessThan(1);
  });
});

it("every starter song uses most of its machine's voices", () => {
  for (const { spec } of machines) {
    const { starter } = presentations[spec.id];
    const used = spec.voices.filter((voice) => getTrack(starter, voice.id).notes.length > 0);
    expect(used.length).toBeGreaterThanOrEqual(4);
  }
});
