import type { StudioReport } from "@ochoit/engine/web";
import { useRef } from "react";

import { useFrame, useStudio } from "@/features/studio/studio-context";

const shownSamples = 512;

/** The voice's own output, straight from the chip, drawn like an oscilloscope. */
export function Scope({ voiceIndex, className }: { voiceIndex: number; className?: string }) {
  const studio = useStudio();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawn = useRef<{ report: StudioReport | null; width: number }>({ report: null, width: 0 });

  useFrame(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");

    if (!canvas || !context) {
      return;
    }

    const { report } = studio;
    const width = Math.round(canvas.clientWidth * devicePixelRatio);
    const height = Math.round(canvas.clientHeight * devicePixelRatio);

    if (width === 0 || (drawn.current.report === report && drawn.current.width === width)) {
      return;
    }

    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }

    drawn.current = { report, width };
    context.clearRect(0, 0, width, height);
    context.strokeStyle = getComputedStyle(canvas).color;
    context.lineWidth = 1.5 * devicePixelRatio;
    context.lineJoin = "round";
    context.beginPath();

    const samples = report?.scopes[voiceIndex];
    const start = samples === undefined ? 0 : findTrigger(samples);
    const margin = 3 * devicePixelRatio;

    for (let x = 0; x <= width; x += 1) {
      const value = samples?.[start + Math.floor((x / width) * (shownSamples - 1))] ?? 0;
      const y = height - margin - value * (height - margin * 2);

      if (x === 0) {
        context.moveTo(x, y);
      } else {
        context.lineTo(x, y);
      }
    }

    context.stroke();
  });

  return <canvas ref={canvasRef} aria-hidden className={className} />;
}

/** Starts the trace where the wave rises through its middle, so a steady note stands still. */
export function findTrigger(samples: Float32Array) {
  const end = samples.length - shownSamples;
  let low = Infinity;
  let high = -Infinity;

  for (const value of samples) {
    low = Math.min(low, value);
    high = Math.max(high, value);
  }

  const middle = (low + high) / 2;

  for (let index = 1; index < end; index += 1) {
    if (samples[index - 1]! <= middle && samples[index]! > middle) {
      return index;
    }
  }

  return end;
}
