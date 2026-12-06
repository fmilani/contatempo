import globalJsdom from "global-jsdom"

// A browser for the tests, jsdom's, the one they were written against: window, document and the DOM
// classes as globals. It loads before the setup, which patches what jsdom lacks, and before
// anything imports React.
globalJsdom(undefined, { url: "http://localhost:3000/", pretendToBeVisual: true })

// Bun has its own AbortController and events, which jsdom's addEventListener refuses: the window's
// own are used instead, as in a browser where there is only one of each.
for (const name of ["AbortController", "AbortSignal", "Event", "EventTarget", "CustomEvent"] as const) {
  ;(globalThis as Record<string, unknown>)[name] = (window as unknown as Record<string, unknown>)[name]
}

// Bun's own navigator has no language; jsdom's says en-US, as a browser would.
Object.defineProperty(globalThis, "navigator", { value: window.navigator, configurable: true })

// React only runs act() checks when told it's in a test.
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
