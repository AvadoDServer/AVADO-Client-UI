/**
 * The last check before a transaction goes to the wallet.
 *
 * The backend builds the transaction; this reads it back, byte by byte, with code of its own, and
 * compares it with what the owner chose on the page. A mistake or a manipulated answer on either
 * side stops here. The most important line: a withdrawal amount of 0 is refused, because for the
 * network it means "exit the validator".
 */
import type { Action, PreparedTx } from "../api/types";

export const WITHDRAWAL_CONTRACT = "0x00000961ef480eb55e80d19ad83579a64c007002";
export const CONSOLIDATION_CONTRACT = "0x0000bbddc7ce488642fb579f8b00f3a590007251";
/** 0.0001 ETH: the most the page lets anyone pay the network's queue (the backend has the same limit). */
export const MAX_VALUE_WEI = 10n ** 14n;

/** Twice what the backend asks for after the Glamsterdam upgrade. */
const MAX_GAS = 1_600_000n;

export interface Expected {
  action: Action;
  pubkey: string;
  /** Withdrawals only. */
  amountGwei: bigint | null;
  address: string;
  chainId: number;
}

export class UnsafeTransactionError extends Error {
  constructor(what: string) {
    super(`The transaction does not match your choice (${what}). Nothing was sent.`);
    this.name = "UnsafeTransactionError";
  }
}

export function verifyTx(tx: PreparedTx, want: Expected): void {
  const fail = (what: string): never => {
    throw new UnsafeTransactionError(what);
  };
  const key = want.pubkey.toLowerCase();
  if (!/^0x[0-9a-f]{96}$/.test(key)) fail("public key");
  if (tx.chainId !== want.chainId) fail("network");
  if (tx.from.toLowerCase() !== want.address.toLowerCase()) fail("withdrawal address");
  if (!/^\d+$/.test(tx.value) || BigInt(tx.value) < 1n || BigInt(tx.value) > MAX_VALUE_WEI) fail("fee");
  if (tx.gas === null || !/^\d+$/.test(tx.gas) || BigInt(tx.gas) > MAX_GAS) fail("gas");

  const data = tx.data.toLowerCase();
  if (!/^0x[0-9a-f]*$/.test(data)) fail("data");
  if (want.action === "withdraw") {
    if (tx.to.toLowerCase() !== WITHDRAWAL_CONTRACT) fail("contract");
    // 48 bytes public key, 8 bytes amount in gwei
    if (data.length !== 2 + 96 + 16) fail("data length");
    if (data.slice(0, 98) !== key) fail("validator");
    const amount = BigInt(`0x${data.slice(98)}`);
    if (amount === 0n) fail("an amount of 0 would exit the validator");
    if (want.amountGwei === null || amount !== want.amountGwei) fail("amount");
  } else {
    if (tx.to.toLowerCase() !== CONSOLIDATION_CONTRACT) fail("contract");
    // the same public key twice: any other second key would merge this validator into it
    if (data.length !== 2 + 192) fail("data length");
    if (data.slice(0, 98) !== key || `0x${data.slice(98)}` !== key) fail("validator");
  }
}
