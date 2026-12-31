/**
 * The requests sent from this browser, so that the page can say what became of them after a reload.
 * Only in this browser's storage. Nothing depends on it: withdrawals on their way are always read
 * from the beacon chain.
 */
import type { Action, Stage, Validator } from "../api/types";

export const STORAGE_KEY = "avado.actions.requests";
const MAX = 50;

export interface SentRequest {
  /** The first transaction hash. `hash` changes when it is sped up in the wallet. */
  id: string;
  hash: string;
  action: Action;
  index: string;
  pubkey: string;
  amountGwei: string | null;
  address: string;
  before: string[];
  sentAt: number;
  stage: Stage;
  /** "epoch:amountGwei" once the beacon chain has it. */
  seen: string | null;
  fromBlock: number;
  nonce: number | null;
  /** Its block can no longer change. */
  final: boolean;
  /** When it is paid out (ms). */
  payoutTime: number | null;
}

function valid(r: unknown): r is SentRequest {
  const x = r as SentRequest;
  return !!x && typeof x.id === "string" && typeof x.fromBlock === "number" && /^0x[0-9a-f]{64}$/.test(x.hash) && (x.action === "withdraw" || x.action === "compound") && /^0x[0-9a-f]{96}$/.test(x.pubkey) && Array.isArray(x.before);
}

export function loadRequests(): SentRequest[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
    return Array.isArray(raw) ? raw.filter(valid) : [];
  } catch {
    return [];
  }
}

export function saveRequests(list: SentRequest[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list.slice(0, MAX)));
  } catch {
    /* private window: the page still follows it until it is closed */
  }
}

/** Nothing more will happen to it. */
export const isOver = (stage: Stage): boolean => ["paid", "failed", "ignored", "different", "cancelled", "unknown"].includes(stage);

/** How long to wait before asking again (ms), or null when it is over. */
export function nextLook(r: Pick<SentRequest, "action" | "stage" | "final">): number | null {
  const done = isOver(r.stage) || (r.action === "compound" && r.stage === "accepted");
  // The newest blocks can still be replaced: look until its block is final (about 15 minutes).
  if (done) return r.final ? null : 60_000;
  return r.stage === "accepted" ? 5 * 60_000 : 12_000;
}

/** The validator as it is shown already includes this accepted request. The list can be a few minutes older. */
export function isShownIn(v: Validator, r: SentRequest): boolean {
  if (r.action === "compound") return v.type === "compounding";
  if (r.seen === null || (r.payoutTime !== null && Date.now() > r.payoutTime)) return true;
  return v.pendingWithdrawals.some((p) => `${p.epoch}:${p.amountGwei}` === r.seen);
}

/** Whether the owner may ask again for this validator after this request. */
export const mayAskAgain = (r: Pick<SentRequest, "stage" | "final">): boolean => r.stage === "accepted" || (isOver(r.stage) && r.stage !== "ignored" && r.final);
