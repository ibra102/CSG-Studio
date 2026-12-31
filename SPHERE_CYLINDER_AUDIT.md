# Sphere and cylinder Boolean robustness audit

The centered sphere and cylinder made from the editor defaults failed in both the headless engine and the browser. The default case now produces a validated mesh for union, intersection, and both differences. Across the full test matrix, the headless engine and the production editor agreed on all 264 outcomes, including triangle counts, volumes, bounds, and error codes.

[Full reproduction matrix with before-and-after times and exact error messages](SPHERE_CYLINDER_AUDIT_RESULTS.csv)

## Reproduce the original failure

1. Run `npm run dev` on baseline `4e6df1629100` and open the design editor.
2. Add a sphere with radius 10 mm, 8 width segments, and 4 height segments. Add a cylinder with radius 7 mm, height 30 mm, and 16 radial segments. Both are at the origin and the cylinder axis is Y. These are the palette defaults.
3. Select the two models as A and B. Try **Union**, **Intersect**, and **Cut**, then **Swap A and B** and repeat. Each baseline operation reports `AMBIGUOUS_GEOMETRY` with the detail “Distinct or out-of-tolerance boundary points cannot be represented.”
4. Repeat at sphere 16×8 and cylinder 32 segments for “Boolean BSP depth limit exceeded.” At sphere 32×16 and cylinder 64 segments, the baseline reports “Boolean work budget exceeded.” Both errors have code `RESOURCE_LIMIT`.

The equivalent headless calls are:

```ts
import { difference, intersection, cylinder, sphere, union } from "./src/engine/geometry.ts";

const ball = sphere(10, 8, 4);
const tube = cylinder(7, 30, 16);
const results = [
  union(ball, tube), union(tube, ball),
  intersection(ball, tube), intersection(tube, ball),
  difference(ball, tube), difference(tube, ball),
];
```

The matrix uses sphere radius 10 mm at the origin and four sets of segment counts. Low is 4×2/4, editor default is 8×4/16, medium is 16×8/32, and editor maximum is 32×16/64. Each set covers partial overlap, a through bore, a blind bore, an offset cylinder, a rotated cylinder, containment in both directions, separation, point contact, 0.001 mm of near-tangent penetration, and the centered palette case. The CSV gives the cylinder radius, height, offset, and Z rotation for every row. Rotation precedes translation.

## Root cause

The primitive meshes passed the original input winding, degeneracy, edge-incidence, and contact checks. The error began when the engine used independently rounded XYZ coordinates to construct exact support planes. Both triangles in a latitude cell should share a plane. Their rounded vertices put the triangles on two slightly different exact planes. The old 8×4 sphere had 48 distinct supports for 48 triangles. The exact construction has 32. Independently evaluated cardinal and reflected trigonometric samples also broke intended symmetry. Affine transforms could introduce more of these subdivisions by rounding every point before later cuts determined support.

In the baseline centered union, two exact boundary points rounded to the same XYZ coordinate `[4.949747468305833, 7.100505063388335, 4.949747468305832]`. Their exact separation was about `[5.35e-18, -1.60e-18, -3.58e-18]` mm. Reconstruction correctly refused to merge them. Other placements left tiny artificial regions that the winding-preserving triangulator could not represent, or produced unintended triangle contact after rounding. The baseline matrix recorded 30 rounding-collision errors, 10 triangulation errors, and one unintended-contact error.

There was a separate scaling problem. The BSP chose one face plane per level. A convex surface places its remaining faces almost entirely behind each chosen support. The old 16×8 sphere had 224 distinct supports and exhausted the 128-level limit. At 32×16 the old sphere had 960 supports, and repeated polygon distribution exhausted the 2,000,000-unit work budget during BSP construction. After compacting the convex BSP, profiling the largest rotated case located the remaining work pressure in exact clipping and output contact checks.

The CAD service dispatched the expected commands with the same engine budget. Firefox received the typed geometry failures from the Vite module worker, and the editor displayed those messages. Successful replies supplied indexed previews and selected the result model. The browser run exercised worker execution, structured cloning, and the renderer. The existing worker tests verified cancellation and command replay.

## Fix

- Construct the sphere and cylinder with shared, symmetric direction samples and exact rational coordinate products. Retain those positions in the existing construction cache. Apply affine transforms to the exact positions and round the displayed vertices once.
- Represent a proven convex BSP as an ordered set of supporting half-spaces. Cache exact signs, reject separated polygons before splitting, and clip each original boundary once when both operands are proven convex. The general BSP remains available for other operands.
- Use spatial indexes for edge-conformity searches and candidate face contacts. Candidate filtering leaves exact classification, splitting, coplanar overlap tests, triangulation, and final binary64 mesh and contact validation in the execution path.
- Apply the near-parallel ambiguity check to finite faces with overlapping projected interiors. An infinite extension of a supporting plane previously could reject two separated faces across a real gap. Check exact extrema before taking the rounded AABB contact shortcut.

The public mesh and Boolean interfaces, primitive segment limits, exact-predicate policy, and numerical tolerance and resource-budget defaults are the same.

## Results and performance

