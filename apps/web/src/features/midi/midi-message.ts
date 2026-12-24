/** What a MIDI message means to the studio. Channels are 1 to 16, as keyboards print them. */
export type MidiEvent =
  | { type: "noteOn"; channel: number; note: number; velocity: number }
  | { type: "noteOff"; channel: number; note: number }
  | { type: "sustain"; channel: number; on: boolean }
  | { type: "bend"; channel: number; semitones: number }
  | { type: "allOff"; channel: number }
  | { type: "start" }
  | { type: "stop" };

const bendRangeSemitones = 2;

export function parseMidiMessage(data: ArrayLike<number>): MidiEvent | null {
  const status = data[0] ?? 0;
  const first = data[1] ?? 0;
  const second = data[2] ?? 0;

  if (status === 0xfa || status === 0xfb) {
    return { type: "start" };
  }

  if (status === 0xfc) {
    return { type: "stop" };
  }

  const channel = (status & 0x0f) + 1;

  switch (status & 0xf0) {
    case 0x90:
      // Many keyboards send "note on" with no velocity instead of "note off".
      return second > 0
        ? { type: "noteOn", channel, note: first, velocity: second }
        : { type: "noteOff", channel, note: first };
    case 0x80:
      return { type: "noteOff", channel, note: first };
    case 0xe0:
      return { type: "bend", channel, semitones: ((((second << 7) | first) - 8192) / 8192) * bendRangeSemitones };
    case 0xb0:
      if (first === 64) {
        return { type: "sustain", channel, on: second >= 64 };
      }

      return first === 120 || first === 123 ? { type: "allOff", channel } : null;
    default:
      return null;
  }
}
