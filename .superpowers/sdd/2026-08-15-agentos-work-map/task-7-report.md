# Task 7 Report — Physical Work Map Interaction

Status: complete

Commit: included in the Task 7 implementation commit (`feat: add physical Work Map interaction`)

## Outcome

The focused Work Map is now a spatial, direct-manipulation surface. Nodes drag 1:1 after an 8-point intent threshold, connected eligible neighbours yield by at most 24 points, task anchors remain fixed unless directly dragged, and release uses predicted translation velocity with a critically damped spring (`response: 0.35`, `damping: 1`). Starting another drag cancels settling and begins from the displayed position. Reduce Motion takes the immediate path.

Background pan plus pointer-anchored pinch/scroll/toolbar zoom use pure viewport transforms clamped to `0.35...2.5`; neither changes the projection nor confirmed event sequence. Pinned positions persist, exploratory positions remain scene-only, and project pin reset is disabled until pins exist and then requires confirmation.

The Task 5 keyboard and accessibility contract remains in place: Return selects, Space focuses, modified activation keys propagate, nodes retain button semantics, and pin/unpin is available as an accessibility action. Click, double-click, and drag outcomes are mutually exclusive at the gesture-policy boundary.

## TDD evidence

- Red: the initial focused test build failed because `WorkMapPhysicsEngine`, `WorkMapGestureClassifier`, and `WorkMapViewportTransform` did not exist.
- Green focused: 18 tests passed across `WorkMapPhysicsEngineTests`, `WorkMapGestureClassifierTests`, and `WorkMapStoreTests`.
- Regression: native QA exposed an unstable/zero scene-origin defect that left the focused graph partly off-canvas. The graph now captures a canonical `layoutCentre` only when rebuilding layout; a store regression assertion proves dragging cannot alter it.
- Green full: 67 tests across 12 suites passed after the regression fix.

## Validation

- `swift test --disable-sandbox`: PASS — 67 tests, 12 suites, 0 failures.
- `./script/build_and_run.sh --verify`: PASS after running outside the outer restricted sandbox required by SwiftPM's sandbox profile; the app built and launched.
- `git diff --check`: PASS.

### Native interaction boundary

Directly verified:

- The app launched and the Work Map rendered.
- Project focus through the inspector displayed the full focused graph.
- After the scene-centre fix, the project and task nodes were both visible, centered, and connected.
- A native pointer drag moved the task node right/down while preserving its connector and did not select the dragged node, supporting exclusive drag routing.
- Project selection and inspector-driven focus worked.

Not directly verified in native UI; covered by focused automated tests and code inspection:

- Interrupting a spring with a second drag.
- The Reduce Motion branch with the macOS setting toggled.
- Scroll-wheel and pinch anchor preservation.
- A native double-click focus gesture (synthetic clicks selected the node; inspector focus was used for the native focused-state check).
- Pin persistence across relaunch and the reset confirmation flow.

No native claim is made beyond the directly verified list.

## Files

Primary Task 7 implementation:

- `Sources/AgentOS/Services/WorkMap/WorkMapPhysicsEngine.swift`
- `Sources/AgentOS/Stores/WorkMapStore.swift`
- `Sources/AgentOS/Views/WorkMap/ProjectWorkGraphView.swift`
- `Sources/AgentOS/Views/WorkMap/WorkMapControls.swift`
- `Sources/AgentOS/Views/WorkMap/WorkMapNodeGestureModifier.swift`
- `Sources/AgentOS/Views/WorkMap/WorkMapNodeView.swift`
- `Sources/AgentOS/Views/WorkMap/WorkMapView.swift`
- `Tests/AgentOSTests/WorkMap/WorkMapGestureClassifierTests.swift`
- `Tests/AgentOSTests/WorkMap/WorkMapPhysicsEngineTests.swift`
- `Tests/AgentOSTests/WorkMap/WorkMapStoreTests.swift`

Additional integration files required:

