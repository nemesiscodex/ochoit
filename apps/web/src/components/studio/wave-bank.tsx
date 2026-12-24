import { useRef, type KeyboardEvent, type PointerEvent } from "react";

import { cn } from "@ochoit/ui/lib/utils";

import { useStudio, useStudioState } from "@/features/studio/studio-context";

/** Picks and draws the short waves a wavetable voice repeats. */
export function WaveBank({ slot, onSelect }: { slot: number; onSelect: (slot: number) => void }) {
  const studio = useStudio();
  const waves = useStudioState((state) => state.song.banks.waves);
  const spec = studio.spec.banks.waves!;
  const wave = waves[slot] ?? spec.presets[0]!;

  function setPoint(index: number, value: number) {
    if (wave.points[index] === value) {
      return;
    }

    const points = wave.points.with(index, value);
    studio.setBanks(
      { waves: waves.map((other, position) => (position === slot ? { ...other, points } : other)) },
      `wave-${slot}`,
    );
  }

  return (
    <div className="flex flex-col gap-1.5 sm:max-lg:col-span-2">
      <span className="text-[12px] text-screen-muted">Wave: {wave.name}</span>
      <div role="group" aria-label="Wave slots" className="grid grid-cols-4 gap-1">
        {waves.map((candidate, index) => (
          <button
            key={index}
            type="button"
            aria-pressed={index === slot}
            aria-label={`Wave ${index + 1}, ${candidate.name}`}
            className={cn(
              "h-9 cursor-pointer rounded-[4px] border p-1 pointer-coarse:h-11",
              index === slot ? "border-screen-ink bg-screen-ink text-screen" : "border-screen-edge text-screen-ink hover:bg-screen-lit",
            )}
            onClick={() => onSelect(index)}
          >
            <WaveShape points={candidate.points} max={spec.max} />
          </button>
        ))}
      </div>
      <WaveEditor points={wave.points} max={spec.max} onPoint={setPoint} onDone={() => studio.endGroup()} />
      <p className="text-[11px] text-screen-muted">Drag to draw. The change plays from the next note.</p>
    </div>
  );
}

function WaveShape({ points, max }: { points: readonly number[]; max: number }) {
  const path = points.map((point, index) => `${index === 0 ? "M0" : "H" + index} ${index === 0 ? max - point : ""}V${max - point}`).join("");
  return (
    <svg viewBox={`0 -1 ${points.length} ${max + 2}`} preserveAspectRatio="none" aria-hidden className="size-full">
      <path d={`${path}H${points.length}`} fill="none" stroke="currentColor" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

function WaveEditor({
  points,
  max,
  onPoint,
  onDone,
}: {
  points: readonly number[];
  max: number;
  onPoint: (index: number, value: number) => void;
  onDone: () => void;
}) {
  const isDrawing = useRef(false);

  function draw(event: PointerEvent<HTMLDivElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    const index = Math.floor(((event.clientX - bounds.left) / bounds.width) * points.length);
    const value = Math.round((1 - (event.clientY - bounds.top) / bounds.height) * max);
    onPoint(Math.min(points.length - 1, Math.max(0, index)), Math.min(max, Math.max(0, value)));
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>, index: number) {
    const next = { ArrowLeft: index - 1, ArrowRight: index + 1 }[event.key];

    if (next !== undefined) {
      event.preventDefault();
      event.currentTarget.parentElement?.querySelectorAll("input")[Math.min(points.length - 1, Math.max(0, next))]?.focus();
    }
  }

  return (
    <div
      className="relative flex h-24 cursor-crosshair touch-none items-stretch rounded-[4px] border border-screen-edge"
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        isDrawing.current = true;
        draw(event);
      }}
      onPointerMove={(event) => {
        if (isDrawing.current) {
          draw(event);
        }
      }}
      onPointerUp={() => {
        isDrawing.current = false;
        onDone();
      }}
      onPointerCancel={() => {
        isDrawing.current = false;
        onDone();
      }}
    >
      {points.map((point, index) => (
        <div key={index} className="relative flex-1" aria-hidden>
          <span className="absolute inset-x-0 bottom-0 bg-screen-row" style={{ height: `${(point / max) * 94 + 6}%` }} />
          <span className="absolute inset-x-0 h-[6%] bg-(--voice)" style={{ bottom: `${(point / max) * 94}%` }} />
        </div>
      ))}
      <div className="pointer-events-none absolute inset-0 flex">
        {points.map((point, index) => (
          <input
            key={index}
            type="range"
            min={0}
            max={max}
            value={point}
            tabIndex={index === 0 ? 0 : -1}
            aria-label={`Wave point ${index + 1} of ${points.length}`}
            aria-orientation="vertical"
            className="h-full min-w-0 flex-1 appearance-none bg-transparent opacity-0 focus-visible:border focus-visible:border-screen-ink focus-visible:opacity-60"
            onChange={(event) => onPoint(index, event.currentTarget.valueAsNumber)}
            onKeyDown={(event) => handleKeyDown(event, index)}
          />
        ))}
      </div>
    </div>
  );
}
