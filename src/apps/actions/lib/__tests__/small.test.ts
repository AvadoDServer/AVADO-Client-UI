import { mockValidator } from "../../api/mock";
import type { Reason, Status } from "../../api/types";
import { loadExtra, parseValidatorId, saveExtra } from "../extra";
import { actionPath, ownTabBase } from "../place";
import { boxProblems, catchingUp, isReady } from "../problems";
import { loadRequests, mayAskAgain, nextLook, saveRequests, STORAGE_KEY, type SentRequest } from "../requests";
import { cardNote, day } from "../texts";

const KEY = `0x${"ab".repeat(48)}`;

it("validator numbers and keys, as typed", () => {
  expect(parseValidatorId(" 0498211 ")).toBe("498211");
  expect(parseValidatorId(KEY.slice(2).toUpperCase())).toBe(KEY);
  for (const bad of ["", "abc", "0x12", "-1", "1.5", `${KEY}00`]) expect(parseValidatorId(bad)).toBeNull();
  saveExtra(["12", KEY]);
  expect(loadExtra()).toEqual(["12", KEY]);
  localStorage.setItem("avado.actions.extra", '["12","12","<script>",5]');
  expect(loadExtra()).toEqual(["12"]);
});

it("signing moves to https only on the box, and only when it has its certificate", () => {
  const at = (origin: string) => ({ origin, protocol: `${origin.split(":")[0]}:`, hostname: new URL(origin).hostname });
  expect(ownTabBase(true, at("http://validator-actions.my.ava.do"))).toBe("https://validator-actions.my.ava.do");
  expect(ownTabBase(false, at("http://validator-actions.my.ava.do"))).toBe("http://validator-actions.my.ava.do");
  expect(ownTabBase(true, at("https://validator-actions.my.ava.do"))).toBe("https://validator-actions.my.ava.do");
  expect(ownTabBase(true, at("http://localhost:5199"))).toBe("http://localhost:5199");
  expect(actionPath("withdraw", KEY)).toBe(`/?do=withdraw&validator=${KEY}`);
});

const request: SentRequest = { id: `0x${"12".repeat(32)}`, fromBlock: 1, nonce: null, final: false, hash: `0x${"12".repeat(32)}`, action: "withdraw", index: "5", pubkey: KEY, amountGwei: "5", address: "0x", before: [], sentAt: 1, stage: "waiting", seen: null, payoutTime: null };

it("sent requests survive a reload; broken ones are left out", () => {
  saveRequests([request]);
  expect(loadRequests()).toEqual([request]);
  localStorage.setItem(STORAGE_KEY, JSON.stringify([request, { ...request, hash: "x" }, null, 5]));
  expect(loadRequests()).toEqual([request]);
  localStorage.setItem(STORAGE_KEY, "{");
  expect(loadRequests()).toEqual([]);
});

it("looks often until it is accepted, then seldom until it is paid", () => {
  expect(nextLook(request)).toBe(12_000);
  expect(nextLook({ action: "withdraw", stage: "accepted", final: true })).toBe(300_000);
  expect(nextLook({ action: "compound", stage: "accepted", final: true })).toBeNull();
  for (const stage of ["paid", "failed", "ignored", "different", "cancelled", "unknown"] as const) {
    expect(nextLook({ action: "withdraw", stage, final: true })).toBeNull();
    // The newest blocks can still be replaced.
    expect(nextLook({ action: "withdraw", stage, final: false })).toBe(60_000);
  }
});

it("a new request only when the last one can no longer come back", () => {
  for (const stage of ["not-found", "waiting", "processing", "ignored"] as const) for (const final of [true, false]) expect(mayAskAgain({ stage, final })).toBe(false);
  for (const stage of ["failed", "cancelled", "different", "unknown"] as const) {
    expect(mayAskAgain({ stage, final: false })).toBe(false);
    expect(mayAskAgain({ stage, final: true })).toBe(true);
  }
  expect(mayAskAgain({ stage: "accepted", final: false })).toBe(true);
});

it("every reason without a button has a sentence", () => {
  const reasons: Reason[] = ["not-active-yet", "exiting", "too-new", "old-credentials", "nothing-to-take", "queue-full"];
  for (const reason of reasons) expect(cardNote(mockValidator(1, { withdraw: { ok: false, reason } }))).toMatch(/\.$/);
  expect(cardNote(mockValidator(1, { status: null }))).toMatch(/does not know/);
  expect(cardNote(mockValidator(1, { addressKind: "contract" }))).toMatch(/smart contract/);
  expect(cardNote(mockValidator(1))).toBeNull();
  expect(cardNote(mockValidator(1, { type: "execution", compound: { ok: true }, withdraw: { ok: false, reason: "not-compounding" } }))).toBeNull();
});

it("says the year only when it is another one", () => {
  const now = Date.UTC(2026, 11, 31, 12);
  expect(day(now, now)).toBe("31 December");
  expect(day(now + 9 * 86_400_000, now)).toBe("9 January 2027");
});

it("one problem of the box at a time, the beacon client first", () => {
  const s = (beacon: Status["beacon"]["state"], execution: Status["execution"]["state"]): Status => ({ version: "", chainId: 1, https: false, beacon: { client: "Teku", state: beacon, syncDistance: 0 }, execution: { client: "Geth", state: execution } });
  expect(boxProblems(s("ready", "ready"))).toEqual([]);
  expect(isReady(s("ready", "ready"))).toBe(true);
  expect(catchingUp(s("ready", "ready"))).toBeNull();
  // Nothing to repair, so not a problem: the page says to wait.
  expect(boxProblems(s("syncing", "syncing"))).toEqual([]);
  expect(catchingUp(s("syncing", "ready"))).toBe("Teku");
  expect(catchingUp(s("ready", "syncing"))).toBe("Geth");
  expect(isReady(s("syncing", "ready")) || isReady(s("ready", "syncing"))).toBe(false);
  for (const state of ["missing", "offline", "wrong-chain"] as const) {
    expect(boxProblems(s(state, "missing")).map((p) => p.id)).toEqual(["beacon"]);
    expect(boxProblems(s("ready", state)).map((p) => p.id)).toEqual(["execution"]);
    expect(isReady(s("ready", state)) || isReady(s(state, "ready"))).toBe(false);
  }
});
