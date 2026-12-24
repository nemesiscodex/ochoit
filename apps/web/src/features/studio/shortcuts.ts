import { getPitchForMidiNote } from "@ochoit/engine";
import { useEffect } from "react";

import type { Studio } from "./studio";

/** The piano laid over the letter keys, by key position so it works on any layout. Values are semitones. */
export const letterKeys: readonly { code: string; label: string }[] = [
  { code: "KeyA", label: "A" },
  { code: "KeyW", label: "W" },
  { code: "KeyS", label: "S" },
  { code: "KeyE", label: "E" },
  { code: "KeyD", label: "D" },
  { code: "KeyF", label: "F" },
  { code: "KeyT", label: "T" },
  { code: "KeyG", label: "G" },
  { code: "KeyY", label: "Y" },
  { code: "KeyH", label: "H" },
  { code: "KeyU", label: "U" },
  { code: "KeyJ", label: "J" },
  { code: "KeyK", label: "K" },
  { code: "KeyO", label: "O" },
  { code: "KeyL", label: "L" },
  { code: "KeyP", label: "P" },
];

const defaultOctave = 4;

/** The MIDI note under a letter key. Row voices count from their first row. */
export function getKeyboardNote(studio: Studio, semitone: number) {
  const { octave, voiceId } = studio.getState();
  const { keys } = studio.getVoice(voiceId);
  return keys.kind === "notes" ? (octave + 1) * 12 + semitone : keys.midiBase + (octave - defaultOctave) * 12 + semitone;
}

function isTyping(target: EventTarget | null) {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || target.matches("input:not([type=range]):not([type=file]), textarea, select"))
  );
}

function isInDialog(target: EventTarget | null) {
  return target instanceof Element && target.closest("dialog, [role=dialog], [role=menu]") !== null;
}

export function useStudioShortcuts(studio: Studio) {
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      // macOS never reports letting go of a letter while Command is down.
      if (event.key === "Meta") {
        studio.releaseAll();
      }

      if (isTyping(event.target) || isInDialog(event.target)) {
        return;
      }

      if (event.metaKey || event.ctrlKey) {
        runCommand(studio, event);
        return;
      }

      const semitone = letterKeys.findIndex((key) => key.code === event.code);

      if (semitone !== -1 && !event.altKey) {
        if (!event.repeat) {
          const { voiceId } = studio.getState();
          const pitch = getPitchForMidiNote(studio.getVoice(voiceId), getKeyboardNote(studio, semitone));

          if (pitch !== null) {
            studio.pressKey(event.code, voiceId, pitch, null, event.timeStamp);
          }
        }

        return;
      }

      if (event.repeat || event.altKey) {
        return;
      }

      const voice = studio.spec.voices[Number(event.key) - 1];

      if (voice !== undefined) {
        studio.selectVoice(voice.id);
        return;
      }

      switch (event.code) {
        case "Space":
          // A focused button would also be pressed by this key.
          event.preventDefault();
          void studio.togglePlay();
          return;
        case "KeyR":
          void studio.toggleRecord();
          return;
        case "KeyZ":
          studio.setOctave(studio.getState().octave - 1);
          return;
        case "KeyX":
          studio.setOctave(studio.getState().octave + 1);
          return;
        case "Backspace":
        case "Delete":
          studio.deleteSelected();
          return;
        case "Escape":
          studio.select([]);
      }
    }

    function handleKeyUp(event: KeyboardEvent) {
      studio.releaseKey(event.code, event.timeStamp);

      if (event.code === "Space" && !isTyping(event.target) && !isInDialog(event.target)) {
        event.preventDefault();
      }
    }

    // A key let go in another window never tells this one.
    function handleBlur() {
      studio.releaseAll();
    }

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);
    window.addEventListener("blur", handleBlur);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
      window.removeEventListener("blur", handleBlur);
    };
  }, [studio]);
}

function runCommand(studio: Studio, event: KeyboardEvent) {
  const commands: Record<string, () => void> = {
    z: () => (event.shiftKey ? studio.redo() : studio.undo()),
    y: () => studio.redo(),
    a: () => studio.selectAll(),
    d: () => studio.repeatSelected(),
  };
  const command = commands[event.key.toLowerCase()];

  if (command !== undefined) {
    event.preventDefault();
    command();
  }
}
