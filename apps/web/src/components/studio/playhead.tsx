import { getSongUnits } from "@ochoit/engine";
import { cn } from "@ochoit/ui/lib/utils";
import { useRef } from "react";

import { useFrame, useStudio } from "@/features/studio/studio-context";

/** A line at the position you hear now. Its parent must be as wide as the whole loop. */
export function Playhead({ className, onMove }: { className?: string; onMove?: (line: HTMLElement) => void }) {
  const studio = useStudio();
  const lineRef = useRef<HTMLDivElement>(null);

  useFrame(() => {
    const line = lineRef.current;

    if (line === null) {
      return;
    }

    const position = studio.getPlayhead();
    line.hidden = position === null || position < 0;

    if (position !== null && position >= 0) {
      line.style.left = `${(position / getSongUnits(studio.getState().song)) * 100}%`;
      onMove?.(line);
    }
  });

  return (
    <div
      ref={lineRef}
      hidden
      aria-hidden
      className={cn("pointer-events-none absolute inset-y-0 z-20 -ml-px w-0.5 bg-playhead", className)}
    />
  );
}
