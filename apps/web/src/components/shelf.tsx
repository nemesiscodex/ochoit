import { machines, readSongFromHash, type MachineId, type MachineSpec } from "@ochoit/engine";
import { buttonVariants } from "@ochoit/ui/components/button";
import { toast } from "@ochoit/ui/components/toast";
import { cn } from "@ochoit/ui/lib/utils";
import { Link, useNavigate } from "@tanstack/react-router";
import { Play } from "lucide-react";
import { useEffect, useState } from "react";

import { presentations } from "@/features/machines/presentation";
import { loadSavedSong } from "@/features/studio/saved-songs";

const repositoryUrl = "https://github.com/nemesiscodex/ochoit";

/** The front page: every machine, standing on a shelf. */
export function Shelf() {
  const savedTitles = useSavedTitles();
  useSongLink();

  return (
    <div className="flex min-h-dvh flex-col px-4 pt-[calc(1.5rem+env(safe-area-inset-top))] pb-[calc(1.5rem+env(safe-area-inset-bottom))] sm:px-8">
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between gap-4">
        <span className="font-label text-[24px] leading-none tracking-tight">ochoit</span>
        <a href={repositoryUrl} className="inline-flex h-11 items-center text-sm text-ink-muted underline-offset-4 hover:text-ink hover:underline">
          Source on GitHub
        </a>
      </header>
      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col justify-center py-8">
        <h1 className="font-display text-[clamp(2.4rem,6vw,4.25rem)] leading-[0.95] font-semibold text-balance">Pick your hardware</h1>
        <p className="mt-3 max-w-[52ch] text-[17px] text-pretty text-ink-muted">
          Each one runs its real sound chip, limits and all. Play it from your keyboard or a MIDI one, record loops, and keep the
          song.
        </p>
        <ul className="mt-8 grid gap-5 lg:grid-cols-2">
          {machines.map(({ spec }) => (
            <li key={spec.id}>
              <MachineCard spec={spec} savedTitle={savedTitles[spec.id]} />
            </li>
          ))}
        </ul>
      </main>
    </div>
  );
}

function MachineCard({ spec, savedTitle }: { spec: MachineSpec & { id: MachineId }; savedTitle: string | undefined }) {
  return (
    <Link
      to="/play/$machineId"
      params={{ machineId: spec.id }}
      data-machine={spec.id}
      className="group flex h-full flex-col overflow-hidden rounded-[14px] bg-surface-1 text-ink shadow-[inset_0_2px_0_var(--edge-light),inset_0_-5px_0_rgb(0_0_0/0.16),0_6px_0_rgb(0_0_0/0.55)] outline-offset-4 transition-[translate] duration-150 ease-snap [--focus:#fff] hover:-translate-y-1 active:translate-y-0.5"
    >
      <div className="screen relative m-3 mb-0 aspect-[16/9] overflow-hidden rounded-[8px]">
        <ScreenPattern spec={spec} />
        <img
          src={presentations[spec.id].image}
          alt=""
          className="absolute inset-0 size-full object-contain p-4 transition-[scale] duration-300 ease-snap group-hover:scale-[1.04]"
        />
      </div>
      <div className="flex flex-1 flex-col p-5">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="font-display text-[34px] leading-none font-semibold">{spec.name}</h2>
          <span className="font-label text-[12px] text-ink-muted">
            {spec.chip} · {spec.year}
          </span>
        </div>
        <p className="mt-2 text-[16px] text-pretty">{spec.tagline}</p>
        <ul className="mt-3 mb-5 flex flex-col gap-1 text-[14px] text-pretty text-ink-muted">
          {spec.facts.map((fact) => (
            <li key={fact} className="flex gap-2">
              <span aria-hidden className="mt-[0.45em] size-1.5 shrink-0 bg-signal" />
              {fact}
            </li>
          ))}
        </ul>
        <span className={cn(buttonVariants({ variant: "go", size: "lg" }), "mt-auto max-w-full self-start")}>
          <Play fill="currentColor" />
          <span className="truncate">{savedTitle === undefined ? `Play the ${spec.name}` : savedTitle === "" ? "Continue your song" : `Continue “${savedTitle}”`}</span>
        </span>
      </div>
    </Link>
  );
}

/** A few bars of the machine's own starter song, faint behind it. */
function ScreenPattern({ spec }: { spec: MachineSpec & { id: MachineId } }) {
  const { starter } = presentations[spec.id];
  const units = starter.steps * 24;

  return (
    <svg viewBox={`0 0 ${units} 100`} preserveAspectRatio="none" aria-hidden className="absolute inset-0 size-full opacity-30">
      {spec.voices.flatMap((voice, index) =>
        voice.keys.kind === "notes"
          ? (starter.voices[voice.id]?.notes ?? []).map((note) => (
              <rect
                key={`${voice.id}-${note.at}`}
                x={note.at}
                y={104 - (note.pitch - 34) * 1.7}
                width={note.length - 3}
                height={3}
                fill={`var(--voice-${index + 1})`}
              />
            ))
          : [],
      )}
    </svg>
  );
}

/** Read after mounting, because the server cannot know what this browser has saved. */
function useSavedTitles() {
  const [titles, setTitles] = useState<Partial<Record<MachineId, string>>>({});

  useEffect(() => {
    setTitles(
      Object.fromEntries(
        machines.flatMap(({ spec }) => {
          const song = loadSavedSong(spec.id);
          return song === null ? [] : [[spec.id, song.title] as const];
        }),
      ),
    );
  }, []);

  return titles;
}

/** Song links point at the front page, as they always have. Send them on to the machine they were written for. */
function useSongLink() {
  const navigate = useNavigate();

  useEffect(() => {
    const follow = () => {
      try {
        const song = readSongFromHash(window.location.hash);

        if (song !== null) {
          void navigate({ to: "/play/$machineId", params: { machineId: song.machine }, hash: window.location.hash.slice(1), replace: true });
        }
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "This song link could not be opened.");
      }
    };

    follow();
    // Pasting a link into a tab already here changes only the hash and loads nothing.
    window.addEventListener("hashchange", follow);
    return () => window.removeEventListener("hashchange", follow);
  }, [navigate]);
}
