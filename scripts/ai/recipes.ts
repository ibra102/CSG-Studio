import { createAIScene } from "../../src/ai/execute.ts";
import type { AIScene } from "../../src/ai/execute.ts";
import type { AIPlan, AIPlanStep } from "../../src/ai/plan.ts";
import type { Axis, BooleanOperation, Bounds, CadCommand, Primitive, Triple } from "../../src/cad/types.ts";

export type Example = { instruction: string; scene: AIScene; output: AIPlan };
export type Measurements = { target: string; bounds: Bounds; volume: number };
export type Candidate =
  | { example: Example; expected: Measurements }
  | { example: Example; intentKey: string };

export type Random = {
  integer(min: number, max: number): number;
  pick<T>(items: readonly T[]): T;
};

const blankScene = createAIScene();

function executable(instruction: string, steps: AIPlanStep[], expected: Measurements, scene = blankScene): Candidate {
  return { example: { instruction, scene, output: { status: "ok", steps } }, expected };
}

function create(primitive: Primitive, as = "result"): AIPlanStep {
  return { type: "create", unit: "mm", primitive, as };
}

function cuboid(width: number, height: number, depth: number): Primitive {
  return { kind: "cuboid", width, height, depth };
}

function cylinder(radius: number, height: number, segments = 8): Primitive {
  return { kind: "cylinder", radius, height, segments };
}

function move(id: string, offset: Triple): AIPlanStep {
  return { type: "translate", id, offset, unit: "mm" };
}

function boolean(operation: BooleanOperation, a: string, b: string, as = "result"): AIPlanStep {
  return { type: "boolean", operation, a, b, as };
}

export function centered(width: number, height: number, depth: number): Bounds {
  return { min: [-width / 2, -height / 2, -depth / 2], max: [width / 2, height / 2, depth / 2] };
}

export function polygonArea(radius: number, sides = 8): number {
  return sides * radius ** 2 * Math.sin(2 * Math.PI / sides) / 2;
}

function boxSize(random: Random): Triple {
  return [random.integer(12, 85), random.integer(7, 48), random.integer(11, 68)];
}

function boxWords([width, height, depth]: Triple): string {
  return `${width} mm wide, ${height} mm tall and ${depth} mm deep`;
}

function xyz([x, y, z]: Triple): string {
  return `X ${x}, Y ${y}, Z ${z}`;
}

function offsetBounds({ min, max }: Bounds, [x, y, z]: Triple): Bounds {
  return { min: [min[0] + x, min[1] + y, min[2] + z], max: [max[0] + x, max[1] + y, max[2] + z] };
}

function scaleBounds({ min, max }: Bounds, factors: Triple, base: boolean): Bounds {
  const pivot = base ? [0, min[1], 0] : [0, 0, 0];
  function range(axis: number): readonly [number, number] {
    const a = pivot[axis] + (min[axis] - pivot[axis]) * factors[axis];
    const b = pivot[axis] + (max[axis] - pivot[axis]) * factors[axis];
    return [Math.min(a, b), Math.max(a, b)];
  }
  const [x, y, z] = [range(0), range(1), range(2)];
  return { min: [x[0], y[0], z[0]], max: [x[1], y[1], z[1]] };
}

function boxRotationBounds(size: Triple, axis: Axis, angle: number): Bounds {
  const fixed = "xyz".indexOf(axis);
  const u = (fixed + 1) % 3;
  const v = (fixed + 2) % 3;
  const radians = angle * Math.PI / 180;
  const cos = Math.abs(Math.cos(radians));
  const sin = Math.abs(Math.sin(radians));
  const rotated = [...size];
  rotated[u] = cos * size[u] + sin * size[v];
  rotated[v] = sin * size[u] + cos * size[v];
  return centered(rotated[0], rotated[1], rotated[2]);
}

function sphereVolume(radius: number, widthSegments: number, heightSegments: number): number {
  // Between latitude rings the mesh is a stack of regular-polygon frusta.
  const areas: number[] = [];
  const heights: number[] = [];
  for (let ring = 0; ring <= heightSegments; ring += 1) {
    const angle = Math.PI * ring / heightSegments;
    areas.push(polygonArea(radius * Math.sin(angle), widthSegments));
    heights.push(radius * Math.cos(angle));
  }
  return areas.slice(1).reduce((volume, area, i) =>
    volume + (heights[i] - heights[i + 1]) * (areas[i] + Math.sqrt(areas[i] * area) + area) / 3, 0);
}

