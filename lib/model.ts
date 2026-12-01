// The token radar's model (radar-2): one snapshot of the protocol universe in, one ranked board out.
//
// The board covers every slug in the snapshot's watchlist (the floor, never a ceiling) and every
// other rankable pre-token protocol below the watchlist floor: the early rows the radar exists
// to find. A protocol is pre-token when its index entry records no token (no market cap, no
// CoinGecko id, no symbol); the snapshot's live-token protocols are kept apart and shown as the
// market's own values, never mixed into the ranked board.
//
// Implied value follows only from the snapshot's own figures. The key step is the category
// multiple: for each category, the median market-cap-to-TVL ratio of the live-token protocols in
// that category, read from the same snapshot. A pre-token protocol is valued the way the market
// already values live protocols that do the same thing. No protocol name is ever special-cased:
// the same function scores every row.
//
//   catMult    = median(mcap_usd / tvl_usd) over live protocols in the category (>= 3 of them,
//                  else the global median), clamped to [0.08, 1.2]
//   growth     = clamp(change_7d, -60, 120) per cent
//   growthMult = 1 + (growth / 100) x GROWTH_WEIGHT
//   maturity   = 0.6 + min(age_days, 1095) / 1095 x 0.4   (age_days unknown: 365)
//   chainMult  = 1 + 0.03 x min(chains - 1, 5)            (multi-chain distribution, at most +15%)
//   implied    = max(1, round(tvl_usd x catMult x growthMult x maturity x chainMult))
//
// Age is the time since DefiLlama first listed the protocol: the best record of how long it has
// run with no token. A protocol that has held large TVL for years without a token is the one whose
// launch, if it ever comes, the market has waited longest for.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's constants, as the dashboard states them and the sandbox may change them. */
export interface ModelConstants {
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
  multiple_floor: number;
  multiple_cap: number;
  min_comparables: number;
  chain_step: number;
  chain_max_steps: number;
}

export const MODEL: ModelConstants = {
  growth_weight: 0.5,
  growth_floor: -60,
  growth_cap: 120,
  maturity_floor: 0.6,
  maturity_range: 0.4,
  maturity_days: 1095,
  unknown_age_days: 365,
  multiple_floor: 0.08,
  multiple_cap: 1.2,
  min_comparables: 3,
  chain_step: 0.03,
  chain_max_steps: 5,
};

/** The model's version label: the dashboard names it and the rules quote it. */
export const MODEL_VERSION = 'radar-2';

/** How many live-token protocols the Live token view carries, by market cap. */
export const LIVE_ROWS = 24;

/** A farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** One row of board.json: the ranked board's row. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  age_days: number | null;
  implied_value_usd: number;
  model: {
    category_multiple: number;
    comparables: number;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    chain_multiplier: number;
    age_days: number | null;
  };
  farm_steps: string[];
}

/** The dashboard's compact view of one row, with farm plans generated in the page. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  category_multiple: number;
  comparables: number;
  growth_pct: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  chain_multiplier: number;
}

/** A live-token protocol: it already trades, so the board shows the market's own value, not a model's. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
  mcap_tvl: number | null;
}

/** Everything the dashboard needs: the board, the live set, and the model it runs. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  global_multiple: number;
  category_multiples: Record<string, { multiple: number; comparables: number }>;
  watchlist: string[];
  rows: RadarRow[];
  live: LiveRow[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

/** A finite number, else `fallback`. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** The median of a non-empty list of numbers. */
function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/**
 * The category multiples: for each category, the median market-cap-to-TVL ratio of the
 * live-token protocols in that category. Categories with too few live comparables fall back to
 * the global median. Every multiple is clamped, so one outlier protocol cannot set the price.
 */
