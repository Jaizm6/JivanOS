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

## 10. Motion Guide
Use the shared zero-dependency WAAPI + CSS kit (`src/ui/motion.ts`, `src/ui/MotionPrimitives.tsx`, and `:root` tokens in `src/index.css`) — never add animation libraries (`framer-motion`, GSAP, Motion, Auto-Animate, Lenis).
- **Tokens**: `--motion-press: 120ms`, `--motion-press-release: 240ms`, `--motion-fast: 220ms`, `--motion-base: 320ms`, `--motion-slow: 420ms`, `--motion-sheet: 440ms`. Entrances stay within `200–480ms`; exits are `80–90%` of their matching enter (except overlapping outgoing tab cross-slide at `70%` of enter).
- **Spring Easings**: `48`-point damped-spring `linear(...)` curves computed once at module load (`getSpringEasing(name)` for `popover`, `sheet`, `tab`, `card`, `pop`), overshoot clamped to `<= 4%` (`max <= 1.04`). Fallback when `linear()` is unsupported: `cubic-bezier(0.22, 1, 0.36, 1)` (enter) and `cubic-bezier(0.4, 0, 0.2, 1)` (exit).
- **Allowed properties**: Animate ONLY `transform`, `opacity`, and `clip-path` (plus SVG `stroke-dashoffset` for the `200ms` checkmark tick draw). Never animate `height`, `width`, `top`, `left`, `margin`, `padding`, `box-shadow`, `filter`, `backdrop-filter`, or `grid-template-rows`.
- **Overlap & Frame-1 Stability**: Every WAAPI call uses `fill: 'both'` and starts from `useLayoutEffect` so frame 1 never flashes its final state. Tab switches (`ActiveViewCanvas`) keep incoming and outgoing panels mounted simultaneously so they overlap smoothly (`inert`, `aria-hidden="true"`, `pointer-events-none` on outgoing until finish/cancel). Conditional overlays/panels should mount through `<Presence>` (`src/ui/MotionPrimitives.tsx`) with a stable DOM node.
- **State first & Interruptibility**: State changes and data commits happen IMMEDIATELY on tap, never after an animation completes. Pointer events stay live; tapping again during an active same-preset opposite-direction animation calls `anim.reverse()` from live progress instead of snapping or spawning duplicates.
- **Group animation & Window lock**: Moving more than `12` rows animates the common parent container as one layer (`animateGroup()` / `flip()`). Active animations hold a ref-counted `centralScheduler` interaction lock (`+50ms` cooldown) so ticks and background writes defer until motion settles; in-memory state commits remain immediate.
- **User controls & Adaptive guard**: Respect `Animations: Full / Reduced / Off` (`jivanos_animations_mode_v1`), `Animation speed: Quick 0.8x / Normal 1x / Relaxed 1.25x` (`jivanos_animations_speed_v1`), `prefers-reduced-motion` (`>= 160ms` opacity-only, no transforms), and `document.hidden`. Concurrency cap is `24`. After `5` consecutive interactions with `p95 > 50ms`, the adaptive guard drops to `Reduced`, logs `motion_adaptive_reduced`, and shows a one-time toast (`"Animations reduced to keep things smooth. Change this in Settings."`).
- **How to add a new animation**: Call `enter(el, preset)`, `exit(el, preset, { remove })`, `pop(el)`, `flip(before, after)` (transform-only, capped at `30` moved rows, grouped above `12`), `animateGroup(container, ...)`, or `cancelAll(root)` from `src/ui/motion.ts` (presets: `fadeRise`, `fadeScale`, `sheetUp`, `slideTab`, `collapseRow`).
