import { BPM_RANGE, MAX_STEPS, snapOptions, UNITS_PER_STEP, type SnapId } from "@ochoit/engine";
import { Button } from "@ochoit/ui/components/button";
import { NumberField } from "@ochoit/ui/components/number-field";
import { SegmentedControl, SegmentedControlItem } from "@ochoit/ui/components/segmented-control";
import { Slider } from "@ochoit/ui/components/slider";
import { Toggle } from "@ochoit/ui/components/toggle";
import { Tooltip, TooltipContent, TooltipShortcut, TooltipTrigger } from "@ochoit/ui/components/tooltip";
import { cn } from "@ochoit/ui/lib/utils";
import { Circle, Library, Minus, Play, Plus, Redo2, Speaker, Square, Timer, Undo2, Volume2 } from "lucide-react";
import { useRef, type ReactElement, type ReactNode } from "react";

import { useFrame, useStudio, useStudioState } from "@/features/studio/studio-context";

export function Transport({ onOpenExamples }: { onOpenExamples: () => void }) {
  const studio = useStudio();
  const transport = useStudioState((state) => state.transport);
  const metronome = useStudioState((state) => state.metronome);
  const volume = useStudioState((state) => state.volume);
  const bpm = useStudioState((state) => state.song.bpm);
  const speaker = useStudioState((state) => state.song.speaker);
  const snap = useStudioState((state) => state.snap);
  const canUndo = useStudioState((state) => state.canUndo);
  const canRedo = useStudioState((state) => state.canRedo);
  const isStopped = transport === "stopped";
  const isRecording = transport === "recording";

  return (
    <section aria-label="Transport" className="flex flex-wrap items-center gap-x-3 gap-y-2 px-2 2xl:gap-x-4 py-2 sm:px-4 sm:py-2.5">
      <div className="flex items-center gap-2">
        <Hint label={isStopped ? "Play" : "Stop"} shortcut="Space">
          <Button
            variant={isStopped ? "go" : "default"}
            size="lg"
            className="w-[6.4rem] text-[16px]"
            onClick={() => studio.togglePlay()}
          >
            {isStopped ? <Play fill="currentColor" /> : <Square fill="currentColor" />}
            {isStopped ? "Play" : "Stop"}
          </Button>
        </Hint>
        <Hint label={isStopped ? "Counts in four beats, then records over the loop" : "Record over the loop"} shortcut="R">
          <Button
            variant={isRecording ? "primary" : "default"}
            size="lg"
            aria-pressed={isRecording}
            onClick={() => void studio.toggleRecord()}
          >
            <Circle fill="currentColor" className={cn(isRecording ? "motion-safe:animate-pulse" : "text-signal")} />
            <span className={cn(!isRecording && "max-sm:sr-only")}>{isRecording ? "Recording" : "Record"}</span>
          </Button>
        </Hint>
        <Button size="lg" onClick={onOpenExamples}>
          <Library />
          <span className="max-[25rem]:sr-only">Examples</span>
        </Button>
      </div>

      <PositionReadout />

      <Group label="Tempo">
        <NumberField label="Tempo" value={bpm} min={BPM_RANGE.min} max={BPM_RANGE.max} onValueChange={(value) => studio.setSong({ bpm: value }, "bpm")} />
      </Group>

      <LoopLength />

      <Group label="Snap">
        <SegmentedControl
          aria-label="Snap notes to"
          value={snap}
          onValueChange={(value) => studio.setSnap(value as SnapId)}
          className="h-8 pointer-coarse:h-11"
        >
          {snapOptions.map((option) => (
            <SegmentedControlItem key={option.id} value={option.id} className="max-sm:px-1.5">
              {option.label}
            </SegmentedControlItem>
          ))}
        </SegmentedControl>
      </Group>

      <div className="flex items-center gap-1 sm:gap-1.5">
        <Hint label="Click on every beat">
          <Toggle size="sm" pressed={metronome} onPressedChange={(on) => studio.setMetronome(on)}>
            <Timer /> <span className="max-sm:sr-only">Click</span>
          </Toggle>
        </Hint>
        <Hint label={`Hear it through the ${studio.spec.speaker.label}`}>
          <Toggle size="sm" pressed={speaker} onPressedChange={(on) => studio.setSong({ speaker: on })}>
            <Speaker /> <span className="max-sm:sr-only">Speaker</span>
          </Toggle>
        </Hint>
      </div>

      <div className="flex items-center gap-3 max-sm:contents xl:ml-auto">
        <label className="flex w-28 items-center gap-2 max-sm:hidden 2xl:w-32">
          <Volume2 aria-hidden className="size-4 shrink-0 text-ink-muted" />
          <Slider label="Volume" min={0} max={1} step={0.01} value={volume} onValueChange={(value) => studio.setVolume(value)} />
        </label>
        <div className="flex sm:gap-1">
          <Hint label="Undo" shortcut="⌘Z">
            <Button variant="ghost" size="icon" aria-label="Undo" disabled={!canUndo} onClick={() => studio.undo()}>
              <Undo2 />
            </Button>
          </Hint>
          <Hint label="Redo" shortcut="⇧⌘Z">
            <Button variant="ghost" size="icon" aria-label="Redo" disabled={!canRedo} onClick={() => studio.redo()}>
              <Redo2 />
            </Button>
          </Hint>
        </div>
      </div>
    </section>
  );
}

