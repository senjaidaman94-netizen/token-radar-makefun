// Token Radar — the valuation model (radar-2, comps-calibrated).
//
// The board ranks every protocol in the sealed snapshot that records no token
// and is not a wrapped, staked or bridged product of one that already trades:
// the snapshot's watchlist plus every other protocol that passes the same
// rule below the watchlist floor. A protocol is pre-token when its record
// carries no market cap, no CoinGecko id and no symbol; "records no token"
// is what the snapshot says, never a claim that no token exists.
//
// Implied value is the entry's own claim, computed only from the snapshot's
// own figures — TVL, seven-day growth, age, chains, category — never from a
// hand-written list of names. The same function scores every row:
//
//   peer     = shrunk category multiple: the median market-cap / TVL of the
//              live-token protocols in the row's own category, pulled toward
//              the global median when the category has few live peers,
//              then clamped to [0.05, 1.20]
//   growth   = 1 + clamp(change_7d, -60, 120) / 100 * 0.5
//   maturity = 0.70 + min(age_days, 1460) / 1460 * 0.50   (unknown age: 365)
//   chains   = 1 + 0.04 * min(chains - 1, 5)
//   implied  = round(tvl_usd * peer * growth * maturity * chains), at least $1
//
// The peer multiple is the comps idea: a token launch is worth roughly what
// the market already pays, per dollar of TVL, for live tokens in the same
// line of business. A category with one or two live peers cannot set its own
// multiple, so the shrinkage pulls it most of the way to the global median;
// the clamp stops a thin-category outlier (one tiny-TVL protocol with a huge
// market cap) from pricing a whole category. Every row carries its four
// multipliers in board.json, so the dashboard can show the arithmetic.

/** One protocol entry: exactly the ten fields the sealed input carries. */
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

/** The model's constants, as the dashboard states them. */
export interface ModelConstants {
  peer_floor: number;
  peer_cap: number;
  peer_shrink: number;
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
  chain_step: number;
  chain_max_extra: number;
}

export const MODEL: ModelConstants = {
  peer_floor: 0.05,
  peer_cap: 1.2,
  peer_shrink: 4,
  growth_weight: 0.5,
  growth_floor: -60,
  growth_cap: 120,
  maturity_floor: 0.7,
  maturity_range: 0.5,
  maturity_days: 1460,
  unknown_age_days: 365,
  chain_step: 0.04,
  chain_max_extra: 5,
};

/** The model's version label: the dashboard names it. */
export const MODEL_VERSION = 'radar-2-comps';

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
  watchlist: boolean;
  age_days: number | null;
  implied_value_usd: number;
  model: {
    peer_multiple: number;
    peer_live_count: number;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    chain_multiplier: number;
    age_days: number | null;
  };
  farm_steps: string[];
}

/** The dashboard's compact view of one row, farm plan included. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  watchlist: boolean;
  peer_multiple: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  chain_multiplier: number;
  farm_steps: string[];
}

/** A live-token protocol, shown apart: the market's own value, never a model. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number;
  change_7d: number | null;
}

/** One category's peer table entry, for the dashboard's methodology box. */
export interface PeerRow {
  category: string;
  live_count: number;
  median_multiple: number | null;
  multiple_used: number;
}

