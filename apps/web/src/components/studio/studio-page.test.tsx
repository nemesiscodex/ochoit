import { createSong, createSongLink, parseSongText, serializeSong, UNITS_PER_STEP } from "@ochoit/engine";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { StrictMode, type AnchorHTMLAttributes } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createFakeEngine } from "@/features/studio/fake-engine";

import { StudioPage } from "./studio-page";

const engine = vi.hoisted(() => ({ create: vi.fn() }));

vi.mock("@ochoit/engine/web", () => ({ StudioEngine: engine }));
vi.mock("@ochoit/engine/worklet?worker&url", () => ({ default: "worklet.js" }));
vi.mock("@/features/intro/hardware-intro", () => ({
  HardwareIntro: ({ onDone }: { onDone: () => void }) => <button onClick={onDone}>Skip intro</button>,
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, ...props }: AnchorHTMLAttributes<HTMLAnchorElement> & { to: string }) => <a href={to} {...props} />,
}));

let fake: ReturnType<typeof createFakeEngine>["fake"];

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem("ochoit.intro.seen", JSON.stringify(["nes", "gameboy"]));
  window.history.replaceState(null, "", "/play/nes");
  window.matchMedia = vi.fn().mockReturnValue({ matches: true, addEventListener() {}, removeEventListener() {} });
  HTMLCanvasElement.prototype.getContext = vi.fn().mockReturnValue(null);
  const created = createFakeEngine();
  fake = created.fake;
  engine.create.mockResolvedValue(created.engine);
});

afterEach(cleanup);

const getRoll = () => screen.getByRole("group", { name: /notes\. Arrow keys/ });
const getSaved = () => parseSongText(localStorage.getItem("ochoit.song.nes")!);

