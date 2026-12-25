import type { CadErrorCode, CadOutcome } from "./types.ts";

const labels: Record<CadErrorCode, string> = {
  INVALID_COMMAND: "Check the editing parameters.",
  INVALID_OPERAND: "The selected geometry cannot be used for this operation. Select valid closed solids.",
  AMBIGUOUS_GEOMETRY: "The geometry is numerically ambiguous. Try a slightly different placement.",
  UNSUPPORTED_TOPOLOGY: "This contact or boundary is unsupported. Try overlapping the solids or separating them.",
  RECONSTRUCTION_FAILED: "The operation could not rebuild a valid boundary. Try a different placement.",
  RESOURCE_LIMIT: "The geometry budget was exceeded. Try lower tessellation or a simpler operand.",
  WORKER_FAILED: "The geometry worker stopped. Your last confirmed scene is available.",
  CANCELLED: "Operation cancelled. The scene is unchanged.",
};

export function failure(code: CadErrorCode, detail?: string): Extract<CadOutcome, { ok: false }> {
  return { ok: false, code, message: detail ? `${labels[code]} ${detail}` : labels[code] };
}
