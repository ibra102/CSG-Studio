/** Sample a turn using one octant, preserving reflections and the cardinal directions exactly. */
export function circleDirection(step: number, segments: number): [number, number] {
  const quadrant = Math.floor(4 * step / segments);
  const offset = 4 * step - quadrant * segments;
  const reflected = 2 * offset > segments;
  const angle = (Math.min(offset, segments - offset) / segments) * (Math.PI / 2);
  const diagonal = 2 * offset === segments;
  const cos = diagonal ? Math.SQRT1_2 : Math.cos(angle);
  const sin = diagonal ? Math.SQRT1_2 : Math.sin(angle);
  const [x, z] = reflected ? [sin, cos] : [cos, sin];
  switch (quadrant % 4) {
    case 0: return [x, z];
    case 1: return [-z, x];
    case 2: return [-x, -z];
    default: return [z, -x];
  }
}