export function categoryMultiples(
  snapshot: Snapshot,
  model: ModelConstants = MODEL,
): { byCategory: Map<string, { multiple: number; comparables: number }>; global: number } {
  const byCat = new Map<string, number[]>();
  const all: number[] = [];
  for (const p of snapshot.protocols) {
    if (p.category === 'CEX') continue;
    if (p.mcap_usd === null || p.mcap_usd <= 0 || p.tvl_usd <= 0) continue;
    const ratio = p.mcap_usd / p.tvl_usd;
    if (!Number.isFinite(ratio) || ratio <= 0) continue;
    all.push(ratio);
    const list = byCat.get(p.category ?? 'Other') ?? [];
    list.push(ratio);
    byCat.set(p.category ?? 'Other', list);
  }
  const clamp = (n: number): number => Math.min(model.multiple_cap, Math.max(model.multiple_floor, n));
  const global = all.length > 0 ? clamp(median(all)) : 0.25;
  const byCategory = new Map<string, { multiple: number; comparables: number }>();
  for (const [cat, ratios] of byCat) {
    if (ratios.length >= model.min_comparables) {
      byCategory.set(cat, { multiple: clamp(median(ratios)), comparables: ratios.length });
    } else {
      byCategory.set(cat, { multiple: global, comparables: ratios.length });
    }
  }
  return { byCategory, global };
}

