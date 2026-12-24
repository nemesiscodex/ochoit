import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let stored: Map<string, string>;

async function loadPage() {
  vi.resetModules();
  return import("./intro-seen");
}

describe("intro-seen", () => {
  beforeEach(() => {
    stored = new Map();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => stored.set(key, value),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("remembers each machine on its own across page loads", async () => {
    const page = await loadPage();
    expect(page.hasSeenIntro("nes")).toBe(false);
    page.markIntroSeen("nes");

    const nextPage = await loadPage();
    expect(nextPage.hasSeenIntro("nes")).toBe(true);
    expect(nextPage.hasSeenIntro("gameboy")).toBe(false);

    nextPage.markIntroSeen("gameboy");
    expect(stored.get("ochoit.intro.seen")).toBe('["nes","gameboy"]');
  });

  it("replaces a stored value it cannot read", async () => {
    stored.set("ochoit.intro.seen", "{oops");
    const page = await loadPage();
    expect(page.hasSeenIntro("nes")).toBe(false);

    page.markIntroSeen("nes");
    expect((await loadPage()).hasSeenIntro("nes")).toBe(true);
  });

  it("remembers for this page load only when storage is blocked", async () => {
    const block = () => {
      throw new DOMException("Blocked", "SecurityError");
    };
    vi.stubGlobal("localStorage", { getItem: block, setItem: block });

    const page = await loadPage();
    expect(page.hasSeenIntro("nes")).toBe(false);
    page.markIntroSeen("nes");
    expect(page.hasSeenIntro("nes")).toBe(true);
    expect((await loadPage()).hasSeenIntro("nes")).toBe(false);
  });
});
