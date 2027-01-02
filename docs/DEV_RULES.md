# JivanOS Engineering & Safety Rules

## 1. Protected Areas
Never change unless a task explicitly instructs otherwise:
- **Timeline / Calendar**: shapes, colors, layout options (`soft`, `minimal`, `split`, etc.).
- **Tags & Work Sections**: codes, colors, and boxes.
- **Notification Logic**: actions, channels, payload fields, and `Done` / `Taken` / `Snooze` / `Skip` behaviors.
- **Chrome & Identity**: left panel and clock colors, storage key names, `appId`, and app signing configuration.

## 2. Data Safety
- Never delete or modify existing user data automatically.
- Any destructive or migrating action must first take a snapshot (`savePreUpdateSnapshot`) and remain undoable.
- Store new data only in new storage keys or additive optional fields.
- All schema or data migrations must go exclusively through `src/utils/dataMigrations.ts`.

## 3. Refactors & Behavior Preservation
- Refactors must be strictly behavior-preserving.
- Write a golden-master comparison test (old vs new behavior) BEFORE replacing existing logic.

## 4. Performance
- Performance changes require recorded before/after measurements from the performance harness.
- Revert immediately if no measurable gain is achieved.
- **Permanent Speed Pass Budgets** (enforced by `src/__tests__/perf/speedPassBench.test.tsx` & `src/__tests__/perf/bundleBudget.test.ts`):
  - 5k-task list DOM cap: `<= 160` rows mounted on Today initial paint, `<= 80` rows on All tab (progressive windowing).
  - 5k-task latency guards: mount `< 4000ms`, search `< 700ms`, All-tab switch `< 2000ms`, single toggle `< 500ms`, storage flush `< 250ms`.
  - Production bundle byte budgets (binary KiB = 1024 B, measured + 10%, enforced by `scripts/checkBundleBudget.mjs` & `src/__tests__/perf/bundleBudget.test.ts`): entry chunk `<= 988 KiB` raw / `<= 272 KiB` gzip; total initial JS+CSS `<= 434 KiB` gzip; largest lazy chunk `<= 131 KiB` gzip; service worker precache `<= 48 KiB` raw. Keep `SettingsManager`, `NotificationDrawer`, `TaskFormModal`, `ActivityManager`, `ScheduleEventModal`, `vendor-firebase`, `GoogleDriveProvider`, `DropboxProvider`, `MEGASyncProvider`, and `quotesData` split out (and never preloaded in `index.html`).
  - Zero `recharts`, `megajs`, `@google/genai`, `sampleData`, `BackupSyncScreen`, `firebase`, `quotesData`, `MEGASyncProvider`, or `DevPerfOverlay` in the main entry chunk.

## 5. Native (Java / Kotlin)
- Keep changes minimal, additive, wrapped in `try/catch`, and guarded by explicit Android API-level checks.
- `javac` is not available in this environment; perform a strict line-by-line import and type audit on every native change.

## 6. Security, Privacy & Dependencies
- Never log secrets, OAuth/auth tokens, PINs, or user task/journal text.
- Do not add new runtime dependencies without a clear, verified need (`devDependencies` for tests are acceptable).
- Keep `package.json`, `package-lock.json`, and `bun.lock` completely consistent.

## 7. UI & Accessibility
- Interactive touch targets must be `>= 44px`.
- Maintain readable text/background contrast across themes.
- Respect `prefers-reduced-motion`, animate only `transform` and `opacity`, and ensure animations never block user input.

## 8. Workflow & Verification
- Every completed part must end with:
  1. `npm run selfcheck` passing green (`tsc --noEmit && vitest run && vite build`).
  2. A concise `docs/PROGRESS.md` entry (`<= 10` lines appended).
  3. Final chat reply of `<= 5` lines.
- If a fix fails after 3 attempts, revert that change and log it under `BLOCKED` in `docs/PROGRESS.md`.

