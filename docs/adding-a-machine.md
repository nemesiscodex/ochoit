# Adding a machine

A machine is one piece of sound hardware: its chip, the small sound driver a game would have shipped, its look and its
3D model. The editor, the recorder, MIDI, share links and WAV export never name a machine, so none of them change.

```
packages/engine
  src/machine.ts            the contract: MachineSpec (data) and MachineCore (the running chip)
  src/machines/nes          a chip, its driver and its spec
  src/machines/gameboy      the same for the Game Boy
  src/player.ts             plays a song on any core, live and to a file
apps/web
  src/features/machines     starter song, examples and picker image per machine
  src/features/intro        the 3D intro, with one model per machine
packages/ui
  src/styles/globals.css    one block of colours per machine
```

## Steps

1. **Write the chip** in `packages/engine/src/machines/<id>/`. Drive it only through its real registers, and send its
   output through `BlipBuffer` so it does not alias. Look facts up on NESdev, Pan Docs or the chip's own manual.
2. **Describe it** with a `MachineSpec`: voices, the notes or rows each can play, and the controls each really has. The
   sound panel, the note range, the drum pads and song checking all come from this. If the chip has no volume on a
   voice, leave the control out.
3. **Write the driver** as a `MachineCore`. `noteOn` writes registers at once, and `tick` runs once per video frame.
   Chords, vibrato and slides come ready-made from `src/driver.ts`.
4. **List it** in `src/machines/index.ts`. TypeScript now fails until the two steps below are done.
5. **Give it a starter song and an image** in `apps/web/src/features/machines/presentation.ts`.
6. **Model it** in `apps/web/src/features/intro/consoles/`.
7. **Colour it** with a `[data-machine="<id>"]` block in `globals.css`, one `--voice-n` per voice.

A machine whose memory holds something other than samples or drawn waves needs a new bank: a `BankId`, its shape in
`Banks`, its check in `parse-song.ts`, its saved form in `song-text.ts` and an editor in the sound panel. A machine with
samples also brings a `SampleCodec`.

## Tests

`packages/engine/test/song.test.ts`, `song-text.test.ts` and `player.test.ts` already run on every listed machine or need
its id added. Write a test file for the chip that renders sound and measures it: pitch, fades, and whatever makes the
chip itself. `test/gameboy.test.ts` is a good model.

## Rules that keep it faithful

- One voice plays one note at a time.
- A value the chip cannot hold is not offered.
- Notes and effects move once per video frame. A key you press live sounds at once.
- Controls are whole numbers, named as the register they set. Songs save them by name, so a control can be added later
  but never renamed.
