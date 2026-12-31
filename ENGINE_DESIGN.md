# Engine design

## Indexed meshes and winding

The TypeScript engine is independent of the frontend. Its public entry point is `src/engine/geometry.ts`. A `TriangleMesh` contains `vertices: Point3D[]` and `triangles: Triangle[]`. Points and vectors are three-number tuples. A triangle is an ordered triple of zero-based vertex indices. Connectivity uses shared indices. Coincident coordinates with distinct indices remain distinct vertices.

The engine uses right-handed XYZ coordinates with Y up. For `[a, b, c]` the oriented normal follows `(b - a) × (c - a)`. Viewed from the normal side, the vertices are counterclockwise. Primitives are centered at the origin and wound outward. Curved primitives represent inscribed polygonal surfaces. Sphere and cylinder directions are sampled from one octant so reflected directions and cardinal axes agree exactly. Exact products of those samples preserve the planar latitude cells and cylinder sides through binary64 rounding. The empty CSG mesh is `{ vertices: [], triangles: [] }`.

Coordinates are unit-agnostic. A caller can interpret all distances, dimensions, translations, and tolerances in any consistent model unit. Area and volume then use its square and cube.

## Numerical policy

| Quantity | Policy |
| --- | --- |
| Coordinates | Every component must be finite and have magnitude at most `1e100` model units. There is no lower magnitude bound on stored coordinates. |
| Primitive dimensions | Positive widths, depths, heights, and radii lie in the inclusive range `[1e-155, 1e100]`. |
| Segment counts | Integers from 3 through 4,096 for radial counts, pyramid sides, and sphere width. Sphere height starts at 2 and has the same upper bound. |
| Sphere tessellation | At most 131,072 triangles. Both sphere generators check `2 × width × (height - 1)` before allocating. |
| Distance | `pointDistance(a, b)` returns the Euclidean distance for supported points. `arePointsNear(a, b, tolerance)` compares it to an explicit finite, nonnegative tolerance, inclusively. |
| Area | Exact zero, underflow to zero, or a cross product unresolved within the component-wise cancellation bound triggers a degenerate-triangle diagnostic. |
| Dimensionless rounding allowance | The cancellation factor is `8 × Number.EPSILON`, about `1.78e-15`. |

With coordinate magnitude capped at `1e100`, differences are at most `2e100`. Products of two differences stay around `1e200`, and triple products around `1e301`, below the binary64 maximum of about `1.8e308`. The lower primitive bound preserves the existing side-`1e-155` cube case, whose face cross products are subnormal. The tessellation limits bound tuple allocation before generators enter their loops and keep the sphere's two segment axes from multiplying into an unexpectedly large mesh.

For the degeneracy check, validation orders the three positions lexicographically by X, Y, and Z and computes the cross product from that fixed ordering. All six permutations run the same arithmetic. The ordering of the stored indices remains intact. For each cross-product component `p - q`, the area-valued cancellation bound is `8 × Number.EPSILON × (|p| + |q|)`. A triangle is flagged when computed area is zero, including underflow, or when all three components are unresolved within that bound. A thin triangle with a resolved nonzero cross product can pass.

The fixed ordering makes the heuristic invariant under corner permutation. Its reliability still depends on the axes, local edge subtraction, and representable coordinates. Rotating or translating a near-degenerate face can change the diagnosis. This is a floating-point filter with no adaptive or exact fallback. Topology uses exact index equality throughout. Distance and proximity only inspect positions and preserve distinct indices, even when their distance is zero.

Floating-point spacing grows with coordinate magnitude. Tiny areas and signed volumes can round to subnormal values or zero. For example, a side-`1e-155` cube has resolvable faces and its signed volume underflows to zero. The existing primitive limits continue to apply.

Vector operations throw `RangeError` when a result is non-finite. Normalization divides by the largest absolute component before taking a length, avoiding overflow for large finite vectors and preserving direction for subnormal inputs. The zero vector normalizes to zero. Geometry measurements reject unsupported coordinates they use. Validation reports coordinate and non-finite triangle geometry issues with indices.

