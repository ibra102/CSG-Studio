export type Dyadic = { readonly coefficient: bigint; readonly exponent: number };
export type Sign = -1 | 0 | 1;

const bits = new DataView(new ArrayBuffer(8));

export function dyadic(value: number): Dyadic {
  if (!Number.isFinite(value)) throw new RangeError("Exact arithmetic requires finite numbers.");
  bits.setFloat64(0, value);
  const word = bits.getBigUint64(0);
  const biasedExponent = Number((word >> 52n) & 2047n);
  const fraction = word & ((1n << 52n) - 1n);
  const magnitude = biasedExponent === 0 ? fraction : (1n << 52n) | fraction;
  return {
    coefficient: (word >> 63n) === 0n ? magnitude : -magnitude,
    exponent: biasedExponent === 0 ? -1074 : biasedExponent - 1075,
  };
}

export function sign({ coefficient }: Dyadic): Sign {
  return coefficient < 0n ? -1 : coefficient > 0n ? 1 : 0;
}

export function negate(value: Dyadic): Dyadic {
  return { coefficient: -value.coefficient, exponent: value.exponent };
}

export function plus(a: Dyadic, b: Dyadic): Dyadic {
  if (a.coefficient === 0n) return b;
  if (b.coefficient === 0n) return a;
  const exponent = Math.min(a.exponent, b.exponent);
  return {
    coefficient: (a.coefficient << BigInt(a.exponent - exponent)) +
      (b.coefficient << BigInt(b.exponent - exponent)),
    exponent,
  };
}

export function minus(a: Dyadic, b: Dyadic): Dyadic {
  return plus(a, negate(b));
}

export function times(a: Dyadic, b: Dyadic): Dyadic {
  return { coefficient: a.coefficient * b.coefficient, exponent: a.exponent + b.exponent };
}

/** Round the exact ratio once to binary64, using round-to-nearest, ties-to-even. */
export function roundedRatio(numerator: Dyadic, denominator: Dyadic): number {
  let n = numerator.coefficient;
  let d = denominator.coefficient;
  if (d === 0n) throw new RangeError("Exact ratio requires a nonzero denominator.");
  if (n === 0n) return 0;
  const negative = (n < 0n) !== (d < 0n);
  if (n < 0n) n = -n;
  if (d < 0n) d = -d;
  const shift = numerator.exponent - denominator.exponent;
  let log = n.toString(2).length - d.toString(2).length;
  if (log >= 0 ? n < (d << BigInt(log)) : (n << BigInt(-log)) < d) log -= 1;
  const quantum = Math.max(-1074, shift + log - 52);
  const scale = shift - quantum;
  if (scale >= 0) n <<= BigInt(scale);
  else d <<= BigInt(-scale);
  let quotient = n / d;
  const twiceRemainder = (n % d) * 2n;
  if (twiceRemainder > d || (twiceRemainder === d && (quotient & 1n) !== 0n)) quotient += 1n;
  const result = Number(quotient) * 2 ** quantum;
  return negative ? -result : result;
}
