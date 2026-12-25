import { choice, host, knownBug, test, type Choice } from "@anomaly/tear/mbt";
import { createSong } from "@ochoit/engine";

import { loadReplacedSong, loadSavedSong, saveLinkedSong, saveSong } from "@/features/studio/saved-songs";

type Act = { op: "write"; title: string } | { op: "openLink"; title: string } | { op: "tweak" };

const song = (title: string) => ({ ...createSong("nes"), title });

const storage = host<{ titles: () => (string | undefined)[] }, Act, null, unknown>({
  open() {
    const items = new Map<string, string>();
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: {
        getItem: (key: string) => items.get(key) ?? null,
        setItem: (key: string, value: string) => void items.set(key, value),
      },
    });
    return { titles: () => [loadSavedSong("nes")?.title, loadReplacedSong("nes")?.title] };
  },
  act(_, action) {
    if (action.op === "write") {
      saveSong(song(action.title));
    } else if (action.op === "openLink") {
      saveLinkedSong(song(action.title));
    } else {
      const open = loadSavedSong("nes");

      if (open !== null) {
        saveSong({ ...open, bpm: open.bpm === 120 ? 121 : 120 });
      }
    }

    return null;
  },
  observe: ({ titles }) => titles().map((title) => title ?? null),
});

/** The song a visitor wrote is still there after links are opened over it. */
export default test<Act, { mine: string | null }, { storage: typeof storage }>({
  id: "saved-songs",
  maxSteps: 6,
  hosts: { storage },
  state: () => ({ mine: null }),
  choices: (): Choice<Act>[] => [
    choice<Act>({ op: "write", title: "mine" }),
    choice<Act>({ op: "openLink", title: "link 1" }),
    choice<Act>({ op: "openLink", title: "link 2" }),
    choice<Act>({ op: "tweak" }),
  ],
  act(w, action) {
    if (action.op === "write") {
      w.state.mine = action.title;
    }

    w.hosts.storage.send(action);
  },
  check(w) {
    const { mine } = w.state;

    if (mine !== null && !w.apps.storage.titles().includes(mine)) {
      knownBug("own-song-lost");
    }
  },
});
