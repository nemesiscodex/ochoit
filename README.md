<p align="center">
  <img src="docs/assets/ochoit-logo.png" alt="Ochoit logo" width="160" />
</p>

# Ochoit

Ochoit is a simulator of 8-bit game sound hardware that you can play like an instrument. Pick a machine, play its real
sound chip from your computer keys or a MIDI keyboard, record loops, and share the song as a link.

![The Game Boy studio](docs/assets/studio-gameboy.png)

[Run it locally](docs/running-locally.md) · [Add a machine](docs/adding-a-machine.md) · https://ochoit.nemesiscodex.org

## Machines

| Machine | Chip | Voices |
| --- | --- | --- |
| NES (1985) | 2A03 | Two pulses, triangle, noise, 1-bit samples |
| Game Boy (1989) | DMG-CPU | Two pulses, a wave you draw, noise, in stereo |

Each chip is emulated through its registers, so you get its limits too. The NES triangle has no volume. High notes drift
out of tune, because the chip's pitch steps are coarse up there. A loud NES sample makes the triangle quieter. The row of
numbers under the notes shows the registers changing as you play.

## What you can do

- Play live from a MIDI keyboard, with velocity, pitch wheel, sustain pedal and drum pads on channel 10.
- Record over a running loop, one voice at a time, and undo a take.
- Draw notes with the mouse, a finger or the keyboard.
- Record a sound with the microphone and hear it crushed to 1-bit samples on the NES.
- Draw your own waves on the Game Boy.
- Export a WAV, save a file, or copy a link that holds the whole song.

Songs and links from the first version of Ochoit still open, as NES songs.

## Keys

| Key | Does |
| --- | --- |
| `A` to `P` | Play notes |
| `Z` `X` | Octave down, up |
| `1` to `5` | Pick a voice |
| `Space` | Play or stop |
| `R` | Record |
| Arrows, `Enter` | Move over the notes, add or remove one |
| `Alt` + arrows | Move the selected notes |
| `Shift` + left, right | Change their length |
| `⌘Z` `⌘A` `⌘D` | Undo, select all, repeat |

Web MIDI works in Chrome, Edge and Firefox. Safari does not have it.

## Why I built it

I got inspired by [8bitcn](https://www.8bitcn.com) and [soundcn](https://www.soundcn.xyz) and started wondering how 8-bit
music was actually made and [how the old console sound hardware worked](https://www.youtube.com/watch?v=q_3d1x2VPxk).

![NES audio setup](docs/assets/old-school-sample.png)

The sample channel was especially fun to explore. Part of that came from Charlie Puth building musical ideas out of
everyday sounds, like the spoon-and-mug bit on [The Tonight Show](https://www.youtube.com/watch?v=6gTmyhRM6k0). So yes,
you can do that here too.

## ochoit-lib

[`ochoit-lib`](packages/ochoit-lib/README.md) on npm plays songs written in the first version's text format. This app now
uses it only to read those old songs. Songs saved by this version have a new format that `ochoit-lib` does not read yet.

## Disclaimer

This is a fun project I build for myself. It is not affiliated with Nintendo.
