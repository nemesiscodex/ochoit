import { getMachine, getNoteName, type ControlSpec, type VoiceSpec } from "@ochoit/engine";
import { Button } from "@ochoit/ui/components/button";
import { SegmentedControl, SegmentedControlItem } from "@ochoit/ui/components/segmented-control";
import { Slider } from "@ochoit/ui/components/slider";
import { cn } from "@ochoit/ui/lib/utils";
import { CopyPlus, Trash2 } from "lucide-react";
import { useId } from "react";

import { SampleBank } from "@/components/studio/sample-bank";
import { WaveBank } from "@/components/studio/wave-bank";
import { getVoiceStyle, useSelectedVoice, useStudio, useStudioState, useTrack } from "@/features/studio/studio-context";

/** Every control the selected voice has, drawn from the machine's own description. */
export function SoundPanel({ className }: { className?: string }) {
  const studio = useStudio();
  const voice = useSelectedVoice();
  const selection = useStudioState((state) => state.selection);
  const notes = useTrack(voice.id).notes;
  const nextSound = useStudioState((state) => state.sounds[voice.id]!);
  const selected = notes.filter((note) => selection.includes(note.at));
  const params = selected[0]?.params ?? nextSound;

  return (
    <section aria-label={`${voice.name} sound`} className={cn("flex flex-col", className)} style={getVoiceStyle(studio.spec, voice.id)}>
      <header className="flex min-h-10 items-center justify-between gap-1 border-b border-screen-line-strong pr-1 pl-3">
        <h2 className="flex min-w-0 items-baseline gap-2">
          <span className="truncate font-display text-[17px] leading-none font-semibold text-(--voice)">{voice.name}</span>
          <span className="shrink-0 text-[12px] text-screen-muted">
            {selected.length === 0 ? "next notes" : selected.length === 1 ? "this note" : `${selected.length} notes`}
          </span>
        </h2>
        {selected.length === 0 ? null : (
          <div className="flex">
            <Button variant="ghost" size="icon-sm" aria-label="Repeat selected notes" onClick={() => studio.repeatSelected()}>
              <CopyPlus />
            </Button>
            <Button variant="ghost" size="icon-sm" aria-label="Delete selected notes" onClick={() => studio.deleteSelected()}>
              <Trash2 />
            </Button>
          </div>
        )}
      </header>
      <div className="flex flex-col gap-2.5 p-3 [scrollbar-width:thin] sm:max-lg:grid sm:max-lg:grid-cols-2 sm:max-lg:gap-x-6 lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:overscroll-contain">
        {selected.length === 1 ? <TuningReadout voice={voice} pitch={selected[0]!.pitch} /> : null}
        {voice.controls.map((control) => (
          <Control
            key={`${voice.id}-${control.id}`}
            control={control}
            value={params[control.id] ?? control.initial}
            onChange={(value) => studio.setSound(control.id, value)}
          />
        ))}
      </div>
    </section>
  );
}

function Control({ control, value, onChange }: { control: ControlSpec; value: number; onChange: (value: number) => void }) {
  const labelId = useId();
  const { samples } = getMachine(useStudio().machineId);

  if (control.kind === "slot") {
    return control.bank === "samples" && samples !== undefined ? (
      <SampleBank controlId={control.id} codec={samples} slot={value} onSelect={onChange} />
    ) : (
      <WaveBank slot={value} onSelect={onChange} />
    );
  }

  if (control.kind === "level") {
    return (
      <div title={control.help}>
        <div className="flex items-baseline justify-between text-[12px] text-screen-muted">
          <span>{control.label}</span>
          <span className="font-mono font-semibold text-screen-ink">
            {value === 0 && control.zeroLabel !== undefined
              ? control.zeroLabel
              : control.min < 0 && value > 0
                ? `+${value}`
                : value}
          </span>
        </div>
        <Slider
          look="glow"
          accent="var(--voice)"
          label={control.label}
          min={control.min}
          max={control.max}
          step={1}
          value={value}
          onValueChange={onChange}
          className="[&_[data-slot=slider-control]]:h-5"
        />
      </div>
    );
  }

  return (
    <div title={control.help}>
      <div id={labelId} className="mb-1 text-[12px] text-screen-muted">
        {control.label}
      </div>
      <SegmentedControl
        aria-labelledby={labelId}
        value={String(value)}
        onValueChange={(next) => onChange(Number(next))}
        className={cn("flex w-full", control.kind === "duty" ? "h-10" : "h-8", "pointer-coarse:h-11")}
      >
        {control.options.map((option) => (
          <SegmentedControlItem key={option.value} value={String(option.value)} aria-label={option.label} className="min-w-0 flex-1 px-0 text-[11px]">
            {control.kind === "duty" ? <DutyGlyph pattern={control.options.find((duty) => duty.value === option.value)!.pattern} /> : option.label}
          </SegmentedControlItem>
        ))}
      </SegmentedControl>
    </div>
  );
}

function DutyGlyph({ pattern }: { pattern: readonly (0 | 1)[] }) {
  const path = pattern.map((level, step) => `${step === 0 ? "M0" : ""}V${level === 1 ? 2 : 14}H${(step + 1) * 4}`).join("");

  return (
    <svg viewBox="-1 0 34 16" aria-hidden className="h-4 w-9">
      <path d={path.replace("M0", `M0 ${pattern[0] === 1 ? 2 : 14}`)} fill="none" stroke="currentColor" strokeWidth={2} />
    </svg>
  );
}

/** What the chip really plays for this note. Its timer moves in whole steps, so high notes miss a little. */
function TuningReadout({ voice, pitch }: { voice: VoiceSpec; pitch: number }) {
  const studio = useStudio();
  const tuning = getMachine(studio.machineId).tuning(voice.id, pitch);

  if (voice.keys.kind === "rows") {
    return <p className="font-mono text-[11px] text-screen-muted">{voice.keys.rows[pitch]!.detail}</p>;
  }

  if (tuning === null) {
    return null;
  }

  const cents = Math.round(tuning.cents);

  return (
    <p
      className="flex flex-wrap items-baseline gap-x-2 font-mono text-[11px] text-screen-muted"
      title={`The chip's pitch register holds ${tuning.register}.`}
    >
      <span className="font-display text-[20px] leading-none text-screen-ink">{getNoteName(pitch)}</span>
      <span>{tuning.hz.toFixed(1)} Hz</span>
      <span>{cents === 0 ? "in tune" : `${cents > 0 ? "+" : ""}${cents} cents`}</span>
    </p>
  );
}