describe("the studio", () => {
  it.each([
    ["nes", ["Pulse 1", "Pulse 2", "Triangle", "Noise", "Sample"]],
    ["gameboy", ["Pulse 1", "Pulse 2", "Wave", "Noise"]],
  ] as const)("shows the voices of the %s", (machineId, voices) => {
    render(<StudioPage machineId={machineId} />);
    const lanes = screen.getByRole("region", { name: "Voices" });

    expect(voices.map((name) => within(lanes).getByRole("button", { name }).textContent)).toHaveLength(voices.length);
    expect(within(lanes).getAllByRole("button", { name: /^Mute/ })).toHaveLength(voices.length);
  });

  it("offers only the controls the selected voice has", () => {
    render(<StudioPage machineId="nes" />);
    expect(screen.getByRole("slider", { name: "Fade" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Triangle" }));

    // The 2A03 triangle has no volume register.
    expect(within(screen.getByRole("region", { name: "Triangle sound" })).queryByRole("slider")).toBeNull();
  });

  it("plays and stops with the button and with Space", async () => {
    render(<StudioPage machineId="nes" />);
    fireEvent.click(screen.getByRole("button", { name: "Play" }));
    await screen.findByRole("button", { name: "Stop" });
    expect(fake.play).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(document.body, { code: "Space", key: " " });
    await screen.findByRole("button", { name: "Play" });
    expect(fake.stop).toHaveBeenCalled();
  });

  it("adds, moves and removes a note from the keyboard alone, and saves it", async () => {
    localStorage.setItem("ochoit.song.nes", serializeSong(createSong("nes")));
    const { unmount } = render(<StudioPage machineId="nes" />);
    const roll = getRoll();
    fireEvent.keyDown(roll, { key: "ArrowRight" });
    fireEvent.keyDown(roll, { key: "Enter" });
    expect(within(roll).getByText("C4")).toBeTruthy();

    fireEvent.keyDown(roll, { key: "ArrowUp", altKey: true });
    expect(within(roll).getByText("C#4")).toBeTruthy();

    unmount();
    expect(getSaved().voices.pulse1!.notes).toMatchObject([{ at: UNITS_PER_STEP, pitch: 61 }]);

    render(<StudioPage machineId="nes" />);
    fireEvent.keyDown(getRoll(), { key: "ArrowUp" });
    fireEvent.click(screen.getByRole("button", { name: "Pulse 1" }));
    act(() => {
      fireEvent.keyDown(document.body, { key: "a", code: "KeyA", metaKey: true });
      fireEvent.keyDown(document.body, { key: "Delete", code: "Delete" });
    });
    expect(within(getRoll()).queryByText("C#4")).toBeNull();
  });

  it("plays letter keys, but not while you type the song name", async () => {
    render(<StudioPage machineId="nes" />);
    fireEvent.pointerDown(document.body);
    await waitFor(() => expect(fake.setSong).toHaveBeenCalled());
    fireEvent.keyDown(screen.getByRole("textbox", { name: "Song name" }), { code: "KeyA", key: "a" });
    expect(fake.noteOn).not.toHaveBeenCalled();

    fireEvent.keyDown(document.body, { code: "KeyA", key: "a" });
    expect(fake.noteOn).toHaveBeenCalledWith(0, 60, expect.anything());
    fireEvent.keyUp(document.body, { code: "KeyA", key: "a" });
    expect(fake.noteOff).toHaveBeenCalledWith(0, 60);
  });

  it("opens a song from a link, and Undo brings back the one that was here", () => {
    localStorage.setItem("ochoit.song.nes", serializeSong({ ...createSong("nes"), title: "Mine" }));
    const link = createSongLink("http://localhost", { ...createSong("nes"), title: "Theirs" });
    window.history.replaceState(null, "", `/play/nes${new URL(link).hash}`);
    render(<StudioPage machineId="nes" />);
    const name = screen.getByRole<HTMLInputElement>("textbox", { name: "Song name" });

    expect(name.value).toBe("Theirs");
    expect(window.location.hash).toBe("");

    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(name.value).toBe("Mine");
  });

  it("keeps both the linked song and yours after a reload, and after a second link", () => {
    const open = (title: string) => {
      const link = createSongLink("http://localhost", { ...createSong("nes"), title });
      window.history.replaceState(null, "", `/play/nes${new URL(link).hash}`);
      render(<StudioPage machineId="nes" />, { wrapper: StrictMode });
      cleanup();
    };
    localStorage.setItem("ochoit.song.nes", serializeSong({ ...createSong("nes"), title: "Mine" }));
    open("First");
    open("Second");
    render(<StudioPage machineId="nes" />, { wrapper: StrictMode });
    const name = screen.getByRole<HTMLInputElement>("textbox", { name: "Song name" });
    expect(name.value).toBe("Second");

    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(name.value).toBe("Mine");
  });

  it("falls back to the starter song when the saved one is damaged", () => {
    localStorage.setItem("ochoit.song.nes", "{broken");
    render(<StudioPage machineId="nes" />);

    expect(screen.getByRole<HTMLInputElement>("textbox", { name: "Song name" }).value).toBe("Starter loop");
  });

  it("opens an example", async () => {
    render(<StudioPage machineId="nes" />);
    fireEvent.click(screen.getByRole("button", { name: "Examples" }));
    fireEvent.click(await screen.findByRole("button", { name: /Zelda Medley/ }));

    expect(screen.getByRole<HTMLInputElement>("textbox", { name: "Song name" }).value).toBe("Zelda Medley");
  });
});

describe("the intro", () => {
  it("plays on the first visit only, and holds the editor back until it ends", async () => {
    localStorage.removeItem("ochoit.intro.seen");
    const { unmount } = render(<StudioPage machineId="nes" />);
    fireEvent.click(screen.getByRole("button", { name: "Skip intro" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Skip intro" })).toBeNull());
    unmount();

    render(<StudioPage machineId="nes" />);
    expect(screen.queryByRole("button", { name: "Skip intro" })).toBeNull();
  });
});
