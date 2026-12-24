import { getNoteName, getPitchForMidiNote, isBlackKey, type VoiceSpec } from "@ochoit/engine";
import { Button } from "@ochoit/ui/components/button";
import { cn } from "@ochoit/ui/lib/utils";
import { Minus, Plus } from "lucide-react";
import { useEffect, useRef, useState, type PointerEvent } from "react";

import { getKeyboardNote, letterKeys } from "@/features/studio/shortcuts";
import { getVoiceStyle, useSelectedVoice, useStudio, useStudioState } from "@/features/studio/studio-context";

const widePhoneKey = 38;
const wideDesktopKey = 46;

/** Plays the selected voice with a finger, a mouse or the letter keys, and shows what a MIDI keyboard is playing. */
export function PlayKeys() {
  const studio = useStudio();
  const voice = useSelectedVoice();
  const held = useStudioState((state) => state.held);
  const octave = useStudioState((state) => state.octave);
  const press = usePointerKeys(voice);

  return (
    <section
      aria-label={`Play ${voice.name}`}
      className="flex items-stretch gap-2 px-2 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] sm:gap-3 sm:px-4"
      style={getVoiceStyle(studio.spec, voice.id)}
    >
      <div className="flex shrink-0 flex-col items-center justify-center gap-1 max-sm:justify-stretch">
        <span className="font-label text-[10px] text-ink-muted max-sm:hidden">Octave</span>
        <div className="flex items-center gap-1 max-sm:flex-col-reverse">
          <Button size="icon-sm" aria-label="Octave down" disabled={octave <= 1} onClick={() => studio.setOctave(octave - 1)}>
            <Minus />
          </Button>
          <span className="w-5 text-center font-mono text-[15px] font-semibold max-sm:sr-only">{octave}</span>
          <Button size="icon-sm" aria-label="Octave up" disabled={octave >= 7} onClick={() => studio.setOctave(octave + 1)}>
            <Plus />
          </Button>
        </div>
      </div>
      {voice.keys.kind === "notes" ? <Piano voice={voice} held={held} press={press} /> : <Pads voice={voice} held={held} press={press} />}
    </section>
  );
}

type Press = ReturnType<typeof usePointerKeys>;

function usePointerKeys(voice: VoiceSpec) {
  const studio = useStudio();

  return (pitch: number | null) => {
    if (pitch === null) {
      return {};
    }

    const release = (event: PointerEvent) => studio.releaseKey(`pointer-${event.pointerId}`, event.timeStamp);

    return {
      onPointerDown: (event: PointerEvent) => {
        // Without this a finger stays bound to the first key and cannot slide to the next.
        if (event.currentTarget.hasPointerCapture(event.pointerId)) {
          event.currentTarget.releasePointerCapture(event.pointerId);
        }

        void studio.startAudio();
        studio.pressKey(`pointer-${event.pointerId}`, voice.id, pitch, null, event.timeStamp);
      },
      onPointerEnter: (event: PointerEvent) => {
        if (event.buttons === 1) {
          studio.pressKey(`pointer-${event.pointerId}`, voice.id, pitch, null, event.timeStamp);
        }
      },
      onPointerUp: release,
      onPointerLeave: release,
      onPointerCancel: release,
    };
  };
}