function LoopLength() {
  const studio = useStudio();
  const steps = useStudioState((state) => state.song.steps);
  const stepsPerBeat = useStudioState((state) => state.song.stepsPerBeat);
  const stepsPerBar = stepsPerBeat * 4;
  const bars = steps / stepsPerBar;

  return (
    <Group label="Loop">
      <div className="flex items-center gap-1">
        <Button size="icon-sm" aria-label="One bar shorter" disabled={bars <= 1} onClick={() => studio.setSteps((Math.ceil(bars) - 1) * stepsPerBar)}>
          <Minus />
        </Button>
        <output className="screen inline-flex h-8 min-w-[4.6rem] items-center justify-center rounded-control px-2 font-mono text-[13px] font-semibold pointer-coarse:h-11">
          {Number.isInteger(bars) ? `${bars} ${bars === 1 ? "bar" : "bars"}` : `${steps} steps`}
        </output>
        <Button size="icon-sm" aria-label="One bar longer" disabled={steps + 1 > MAX_STEPS} onClick={() => studio.setSteps((Math.floor(bars) + 1) * stepsPerBar)}>
          <Plus />
        </Button>
        <Hint label="Double the loop and copy the music into the new half">
          <Button size="sm" aria-label="Double the loop" disabled={steps * 2 > MAX_STEPS} onClick={() => studio.doubleLoop()}>
            ×2
          </Button>
        </Hint>
      </div>
    </Group>
  );
}

/** Bar, beat and step, or the beats left while counting in. */
function PositionReadout() {
  const studio = useStudio();
  const textRef = useRef<HTMLSpanElement>(null);

  useFrame(() => {
    if (textRef.current === null) {
      return;
    }

    const text = formatPosition(studio.getPlayhead(), studio.getState().song.stepsPerBeat);

    if (textRef.current.textContent !== text) {
      textRef.current.textContent = text;
    }
  });

  return (
    <div
      role="img"
      aria-label="Position"
      className="screen inline-flex h-11 w-[6.6rem] shrink-0 items-center max-sm:w-[5.4rem] max-sm:text-[17px] justify-center rounded-control font-label text-[20px] leading-none tracking-tight"
    >
      <span ref={textRef}>1.1.1</span>
    </div>
  );
}

export function formatPosition(position: number | null, stepsPerBeat: number) {
  if (position !== null && position < 0) {
    return `-${Math.ceil(-position / (stepsPerBeat * UNITS_PER_STEP))}`;
  }

  const step = Math.floor((position ?? 0) / UNITS_PER_STEP);
  const beat = Math.floor(step / stepsPerBeat);
  return `${Math.floor(beat / 4) + 1}.${(beat % 4) + 1}.${(step % stepsPerBeat) + 1}`;
}

function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center gap-2">
      <span className="text-[13px] font-medium text-ink-muted max-sm:hidden lg:max-[88rem]:hidden">{label}</span>
      {children}
    </div>
  );
}

function Hint({ label, shortcut, children }: { label: string; shortcut?: string; children: ReactElement<Record<string, unknown>> }) {
  return (
    <Tooltip>
      <TooltipTrigger render={children} />
      <TooltipContent>
        {label}
        {shortcut === undefined ? null : <TooltipShortcut>{shortcut}</TooltipShortcut>}
      </TooltipContent>
    </Tooltip>
  );
}
