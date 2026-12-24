import { Button } from "@ochoit/ui/components/button";
import { Popover, PopoverContent, PopoverDescription, PopoverTitle, PopoverTrigger } from "@ochoit/ui/components/popover";
import { SegmentedControl, SegmentedControlItem } from "@ochoit/ui/components/segmented-control";
import { cn } from "@ochoit/ui/lib/utils";
import { KeyboardMusic } from "lucide-react";

import type { MidiState } from "@/features/midi/midi-input";
import type { MidiRouting } from "@/features/studio/studio";
import { useStudio, useStudioState } from "@/features/studio/studio-context";

export function MidiPanel() {
  const studio = useStudio();
  const midi = useStudioState((state) => state.midi);
  const routing = useStudioState((state) => state.midiRouting);
  const { voices } = studio.spec;
  const drums = voices.find((voice) => voice.keys.kind === "rows");
  const isReady = midi.status === "on" && midi.devices.length > 0;

  return (
    <Popover>
      <PopoverTrigger render={<Button variant="band" />}>
        <KeyboardMusic />
        <span className="max-w-40 truncate max-md:sr-only">{isReady ? midi.devices[0] : "MIDI keyboard"}</span>
        <span aria-hidden className={cn("size-2 rounded-full", isReady ? "bg-go" : "bg-band-edge")} />
      </PopoverTrigger>
      <PopoverContent align="end" className="flex w-80 flex-col gap-3 p-4">
        <div>
          <PopoverTitle>MIDI keyboard</PopoverTitle>
          <PopoverDescription className="mt-1.5 text-[13px]">{describeMidi(midi)}</PopoverDescription>
        </div>
        {midi.status === "off" || midi.status === "asking" || midi.status === "blocked" ? (
          <Button variant="primary" onClick={() => studio.connectMidi()}>
            {midi.status === "blocked" ? "Try again" : "Connect"}
          </Button>
        ) : null}
        {midi.status === "on" ? (
          <>
            <ul className="flex flex-col gap-1">
              {midi.devices.map((device, index) => (
                <li key={`${device}-${index}`} className="flex items-center gap-2 text-sm font-medium">
                  <span aria-hidden className="size-2 shrink-0 rounded-full border border-go-edge bg-go" />
                  <span className="truncate">{device}</span>
                </li>
              ))}
            </ul>
            <div className="flex flex-col gap-1.5">
              <span className="text-[13px] font-medium text-ink-muted">The keys play</span>
              <SegmentedControl
                aria-label="The keys play"
                value={routing}
                onValueChange={(value) => studio.setMidiRouting(value as MidiRouting)}
                className="flex w-full"
              >
                <SegmentedControlItem value="selected" className="flex-1">
                  Selected voice
                </SegmentedControlItem>
                <SegmentedControlItem value="channels" className="flex-1">
                  One per channel
                </SegmentedControlItem>
              </SegmentedControl>
              <p className="text-xs text-pretty text-ink-muted">
                {routing === "selected"
                  ? "Pick a voice and play it."
                  : `${voices.slice(0, 2).map((voice, index) => `Channel ${index + 1} plays ${voice.name}.`).join(" ")} And so on.`}{" "}
                {drums === undefined ? null : `Pads on channel 10 always play ${drums.name}. `}The pitch wheel bends, the pedal holds, and how hard you play sets the
                volume.
              </p>
            </div>
          </>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}

function describeMidi({ status, devices }: MidiState) {
  switch (status) {
    case "off":
    case "asking":
      return "Play the chip from a real keyboard. Your browser asks for permission once.";
    case "blocked":
      return "The browser is blocking MIDI. Allow MIDI devices for this site from the address bar, then try again.";
    case "unsupported":
      return "This browser has no MIDI. Chrome, Edge and Firefox do.";
    case "on":
      return devices.length === 0 ? "Ready. Plug in a keyboard and it shows up here." : "Connected. Play something.";
  }
}