function pyramidBounds(radius: number, height: number, sides: number): Bounds {
  const angles = Array.from({ length: sides }, (_, i) => 2 * Math.PI * i / sides);
  const x = angles.map(angle => radius * Math.cos(angle));
  const z = angles.map(angle => radius * Math.sin(angle));
  return { min: [Math.min(...x), -height / 2, Math.min(...z)], max: [Math.max(...x), height / 2, Math.max(...z)] };
}

function primitiveExample(random: Random, kind: Primitive["kind"]): Candidate {
  const finish = (primitive: Primitive, description: string, bounds: Bounds, volume: number) => executable(
    random.pick([`Add ${description}.`, `Create ${description}.`, `I need ${description}, centered at the origin.`]),
    [create(primitive)], { target: "$result", bounds, volume },
  );

  switch (kind) {
    case "cube": {
      const size = random.integer(3, 190);
      return finish({ kind, size }, `a cube with ${size} mm edges`, centered(size, size, size), size ** 3);
    }
    case "cuboid": {
      const size = boxSize(random);
      return finish(cuboid(...size), `a rectangular box ${boxWords(size)}`, centered(...size), size[0] * size[1] * size[2]);
    }
    case "cylinder":
    case "cone": {
      const radius = random.integer(3, 46);
      const height = random.integer(6, 90);
      const segments = random.pick([8, 12, 16]);
      return finish({ kind, radius, height, segments }, `a ${kind} ${height} mm tall with a ${radius} mm radius and ${segments} base segments`,
        centered(2 * radius, height, 2 * radius), polygonArea(radius, segments) * height / (kind === "cone" ? 3 : 1));
    }
    case "pyramid": {
      const radius = random.integer(4, 42);
      const height = random.integer(8, 81);
      const sides = random.pick([3, 4, 5, 6, 8]);
      return finish({ kind, radius, height, sides }, `a ${sides}-sided pyramid ${height} mm tall with a ${radius} mm base circumradius`,
        pyramidBounds(radius, height, sides), polygonArea(radius, sides) * height / 3);
    }
    case "sphere": {
      const radius = random.integer(4, 46);
      const widthSegments = random.pick([8, 12, 16]);
      const heightSegments = random.pick([4, 6, 8]);
      return finish({ kind, radius, widthSegments, heightSegments },
        `a ${2 * radius} mm diameter sphere with ${widthSegments} segments around and ${heightSegments} from pole to pole`,
        centered(2 * radius, 2 * radius, 2 * radius), sphereVolume(radius, widthSegments, heightSegments));
    }
  }
}

function existingScene(random: Random, blank: Primitive, name: string): AIScene {
  const reference: CadCommand[] = [
    { type: "create", unit: "mm", name: "Reference pin", primitive: cylinder(random.integer(3, 9), 24) },
    { type: "translate", id: "object-1", unit: "mm", offset: [110, 0, 0] },
  ];
  const model: CadCommand = { type: "create", unit: "mm", name, primitive: blank };
  switch (random.integer(0, 2)) {
    case 0: return createAIScene([model]);
    case 1: return createAIScene([...reference, model]);
    default: return createAIScene([
      ...reference,
      { type: "create", unit: "mm", name: "Layout cube", primitive: { kind: "cube", size: 14 } },
      { type: "translate", id: "object-3", unit: "mm", offset: [-110, 0, 0] },
      model,
    ]);
  }
}