function Piano({ voice, held, press }: { voice: VoiceSpec; held: readonly number[]; press: Press }) {
  const studio = useStudio();
  const containerRef = useRef<HTMLDivElement>(null);
  const [whiteCount, setWhiteCount] = useState(15);
  // Re-reads the octave from state through the parent's render.
  const first = getKeyboardNote(studio, 0);

  useEffect(() => {
    const container = containerRef.current;

    if (container === null) {
      return;
    }

    const observer = new ResizeObserver(([entry]) => {
      const width = entry!.contentRect.width;
      const keyWidth = width < 600 ? widePhoneKey : wideDesktopKey;
      setWhiteCount(Math.min(29, Math.max(8, Math.floor(width / keyWidth))));
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  const whites: number[] = [];

  for (let note = first; whites.length < whiteCount; note += 1) {
    if (!isBlackKey(note)) {
      whites.push(note);
    }
  }

  return (
    <div ref={containerRef} className="relative flex h-[5.9rem] min-w-0 flex-1 touch-none gap-px overflow-hidden rounded-[6px] bg-black/70 p-px lg:h-24">
      {whites.map((note, index) => {
        const black = note + 1;
        return (
          <div key={note} className="relative min-w-0 flex-1">
            <PianoKey voice={voice} note={note} first={first} held={held} press={press} />
            {isBlackKey(black) && index < whites.length - 1 ? (
              <div className="absolute top-0 left-full z-10 h-[58%] w-[62%] -translate-x-1/2">
                <PianoKey voice={voice} note={black} first={first} held={held} press={press} isBlack />
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

function PianoKey({
  voice,
  note,
  first,
  held,
  press,
  isBlack = false,
}: {
  voice: VoiceSpec;
  note: number;
  first: number;
  held: readonly number[];
  press: Press;
  isBlack?: boolean;
}) {
  const pitch = getPitchForMidiNote(voice, note);
  const isHeld = pitch !== null && held.includes(pitch);
  const letter = letterKeys[note - first]?.label;

  return (
    <button
      type="button"
      tabIndex={-1}
      disabled={pitch === null}
      aria-label={getNoteName(note)}
      className={cn(
        "flex size-full cursor-pointer touch-none flex-col items-center justify-end rounded-b-[4px] pb-1 text-[10px] leading-tight disabled:cursor-not-allowed",
        isBlack ? "bg-[#1b1a20] text-[#cfccd6] shadow-[inset_0_-4px_0_#38353f]" : "bg-[#f6f3ec] text-[#5a5661] shadow-[inset_0_-5px_0_#d3cec3]",
        pitch === null && (isBlack ? "bg-[#55525c] text-transparent" : "bg-[#b9b4aa] text-transparent"),
        isHeld && "bg-(--voice) text-voice-ink shadow-none",
      )}
      {...press(pitch)}
    >
      {letter === undefined ? null : <span className="font-label pointer-coarse:hidden">{letter}</span>}
      {!isBlack && note % 12 === 0 ? <span className="font-mono font-semibold">{getNoteName(note)}</span> : null}
    </button>
  );
}

function Pads({ voice, held, press }: { voice: VoiceSpec; held: readonly number[]; press: Press }) {
  const studio = useStudio();

  if (voice.keys.kind !== "rows") {
    return null;
  }

  const letterByPitch = new Map(
    letterKeys.map((key, semitone) => [getPitchForMidiNote(voice, getKeyboardNote(studio, semitone)), key.label] as const),
  );

  return (
    <div className="grid min-w-0 flex-1 touch-none grid-cols-8 gap-1 lg:grid-cols-16">
      {voice.keys.rows.map((row, pitch) => (
        <button
          key={row.label}
          type="button"
          tabIndex={-1}
          aria-label={`${row.label}, ${row.detail}`}
          className={cn(
            "flex min-h-9 cursor-pointer touch-none flex-col items-center justify-center rounded-control border border-line-strong bg-surface-2 text-[10px] leading-tight text-ink-muted shadow-raised",
            voice.keys.kind === "rows" && voice.keys.rows.length <= 16 && "lg:min-h-16",
            held.includes(pitch) && "border-ink bg-(--voice) text-voice-ink shadow-pressed",
          )}
          {...press(pitch)}
        >
          <span className="font-label text-[11px] pointer-coarse:hidden">{letterByPitch.get(pitch) ?? " "}</span>
          <span className="font-mono max-sm:hidden">{row.detail}</span>
          <span className="font-mono text-[12px] sm:hidden">{row.label}</span>
        </button>
      ))}
    </div>
  );
}
