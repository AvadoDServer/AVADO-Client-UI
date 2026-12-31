import { ADMIN_STORE_URL, ADMIN_URL } from "../../../components/shell/links";
import type { Problem } from "../../../components/shell/problems";
import type { Status } from "../api/types";

export type BoxProblem = Problem<"beacon" | "execution">;

const APPS = { label: "Open My Apps", href: `${ADMIN_URL}/#/packages` };
const STORE = { label: "Open the store", href: ADMIN_STORE_URL };

/** What keeps the box from preparing a request. Only the first problem is shown: one step at a time. */
export function boxProblems(s: Status | undefined): BoxProblem[] {
  if (!s) return [];
  const b = s.beacon;
  const client = b.client ?? "Your Ethereum client";
  if (b.state === "missing")
    return [{ id: "beacon", tone: "danger", title: "No Ethereum client found", body: "This app reads your validators from Teku, Nimbus, Lighthouse or Prysm. Install and start one of them.", action: STORE }];
  if (b.state === "offline") return [{ id: "beacon", tone: "danger", title: `${client} does not answer`, body: "It may be starting. If this stays for more than 10 minutes, restart it.", action: APPS }];
  if (b.state === "wrong-chain") return [{ id: "beacon", tone: "danger", title: `${client} is on another network`, body: "This app only works on Ethereum mainnet.", action: APPS }];
  if (b.state === "syncing") return [{ id: "beacon", tone: "warning", title: `${client} is catching up`, body: "You can take out ETH as soon as it is done.", action: APPS }];
  const e = s.execution;
  const el = e.client ?? "Your execution client";
  if (e.state === "missing") return [{ id: "execution", tone: "danger", title: "No execution client found", body: "This app needs Geth or Nethermind. Install and start one of them.", action: STORE }];
  if (e.state === "offline") return [{ id: "execution", tone: "danger", title: `${el} does not answer`, body: "It may be starting. If this stays for more than 10 minutes, restart it.", action: APPS }];
  if (e.state === "wrong-chain") return [{ id: "execution", tone: "danger", title: `${el} is on another network`, body: "This app only works on Ethereum mainnet.", action: APPS }];
  if (e.state === "syncing") return [{ id: "execution", tone: "warning", title: `${el} is catching up`, body: "You can take out ETH as soon as it is done.", action: APPS }];
  return [];
}

export const isReady = (s: Status | undefined): boolean => s?.beacon.state === "ready" && s.execution.state === "ready";