The Firefox 162.0 run used the actual editor forms, operand selection buttons, Boolean buttons, worker, and viewport. It exercised the Vite development baseline and the patched production build. Each of the 256 successful browser outcomes had a ready or empty preview. The 232 nonempty results had the same triangle counts, volumes, and bounds as Node. Eight calls, the two union orders at point contact for each resolution, returned `UNSUPPORTED_TOPOLOGY`. Intersection at that contact returned an empty mesh and both differences retained their input volumes.

The headless sample used Node 26.15.1 on an Intel Core i5-1245U. Each timing range below covers the six centered calls at that level, in milliseconds. Headless timings include operand and output validation. Browser timings include dispatch, the reply, and settling the editor. Medium and high baseline values measure time to failure.

| Sphere width×height / cylinder segments | Baseline headless | Patched headless | Baseline editor | Patched editor | Successful calls across all placements, before → after |
| --- | ---: | ---: | ---: | ---: | ---: |
| 4×2 / 4 | 7.4–15.1 | 5.3–10.0 | 20–27 | 17–24 | 48 → 64 of 66 |
| 8×4 / 16 | 59.6–88.2 | 43.4–78.4 | 75–141 | 46–87 | 43 → 64 of 66 |
| 16×8 / 32 | 48.4–57.8 | 120.1–198.1 | 68–83 | 108–171 | 10 → 64 of 66 |
| 32×16 / 64 | 144.3–170.8 | 456.9–563.8 | 172–202 | 355–512 | 10 → 64 of 66 |

At the editor defaults, all four supported outcomes now agree with the independent faceted reference:

| Operation | Triangles | Volume (mm³) |
| --- | ---: | ---: |
| Union | 236 | 5,328.825555 |
| Intersection | 128 | 2,390.483026 |
| Sphere − cylinder | 176 | 828.468390 |
| Cylinder − sphere | 188 | 2,109.874138 |

## Validation and regressions

The regression tests compute the intersection independently by clipping and recapping an entire convex cell using the actual input triangles. Signed tetrahedron sums, extrema of the cell and surviving vertices, and Boolean volume identities give expected volumes and bounds. The tests use a reference plane band of `1e-10` mm for the at-most 32 mm fixtures, a bounds allowance of `1e-8` mm, and a volume allowance of `1e-11 × max(1, expected volume)` mm³. The high-resolution near-tangent intersection has a positive volume of about `4.5853e-8` mm³. The tests also independently check every nonempty mesh for two oppositely directed uses per edge, a single face fan per vertex, nonzero triangle areas, and positive signed volume.

The suite includes sphere/sphere, cylinder/cylinder, sphere/cuboid, cylinder/cuboid, same-facing coplanar overlap, opposite-facing cap contact, and two consecutive bores followed by a restoration. The CAD tests check previews, operand visibility, selection and undo, and atomic failure under the existing budget. The existing AI tests cover deterministic dataset generation, label validation, plan validation, and executing a real Boolean command sequence.

- `npm test` passed all 22 Node runner entries, including 48 checks in the curved-Boolean regression file.
- `npm run build` passed the TypeScript project checks and Vite production build. Vite reports its bundle-size advisory.
- `npm run lint` finished with zero errors or warnings. The backend TypeScript build passed.
- The backend auth integration test passed against a disposable MySQL 8.4 database.

## Remaining limits

Point- or edge-only unions whose boundaries meet non-manifoldly remain unsupported. The engine-default radius-1 sphere inside the radius-1, height-2 cylinder touches the side and both caps. Union and intersection are valid, sphere minus cylinder is empty, and cylinder minus sphere reports an unsupported touching cavity.

Primitive-generation limits exceed the editor's Boolean workload. In a centered headless union with the editor dimensions, 24×12/48 succeeded in 353 ms. At 48×24/96 and 64×32/128 the convexity test reached the existing work limit in 580 ms and 626 ms, respectively. The maximum editor tessellation also can hit the budget on more complex cases, such as union of two 32×16 spheres with one rotated 23.71° about Y and translated by `[3.643, 0.731, 2.622]` mm.

Exact construction is retained for in-memory engine meshes and CAD command replay. A serialized triangle mesh containing only binary64 XYZ coordinates is treated as fresh input. Real features that cannot be represented in that format still report an explicit geometry error.

## Modified files

- Primitive construction in `src/engine/primitives/circle.ts`, `sphere.ts`, and `cylinder.ts`.
- Exact support and affine application in `src/engine/math/homogeneous.ts`, `src/engine/math/plane.ts`, and `src/engine/mesh/transform.ts`.
- Boundary selection and validation in `src/engine/csg/boolean.ts`, `bsp.ts`, `contact.ts`, `reconstruct.ts`, `solid.ts`, `spatial.ts`, and `src/engine/mesh/polygon.ts`.
- Regressions in `src/engine/tests/curvedBoolean.test.ts` and `src/cad/tests/scene.test.ts`.
- Documentation and evidence in `ENGINE_DESIGN.md`, `SPHERE_CYLINDER_AUDIT.md`, and `SPHERE_CYLINDER_AUDIT_RESULTS.csv`.
