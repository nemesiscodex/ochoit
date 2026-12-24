import {
  getNoteName,
  getPitchRange,
  getSnapUnits,
  getSongUnits,
  getTrack,
  isBlackKey,
  UNITS_PER_STEP,
  type Note,
  type Song,
  type VoiceSpec,
} from "@ochoit/engine";
import { cn } from "@ochoit/ui/lib/utils";
import {
  memo,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type RefObject,
} from "react";

import { Playhead } from "@/components/studio/playhead";
import { getVoiceStyle, useSelectedVoice, useStudio, useStudioState, useTrack } from "@/features/studio/studio-context";

type Drag = {
  kind: "move" | "resize" | "tap" | "marquee";
  pointerId: number;
  startX: number;
  startY: number;
  base: Song;
  baseSelection: readonly number[];
  group: string;
  units: number;
  pitches: number;
};

type Marquee = { left: number; top: number; width: number; height: number };
type Cursor = { at: number; pitch: number };

const resizeEdge = 7;
const tapSlop = 8;
const doubleClickMs = 700;
let dragCount = 0;

/** The notes of the selected voice, pitch upward and time across. */
export function NoteRoll() {
  const studio = useStudio();
  const voice = useSelectedVoice();
  const track = useTrack(voice.id);
  const steps = useStudioState((state) => state.song.steps);
  const stepsPerBeat = useStudioState((state) => state.song.stepsPerBeat);
  const selection = useStudioState((state) => state.selection);
  const held = useStudioState((state) => state.held);
  const scrollRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const lastLength = useRef(UNITS_PER_STEP);
  const lastAdded = useRef({ at: -1, time: 0 });
  const [cursor, setCursor] = useState<Cursor | null>(null);
  const [marquee, setMarquee] = useState<Marquee | null>(null);

  const { low, high } = getPitchRange(voice);
  const rowCount = high - low + 1;
  const viewHeight = useHeight(scrollRef);
  // Drum rows share out the whole view. Notes keep one size, because there are always more than fit.
  const rowHeight = voice.keys.kind === "notes" ? 16 : Math.max(22, Math.floor(viewHeight / rowCount));
  const units = steps * UNITS_PER_STEP;
  const picked = new Set(selection);

  // Open each voice on its music, not on the top of a seven-octave range.
  useLayoutEffect(() => {
    const scroller = scrollRef.current;

    if (scroller === null) {
      return;
    }

    const pitches = getTrack(studio.getState().song, voice.id).notes.map((note) => note.pitch);
    const middle =
      pitches.length > 0
        ? (Math.min(...pitches) + Math.max(...pitches)) / 2
        : voice.keys.kind === "notes"
          ? Math.min(67, (low + high) / 2 + 6)
          : (low + high) / 2;
    scroller.scrollTop = (high - middle + 0.5) * rowHeight - scroller.clientHeight / 2;
    setCursor(null);
  }, [studio, voice, low, high, rowHeight]);

  // Follow the hands: a key played above or below the view would otherwise make notes nobody can see.
  const newestHeld = held.at(-1);
  useLayoutEffect(() => {
    if (newestHeld !== undefined) {
      showPitch(scrollRef.current, (high - newestHeld) * rowHeight, rowHeight);
    }
  }, [newestHeld, high, rowHeight]);

  function getSpot(event: { clientX: number; clientY: number }) {
    const bounds = gridRef.current!.getBoundingClientRect();
    const x = event.clientX - bounds.left;
    const y = event.clientY - bounds.top;
    return {
      x,
      y,
      unit: Math.min(units - 1, Math.max(0, (x / bounds.width) * units)),
      pitch: Math.min(high, Math.max(low, high - Math.floor(y / rowHeight))),
      unitWidth: bounds.width / units,
    };
  }

  function addNoteAt(at: number, pitch: number, group?: string) {
    const params = studio.getState().sounds[voice.id]!;
    studio.addNote({ at, pitch, length: voice.oneShot ? UNITS_PER_STEP : lastLength.current, params }, { group });
    studio.preview(voice.id, pitch, params);
    lastAdded.current = { at, time: performance.now() };
    setCursor({ at, pitch });
  }

  function beginDrag(event: PointerEvent, kind: Drag["kind"], group = `drag-${(dragCount += 1)}`) {
    gridRef.current!.setPointerCapture(event.pointerId);
    drag.current = createDrag(event, kind, group);
  }

  function createDrag(event: PointerEvent, kind: Drag["kind"], group: string): Drag {
    const state = studio.getState();
    return {
      kind,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      base: state.song,
      baseSelection: state.selection,
      group,
      units: 0,
      pitches: 0,
    };
  }

  function handlePointerDown(event: PointerEvent<HTMLDivElement>) {
    if (drag.current !== null || (event.button !== 0 && event.pointerType === "mouse")) {
      return;
    }

    const spot = getSpot(event);
    const note = track.notes.find((candidate) => candidate.at === getNoteAt(event.target));

    if (note !== undefined) {
      const noteEnd = (note.at + note.length) * spot.unitWidth;
      const canResize = !voice.oneShot && note.length * spot.unitWidth > resizeEdge * 2;

      if (event.shiftKey) {
        studio.select(picked.has(note.at) ? selection.filter((at) => at !== note.at) : [...selection, note.at]);
      } else if (!picked.has(note.at)) {
        studio.select([note.at]);
      }

      studio.preview(voice.id, note.pitch, note.params);
      setCursor({ at: note.at, pitch: note.pitch });
      lastLength.current = note.length;
      beginDrag(event, canResize && spot.x > noteEnd - resizeEdge ? "resize" : "move");
      return;
    }

    if (event.pointerType === "touch") {
      // A finger on empty space may be the start of a scroll. Only a clean tap adds a note.
      drag.current = createDrag(event, "tap", "");
      return;
    }

    if (event.shiftKey) {
      beginDrag(event, "marquee");
      return;
    }

    const snap = getSnapUnits(studio.getState().snap);
    const group = `drag-${(dragCount += 1)}`;
    addNoteAt(Math.floor(spot.unit / snap) * snap, spot.pitch, group);
    beginDrag(event, voice.oneShot ? "move" : "resize", group);
  }

  function handlePointerMove(event: PointerEvent<HTMLDivElement>) {
    const current = drag.current;

    if (current === null || current.pointerId !== event.pointerId) {
      return;
    }

    if (current.kind === "tap") {
      if (Math.hypot(event.clientX - current.startX, event.clientY - current.startY) > tapSlop) {
        drag.current = null;
      }

      return;
    }

    if (current.kind === "marquee") {
      moveMarquee(event, current);
      return;
    }

    const snap = getSnapUnits(studio.getState().snap);
    const { unitWidth } = getSpot(event);
    const nextUnits = Math.round((event.clientX - current.startX) / unitWidth / snap) * snap;
    const nextPitches = -Math.round((event.clientY - current.startY) / rowHeight);

    if (current.kind === "resize") {
      if (nextUnits !== current.units) {
        current.units = nextUnits;
        studio.resizeSelected(nextUnits, current.base, current.group);
      }

      return;
    }

    if (nextUnits !== current.units || nextPitches !== current.pitches) {
      const pitchChanged = nextPitches !== current.pitches;
      current.units = nextUnits;
      current.pitches = nextPitches;
      studio.moveSelected(nextUnits, nextPitches, current.base, current.baseSelection, current.group);

      if (pitchChanged) {
        previewSelected();
      }
    }
  }

  function moveMarquee(event: PointerEvent, current: Drag) {
    const from = getSpot({ clientX: current.startX, clientY: current.startY });
    const to = getSpot(event);
    const [left, right] = [Math.min(from.x, to.x), Math.max(from.x, to.x)];
    const [top, bottom] = [Math.min(from.y, to.y), Math.max(from.y, to.y)];
    setMarquee({ left, top, width: right - left, height: bottom - top });
    studio.select(
      track.notes
        .filter((note) => {
          const y = (high - note.pitch) * rowHeight;
          return (
            note.at * to.unitWidth < right &&
            (note.at + note.length) * to.unitWidth > left &&
            y < bottom &&
            y + rowHeight > top
          );
        })
        .map((note) => note.at),
    );
  }

  function handlePointerUp(event: PointerEvent<HTMLDivElement>) {
    const current = drag.current;

    if (current === null || current.pointerId !== event.pointerId) {
      return;
    }

    drag.current = null;
    setMarquee(null);
    studio.endGroup();

    if (current.kind === "tap") {
      const snap = getSnapUnits(studio.getState().snap);
      const spot = getSpot(event);
      addNoteAt(Math.floor(spot.unit / snap) * snap, spot.pitch);
      return;
    }

    if (current.kind === "resize") {
      const state = studio.getState();
      const note = getTrack(state.song, voice.id).notes.find((candidate) => candidate.at === state.selection[0]);
      lastLength.current = note?.length ?? lastLength.current;
    }
  }

  function previewSelected() {
    const state = studio.getState();
    const note = getTrack(state.song, voice.id).notes.find((candidate) => candidate.at === state.selection[0]);

    if (note !== undefined) {
      studio.preview(voice.id, note.pitch, note.params);
    }
  }

  // Dragging captures the pointer, so the event names the grid and not the note under it.
  function removeNoteAt(event: { clientX: number; clientY: number }) {
    const { unit, pitch } = getSpot(event);
    const at = track.notes.find((note) => note.pitch === pitch && unit >= note.at && unit < note.at + note.length)?.at;
    const isNew = at === lastAdded.current.at && performance.now() - lastAdded.current.time < doubleClickMs;

    if (at !== undefined && !isNew) {
      studio.select([at]);
      studio.deleteSelected();
    }
  }

  function moveCursor(next: Cursor) {
    const at = Math.min(units - 1, Math.max(0, next.at));
    const pitch = Math.min(high, Math.max(low, next.pitch));
    const note = track.notes.find((candidate) => candidate.pitch === pitch && at >= candidate.at && at < candidate.at + candidate.length);
    setCursor({ at, pitch });
    studio.select(note === undefined ? [] : [note.at]);
    showPitch(scrollRef.current, (high - pitch) * rowHeight, rowHeight);

    if (note !== undefined) {
      studio.preview(voice.id, note.pitch, note.params);
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const snap = getSnapUnits(studio.getState().snap);
    const here = cursor ?? { at: track.notes[0]?.at ?? 0, pitch: track.notes[0]?.pitch ?? Math.min(high, Math.max(low, 60)) };
    const arrows: Record<string, [units: number, pitches: number]> = {
      ArrowLeft: [-snap, 0],
      ArrowRight: [snap, 0],
      ArrowUp: [0, 1],
      ArrowDown: [0, -1],
    };
    const arrow = arrows[event.key];

    if (arrow !== undefined && !event.metaKey && !event.ctrlKey) {
      event.preventDefault();

      if (event.altKey) {
        const [moveUnits, movePitches] = arrow;
        studio.moveSelected(moveUnits, movePitches);
        previewSelected();
        const at = studio.getState().selection[0];
        const moved = getTrack(studio.getState().song, voice.id).notes.find((note) => note.at === at);
        setCursor(moved === undefined ? here : { at: moved.at, pitch: moved.pitch });
      } else if (event.shiftKey && arrow[0] !== 0) {
        studio.resizeSelected(arrow[0]);
      } else {
        const octave = event.shiftKey && voice.keys.kind === "notes" ? 12 : 1;
        moveCursor({ at: here.at + arrow[0], pitch: here.pitch + arrow[1] * octave });
      }

      return;
    }

    if (event.key === "Enter") {
      event.preventDefault();

      if (selection.length > 0) {
        studio.deleteSelected();
      } else {
        addNoteAt(here.at, here.pitch);
      }
    }
  }

  const followPlayhead = useCallback((line: HTMLElement) => {
    const scroller = scrollRef.current;
    const grid = gridRef.current;

    if (scroller === null || grid === null || drag.current !== null || grid.offsetWidth <= scroller.clientWidth) {
      return;
    }

    const keysWidth = scroller.scrollWidth - grid.offsetWidth;
    const x = line.offsetLeft - scroller.scrollLeft;

    if (x < 0 || x > scroller.clientWidth - keysWidth - 16) {
      scroller.scrollLeft = line.offsetLeft;
    }
  }, []);

  const gridStyle: CSSProperties & Record<`--${string}`, string | number> = {
    "--steps": steps,
    "--beats": steps / stepsPerBeat,
    height: rowCount * rowHeight,
    backgroundImage:
      "linear-gradient(90deg, var(--screen-line-strong) 1px, transparent 1px), linear-gradient(90deg, var(--screen-line) 1px, transparent 1px)",
    backgroundSize: "calc(100% / var(--beats)) 100%, calc(100% / var(--steps)) 100%",
  };

  return (
    <div
      ref={scrollRef}
      className="relative min-h-0 min-w-0 flex-1 overflow-auto overscroll-contain [scrollbar-color:var(--screen-edge)_transparent] [scrollbar-width:thin]"
      style={getVoiceStyle(studio.spec, voice.id)}
    >
      <div className="flex min-w-[calc(var(--steps)*7px+var(--roll-keys))] pointer-coarse:min-w-[calc(var(--steps)*24px+var(--roll-keys))]" style={getWidthVars(steps)}>
        <RowLabels voice={voice} rowHeight={rowHeight} held={held} />
        <div
          ref={gridRef}
          role="group"
          tabIndex={0}
          aria-label={`${voice.name} notes. Arrow keys move the cursor, Enter adds or removes a note, Alt and arrows move it, Shift with left or right changes its length.`}
          className="relative min-w-0 flex-1 cursor-crosshair outline-offset-[-2px] select-none"
          style={gridStyle}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={() => {
            drag.current = null;
            setMarquee(null);
            studio.endGroup();
          }}
          onContextMenu={(event) => {
            event.preventDefault();
            removeNoteAt(event);
          }}
          onDoubleClick={removeNoteAt}
          onKeyDown={handleKeyDown}
          onBlur={() => setCursor(null)}
        >
          <Rows voice={voice} rowHeight={rowHeight} />
          {voice.keys.kind === "notes" ? <GhostNotes voice={voice} rowHeight={rowHeight} high={high} low={low} /> : null}
          {track.notes.map((note) => (
            <RollNote
              key={note.at}
              note={note}
              label={voice.keys.kind === "notes" ? getNoteName(note.pitch) : voice.keys.rows[note.pitch]!.label}
              units={units}
              top={(high - note.pitch) * rowHeight}
              height={rowHeight}
              selected={picked.has(note.at)}
            />
          ))}
          {cursor === null ? null : (
            <div
              aria-hidden
              className="pointer-events-none absolute z-10 border-2 border-dashed border-screen-ink"
              style={{
                left: `${(cursor.at / units) * 100}%`,
                width: `${(UNITS_PER_STEP / units) * 100}%`,
                top: (high - cursor.pitch) * rowHeight,
                height: rowHeight,
              }}
            />
          )}
          {marquee === null ? null : (
            <div aria-hidden className="pointer-events-none absolute z-10 border border-screen-ink bg-screen-row" style={marquee} />
          )}
          <Playhead onMove={followPlayhead} />
        </div>
      </div>
      <p className="sr-only" aria-live="polite">
        {cursor === null ? "" : describeCursor(voice, cursor, stepsPerBeat, selection.length > 0)}
      </p>
    </div>
  );
}

function useHeight(ref: RefObject<HTMLElement | null>) {
  const [height, setHeight] = useState(0);

  useLayoutEffect(() => {
    if (ref.current === null) {
      return;
    }

    const observer = new ResizeObserver(([entry]) => setHeight(entry!.contentRect.height));
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [ref]);

  return height;
}

function showPitch(scroller: HTMLElement | null, y: number, rowHeight: number) {
  if (scroller !== null && (y < scroller.scrollTop || y + rowHeight > scroller.scrollTop + scroller.clientHeight)) {
    scroller.scrollTop = y - scroller.clientHeight / 2;
  }
}

function getWidthVars(steps: number) {
  const style: CSSProperties & { "--steps": number } = { "--steps": steps };
  return style;
}

function getNoteAt(target: EventTarget): number | null {
  const at = target instanceof Element ? target.closest<HTMLElement>("[data-at]")?.dataset.at : undefined;
  return at === undefined ? null : Number(at);
}

function describeCursor(voice: VoiceSpec, { at, pitch }: Cursor, stepsPerBeat: number, onNote: boolean) {
  const step = Math.floor(at / UNITS_PER_STEP);
  const name = voice.keys.kind === "notes" ? getNoteName(pitch) : voice.keys.rows[pitch]!.detail;
  const beat = Math.floor(step / stepsPerBeat);
  return `${name}, bar ${Math.floor(beat / 4) + 1}, beat ${(beat % 4) + 1}, step ${(step % stepsPerBeat) + 1}${onNote ? ", note" : ", empty"}`;
}

const RollNote = memo(function RollNote({
  note,
  label,
  units,
  top,
  height,
  selected,
}: {
  note: Note;
  label: string;
  units: number;
  top: number;
  height: number;
  selected: boolean;
}) {
  return (
    <div
      data-at={note.at}
      data-selected={selected || undefined}
      className={cn(
        "@container absolute z-[5] cursor-grab touch-none overflow-hidden rounded-[2px] bg-(--voice) font-mono text-[10px] font-semibold text-voice-ink shadow-[inset_0_2px_0_rgb(255_255_255/0.32),inset_0_-2px_0_rgb(0_0_0/0.25)] active:cursor-grabbing",
        "after:absolute after:inset-y-0 after:right-0 after:w-[7px] after:cursor-ew-resize",
        selected && "outline-2 outline-offset-1 outline-screen-ink",
      )}
      style={{
        left: `${(note.at / units) * 100}%`,
        width: `max(5px, calc(${(note.length / units) * 100}% - 1px))`,
        top: top + 1,
        height: height - 2,
        lineHeight: `${height - 2}px`,
      }}
    >
      <span className="hidden pl-1 @[17px]:inline">{label}</span>
    </div>
  );
});

/** Other melodic voices, faint, so harmony can be written by eye. */
function GhostNotes({ voice, rowHeight, low, high }: { voice: VoiceSpec; rowHeight: number; low: number; high: number }) {
  const studio = useStudio();
  const song = useStudioState((state) => state.song);
  const units = getSongUnits(song);

  return studio.spec.voices
    .filter((other) => other.id !== voice.id && other.keys.kind === "notes")
    .flatMap((other) =>
      getTrack(song, other.id)
        .notes.filter((note) => note.pitch >= low && note.pitch <= high)
        .map((note) => (
          <span
            key={`${other.id}-${note.at}`}
            aria-hidden
            className="pointer-events-none absolute rounded-[2px] border border-(--voice) opacity-40"
            style={{
              ...getVoiceStyle(studio.spec, other.id),
              left: `${(note.at / units) * 100}%`,
              width: `calc(${(note.length / units) * 100}% - 1px)`,
              top: (high - note.pitch) * rowHeight + 3,
              height: rowHeight - 6,
            }}
          />
        )),
    );
}

const Rows = memo(function Rows({ voice, rowHeight }: { voice: VoiceSpec; rowHeight: number }) {
  const { low, high } = getPitchRange(voice);

  return Array.from({ length: high - low + 1 }, (_, row) => {
    const pitch = high - row;
    const isShaded = voice.keys.kind === "notes" ? isBlackKey(pitch) : pitch % 2 === 1;
    const isOctave = voice.keys.kind === "notes" && pitch % 12 === 0;

    return (
      <div
        key={pitch}
        aria-hidden
        className={cn("pointer-events-none absolute inset-x-0", isShaded && "bg-screen-row", isOctave && "border-b border-screen-line-strong")}
        style={{ top: row * rowHeight, height: rowHeight }}
      />
    );
  });
});

const RowLabels = memo(function RowLabels({
  voice,
  rowHeight,
  held,
}: {
  voice: VoiceSpec;
  rowHeight: number;
  held: readonly number[];
}) {
  const studio = useStudio();
  const { low, high } = getPitchRange(voice);

  return (
    <div className="sticky left-0 z-30 w-(--roll-keys) shrink-0 border-r border-screen-line-strong bg-screen" aria-hidden>
      {Array.from({ length: high - low + 1 }, (_, row) => {
        const pitch = high - row;
        const isNote = voice.keys.kind === "notes";
        const text = voice.keys.kind === "notes" ? (pitch % 12 === 0 ? getNoteName(pitch) : "") : voice.keys.rows[pitch]!.detail;

        return (
          <div
            key={pitch}
            className={cn(
              "flex cursor-pointer items-center justify-end pr-1.5 font-mono text-[10px] text-screen-muted hover:bg-screen-lit",
              isNote && isBlackKey(pitch) && "bg-screen-ink/15",
              isNote && pitch % 12 === 0 && "border-b border-screen-line-strong",
              held.includes(pitch) && "bg-(--voice) text-voice-ink hover:bg-(--voice)",
            )}
            style={{ height: rowHeight }}
            onPointerDown={() => studio.preview(voice.id, pitch, studio.getState().sounds[voice.id]!)}
          >
            {text}
          </div>
        );
      })}
    </div>
  );
});