## Affine transformations

`AffineTransform` stores `linear` as three rows of a 3×3 matrix `A` and `translation` as a three-vector `t`. The engine multiplies a column point on the right and computes `p' = A p + t`. Positive rotations follow the right-hand rule and take radians. For example, positive 90° about Z maps +X to +Y. Axis rotations and scaling default to the origin. If a pivot `q` is supplied, the translation is `q - A q`, so the map is `A (p - q) + q` in exact arithmetic. Negative scale factors express reflections about coordinate planes, including planes through a supplied pivot.

`identityTransform()` and `composeTransforms()` with no arguments both give `A = I, t = 0`. Applying identity returns coordinate-equivalent copies of the point or mesh. Composition takes transforms in application order. If `F = (A, t)` precedes `G = (B, u)`, the combined transform is `(B A, B t + u)`. Matrix composition and pivot offsets use binary64 coefficients. Mesh application evaluates those coefficients against exact vertex positions and rounds only the displayed coordinates.

Matrix coefficients and translations must be finite binary64 numbers. Input and output points and pivots must satisfy the existing coordinate bound. Coefficients and offsets can exceed that bound, provided intermediate arithmetic remains finite and the relevant points stay in range. Conditioning is evaluated independently of uniform scale. A well-conditioned matrix may still underflow or overflow when applied or composed. Arithmetic rejects non-finite intermediates. Tiny point results can round to zero.

To determine orientation, the engine first divides `A` by its largest absolute entry to obtain `M`. For nonsingular `M`, its reciprocal condition in the infinity norm is `|det(M)| / (‖M‖∞ ‖adj(M)‖∞)`. The engine rejects an all-zero matrix or an estimated reciprocal condition at or below `64 × Number.EPSILON`, about `1.42e-14`. A separate determinant cancellation bound scales with the absolute products in the determinant expansion. This catches nearly rank-one cases where the computed adjugate can also suffer cancellation. These checks are conservative floating-point estimates. They resolve determinant sign without imposing an absolute determinant threshold in the matrix's original scale.

`transformMesh` accepts frozen arrays, transforms every stored vertex, and copies all vertices and triangle tuples into independent output arrays. It retains face and vertex indices and face order. A negative determinant swaps the second and third corner of each face once. This preserves outward surfaces and the sign of inward or cavity shells. A positive determinant retains each triangle's corner order. In exact arithmetic, the resulting signed volume of an appropriately oriented closed shell is the original signed volume multiplied by `|det(A)|`.

Malformed input, unsupported coordinates, invalid or repeated face indices, and zero or unresolved source faces cause `RangeError`. Empty meshes return fresh empty arrays when the transform is valid. A position map detects distinct input positions that become exactly equal in the output, including unused vertices. Existing coincident positions keep their separate indices. Each output face must pass the degeneracy check. Its computed normal before any winding swap must point into the same hemisphere as the normal computed from its linearly transformed local edges. This catches orientation changes caused by coordinate rounding even when the transformed corners stay distinct. The check detects collapse and gross orientation errors. Smaller shape distortions remain possible, especially far from the origin.

## Edge incidence and adjacency

`getEdgeIncidence` keys a map by the ascending pair of endpoint indices, using the existing `edgeKey` format. Each record contains the ascending edge tuple and one incident record per triangle. The incident record stores the original triangle index and a direction of `+1` for ascending traversal or `-1` for descending traversal. A repeated side in a malformed triangle contributes one use with its first traversal, preserving the previous edge-count behavior. Validation reports repeated indices separately.

- Triangle adjacency joins triangles that share an undirected edge. An edge used by more than two triangles produces every incident pair.
- Vertex adjacency joins the distinct endpoints of triangle edges.
- Vertex-to-triangle incidence gives the triangles that reference each vertex once each.
- Adjacency and vertex incidence arrays use mesh indices as row indices. Unused vertices have empty rows.

