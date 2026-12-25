export type BooleanOptions = {
  tolerance?: number;
  maxDepth?: number;
  maxFragments?: number;
  maxWork?: number;
};

export type BooleanErrorCode =
  | "INVALID_OPERAND"
  | "AMBIGUOUS_GEOMETRY"
  | "UNSUPPORTED_TOPOLOGY"
  | "RECONSTRUCTION_FAILED"
  | "RESOURCE_LIMIT";

export class CsgBooleanError extends Error {
  readonly code: BooleanErrorCode;

  constructor(code: BooleanErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "CsgBooleanError";
    this.code = code;
  }
}

function limit(value: number, name: string, maximum = Number.MAX_SAFE_INTEGER): number {
  if (!Number.isSafeInteger(value) || value < 1 || value > maximum) {
    throw new RangeError(`${name} must be an integer from 1 through ${maximum}.`);
  }
  return value;
}

export class BooleanBudget {
  private readonly maxDepth: number;
  private remainingFragments: number;
  private remainingWork: number;

  constructor(options: BooleanOptions) {
    this.maxDepth = limit(options.maxDepth ?? 128, "maxDepth", 256);
    this.remainingFragments = limit(options.maxFragments ?? 50_000, "maxFragments");
    this.remainingWork = limit(options.maxWork ?? 2_000_000, "maxWork");
  }

  enter(depth: number): void {
    if (depth > this.maxDepth) throw new CsgBooleanError("RESOURCE_LIMIT", "Boolean BSP depth limit exceeded.");
  }

  fragments(count: number): void {
    this.remainingFragments -= count;
    if (this.remainingFragments < 0) throw new CsgBooleanError("RESOURCE_LIMIT", "Boolean fragment budget exceeded.");
  }

  work(count = 1): void {
    this.remainingWork -= count;
    if (this.remainingWork < 0) throw new CsgBooleanError("RESOURCE_LIMIT", "Boolean work budget exceeded.");
  }

  exact(bits: number): void {
    if (bits > 16_384) {
      throw new CsgBooleanError("RESOURCE_LIMIT", "Boolean exact arithmetic exceeded its integer width limit.");
    }
    this.work(Math.ceil(bits / 128) ** 2);
  }
}
