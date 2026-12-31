import { demos } from "../cad/demos.ts";
import {
  MAX_POSITION_MM, MAX_RADIAL_SEGMENTS, MAX_SIZE_MM, MAX_SPHERE_HEIGHT, MAX_SPHERE_WIDTH, MIN_SIZE_MM,
} from "../cad/settings.ts";
import type { CadCommand, ObjectId } from "../cad/types.ts";

type CreatingCommand = Extract<CadCommand, { type: "create" | "boolean" }>;
export type AIPlanStep = Exclude<CadCommand, CreatingCommand> | (CreatingCommand & { as?: string });

export type AIPlan =
  | { status: "ok"; steps: readonly AIPlanStep[] }
  | { status: "clarify"; question: string }
  | { status: "unsupported"; reason: string };

type ObjectScope = { readonly objects: readonly { readonly id: ObjectId }[] };
type Fields = Record<string, unknown>;

export class AIPlanValidationError extends Error {
  readonly path: string;

  constructor(path: string, message: string) {
    super(`${path}: ${message}`);
    this.name = "AIPlanValidationError";
    this.path = path;
  }
}

function reject(path: string, message: string): never {
  throw new AIPlanValidationError(path, message);
}

function record(value: unknown, path: string): Fields {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    reject(path, "Expected a JSON object.");
  }
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) reject(path, "Expected a plain JSON object.");
  return value as Fields;
}

function fields(value: Fields, path: string, required: readonly string[], optional: readonly string[] = []): void {
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== "string" || (!required.includes(key) && !optional.includes(key))) {
      reject(`${path}.${String(key)}`, "Unexpected property.");
    }
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor?.enumerable || !Object.hasOwn(descriptor, "value")) {
      reject(`${path}.${key}`, "Expected a JSON property.");
    }
  }
  for (const key of required) {
    if (!Object.hasOwn(value, key)) reject(`${path}.${key}`, "Required property.");
  }
}

function text(value: unknown, path: string, max = Infinity): string {
  if (typeof value !== "string" || !value.trim() || value.trim().length > max) {
    reject(path, max === Infinity ? "Expected nonblank text." : `Expected 1 to ${max} characters after trimming.`);
  }
  return value;
}

function choice(value: unknown, path: string, choices: readonly string[]): void {
  if (typeof value !== "string" || !choices.includes(value)) reject(path, `Expected one of ${choices.join(", ")}.`);
}

function numberIn(value: unknown, path: string, min: number, max: number, integer = false): void {
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max ||
      (integer && !Number.isInteger(value))) {
    reject(path, `Expected a finite ${integer ? "integer" : "number"} from ${min} through ${max}.`);
  }
}

function triple(value: unknown, path: string, max: number, minMagnitude = 0): void {
  if (!Array.isArray(value) || value.length !== 3) reject(path, "Expected an XYZ array of three numbers.");
  for (let i = 0; i < 3; i += 1) {
    const component: unknown = value[i];
    const componentPath = `${path}[${i}]`;
    numberIn(component, componentPath, -max, max);
    if (typeof component === "number" && Math.abs(component) < minMagnitude) {
      reject(componentPath, `Expected a magnitude of at least ${minMagnitude}.`);
    }
  }
}

function primitive(value: unknown, path: string): void {
  const spec = record(value, path);
  let dimensions: readonly string[];
  let counts: readonly (readonly [string, number, number])[] = [];
  switch (spec.kind) {
    case "cube": dimensions = ["size"]; break;
    case "cuboid": dimensions = ["width", "height", "depth"]; break;
    case "cylinder":
    case "cone":
      dimensions = ["radius", "height"];
      counts = [["segments", 3, MAX_RADIAL_SEGMENTS]];
      break;
    case "sphere":
      dimensions = ["radius"];
      counts = [["widthSegments", 3, MAX_SPHERE_WIDTH], ["heightSegments", 2, MAX_SPHERE_HEIGHT]];
      break;
    case "pyramid":
      dimensions = ["radius", "height"];
      counts = [["sides", 3, MAX_RADIAL_SEGMENTS]];
      break;
    default: reject(`${path}.kind`, "Unknown primitive.");
  }
  fields(spec, path, ["kind", ...dimensions, ...counts.map(([name]) => name)]);
  for (const name of dimensions) numberIn(spec[name], `${path}.${name}`, MIN_SIZE_MM, MAX_SIZE_MM);
  for (const [name, min, max] of counts) numberIn(spec[name], `${path}.${name}`, min, max, true);
}