A boundary edge has one incident triangle. A manifold interior edge has two. Three or more triangles form a non-manifold edge. `hasClosedEdgeConnectivity` checks for a non-empty surface with exactly two uses per edge. Validation also checks vertex neighborhoods and winding.

Each triangle incident to a vertex contributes its opposite edge to that vertex's **link**. A closed manifold link is one connected cycle, with degree two at every link vertex. A valid boundary link is one connected path, with two degree-one endpoints and degree two elsewhere. Branches, repeated links, and disconnected links flag non-manifold vertices. Two tetrahedral shells sharing only one vertex have disjoint cycles at that vertex despite having exactly two triangles per edge.

For each edge shared by two triangles, winding is locally consistent if their directions are opposite. `getInconsistentWindingEdges` returns the edges and both uses. `hasConsistentWinding` checks this local rule. A fully reversed shell still satisfies it. Boundary and overfull edges have their own diagnoses.

Connected components group triangle indices by shared edges via iterative depth-first search. A vertex-only contact leaves triangles in separate components. For traversal across an overfull edge, connecting each incident triangle to the first reaches the same component as a full set of pairwise links and requires linear work. Disconnected shells are allowed.

## Measurements

`getBoundingBox` scans all stored vertex coordinates, including unused vertices, for the minimum and maximum on each axis. It returns fresh tuples or `null` when the vertex array is empty.

Triangle area is half the length of the edge-vector cross product. Surface area sums face areas. Euler characteristic is `V - E + F` for referenced vertices, undirected triangulated edges, and triangles. Unused vertices do not affect this value.

`meshSignedVolume` sums oriented tetrahedral volumes. For a reference point `r` the contribution of a triangle is `dot(a - r, cross(b - r, c - r)) / 6`. The implementation evaluates the equivalent determinant `dot(a - r, cross(b - a, c - a)) / 6`, using local triangle edges to limit cancellation in the cross product. A vertex from each component serves as that component's reference point, keeping differences local even when shells are far apart. In a closed, consistently oriented component the reference-dependent terms cancel because the oriented area vectors sum to zero. Neumaier summation reduces error when adding terms of different magnitudes or signs.

Signed volume represents solid volume for closed, appropriately oriented surfaces. Outward shells contribute positive volume. Reversing winding negates the volume, so cavity shells can subtract from it. Open-surface results can depend on the chosen reference and face ordering. An empty mesh has zero surface area and signed volume. Signed volume alone cannot establish solid validity. Overlapping shells can yield a positive sum, and sufficiently small valid meshes can yield zero through underflow.

## Validation contract

`validateMesh(mesh: unknown)` accepts a runtime value. For a value that is not a non-array object with actual `vertices` and `triangles` arrays, it returns one `INVALID_MESH_CONTAINER` issue without entry indices. Given those arrays, it returns structured issues with the available vertex, triangle, edge, and related triangle indices. It checks finite and supported coordinates, integer indices in range, repeated indices, zero or unresolved area, non-finite geometry, duplicate index triples in any ordering, boundary and non-manifold edges, non-manifold vertices, and locally inconsistent winding. Triangles with unsafe indices or repeated corners are omitted from the topology checks. Diagnostics refer to original triangle indices. Geometry is skipped when a referenced vertex is non-finite. Connectivity utilities expect structurally usable index data. Validation is the entry point for inspecting malformed mesh data.

Validation preserves input vertices and triangle ordering. The canonical empty mesh passes validation, and unused finite vertices are allowed. A passing report establishes structural, numerical, and indexed topological properties. Global solid validity additionally requires checks for self-intersections, coincident faces with different indices, overlapping shells, shell nesting, and global orientation. These checks remain outside `validateMesh` and the transform APIs.

## Complexity

Let `V` be the stored vertex count, `F` the triangle count, `E` the number of undirected edges, and `kₑ` the number of incident triangles on edge `e`. Map and set operations are assumed to take constant time on average.