/** Everything the dashboard needs: the board, the live set, the peer table. */
export interface RadarData {
  as_of: string;
  source_note: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  watchlist_size: number;
  board_size: number;
  live_size: number;
  rows: RadarRow[];
  live: LiveRow[];
  peers: PeerRow[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;
const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** A finite number, else `fallback`. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Categories that are a wrapped, staked, bridged or exchange product, not a launch of their own. */
const EXCLUDED_CATEGORIES = new Set([
  'Bridge',
  'Canonical Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
  'CEX',
]);

/** Exchange names a protocol name must not begin with. */
const EXCHANGES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** Whether a protocol is one the board may rank: pre-token, and not a wrapped, staked, bridged, versioned or exchange product. */
export function isRankable(p: SnapshotProtocol): boolean {
  if (!isPreToken(p)) return false;
  if (p.category !== null && EXCLUDED_CATEGORIES.has(p.category)) return false;
  if (VERSIONED.test(p.name)) return false;
  const words = ` ${p.name.toLowerCase()} `;
  if (words.includes(' wrapped ') || words.includes(' staked ') || words.includes(' staking ')) return false;
  if (EXCHANGES.some((e) => p.name.startsWith(e))) return false;
  return true;
}

/** The median of a sorted array of numbers. */
function median(sorted: number[]): number {
  const n = sorted.length;
  const mid = Math.floor(n / 2);
  return n % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/**
 * The peer table: for every category, the median market-cap / TVL of its
 * live-token protocols, and the global median across all of them. A category
 * with no live peer has no median of its own and falls back to the global one.
 */
export function peerTable(protocols: SnapshotProtocol[]): { byCategory: Map<string, { n: number; median: number }>; global: number } {
  const byCategory = new Map<string, number[]>();
  const all: number[] = [];
  for (const p of protocols) {
    if (isPreToken(p) || p.mcap_usd === null || p.tvl_usd <= 0) continue;
    const ratio = p.mcap_usd / p.tvl_usd;
    if (!Number.isFinite(ratio) || ratio <= 0) continue;
    all.push(ratio);
    const key = p.category ?? 'Other';
    const list = byCategory.get(key) ?? [];
    list.push(ratio);
    byCategory.set(key, list);
  }
  all.sort((a, b) => a - b);
  const global = all.length > 0 ? median(all) : 0.2;
  const table = new Map<string, { n: number; median: number }>();
  for (const [key, list] of byCategory) {
    list.sort((a, b) => a - b);
    table.set(key, { n: list.length, median: median(list) });
  }
  return { byCategory: table, global };
}

/**
 * The peer multiple for one category: the category median shrunk toward the
 * global median (weight n / (n + shrink) on the category), then clamped.
 * Thin categories barely move the global figure; thick ones speak for
 * themselves. Returns the multiple and how many live peers backed it.
 */
export function peerMultiple(
  category: string | null,
  table: { byCategory: Map<string, { n: number; median: number }>; global: number },
  model: ModelConstants = MODEL,
): { multiple: number; liveCount: number } {
  const entry = category === null ? undefined : table.byCategory.get(category);
  if (entry === undefined) return { multiple: round4(clamp(table.global, model.peer_floor, model.peer_cap)), liveCount: 0 };
  const w = entry.n / (entry.n + model.peer_shrink);
  const blended = w * entry.median + (1 - w) * table.global;
  return { multiple: round4(clamp(blended, model.peer_floor, model.peer_cap)), liveCount: entry.n };
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
}

/** The multipliers and the implied value one protocol gets under `model`. */
export function impliedValue(
  protocol: SnapshotProtocol,
  asOf: string,
  table: { byCategory: Map<string, { n: number; median: number }>; global: number },
  model: ModelConstants = MODEL,
): {
  implied: number;
  peer: number;
  peerLive: number;
  growthPct: number;
  growthMult: number;
  maturityMult: number;
  chainMult: number;
  age: number | null;
} {
  const age = ageDays(asOf, protocol.listed_at);
  const { multiple: peer, liveCount: peerLive } = peerMultiple(protocol.category, table, model);
  const rawGrowth = finite(protocol.change_7d, 0);
  const growthPct = clamp(rawGrowth, model.growth_floor, model.growth_cap);
  const growthMult = 1 + (growthPct / 100) * model.growth_weight;
  const ageForModel = age ?? model.unknown_age_days;
  const maturityMult =
    model.maturity_floor +
    (Math.min(Math.max(ageForModel, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
  const chainMult = 1 + model.chain_step * Math.min(Math.max(protocol.chains.length - 1, 0), model.chain_max_extra);
  const implied = Math.max(
    1,
    Math.round(protocol.tvl_usd * peer * growthMult * maturityMult * chainMult),
  );
  return {
    implied,
    peer,
    peerLive,
    growthPct,
    growthMult: round4(growthMult),
    maturityMult: round4(maturityMult),
    chainMult: round4(chainMult),
    age,
  };
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 1_000_000_000) return 250;
  if (p.tvl_usd >= 100_000_000) return 150;
  if (p.tvl_usd >= 50_000_000) return 100;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 60;
  if (age < 180) return 90;
  if (age < 365) return 60;
  return 45;
}

/** The category's one action, in words a farmer can follow. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') && !c.includes('uncollateralized')) {
    return `Supply $${capital} of USDC to ${name} on ${chain} and leave the deposit working instead of withdrawing it the same day (about $4 in gas, 15 minutes to set up).`;
  }
  if (c.includes('uncollateralized lending')) {
    return `Lend $${capital} of USDC through ${name} on ${chain} in the smallest pool that fits your size, and check the borrower's standing every week (about $5 in gas, 15 minutes to set up).`;
  }
  if (c.includes('dex')) {
    return `Add $${capital} of liquidity to ${name}'s busiest pool on ${chain}, in the pair the pool already prices, and keep the position open (about $6 in gas, 20 minutes to set up).`;
  }
  if (c.includes('yield aggregator') || c.includes('yield')) {
    return `Deposit $${capital} of USDC into ${name}'s highest-TVL vault on ${chain} and hold the vault shares (about $5 in gas, 15 minutes to set up).`;
  }
  if (c.includes('liquidity manager')) {
    return `Deposit $${capital} into a ${name} managed liquidity position on ${chain} and let the manager rebalance it for you (about $5 in gas, 15 minutes to set up).`;
  }
  if (c.includes('leveraged farm')) {
    return `Open a $${capital} ${name} leveraged position on ${chain} at low leverage and check its health factor every week (about $6 in gas, 20 minutes to set up).`;
  }
  if (c.includes('farm')) {
    return `Deposit $${capital} of USDC into ${name}'s farm on ${chain} and keep the position open (about $5 in gas, 15 minutes to set up).`;
  }
  if (c.includes('rwa')) {
    return `Mint or buy $${capital} of ${name}'s yield-bearing asset on ${chain} and hold it in the farming wallet (about $5 in gas, 15 minutes to set up).`;
  }
  if (c.includes('derivative') || c.includes('perpetual') || c.includes('basis trad')) {
    return `Deposit $${capital} of USDC as margin on ${name} on ${chain}, open one small hedged position, and do not over-leverage it (about $6 in gas, 20 minutes to set up).`;
  }
  if (c.includes('prediction')) {
    return `Fund the wallet with $${capital} and take one small position in a ${name} market on ${chain} that settles after at least a week (about $3 in gas, 10 minutes to set up).`;
  }
  if (c.includes('risk curator') || c.includes('capital allocator')) {
    return `Deposit $${capital} of USDC into a ${name} vault on ${chain} and hold the vault shares while the curator reallocates (about $5 in gas, 15 minutes to set up).`;
  }
  if (c.includes('bridge') || c.includes('chain')) {
    return `Bridge $${capital} of USDC to ${chain} through ${name} and put the bridged funds to work in one of the destination apps the same week (about $8 in bridge fees and gas, 20 minutes to set up).`;
  }
  if (c.includes('restak') || c.includes('staking pool')) {
    return `Stake $${capital} of the chain asset through ${name} on ${chain} and keep the staking receipt in the farming wallet (about $4 in gas, 15 minutes to set up).`;
  }
  if (c.includes('cdp') || c.includes('collateral')) {
    return `Lock $${capital} of collateral in ${name} on ${chain} and mint a modest amount of its stable asset, keeping the collateral ratio well above liquidation (about $6 in gas, 20 minutes to set up).`;
  }
  if (c.includes('stablecoin') || c.includes('dual-token')) {
    return `Mint $${capital} of the stable asset through ${name} on ${chain} and hold it in the farming wallet (about $5 in gas, 15 minutes to set up).`;
  }
  if (c.includes('insurance')) {
    return `Buy $${capital} of cover from ${name} on ${chain} for a protocol you already use and keep the policy active (about $5 in gas, 15 minutes to set up).`;
  }
  if (c.includes('payment') || c.includes('card')) {
    return `Route $${capital} of real spending through ${name} on ${chain} over the next month instead of a single test payment (about $3 in fees, 10 minutes to set up).`;
  }
  if (c.includes('index')) {
    return `Buy $${capital} of the ${name} index on ${chain} and hold it in the farming wallet (about $5 in gas, 15 minutes to set up).`;
  }
  if (c.includes('governance')) {
    return `Deposit $${capital} of USDC into ${name} on ${chain} and vote with the position whenever a proposal opens (about $5 in gas, 15 minutes to set up, plus voting time).`;
  }
  if (c.includes('otc')) {
    return `Place one $${capital} OTC order through ${name} on ${chain} at a limit price you would accept, and leave it working (about $5 in gas, 15 minutes to set up).`;
  }
  if (c.includes('btc') || c.includes('anchor')) {
    return `Deposit $${capital} of BTC value through ${name} on ${chain} and hold the receipt token in the farming wallet (about $6 in gas, 15 minutes to set up).`;
  }
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open instead of withdrawing it the same day (about $5 in gas, 15 minutes to set up).`;
}

/**
 * A protocol's farm plan: six steps, each an action with its cost and time
 * baked into the sentence. The plan is derived from the protocol's own
 * record (category, chains, TVL, age), never from a hand-written list of names.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): string[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  return [
    `Open a fresh wallet that will hold only this farm's funds, write its recovery phrase on paper and keep it offline, then fund it with $${capital} plus about $5 for gas on ${chain} (around 5 minutes to set up).`,
    actionFor(p, capital, chain),
    `Return once a week and make one real action — a deposit, a swap, a vote or a claim — so the wallet shows steady use rather than a single burst (about $2 of gas a week, 10 minutes a week).`,
    `Keep the position open for at least ${hold} days, so the activity spans more than one snapshot window (the $${capital} stays in the position, no extra time beyond the weekly check-in).`,
    `Check ${p.name}'s own points or rewards page once a month, and claim only through links published on its own site or app — never pay anyone to claim for you (free to check, 10 minutes).`,
    `Record the wallet address, dates, amounts and transaction hashes in a farm log, and plan the exit before any token launches: unwind in small steps instead of all at once (free, 5 minutes to log).`,
  ];
}

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const table = peerTable(snapshot.protocols);
  const watchlist = new Set(snapshot.watchlist);
  const chosen = snapshot.protocols.filter((p) => isRankable(p));
  const scored = chosen.map((p) => {
    const v = impliedValue(p, snapshot.as_of, table, model);
    return { p, v };
  });
  scored.sort(
    (a, b) => b.v.implied - a.v.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0),
  );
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
    watchlist: watchlist.has(s.p.slug),
    age_days: s.v.age,
    implied_value_usd: s.v.implied,
    model: {
      peer_multiple: s.v.peer,
      peer_live_count: s.v.peerLive,
      growth_pct: s.v.growthPct,
      growth_multiplier: s.v.growthMult,
      maturity_multiplier: s.v.maturityMult,
      chain_multiplier: s.v.chainMult,
      age_days: s.v.age,
    },
    farm_steps: farmSteps(s.p, s.v.age),
  }));
}

/** The live-token protocols, by market cap, for the dashboard's comparison view. */
export function liveRows(snapshot: Snapshot, count = 12): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.mcap_usd !== null && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, count)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd as number,
      change_7d: p.change_7d,
    }));
}

