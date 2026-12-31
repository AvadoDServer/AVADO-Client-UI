/**
 * "Claim everything" as Smartnode's own `rocketpool claims claim-all` composes
 * it (rocketpool-cli/claims/claim-all.go, v1.24.2): each source of rewards is
 * a separate transaction with its own check and fee.
 *
 *   1. megapool rewards        megapool/can-distribute → megapool/distribute
 *   2. fee distributor         node/can-distribute → node/distribute
 *   3. minipool balances       minipool/distribute-balance, one per minipool
 *                              (it pays the minipool's refund too)
 *   3b. minipool refunds       minipool/refund, one per minipool whose
 *                              balance can't be paid out (not in claim-all:
 *                              Smartnode's `rocketpool minipool refund`)
 *   4. periodic rewards        node/claim-rewards (or claim-and-stake-rewards)
 *   5. unclaimed rewards       node/claim-unclaimed-rewards
 *   6. credit                  node/withdraw-credit (paid as rETH)
 *   7. ETH staked on behalf    node/withdraw-eth
 *
 * pDAO proposal bonds are left out (governance is not in scope).
 * Pure: amounts are exact bigints, except the fee distributor's share from a
 * Smartnode before v1.26, which reports it as a float (marked `approx`).
 */
import type {
  CanDistributeFeeDistributor,
  CanDistributeMegapool,
  DecimalNumber,
  MegapoolPendingRewards,
  MinipoolDetails,
  MinipoolDistributeDetails,
  NodeStatus,
  RewardsInfo,
  RewardsInterval,
} from "../../api/models";
import { isZeroAddress, parseUnits, sameAddress, toBigInt, WEI_PER_ETH } from "../../lib/units";
import { minipoolRefund, refundClaimable } from "../validators/model";

export type ClaimKind = "megapool" | "fee-distributor" | "minipool" | "minipool-refund" | "periodic" | "unclaimed" | "credit" | "eth-on-behalf";

export interface ClaimItem {
  /** Unique: "periodic", "minipool:0x…". */
  id: string;
  kind: ClaimKind;
  title: string;
  /** Where it goes and what it is, in plain words. */
  text: string;
  eth: bigint;
  rpl: bigint;
  /** The amount is Smartnode's rounded figure, not exact. */
  approx?: boolean;
  /** Minipool items: the minipool. */
  address?: string;
  /** Minipool items: the refund included in `eth` (wei). */
  refund?: bigint;
  /** Periodic rewards: the interval indices to claim. */
  indices?: number[];
}

export interface ClaimInputs {
  node: NodeStatus;
  rewards?: RewardsInfo;
  megapoolCan?: CanDistributeMegapool;
  megapoolPending?: MegapoolPendingRewards;
  feeDistributor?: CanDistributeFeeDistributor;
  minipoolBalances?: MinipoolDistributeDetails[] | null;
  /** `minipool/status`: the refund of each minipool (the distribute read reports it only for contract version 3 and newer). */
  minipools?: MinipoolDetails[] | null;
}

const EIGHT_ETH = 8n * WEI_PER_ETH;

/**
 * A minipool whose refund can be claimed on its own here: Smartnode's refund
 * rule holds, and its balance can't be paid out (Pay out pays the refund too).
 * Left out: minipools to be closed instead (closing pays the refund too, on the
 * Validators page). Without the close-details read, that is one that isn't
 * staking, or holds 8 ETH or more besides the refund (its ETH back from an exit).
 */
export function refundOnlyMinipool(mp: MinipoolDetails, balances: MinipoolDistributeDetails[] | null | undefined): boolean {
  const d = balances?.find((b) => sameAddress(b.address, mp.address));
  if (!d || d.canDistribute || d.isFinalized || !refundClaimable(mp)) return false;
  if (mp.status.status !== "Staking") return false;
  return big(mp.balances.eth) - minipoolRefund(mp) < EIGHT_ETH;
}

const big = (v: unknown): bigint => toBigInt(v as string | number | null | undefined) ?? 0n;

/**
 * Smartnode's fee-distributor share, in ETH → wei. Since v1.26 it is an exact
 * decimal in quotes ("0.0412"); before that a float, rounded down to 6 decimals.
 */
export function ethShareToWei(eth: DecimalNumber): bigint {
  if (typeof eth === "string") return parseUnits(eth) ?? 0n;
  if (!Number.isFinite(eth) || eth <= 0) return 0n;
  return BigInt(Math.floor(eth * 1e6)) * (WEI_PER_ETH / 1_000_000n);
}

export const intervalRpl = (i: RewardsInterval): bigint => big(i.collateralRplAmount) + big(i.oDaoRplAmount);
export const intervalEth = (i: RewardsInterval): bigint => big(i.smoothingPoolEthAmount) + big(i.voterShareEth);

