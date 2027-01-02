# CuraEngine and PrusaSlicer benchmark

This benchmark compares the pinned Debian Linux/amd64 builds of CuraEngine 5.0.0 and PrusaSlicer 2.9.2. It uses one set of STL files produced from CSG Studio meshes and a generic single-extruder Marlin profile. These are the implementations under test, so the results apply to these versions and profiles. [Debian CuraEngine package](https://packages.debian.org/trixie/cura-engine), [Debian PrusaSlicer package](https://packages.debian.org/trixie/prusa-slicer)

## Result and recommendation

**Use PrusaSlicer 2.9.2 for the first CSG Studio integration.** It passed all 30 measured slices and all 20 follow-up bracket attempts. CuraEngine 5.0.0 passed 29 of 30 and 16 of 20, respectively. CuraEngine was faster and lighter, whereas PrusaSlicer had reproducible toolpaths and kept its print estimates in the G-code. For this editor, reliable completion on mechanical parts outweighs the extra server resources measured on these fixtures.

[Per-run benchmark CSV](results/benchmark.csv) · [Bracket repeatability CSV](results/bracket-repeatability.csv) · [STLs, sample G-code, and exact failure logs](results/samples.zip) · [Host, image, profile, and source hashes](results/environment.json)

## Run the benchmark

From the repository root on Linux x86-64, use Node 24 or later, Python 3.10 or later, and Docker with BuildKit. The initial image builds download Debian packages. Slicing containers run with networking disabled, one pinned logical CPU, a 1 GiB memory limit, a non-root user, and a read-only root filesystem. The runner copies files through Docker streams and uses temporary files inside each container. It runs no printer transport.

```sh
python3 benchmarks/slicers/run.py --output /tmp/csg-slicer-run --repeats 5
python3 -m unittest discover -s benchmarks/slicers -v
npm test
npm run build
npm run lint
```

Use a new output directory for each run. The bracket follow-up uses the previously built images.

```sh
python3 benchmarks/slicers/run.py --output /tmp/csg-bracket-repeat --model mechanical-bracket --repeats 20 --skip-build
```

The runner exits when all requested cases have been recorded. Exit status 1 records an observed slicing or validation failure. The output directory still contains all attempted rows and logs. The first available logical CPU is selected unless `--cpu` is supplied. To generate the STL set or build the benchmark images separately:

```sh
node benchmarks/slicers/generate.ts /tmp/csg-benchmark-stls
docker build --platform linux/amd64 --target cura -t csg-slicer-bench-cura:5.0.0 benchmarks/slicers
docker build --platform linux/amd64 --target prusa -t csg-slicer-bench-prusa:2.9.2 benchmarks/slicers
python3 benchmarks/slicers/run.py --output /tmp/csg-slicer-repeat --repeats 5 --skip-build
```

The Dockerfile pins the Debian base digest, slicer packages, and the Cura settings package. The measured PrusaSlicer image used the declared packages from a prefilled APT cache after a mirror timeout. The PrusaSlicer archive was checked against Debian's published SHA-256. [Debian package checksum](https://packages.debian.org/trixie/amd64/prusa-slicer/download) Debian's trixie repositories supply the transitive dependencies. The outcome records the built image IDs, package inventories, profile and input hashes, and host details so dependency or fixture changes can be identified. See [the CLI invocations](slice.sh), [Cura's CLI documentation](https://manpages.debian.org/trixie/cura-engine/CuraEngine.1.en.html), and [the pinned PrusaSlicer release](https://github.com/prusa3d/PrusaSlicer/releases/tag/version_2.9.2).

## Repository audit and export

- The root Dockerfile builds the React/Vite frontend and serves it through Nginx. Compose connects it to the Node backend and MySQL. The slicer Dockerfile is a separate benchmark build context. [Application Dockerfile](../../Dockerfile), [Compose configuration](../../compose.yaml)
- Print preparation displays the shared scene viewport and draft layer height and infill. Slice and G-code export are disabled. The editor's design export is a command journal for replay, and the viewport receives rebased Float32 display arrays that can omit tiny faces. [Print page](../../src/pages/PrintPreparationPage.tsx), [CAD client](../../src/cad/client.ts), [Display mesh](../../src/cad/render-mesh.ts)
- The benchmark exports authoritative indexed meshes from the TypeScript engine through `encodeBinaryStl`. The map `(x, y, z) → (x, −z, y)` is a +90° rotation about X with determinant +1. The export uses millimeter coordinates and then translates each fixture to XY center (110, 110) and build plate Z=0. The exporter validates the actual Float32 triangles, rejects merged vertices and reversed faces, and rejects placement with over 0.001 mm of vertex error. The benchmark additionally checks dimension drift and relative volume drift. [STL exporter](../../src/cad/stl.ts), [STL tests](../../src/cad/tests/stl.test.ts)

| Fixture | Construction in the CSG engine |
| --- | --- |
| Calibration cube | 20 mm on each side |
| Hollow cylinder | Radius 14 mm, 22 mm high, with a radius-10 mm axial through-bore. Both use 48 facets around the ring |
| Block with two through-holes | 40×18×28 mm in CAD XYZ, with offset radius-4 and radius-5 mm vertical bores |
| Mechanical bracket | Union of a 38×6×24 mm base and a 6×30×24 mm upright. Two vertical and two horizontal radius-2.8 mm mount holes |
| Overhang test | Union of a 24 mm upright and two 4 mm-thick shelves, with successive unsupported reaches of 12 mm and 22 mm measured from the upright |
| Sphere–cylinder Boolean result | Union of the editor-default radius-10 mm sphere (8×4) and radius-7 mm, height-30 mm cylinder (16 segments). The cylinder provides a flat bed contact |

The two slicers receive identical STL bytes for a model. The generator records both the SHA-256 and the Float32 round-trip measurements. A preliminary sphere–cylinder difference with a vanishing-width annular bed contact caused CuraEngine to omit the first model deposition layer. The primary fixture uses the union so the round solid has a printable flat base without changing the layer checks. [Fixture generator](generate.ts)

## Comparison controls

| Setting | Shared target |
| --- | --- |
| Printer and material | Generic Cartesian Marlin, 220×220×250 mm, one 0.4 mm nozzle, 1.75 mm PLA, 205 °C nozzle, 60 °C bed |
| Layers and walls | 0.20 mm first and regular layers, nominal 0.40 mm lines, two perimeters, four top and four bottom layers |
| Infill and adhesion | 20% rectilinear/lines at alternating 45° and 135°, zero skirt, brim, and raft |
| Speeds | 20 mm/s first-layer printing, 30 external perimeter, 35 internal perimeter and skin, 45 infill, 150 travel, 25 bridges, 40 support and 35 interface |
| Motion targets | 500 mm/s² print acceleration, 1,000 travel acceleration, 0.8 mm retraction at 35 mm/s |
| Supports | Automatic build-plate-only support, 45° threshold, rectilinear lines, nominal 2.5 mm spacing, 0.20 mm contact gap, two upper interface layers |

Profiles target comparable settings for this printer. Support spacing and angle definitions, bridging, Arachne wall placement, extrusion area, cooling schedules, and planning algorithms can differ. Prusa's support angle is measured from the horizontal, and 45° gives the same geometric threshold as its complement. [Cura machine profile](profiles/cura-printer.def.json), [Cura extruder profile](profiles/cura-extruder.def.json), [Prusa profile](profiles/prusa.ini), [Prusa support settings](https://help.prusa3d.com/article/support-material_1698)

The runner does one warm-up per model and slicer, then five measured slices per pair. It alternates which engine starts each round and runs jobs sequentially. GNU time measures wall time inside the container to 10 ms resolution and the slicer process's peak resident memory in KiB. Image builds, STL generation, container startup, output retrieval, and validation run outside that measurement. Raw G-code byte counts precede compression. Native estimated print time and filament are recorded alongside an independent parser's deposited filament and distance-over-feed motion time. The latter excludes acceleration, heating, and homing time.

The checker verifies millimeter and positioning modes, heating and shutdown commands, the tested Marlin command set, finite in-bed motion, deposition layer order and extent, model coverage, bore clearances, and presence of support on the overhang. It applies the 0.20 mm cadence to model deposition and validates support planes separately. The PrusaSlicer overhang uses additional support Z heights such as 0.496 mm and 1.088 mm while its model retains regular 0.20 mm layers. G-code hashes include all bytes, while command hashes exclude comment and timestamp differences. Static checks establish plausibility for the generic profile. Physical print quality, printer-specific start/end behavior, and actual print time require hardware validation. [Checker](gcode.py), [Marlin absolute extrusion mode](https://marlinfw.org/docs/gcode/M082.html)

## Measured results

The host was an Intel Core i5-1245U on x86-64 Linux, running Docker 29.10.2-ce and Node 26.15.1. Each slicer used logical CPU 0. The separate fixture preflight decoded the actual STL bytes and independently checked normals, edge incidence, bounds, and signed volume. All six preserved bounding dimensions. The largest vertex displacement was 0.0000054 mm, and the largest relative volume error was 0.0000257%. [STL manifest and SHA-256 hashes](results/models.json)

Each performance entry is the median of successful measured runs. Slicer wall time includes the CLI and its output generation. G-code sizes are measured on the original uncompressed files. Estimated print duration and filament come from the slicer, in seconds and meters.

| Fixture | Slicer | Passed | Wall ms | Peak RSS MiB | G-code KiB | Print s | Filament m |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Calibration cube | CuraEngine | 5/5 | 80 | 10.46 | 229.9 | 1,391 | 1.273 |
| Calibration cube | PrusaSlicer | 5/5 | 220 | 108.23 | 183.3 | 1,462 | 1.312 |
| Hollow cylinder | CuraEngine | 5/5 | 1,240 | 17.40 | 1,283.8 | 1,946 | 1.556 |
| Hollow cylinder | PrusaSlicer | 5/5 | 2,570 | 120.31 | 1,004.3 | 2,002 | 1.601 |
| Two through-holes | CuraEngine | 5/5 | 770 | 13.23 | 1,074.5 | 3,282 | 2.904 |
| Two through-holes | PrusaSlicer | 5/5 | 1,290 | 113.35 | 693.3 | 3,315 | 2.983 |
| Mechanical bracket | CuraEngine | 4/5 | 410 | 12.37 | 591.3 | 2,257 | 1.772 |
| Mechanical bracket | PrusaSlicer | 5/5 | 880 | 111.33 | 540.0 | 2,381 | 1.897 |
| Overhang test | CuraEngine | 5/5 | 110 | 10.76 | 336.3 | 1,803 | 1.493 |
| Overhang test | PrusaSlicer | 5/5 | 360 | 108.81 | 299.1 | 1,788 | 1.548 |
| Sphere–cylinder union | CuraEngine | 5/5 | 230 | 11.89 | 311.0 | 1,062 | 0.877 |
| Sphere–cylinder union | PrusaSlicer | 5/5 | 890 | 110.31 | 275.4 | 1,067 | 0.892 |

- **Reliability.** CuraEngine exited during support generation in one measured bracket run and four of the 20 paired follow-up runs. The failed rows retain their measured process time, RSS, and diagnostic reference. A CuraEngine sphere–cylinder warm-up failed at the same stage. Each recorded failure exited with status 1 and logged `[ERROR] Unknown exception.` An earlier Cura-only probe recorded 11 bracket failures in 20 attempts while the images were still being prepared. The controlled paired follow-up is the comparison of record. [Primary warm-up data](results/warmup.csv), [Bracket warm-up data](results/bracket-warmup.csv), [Failure logs in the sample archive](results/samples.zip)
- **Runtime.** CuraEngine was 1.7–3.9× faster by per-fixture median. The maximum observed RSS was 20.14 MiB for CuraEngine and 120.59 MiB for PrusaSlicer. The benchmark's Cura image was 131 MB and the Prusa image 1.83 GB by Docker's reported size. PrusaSlicer's Debian package includes GUI-linked dependencies, although the CLI executed without a display. [Run metadata](results/environment.json), [Cura package inventory](results/cura-packages.tsv), [Prusa package inventory](results/prusa-packages.tsv)
- **G-code and print estimates.** PrusaSlicer emitted smaller G-code on all six fixtures. Its estimates used slightly more filament on each fixture and predicted a shorter print only on the overhang. The independent deposition tally differed from native filament estimates by at most 0.0044 mm. Both slicers emitted 120 model layers for the overhang, with 99 CuraEngine support planes and 68 PrusaSlicer support planes. [Per-run dataset](results/benchmark.csv)
- **Toolpaths and compatibility.** Every successful measured output passed the static Marlin checks, including the bore probes and the overhang support check. PrusaSlicer's command hash matched across the five repetitions of every fixture after stripping comments. CuraEngine had four or five different command hashes per fixture among its successful runs. The comparison covers the configured single-tool Marlin command set. Firmware variants, bed offsets, and vendor start/end macros need their own compatibility checks. [G-code checker](gcode.py), [Generated samples](results/samples.zip)
- **Integration effort.** PrusaSlicer takes one INI and preserves the input placement with `--dont-arrange`. Its G-code footer includes usable time and filament estimates. CuraEngine needs matching printer and extruder definitions, a CLI bed-coordinate adjustment, and an adapter that reads the final diagnostics because the standalone G-code header can contain placeholder totals. Both ran as separate non-root container processes. [CLI wrapper](slice.sh), [Profiles](profiles)

The comparison is scoped to the two pinned Debian builds, one host, six compact fixtures, and one printer profile. Printer timing and quality remain hardware-dependent. For a first integration, the benchmark supports keeping STL serialization in the CAD worker and running PrusaSlicer in a separate backend job. The exporter and benchmark are standalone.

## Redistribution

Both slicers are AGPLv3-family programs. For redistributing the built slicer images, review AGPL sections 4–6 for notices, license terms, and provision of the exact corresponding source (including the Debian packaging patches). Section 13 applies to a modified version that supports network interaction. Running separate CLIs against STL files gives CSG Studio a clean technical boundary. How code is linked, modified, deployed, or combined for distribution matters to the licensing analysis. Also review the Cura definition resources and transitive packages before publishing a combined image. This benchmark provides build recipes, profiles, and generated artifacts. [CuraEngine license](https://github.com/Ultimaker/CuraEngine/blob/main/LICENSE), [PrusaSlicer 2.9.2 license](https://github.com/prusa3d/PrusaSlicer/blob/version_2.9.2/LICENSE), [Cura Debian source and copyright](https://packages.debian.org/trixie/cura)