/** The multipliers and the implied value one protocol gets under `model`. */
export function impliedValue(
  protocol: SnapshotProtocol,
  asOf: string,
  multiples: { byCategory: Map<string, { multiple: number; comparables: number }>; global: number },
  model: ModelConstants = MODEL,
): {
  implied: number;
  categoryMultiple: number;
  comparables: number;
  growthPct: number;
  growthMult: number;
  maturityMult: number;
  chainMult: number;
  age: number | null;
} {
  const age = ageDays(asOf, protocol.listed_at);
  const entry = multiples.byCategory.get(protocol.category ?? 'Other');
  const categoryMultiple = entry?.multiple ?? multiples.global;
  const comparables = entry?.comparables ?? 0;
  const rawGrowth = finite(protocol.change_7d, 0);
  const growthPct = Math.min(model.growth_cap, Math.max(model.growth_floor, rawGrowth));
  const growthMult = 1 + (growthPct / 100) * model.growth_weight;
  const ageForModel = age ?? model.unknown_age_days;
  const maturityMult =
    model.maturity_floor +
    (Math.min(Math.max(ageForModel, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
  const chainSteps = Math.min(Math.max(protocol.chains.length - 1, 0), model.chain_max_steps);
  const chainMult = 1 + chainSteps * model.chain_step;
  const implied = Math.max(1, Math.round(protocol.tvl_usd * categoryMultiple * growthMult * maturityMult * chainMult));
  return { implied, categoryMultiple, comparables, growthPct, growthMult, maturityMult, chainMult, age };
}

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Categories that are a wrapped, staked or bridged product of a token that already trades. */
const WRAPPED_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);

/** A whole word wrapped, staked or staking anywhere in the name. */
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;

/** Names that begin with an exchange's name: the product of a token that already trades. */
const EXCHANGE_PREFIX = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/i;

/**
 * Whether a protocol is one the board may rank: pre-token, and not a wrapped, staked or bridged
 * product of a protocol whose token already trades. WBTC is Bitcoin on Ethereum, Binance staked
 * ETH is ETH in a staking product, USDT0 is Tether on another chain: none of them is a protocol
 * still waiting on a launch of its own, so none of them is ranked, whatever its TVL. This is the
 * watchlist's own rule, applied to every row, not just the watchlist.
 */
export function isRankable(p: SnapshotProtocol): boolean {
  return (
    isPreToken(p) &&
    !WRAPPED_CATEGORIES.has(p.category ?? '') &&
    !VERSIONED.test(p.name) &&
    !WRAPPED_WORD.test(p.name) &&
    !EXCHANGE_PREFIX.test(p.name)
  );
}

/** The snapshot's protocol by slug. */
function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const index = bySlug(snapshot.protocols);
  const multiples = categoryMultiples(snapshot, model);
  const chosen = new Map<string, SnapshotProtocol>();
  // The watchlist is the floor: every slug on it is ranked, whatever its size.
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  // The early radar: every other rankable pre-token protocol below the watchlist floor. A
  // protocol above the floor that the watchlist leaves out is left out for a reason the snapshot
  // does not carry (DefiLlama records a parent protocol for it): it may be the child of a
  // project whose token already trades, so the board does not rank it as a launch of its own.
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isRankable(p) && p.tvl_usd < snapshot.floor_usd)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
  for (const p of early) chosen.set(p.slug, p);

  const scored = [...chosen.values()].map((p) => {
    const v = impliedValue(p, snapshot.as_of, multiples, model);
    return { p, v };
  });
  scored.sort((a, b) => b.v.implied - a.v.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: 'pre-token',
    age_days: s.v.age,
    implied_value_usd: s.v.implied,
    model: {
      // Full precision, not rounded: the dashboard recomputes this row from the same numbers,
      // so a rounded multiple here would make its check differ from board.json by a dollar.
      category_multiple: s.v.categoryMultiple,
      comparables: s.v.comparables,
      growth_pct: s.v.growthPct,
      growth_multiplier: round4(s.v.growthMult),
      maturity_multiplier: round4(s.v.maturityMult),
      chain_multiplier: round4(s.v.chainMult),
      age_days: s.v.age,
    },
    farm_steps: farmSteps(s.p, s.v.age).map(stepText),
  }));
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** A second chain when the protocol runs on more than one, else null. */
function secondChainOf(p: SnapshotProtocol): string | null {
  return p.chains.length > 1 ? p.chains[1]! : null;
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** The category's main action, in the words a farmer can follow. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral'))
    return `Supply $${capital} of USDC to ${name} on ${chain} and borrow a small amount against it, then repay.`;
  if (c.includes('dex') || c.includes('leveraged farm'))
    return `Provide $${capital} of liquidity to ${name}'s main pool on ${chain} and swap through it once.`;
  if (c.includes('yield') || c.includes('yield aggregator'))
    return `Deposit $${capital} of USDC into ${name}'s highest-TVL vault on ${chain} and keep the shares.`;
  if (c.includes('bridge') || c.includes('canonical bridge'))
    return `Bridge $${capital} of USDC into ${chain} through ${name} and use the bridged funds in its app.`;
  if (c.includes('staking') || c.includes('restak') || c.includes('staking pool'))
    return `Stake $${capital} of the chain's staking asset through ${name} and keep the receipt token.`;
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('basis trading'))
    return `Deposit $${capital} of USDC as margin on ${name} and open one small hedged position.`;
  if (c.includes('prediction')) return `Fund $${capital} and place one market position on ${name}.`;
  if (c.includes('curator') || c.includes('allocator'))
    return `Deposit $${capital} into a ${name} vault on ${chain} and keep the vault shares.`;
  if (c.includes('stable')) return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain}.`;
  if (c.includes('rwa')) return `Mint $${capital} of the protocol's yield-bearing asset on ${chain} and hold it.`;
  if (c.includes('insurance')) return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy active.`;
  if (c.includes('liquid staking')) return `Stake $${capital} through ${name} on ${chain} and hold the liquid staking receipt.`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} and use its main feature once.`;
}

/** The category's second, different action: a farm counts repeated, varied use, not one deposit. */
function secondActionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral'))
    return `Supply a second, smaller deposit to ${name} on ${chain} so the wallet shows two separate positions.`;
  if (c.includes('dex') || c.includes('leveraged farm'))
    return `Swap $${Math.max(10, Math.round(capital / 5))} through ${name} on ${chain} in a separate transaction.`;
  if (c.includes('bridge') || c.includes('canonical bridge'))
    return `Bridge a second, smaller amount back through ${name} so the wallet has activity in both directions.`;
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('basis trading'))
    return `Close the first position on ${name} and open a second one at a different size.`;
  return `Use a second feature of ${name} on ${chain}, such as its vote, referral or rewards page, once.`;
}