/** Everything that can be claimed now, in claim-all's order. Items with nothing in them are left out. */
export function claimItems({ node, rewards, megapoolCan, megapoolPending, feeDistributor, minipoolBalances, minipools }: ClaimInputs): ClaimItem[] {
  const items: ClaimItem[] = [];

  if (megapoolCan?.canDistribute && megapoolPending) {
    const eth = big(megapoolPending.rewardSplit?.NodeRewards) + big(megapoolPending.refundValue);
    if (eth > 0n) {
      items.push({
        id: "megapool",
        kind: "megapool",
        title: "Megapool rewards",
        text: "Block rewards (tips paid by Ethereum users) your megapool validators collected, plus any refund. Paid to your withdrawal address.",
        eth,
        rpl: 0n,
      });
    }
  }

  if (node.isFeeDistributorInitialized && feeDistributor && big(feeDistributor.balance) > 0n) {
    items.push({
      id: "fee-distributor",
      kind: "fee-distributor",
      title: "Minipool block rewards",
      text: "Block rewards (tips paid by Ethereum users) your minipools collected. Your share goes to your withdrawal address.",
      eth: ethShareToWei(feeDistributor.nodeShare),
      rpl: 0n,
      approx: typeof feeDistributor.nodeShare === "number",
    });
  }

  for (const d of minipoolBalances ?? []) {
    if (!d.canDistribute) continue;
    const eth = d.status === "Dissolved" ? big(d.balance) : big(d.nodeShareOfBalance) + big(d.refund);
    if (eth <= 0n) continue;
    items.push({
      id: `minipool:${d.address.toLowerCase()}`,
      kind: "minipool",
      title: "Minipool rewards",
      text: "Staking rewards paid into this minipool, plus any refund. Your share goes to your withdrawal address.",
      eth,
      rpl: 0n,
      address: d.address,
      refund: big(d.refund),
    });
  }

  for (const mp of minipools ?? []) {
    if (!refundOnlyMinipool(mp, minipoolBalances)) continue;
    const refund = minipoolRefund(mp);
    items.push({
      id: `minipool-refund:${mp.address.toLowerCase()}`,
      kind: "minipool-refund",
      title: "Minipool refund",
      text: "Your share from an earlier payout someone else started, waiting in this minipool. Paid to your withdrawal address.",
      eth: refund,
      rpl: 0n,
      address: mp.address,
      refund,
    });
  }

  // Smartnode sends a nil slice as null when every period is claimed.
  const intervals = rewards?.registered ? (rewards.unclaimedIntervals ?? []) : [];
  if (intervals.length > 0) {
    items.push({
      id: "periodic",
      kind: "periodic",
      title: "Rocket Pool rewards",
      text: `RPL (Rocket Pool's token) and your smoothing pool share, from ${intervals.length} reward period${intervals.length === 1 ? "" : "s"} of 28 days. Paid to your withdrawal address, or the RPL can be staked again.`,
      eth: intervals.reduce((a, i) => a + intervalEth(i), 0n),
      rpl: intervals.reduce((a, i) => a + intervalRpl(i), 0n),
      indices: intervals.map((i) => i.index),
    });
  }

  const unclaimed = big(node.unclaimedRewards);
  if (unclaimed > 0n) {
    items.push({
      id: "unclaimed",
      kind: "unclaimed",
      title: "Rewards that couldn't be delivered",
      text: "Rewards that were distributed earlier but couldn't be sent to your withdrawal address. Claiming sends them again.",
      eth: unclaimed,
      rpl: 0n,
    });
  }

  const credit = big(node.creditBalance);
  if (credit > 0n) {
    items.push({
      id: "credit",
      kind: "credit",
      title: "Credit",
      text: "ETH Rocket Pool holds for your node, for example the bond of a validator that left the waiting line. Use it for a new validator, or withdraw it as rETH (Rocket Pool's staked-ETH token, worth the same).",
      eth: credit,
      rpl: 0n,
    });
  }

  // Smartnode lets only the withdrawal address withdraw it once one is set (withdraw-eth.go): listed apart, not here.
  const onBehalf = ethOnBehalfHere(node);
  if (onBehalf > 0n) {
    items.push({
      id: "eth-on-behalf",
      kind: "eth-on-behalf",
      title: "ETH staked on your behalf",
      text: "ETH someone staked for your node. Withdrawn to your withdrawal address.",
      eth: onBehalf,
      rpl: 0n,
    });
  }

  return items;
}

export function claimTotals(items: ClaimItem[]) {
  return {
    eth: items.reduce((a, i) => a + i.eth, 0n),
    rpl: items.reduce((a, i) => a + i.rpl, 0n),
    approx: items.some((i) => i.approx),
  };
}

/** Periods that can't be claimed yet: their rewards file is missing or doesn't match. */
export const blockedIntervals = (rewards?: RewardsInfo): number[] =>
  (rewards?.invalidIntervals ?? []).filter((i) => !i.treeFileExists || !i.merkleRootValid).map((i) => i.index);

/** Where rewards go: the withdrawal address, or the node wallet when none is set. */
export function payoutAddress(node: NodeStatus): { address: string; isNodeWallet: boolean } {
  const w = node.primaryWithdrawalAddress;
  const isNode = isZeroAddress(w) || w.toLowerCase() === node.accountAddress.toLowerCase();
  return { address: isNode ? node.accountAddress : w, isNodeWallet: isNode };
}

/** ETH staked on the node's behalf that the node itself can withdraw: only while the withdrawal address is the node. */
export function ethOnBehalfHere(node: NodeStatus): bigint {
  return payoutAddress(node).isNodeWallet ? big(node.ethOnBehalfBalance) : 0n;
}

/** ETH staked on the node's behalf that only the withdrawal address can withdraw (e.g. on the Rocket Pool website). */
export function ethOnBehalfElsewhere(node: NodeStatus): bigint {
  return payoutAddress(node).isNodeWallet ? 0n : big(node.ethOnBehalfBalance);
}
