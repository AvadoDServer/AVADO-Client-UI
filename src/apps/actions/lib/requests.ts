/**
 * The requests sent from this browser, so that the page can say what became of them after a reload.
 * Only in this browser's storage. Nothing depends on it: withdrawals on their way are always read
 * from the beacon chain.
 */
import type { Action, Stage } from "../api/types";

export const STORAGE_KEY = "avado.actions.requests";
const MAX = 50;

export interface SentRequest {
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
  /** When it is paid out (ms). */
  payoutTime: number | null;
}

function valid(r: unknown): r is SentRequest {
  const x = r as SentRequest;
  return !!x && /^0x[0-9a-f]{64}$/.test(x.hash) && (x.action === "withdraw" || x.action === "compound") && /^0x[0-9a-f]{96}$/.test(x.pubkey) && Array.isArray(x.before);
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
export const isOver = (stage: Stage): boolean => stage === "paid" || stage === "failed" || stage === "ignored" || stage === "different";

/** How long to wait before asking again (ms), or null when it is over. */
export function nextLook(r: Pick<SentRequest, "action" | "stage">): number | null {
  if (isOver(r.stage) || (r.action === "compound" && r.stage === "accepted")) return null;
  return r.stage === "accepted" ? 5 * 60_000 : 12_000;
}
