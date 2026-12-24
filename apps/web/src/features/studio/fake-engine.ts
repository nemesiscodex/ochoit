import { UNITS_PER_STEP, type Song } from "@ochoit/engine";
import type { StudioEngine } from "@ochoit/engine/web";
import { vi } from "vitest";

/** Stands in for the audio thread in tests. Set `step` to move the song under the player's hands. */
export function createFakeEngine() {
  const fake = {
    step: 0,
    song: null as Song | null,
    report: null,
    isRunning: true,
    onRunningChange: null as ((isRunning: boolean) => void) | null,
    resume: vi.fn(async () => fake.isRunning),
    dispose: vi.fn(),
    setVolume: vi.fn(),
    setSong: vi.fn((song: Song) => {
      fake.song = song;
    }),
    play: vi.fn(),
    stop: vi.fn(),
    noteOn: vi.fn(),
    noteOff: vi.fn(),
    releaseAll: vi.fn(),
    skipPerformed: vi.fn(),
    bend: vi.fn(),
    setMetronome: vi.fn(),
    getHeardPosition: vi.fn(() => fake.step * UNITS_PER_STEP),
  };

  return { fake, engine: fake as unknown as StudioEngine };
}