| Operation | Time | Additional space, including result |
| --- | --- | --- |
| Edge incidence, edge counts, Euler characteristic | `O(F)` | `O(E + F)` |
| Boundary, overfull edge, and winding scans | `O(F)` including incidence, `O(E)` with a prebuilt map | `O(E + F)` including incidence, up to `O(E)` with a prebuilt map |
| Full triangle adjacency | `O(F + Σₑ kₑ²)` | `O(E + F + Σₑ kₑ²)` upper bound |
| Vertex adjacency, vertex use, and vertex-link checks | `O(V + F)` | `O(V + F)` |
| Connected components and signed volume | `O(F)` | `O(F)` |
| Bounding box | `O(V)` | `O(1)` |
| Triangle area and normal | `O(1)` per triangle | `O(1)` per triangle |
| Surface area | `O(F)` | `O(1)` |
| Validation | `O(V + F)` | `O(V + F)` |
| Affine construction, point transformation, point distance | `O(1)` | `O(1)` |
| Affine composition of `k` transforms | `O(k)` | `O(k)` for the rest argument, `O(1)` working space |
| Mesh transformation | `O(V + F)` expected | `O(V + F)` including the copied mesh and position map |

## Exact predicates and oriented planes

`orient2D(a,b,c)` returns the sign of `(bx−ax)(cy−ay)−(by−ay)(cx−ax)`. A positive sign is counterclockwise in XY. `orient3D(a,b,c,p)` returns the sign of `((b−a)×(c−a))·(p−a)`. Positive places `p` on the side toward the right-handed normal of `[a,b,c]`. Both return `-1`, `0`, or `1` for the actual finite binary64 inputs, including subnormals. The engine decodes each input as a signed BigInt significand times a power of two and evaluates the determinant exactly. There is no floating-point filter.

`planeFromPoints` keeps an immutable anchor `a` and an approximate display unit normal `n`. Internally the plane retains the exact dyadic normal `N = (b−a)×(c−a)`. Collinear input fails with `RangeError`. Plane reversal negates both normals. `signedPlaneDistance` evaluates anchor-relative `N·(p−a)/‖N‖` with an approximate normal length. `classifyPointToPlane` uses `D = N·(p−a)` exactly and returns `FRONT`, `BACK`, or `ON_PLANE`. Zero tolerance means exact incidence. A finite nonnegative tolerance `ε` in model units includes points satisfying `D² ≤ ε²(N·N)`. A band classification can therefore include points on either side.

## Segment contacts and convex fragments

`intersectSegmentPlane` returns `none`, `endpoint`, `coplanar`, or `crossing`. Endpoint contacts reuse the caller's point object. Endpoint and whole-segment band contacts carry an `exact` flag. For opposite-side endpoints, the engine computes `t = da/(da−db)` and each crossing coordinate from `(da*b−db*a)/(da−db)`. Exact rational evaluation before rounding gives the same point in both traversal directions. Each output component is rounded to nearest binary64 with ties to even. The engine rejects an endpoint-collapsed crossing, a rounded parameter outside the open interval, or a rounded point outside the cut band. It also bounds Euclidean rounding error against the exact rational crossing by clearing the squared denominator. At zero tolerance every crossing coordinate must be exactly representable. With positive tolerance the result can differ from the exact crossing by up to that tolerance.

Convex polygons are immutable, winding-ordered vertex handles with an original supporting plane. Callers share one handle per indexed vertex. Input polygons require exact planarity and a simple, convex projection on the dominant normal axis. Output fragments retain that plane and are checked against its tolerance band and for exact projected convexity and winding. Collinear boundary vertices can remain in order. Repeated projected vertices, inconsistent winding, and degenerate or concave polygons fail explicitly. A split that would share a noncollinear band seam between the two children also fails.

`splitConvexPolygon` returns `front`, `back`, `coplanar`, `within-tolerance`, or `spanning`. A polygon that touches at a vertex or edge and otherwise lies on one side stays on that side. Exactly coplanar polygons carry `same` or `opposite` facing. An entirely band-classified polygon with a distinct support or rounded off-plane vertices has kind `within-tolerance`. For a spanning polygon, the splitter walks the ordered edges, shares on-plane vertices between the fragments, and inserts the same crossing handle in both. Re-splitting a fragment with a tighter tolerance may reject earlier rounded vertices if they fall outside the new support band.