function transformExample(random: Random, type: "translate" | "rotate" | "scale", existing = false): Candidate {
  const size = boxSize(random);
  const blank = cuboid(...size);
  const name = random.pick(["Housing", "Spacer", "Blank", "Mounting block", "Insert", "Base"]);
  const context = existing ? existingScene(random, blank, name) : blankScene;
  const target = existing ? context.objects.find(object => object.name === name)!.id : "$result";
  const steps = existing ? [] : [create(blank)];
  const subject = existing ? `the existing ${name}` : "the box";
  const initialVolume = size[0] * size[1] * size[2];
  const initialBounds = centered(...size);
  let instruction: string;
  let bounds: Bounds;
  let volume = initialVolume;

  switch (type) {
    case "translate": {
      const offset: Triple = [random.integer(-48, 49), random.integer(3, 35), random.integer(-32, 31)];
      instruction = random.pick([
        `Move ${subject} by ${xyz(offset)} mm.`,
        `Shift ${subject} using these XYZ offsets in millimeters (${offset.join(", ")}).`,
      ]);
      steps.push(move(target, offset));
      bounds = offsetBounds(initialBounds, offset);
      break;
    }
    case "rotate": {
      const axis = random.pick(["x", "y", "z"] as const);
      const angle = random.pick([-90, -60, -45, -30, 30, 45, 60, 90]);
      instruction = random.pick([
        `Rotate ${subject} ${angle} degrees about the ${axis.toUpperCase()} axis through its center.`,
        `Give ${subject} a ${angle}-degree turn around its center on ${axis.toUpperCase()}.`,
      ]);
      steps.push({ type, id: target, axis, angle, unit: "deg" });
      bounds = boxRotationBounds(size, axis, angle);
      break;
    }
    case "scale": {
      const factors: Triple = [random.pick([-2, 0.5, 1.25, 1.5, 2]), random.pick([0.5, 0.75, 1.5, 2]), random.pick([0.5, 1, 1.5, 2])];
      const base = random.pick([true, false]);
      instruction = random.pick([
        `Scale ${subject} by ${xyz(factors)}, using its ${base ? "base" : "center"} as the anchor.`,
        `Resize ${subject} from its ${base ? "base" : "center"} by factors (${factors.join(", ")}) along X, Y, Z respectively.`,
      ]);
      steps.push({ type, id: target, factors, anchor: base ? "base" : "center" });
      bounds = scaleBounds(initialBounds, factors, base);
      volume *= Math.abs(factors[0] * factors[1] * factors[2]);
      break;
    }
  }

  const prompt = existing ? instruction : `Start with a box ${boxWords(size)}. ${instruction}`;
  return executable(prompt, steps, { target, bounds, volume }, context);
}

function rotateExample(random: Random): Candidate {
  if (random.pick([true, false])) return transformExample(random, "rotate");
  const radius = random.integer(3, 35);
  const height = random.integer(7, 70);
  const axis = random.pick(["x", "z"] as const);
  const angle = random.pick([-90, 90]);
  const bounds = axis === "x" ? centered(2 * radius, 2 * radius, height) : centered(height, 2 * radius, 2 * radius);
  const instruction = random.pick([
    `Create an eight-segment cylinder with radius ${radius} mm and height ${height} mm. Rotate it ${angle} degrees about ${axis.toUpperCase()}.`,
    `Lay a ${height} mm tall, ${radius} mm radius cylinder on its side with a ${angle}-degree turn around ${axis.toUpperCase()}. Use eight radial segments.`,
  ]);
  return executable(instruction,
    [create(cylinder(radius, height)), { type: "rotate", id: "$result", axis, angle, unit: "deg" }],
    { target: "$result", bounds, volume: polygonArea(radius) * height });
}

function overlappingBoxes(random: Random, operation: BooleanOperation): Candidate {
  const [width, height, depth] = boxSize(random);
  const shift = random.integer(2, width - 2);
  const actions = {
    union: ["Join them into one solid.", "Keep the combined volume of the two boxes."],
    intersection: ["Keep only their shared volume.", "Return the solid where the two boxes overlap."],
    difference: ["Cut the second box from the first.", "Subtract the shifted box from the centered box."],
  };
  const prompt = random.pick([
    `Make two boxes, each ${boxWords([width, height, depth])}. Leave the first centered at the origin and move the second ${shift} mm in +X.`,
    `Use a centered box ${boxWords([width, height, depth])} and a matching copy offset ${shift} mm along positive X.`,
  ]);
  const [minX, maxX] = {
    union: [-width / 2, shift + width / 2],
    intersection: [shift - width / 2, width / 2],
    difference: [-width / 2, shift - width / 2],
  }[operation];
  const bounds: Bounds = { min: [minX, -height / 2, -depth / 2], max: [maxX, height / 2, depth / 2] };
  return executable(`${prompt} ${random.pick(actions[operation])}`,
    [create(cuboid(width, height, depth), "stock"), create(cuboid(width, height, depth), "second"),
      move("$second", [shift, 0, 0]), boolean(operation, "$stock", "$second")],
    { target: "$result", bounds, volume: (maxX - minX) * height * depth });
}

