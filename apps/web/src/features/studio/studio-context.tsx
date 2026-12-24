import { getTrack, type MachineSpec, type VoiceSpec } from "@ochoit/engine";
import { createContext, useContext, useEffect, useRef, useSyncExternalStore, type CSSProperties } from "react";

import type { Studio, StudioState } from "./studio";

const StudioContext = createContext<Studio | null>(null);

export const StudioProvider = StudioContext.Provider;

export function useStudio(): Studio {
  const studio = useContext(StudioContext);

  if (studio === null) {
    throw new Error("useStudio needs a StudioProvider above it.");
  }

  return studio;
}

/** `select` must return a value from the state itself, not a new object. */
export function useStudioState<T>(select: (state: StudioState) => T): T {
  const studio = useStudio();
  return useSyncExternalStore(
    studio.subscribe,
    () => select(studio.getState()),
    () => select(studio.getState()),
  );
}

export function useTrack(voiceId: string) {
  return useStudioState((state) => getTrack(state.song, voiceId));
}

export function useSelectedVoice(): VoiceSpec {
  const studio = useStudio();
  return studio.getVoice(useStudioState((state) => state.voiceId));
}

/** Runs on every animation frame, for things that follow the sound and must not re-render React. */
export function useFrame(onFrame: () => void) {
  const latest = useRef(onFrame);

  useEffect(() => {
    latest.current = onFrame;
  });

  useEffect(() => {
    let request = 0;
    const run = () => {
      latest.current();
      request = requestAnimationFrame(run);
    };
    request = requestAnimationFrame(run);
    return () => cancelAnimationFrame(request);
  }, []);
}

/** Sets `--voice`, so everything inside can colour itself as that voice. */
export function getVoiceStyle(spec: MachineSpec, voiceId: string): CSSProperties {
  const index = spec.voices.findIndex((voice) => voice.id === voiceId);
  const style: CSSProperties & { "--voice": string } = { "--voice": `var(--voice-${index + 1})` };
  return style;
}
