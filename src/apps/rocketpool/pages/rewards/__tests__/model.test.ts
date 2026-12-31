import { DEMO, SCENARIOS } from "../../../api/fixtures";
import type {
  CanDistributeFeeDistributor,
  CanDistributeMegapool,
  MegapoolPendingRewards,
  MinipoolDistributeDetailsResponse,
  MinipoolStatusResponse,
  NodeStatus,
  RewardsInfo,
} from "../../../api/models";
import { blockedIntervals, claimItems, claimTotals, ethOnBehalfElsewhere, ethShareToWei, payoutAddress, refundOnlyMinipool } from "../model";

const ETH = 10n ** 18n;
const milli = (n: number) => (BigInt(n) * ETH) / 10_000n; // n / 10,000 ETH
const inputs = (name: keyof typeof SCENARIOS) => {
  const r = SCENARIOS[name].reads;
  const get = <T,>(k: string) => (k in r ? (r[k] as T) : undefined);
  return {
    node: get<NodeStatus>("node/status")!,
    rewards: get<RewardsInfo>("node/get-rewards-info"),
    megapoolCan: get<CanDistributeMegapool>("megapool/can-distribute"),
    megapoolPending: get<MegapoolPendingRewards>("megapool/pending-rewards"),
    feeDistributor: get<CanDistributeFeeDistributor>("node/can-distribute"),
    minipoolBalances: get<MinipoolDistributeDetailsResponse>("minipool/get-distribute-balance-details")?.details,
    minipools: get<MinipoolStatusResponse>("minipool/status")?.minipools,
  };
};

