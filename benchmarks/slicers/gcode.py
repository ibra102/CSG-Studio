"""Static checks for the benchmark's single-tool, millimeter Marlin profiles."""
import hashlib
import math
import re

COMMANDS = set("""
G0 G1 G4 G21 G28 G90 G91 G92
M73 M82 M83 M84 M104 M105 M106 M107 M109 M117 M140 M190
M201 M203 M204 M205 M220 M221 M400 T0
""".split())
WORD = re.compile(r"([A-Z])([+-]?(?:\d+(?:\.\d*)?|\.\d+))")
EPSILON = 1e-5


def native_estimates(text, slicer, diagnostics):
    if slicer == "cura":
        # CuraEngine 5.0's standalone file header contains placeholder totals.
        seconds = re.search(r"Print time \(s\):\s*([\d.]+)", diagnostics)
        filament = re.search(r"Filament used:\s*([\d.eE+-]+)m", diagnostics)
        return (float(seconds[1]) if seconds else None, 1000 * float(filament[1]) if filament else None)
    seconds = re.search(r"^;\s*estimated printing time \(normal mode\)\s*=\s*([^\n]+)", text, re.M)
    units = {"d": 86400, "h": 3600, "m": 60, "s": 1}
    elapsed = sum(int(value) * units[unit] for value, unit in re.findall(r"(\d+)\s*([dhms])", seconds[1])) if seconds else None
    filament = re.search(r"^;\s*filament used \[mm\]\s*=\s*([\d.]+)", text, re.M)
    return (elapsed, float(filament[1]) if filament else None)


def distance_to_segment(x, y, a, b):
    dx, dy = b[0] - a[0], b[1] - a[1]
    length_squared = dx * dx + dy * dy
    along = ((x - a[0]) * dx + (y - a[1]) * dy) / length_squared if length_squared else 0
    t = max(0, min(1, along))
    return math.hypot(x - a[0] - t * dx, y - a[1] - t * dy)


def clipped_axis_range(a, b, low, high):
    if a == b:
        return (0, 1) if low <= a <= high else None
    first, last = sorted(((low - a) / (b - a), (high - a) / (b - a)))
    return (max(0, first), min(1, last)) if last >= 0 and first <= 1 else None


def intrudes_on_bore(model, a, b):
    # Probe conservative interior cores so perimeter width and placement rounding
    # cannot make valid extrusions appear inside a hole. Support is classified separately.
    probe = {
        "hollow-cylinder": [(110, 110, 9.4)],
        "two-through-holes": [(100, 113, 3.4), (120, 107, 4.4)],
    }.get(model, [])
    if model == "mechanical-bracket":
        height = b[2] - 0.1
        if height < 6:
            probe = [(120, 104, 2.2), (120, 116, 2.2)]
        values = clipped_axis_range(a[0], b[0], 91.25, 96.75)
        if values:
            ys = [(1 - t) * a[1] + t * b[1] for t in values]
            low, high = sorted(ys)
            for center in (104, 116):
                radial = max(low - center, center - high, 0)
                if math.hypot(radial, height - 21) < 2.2:
                    return True
    return any(distance_to_segment(x, y, a, b) < radius for x, y, radius in probe)