/**
 * A farm plan: seven steps, each an action with a cost and a time. The plan is derived
 * from the protocol's own record (category, chains, TVL, age), never from a hand-written list of
 * names. Two different on-chain actions, a weekly cadence and a hold window are what most
 * airdrop snapshots reward; the plan says so, and says what each step costs.
 *
 * The board's head carries verified plans instead: FARM_OVERRIDES names the protocol's own
 * vaults, pages and mechanics, each checked against its own docs in December 2026. The value
 * model never special-cases a name; a farm plan may, because a plan that names the wrong vault
 * is worse than no plan. The dashboard carries the same table in app.js, so the page and
 * board.json agree step for step.
 */
interface VerifiedPlan {
  /** The three middle steps: the wallet step comes first, the hold/points/claim/log tail after. */
  steps: (capital: number) => FarmStep[];
  /** A hold window this protocol's own rewards need, when it differs from the age-based one. */
  holdDays?: number;
}

const FARM_OVERRIDES: Record<string, VerifiedPlan> = {
  'steakhouse-financial': {
    steps: (capital) => [
      { text: `Deposit $${capital} of USDC into Steakhouse Prime USDC on Base in the Morpho app and keep the vault shares.`, cost: `$${capital} of capital and about $1 of Base gas`, time: '15 minutes to set up' },
      { text: `Deposit a second tranche into Steakhouse High Yield USDC on Base, a different Steakhouse vault with wider collateral.`, cost: `$${Math.round(capital / 2)} of capital and about $1 of Base gas`, time: '10 minutes' },
      { text: `Repeat the position in Steakhouse Prime Instant USDC on Ethereum, so the wallet holds Steakhouse vaults on two chains.`, cost: `$${Math.round(capital / 2)} of capital and about $8 of gas`, time: '15 minutes' },
    ],
  },
  gauntlet: {
    steps: (capital) => [
      { text: `Deposit $${capital} of USDC into Gauntlet USDC Prime on Base in the Morpho app and keep the vault shares.`, cost: `$${capital} of capital and about $1 of Base gas`, time: '15 minutes to set up' },
      { text: `Deposit a second tranche into Gauntlet USDT Prime on Base, so the wallet holds a second Gauntlet vault in another asset.`, cost: `$${Math.round(capital / 2)} of capital and about $1 of Base gas`, time: '10 minutes' },
      { text: `Repeat the main position in Gauntlet USDC Prime on Ethereum, so the wallet holds Gauntlet vaults on two chains.`, cost: `$${Math.round(capital / 2)} of capital and about $8 of gas`, time: '15 minutes' },
    ],
  },
  veda: {
    steps: (capital) => [
      { text: `Deposit $${capital} of USDC into Kraken Earn's stablecoin vault, which runs on Veda BoringVaults, and keep the receipt token.`, cost: `$${capital} of capital and about $8 of gas`, time: '15 minutes to set up' },
      { text: `Deposit a second tranche into a different Veda-powered vault through the same partner app, such as a BTC vault.`, cost: `$${Math.round(capital / 2)} of capital and about $8 of gas`, time: '10 minutes' },
      { text: `Do not deposit again just before you want out: each deposit re-locks the whole Veda position for a short vault-configured period.`, cost: 'nothing but the wait', time: '5 minutes to check' },
    ],
  },
  usdd: {
    steps: (capital) => [
      { text: `Swap $${capital} of USDT for USDD 1:1 through the Peg Stability Module on Tron, keeping TRX in the wallet for Tron energy fees.`, cost: `$${capital} of capital and a little TRX for energy`, time: '15 minutes to set up' },
      { text: `Supply the USDD to JustLend DAO on Tron so it earns the supply rate.`, cost: `the $${capital} stays supplied`, time: '10 minutes' },
      { text: `Stake a second tranche of USDD through JustLend DAO's staking, checking the live rate before anything locks.`, cost: `$${Math.round(capital / 2)} of capital and a little TRX for energy`, time: '10 minutes' },
    ],
  },
  upshift: {
    steps: (capital) => [
      { text: `Deposit $${capital} of USDC into an Upshift vault on Ethereum at app.upshift.finance and keep the receipt token.`, cost: `$${capital} of capital and about $8 of gas`, time: '15 minutes to set up' },
      { text: `Deposit a second tranche into a different Upshift vault on Ethereum, such as an RWA vault, to show varied use.`, cost: `$${Math.round(capital / 2)} of capital and about $8 of gas`, time: '10 minutes' },
      { text: `Read the vault's withdrawal terms before depositing: some Upshift vaults settle redemptions days after you ask.`, cost: 'nothing but the read', time: '5 minutes' },
    ],
  },
  'bittensor-dtao': {
    steps: (capital) => [
      { text: `Buy TAO on an exchange and withdraw it to a Talisman or SubWallet wallet on the Bittensor network.`, cost: `$${capital} of capital and the exchange withdrawal fee`, time: '20 minutes to set up' },
      { text: `Stake the TAO into a subnet through the wallet's dTAO staking flow; the TAO buys that subnet's alpha token in its on-chain pool.`, cost: `the $${capital} stays staked, plus about 0.05% in pool fees`, time: '10 minutes' },
      { text: `Stake a second, smaller amount into the root network (subnet 0) to keep part of the position in plain TAO.`, cost: `$${Math.round(capital / 2)} of capital and a little TAO for fees`, time: '10 minutes' },
    ],
  },
  'nonce-capital': {
    steps: (capital) => [
      { text: `Deposit $${capital} of USDC into a Nonce Capital Morpho vault on Ethereum in the Morpho app and keep the vault shares.`, cost: `$${capital} of capital and about $8 of gas`, time: '15 minutes to set up' },
      { text: `Deposit a second tranche into Midas liquidRESERVE on Optimism, a vault Nonce Capital curates, to hold a second chain.`, cost: `$${Math.round(capital / 2)} of capital and about $1 of gas`, time: '10 minutes' },
      { text: `Check the vault's withdrawable share in the Morpho app before adding more: only idle cash pays out in one transaction.`, cost: 'nothing but the check', time: '5 minutes' },
    ],
  },
  onre: {
    holdDays: 60,
    steps: (capital) => [
      { text: `Complete OnRe's KYC, then deposit $${capital} of USDC in the OnRe app on Solana to mint ONyc.`, cost: `$${capital} of capital and about 0.05 SOL for fees`, time: '20 minutes to set up' },
      { text: `Lend the ONyc on Kamino to earn the lending rate and a points multiplier on top of the reinsurance yield.`, cost: `the $${capital} stays lent, plus a little SOL for fees`, time: '10 minutes' },
      { text: `Check the ONyc NAV weekly: it rises as premiums accrue, so the token count stays flat while its value grows.`, cost: 'nothing but the check', time: '5 minutes a week' },
    ],
  },
  opentrade: {
    steps: (capital) => [
      { text: `Complete OpenTrade's KYC, then deposit $${capital} of USDC into the Flexible Term USD Vault (XTBT) on Avalanche.`, cost: `$${capital} of capital and about $1 of gas`, time: '20 minutes to set up' },
      { text: `Time any withdrawal before the 6pm GMT cut-off so it is repaid the same day.`, cost: 'nothing but the timing', time: '5 minutes to check' },
      { text: `Deposit a second tranche into the USDC Money Market Fund Vault (XMMF) on Ethereum for a different underlying.`, cost: `$${Math.round(capital / 2)} of capital and about $8 of gas`, time: '10 minutes' },
    ],
  },
  'plume-vaults': {
    steps: (capital) => [
      { text: `Deposit $${capital} of USDC into a Nest vault on Ethereum, such as nTBILL or nALPHA, and keep the vault token.`, cost: `$${capital} of capital and about $8 of gas`, time: '15 minutes to set up' },
      { text: `Deposit a second tranche into a different Nest vault, such as nOPAL (BlackOpal LiquidStone II), for a different underlying.`, cost: `$${Math.round(capital / 2)} of capital and about $8 of gas`, time: '10 minutes' },
      { text: `Check the redemption window before depositing: most Nest vaults redeem in 1-4 days, but some take up to 90 days.`, cost: 'nothing but the check', time: '5 minutes' },
    ],
  },
  rockawayx: {
    steps: (capital) => [
      { text: `Deposit $${capital} of USDC into RockawayX USDC Prime (rxUSDCp) on Morpho on Ethereum and keep the shares.`, cost: `$${capital} of capital and about $8 of gas`, time: '15 minutes to set up' },
      { text: `Deposit a second tranche into RockawayX USDC Yield (rxUSDCy) on Morpho for RWA-backed collateral exposure.`, cost: `$${Math.round(capital / 2)} of capital and about $8 of gas`, time: '10 minutes' },
      { text: `Deposit a third tranche into the RockawayX RWA USDC vault on Kamino on Solana for reinsurance and payment-credit yield.`, cost: `$${Math.round(capital / 2)} of capital and a little SOL for fees`, time: '15 minutes' },
    ],
  },
  symbiotic: {
    steps: (capital) => [
      { text: `Stake ETH on Lido to get stETH, then wrap it to wstETH: Symbiotic vaults take wstETH, not stETH.`, cost: `$${capital} of capital and about $10 of gas`, time: '15 minutes to set up' },
      { text: `Deposit the wstETH into a Symbiotic vault on Ethereum in the Symbiotic app and keep the position.`, cost: `the $${capital} stays restaked and about $8 of gas`, time: '10 minutes' },
      { text: `Route a second tranche through Mellow to earn both Mellow Points and Symbiotic Points on the same deposit.`, cost: `$${Math.round(capital / 2)} of capital and about $8 of gas`, time: '10 minutes' },
    ],
  },
  hyperithm: {
    steps: (capital) => [
      { text: `Deposit $${capital} of USDC into Hyperithm USDC Apex on Monad in the Morpho app and keep the vault shares.`, cost: `$${capital} of capital and about $1 of gas`, time: '15 minutes to set up' },
      { text: `Deposit a second tranche into the Saturn USDC vault on Monad, also curated by Hyperithm.`, cost: `$${Math.round(capital / 2)} of capital and about $1 of gas`, time: '10 minutes' },
      { text: `Open a second Hyperithm position on Ethereum as well, where it also curates vaults, so the wallet spans two chains.`, cost: `$${Math.round(capital / 2)} of capital and about $8 of gas`, time: '15 minutes' },
    ],
  },
  'k3-capital': {
    steps: (capital) => [
      { text: `Deposit $${capital} of USDC into a K3 Capital Morpho vault on Monad in the Morpho app and keep the vault shares.`, cost: `$${capital} of capital and about $1 of gas`, time: '15 minutes to set up' },
      { text: `Deposit a second tranche into K3's ETH Maxi vault on Ethereum for wstETH and weETH-backed lending.`, cost: `$${Math.round(capital / 2)} of capital and about $8 of gas`, time: '10 minutes' },
      { text: `Check the fee on the vault's Morpho page before depositing: K3 takes about 5-10% of the yield as a performance fee.`, cost: 'nothing but the check', time: '5 minutes' },
    ],
  },
  'hive-protocol': {
    steps: (capital) => [
      { text: `Bridge BTC to B² (BSquared) and stake it in Hive at hive.bsquared.network to earn B2 rewards.`, cost: `$${capital} of capital and the bridge fee`, time: '20 minutes to set up' },
      { text: `Stake B2 tokens as well: Hive also pays rewards for staking B2.`, cost: 'a little B2 and the staking transaction', time: '10 minutes' },
      { text: `Keep a little B2 in the wallet for B² network fees, and note the 1-day lock when you unstake.`, cost: 'nothing but the B2 for fees', time: '5 minutes' },
    ],
  },
};

