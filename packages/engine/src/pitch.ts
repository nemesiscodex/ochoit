const noteNames = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"] as const;
const flatToSharp: Record<string, string> = { Db: "C#", Eb: "D#", Gb: "F#", Ab: "G#", Bb: "A#", Cb: "B", Fb: "E" };

export function midiToHz(midiNote: number) {
  return 440 * 2 ** ((midiNote - 69) / 12);
}

export function centsBetween(hz: number, targetHz: number) {
  return 1200 * Math.log2(hz / targetHz);
}

export function isBlackKey(midiNote: number) {
  return noteNames[midiNote % 12]!.length === 2;
}

/** 60 is C4. */
export function getNoteName(midiNote: number) {
  return `${noteNames[midiNote % 12]}${Math.floor(midiNote / 12) - 1}`;
}

export function parseNoteName(name: string): number {
  const match = /^([A-G](?:#|b)?)(-?\d)$/.exec(name);

  if (match === null) {
    throw new Error(`Expected a note like C4 or F#3, got "${name}".`);
  }

  const letter = match[1]!;
  const octave = Number(match[2]) - (letter === "Cb" ? 1 : 0);
  const index = noteNames.findIndex((candidate) => candidate === (flatToSharp[letter] ?? letter));

  if (index === -1) {
    throw new Error(`Expected a note like C4 or F#3, got "${name}".`);
  }

  return (octave + 1) * 12 + index;
}

export function formatRate(hz: number) {
  return hz >= 1000 ? `${(hz / 1000).toFixed(hz >= 10_000 ? 0 : 1)} kHz` : `${Math.round(hz)} Hz`;
}
