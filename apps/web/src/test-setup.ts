// jsdom lacks the top-layer and animation APIs UI SDK popups call. These stubs
// let popups render in tests; real popup behavior is checked in a browser.
HTMLElement.prototype.showPopover ??= function showPopover() {};
HTMLElement.prototype.hidePopover ??= function hidePopover() {};
HTMLElement.prototype.togglePopover ??= function togglePopover() {
  return true;
};
Element.prototype.getAnimations ??= () => [];
Element.prototype.scrollIntoView ??= function scrollIntoView() {};

// Newer Node versions define a `localStorage` of their own that hides jsdom's and holds nothing.
if (globalThis.localStorage === undefined) {
  const values = new Map<string, string>();
  const storage: Storage = {
    get length() {
      return values.size;
    },
    clear: () => values.clear(),
    getItem: (key) => values.get(key) ?? null,
    key: (index) => [...values.keys()][index] ?? null,
    removeItem: (key) => values.delete(key),
    setItem: (key, value) => values.set(key, String(value)),
  };
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: storage });
}

globalThis.ResizeObserver ??= class ResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
};

document.head.append(
  Object.assign(document.createElement("style"), {
    textContent: "[popover] { display: block !important }",
  }),
);
