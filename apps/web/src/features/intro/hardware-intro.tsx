import type { MachineId } from "@ochoit/engine";
import { Button } from "@ochoit/ui/components/button";
import { useEffect, useRef, useState } from "react";
import type { IntroScene } from "./scene";

const SKIP_KEYS = new Set(["Escape", "Enter", " "]);
/** A hidden tab or a stalled frame pauses the film instead of jumping it ahead. */
const LONGEST_STEP = 0.1;

export function HardwareIntro({ machineId, onDone }: { machineId: MachineId; onDone: () => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const skipRef = useRef<HTMLButtonElement>(null);
  const isDone = useRef(false);
  const latestOnDone = useRef(onDone);
  const [isPlaying, setPlaying] = useState(false);

  useEffect(() => {
    latestOnDone.current = onDone;
  }, [onDone]);

  function finish() {
    if (!isDone.current) {
      isDone.current = true;
      latestOnDone.current();
    }
  }

  useEffect(() => {
    const canvas = canvasRef.current;

    if (canvas === null || isDone.current) {
      return;
    }

    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      finish();
      return;
    }

    let isUnmounted = false;
    let scene: IntroScene | undefined;
    let frame = 0;

    const fit = () => scene?.resize(canvas.clientWidth, canvas.clientHeight, window.devicePixelRatio);

    const play = (film: IntroScene) => {
      let elapsed = 0;
      let last: number | undefined;

      const tick = (now: number) => {
        elapsed += Math.min(LONGEST_STEP, (now - (last ?? now)) / 1000);
        last = now;

        try {
          film.seek(elapsed);
        } catch {
          finish();
          return;
        }

        if (elapsed >= film.duration) {
          finish();
        } else {
          frame = requestAnimationFrame(tick);
        }
      };

      frame = requestAnimationFrame(tick);
    };

    void import("./scene")
      .then(async ({ createIntroScene }) => {
        if (isUnmounted) {
          return;
        }

        scene = createIntroScene(canvas, machineId);
        await scene.ready;

        if (isUnmounted) {
          return;
        }

        fit();
        window.addEventListener("resize", fit);
        canvas.addEventListener("webglcontextlost", finish);
        setPlaying(true);
        play(scene);
      })
      .catch(finish);

    return () => {
      isUnmounted = true;
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", fit);
      canvas.removeEventListener("webglcontextlost", finish);
      scene?.dispose();
    };
  }, [machineId]);

  useEffect(() => {
    const cameFrom = document.activeElement;
    skipRef.current?.focus({ preventScroll: true });

    return () => {
      if (cameFrom instanceof HTMLElement && cameFrom.isConnected) {
        cameFrom.focus({ preventScroll: true });
      }
    };
  }, []);

  useEffect(() => {
    // Captured on the window so the editor's own shortcuts, such as Space to play, never see the key.
    const onKeyDown = (event: KeyboardEvent) => {
      if (SKIP_KEYS.has(event.key)) {
        event.preventDefault();
        event.stopPropagation();
        // The key that opened the intro may still be held down.
        if (!event.repeat) {
          finish();
        }
      } else if (event.key === "Tab") {
        event.preventDefault();
        skipRef.current?.focus();
      }
    };

    window.addEventListener("keydown", onKeyDown, { capture: true });

    return () => window.removeEventListener("keydown", onKeyDown, { capture: true });
  }, []);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Hardware intro"
      className="fixed inset-0 z-50 cursor-pointer overflow-hidden bg-shop"
      onClick={finish}
    >
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className={`block size-full transition-opacity duration-300 ${isPlaying ? "opacity-100" : "opacity-0"}`}
      />
      <Button
        ref={skipRef}
        variant="band"
        size="lg"
        className="absolute right-[max(1rem,env(safe-area-inset-right))] bottom-[max(1rem,env(safe-area-inset-bottom))]"
        onClick={finish}
      >
        Skip
      </Button>
    </div>
  );
}