Each cut context fixes one plane and tolerance. It assigns vertex identity keys and caches crossings by the ascending unordered endpoint pair. Both edge directions and adjacent polygons sharing those handles get the same crossing handle and coordinates. A new handle records the cutting plane and the two source handles, which may themselves be results of previous cuts. Cache identity is scoped to the context. Separate handles at equal coordinates stay separate.

Planes, segments, polygon vertices, and produced crossings use the existing `1e100` coordinate cap. Exact predicate signs cover all finite binary64 inputs independently of that cap. The ability to split within the cap depends on representability, tolerance, and fragment geometry. The engine does not guarantee that every supported primitive or positive-volume feature can be split at extreme scales.

## Broad phase and intended Boolean contract

`boundingBoxesOverlap` tests closed AABBs on all three axes. Face, edge, and point touching count as overlap, as does containment. `boundingBoxContainsPoint` includes boundaries. A `null` box represents empty bounds and contains and overlaps nothing. These broad-phase questions use exact coordinate comparisons and provide no proof of solid intersection.

Regularized solid intersection uses the canonical empty mesh for empty solid results. Contacts limited to points, edges, or faces have geometric classifications and contribute no positive volume. Identical and coincident surfaces require explicit Boolean handling. Structural checks on reconstructed boundaries and the remaining global solid checks are described below.

For maximum intermediate integer bit width `B`, an exact predicate or plane classification uses a constant number of BigInt additions, shifts, comparisons, and multiplications. A crossing adds a constant number of BigInt divisions and bit-length conversions. Binary64 inputs and bounded polynomial degree bound `B`, though cancellation and exponent spread can increase actual costs. Per (n)-vertex polygon the ordered split makes (O(n)) classifications and cache lookups with expected constant-time map operations. Supporting-plane and projected convexity checks cost (O(n²)) exact predicate calls overall, with (O(n)) temporary and output storage. The plane-scoped cache retains (O(c)) crossing records for (c) distinct crossed edges, with provenance referencing their source vertices.

## Boolean operands and tolerance

`union`, `intersection`, and `difference` accept readonly indexed meshes and return independent mutable indexed meshes. Canonical empty meshes are supported. Nonempty operands must have embedded, bounded, consistently oriented closed manifold boundaries. They pass local validation, triangle contact checks, and shell orientation checks before clipping or shortcuts. Each edge-connected shell must have nonzero exact signed volume, and the sum must be positive. The shell check sums dyadic tetrahedral determinants and compares the sign to nesting parity. Exterior shells are outward, cavities are inward, and an island within a cavity is outward again.

The default tolerance is `64 × Number.EPSILON` times the largest side length of either operand's referenced AABB. The caller can override it with a finite nonnegative distance in model units. Phase 5's standalone splitter retains its distance-band behavior. BSP splitting uses exact side decisions, including points close to a plane. A fragment on a distinct parallel support wholly within the cut band is rejected as ambiguous. A positive tolerance limits the Euclidean rounding error of exported points and their distance from each incident support. Zero requires exact binary64 representation of crossings. The engine does not increase the tolerance to recover a failed operation.

## BSP construction and clipping

Each node stores an oriented splitting plane, coplanar polygons, and front and back children. Its first polygon deterministically chooses the plane. An absent front child is exterior, and an absent back child is interior. An empty root initially describes all exterior. Complementing an empty root toggles it to all interior. Complementing a nonempty tree reverses its splitting planes and polygon winding and swaps front and back children. The node link structure remains stable when clipping removes boundary polygons.

