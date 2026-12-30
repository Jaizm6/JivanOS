# Real-Browser Performance Report (HOTFIX N+27)

Status: **not run here** — no Chromium binary is installed in this sandbox (`first CI run will produce the baseline`). Never inventing numbers.

Emulation target: Chromium 412x915 @2.625x DPR, touch enabled, 4x CPU throttle (CDP `Emulation.setCPUThrottlingRate`), seeded 5,000 tasks / 200 habits / bills / meds / schedule items, warmup + 5 runs (median / worst).

| Scenario | BASELINE | AFTER | Target |
| --- | --- | --- | --- |
| S1 Dropdowns (20 cycles each) | not run here | pending CI | CLS = 0, LoAF >50ms w/ forced layout = 0, INP <100ms med |
| S2 Tasks expand (20 tasks) | not run here | pending CI | frame p95 <33ms |
| S3 Habits expand (20 cards) | not run here | pending CI | frame p95 <33ms |
| S4 Tasks ↔ Habits (10 switches) | not run here | pending CI | frame p95 <33ms |
| S5 Scroll task list (5s) | not run here | pending CI | frame p95 <33ms |

## Top 5 Slowest Interactions (LoAF Attribution)
- Pending first CI run of `.github/workflows/perf-browser.yml`.

## Remaining Bottlenecks
- Will be populated from the first CI artifact (`bench/perf-browser-results.json` & `bench/traces/`).
- Known structural notes: `TaskManager.tsx` retains `expandedSubtasks` in parent state; `jivanos_state_v1_tasks` (~2.2 MB at 5k tasks) parses synchronously on boot.
