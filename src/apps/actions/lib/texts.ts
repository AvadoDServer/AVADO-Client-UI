/** Every sentence the owner reads about a state or a problem. Short, plain, no jargon. */
import { BackendError, RefusedError, type Problem, type Validator } from "../api/types";
import { UnsafeTransactionError } from "./verifyTx";
import { WalletError } from "./wallet";
import type { AmountError } from "./amount";
import { exactEth } from "./amount";

/** "2 January", with the year when it is another one. */
export function day(ms: number, now = Date.now()): string {
  const d = new Date(ms);
  const sameYear = d.getFullYear() === new Date(now).getFullYear();
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "long", ...(sameYear ? {} : { year: "numeric" }) });
}

export const shortAddress = (a: string): string => `${a.slice(0, 6)}…${a.slice(-4)}`;

/** Why this validator has no button, or null when it has one. */
export function cardNote(v: Validator, now = Date.now()): string | null {
  if (v.status === null) return "Ethereum does not know this validator yet. Its deposit may not have arrived.";
  if (v.addressKind === "contract") return "Its withdrawal address is a smart contract, for example of a staking pool or a Safe. Use that service to make changes.";
  const verdict = v.type === "compounding" ? v.withdraw : v.compound;
  if (verdict.ok) return null;
  switch (verdict.reason) {
    case "exiting":
      return "This validator is leaving, or has left. Its full balance is paid out by itself.";
    case "not-active-yet":
      return "This validator has not started yet.";
    case "too-new":
      return `This validator is new. You can take out ETH from ${verdict.time ? day(verdict.time, now) : "about a day after its start"}.`;
    case "old-credentials":
      return "This validator has no withdrawal address yet. Set one first with the app \"ETH Withdrawal address tool\" from the store.";
    case "nothing-to-take":
      return v.pendingDepositGwei && v.pendingDepositGwei !== "0"
        ? "Nothing to take out now. The ETH above 32 is still on its way back into this validator."
        : "Nothing to take out now. 32 ETH always stays in the validator.";
    case "queue-full":
      return "Ethereum's withdrawal queue is full. Try again later.";
    default:
      return null;
  }
}

const PROBLEMS: Record<Problem, string> = {
  "unknown-validator": "Ethereum does not know this validator.",
  "not-active-yet": "This validator has not started yet.",
  exiting: "This validator is leaving, or has left. Its full balance is paid out by itself.",
  "too-new": "This validator is too new. It must run for about 27 hours first.",
  "old-credentials": "This validator has no withdrawal address yet.",
  "not-compounding": "Only a compounding validator can do this.",
  "already-compounding": "This validator is already compounding.",
  "nothing-to-take": "There is nothing to take out now. 32 ETH always stays in the validator.",
  "queue-full": "Ethereum's withdrawal queue is full. Try again later.",
  "no-beacon": "No Ethereum client is running on your AVADO. Start Teku, Nimbus, Lighthouse or Prysm.",
  "beacon-syncing": "Your AVADO is still catching up with Ethereum. Try again when it is done.",
  "no-execution": "No execution client is running on your AVADO. Start Geth or Nethermind.",
  "execution-syncing": "Your AVADO is still catching up with Ethereum. Try again when it is done.",
  "wrong-chain": "The Ethereum client on your AVADO is not on Ethereum mainnet. This app only works there.",
  busy: "The network is unusually busy and asks a high fee for this. Try again in an hour.",
  "too-much": "This is more than you can take out now.",
  "contract-address": "The withdrawal address is a smart contract. Use the service it belongs to.",
  "just-asked": "A request for this validator was sent a moment ago. Wait 5 minutes, then look at the new amounts.",
  "would-fail": "Ethereum would refuse this transaction right now. Try again in a few minutes.",
};

export function amountError(e: AmountError, maxGwei: bigint): string {
  switch (e) {
    case "empty":
      return "Type an amount.";
    case "comma":
      return "Write the amount without a comma, for example 1.5 or 1500.";
    case "not-a-number":
      return "Type a number, for example 1.5";
    case "too-precise":
      return "Use at most 9 digits after the point.";
    case "zero":
      return "The amount must be more than 0.";
    case "too-much":
      return `You can take out at most ${exactEth(maxGwei)} ETH.`;
  }
}

export interface PlainProblem {
  title: string;
  text: string;
  detail?: string;
}

/** An error as the owner should read it. `address` is the withdrawal address. */
export function explain(e: unknown, address: string | null = null): PlainProblem {
  const a = address ? shortAddress(address) : "the withdrawal address";
  if (e instanceof RefusedError) return { title: "Not possible right now", text: PROBLEMS[e.code] ?? "Your AVADO refused this.", detail: e.code };
  if (e instanceof UnsafeTransactionError) return { title: "Stopped for your safety", text: "The transaction did not match what you chose. Nothing was sent. Please tell AVADO support.", detail: e.message };
  if (e instanceof BackendError) return { title: "No answer", text: `${e.message} Try again in a minute.`, detail: e.detail };
  if (e instanceof WalletError) {
    switch (e.code) {
      case "rejected":
        return { title: "Cancelled", text: "You cancelled it in your wallet. Nothing was sent and nothing was paid." };
      case "pending":
        return { title: "Your wallet is waiting", text: "Open your wallet: a question is already waiting there." };
      case "wrong-account":
        return { title: "Wrong account", text: `Only the withdrawal address of this validator can do this. Switch to ${a} in your wallet, then try again.`, detail: e.detail && `offered: ${e.detail}` };
      case "wrong-network":
        return { title: "Wrong network", text: "Switch your wallet to Ethereum Mainnet and try again." };
      case "locked":
        return { title: "Your Ledger or Trezor is locked", text: "Unlock it, open the Ethereum app on it and try again. Nothing was sent.", detail: e.detail };
      case "blind-signing":
        return { title: "Your Ledger refused it", text: "Update the Ethereum app on your Ledger, or turn on blind signing in its settings. Then try again. Nothing was sent.", detail: e.detail };
      case "no-hash":
        return { title: "No answer from your wallet", text: "Look at the activity in your wallet before you try again. If it was sent, it shows up on this page within minutes." };
      default:
        return { title: "Your wallet reported a problem", text: "Look at the activity in your wallet before you try again.", detail: e.detail };
    }
  }
  return { title: "Something went wrong", text: "Nothing was sent. Reload the page and try again.", detail: e instanceof Error ? e.message : String(e) };
}