function validateStep(input: unknown, path: string, existing: ReadonlySet<string>, aliases: Set<string>): void {
  const step = record(input, path);
  function reference(value: unknown, field: string): string {
    const target = text(value, field);
    if (target.startsWith("$")) {
      if (!aliases.has(target.slice(1))) reject(field, `Undefined alias ${target}.`);
    } else if (!existing.has(target)) {
      reject(field, `Object ${target} is absent from the supplied scene.`);
    }
    return target;
  }

  switch (step.type) {
    case "create":
      fields(step, path, ["type", "primitive", "unit"], ["name", "as"]);
      choice(step.unit, `${path}.unit`, ["mm"]);
      primitive(step.primitive, `${path}.primitive`);
      break;
    case "boolean": {
      fields(step, path, ["type", "operation", "a", "b"], ["name", "as"]);
      choice(step.operation, `${path}.operation`, ["union", "intersection", "difference"]);
      const a = reference(step.a, `${path}.a`);
      const b = reference(step.b, `${path}.b`);
      if (a === b) reject(`${path}.b`, "Boolean operands must be distinct.");
      break;
    }
    case "translate":
      fields(step, path, ["type", "id", "offset", "unit"]);
      reference(step.id, `${path}.id`);
      triple(step.offset, `${path}.offset`, MAX_POSITION_MM);
      choice(step.unit, `${path}.unit`, ["mm"]);
      break;
    case "rotate":
      fields(step, path, ["type", "id", "axis", "angle", "unit"]);
      reference(step.id, `${path}.id`);
      choice(step.axis, `${path}.axis`, ["x", "y", "z"]);
      numberIn(step.angle, `${path}.angle`, -360, 360);
      choice(step.unit, `${path}.unit`, ["deg"]);
      break;
    case "scale":
      fields(step, path, ["type", "id", "factors"], ["anchor"]);
      reference(step.id, `${path}.id`);
      triple(step.factors, `${path}.factors`, 1000, 0.001);
      if (Object.hasOwn(step, "anchor")) choice(step.anchor, `${path}.anchor`, ["center", "base"]);
      break;
    case "rename":
      fields(step, path, ["type", "id", "name"]);
      reference(step.id, `${path}.id`);
      text(step.name, `${path}.name`, 80);
      break;
    case "visibility":
      fields(step, path, ["type", "id", "visible"]);
      reference(step.id, `${path}.id`);
      if (typeof step.visible !== "boolean") reject(`${path}.visible`, "Expected a boolean.");
      break;
    case "delete":
    case "resetRotation":
      fields(step, path, ["type", "id"]);
      reference(step.id, `${path}.id`);
      break;
    case "select": {
      fields(step, path, ["type", "ids"]);
      if (!Array.isArray(step.ids) || step.ids.length > 2) reject(`${path}.ids`, "Expected zero to two object references.");
      const ids = Array.from(step.ids, (id, i) => reference(id, `${path}.ids[${i}]`));
      if (new Set(ids).size !== ids.length) reject(`${path}.ids`, "Selection references must be distinct.");
      break;
    }
    case "demo":
      fields(step, path, ["type", "demo"]);
      choice(step.demo, `${path}.demo`, demos.map(demo => demo.id));
      break;
    case "inspect":
    case "undo":
    case "redo":
      fields(step, path, ["type"]);
      break;
    default: reject(`${path}.type`, "Unknown CAD command.");
  }

  if (step.type === "create" || step.type === "boolean") {
    if (Object.hasOwn(step, "name")) text(step.name, `${path}.name`, 80);
    if (Object.hasOwn(step, "as")) {
      const alias = text(step.as, `${path}.as`);
      if (alias !== alias.trim() || !/^[A-Za-z][A-Za-z0-9_-]*$/.test(alias)) reject(`${path}.as`, "Expected a symbolic alias such as s1.");
      if (aliases.has(alias)) reject(`${path}.as`, `Duplicate alias ${alias}.`);
      aliases.add(alias);
    }
  }
}

export function validateAIPlan(input: unknown, scene: ObjectScope = { objects: [] }): AIPlan {
  const plan = record(input, "$");
  switch (plan.status) {
    case "ok": {
      fields(plan, "$", ["status", "steps"]);
      if (!Array.isArray(plan.steps) || plan.steps.length === 0) reject("$.steps", "Expected a nonempty array of commands.");
      const existing = new Set(scene.objects.map(object => object.id));
      const aliases = new Set<string>();
      for (let i = 0; i < plan.steps.length; i += 1) validateStep(plan.steps[i], `$.steps[${i}]`, existing, aliases);
      break;
    }
    case "clarify":
      fields(plan, "$", ["status", "question"]);
      text(plan.question, "$.question");
      break;
    case "unsupported":
      fields(plan, "$", ["status", "reason"]);
      text(plan.reason, "$.reason");
      break;
    default: reject("$.status", "Expected ok, clarify, or unsupported.");
  }
  return plan as AIPlan;
}
