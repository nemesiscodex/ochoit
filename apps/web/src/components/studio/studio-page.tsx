import { readSongFromHash, serializeSong, type MachineId, type Song } from "@ochoit/engine";
import { StudioEngine } from "@ochoit/engine/web";
import workletUrl from "@ochoit/engine/worklet?worker&url";
import { toast } from "@ochoit/ui/components/toast";
import { useEffect, useRef, useState, type CSSProperties, type RefObject } from "react";

import { NoteRoll } from "@/components/studio/note-roll";
import { PlayKeys } from "@/components/studio/play-keys";
import { RegisterStrip } from "@/components/studio/register-strip";
import { ExamplesDialog, OpenSongDialog } from "@/components/studio/song-dialogs";
import { ScreenLanding } from "@/components/studio/screen-landing";
import { SoundPanel } from "@/components/studio/sound-panel";
import { TopBand } from "@/components/studio/top-band";
import { Transport } from "@/components/studio/transport";
import { VoiceLanes } from "@/components/studio/voice-lanes";
import { HardwareIntro } from "@/features/intro/hardware-intro";
import { hasSeenIntro, markIntroSeen } from "@/features/intro/intro-seen";
import { presentations } from "@/features/machines/presentation";
import { useMachineTheme } from "@/features/machines/use-machine-theme";
import { loadReplacedSong, loadSavedSong, saveLinkedSong, saveSong } from "@/features/studio/saved-songs";
import { useStudioShortcuts } from "@/features/studio/shortcuts";
import { Studio } from "@/features/studio/studio";
import { StudioProvider, useStudioState } from "@/features/studio/studio-context";

const saveDelay = 400;

/** The intro plays, then its last frame lands in the editor's screen. */
type IntroStage = "playing" | "landing" | "off";

export function StudioPage({ machineId }: { machineId: MachineId }) {
  const [studio, setStudio] = useState<Studio | null>(null);
  const [intro, setIntro] = useState<IntroStage>(() => (hasSeenIntro(machineId) ? "off" : "playing"));
  const [songLink] = useState(() => readSongLink(machineId));
  const screenRef = useRef<HTMLElement>(null);

  useMachineTheme(machineId);

  useEffect(() => {
    const next = openStudio(machineId, songLink);
    setStudio(next);
    void next.reconnectMidi();
    const stopSaving = saveOnChange(next);
    const startAudio = () => void next.startAudio();
    window.addEventListener("pointerdown", startAudio, { once: true });

    return () => {
      window.removeEventListener("pointerdown", startAudio);
      stopSaving();
      next.dispose();
    };
  }, [machineId, songLink]);

  useEffect(() => {
    if (window.location.hash !== "") {
      window.history.replaceState(window.history.state, "", window.location.pathname);
      announceSongLink(machineId, songLink);
    }
  }, [machineId, songLink]);

  return (
    <>
      {studio === null ? null : (
        <StudioProvider value={studio}>
          <Workspace studio={studio} screenRef={screenRef} onReplayIntro={() => setIntro("playing")} isCovered={intro === "playing"} />
        </StudioProvider>
      )}
      {intro === "playing" ? (
        <HardwareIntro
          machineId={machineId}
          onDone={() => {
            markIntroSeen(machineId);
            setIntro("landing");
          }}
        />
      ) : null}
      {intro === "landing" ? <ScreenLanding target={screenRef.current} onDone={() => setIntro("off")} /> : null}
    </>
  );
}