## 9. UI LAYOUT RULES
All later parts must obey:
- **TWO ADD PATHS PER MAIN PAGE**: Every main page has exactly TWO add paths: (1) one icon-only `+` in the page toolbar/header (same slot and style on every page, `data-testid="add-entry"`), and (2) the universal FAB (`data-testid="fab-add"`). NOTHING ELSE that creates a new item may appear inside a card, hero/summary card, list section, or empty state.
- **PAGE-LEVEL ADD ICONS ARE ICON-ONLY**: `Plus` icon, no visible text, `aria-label` (e.g. `"Add habit"`), `title`, `>=44x44 px` hit area, tiny `haptics.select()`.
- **ALLOWED EXCEPTIONS**: (1) buttons inside forms/sheets (`Save`, `Add`, `Done`, add subtask, add checklist item, add routine step, add alarm/time), (2) items of the universal add menu, and (3) context-adding buttons that pre-fill something different from the toolbar `+` (e.g. add to THIS Kanban column/quadrant/routine). Context adds must be icon-only, small (`data-testid="add-context"`), and must not duplicate the toolbar `+` without pre-filling context.
- **EMPTY STATES ARE HINT TEXT ONLY**: Show a short hint text (e.g. `"Tap + to add a habit"`), never a button that creates a new item.
- **SUMMARY/HERO CARDS ARE COMPACT**: At most ~80-96 px tall on a 390 px wide phone, padding `12px 14px`, big number ~28px, label ~11px uppercase, one row of small chips, a `4 px` progress bar, gaps `8px`. The shared `HeroNumber` primitive defaults to this compact variant.
- **TOOLBAR SLOTS**: Each main page has ONE toolbar row. Right-aligned icon-only controls in this fixed order: Search, Filter, (page-specific extras such as bulk-select), then Add (`+`) last. All share `44x44 px` hit area, same icon size, instant `:active` feedback, and `haptics.select()`. Search and Filter live in the toolbar, never in a second row of chips.
- **ACTIVE STATE ON ICONS**: Search shows a highlighted ring while a query is active or the search bar is open; Filter shows a small dot badge while any non-default filter is active. No text.
- **FILTER CHIPS ARE ICON-ONLY**: Chips that show icon + label (+ count) become icon-only. The SELECTED chip expands to show icon + name + count; all others show only the icon. Every chip has `aria-label` (name and count), a `44 px` hit area, and a tooltip with name + count on long-press (400 ms). Text-only action chips stay text. The label fades in (opacity only); do not animate width or height.
- **LIST CARDS**: Every row of the same list type uses ONE shared card class (`.ui-list-card`) with ONE border style controlled by `--task-card-border-style: solid`. Differences between items (priority, overdue, recurring, reminder, time block, selected, expanded) are shown only by the left status circle, small chips/icons, and subtle background tint, never by switching between dashed and solid borders. Dashed "stitch" is reserved for chips, buttons, and divider lines.
- **PRIORITY LABELS & COLOURS**: priority labels and colours come only from the shared level map (`src/ui/levelScale.ts` + `--level-{1..4}-*` CSS tokens); never hardcode duplicate priority words or hex values in components or word-based exports.
- **CARD TAP REGIONS**: title opens the popup, everything else toggles the dropdown (non-interactive chips, overdue mark, progress bar, date, icons, chevron, empty card space). Interactive controls inside a card stop propagation and trigger neither.

## 10. Motion Guide
Use the shared zero-dependency WAAPI + CSS kit (`src/ui/motion.ts`, `src/ui/MotionPrimitives.tsx`, and `:root` tokens in `src/index.css`) — never add animation libraries (`framer-motion`, GSAP, Motion, Auto-Animate, Lenis).
- **Tokens (N+32 / N+33)**: `--motion-press: 120ms`, `--motion-press-release: 240ms`, `--motion-fast: 240ms`, `--motion-base: 340ms`, `--motion-slow: 420ms`, `--motion-sheet: 460ms`. Durations stay capped at `<= 480ms` (`Slow-mo x3` diagnostic mode excepted): `popover` `280/240ms` (`cubic-bezier(0.4, 0, 0.2, 1)` + 4-stop fade), `card`/`section` `380/380ms` (`300ms` Quick floor, `480ms` cap, `cubic-bezier(0.4, 0, 0.2, 1)`), `sheet`/`drawer` `460/440ms`, `dialog` `320/300ms`, `tab` `340/340ms` (`tabOverlapExitFactor: 1.0`), `row` `300/300ms`, `toast` `240/240ms`, `completion pop` `280ms`. Scaled exits clamp to `>= 200ms` (even at Quick `0.8x`).
- **In-Flow Card/Accordion Expand & Collapse (N+33 A1)**:
  - `useOnePieceExpand` + `SmoothCollapse` use an in-flow CSS Grid transition (`grid-template-rows: 0fr <-> 1fr` on `root`, `overflow: hidden; min-height: 0; contain: layout paint style` on `inner`) detected once at startup (`getExpandMode(): 'grid' | 'fallback'`). Zero ghost clones or sibling FLIP transforms on `'grid'`.
  - Opacity fades asymmetrically: collapse `1 -> 0` over the first `55%` (`0ms` delay) while height continues shrinking through `100%`; expand `0 -> 1` over the last `70%` (`30%` delay) as the box opens.
  - Closing bodies freeze their mounted snapshot via `FrozenCollapseContent`, mark `inert` + `aria-hidden="true"`, request child popovers to close BEFORE setting `inert`, preserve N+2 single-start/single-end toggle-pin scroll stability, and settle/unmount ONLY on `transitionend` (`grid-template-rows`), `transitioncancel`, or `dur + 100ms` fallback. Mid-close re-open retargets smoothly without duplicate bodies.
