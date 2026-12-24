import { useRef } from "react";

import { useFrame, useStudio } from "@/features/studio/studio-context";

/** The bytes in the chip's registers now. Every sound in the editor is only these numbers changing. */
export function RegisterStrip() {
  const studio = useStudio();
  const { base, count } = studio.spec.registers;
  const cellsRef = useRef<HTMLDivElement>(null);
  const shown = useRef(new Uint8Array(count));
  const litUntil = useRef(new Float64Array(count));

  useFrame(() => {
    const registers = studio.report?.registers;
    const cells = cellsRef.current?.children;

    if (registers === undefined || cells === undefined) {
      return;
    }

    const now = performance.now();

    for (let index = 0; index < count; index += 1) {
      const cell = cells[index];
      const value = registers[index] ?? 0;

      if (!(cell instanceof HTMLElement)) {
        continue;
      }

      if (value !== shown.current[index]) {
        shown.current[index] = value;
        litUntil.current[index] = now + 160;
        cell.textContent = toHex(value, 2);
        cell.dataset.lit = "";
      } else if (cell.dataset.lit !== undefined && now > litUntil.current[index]!) {
        delete cell.dataset.lit;
      }
    }
  });

  return (
    <div
      aria-hidden
      title="The chip's sound registers"
      className="flex h-6 items-center gap-3 overflow-hidden border-t border-screen-line-strong px-3 font-mono text-[11px] text-screen-muted max-lg:hidden"
    >
      <span className="font-label text-[10px]">${toHex(base, 4)}</span>
      <div ref={cellsRef} className="flex gap-1.5">
        {Array.from({ length: count }, (_, index) => (
          <span key={index} className="rounded-[2px] px-0.5 data-lit:bg-screen-ink data-lit:text-screen">
            00
          </span>
        ))}
      </div>
    </div>
  );
}

function toHex(value: number, digits: number) {
  return value.toString(16).toUpperCase().padStart(digits, "0");
}