function Workspace({
  studio,
  screenRef,
  onReplayIntro,
  isCovered,
}: {
  studio: Studio;
  screenRef: RefObject<HTMLElement | null>;
  onReplayIntro: () => void;
  isCovered: boolean;
}) {
  const [openDialog, setOpenDialog] = useState<"examples" | "file" | null>(null);
  useStudioShortcuts(studio);

  const layout: CSSProperties & Record<`--${string}`, string> = {
    "--lane-head": "var(--lane-head-width)",
    "--roll-keys": "var(--roll-keys-width)",
  };

  function openSong(song: Song) {
    studio.openSong(song);
  }

  return (
    <div
      inert={isCovered}
      style={layout}
      className="flex min-h-dvh flex-col [--lane-head-width:8.6rem] [--roll-keys-width:3.4rem] lg:h-dvh lg:min-h-[44rem] lg:[--lane-head-width:17rem] lg:[--roll-keys-width:3.75rem]"
    >
      <TopBand
        onOpenFile={() => setOpenDialog("file")}
        onReplayIntro={() => {
          studio.stop();
          onReplayIntro();
        }}
      />
      <Transport onOpenExamples={() => setOpenDialog("examples")} />
      <main ref={screenRef} className="screen screen-rim mx-2 flex min-h-0 flex-1 flex-col overflow-hidden sm:mx-4">
        <VoiceLanes />
        <div className="flex min-h-0 flex-1 flex-col-reverse lg:flex-row">
          <SoundPanel className="shrink-0 border-screen-line-strong max-lg:border-t lg:w-[calc(var(--lane-head)-var(--roll-keys))] lg:border-r" />
          <div className="flex h-[46dvh] min-h-64 min-w-0 flex-1 flex-col max-lg:flex-none lg:h-auto lg:min-h-0">
            <NoteRoll />
          </div>
        </div>
        <RegisterStrip />
      </main>
      <div className="z-40 bg-surface-0 max-lg:sticky max-lg:bottom-0 max-lg:shadow-[0_-1px_0_var(--line)]">
        <AudioNotice />
        <PlayKeys />
      </div>
      <ExamplesDialog open={openDialog === "examples"} onOpenChange={(open) => setOpenDialog(open ? "examples" : null)} onOpenSong={openSong} />
      <OpenSongDialog open={openDialog === "file"} onOpenChange={(open) => setOpenDialog(open ? "file" : null)} onOpenSong={openSong} />
    </div>
  );
}

/** Playing a MIDI keyboard does not count as a click, so the browser may still be holding the sound back. */
function AudioNotice() {
  const audio = useStudioState((state) => state.audio);
  const isPlaying = useStudioState((state) => state.held.length > 0);
  const [wasNeeded, setWasNeeded] = useState(false);

  if (audio === "off" && isPlaying && !wasNeeded) {
    setWasNeeded(true);
  }

  if (audio === "failed") {
    return (
      <p role="alert" className="px-4 pt-2 text-sm font-medium text-signal-text">
        This browser could not start the sound. Try again with Play, or use an up-to-date Chrome, Edge, Firefox or Safari.
      </p>
    );
  }

  return wasNeeded && audio === "off" ? (
    <p role="status" className="px-4 pt-2 text-sm font-medium">
      Your keyboard works. Click anywhere to turn the sound on.
    </p>
  ) : null;
}

type SongLink = { song: Song } | { error: string } | null;

function readSongLink(machineId: MachineId): SongLink {
  try {
    const song = readSongFromHash(window.location.hash);
    return song?.machine === machineId ? { song } : null;
  } catch (error) {
    return { error: error instanceof Error ? error.message : "This song link could not be opened." };
  }
}

function openStudio(machineId: MachineId, link: SongLink) {
  if (link !== null && "song" in link) {
    saveLinkedSong(link.song);
  }

  const saved = loadSavedSong(machineId);
  const replaced = loadReplacedSong(machineId);
  const current = (link !== null && "song" in link ? link.song : saved) ?? presentations[machineId].starter;
  const studio = new Studio(replaced ?? current, () => StudioEngine.create(workletUrl));

  // Laid over the visitor's own song, so Undo brings that one back.
  if (replaced !== null && serializeSong(replaced) !== serializeSong(current)) {
    studio.openSong(current);
  }

  return studio;
}

function announceSongLink(machineId: MachineId, link: SongLink) {
  if (link === null) {
    return;
  }

  if ("error" in link) {
    toast.error(link.error);
    return;
  }

  toast.success(link.song.title === "" ? "Song opened from the link" : `Opened “${link.song.title}”`, {
    description: loadReplacedSong(machineId) === null ? undefined : "Undo brings back the song you had here.",
  });
}

function saveOnChange(studio: Studio) {
  let saved = studio.getState().song;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const save = () => {
    clearTimeout(timer);
    const { song } = studio.getState();

    if (song !== saved) {
      saved = song;
      saveSong(song);
    }
  };

  const unsubscribe = studio.subscribe(() => {
    if (studio.getState().song !== saved) {
      clearTimeout(timer);
      timer = setTimeout(save, saveDelay);
    }
  });
  window.addEventListener("pagehide", save);

  return () => {
    save();
    unsubscribe();
    window.removeEventListener("pagehide", save);
  };
}