- **Visible-Span & Symmetric Exits (N+32 H1 & N+33 A3)**:
  - Computed once at module load: WAAPI **exit** curves must have visible span `>= 0.55` (4-stop `POPOVER_EXIT_FRAMES` uses `cubic-bezier(0.4, 0, 0.2, 1)` with span `>= 0.55`); every **enter** curve `>= 0.40`. Grid transitions use `cubic-bezier(0.4, 0, 0.2, 1)` (`>= 0.45`) and are checked for **`CLOSED-FIRST`** (`bodyHeight16ms < 0.90`).
  - Never use front-loaded `linear()` springs or `ease-out` on exits.
- **Reduced motion & Instant rule (N+32 H3)**:
  - When `prefers-reduced-motion: reduce` or `Animations: Reduced` is active, both enter and close play a **`220ms` opacity-only fade** (`660ms` under Slow-mo x3; `grid-template-rows` uses `220ms` fade). Only `Animations: Off` (or `document.hidden`) is instant.
- **Exit animations, Popovers & Presence Hold (N+31 & N+33 A3)**:
  - Always use `<Presence>`, `usePresence`, `<SmoothCollapse>`, or `<AnchoredPopover>` with a stable diagnostic `path` to unmount any dialog, sheet, menu, popover, toast, or conditional panel/row. Escape hatch: `// no-exit-animation: <reason>`.
  - State/data commits happen immediately on tap; `AnchoredPopover` freezes its closing option snapshot in both controlled and imperative modes, updates trigger labels immediately, and calls `hidePopover()` only when the exit finishes or cancels.
  - Dev/test/CI runs `startExitSafetyNet` (`src/ui/exitSafetyNet.ts`) to warn `EXIT-MISSING:` on bare removals; stripped in production.
- **Shared Closing Registry & Post-close Deferral (N+32 H6 & N+33 A2)**:
  - Active card/row/popover closes register in `src/ui/closingRegistry.ts`. List-level re-sort/re-filter/recount, storage flushes (`AppContext`), and card-internal selection commits (`commitSelectionAfterClose`) queue into `closingRegistry` while a close is active and flush ONCE at transition end (or `>= 70%`) inside `startTransition` in scheduler-yielded `<= 4ms` chunks while holding `centralScheduler` interaction lock until `+50ms` after exit ends.
- **Adaptive Guard & Diagnostics (N+32 H4 & N+33 A5)**:
  - Respect `Animations: Full / Reduced / Off` (`jivanos_animations_mode_v1`), `Animation speed: Quick 0.8x / Normal 1x / Relaxed 1.25x` (`jivanos_animations_speed_v1`), `prefers-reduced-motion`, and `document.hidden`. Concurrency cap is `24`.
  - Adaptive guard ignores the **first 3 interactions after startup**, any interaction where `document.hidden` is true, and any interaction while Motion Diagnostics recording is armed. After `5` consecutive slow interactions (`p95 > 50ms`), switches to `Reduced`, logs `motion_adaptive_reduced`, exposes `getAdaptiveGuardState()`, and shows a one-time toast.
  - **On-device Motion Diagnostics**: Revealed via 5 taps on `app-version-line` in Settings. Must stay lazy-loaded (`React.lazy` — zero entry-chunk bytes), zero-cost while disarmed (no rAF/`PerformanceObserver`), strictly memory-only (`<= 40` records, resets on restart), zero user text (registered path names only), `<= 45` lines, showing `exp=grid|fallback`, body height ratios at `+16ms`/`+100ms`, and `CLOSED-FIRST` / `EXIT-INSTANT` / `EXIT-FRONT-LOADED` / `SLOW-CLOSE-FRAME` / `LONG-FRAME` / `REDUCED-MODE-ACTIVE`.
- **Spring Easings & Allowed Properties**: `48`-point damped-spring `linear(...)` curves computed once at module load (`getSpringEasing(name)`). WAAPI animates ONLY `transform`, `opacity`, and `clip-path` (plus SVG `stroke-dashoffset` tick draw); only `[data-smooth-collapse="true"]` may CSS-transition `grid-template-rows` alongside inner `opacity`. Never animate `height`, `width`, `top`, `left`, `margin`, `padding`, `box-shadow`, `filter`, or `backdrop-filter`.
