import { readFileSync } from "node:fs";
import { AIPlanValidationError, validateAIPlan } from "../src/ai/plan.ts";

const { plan, scene } = JSON.parse(readFileSync(0, "utf8"));
try {
  validateAIPlan(plan, scene);
  process.stdout.write("valid\n");
} catch (error) {
  if (!(error instanceof AIPlanValidationError)) throw error;
  process.stdout.write("invalid\n");
}