describe("claim everything, as Smartnode's claim-all composes it", () => {
  it("a minipool node: each minipool's rewards, the periodic rewards and undelivered rewards, exact", () => {
    const items = claimItems(inputs("minipool"));
    expect(items.map((i) => i.id)).toEqual([`minipool:${DEMO.minipoolA.toLowerCase()}`, `minipool:${DEMO.minipoolB.toLowerCase()}`, "periodic", "unclaimed"]);
    const periodic = items.find((i) => i.kind === "periodic")!;
    expect(periodic.indices).toEqual([42, 43]);
    expect(periodic.rpl).toBe(184_412n * 10n ** 14n + 179_021n * 10n ** 14n);
    expect(periodic.eth).toBe(milli(412) + milli(388));
    expect(claimTotals(items)).toEqual({ eth: milli(187) + milli(214) + milli(800) + milli(931), rpl: periodic.rpl, approx: false });
  });

  it("a mixed node: megapool rewards first, then the fee distributor (Smartnode's rounded share), minipools, periodic", () => {
    const items = claimItems(inputs("mixed"));
    expect(items.map((i) => i.kind)).toEqual(["megapool", "fee-distributor", "minipool", "periodic", "unclaimed"]);
    expect(items[0].eth).toBe(milli(214));
    expect(items[1]).toMatchObject({ eth: milli(412), approx: true });
    expect(claimTotals(items).approx).toBe(true);
  });

  it("while a megapool validator exits there is nothing to distribute from it; credit can be withdrawn", () => {
    const items = claimItems(inputs("exits"));
    expect(items.map((i) => i.kind)).toEqual(["fee-distributor", "periodic", "credit"]);
    expect(items.find((i) => i.kind === "credit")!.eth).toBe(4n * ETH);
  });

  it("a registered node with every period claimed: Smartnode sends unclaimedIntervals as null (a nil Go slice)", () => {
    const base = inputs("minipool");
    const rewards = { ...base.rewards!, registered: true, unclaimedIntervals: null, invalidIntervals: null };
    expect(claimItems({ ...base, rewards }).some((i) => i.kind === "periodic")).toBe(false);
    expect(blockedIntervals(rewards)).toEqual([]);
  });

  it("leaves out what is empty or not claimable", () => {
    const base = inputs("minipool");
    const items = claimItems({
      ...base,
      node: { ...base.node, unclaimedRewards: 0, isFeeDistributorInitialized: false },
      feeDistributor: { status: "success", error: "", balance: "5", nodeShare: 1 },
      rewards: { ...base.rewards!, registered: false },
      minipoolBalances: base.minipoolBalances!.map((d) => ({ ...d, canDistribute: false })),
    });
    expect(items).toEqual([]);
  });

  it("minipool refunds: in the minipool's payout where it can be paid out, else claimed on its own", () => {
    const items = claimItems(inputs("minipool-refund"));
    expect(items.map((i) => i.id)).toEqual([`minipool:${DEMO.minipoolF.toLowerCase()}`, `minipool-refund:${DEMO.minipoolG.toLowerCase()}`]);
    expect(items[0]).toMatchObject({ kind: "minipool", eth: milli(141) + milli(523), refund: milli(523) });
    expect(items[0].text).toMatch(/plus any refund/);
    expect(items[1]).toMatchObject({ kind: "minipool-refund", title: "Minipool refund", eth: milli(611), refund: milli(611), address: DEMO.minipoolG });
    expect(claimTotals(items).eth).toBe(milli(141) + milli(523) + milli(611));
  });

  it("minipool refunds: not on their own while the status read is missing, or for a minipool to close", () => {
    const base = inputs("minipool-refund");
    expect(claimItems({ ...base, minipools: undefined }).map((i) => i.kind)).toEqual(["minipool"]);
    const g = base.minipools![1];
    expect(refundOnlyMinipool(g, base.minipoolBalances)).toBe(true);
    expect(refundOnlyMinipool(g, undefined)).toBe(false);
    // Holding its exit ETH (8 ETH or more besides the refund): closing pays the refund too.
    expect(refundOnlyMinipool({ ...g, balances: { ...g.balances, eth: "8061100000000000000" } }, base.minipoolBalances)).toBe(false);
    expect(refundOnlyMinipool({ ...g, status: { ...g.status, status: "Dissolved" } }, base.minipoolBalances)).toBe(false);
    expect(refundOnlyMinipool({ ...g, finalised: true }, base.minipoolBalances)).toBe(false);
    // Pay out works for F: no second item for its refund.
    expect(refundOnlyMinipool(base.minipools![0], base.minipoolBalances)).toBe(false);
  });

  it("converts Smartnode's float share to wei, rounded down", () => {
    expect(ethShareToWei(0.0412)).toBe(41_200_000_000_000_000n);
    expect(ethShareToWei(1.23456789)).toBe(1_234_567_000_000_000_000n);
    expect(ethShareToWei(-1)).toBe(0n);
    expect(ethShareToWei(Number.NaN)).toBe(0n);
  });

  it("reads the share as Smartnode v1.26 sends it: an exact decimal in quotes", () => {
    expect(ethShareToWei("0.0412")).toBe(41_200_000_000_000_000n);
    expect(ethShareToWei("0.041234567890123456")).toBe(41_234_567_890_123_456n);
    expect(ethShareToWei("0")).toBe(0n);
    expect(ethShareToWei("-1")).toBe(0n);
    expect(ethShareToWei("abc")).toBe(0n);

    const base = inputs("mixed");
    const items = claimItems({ ...base, feeDistributor: { ...base.feeDistributor!, nodeShare: "0.041234567890123456" } });
    const share = items.find((i) => i.kind === "fee-distributor")!;
    expect(share.eth).toBe(41_234_567_890_123_456n);
    expect(share.approx).toBeFalsy();
  });

  it("lists periods whose rewards file isn't there yet", () => {
    const rewards = inputs("minipool").rewards!;
    const bad = { ...rewards.unclaimedIntervals![0], index: 40, treeFileExists: false };
    expect(blockedIntervals({ ...rewards, invalidIntervals: [bad, { ...bad, index: 41, treeFileExists: true, merkleRootValid: true }] })).toEqual([40]);
    expect(blockedIntervals(undefined)).toEqual([]);
  });

  it("knows where rewards are paid", () => {
    expect(payoutAddress(inputs("minipool").node)).toEqual({ address: DEMO.coldWallet, isNodeWallet: false });
    expect(payoutAddress(inputs("mixed").node)).toEqual({ address: DEMO.nodeAddress, isNodeWallet: true });
  });

  it("M1: ETH staked on the node's behalf is claimable here only while the withdrawal address is the node", () => {
    const withAddress = { ...inputs("minipool").node, ethOnBehalfBalance: String(2n * ETH) }; // cold withdrawal address
    expect(claimItems({ ...inputs("minipool"), node: withAddress }).some((i) => i.kind === "eth-on-behalf")).toBe(false);
    expect(ethOnBehalfElsewhere(withAddress)).toBe(2n * ETH);
    const hot = { ...inputs("mixed").node, ethOnBehalfBalance: String(2n * ETH) }; // withdrawal address = node
    expect(claimItems({ ...inputs("mixed"), node: hot }).find((i) => i.kind === "eth-on-behalf")?.eth).toBe(2n * ETH);
    expect(ethOnBehalfElsewhere(hot)).toBe(0n);
  });
});
