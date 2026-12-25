# Phase 7 CAD workspace

## Application audit

Before this phase, `App` owned three dimensions for a single box. The editor toggled that box's selection, and `BoxViewport` created it with Three.js `BoxGeometry` and applied dimensions as display scale. The editor and print preparation shared the display component. Neither used computational meshes. The workspace already provided keyboard camera controls, an accessible preview summary, and a local design chat. The chat kept messages in React state and had no command or model integration.

The workspace keeps its models, viewport, properties, print preview, and chat. The models now come from a single CAD scene. Print preparation previews visible scene objects and retains the existing draft settings. Slicing and the chat's behavior are outside this phase.

## Scene and command contract

`CadScene.execute(command)` is the deterministic editing entry point. In the browser, manual controls send the same typed `CadCommand` through `CadClient.dispatch(command)` to the worker. [Command types](src/cad/types.ts) define the supported inputs.

| Commands | Contract |
| --- | --- |
| `create` | A typed cube, cuboid, cylinder, cone, sphere, or pyramid specification. Units are explicit millimeters. Finite dimensions are 0.001–10,000 mm. Radial counts are 3–64, except sphere width 3–32 and height 2–16. |
| `translate`, `rotate`, `scale` | A stable object ID and finite numeric parameters. Translations use millimeters. Rotations use degrees with a range of ±360 and are converted to engine radians. Scale factors are dimensionless with magnitudes 0.001–1,000. Rotation and scaling use the current bounds center. World coordinates stay within ±1,000,000 mm. |
| `select`, `boolean` | Selection contains up to two distinct object IDs in order. The UI labels them A and B and offers a swap. Boolean commands explicitly name A and B, and difference evaluates A minus B. |
| `rename`, `delete`, `visibility` | Address a current ID. Names are trimmed and limited to 80 characters. Hidden objects remain editable and usable as operands. |
| `undo`, `redo`, `inspect` | The last 32 successful editing states are available for undo. Ordinary selection and inspection do not add undo entries. Geometry revisions identify GPU geometry independently of name and visibility changes. |
| `demo` | Runs typed edits as a single transaction. A successful demo hides previously visible objects and keeps them in the scene. The contact-failure demo sets up two cubes and then the UI attempts their union as a separate command. |

A successful Boolean adds and selects the result and hides both inputs. An empty intersection is a named, inspectable result with zero faces and no display geometry. A failed operation leaves scene contents, selection, and history unchanged. Errors distinguish invalid operands, numerical ambiguity, unsupported topology, reconstruction failures, and resource limits. The UI gives targeted guidance and does not retry with a different tolerance.

## Geometry, worker, and provenance

1. The worker creates the six primitives through `src/engine/geometry.ts`. Engine transforms bake placements into computational vertices. Boolean operations consume these same meshes at their baked positions.
2. Worker state and the undo/redo stack retain the authoritative `TriangleMesh` references. Phase 6B's exact construction data remains associated with the original returned mesh throughout ordinary consecutive edits and history navigation.
3. The worker publishes scene metadata and separate indexed display arrays. It caches their preparation per mesh. The display uses local-origin `Float32Array` positions and `Uint32Array` indices. A model whose display triangles collapse or flip at GPU precision is marked unavailable for display, while the computational geometry remains in the worker. Three.js only builds display buffers, lighting, camera controls, and the grid. It renders the stored winding using flat shading and disposes geometry and materials when a model is hidden, replaced, removed, or the viewport closes.
4. Only the latest request ID on the current worker can publish. Cancel terminates the worker and keeps the last confirmed scene on screen. Undo or another command can supersede an in-flight request using the same mechanism. A worker error also preserves the last confirmed scene.
5. The next request starts a replacement worker and replays the acknowledged command journal before applying the new command. This rebuilds exact construction from deterministic commands. It does not restore it by cloning meshes. Replay runs off the UI thread and can take longer in a long session. The journal lasts for the current application session.

Serialization, copying, and affine placement do not transport Phase 6B's private exact construction metadata. Affine placement produces a new binary64 mesh. The current application has no persisted project format. Keeping the worker, history, and replay tied to typed commands gives a future controller a constrained interface independent of UI forms and language models.

## Performance baseline

Measured the engine on a 12th Gen Intel Core i5-1245U, Linux x86-64, with Node 24.20.0. Each row ran once for warm-up and three times for measurement. Times are median and range in milliseconds, including computation of the output volume where an output exists. Browser rendering and worker message transfer are excluded. Defaults in this workspace are 16 radial segments for cylinders and cones, an 8×4 sphere, and the engine's interactive limits of 128 BSP levels, 50,000 fragments, and 2,000,000 work units. Demonstration bores use 8 segments.

| Workload | Input triangles A + B | Output triangles | Median ms (range) | Outcome |
| --- | ---: | ---: | ---: | --- |
| Overlapping side-2 cubes, union at offset 1 | 12 + 12 | 12 | 15.5 (13.2–23.9) | Volume 12 |
| Side-2 cube minus radius-0.7, height-3 cylinder, 8 segments | 12 + 32 | 48 | 46.2 (43.6–47.4) | Volume 5.228141418 |
| Same cylinder cut, 16 segments | 12 + 64 | 80 | 70.9 (60.0–89.2) | Volume 4.999761890 |
| Same cylinder cut, 32 segments | 12 + 128 | 144 | 133.2 (122.8–153.5) | Volume 4.940983751 |
| Cube intersecting an 8×4 sphere, radius 0.7, offset (0.7, 0.1, 0.1) | 12 + 48 | 62 | 71.6 (67.1–72.9) | Volume 0.912549735 |
| Cube minus 8-segment cylinder, radius 0.55, height 3, Z rotation 0.24 rad | 12 + 32 | 68 | 57.1 (56.8–63.5) | Volume 6.238307927 |
| Second 8-segment radius-0.3 cut at X=0.5, after first cut at X=−0.5 | 48 + 32 | 84 | 63.7 (60.0–65.0) | Volume 6.981766235 |
| Cube minus 16×8 sphere, radius 0.8, offset (0.7, 0.1, 0.17) | 12 + 224 | — | 105.0 (103.6–133.7) | `RESOURCE_LIMIT` |
| Same sphere cut, 32×16 | 12 + 960 | — | 311.5 (288.5–375.1) | `RESOURCE_LIMIT` |

The radial default is a middle measured workload and the sphere default completed within the current budgets. The larger workloads justify keeping expensive work off-thread and retaining explicit limits. These settings are an interactive starting point, without a latency guarantee for arbitrary scene geometry.

## Demonstrations and current limits

All demonstrations run through the worker command service. Overlapping side-20 cubes yield volumes 12,000, 4,000, and 4,000 mm³ for union, intersection, and difference. The drilled and two-hole blocks yield about 5,228.141 and 6,981.766 mm³. The tilted-cylinder example cuts an angled bore. Disjoint cubes produce a named empty object. The edge-contact union reports unsupported topology and leaves the two cubes selected and unchanged.

Headless Firefox 161 exercised the WebGL viewport, all demonstration controls, failure rollback, undo and redo, cancellation and worker recovery, manual creation and rename, and the current-scene print preview. A separate production-preview smoke test ran the drilled-block operation through the emitted worker and rendered the 48-triangle result.

The engine still rejects unresolved contacts, numerical ambiguity, unsupported reconstruction, and excessive workloads. Very fine features can be smaller than the graphics representation can display. The editor uses form-driven transforms and keyboard-accessible model selection. Browser or session reload loses the scene, undo history, and command journal.
