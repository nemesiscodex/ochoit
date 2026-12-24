import type { MachineId } from "@ochoit/engine";
import { useLayoutEffect } from "react";

/** Dresses the whole page as a machine, including dialogs and toasts, which sit outside the page's own tree. */
export function useMachineTheme(machineId: MachineId) {
  useLayoutEffect(() => {
    document.documentElement.dataset.machine = machineId;
    const themeColor = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    const previous = themeColor?.content;

    if (themeColor !== null) {
      themeColor.content = getComputedStyle(document.documentElement).getPropertyValue("--band").trim();
    }

    return () => {
      delete document.documentElement.dataset.machine;

      if (themeColor !== null && previous !== undefined) {
        themeColor.content = previous;
      }
    };
  }, [machineId]);
}
