import type { PreparedTx } from "../../api/types";
import { CONSOLIDATION_CONTRACT, UnsafeTransactionError, verifyTx, WITHDRAWAL_CONTRACT, type Expected } from "../verifyTx";

const KEY = "ab".repeat(48);
const OTHER = "cd".repeat(48);
const ADDRESS = "0x71c7656ec7ab88b098defb751b7401b5f6d8976f";
const hex8 = (n: bigint) => n.toString(16).padStart(16, "0");

const want: Expected = { action: "withdraw", pubkey: `0x${KEY}`, amountGwei: 1_500_000_000n, address: ADDRESS, chainId: 1 };
const good: PreparedTx = { chainId: 1, from: ADDRESS, to: WITHDRAWAL_CONTRACT, data: `0x${KEY}${hex8(1_500_000_000n)}`, value: "357", gas: "200000" };
const wantC: Expected = { ...want, action: "compound", amountGwei: null };
const goodC: PreparedTx = { ...good, to: CONSOLIDATION_CONTRACT, data: `0x${KEY}${KEY}` };

describe("verifyTx", () => {
  it("lets the exact transaction through, whatever the capitals", () => {
    expect(() => verifyTx(good, want)).not.toThrow();
    expect(() => verifyTx({ ...good, data: `0x${good.data.slice(2).toUpperCase()}`, from: `0x${ADDRESS.slice(2).toUpperCase()}` }, want)).not.toThrow();
    expect(() => verifyTx(goodC, wantC)).not.toThrow();
  });

  // The one that must never fail: for the network, amount 0 means "exit the validator".
  it("refuses an amount of 0, even when 0 was asked for", () => {
    const zero = { ...good, data: `0x${KEY}${hex8(0n)}` };
    expect(() => verifyTx(zero, want)).toThrow(/exit the validator/);
    expect(() => verifyTx(zero, { ...want, amountGwei: 0n })).toThrow(/exit the validator/);
  });

  it.each<[string, Partial<PreparedTx>]>([
    ["another amount", { data: `0x${KEY}${hex8(1_500_000_001n)}` }],
    ["another validator", { data: `0x${OTHER}${hex8(1_500_000_000n)}` }],
    ["a cut-off amount", { data: `0x${KEY}${hex8(1_500_000_000n).slice(2)}` }],
    ["extra bytes", { data: `0x${KEY}${hex8(1_500_000_000n)}00` }],
    ["no data", { data: "0x" }],
    ["the other contract", { to: CONSOLIDATION_CONTRACT }],
    ["any other address", { to: ADDRESS }],
    ["another sender", { from: `0x${"11".repeat(20)}` }],
    ["another network", { chainId: 560048 }],
    ["no fee", { value: "0" }],
    ["a high fee", { value: "100000000000001" }],
    ["a negative fee", { value: "-1" }],
    ["huge gas", { gas: "30000000" }],
    ["no gas limit", { gas: null }],
  ])("refuses %s", (_, change) => {
    expect(() => verifyTx({ ...good, ...change }, want)).toThrow(UnsafeTransactionError);
  });

  it.each<[string, Partial<PreparedTx>]>([
    ["a merge into another validator", { data: `0x${KEY}${OTHER}` }],
    ["a merge of another validator into this one", { data: `0x${OTHER}${KEY}` }],
    ["a withdrawal", { to: WITHDRAWAL_CONTRACT, data: good.data }],
    ["one key only", { data: `0x${KEY}` }],
  ])("switching to compounding: refuses %s", (_, change) => {
    expect(() => verifyTx({ ...goodC, ...change }, wantC)).toThrow(UnsafeTransactionError);
  });

  it("refuses a withdrawal without a chosen amount", () => {
    expect(() => verifyTx(good, { ...want, amountGwei: null })).toThrow(UnsafeTransactionError);
  });
});