def inspect_gcode(data, slicer, model, diagnostics=""):
    text = data.decode("ascii", errors="replace")
    commands = set()
    unexpected = set()
    heat = set()
    shutdown = set()
    position = [0.0, 0.0, 0.0]
    xyz_absolute, e_absolute = True, True
    extruder, feed, debt = 0.0, 0.0, 0.0
    deposited = support = motion_seconds = 0.0
    model_min, model_max = [math.inf] * 3, [-math.inf] * 3
    model_layers, support_layers = set(), set()
    motion_hash = hashlib.sha256()
    segments = support_segments = bad_bore = bad_bed = bad_layer = bad_motion = 0
    last_deposition_z = 0
    feature = ""
    for line in text.splitlines():
        raw, _, comment = line.partition(";")
        comment = comment.strip()
        if comment.startswith("TYPE:"):
            feature = comment.split(":", 1)[1].strip().lower()
        tokens = raw.strip().upper().split(maxsplit=1)
        if not tokens:
            continue
        command = tokens[0]
        commands.add(command)
        if command not in COMMANDS:
            unexpected.add(command)
            continue
        motion_hash.update((" ".join(raw.split()) + "\n").encode())
        args = {key: float(value) for key, value in WORD.findall(tokens[1] if len(tokens) > 1 else "")}
        if command in {"M104", "M109", "M140", "M190"}:
            if args.get("S") == 0:
                shutdown.add(command)
            else:
                heat.add((command, args.get("S")))
        if command in {"G90", "G91"}:
            # Marlin applies G90/G91 to E until overridden by M82/M83.
            xyz_absolute = e_absolute = command == "G90"
        elif command in {"M82", "M83"}:
            e_absolute = command == "M82"
        elif command == "G92":
            position = [args.get(axis, position[i]) for i, axis in enumerate("XYZ")]
            extruder = args.get("E", extruder)
        elif command == "G28":
            position = [0.0, 0.0, 0.0]
        if command not in {"G0", "G1"}:
            continue
        previous = position
        position = [
            (args[axis] if xyz_absolute else previous[i] + args[axis]) if axis in args else previous[i]
            for i, axis in enumerate("XYZ")
        ]
        next_extruder = (args["E"] if e_absolute else extruder + args["E"]) if "E" in args else extruder
        delta = next_extruder - extruder
        extruder = next_extruder
        feed = args.get("F", feed)
        if any(not math.isfinite(value) for value in [*args.values(), *position, extruder, delta, feed]):
            bad_motion += 1
            continue
        if any(value < -EPSILON or value > limit + EPSILON for value, limit in zip(position, (220, 220, 250))):
            bad_bed += 1
        length = math.dist(previous, position)
        if length or abs(delta) > EPSILON:
            if feed <= 0:
                bad_motion += 1
            else:
                motion_seconds += 60 * (length or abs(delta)) / feed
        if delta < 0:
            debt -= delta
            continue
        recovered = min(delta, debt)
        debt -= recovered
        flow = delta - recovered
        if flow <= EPSILON or math.hypot(position[0] - previous[0], position[1] - previous[1]) <= EPSILON:
            continue
        deposited += flow
        z = position[2]
        if z <= 0 or z + EPSILON < last_deposition_z or abs(z - previous[2]) > 0.001:
            bad_layer += 1
        last_deposition_z = z
        if feature.startswith("support"):
            # PrusaSlicer can interleave independently spaced support planes.
            support_layers.add(round(z, 5))
            support += flow
            support_segments += 1
            continue
        layer = round(z / 0.2)
        if layer < 1 or abs(z - layer * 0.2) > 0.001:
            bad_layer += 1
        model_layers.add(layer)
        segments += 1
        bad_bore += intrudes_on_bore(model["model"], previous, position)
        for i in range(3):
            model_min[i] = min(model_min[i], previous[i], position[i])
            model_max[i] = max(model_max[i], previous[i], position[i])

    native_time, native_filament = native_estimates(text, slicer, diagnostics)
    issues = []
    minimum, maximum = model["boundsMm"]["min"], model["boundsMm"]["max"]
    if not {"G21", "G90", "G28", "M82", "M109", "M190", "M84"} <= commands:
        issues.append("missing units, absolute mode, homing, preheat or shutdown")
    if not {("M109", 205), ("M190", 60)} <= heat or not {"M104", "M140"} <= shutdown:
        issues.append("temperature differs from profile")
    if unexpected:
        issues.append("unrecognized commands " + " ".join(sorted(unexpected)))
    if bad_motion or bad_bed or bad_layer or bad_bore:
        issues.append(f"invalid moves/layer order/bed/bore: {bad_motion}/{bad_layer}/{bad_bed}/{bad_bore}")
    if not segments or not model_layers or model_min[2] > 0.201:
        issues.append("no extrusion starting at the expected first layer")
    if model_layers and model_layers != set(range(1, max(model_layers) + 1)):
        issues.append("missing deposition layers")
    if any(abs(model_min[i] - minimum[i]) > 0.8 or abs(model_max[i] - maximum[i]) > 0.8 for i in (0, 1)):
        issues.append("model does not cover the expected XY bounds")
    if abs(model_max[2] - maximum[2]) > 0.201:
        issues.append("last extrusion layer differs from STL height")
    if model["model"] == "overhang-test" and not support_segments:
        issues.append("no support toolpaths under the overhang test")
    if not native_time or not native_filament:
        issues.append("missing native print estimates")
    return {
        "toolpath_check": "pass" if not issues else "fail",
        "validation_notes": "; ".join(issues),
        "gcode_bytes": len(data),
        "gcode_sha256": hashlib.sha256(data).hexdigest(),
        "commands_sha256": motion_hash.hexdigest(),
        "native_print_seconds": native_time,
        "native_filament_mm": native_filament,
        "deposition_filament_mm": round(deposited, 4),
        "support_filament_mm": round(support, 4),
        "nominal_motion_seconds": round(motion_seconds, 3),
        "model_layers": len(model_layers),
        "support_layers": len(support_layers),
        "model_segments": segments,
        "support_segments": support_segments,
        "extrusion_z_max_mm": model_max[2] if segments else None,
        "commands": " ".join(sorted(commands)),
    }
