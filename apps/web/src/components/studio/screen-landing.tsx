import { useLayoutEffect, useRef } from "react";

const settleMs = 520;
const clearMs = 260;

/**
 * The end of the intro: the chip's face fills the window, then shrinks to become the editor's screen. It covers the
 * page for under a second and never takes a click.
 */
export function ScreenLanding({ target, onDone }: { target: HTMLElement | null; onDone: () => void }) {
  const coverRef = useRef<HTMLDivElement>(null);
  const latestOnDone = useRef(onDone);

  useLayoutEffect(() => {
    latestOnDone.current = onDone;
  });

  useLayoutEffect(() => {
    const cover = coverRef.current;

    if (cover === null || target === null || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      latestOnDone.current();
      return;
    }

    const { top, right, bottom, left } = target.getBoundingClientRect();
    const end = `inset(${top}px ${window.innerWidth - right}px ${Math.max(0, window.innerHeight - bottom)}px ${left}px round 10px)`;
    const settle = cover.animate([{ clipPath: "inset(0px 0px 0px 0px round 0px)" }, { clipPath: end }], {
      duration: settleMs,
      easing: "cubic-bezier(0.65, 0, 0.2, 1)",
      fill: "forwards",
    });
    const clear = cover.animate([{ opacity: 1 }, { opacity: 0 }], {
      delay: settleMs - 60,
      duration: clearMs,
      easing: "ease-out",
      fill: "forwards",
    });
    clear.onfinish = () => latestOnDone.current();

    return () => {
      settle.cancel();
      clear.cancel();
    };
  }, [target]);

  return <div ref={coverRef} aria-hidden className="pointer-events-none fixed inset-0 z-50 bg-screen" />;
}
