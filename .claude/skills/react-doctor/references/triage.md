# Triage notes for common React Doctor rules

Verdicts are defaults; the code at the flagged location always wins.

## Usually real — fix

| Rule                                                                                                                                           | Why it matters                                                                      | Typical fix                                                         |
| ---------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| `button-has-type`                                                                                                                              | A `<button>` inside a `<form>` defaults to `submit`.                                | `type="button"` (or `"submit"` where intended).                     |
| `no-loading-flag-reset-outside-finally`                                                                                                        | A reject skips `setLoading(false)`: the spinner never stops.                        | Move the reset into `finally`.                                      |
| `no-enter-submit-without-ime-composition-guard`                                                                                                | Enter while picking a CJK candidate submits half-typed text.                        | `if (e.nativeEvent.isComposing) return;` first.                     |
| `html-label-has-single-control`                                                                                                                | A label can name only one control.                                                  | Split labels or use `fieldset`/`legend`.                            |
| `effect-needs-cleanup`, `effect-listener-cleanup-*`, `effect-observer-needs-disconnect`, `effect-raf-loop-needs-cancel`, `debounce-no-cleanup` | Leaks and handlers firing after unmount.                                            | Return a cleanup that undoes exactly what the effect set up.        |
| `no-fetch-in-effect`, `query-no-query-in-effect`, `tanstack-start-no-useeffect-fetch`                                                          | Races, double fetches, no caching.                                                  | Use the project's data layer (`useQuery` + existing query options). |
| `no-derived-state`, `no-derived-state-effect`, `no-derived-useState`                                                                           | Copying props/state into state goes stale and adds renders.                         | Compute during render; `useMemo` only if expensive.                 |
| `no-effect-chain`                                                                                                                              | An effect sets state that triggers another effect: extra renders, fragile ordering. | Compute in render, or set all related state in the event handler.   |
| `query-mutation-missing-invalidation`                                                                                                          | The UI shows stale data after a mutation.                                           | Invalidate the affected query keys in `onSuccess`/`onSettled`.      |
| `query-floating-mutate-async`                                                                                                                  | Unhandled rejection.                                                                | `await` inside `try`, or use `mutate` with `onError`.               |
| `exhaustive-deps`, `rules-of-hooks`                                                                                                            | Stale closures and broken hook order.                                               | Fix the deps or the structure; never silence these.                 |
| `no-transition-all`                                                                                                                            | Animates layout properties and focus rings: jank.                                   | `transition-colors` / `-opacity` / `-transform`.                    |
| `alt-text`, `control-has-associated-label`, `dialog-has-accessible-name`, `anchor-*`                                                           | Screen-reader users get nothing.                                                    | Add the label, alt text or accessible name.                         |
| `dangerous-html-sink`, `auth-token-in-web-storage`, `artifact-secret-leak`                                                                     | Security.                                                                           | Fix, or explain exactly why the input is trusted.                   |

## Depends on context — check first

| Rule                                                                                                         | Real when                                                                                  | Noise when                                                                                                                    |
| ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------- |
| `jsx-no-new-function-as-prop`, `jsx-no-new-object-as-prop`, `jsx-no-new-array-as-prop`, `jsx-no-jsx-as-prop` | The child is `memo`-wrapped, or the prop lands in a hook dependency array.                 | The child is a DOM element or an unmemoized component, or React Compiler is on. Usually the biggest group, and usually noise. |
| `js-set-map-lookups`                                                                                         | The lists can grow large (hundreds+).                                                      | Small fixed lists. A `Set` is still a cheap fix if it reads clearly.                                                          |
| `no-autofocus`                                                                                               | Focus moves on page load.                                                                  | Focus moves inside a dialog or sheet that the user just opened, which is expected behavior.                                   |
| `only-export-components`                                                                                     | A plain component file also exports helpers or constants: Fast Refresh does a full reload. | Router route files must export `Route`/`loader`. That is expected.                                                            |

## SSR-only: not applicable in a client-only SPA

`no-unguarded-browser-global-in-render-or-hook-init`, `no-unguarded-browser-global-at-module-scope`, `no-locale-format-in-render`, and any finding whose message mentions hydration or server render. These matter only when the app renders on a server (Next.js, TanStack Start, Remix, `renderToString`). A Vite SPA that mounts with `createRoot` never runs this code on a server.

## Real but large — defer unless asked

`no-giant-component`, `no-high-complexity-react-function`, `duplicate-jsx-subtree`, `circular-dependency`. Name the component and suggest where to split it (for example "extract the participants editor and the items table from `SplitPage`"). Don't do the refactor during an audit pass.
