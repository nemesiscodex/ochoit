import { getMachine, parseSongText, type Song } from "@ochoit/engine";
import { Button } from "@ochoit/ui/components/button";
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@ochoit/ui/components/dialog";
import { Field, FieldError, FieldLabel } from "@ochoit/ui/components/field";
import { Textarea } from "@ochoit/ui/components/input";
import { FolderOpen, X } from "lucide-react";
import { useRef, useState } from "react";

import { presentations } from "@/features/machines/presentation";
import { useStudio } from "@/features/studio/studio-context";

type DialogProps = { open: boolean; onOpenChange: (open: boolean) => void; onOpenSong: (song: Song) => void };

export function ExamplesDialog({ open, onOpenChange, onOpenSong }: DialogProps) {
  const studio = useStudio();

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <div>
            <DialogTitle>Examples for the {studio.spec.name}</DialogTitle>
            <DialogDescription>Opening one replaces your song. Undo brings yours back.</DialogDescription>
          </div>
          <CloseButton />
        </DialogHeader>
        <DialogBody className="p-0">
          <ul className="divide-y divide-line">
            {presentations[studio.machineId].examples.map((example) => (
              <li key={example.id}>
                <button
                  type="button"
                  className="block w-full cursor-pointer px-5 py-3.5 text-left outline-offset-[-2px] hover:bg-surface-2"
                  onClick={() => {
                    onOpenSong(example.load());
                    onOpenChange(false);
                  }}
                >
                  <span className="font-display text-[20px] leading-tight font-semibold">{example.title}</span>
                  <span className="ml-2 text-[13px] text-ink-muted">{example.author}</span>
                  <span className="mt-0.5 block text-sm text-pretty text-ink-muted">{example.about}</span>
                </button>
              </li>
            ))}
          </ul>
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}

export function OpenSongDialog({ open, onOpenChange, onOpenSong }: DialogProps) {
  const studio = useStudio();
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  function openText(source: string) {
    try {
      const song = parseSongText(source);

      if (song.machine !== studio.machineId) {
        const { name } = getMachine(song.machine).spec;
        throw new Error(`This song is for the ${name}. Open the ${name} first.`);
      }

      onOpenSong(song);
      setText("");
      setError(null);
      onOpenChange(false);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "This is not an Ochoit song.");
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[min(32rem,calc(100vw-2rem))]">
        <DialogHeader>
          <div>
            <DialogTitle>Open a song</DialogTitle>
            <DialogDescription>A saved file, a shared link, or song text from the first Ochoit.</DialogDescription>
          </div>
          <CloseButton />
        </DialogHeader>
        <DialogBody>
          <Field invalid={error !== null}>
            <FieldLabel>Paste a link or song text</FieldLabel>
            <Textarea
              value={text}
              rows={5}
              spellCheck={false}
              onChange={(event) => {
                setText(event.currentTarget.value);
                setError(null);
              }}
            />
            {error === null ? null : <FieldError>{error}</FieldError>}
          </Field>
        </DialogBody>
        <DialogFooter>
          <Button onClick={() => fileRef.current?.click()}>
            <FolderOpen /> Choose a file
          </Button>
          <Button variant="primary" disabled={text.trim() === ""} onClick={() => openText(text)}>
            Open
          </Button>
          <input
            ref={fileRef}
            type="file"
            accept=".json,.txt,application/json,text/plain"
            hidden
            aria-label="Choose a song file"
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = "";
              void file?.text().then(openText);
            }}
          />
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function CloseButton() {
  return (
    <DialogClose render={<Button variant="ghost" size="icon" aria-label="Close" className="-mt-1 -mr-2" />}>
      <X />
    </DialogClose>
  );
}
