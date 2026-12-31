/**
 * ETH amounts typed by a person, as whole gwei (the smallest unit a validator balance has).
 * All maths is on bigint. An amount that is 0, or would become 0, never gets through: for the
 * network a withdrawal of 0 means "exit the validator".
 */

export const GWEI_PER_ETH = 10n ** 9n;
export const WEI_PER_GWEI = 10n ** 9n;

export type AmountError = "empty" | "comma" | "not-a-number" | "too-precise" | "zero" | "too-much";

export function parseEth(input: string, maxGwei: bigint): { gwei: bigint } | { error: AmountError } {
  const text = input.trim();
  if (text === "") return { error: "empty" };
  // Many phone keyboards only have a comma: "1,5" is 1.5. "1,500" could also mean 1500, so it is
  // only read as 1.5 when 1500 is more than there is.
  if (text.includes(",")) {
    const [whole, frac, ...more] = text.split(",");
    if (more.length > 0 || text.includes(".")) return { error: "comma" };
    if (/^[1-9]\d{0,2}$/.test(whole) && /^\d{3}$/.test(frac) && BigInt(whole + frac) * GWEI_PER_ETH <= maxGwei) return { error: "comma" };
    return parseEth(`${whole}.${frac}`, maxGwei);
  }
  const m = /^(\d{1,9})?(?:\.(\d*))?$/.exec(text);
  if (!m || (m[1] === undefined && !m[2])) return { error: "not-a-number" };
  const frac = (m[2] ?? "").replace(/0+$/, "");
  if (frac.length > 9) return { error: "too-precise" };
  const gwei = BigInt(m[1] ?? "0") * GWEI_PER_ETH + BigInt(frac.padEnd(9, "0"));
  if (gwei <= 0n) return { error: "zero" };
  if (gwei > maxGwei) return { error: "too-much" };
  return { gwei };
}

/** The exact amount: "1.420000001" (no trailing zeros, no rounding). */
export function exactEth(gwei: bigint): string {
  const frac = (gwei % GWEI_PER_ETH).toString().padStart(9, "0").replace(/0+$/, "");
  return `${gwei / GWEI_PER_ETH}${frac ? `.${frac}` : ""}`;
}

/** For reading: at most 4 digits after the point, rounded down; a tiny amount says so. */
export function shortEth(gwei: bigint): string {
  const step = 10n ** 5n;
  if (gwei > 0n && gwei < step) return "less than 0.0001";
  return exactEth((gwei / step) * step);
}

/** A cost in ETH from wei, rounded up at the 6th digit, so it is never understated. */
export function costEth(wei: bigint): string {
  const step = 10n ** 12n;
  return exactEth(((wei + step - 1n) / step) * 1000n);
}
