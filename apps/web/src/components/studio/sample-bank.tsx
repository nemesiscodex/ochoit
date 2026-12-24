import { decodeDpcm, encodeDpcm, getTrack, type SampleSlot } from "@ochoit/engine";
import { Button } from "@ochoit/ui/components/button";
import { toast } from "@ochoit/ui/components/toast";
import { cn } from "@ochoit/ui/lib/utils";
import { Mic, Square, Trash2, Upload } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import { decodeClip, startClipRecording, trimSilence, type Clip } from "@/features/studio/clip-recorder";
import { useStudio, useStudioState } from "@/features/studio/studio-context";

const maxRecordingSeconds = 4;
const maxFileBytes = 20_000_000;

type RecordingState = { status: "idle" } | { status: "waiting" } | { status: "recording"; stop: () => void };

/** The short 1-bit recordings a sample voice plays. */
export function SampleBank({ slot, onSelect }: { slot: number; onSelect: (slot: number) => void }) {
  const studio = useStudio();
  const samples = useStudioState((state) => state.song.banks.samples);
  const [recording, setRecording] = useState<RecordingState>({ status: "idle" });
  const fileRef = useRef<HTMLInputElement>(null);
  const isMounted = useRef(true);
  const stopRef = useRef<(() => void) | null>(null);
  const { slots, rates } = studio.spec.banks.samples!;
  const isFull = samples.length >= slots;

  useEffect(() => {
    isMounted.current = true;
    return () => {
      isMounted.current = false;
      stopRef.current?.();
    };
  }, []);

  function addClip(name: string, clip: Clip) {
    const current = studio.getState().song.banks.samples;

    if (current.length >= slots) {
      return;
    }

    const sample = encodeDpcm(name.slice(0, 40), clip.pcm, clip.sampleRate);
    studio.setBanks({ samples: [...current, sample] });
    onSelect(current.length);
    studio.preview(studio.getState().voiceId, sample.rate, { sample: current.length });
  }

  async function record() {
    setRecording({ status: "waiting" });

    try {
      const { stop, clip } = await startClipRecording(maxRecordingSeconds);
      stopRef.current = stop;
      setRecording({ status: "recording", stop });
      const recorded = await clip;

      if (isMounted.current) {
        addClip(`Clip ${studio.getState().song.banks.samples.length + 1}`, recorded);
      }
    } catch (error) {
      reportProblem(error);
    } finally {
      stopRef.current = null;
      setRecording({ status: "idle" });
    }
  }

  async function open(file: File) {
    try {
      if (file.size > maxFileBytes) {
        throw new Error("That file is too large for a short clip.");
      }

      addClip(file.name.replace(/\.[^.]+$/, ""), trimSilence(await decodeClip(await file.arrayBuffer())));
    } catch (error) {
      reportProblem(error);
    }
  }

  function remove(index: number) {
    const voiceId = studio.getState().voiceId;

    // Later clips move up one slot, so the notes that play them follow, and notes of this clip go with it.
    studio.edit((song) => ({
      ...song,
      banks: { ...song.banks, samples: song.banks.samples.filter((_, position) => position !== index) },
      voices: {
        ...song.voices,
        [voiceId]: {
          ...getTrack(song, voiceId),
          notes: getTrack(song, voiceId).notes.flatMap((note) => {
            const used = note.params.sample ?? 0;
            return used === index ? [] : [used > index ? { ...note, params: { ...note.params, sample: used - 1 } } : note];
          }),
        },
      },
    }));
    onSelect(Math.max(0, Math.min(slot, samples.length - 2)));
  }

  return (
    <div className="flex flex-col gap-2 sm:max-lg:col-span-2">
      <div className="flex items-baseline justify-between text-[12px] text-screen-muted">
        <span>Clips</span>
        <span className="font-mono">
          {samples.length}/{slots}
        </span>
      </div>
      {samples.length === 0 ? (
        <p className="text-[12px] text-pretty text-screen-muted">Record a sound or open a file. The chip turns it into 1-bit crunch.</p>
      ) : (
        <ul className="flex flex-col gap-1">
          {samples.map((sample, index) => (
            <li key={index} className="flex items-stretch gap-1">
              <button
                type="button"
                aria-pressed={index === slot}
                className={cn(
                  "flex h-10 min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-[4px] border px-2 text-left text-[12px] pointer-coarse:h-11",
                  index === slot ? "border-screen-ink bg-screen-lit" : "border-screen-edge hover:bg-screen-lit",
                )}
                onClick={() => {
                  onSelect(index);
                  studio.preview(studio.getState().voiceId, sample.rate, { sample: index });
                }}
              >
                <ClipShape sample={sample} />
                <span className="min-w-0 flex-1 truncate">{sample.name}</span>
                <span className="font-mono text-[10px] text-screen-muted">
                  {((sample.bytes.length * 8) / rates[sample.rate]!).toFixed(1)}s
                </span>
              </button>
              <Button variant="ghost" size="icon-sm" className="h-auto w-7" aria-label={`Delete ${sample.name}`} onClick={() => remove(index)}>
                <Trash2 />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex gap-1">
        {recording.status === "recording" ? (
          <Button variant="primary" size="sm" className="flex-1" onClick={recording.stop}>
            <Square /> Stop
          </Button>
        ) : (
          <Button variant="screen" size="sm" className="flex-1" disabled={isFull || recording.status === "waiting"} onClick={() => void record()}>
            <Mic /> Record
          </Button>
        )}
        <Button variant="screen" size="sm" disabled={isFull} onClick={() => fileRef.current?.click()}>
          <Upload /> Open
        </Button>
        <input
          ref={fileRef}
          type="file"
          accept="audio/*"
          hidden
          aria-label="Open a sound file"
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";

            if (file !== undefined) {
              void open(file);
            }
          }}
        />
      </div>
      {isFull ? <p className="text-[11px] text-screen-muted">Sample memory is full. Delete a clip to add another.</p> : null}
    </div>
  );
}

function ClipShape({ sample }: { sample: SampleSlot }) {
  const path = useMemo(() => {
    const pcm = decodeDpcm(sample.bytes);
    const columns = 40;
    const width = Math.max(1, Math.floor(pcm.length / columns));

    return Array.from({ length: columns }, (_, column) => {
      const peak = pcm
        .subarray(column * width, (column + 1) * width)
        .reduce((top, value) => Math.max(top, Math.abs(value)), 0.04);
      return `M${column} ${10 - peak * 9}V${10 + peak * 9}`;
    }).join("");
  }, [sample]);

  return (
    <svg viewBox="0 0 40 20" aria-hidden className="h-5 w-10 shrink-0 text-(--voice)">
      <path d={path} stroke="currentColor" strokeWidth={0.8} />
    </svg>
  );
}

function reportProblem(error: unknown) {
  toast.error(error instanceof Error ? error.message : "That sound could not be added.");
}