function hollowCylinder(random: Random): Candidate {
  const outer = random.integer(8, 36);
  const inner = random.integer(3, outer - 2);
  const height = random.integer(7, 48);
  const text = random.pick([
    `Make an open-ended tube ${height} mm tall with an outside radius of ${outer} mm and a bore radius of ${inner} mm. Use eight segments on both cylinders.`,
    `Hollow out an eight-segment cylinder, radius ${outer} mm and height ${height} mm, with a concentric ${2 * inner} mm diameter bore running all the way through. Use eight segments for the bore.`,
  ]);
  return executable(text, [create(cylinder(outer, height), "outer"), create(cylinder(inner, height + 6), "bore"),
    boolean("difference", "$outer", "$bore")],
  { target: "$result", bounds: centered(2 * outer, height, 2 * outer), volume: (polygonArea(outer) - polygonArea(inner)) * height });
}

function drilledBlock(random: Random): Candidate {
  const size: Triple = [random.integer(27, 78), random.integer(11, 35), random.integer(20, 54)];
  const radius = random.integer(3, 8);
  const x = random.integer(-4, 4);
  const location = x === 0 ? "at the center of the top face" : `at X = ${x} mm and Z = 0`;
  const prompt = random.pick([
    `Build a block ${boxWords(size)} and drill a ${2 * radius} mm diameter through-hole ${location}. Use an eight-segment drill along Y.`,
    `Start with a centered box ${boxWords(size)}. Bore vertically through it ${location}, using radius ${radius} mm and eight radial segments.`,
  ]);
  return executable(prompt, [create(cuboid(...size), "stock"), create(cylinder(radius, size[1] + 6), "drill"),
    move("$drill", [x, 0, 0]), boolean("difference", "$stock", "$drill")],
  { target: "$result", bounds: centered(...size), volume: (size[0] * size[2] - polygonArea(radius)) * size[1] });
}

function plateWithHoles(random: Random): Candidate {
  const width = random.integer(48, 98);
  const thickness = random.integer(3, 9);
  const depth = random.integer(21, 51);
  const radius = random.integer(2, 5);
  const count = random.pick([2, 3]);
  const spacing = random.integer(2 * radius + 3, 19);
  const xs = Array.from({ length: count }, (_, i) => (i - (count - 1) / 2) * spacing);
  const prompt = random.pick([
    `Make a ${width} by ${depth} mm plate, ${thickness} mm thick, with ${count} vertical through-holes of radius ${radius} mm. Put their centers at X = ${xs.join(", ")} mm on Z = 0. Use eight segments per hole.`,
    `Drill ${count} through-holes along Y, arranged on the X centerline of a centered plate ${width} mm wide, ${depth} mm deep and ${thickness} mm thick in Y. Space them ${spacing} mm apart symmetrically, use ${2 * radius} mm diameter, and cut through with eight-segment cylinders.`,
  ]);
  const steps: AIPlanStep[] = [create(cuboid(width, thickness, depth), "stock")];
  let workpiece = "$stock";
  xs.forEach((x, i) => {
    const cutter = `drill${i + 1}`;
    const cut = i === count - 1 ? "result" : `cut${i + 1}`;
    steps.push(create(cylinder(radius, thickness + 6), cutter), move(`$${cutter}`, [x, 0, 0]),
      boolean("difference", workpiece, `$${cutter}`, cut));
    workpiece = `$${cut}`;
  });
  return executable(prompt, steps,
    { target: "$result", bounds: centered(width, thickness, depth), volume: (width * depth - count * polygonArea(radius)) * thickness });
}

function raisedMount(random: Random): Candidate {
  const width = random.integer(39, 76);
  const thickness = random.integer(4, 9);
  const depth = random.integer(24, 47);
  const bossWidth = random.integer(12, 24);
  const bossDepth = random.integer(11, 20);
  const rise = random.integer(5, 17);
  const radius = random.integer(2, 4);
  const prompt = random.pick([
    `Build a raised mount. Start with a ${width} by ${depth} mm plate ${thickness} mm thick. Fuse a centered ${bossWidth} by ${bossDepth} mm pad that rises ${rise} mm above the top and overlaps the plate by 2 mm. Drill a centered Y-axis through-hole of radius ${radius} mm using eight segments.`,
    `I need a two-level mounting block with a centered ${width} × ${depth} mm base, ${thickness} mm thick in Y. Join a centered ${bossWidth} × ${bossDepth} mm rectangular riser, ${rise + 2} mm tall with its lower face 2 mm below the base's top. Bore a centered ${2 * radius} mm diameter hole through both levels with an eight-segment cutter.`,
  ]);
  const height = thickness + rise;
  const upper = thickness / 2 + rise;
  const bounds: Bounds = { min: [-width / 2, -thickness / 2, -depth / 2], max: [width / 2, upper, depth / 2] };
  return executable(prompt, [
    create(cuboid(width, thickness, depth), "base"),
    create(cuboid(bossWidth, rise + 2, bossDepth), "pad"),
    move("$pad", [0, thickness / 2 + (rise - 2) / 2, 0]),
    boolean("union", "$base", "$pad", "joined"),
    create(cylinder(radius, height + 6), "drill"),
    move("$drill", [0, rise / 2, 0]),
    boolean("difference", "$joined", "$drill"),
  ], { target: "$result", bounds, volume: width * thickness * depth + bossWidth * bossDepth * rise - polygonArea(radius) * height });
}

