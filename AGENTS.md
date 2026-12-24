# Agent notes

This project uses pnpm. Assume the app is already running, do not try to run it again.

The use of "as any" is forbidden, we want to make good use of typescript and the type system.

Always add tests after developing a feature.

Always run the tests and type checks after doing a change.

## Shape of the project

- `packages/engine` is the sound: chips, drivers, the player, the song model, share links and the audio thread. It has no React and no DOM outside `src/web`.
- `apps/web` is the app: the hardware picker (`/`), the studio (`/play/<machine>`) and the 3D intro.
- `packages/ochoit-lib` is published on npm. The app uses it only to read songs from the first version. Do not break its API.
- Nothing outside a machine's own folders may name a machine. Read `docs/adding-a-machine.md` before touching a chip or adding one.
- Be faithful to the hardware. If the chip could not do it, the editor does not offer it.
- `src/features/studio/studio.ts` owns the open song, undo, transport, live keys and recording. Components only read its state and call its methods.
- Live sound and WAV export run the same `Player`. Never write a second renderer.

## UI

The web UI is built on [UI SDK](https://ui-sdk.dev) (`@ui-sdk/react`).

- Before using ui-sdk, follow the `ui-sdk` skill in `.agents/skills/ui-sdk`, and read `node_modules/@ui-sdk/react/docs/llms.txt`.
- Styled wrappers live in `packages/ui/src/components` and are imported as `@ochoit/ui/components/<name>`. Use them before reaching for a raw ui-sdk part.
- Each machine has a **case** (the plastic: band, transport, piano, dialogs) and a **screen** (voices, notes, sound panel). `data-machine` on `<html>` picks the colours in `packages/ui/src/styles/globals.css`. The `screen` class re-points the surface and ink tokens at the screen, so kit components inside it need no extra classes.
- Use token utilities (`bg-surface-1`, `text-ink-muted`, `text-screen-ink`, `bg-(--voice)`), never raw colours. The piano keys are the exception.
- On the screen, buttons and toggles use the `screen` variant. On the band, `band`.
- Fonts: `font-display` (Pixelify Sans) for names and titles, `font-label` (Silkscreen) for tiny printed labels and the wordmark, `font-mono` (JetBrains Mono) for notes and numbers, the default sans for sentences and buttons.
- `--voice` means "this voice" and nothing else. Green (`go`) is Play and "connected". Red (`signal`) is record or a destructive action.
- On a desktop the voice lanes and the notes share one time axis. Keep `--lane-head` and `--roll-keys` in step.
- Anything that follows the sound (playhead, scopes, registers) draws in `useFrame` and never re-renders React.
- Check contrast on the real colours: text 4.5:1, control edges and focus 3:1.
- Tests stub the browser top-layer APIs in `apps/web/src/test-setup.ts`. Popups, sound and MIDI still need a check in a real browser.

## UI quality skills

Emil Kowalski's skills (MIT, `emilkowalski/skills`) live in `.agents/skills`:

- `emil-design-eng`: design-engineering judgment for components and motion.
- `break-ui`: stress-test a screen with realistic worst-case data. For Ochoit, that means 64-step and 128-step songs, long song and clip names, four full clips and extreme tempos, not only the 16-step demo.
- `mobile-native`: phone polish.
- `learn-taste`: turn the user's design corrections into rules.

## Taste rules from the project owner

- **Ochoit must look like an 8-bit toy.** It is a playful chiptune music toy, so the UI needs retro character and must never read as a plain productivity app. Why: the owner called a clean, neutral rebuild "too boring for the site theme/goal/purpose".
- **Judge layout on a real song.** Check every layout change with the 64-step Mario example loaded on the NES, and at 390px wide, side by side with the previous version, before shipping. A 16-step demo hides the problems. Why: a version that looked fine on a 16-step demo was "worse than initially" on real songs.
- **Play leads the band.** When stopped, Play is the most prominent control in the top band (green, the `go` token), and Examples sits right next to it. Why (inferred, owner approved the fix): the original's green Play and visible Examples button are what made the app inviting.
