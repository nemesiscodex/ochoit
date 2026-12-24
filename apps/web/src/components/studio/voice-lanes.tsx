import { getPitchRange, getSongUnits, UNITS_PER_STEP, type Note, type VoiceSpec } from "@ochoit/engine";
import { Toggle } from "@ochoit/ui/components/toggle";
import { cn } from "@ochoit/ui/lib/utils";
import { memo } from "react";

import { Playhead } from "@/components/studio/playhead";
import { Scope } from "@/components/studio/scope";
import { getVoiceStyle, useStudio, useStudioState, useTrack } from "@/features/studio/studio-context";

export function VoiceLanes() {
  const studio = useStudio();
  const steps = useStudioState((state) => state.song.steps);
  const stepsPerBeat = useStudioState((state) => state.song.stepsPerBeat);
  const stepsPerBar = stepsPerBeat * 4;
  const bars = Array.from({ length: Math.ceil(steps / stepsPerBar) }, (_, bar) => bar);

  return (
    <section aria-label="Voices" className="relative">
      <div className="flex h-6 items-stretch border-b border-screen-line-strong text-screen-muted">
        <div className="w-(--lane-head) shrink-0" />
        <div className="relative min-w-0 flex-1" aria-hidden>
          {bars.map((bar) => (
            <span
              key={bar}
              className="absolute inset-y-0 flex items-center border-l border-screen-line-strong pl-1.5 font-label text-[10px]"
              style={{ left: `${((bar * stepsPerBar) / steps) * 100}%` }}
            >
              {bar + 1}
            </span>
          ))}
        </div>
      </div>
      {studio.spec.voices.map((voice, index) => (
        <VoiceLane key={voice.id} voice={voice} index={index} />
      ))}
      <div className="pointer-events-none absolute inset-y-0 right-0 left-(--lane-head)">
        <Playhead />
      </div>
    </section>
  );
}

function VoiceLane({ voice, index }: { voice: VoiceSpec; index: number }) {
  const studio = useStudio();
  const track = useTrack(voice.id);
  const isSelected = useStudioState((state) => state.voiceId === voice.id);
  const units = useStudioState((state) => getSongUnits(state.song));
  const isSilent = useStudioState(
    (state) => track.muted || (!track.solo && Object.values(state.song.voices).some((other) => other.solo)),
  );

  return (
    <div
      className={cn(
        "flex h-9 items-stretch border-b border-screen-line lg:h-10",
        isSelected ? "bg-screen-lit" : "hover:bg-screen-row",
      )}
      style={getVoiceStyle(studio.spec, voice.id)}
    >
      <div className="flex w-(--lane-head) shrink-0 items-center gap-1 pr-1.5">
        <button
          type="button"
          aria-pressed={isSelected}
          aria-label={voice.name}
          title={voice.about}
          className="flex h-full min-w-0 flex-1 cursor-pointer items-center gap-2 text-left outline-offset-[-2px]"
          onClick={() => studio.selectVoice(voice.id)}
        >
          <span className={cn("h-full w-1.5 shrink-0", isSelected ? "bg-(--voice)" : "bg-transparent")} />
          <span
            className={cn(
              "truncate font-display text-[16px] leading-none text-(--voice) lg:w-[4.4rem]",
              isSelected && "font-semibold",
              isSilent && "opacity-60",
            )}
          >
            <span className="max-lg:hidden">{voice.name}</span>
            <span aria-hidden className="font-label text-[13px] font-normal lg:hidden">
              {voice.short}
            </span>
          </span>
          <Scope voiceIndex={index} className="hidden h-7 min-w-0 flex-1 text-(--voice) lg:block" />
        </button>
        <LaneToggle label="M" name={`Mute ${voice.name}`} pressed={track.muted} onToggle={() => studio.toggleTrack(voice.id, "muted")} />
        <LaneToggle label="S" name={`Solo ${voice.name}`} pressed={track.solo} onToggle={() => studio.toggleTrack(voice.id, "solo")} />
      </div>
      <button
        type="button"
        tabIndex={-1}
        aria-hidden
        className={cn("relative min-w-0 flex-1 cursor-pointer border-l border-screen-line-strong", isSilent && "opacity-35")}
        onClick={() => studio.selectVoice(voice.id)}
      >
        <LaneNotes notes={track.notes} voice={voice} units={units} />
      </button>
    </div>
  );
}

function LaneToggle({ label, name, pressed, onToggle }: { label: string; name: string; pressed: boolean; onToggle: () => void }) {
  return (
    <Toggle
      variant="screen"
      size="icon-xs"
      aria-label={name}
      pressed={pressed}
      onPressedChange={onToggle}
      className="size-6 rounded-[3px] font-label text-[11px] pointer-coarse:h-9 pointer-coarse:min-h-0 pointer-coarse:w-9 pointer-coarse:min-w-0"
    >
      {label}
    </Toggle>
  );
}

const LaneNotes = memo(function LaneNotes({ notes, voice, units }: { notes: readonly Note[]; voice: VoiceSpec; units: number }) {
  const range = getPitchRange(voice);
  const pitches = notes.map((note) => note.pitch);
  // A melody uses a few notes of a wide range, so fit the lane to what is there, but never blow up a flat line.
  const low = Math.min(...pitches, range.high);
  const high = Math.max(...pitches, range.low);
  const middle = (low + high) / 2;
  const span = Math.max(high - low + 1, 10);

  return notes.map((note) => (
    <span
      key={note.at}
      className="absolute rounded-[1px] bg-(--voice)"
      style={{
        left: `${(note.at / units) * 100}%`,
        width: `max(2px, calc(${(note.length / units) * 100}% - ${note.length < UNITS_PER_STEP ? 0 : 1}px))`,
        height: `max(3px, ${76 / span}%)`,
        top: `${12 + ((middle - note.pitch + (span - 1) / 2) / span) * 76}%`,
      }}
    />
  ));
});
