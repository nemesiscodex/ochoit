import { createSongLink, encodeWav, renderSong, serializeSong, type Song } from "@ochoit/engine";
import { Button } from "@ochoit/ui/components/button";
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "@ochoit/ui/components/menu";
import { toast } from "@ochoit/ui/components/toast";
import { cn } from "@ochoit/ui/lib/utils";
import { Link } from "@tanstack/react-router";
import { AudioLines, ChevronLeft, Clapperboard, FilePlus, FolderOpen, Link2, MoreHorizontal, Save } from "lucide-react";

import { MidiPanel } from "@/components/studio/midi-panel";
import { copyText, downloadFile } from "@/features/studio/browser";
import { useStudio, useStudioState } from "@/features/studio/studio-context";

export function TopBand({ onOpenFile, onReplayIntro }: { onOpenFile: () => void; onReplayIntro: () => void }) {
  const studio = useStudio();
  const title = useStudioState((state) => state.song.title);
  const isAudioOn = useStudioState((state) => state.audio === "on");

  async function share() {
    const link = createSongLink(window.location.origin, studio.getState().song);

    if (await copyText(link)) {
      toast.success("Link copied", { description: "The whole song is inside it." });
    } else {
      window.history.replaceState(window.history.state, "", new URL(link).hash);
      toast("The link is in the address bar", { description: "Copy it from there to share the song." });
    }
  }

  function exportWav() {
    const { song } = studio.getState();
    downloadFile(new Blob([encodeWav(renderSong(song, 2))], { type: "audio/wav" }), `${getFileName(song)}.wav`);
    toast.success("WAV saved", { description: "Two times round the loop." });
  }

  function saveFile() {
    const { song } = studio.getState();
    downloadFile(new Blob([serializeSong(song)], { type: "application/json" }), `${getFileName(song)}.ochoit.json`);
  }

  function startNew() {
    studio.clear();
    toast("New song", { description: "Undo brings the last one back." });
  }

  return (
    <header className="band-trim flex items-center gap-2 bg-band px-2 pt-[env(safe-area-inset-top)] text-band-ink [--focus:var(--band-ink)] sm:gap-3 sm:px-4">
      <Link
        to="/"
        aria-label="All machines"
        className="flex h-11 shrink-0 items-center gap-1 rounded-control pr-2 text-band-muted hover:text-band-ink"
      >
        <ChevronLeft aria-hidden className="size-5" />
        <span className="font-label text-[18px] leading-none tracking-tight text-band-ink max-sm:hidden">ochoit</span>
      </Link>
      <h1 className="flex shrink-0 items-center gap-2 font-display text-[20px] leading-none font-semibold text-(--brand)">
        <span
          aria-hidden
          className={cn("size-2 rounded-full", isAudioOn ? "bg-[#ff3b30] shadow-[0_0_6px_#ff3b30]" : "bg-black/50")}
        />
        {studio.spec.name}
        <span className="font-label text-[11px] font-normal text-band-muted max-sm:hidden">{studio.spec.chip}</span>
      </h1>
      <input
        aria-label="Song name"
        value={title}
        maxLength={80}
        placeholder="Name this song"
        className="h-9 min-w-0 flex-1 rounded-control border border-transparent bg-transparent px-2 text-[15px] text-band-ink placeholder:text-band-muted hover:border-band-edge focus-visible:border-band-ink focus-visible:outline-none pointer-coarse:h-11 lg:max-w-80"
        onChange={(event) => studio.setSong({ title: event.currentTarget.value }, "title")}
        onBlur={() => studio.endGroup()}
      />
      <div className="ml-auto flex shrink-0 items-center gap-1.5">
        <MidiPanel />
        <Button variant="band" className="max-lg:hidden" onClick={exportWav}>
          <AudioLines /> Export WAV
        </Button>
        <Button variant="band" aria-label="Copy a link to this song" onClick={() => void share()}>
          <Link2 /> <span className="max-sm:hidden">Share</span>
        </Button>
        <Menu>
          <MenuTrigger render={<Button variant="band" size="icon" aria-label="More" />}>
            <MoreHorizontal />
          </MenuTrigger>
          <MenuContent align="end">
            <MenuItem onSelect={startNew}>
              <FilePlus /> New song
            </MenuItem>
            <MenuItem onSelect={onOpenFile}>
              <FolderOpen /> Open a song
            </MenuItem>
            <MenuItem onSelect={saveFile}>
              <Save /> Save to a file
            </MenuItem>
            <MenuItem onSelect={exportWav}>
              <AudioLines /> Export WAV
            </MenuItem>
            <MenuSeparator />
            <MenuItem onSelect={onReplayIntro}>
              <Clapperboard /> Watch the intro again
            </MenuItem>
          </MenuContent>
        </Menu>
      </div>
    </header>
  );
}

function getFileName(song: Song) {
  const name = song.title
    .trim()
    .toLowerCase()
    .replaceAll(/[^\p{L}\p{N}]+/gu, "-")
    .replaceAll(/^-|-$/g, "");
  return name === "" ? `ochoit-${song.machine}` : name;
}
