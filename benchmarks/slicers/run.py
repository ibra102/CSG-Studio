#!/usr/bin/env python3
"""Generate STL fixtures and benchmark both local Docker slicer images."""
import argparse
import csv
import gzip
import hashlib
import json
import math
import os
import platform
import struct
import subprocess
import tarfile
from contextlib import ExitStack
from io import BytesIO
from pathlib import Path

from gcode import inspect_gcode

BENCH = Path(__file__).resolve().parent
ROOT = BENCH.parent.parent
IMAGES = {
    "cura": ("csg-slicer-bench-cura:5.0.0", "cura-engine", "1:5.0.0-5"),
    "prusa": ("csg-slicer-bench-prusa:2.9.2", "prusa-slicer", "2.9.2+dfsg-1"),
}
FIELDS = """
model slicer package_version replicate stl_sha256 stl_triangles stl_bytes
slice_success exit_code slice_wall_ms peak_rss_kib cpu_user_ms cpu_system_ms
toolpath_check validation_notes gcode_bytes gcode_sha256 commands_sha256
native_print_seconds native_filament_mm deposition_filament_mm support_filament_mm
nominal_motion_seconds model_layers support_layers model_segments support_segments extrusion_z_max_mm commands
""".split()


def call(args, **kwargs):
    return subprocess.run(args, cwd=ROOT, check=True, **kwargs)


def docker_text(*args):
    return call(["docker", *args], capture_output=True, text=True).stdout.strip()


def build(output):
    for target, (tag, _, _) in IMAGES.items():
        print(f"Building {target} image", flush=True)
        with (output / f"build-{target}.log").open("wb") as log:
            call(["docker", "build", "--platform", "linux/amd64", "--target", target, "-t", tag, str(BENCH)],
                 stdout=log, stderr=subprocess.STDOUT)


def verify_stl(data, model):
    count, = struct.unpack_from("<I", data, 80)
    if count != model["triangleCount"] or len(data) != 84 + 50 * count:
        raise ValueError(f"Malformed STL record count for {model['model']}")
    edges = {}
    vertices = set()
    volume_terms = []
    for *coordinates, attribute in struct.iter_unpack("<12fH", data[84:]):
        normal, a, b, c = (tuple(coordinates[i:i + 3]) for i in (0, 3, 6, 9))
        u = [b[i] - a[i] for i in range(3)]
        v = [c[i] - a[i] for i in range(3)]
        area = [u[(i + 1) % 3] * v[(i + 2) % 3] - u[(i + 2) % 3] * v[(i + 1) % 3] for i in range(3)]
        if attribute or not math.fsum(x * y for x, y in zip(normal, area)) > 0:
            raise ValueError(f"Invalid STL facet in {model['model']}")
        volume_terms.append(math.fsum(x * y for x, y in zip(a, area)) / 6)
        for start, end in ((a, b), (b, c), (c, a)):
            key = tuple(sorted((start, end)))
            edges.setdefault(key, []).append(start < end)
        vertices.update((a, b, c))
    if any(sorted(uses) != [False, True] for uses in edges.values()):
        raise ValueError(f"STL boundary is open or inconsistently oriented for {model['model']}")
    measured = {name: [extreme(point[i] for point in vertices) for i in range(3)]
                for name, extreme in [("min", min), ("max", max)]}
    if measured != model["boundsMm"] or not math.isclose(math.fsum(volume_terms), model["encodedVolumeMm3"], rel_tol=1e-9):
        raise ValueError(f"STL bounds or volume differ from the manifest for {model['model']}")


def inputs_for_container(folder, models):
    content = BytesIO()
    with tarfile.open(fileobj=content, mode="w") as archive:
        for model in models:
            path = folder / model["file"]
            data = path.read_bytes()
            if hashlib.sha256(data).hexdigest() != model["sha256"]:
                raise ValueError(f"STL hash changed for {path.name}")
            verify_stl(data, model)
            archive.add(path, arcname=model["file"])
    return content.getvalue()


