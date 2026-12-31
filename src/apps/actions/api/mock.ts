/** A demo box for development, screenshots and tests: `?scenario=mixed` (default), `empty`, `syncing`, `new`. */
import { CONSOLIDATION_CONTRACT, WITHDRAWAL_CONTRACT } from "../lib/verifyTx";
import { RefusedError, type ActionsApi, type Followed, type Prepared, type Validator, type ValidatorList } from "./types";

export const MOCK_ADDRESS = "0x71c7656ec7ab88b098defb751b7401b5f6d8976f";
export const mockKey = (n: number): string => `0x${n.toString(16).padStart(96, "b")}`;
const DAY = 86_400_000;

export function mockValidator(index: number, over: Partial<Validator> = {}): Validator {
  return {
    pubkey: mockKey(index),
    index: String(index),
    keyIn: ["Teku"],
    status: "active_ongoing",
    type: "compounding",
    address: MOCK_ADDRESS,
    addressKind: "wallet",
    balanceGwei: "33420000000",
    effectiveGwei: "33000000000",
    availableGwei: "1420000000",
    pendingDepositGwei: "0",
    pendingWithdrawals: [],
    merging: false,
    withdraw: { ok: true },
    compound: { ok: false, reason: "already-compounding" },
    ...over,
  };
}

function scenarioValidators(scenario: string): Validator[] {
  if (scenario === "empty") return [];
  const now = Date.now();
  const regular = mockValidator(512_340, { type: "execution", balanceGwei: "32014500000", effectiveGwei: "32000000000", availableGwei: "0", withdraw: { ok: false, reason: "not-compounding" }, compound: { ok: true } });
  if (scenario === "new") return [regular];
  return [
    mockValidator(498_211),
    regular,
    mockValidator(530_077, { balanceGwei: "64810000000", effectiveGwei: "64000000000", availableGwei: "22810000000", pendingWithdrawals: [{ amountGwei: "10000000000", epoch: 1, time: now + 9 * DAY }] }),
    mockValidator(1_204_559, { balanceGwei: "32000000000", effectiveGwei: "32000000000", availableGwei: "0", pendingDepositGwei: "14500000", withdraw: { ok: false, reason: "nothing-to-take" } }),
    mockValidator(1_204_560, { balanceGwei: "32001000000", availableGwei: "0", withdraw: { ok: false, reason: "too-new", time: now + DAY } }),
    mockValidator(1_100_001, { addressKind: "contract", type: "execution", availableGwei: "0", withdraw: { ok: false, reason: "not-compounding" }, compound: { ok: true } }),
    mockValidator(300_123, { status: "active_exiting", withdraw: { ok: false, reason: "exiting" }, compound: { ok: false, reason: "exiting" } }),
    mockValidator(7, { index: null, status: null, type: null, address: null, addressKind: "unknown", balanceGwei: "0", availableGwei: "0", withdraw: { ok: false, reason: "unknown-validator" }, compound: { ok: false, reason: "unknown-validator" } }),
  ];
}

export function createMockApi(scenario = "mixed", latencyMs = 300): ActionsApi {
  const list = scenarioValidators(scenario);
  const wait = () => new Promise((r) => setTimeout(r, latencyMs));
  const looks = new Map<string, number>();
  return {
    async status() {
      await wait();
      const syncing = scenario === "syncing";
      return { version: "0.1.0", chainId: 1, https: false, beacon: { client: "Teku", state: syncing ? "syncing" : "ready", syncDistance: syncing ? 5000 : 0 }, execution: { client: "Geth", state: syncing ? "syncing" : "ready" } };
    },
    async validators(extra): Promise<ValidatorList> {
      await wait();
      if (scenario === "syncing") throw new RefusedError("beacon-syncing", { client: "Teku" });
      const added = extra.filter((id) => !list.some((v) => v.index === id || v.pubkey === id)).map((id) => mockValidator(Number(id) || 42, { keyIn: [] }));
      return { epoch: 1000, clients: [{ name: "Teku", state: "ok", keys: list.length }], validators: [...list, ...added] };
    },
    async prepare(action, pubkey, amountGwei): Promise<Prepared> {
      await wait();
      const v = list.find((x) => x.pubkey === pubkey) ?? mockValidator(42, { pubkey });
      const amount = BigInt(amountGwei ?? "0");
      const key = pubkey.slice(2);
      return {
        action,
        index: v.index ?? "0",
        pubkey,
        amountGwei,
        balanceGwei: v.balanceGwei,
        availableGwei: v.availableGwei,
        requeuedGwei: action === "compound" ? "14500000" : "0",
        addressKind: "wallet",
        tx: {
          chainId: 1,
          from: MOCK_ADDRESS,
          to: action === "withdraw" ? WITHDRAWAL_CONTRACT : CONSOLIDATION_CONTRACT,
          data: action === "withdraw" ? `0x${key}${amount.toString(16).padStart(16, "0")}` : `0x${key}${key}`,
          value: "357",
          gas: "200000",
        },
        costWei: "134000000000000",
        neededWei: "500000000000000",
        walletBalanceWei: "250000000000000000",
        enoughForFee: true,
        payout: action === "withdraw" ? { epoch: 2000, time: Date.now() + 9 * DAY, sure: true } : null,
        before: v.pendingWithdrawals.map((p) => `${p.epoch}:${p.amountGwei}`),
        fromBlock: 1,
      };
    },
    async follow(q): Promise<Followed> {
      await wait();
      const n = (looks.get(q.hash) ?? 0) + 1;
      looks.set(q.hash, n);
      if (n === 1) return { stage: "waiting" };
      if (n === 2) return { stage: "processing", block: 1 };
      const v = list.find((x) => x.pubkey === q.pubkey);
      const entry = q.amountGwei ? { epoch: 2000, amountGwei: q.amountGwei, time: Date.now() + 9 * DAY } : undefined;
      if (v && n === 3) {
        if (entry) Object.assign(v, { pendingWithdrawals: [...v.pendingWithdrawals, entry], availableGwei: String(BigInt(v.availableGwei) - BigInt(entry.amountGwei)) });
        else Object.assign(v, { type: "compounding", availableGwei: "0", withdraw: { ok: false, reason: "nothing-to-take" }, compound: { ok: false, reason: "already-compounding" } });
      }
      return { stage: "accepted", block: 1, final: n > 3, ...(entry && { entry }) };
    },
  };
}
