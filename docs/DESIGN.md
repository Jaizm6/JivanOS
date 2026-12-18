# JivanOS Motion, Haptics & UI Mode Tokens

## 1. Motion Tokens (`src/ui/motion.ts`)

### Spring Presets (`MOTION_SPRINGS`)
| Token | Stiffness | Damping | Use Case |
|---|---:|---:|---|
| `tap` | `520` | `32` | Button press & card detent feedback |
| `sheet` | `380` | `34` | Bottom sheets, drawers & unified modal overlays |
| `list` | `300` | `30` | Enter/exit list item transitions (no `layout` prop) |
| `pop` | `600` | `22` | Completion checkmark & celebration micro-pop (`<= 260ms`) |

### Durations & Easings (`MOTION_DURATIONS`, `MOTION_EASE`)
- `fast`: `120ms` (`0.12s`) — micro fades & overlay exits
- `base`: `200ms` (`0.2s`) — standard state transitions
- `slow`: `320ms` (`0.32s`) — hero `CountUp` counters
- Easings:
  - `standard`: `[0.2, 0.0, 0.0, 1.0]`
  - `enter`: `[0.22, 1.0, 0.36, 1.0]`
  - `exit`: `[0.3, 0.0, 0.8, 0.15]`

### Rules & Primitives (`src/ui/MotionPrimitives.tsx`)
- `<App />` wraps the app in `<MotionConfig reducedMotion={shouldReduceMotion ? 'always' : 'user'}>`.
- Animate only `transform` and `opacity`; zero `height: 'auto'` or `layout` thrashing on dynamic lists.
- All exiting modals/sheets/overlays set `pointerEvents: 'none'` on `exit` and unmount cleanly.
- Primitives: `PressableScale`, `SheetTransition`, `ListItemTransition`, `CompletionPop`, `CountUp`.

---

## 2. Semantic Haptics (`src/utils/haptics.ts`)

| Method | Pattern / Native Mapping | Semantics |
|---|---|---|
| `tap()` | `8ms` / Capacitor `ImpactStyle.LIGHT` | Primary CTA & Quick Create taps |
| `select()` | `10ms` / Capacitor `selectionChanged` | BottomNav & Sidebar tabs, switches, mode controls, dose skip |
| `success()` | `[10, 22, 12]` / Capacitor `NotificationType.SUCCESS` | Task done, habit done, dose taken, bill paid, DnD drop |
| `warning()` | `[18, 28, 18]` / Capacitor `NotificationType.WARNING` | Delete & archive actions across Tasks, Habits, Meds, Bills, Goals |
| `heavy()` | `24ms` / Capacitor `ImpactStyle.HEAVY` | Goal milestone completion, DnD confirmation |
| `alarm()` | Silent (no-op) | Notification/medication alarms stay non-vibrating |

- **Global Throttle**: `30ms` minimum interval prevents stacked buzzes.
- **Gating**: Automatically suppressed when `jivanos_haptics_enabled === 'false'` or Minimal UI mode is active.

---

## 3. UI Mode Switch (`src/ui/uiMode.ts`)

- **Storage Key**: `jivanos_ui_mode_v1` (`'auto' | 'funky' | 'minimal'`, default `'auto'`).
- **`auto` Resolution**: Resolves to `'funky'` unless `prefers-reduced-motion: reduce`, low-end hardware (`isLowEffectsDevice()`), or long-task jank (`startJankWatchdog()`) is detected, in which case it resolves to `'minimal'`.
- **`minimal` Mode Effects**:
  - Sets `document.documentElement.dataset.uiMode = 'minimal'`.
  - Disables ambient shader canvas (`AmbientShaderCanvas`), particle bursts (`GlobalMojsBurstOverlay`, `triggerMojsBurst`), decorative animations, and expensive backdrop blurs (`src/index.css`).
  - Forces `MotionConfig reducedMotion="always"` and instant `CountUp` / zero-delay transitions.
- **Control Location**: Top card of **Settings → Appearance** (`AppearanceSettingsSection.tsx`).