def start_containers(stack, cpu, input_tar, output):
    containers = {}
    info = {}
    for slicer, (tag, package, version) in IMAGES.items():
        image = json.loads(docker_text("image", "inspect", tag))[0]
        # Run the inspected image ID so a change to a local tag cannot change a run.
        container = docker_text(
            "run", "--detach", "--platform", "linux/amd64", "--pull", "never",
            "--network", "none", "--read-only", "--cap-drop", "ALL",
            "--security-opt", "no-new-privileges", "--user", "65532:65532",
            "--cpuset-cpus", str(cpu), "--memory", "1g", "--memory-swap", "1g", "--pids-limit", "128",
            "--tmpfs", "/work:rw,noexec,nosuid,nodev,mode=1777,size=128m",
            "--tmpfs", "/tmp:rw,noexec,nosuid,nodev,mode=1777,size=64m", "--workdir", "/work",
            image["Id"], "sleep", "infinity",
        )
        stack.callback(subprocess.run, ["docker", "rm", "-f", container], capture_output=True, check=False)
        installed = docker_text("exec", container, "dpkg-query", "-W", "-f=${Version}", package)
        if installed != version:
            raise ValueError(f"{slicer} package changed: {installed} instead of {version}")
        profiles = [BENCH / "profiles" / "prusa.ini"] if slicer == "prusa" else sorted((BENCH / "profiles").glob("cura-*.json"))
        checksums = {}
        for profile in profiles:
            built = docker_text("exec", container, "sha256sum", f"/bench/profiles/{profile.name}").split()[0]
            if built != hashlib.sha256(profile.read_bytes()).hexdigest():
                raise ValueError(f"Rebuild {tag} to pick up {profile.name}")
            checksums[profile.name] = built
        call(["docker", "exec", "-i", container, "sh", "-ec", "mkdir models; tar -xf - -C models"],
             input=input_tar, capture_output=True)
        containers[slicer] = container
        inventory = docker_text("exec", container, "dpkg-query", "-W", "-f=${Package}\t${Version}\n")
        (output / f"{slicer}-packages.tsv").write_text(inventory + "\n")
        info[slicer] = {
            "tag": tag, "image_id": image["Id"], "image_size_bytes": image["Size"],
            "architecture": image["Architecture"], "package": package, "version": version, "profiles_sha256": checksums,
        }
    return containers, info