export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const second = secondChainOf(p);
  const capital = capitalFor(p);
  const over = FARM_OVERRIDES[p.slug];
  const hold = over?.holdDays ?? holdDaysFor(age);
  const steps: FarmStep[] = [
    {
      text: `Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.`,
      cost: 'under $3 of gas for the first transaction',
      time: '5 minutes',
    },
  ];
  if (over !== undefined) {
    steps.push(...over.steps(capital));
  } else {
    steps.push(
      {
        text: actionFor(p, capital, chain),
        cost: `$${capital} of capital and about $${capital >= 150 ? 8 : 4} of gas`,
        time: '15 minutes to set up',
      },
      {
        text: secondActionFor(p, capital, chain),
        cost: `about $${capital >= 150 ? 6 : 3} of gas`,
        time: '10 minutes',
      },
    );
    if (second !== null) {
      steps.push({
        text: `Repeat the main position on ${second} as well, so the wallet is active on two of ${p.name}'s chains.`,
        cost: `$${Math.max(25, Math.round(capital / 2))} of capital and about $4 of gas`,
        time: '15 minutes',
      });
    } else {
      steps.push({
        text: `Make one qualifying action each week, such as a deposit, a borrow, a swap or a vote.`,
        cost: 'about $2 of gas a week',
        time: '10 minutes a week',
      });
    }
  }
  steps.push(
    {
      text: `Hold the position for at least ${hold} days so the activity is counted in more than one snapshot.`,
      cost: `the $${capital} stays in the position`,
      time: `${hold} days`,
    },
    {
      text: `If ${p.name} runs a points or rewards page, check it weekly and finish its free social or referral tasks.`,
      cost: 'no fee for the off-chain tasks',
      time: '10 minutes a week',
    },
    {
      text: `Before you withdraw, open the protocol's own points or rewards page and claim only from the link it publishes.`,
      cost: 'no fee to check, and never pay to claim',
      time: '10 minutes',
    },
    {
      text: `Write the wallet, the dates and every transaction in a farm log so you can repeat the position or unwind it.`,
      cost: 'nothing but the log',
      time: '5 minutes',
    },
  );
  return steps;
}

