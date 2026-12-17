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