def slice_model(container, slicer, model, repetition, output):
    name = model["model"]
    call(["docker", "exec", container, "rm", "-f", "output.gcode", "metrics.txt"], capture_output=True)
    session = subprocess.run(
        ["docker", "exec", container, "timeout", "-k", "5s", "90s", "sh", "/bench/slice.sh", slicer, name],
        cwd=ROOT, capture_output=True, check=False, timeout=105,
    )
    suffix = str(repetition) if repetition else "warmup"
    log = output / "logs" / f"{slicer}-{name}-{suffix}.log"
    log.write_bytes(session.stdout + session.stderr)
    result = dict(
        model=name, slicer=slicer, package_version=IMAGES[slicer][2], replicate=repetition,
        stl_sha256=model["sha256"], stl_triangles=model["triangleCount"], stl_bytes=model["bytes"],
        slice_success=0, exit_code=session.returncode,
    )
    stats = subprocess.run(["docker", "exec", container, "cat", "metrics.txt"], cwd=ROOT,
                           capture_output=True, text=True, check=False)
    if stats.returncode == 0 and stats.stdout.strip():
        wall, rss, user, system = stats.stdout.splitlines()[-1].split(",")
        result.update(slice_wall_ms=round(1000 * float(wall)), peak_rss_kib=int(rss),
                      cpu_user_ms=round(1000 * float(user)), cpu_system_ms=round(1000 * float(system)))
    if session.returncode == 0:
        artifact = subprocess.run(["docker", "exec", container, "cat", "output.gcode"], cwd=ROOT,
                                  capture_output=True, check=False)
        if artifact.returncode == 0 and artifact.stdout:
            result["slice_success"] = 1
            result.update(inspect_gcode(artifact.stdout, slicer, model, session.stderr.decode(errors="replace")))
            sample = output / "samples" / f"{slicer}-{name}.gcode.gz"
            if repetition and result["toolpath_check"] == "pass" and not sample.exists():
                sample.write_bytes(gzip.compress(artifact.stdout, compresslevel=9, mtime=0))
        else:
            result["validation_notes"] = "slicer exited successfully without G-code"
    else:
        result["validation_notes"] = f"slicer exit {session.returncode}; see {log.name}"
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, required=True, help="New or empty output directory")
    parser.add_argument("--repeats", type=int, default=5)
    parser.add_argument("--model", action="append", help="Measure only this fixture. Can be repeated.")
    parser.add_argument("--cpu", type=int, default=None, help="One Linux logical CPU, default first allowed")
    parser.add_argument("--skip-build", action="store_true", help="Use already built images after checking profiles and versions")
    args = parser.parse_args()
    if args.repeats < 1:
        parser.error("--repeats must be positive")
    cpus = sorted(os.sched_getaffinity(0))
    cpu = cpus[0] if args.cpu is None else args.cpu
    if cpu not in cpus:
        parser.error(f"the selected CPU is outside the available affinity {cpus}")
    output = args.output.resolve()
    if output.exists() and any(output.iterdir()):
        parser.error("--output must be new or empty")
    output.mkdir(parents=True, exist_ok=True)
    (output / "logs").mkdir()
    (output / "samples").mkdir()
    models_dir = output / "models"
    call(["node", str(BENCH / "generate.ts"), str(models_dir)])
    models = json.loads((models_dir / "models.json").read_text())
    if args.model:
        unknown = set(args.model).difference(model["model"] for model in models)
        if unknown:
            parser.error("unknown fixture " + ", ".join(sorted(unknown)))
        models = [model for model in models if model["model"] in args.model]
    if not args.skip_build:
        build(output)

    failed = False
    with ExitStack() as stack:
        containers, images = start_containers(stack, cpu, inputs_for_container(models_dir, models), output)
        metadata = {
            "node": call(["node", "--version"], capture_output=True, text=True).stdout.strip(),
            "linux": platform.platform(), "docker_server": docker_text("version", "--format", "{{.Server.Version}}"),
            "cpu_model": next((line.partition(":")[2].strip() for line in Path("/proc/cpuinfo").read_text().splitlines()
                               if line.startswith("model name")), platform.processor()),
            "logical_cpu": cpu, "memory_cap_mib": 1024, "repeats": args.repeats, "images": images,
            "source_revision": call(["git", "rev-parse", "HEAD"], capture_output=True, text=True).stdout.strip(),
            "benchmark_sources_sha256": {
                str(path.relative_to(ROOT)): hashlib.sha256(path.read_bytes()).hexdigest()
                for path in [BENCH / name for name in ("Dockerfile", "generate.ts", "gcode.py", "run.py", "slice.sh")]
                + [ROOT / "src/cad/stl.ts"]
            },
        }
        (output / "environment.json").write_text(json.dumps(metadata, indent=2) + "\n")
        with (
            (output / "benchmark.csv").open("w", newline="") as dataset,
            (output / "warmup.csv").open("w", newline="") as warmup,
        ):
            writer = csv.DictWriter(dataset, FIELDS)
            warmup_writer = csv.DictWriter(warmup, FIELDS)
            writer.writeheader()
            warmup_writer.writeheader()
            for repetition in range(args.repeats + 1):
                for model in models:
                    engines = list(IMAGES) if repetition % 2 == 0 else list(reversed(IMAGES))
                    for slicer in engines:
                        record = slice_model(containers[slicer], slicer, model, repetition, output)
                        print(f"{repetition or 'warmup'} {slicer} {model['model']}: "
                              f"{record.get('toolpath_check', 'failed')} "
                              f"{record.get('validation_notes', '')}", flush=True)
                        if repetition:
                            writer.writerow(record)
                            dataset.flush()
                            failed |= not (record["slice_success"] and record.get("toolpath_check") == "pass")
                        else:
                            warmup_writer.writerow(record)
                            warmup.flush()
    return int(failed)


if __name__ == "__main__":
    raise SystemExit(main())
