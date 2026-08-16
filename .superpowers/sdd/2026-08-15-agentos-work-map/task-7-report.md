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