- `Sources/AgentOS/Views/WorkMap/WorkGraphCanvas.swift` — uses the stable canonical scene centre so exploratory movement cannot recenter the entire graph.
- `Sources/AgentOS/Views/WorkMap/WorkMapScrollWheelModifier.swift` — bridges macOS scroll-wheel input into pointer-anchored pure viewport zoom.

No plan or progress-ledger files were edited.

## Apple and Emil self-review

| Before | After | Why |
|---|---|---|
| Focused nodes were visually inspectable but fixed. | Nodes follow direct pointer movement 1:1 after a deliberate 8-point threshold. | Gives the spatial canvas tangible agency without making ordinary clicks twitchy. |
| Moving a node had no local physical response. | Only visible, connected, unpinned non-task neighbours yield, capped at 24 points. | Communicates graph relationships while keeping motion restrained and predictable. |
| A changing or zero scene origin could shift or clip the focused graph. | A canonical scene centre is captured at layout construction and stays stable during exploration. | Preserves spatial memory and prevents the canvas from fighting the user's drag. |
| Release had no physical continuation or motion-accessibility branch. | Predicted velocity feeds a critically damped spring; Reduce Motion resolves immediately. | Feels responsive without bounce and respects system motion preferences. |
| Zoom was narrower and not consistently anchored to intent. | Pinch, scroll, and controls use one pure anchored transform clamped to `0.35...2.5`. | Keeps the content beneath the pointer stable and makes navigation learnable. |
| Pin/reset affordances did not express persistence or destructive scope. | Pin/unpin persists per project; reset is disabled without pins and requires confirmation. | Makes state ownership legible and prevents accidental loss of deliberate layout work. |
| Node click/focus behavior competed with drag intent. | The 8-point classifier and exclusive tap composition produce one click, double-click, or drag outcome. | Maintains the Task 5 keyboard/accessibility model while eliminating accidental activation during manipulation. |

## Residual notes

- The native automation boundary above is explicit; automated coverage provides the direct proof for interruption, Reduce Motion, viewport purity, persistence, and confirmation semantics.
- Thinkbox continuity capture was not performed because the assigned worktree scope does not grant write access to the external vault. This report is the durable handoff inside the project.

## Fix Round 1

Scoped review reported four important interaction gaps and one minor feedback issue. All five are addressed:

1. Constellation project cards now use the same 8-point drag/store/physics pipeline as focused nodes. Cross-project neighbours yield through synthesized presentation-only interaction edges, project pins persist, the stable scene centre prevents recentering, and a selected constellation project exposes reset through the toolbar/inspector confirmation path.
2. Independent tap and drag recognizers were replaced by one explicit `WorkMapPointerIntentRouter`. It owns press, pending single-click, double-click, and drag phases and emits exactly one terminal selection, focus, or drag outcome. Pure tests cover `7.99` versus `8`, single click, double click, drag, and no-focus behavior.
3. Pinning cancels an active settling task before reading and persisting the displayed point. A regression test waits after pinning and proves neither the layout nor persisted pin diverges.
4. Space is handled only when the node has a focus action. Focused child nodes now return `.ignored`, preserving appropriate native behavior rather than swallowing a no-op.
5. Pointer-down immediately applies restrained `0.985` compression through router-owned pressed state. Keyboard actions never mutate that state, and the pure router tests prove press begins and ends only on pointer sequences.

Fix-round validation:

- Red: focused compilation failed on the intentionally absent intent router and `canFocus` keyboard policy; the first constellation regression also proved no cross-project neighbour yielded.
- Green focused: 29 tests passed across gestures, constellation helpers, and store behavior.
- Green full: 73 tests across 12 suites passed with 0 failures.
- `./script/build_and_run.sh --verify`: PASS; bundle built and launched.
- Bounded native check: the launched app's sidebar remained accessible and exposed Work Map; no additional fix-round pointer claim is made because AX row activation did not navigate from Overview.
- `git diff --check`: PASS.