/** One row of the peer table, for the dashboard's methodology box. */
export function peerRows(snapshot: Snapshot, model: ModelConstants = MODEL): PeerRow[] {
  const table = peerTable(snapshot.protocols);
  const rows: PeerRow[] = [];
  for (const [category, entry] of [...table.byCategory.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    const { multiple } = peerMultiple(category, table, model);
    rows.push({ category, live_count: entry.n, median_multiple: round4(entry.median), multiple_used: multiple });
  }
  return rows;
}

/** A board row's compact form for data.js. */
export function radarRow(row: BoardRow): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    listed_at: row.listed_at,
    age_days: row.age_days,
    implied_value_usd: row.implied_value_usd,
    watchlist: row.watchlist,
    peer_multiple: row.model.peer_multiple,
    growth_multiplier: row.model.growth_multiplier,
    maturity_multiplier: row.model.maturity_multiplier,
    chain_multiplier: row.model.chain_multiplier,
    farm_steps: row.farm_steps,
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source_note: `DefiLlama protocols snapshot, fetched ${snapshot.as_of}`,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    live_size: 12,
    rows: board.map(radarRow),
    live: liveRows(snapshot),
    peers: peerRows(snapshot, model),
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
  if (board.length < 100) return `the board holds ${board.length} rows, fewer than the 100 the gate needs`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  const seen = new Set<string>();
  for (const r of board) {
    if (seen.has(r.slug)) return `${r.slug} appears twice`;
    seen.add(r.slug);
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) {
      const t = s.trim();
      if (t.length < 20 || t.length > 600) return `${r.slug} has a farm step of ${t.length} characters`;
    }
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
