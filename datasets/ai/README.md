# AI construction plans and training data

The three JSONL files contain one English request per line. Each row has `instruction`, `scene`, and `output`. The output is a JSON plan with one of these shapes.

```json
{"status":"ok","steps":[{"type":"create","unit":"mm","primitive":{"kind":"cube","size":12},"as":"s1"},{"type":"translate","id":"$s1","offset":[0,6,0],"unit":"mm"}]}
{"status":"clarify","question":"What height should the cylinder have in millimeters?"}
{"status":"unsupported","reason":"This CAD plan interface has no edge fillet operation."}
```

For `ok`, `steps` is a nonempty sequence of existing [CAD commands](../../src/cad/types.ts). `create` and `boolean` may bind an `as` alias whose name starts with an ASCII letter and uses only ASCII letters, digits, underscores, or hyphens. Later commands can reference it with a dollar sign in `id`, `a`, `b`, or an entry in `select.ids`. Literal IDs must come from the supplied scene. An object must still exist when its command runs. Creation and translation use millimeters, rotation uses degrees, and +Y is up.

[validateAIPlan](../../src/ai/plan.ts) accepts a parsed JSON value and throws `AIPlanValidationError` with a property path on invalid input. [executeAIPlan](../../src/ai/execute.ts) validates the whole plan, replays the scene in an isolated CAD service, and executes the steps in order. Aliases use the engine's returned `createdId`. Execution failure returns the zero-based step index and CAD error code without returning a partial scene. Clarification and unsupported responses pass through without running geometry.

A scene contains `objects`, `selection`, and `replay`. The object summaries include IDs, names, kinds, visibility, rotation-reset availability, world bounds, and volumes. `createAIScene(replay)` constructs this context from trusted, confirmed `CadCommand` entries starting with an empty scene. Pass the scene as context alongside the model's plan. The executor checks that an executable plan's supplied object summaries and selection agree with its replay. An empty scene is `{"objects":[],"selection":[],"replay":[]}`.

## Regenerate and test

Run from the repository root with Node 24 or later.

```sh
npm run dataset:generate
npm test
```

The default seed is `20261231`. To write a separate copy or reserve an additional benchmark prompt list, use the following commands. Put one complete prompt on each line of the exclusion file.

```sh
npm run dataset:generate -- --seed 20261231 --out-dir /tmp/csg-ai-dataset
npm run dataset:generate -- --exclude-prompts /path/to/benchmark-prompts.txt
```

The generator validates each label and executes every accepted construction with CSG Studio's CAD service. It compares the final world bounds and volume against independent formulas, including the areas of the faceted cutters and the volume of polygonal sphere frusta. Existing-scene examples also check that other objects are preserved. Through-hole cutters use eight radial segments and extend beyond both faces of the stock.

The splits are stratified by recipe. Global grouping happens before split assignment. Normalized duplicate prompts are removed. Executable designs are grouped conservatively by the intended solid's volume and sorted dimensions, independent of world position, axis ordering, names, or wording. This also removes some distinct designs with the same measurements. Clarification and unsupported designs are grouped by intent and specified dimensions. Benchmarks visible in the prior audit and repository examples are reserved by prompt or by geometry where dimensions are available.

[manifest.json](manifest.json) records the seed, split counts, per-recipe counts, verification totals, and every discarded candidate with its reason.