### Fix Round 1 Apple and Emil self-review

| Before | After | Why |
|---|---|---|
| Constellation cards looked pressable but could not be spatially rearranged. | Project cards drag 1:1 through the same physical pipeline, with connected neighbour yield and stable centering. | Makes both approved graph levels equally direct and preserves spatial memory. |
| Project pin/reset controls were restricted to focused graphs. | Constellation projects can be pinned, visibly show pin state, and reset the selected project's pins after confirmation. | Gives users ownership without weakening destructive-action safeguards. |
| Platform tap slop competed with a simultaneous zero-distance drag. | One explicit state machine owns the exact 8-point threshold and all click/double-click/drag outcomes. | Makes intent deterministic and testable instead of depending on recognizer arbitration. |
| Pinning while a spring ran could persist one point while the card continued moving. | Pin cancels settling first and freezes the displayed point before persistence. | Keeps the visible result and saved state identical. |
| Space could be marked handled when no focus action existed. | Space propagates when focus is unavailable; Return still selects. | Preserves Task 5 keyboard semantics and native expectations. |
| Pointer-down feedback was absent after gesture unification. | A brief, restrained compression starts on pointer-down and clears on release/drag end. | Restores tactility without adding bounce or animating keyboard activation. |

## Fix Round 2

The click router now has one injected double-click interval for both classification and delayed single-click commitment. Production uses `NSEvent.doubleClickInterval`, respecting the user's macOS preference. Tests inject `0.25` seconds and deterministically cover just inside (`0.249`), the inclusive exact boundary (`0.25`), and just outside (`0.26`).

When the second click ends outside the interval but the first delayed callback has not run, the reducer cancels that callback, emits the first selection immediately, and schedules the second selection using the same interval. Its regression test proves both singles are eventually emitted and neither is lost.

Fix-round validation:

- Red: focused compilation failed because the router had no injected initializer and the scheduling action carried no interval.
- Green focused: 9 gesture/viewport tests passed.
- Green full: 75 tests across 12 suites passed with 0 failures.
- `./script/build_and_run.sh --verify`: PASS; bundle built and launched.
- `git diff --check`: PASS.

### Fix Round 2 Apple and Emil self-review

| Before | After | Why |
|---|---|---|
| Double-click classification used 0.25 seconds while single-click delivery waited 0.30 seconds. | One injected interval controls both decisions and production reads the macOS double-click preference. | Matches the user's motor timing preference and removes an inconsistent dead zone. |
| Two clicks just outside classification could replace the pending first click. | The router commits the first click before scheduling the second whenever the interval has elapsed. | Preserves every deliberate action without misclassifying two singles as one. |

## Fix Round 3

The exclusive double-click boundary is now strict: only `elapsed < interval` focuses. A second release exactly at the configured interval, or later, produces two selections. This removes the deadline race where the timer and pointer-up callback could otherwise choose different outcomes at the same instant.

Deterministic reducer tests cover both main-actor orders at the exact boundary:

- Pointer-up first commits the pending first selection, then schedules and commits the second.
- Timer first commits the first selection, then pointer-up schedules and commits the second.

Both orders converge to exactly `[select, select]` with no `focus`. Just-inside remains one focus and just-outside remains two selections.

Fix-round validation:

- Red: the new exact-boundary and ordering tests failed because the inclusive comparison emitted `focus`.
- Green focused: 10 gesture/viewport tests passed.
- Green full: 76 tests across 12 suites passed with 0 failures.
- `./script/build_and_run.sh --verify`: PASS; bundle built and launched.
- `git diff --check`: PASS.

### Fix Round 3 Apple and Emil self-review

| Before | After | Why |
|---|---|---|
| Exact-deadline input could become focus or two selections depending callback ordering. | The double-click window is strict; exact and later input always becomes two selections. | Makes the same physical timing produce the same result, independent of scheduler order. |