Mesh conversion creates one handle per referenced index per operand. A source handle carries its operand namespace and index. Each polygon retains its source supporting plane after splitting. Phase 5 split contexts are reused by plane identity and its reversed counterpart, so clipping and inversion can share intersection handles. Crossing provenance retains the cutting plane and the two endpoint handles. During clipping, same-facing coplanars go to the front and opposite-facing coplanars go to the back. The front leaf keeps polygons and the back leaf discards them.

Let `X.clipTo(Y)` remove polygons inside `Y` and `invert` complement a tree. Union clips `A` to `B` and then `B` to the remaining `A`. It inverts `B`, clips it again to `A`, restores its orientation, and joins the selected boundaries for reconstruction. The second clip removes redundant coincident faces. Intersection uses the complements in `A ∩ B = ¬(¬A ∪ ¬B)` with ordered clipping to retain one coincident boundary. It inverts `A`, clips `B` to `A`, inverts `B`, clips each tree to the other in that order starting with `A`, combines them, then inverts the result. Difference uses `A − B = ¬(¬A ∪ B)` and wraps the union sequence in an initial and final inversion of `A`. Reversing faces with the complement makes the subtracted boundary face into the new cavity.

Operands with at least 32 supporting planes are tested against all their own half-spaces. A proven convex operand uses a flat list of planes instead of a one-sided BSP chain. Clipping caches exact vertex classifications, skips planes that contain the whole polygon on their interior side, and rejects polygons with a separating plane before splitting. With two proven convex operands, each input boundary is clipped once. The operation chooses which portions on coplanar faces survive according to their facing and operand order.

Empty and strictly AABB-separated operands use direct set identities. When closed AABBs meet with zero overlap along an axis, the engine checks the exact extrema before using the empty intersection and unmodified exterior difference identities. Union still processes contact to remove a shared internal face or diagnose a non-manifold boundary. Identical indexed operands are copied for union and intersection and produce the canonical empty difference.

## Phase 6B reconstruction

Phase 6A rounded new points before later cuts consumed them. In the four- and eight-sided through-cylinder probes, independently derived seam vertices differed by up to about `1.24e-16` model units. Intersection reached reconstruction with open edge chains. Union and difference produced same-facing projected overlaps between adjoining fragments of the same cube face. Keeping the original cut decisions **and** exact crossing coordinates eliminates those inconsistent subdivisions. Exact construction alone exposed another problem: redundant subdivisions of the same planar surface can be too close to represent as distinct binary64 vertices.

The BSP now carries a canonical integer homogeneous position `(X,Y,Z,W)`, representing `(X/W,Y/W,Z/W)` with positive `W`. For plain input meshes, the positions encode their actual binary64 coordinates. Engine-generated spheres and cylinders carry exact positions from their sampled directions and dimensions. Transforms preserve exact affine images of those positions and of previous Boolean constructions. Supporting planes are derived from the exact points. If `da` and `db` are the homogeneous plane evaluations of endpoints `A` and `B`, the exact crossing has homogeneous coordinates `da B − db A`. The common factor is removed with a GCD. Independent cut sequences that establish the same rational point therefore receive the same position key. Topological identity comes from source handles within an operand, or from a reconciled output index validated against the resulting boundary. Merely close positions do not establish either identity.

Clipping and inversion still select the boundary using the BSP's solid-membership rules. Surviving fragments are grouped by exact support and orientation. An exact projected test checks for genuine positive-area overlap on equal supports, including opposite-facing overlap. Such overlap fails explicitly. Within each oriented group, exact subdivision makes adjoining edges agree. Opposite directed edges cancel only after that matching proves they are internal to the selected planar region. Remaining loops retain holes and exterior contours. Redundant collinear vertices are removed at this stage, before any output index is assigned.

Conformance then re-inserts any surviving vertex that lies strictly inside a boundary edge in the **exact construction**, even if its rounded XYZ coordinates are slightly off that edge. Vertices are sorted by exact dominant-coordinate order. This handles rounded T-junctions backed by source and cutting geometry without using a proximity weld. All incident regions reuse the same index. The triangulator peels winding-correct triangles from the oriented region boundary, testing all remaining loops so diagonals cannot cross the boundary, skip vertices, or fill a hole. It checks emitted triangles again with binary64 coordinates, checks every vertex against its incident support band, and rejects distinct exact vertices that round to the same output position.

