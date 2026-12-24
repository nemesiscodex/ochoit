import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HardwareIntro } from "./hardware-intro";
import { createIntroScene } from "./scene";

vi.mock("./scene", () => ({ createIntroScene: vi.fn() }));

const film = { duration: 0.25, ready: Promise.resolve(), seek: vi.fn(), resize: vi.fn(), dispose: vi.fn() };
let frames: FrameRequestCallback[] = [];
let now = 0;

/** Runs the pending animation frame `milliseconds` later. */
function nextFrame(milliseconds: number) {
  now += milliseconds;
  const due = frames;
  frames = [];
  act(() => due.forEach((callback) => callback(now)));
}

function prefersReducedMotion(matches: boolean) {
  vi.stubGlobal("matchMedia", () => ({ matches }));
}

async function open(element = <HardwareIntro machineId="nes" onDone={vi.fn()} />) {
  const view = render(element);
  await act(async () => {
    await vi.dynamicImportSettled();
  });
  return view;
}

describe("HardwareIntro", () => {
  beforeEach(() => {
    vi.mocked(createIntroScene).mockReset().mockReturnValue(film);
    film.seek.mockReset();
    film.dispose.mockReset();
    frames = [];
    now = 1000;
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => frames.push(callback));
    vi.stubGlobal("cancelAnimationFrame", () => {
      frames = [];
    });
    prefersReducedMotion(false);
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("plays the machine's film and calls onDone once at the end", async () => {
    const onDone = vi.fn();
    await open(<HardwareIntro machineId="gameboy" onDone={onDone} />);
    expect(createIntroScene).toHaveBeenCalledExactlyOnceWith(expect.any(HTMLCanvasElement), "gameboy");

    nextFrame(16);
    nextFrame(100);
    nextFrame(100);
    expect(film.seek.mock.calls.map(([seconds]) => seconds)).toEqual([0, 0.1, 0.2]);
    expect(onDone).not.toHaveBeenCalled();

    nextFrame(100);
    expect(onDone).toHaveBeenCalledOnce();
    expect(frames).toHaveLength(0);

    fireEvent.click(screen.getByRole("button", { name: "Skip" }));
    expect(onDone).toHaveBeenCalledOnce();
  });

  it("pauses instead of jumping ahead when frames stop coming", async () => {
    const onDone = vi.fn();
    await open(<HardwareIntro machineId="nes" onDone={onDone} />);
    nextFrame(16);
    nextFrame(60_000);
    expect(film.seek).toHaveBeenLastCalledWith(0.1);
    expect(onDone).not.toHaveBeenCalled();
  });

  it("focuses Skip, which ends the film once", async () => {
    const onDone = vi.fn();
    await open(<HardwareIntro machineId="nes" onDone={onDone} />);
    const skip = screen.getByRole("button", { name: "Skip" });
    expect(document.activeElement).toBe(skip);

    fireEvent.click(skip);
    expect(onDone).toHaveBeenCalledOnce();
  });

  it("skips on a click anywhere", async () => {
    const onDone = vi.fn();
    await open(<HardwareIntro machineId="nes" onDone={onDone} />);
    fireEvent.click(screen.getByRole("dialog"));
    expect(onDone).toHaveBeenCalledOnce();
  });

  it.each(["Escape", "Enter", " "])("skips on the %j key and keeps it from the editor", async (key) => {
    const onDone = vi.fn();
    const editorShortcut = vi.fn();
    document.body.addEventListener("keydown", editorShortcut);
    await open(<HardwareIntro machineId="nes" onDone={onDone} />);

    fireEvent.keyDown(document.body, { key, repeat: true });
    expect(onDone).not.toHaveBeenCalled();

    fireEvent.keyDown(document.body, { key });
    fireEvent.keyDown(document.body, { key });
    expect(onDone).toHaveBeenCalledOnce();
    expect(editorShortcut).not.toHaveBeenCalled();
    document.body.removeEventListener("keydown", editorShortcut);
  });

  it("is done when the scene cannot start, for example without WebGL", async () => {
    vi.mocked(createIntroScene).mockImplementation(() => {
      throw new Error("Error creating WebGL context.");
    });
    const onDone = vi.fn();
    await open(<HardwareIntro machineId="nes" onDone={onDone} />);
    expect(onDone).toHaveBeenCalledOnce();
  });

  it("is done when the browser takes the WebGL context away", async () => {
    const onDone = vi.fn();
    const { container } = await open(<HardwareIntro machineId="nes" onDone={onDone} />);
    const canvas = container.querySelector("canvas");
    canvas?.dispatchEvent(new Event("webglcontextlost"));
    expect(onDone).toHaveBeenCalledOnce();
  });

  it("is done at once, without loading the scene, when the user prefers reduced motion", async () => {
    prefersReducedMotion(true);
    const onDone = vi.fn();
    render(
      <StrictMode>
        <HardwareIntro machineId="nes" onDone={onDone} />
      </StrictMode>,
    );
    expect(onDone).toHaveBeenCalledOnce();
    await vi.dynamicImportSettled();
    expect(createIntroScene).not.toHaveBeenCalled();
  });

  it("disposes the scene, stops its frames and gives focus back on unmount", async () => {
    const opener = document.body.appendChild(document.createElement("button"));
    opener.focus();
    const onDone = vi.fn();
    const { unmount } = await open(<HardwareIntro machineId="nes" onDone={onDone} />);
    unmount();
    expect(film.dispose).toHaveBeenCalledOnce();
    expect(frames).toHaveLength(0);
    expect(onDone).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(opener);
    opener.remove();
  });

  it("disposes a scene that is still compiling and never draws it", async () => {
    let finishCompiling = () => {};
    const ready = new Promise<void>((resolve) => {
      finishCompiling = resolve;
    });
    vi.mocked(createIntroScene).mockReturnValue({ ...film, ready });
    const { unmount } = await open();
    expect(frames).toHaveLength(0);

    unmount();
    expect(film.dispose).toHaveBeenCalledOnce();
    await act(async () => finishCompiling());
    expect(frames).toHaveLength(0);
    expect(film.seek).not.toHaveBeenCalled();
  });

  it("starts no scene when it is unmounted while the scene still loads", async () => {
    const { unmount } = render(<HardwareIntro machineId="nes" onDone={vi.fn()} />);
    unmount();
    await vi.dynamicImportSettled();
    expect(createIntroScene).not.toHaveBeenCalled();
  });
});
