/** What the package backend answers (AVADO-DNP-Validator-Actions, build/backend/src/service.ts). Amounts are decimal strings. */

export type Action = "withdraw" | "compound";

export type NodeState = "ready" | "syncing" | "offline" | "missing" | "wrong-chain";

export interface Status {
  version: string;
  chainId: number;
  /** The page also answers on https. */
  https: boolean;
  beacon: { client: string | null; state: NodeState; syncDistance: number | null };
  execution: { client: string | null; state: NodeState };
}

/** Why an action is not possible; lib/texts.ts has the words. */
export type Reason =
  | "unknown-validator"
  | "not-active-yet"
  | "exiting"
  | "too-new"
  | "old-credentials"
  | "not-compounding"
  | "already-compounding"
  | "nothing-to-take"
  | "queue-full";

export type Problem =
  | Reason
  | "no-beacon"
  | "beacon-syncing"
  | "no-execution"
  | "execution-syncing"
  | "wrong-chain"
  | "busy"
  | "too-much"
  | "contract-address"
  | "would-fail"
  | "just-asked";

export type Verdict = { ok: true } | { ok: false; reason: Reason; epoch?: number; time?: number };

export interface Validator {
  pubkey: string;
  index: string | null;
  keyIn: string[];
  status: string | null;
  type: "bls" | "execution" | "compounding" | "other" | null;
  address: string | null;
  addressKind: "wallet" | "contract" | "unknown";
  balanceGwei: string;
  effectiveGwei: string;
  availableGwei: string;
  pendingDepositGwei: string | null;
  pendingWithdrawals: Array<{ amountGwei: string; epoch: number; time: number }>;
  merging: boolean;
  withdraw: Verdict;
  compound: Verdict;
}

export interface ValidatorList {
  epoch: number;
  clients: Array<{ name: string; state: "ok" | "stopped" | "error"; keys: number }>;
  validators: Validator[];
}

export interface PreparedTx {
  chainId: number;
  from: string;
  to: string;
  data: string;
  /** wei */
  value: string;
  gas: string | null;
}

export interface Prepared {
  action: Action;
  index: string;
  pubkey: string;
  amountGwei: string | null;
  balanceGwei: string;
  availableGwei: string;
  requeuedGwei: string;
  addressKind: "wallet" | "contract" | "unknown";
  tx: PreparedTx;
  costWei: string | null;
  neededWei: string | null;
  walletBalanceWei: string;
  enoughForFee: boolean;
  payout: { epoch: number; time: number; sure: boolean } | null;
  before: string[];
  /** The first block the request can be in. */
  fromBlock: number;
}

export type Stage = "not-found" | "waiting" | "cancelled" | "failed" | "different" | "processing" | "accepted" | "paid" | "ignored" | "unknown";

export interface Followed {
  stage: Stage;
  /** Its block can no longer change. */
  final?: boolean;
  /** The transaction's number in the wallet. */
  nonce?: number;
  /** Another transaction with the same request took its place (sped up in the wallet). */
  hash?: string;
  block?: number;
  entry?: { epoch: number; amountGwei: string; time: number };
}

export interface FollowQuery {
  hash: string;
  action: Action;
  pubkey: string;
  amountGwei: string | null;
  before: string[];
  /** "epoch:amountGwei" of the withdrawal already proved to be this request's. */
  seen: string | null;
  fromBlock: number;
  nonce: number | null;
}

export interface ActionsApi {
  status(): Promise<Status>;
  validators(extra: string[]): Promise<ValidatorList>;
  prepare(action: Action, pubkey: string, amountGwei: string | null): Promise<Prepared>;
  follow(q: FollowQuery): Promise<Followed>;
}

/** The backend said no, with a code (HTTP 409). */
export class RefusedError extends Error {
  constructor(
    readonly code: Problem,
    readonly extra: { time?: number; availableGwei?: string; client?: string | null } = {},
  ) {
    super(code);
    this.name = "RefusedError";
  }
}

/** No answer from the package, or an answer that is not one. */
export class BackendError extends Error {
  constructor(
    message: string,
    readonly detail?: string,
  ) {
    super(message);
    this.name = "BackendError";
  }
}