function clarification(random: Random): Candidate {
  const size = random.integer(12, 98);
  const [intent, instruction, question] = random.pick([
    ["box-depth", `Add a box ${size} mm wide and ${size + 3} mm high.`, "How deep should the box be in millimeters?"],
    ["cylinder-height", `I need a cylinder with a ${size} mm diameter and eight sides.`, "What height should the cylinder have in millimeters?"],
    ["plate-hole-size", `Make a ${size} mm square plate 5 mm thick with one centered hole through it.`, "What diameter should the centered hole have?"],
    ["rotation-axis", `Make a ${size} mm long cuboid, 12 mm tall and 10 mm deep, then turn it 45 degrees.`, "Should I rotate the cuboid about X, Y, or Z?"],
    ["pyramid-sides", `Build a regular pyramid ${size} mm tall with a 10 mm base circumradius.`, "How many sides should the pyramid base have?"],
    ["hole-count", `Put a symmetric row of 4 mm diameter through-holes in a ${size} mm wide plate.`, "How many holes should the row have, how far apart should they be, and what are the plate's depth and thickness?"],
  ] as const);
  return { example: { instruction, scene: blankScene, output: { status: "clarify", question } }, intentKey: `clarify/${intent}/${size}` };
}

function unsupported(random: Random): Candidate {
  const size = random.integer(12, 120);
  const [intent, instruction, reason] = random.pick([
    ["fillet", `Create a ${size} mm cube and apply a 2 mm constant-radius fillet to every edge.`, "This CAD plan interface has no edge fillet operation."],
    ["thread", `Cut a standard helical screw thread along a ${size} mm shaft.`, "This CAD plan interface has no helical thread or sweep operation."],
    ["torus", `Add one smooth torus primitive with a major diameter of ${size} mm and a tube diameter of 6 mm.`, "A torus is outside the supported primitive set."],
    ["import", `Import my local OBJ mesh and scale it to ${size} mm wide.`, "This CAD plan interface has no local file import operation."],
    ["export", `Build a ${size} mm cube and export the result as STEP.`, "This CAD plan interface has no STEP export operation."],
    ["simulation", `Run a structural stress simulation on a ${size} mm long bracket.`, "This CAD plan interface does not run structural simulations."],
  ] as const);
  return { example: { instruction, scene: blankScene, output: { status: "unsupported", reason } }, intentKey: `unsupported/${intent}/${size}` };
}

export const recipes = {
  cube: [6, (random: Random) => primitiveExample(random, "cube")],
  cuboid: [6, (random: Random) => primitiveExample(random, "cuboid")],
  cylinder: [6, (random: Random) => primitiveExample(random, "cylinder")],
  cone: [6, (random: Random) => primitiveExample(random, "cone")],
  sphere: [6, (random: Random) => primitiveExample(random, "sphere")],
  pyramid: [6, (random: Random) => primitiveExample(random, "pyramid")],
  translate: [8, (random: Random) => transformExample(random, "translate")],
  rotate: [8, rotateExample],
  scale: [8, (random: Random) => transformExample(random, "scale")],
  union: [7, (random: Random) => overlappingBoxes(random, "union")],
  intersection: [7, (random: Random) => overlappingBoxes(random, "intersection")],
  difference: [7, (random: Random) => overlappingBoxes(random, "difference")],
  hollowCylinder: [11, hollowCylinder],
  drilledBlock: [11, drilledBlock],
  plateWithHoles: [11, plateWithHoles],
  multiStepMount: [11, raisedMount],
  existingObject: [13, (random: Random) => transformExample(random, random.pick(["translate", "rotate", "scale"]), true)],
  clarify: [6, clarification],
  unsupported: [6, unsupported],
} as const;