A weak cache keeps rational positions for generated sphere and cylinder meshes, transformed meshes, and Boolean results. It also stores the original supporting planes of Boolean results. Reuse checks a complete snapshot of coordinates and indices before applying cached data. A modified, serialized, or independently copied mesh is treated as a fresh binary64 input. Shapes and topology still travel through the existing indexed representation.

## Geometric checks, budgets, and supported cases

Local mesh validation still checks closed edge incidence, manifold vertex links, nondegenerate triangles, and consistent winding. The Boolean check additionally indexes closed triangle AABBs in a bounding-volume hierarchy and uses exact narrow-phase checks on the actual binary64 operand and result triangles. Coplanar triangles use projected overlap and contact tests. Noncoplanar triangles use exact plane sections and interval intersection on their common line. The shared indexed edge or vertex is allowed. Other intersections, overlaps, and shell contacts fail explicitly.

For disjoint shells with strictly nested bounds, exact ray parity decides geometric nesting before shell winding is checked. A ray hitting an edge or vertex is retried in a deterministic set of integer directions. If all eight rays are ambiguous, the operation reports unsupported topology. This check and the pairwise narrow phase apply to bounded, nondegenerate triangulated shells. They provide no repair for self-intersection, touching shells, non-manifold boundaries, or unresolved coincident surfaces. Local manifold validation alone does not prove solid validity.

Errors carry `INVALID_OPERAND`, `AMBIGUOUS_GEOMETRY`, `UNSUPPORTED_TOPOLOGY`, `RECONSTRUCTION_FAILED`, or `RESOURCE_LIMIT`. Defaults remain 128 BSP levels, 50,000 input or generated fragments counted cumulatively, and 2,000,000 units of work. Depth is capped at 256. The budget also charges region triangulation, conformance candidates, triangle contact pairs, nesting rays, and BigInt crossings. Large exact operations are charged by a squared limb-width estimate in 128-bit units, with an upper limit of 16,384 bits on charged operations. Poor splitting order can still produce deep trees and rapidly growing fragment populations.

Within a support group of `P` fragments, projected overlap tests examine up to `O(P²)` candidate pairs. Conformance searches three sorted coordinate indexes for edge candidates, with an `O(EV)` worst case for `E` edges and `V` positions. The region triangulator can take `O(V⁴)` predicate calls in the worst case if many candidate ears fail, with linear region storage. The contact hierarchy has a quadratic worst case in the number of faces and uses linear storage. Memory also depends on live BSP fragments, exact coordinates, plane caches, and provenance. BigInt operation cost grows with operand bit width.

Centered 4-, 8-, and 16-segment cylinders of radius 0.7 and height 3 pass all three operations with a side-2 cube. The expected intersection is twice the polygonal base area. Tilted cylinders, representative sphere, cone and pyramid cuts, and consecutive cylindrical holes are covered by regression tests. Remaining limits include true overlapping surviving coplanar interiors, rounding collisions at genuine feature vertices, and work exhaustion on highly tessellated or heavily fragmented operands. A tolerance-band ambiguity between distinct exact parallel supports requires positive-area projected overlap of the finite faces. The sphere–cylinder audit records the tested tessellations and unsupported contacts. [Sphere and cylinder audit](SPHERE_CYLINDER_AUDIT.md)

```ts
import { cube, cylinder, difference, meshSignedVolume } from "./src/engine/geometry.ts";

const drilled = difference(cube(2), cylinder(0.7, 3, 8));
const volume = meshSignedVolume(drilled); // approximately 5.228141418
```

Run the engine regressions with `npm test` on a Node runtime with built-in TypeScript type stripping. The test and build commands were exercised with Node 24.

The Phase 7 scene, worker, renderer, and interactive benchmarks are documented in [Application Design](APPLICATION_DESIGN.md).