/** The live-token protocols, by market cap, for the dashboard's Live token view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
      mcap_tvl: p.mcap_usd !== null && p.tvl_usd > 0 ? Math.round((p.mcap_usd / p.tvl_usd) * 100) / 100 : null,
    }));
}

/** A board row's compact form for data.js, with the farm plan generated in the page. */
export function radarRow(row: BoardRow): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    mcap_usd: row.mcap_usd,
    listed_at: row.listed_at,
    age_days: row.age_days,
    implied_value_usd: row.implied_value_usd,
    category_multiple: row.model.category_multiple,
    comparables: row.model.comparables,
    growth_pct: row.model.growth_pct,
    growth_multiplier: row.model.growth_multiplier,
    maturity_multiplier: row.model.maturity_multiplier,
    chain_multiplier: row.model.chain_multiplier,
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const live = liveRows(snapshot);
  const multiples = categoryMultiples(snapshot, model);
  const early = board.filter((r) => !snapshot.watchlist.includes(r.slug)).length;
  const categoryMultiplesObj: Record<string, { multiple: number; comparables: number }> = {};
  for (const [cat, v] of multiples.byCategory) {
    categoryMultiplesObj[cat] = { multiple: round4(v.multiple), comparables: v.comparables };
  }
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    global_multiple: round4(multiples.global),
    category_multiples: categoryMultiplesObj,
    watchlist: snapshot.watchlist,
    rows: board.map(radarRow),
    live,
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, one shared implied value, and farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
