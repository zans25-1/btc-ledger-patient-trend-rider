// BTC Ledger bot — "patient trend rider".
//
// Strategy in one paragraph: every 15-minute candle is quoted in BTC, so a
// rising candle means the asset is beating BTC, not just rising in dollars.
// The bot rides only confirmed uptrends: it buys an asset when its fast
// moving average (8 candles, 2 hours) sits clearly above its slow moving
// average (32 candles, 8 hours) and the latest close is above the fast
// average, and it sells when that trend breaks or when the close falls 1.5%
// below the price it bought at. Each buy is pct 20 of total holdings, at
// most one buy per asset per trend, and total exposure is capped at 60% of
// holdings so at least 40% always stays in BTC. After a sell the bot waits
// 8 candles before it may buy the same asset again, so a choppy candle
// sequence cannot whipsaw it into paying the 0.3% fee over and over. It
// never buys in the last 28 candles of a window, because a late buy has no
// time to earn back its fee. Survival first: the score multiplies final BTC
// by (1 - worst drawdown), so a small, disciplined set of trades beats a
// busy one.
//
// The bot keeps its own exact ledger (BigInt, pBTC) mirroring the house
// rules, so it always knows its BTC balance, its positions, and its total
// holdings E before it decides a buy or sell pct. No network, no clock, no
// randomness: the same candle stream always produces the same decisions.
//
// IO: one JSON candle line in on stdin, exactly one decision line out on
// stdout, in lockstep, until stdin ends.

const SCALE = 1000000000000n; // 10^12: pBTC per BTC, and 10^-12 units per asset unit
const START_BTC = 1000000000000n;
const FEE_NUM = 9970n; // 0.3% fee: keep 9970/10000
const FEE_DEN = 10000n;

const FAST_LEN = 8; // candles in the fast average (2h)
const SLOW_LEN = 32; // candles in the slow average (8h)
const TREND_GAP = 1.004; // fast must beat slow by 0.4% to buy
const EXIT_GAP = 1.0; // sell as soon as the fast average drops below slow
const STOP_PCT = 0.985; // sell when close falls 1.5% below entry price
const BUY_PCT = 20; // pct of total holdings per buy (the minimum allowed)
const MAX_BUYS_PER_TREND = 1;
const TOP_UP_GAP = 16; // candles between buys of the same asset
const SELL_COOLDOWN = 8; // candles to wait after a sell before re-buying
const MAX_EXPOSURE = 0.6; // never hold more than 60% of E in assets
const LAST_BUY_CANDLE = 260; // stop opening new trades late in the window

const HOLD = '{"action":"hold"}\n';

type Asset = string;

interface Position {
  qty: bigint; // in 10^-12 units of the asset
  entry: number; // volume-weighted average fill price, BTC per unit (float)
}

interface PendingBuy {
  kind: "buy";
  spend: bigint; // pBTC reserved for the fill
}

interface PendingSell {
  kind: "sell";
  qty: bigint; // 10^-12 units to sell at the next open
}

type Pending = PendingBuy | PendingSell;

// --- exact ledger mirror (house rules, integer pBTC) ---

let btcBalance: bigint = START_BTC;
const positions = new Map<Asset, Position>();
const pending = new Map<Asset, Pending>();
const latestClose = new Map<Asset, bigint>(); // pBTC per unit, last candle seen

function positionValue(asset: Asset): bigint {
  const pos = positions.get(asset);
  const close = latestClose.get(asset);
  if (!pos || !close || pos.qty === 0n) return 0n;
  return (pos.qty * close) / SCALE;
}

function totalHoldings(): bigint {
  let e = btcBalance;
  for (const asset of positions.keys()) e += positionValue(asset);
  return e;
}

function totalExposureRatio(): number {
  const e = totalHoldings();
  if (e === 0n) return 1;
  let held = 0n;
  for (const asset of positions.keys()) held += positionValue(asset);
  return Number(held) / Number(e);
}

// Settle this asset's pending order at this candle's open, exactly as the
// house fills it: a buy spends its reserved pBTC (minus the 0.3% fee) at the
// open; a sell converts its qty at the open (minus the fee) back to BTC.
function settlePending(asset: Asset, open: bigint): void {
  const order = pending.get(asset);
  if (!order) return;
  pending.delete(asset);
  if (order.kind === "buy") {
    const afterFee = (order.spend * FEE_NUM) / FEE_DEN;
    const qty = (afterFee * SCALE) / open;
    if (qty === 0n) return; // rejected at the fill, takes no BTC
    btcBalance -= order.spend;
    const prev = positions.get(asset);
    const fillPrice = Number(open) / 1e12;
    if (prev && prev.qty > 0n) {
      const total = prev.qty + qty;
      const entry =
        (Number(prev.qty) * prev.entry + Number(qty) * fillPrice) / Number(total);
      positions.set(asset, { qty: total, entry });
    } else {
      positions.set(asset, { qty, entry: fillPrice });
    }
  } else {
    const pos = positions.get(asset);
    if (!pos || pos.qty === 0n || order.qty === 0n) return;
    const qty = order.qty > pos.qty ? pos.qty : order.qty;
    const value = (qty * open) / SCALE;
    const proceeds = (value * FEE_NUM) / FEE_DEN;
    btcBalance += proceeds;
    const rest = pos.qty - qty;
    if (rest === 0n) positions.delete(asset);
    else positions.set(asset, { qty: rest, entry: pos.entry });
  }
}

// --- per-asset price history and trend state ---

interface AssetState {
  closes: number[]; // close price in BTC per unit, one per candle
  candles: number; // candles seen for this asset
  buysThisTrend: number;
  lastBuyCandle: number;
  lastSellCandle: number;
  inUptrend: boolean;
}

const states = new Map<Asset, AssetState>();

function stateFor(asset: Asset): AssetState {
  let s = states.get(asset);
  if (!s) {
    s = {
      closes: [],
      candles: 0,
      buysThisTrend: 0,
      lastBuyCandle: -1000,
      lastSellCandle: -1000,
      inUptrend: false,
    };
    states.set(asset, s);
  }
  return s;
}

function mean(xs: number[]): number {
  let sum = 0;
  for (const x of xs) sum += x;
  return sum / xs.length;
}

// Decide one candle: hold, buy pct, or sell pct.
// The candle's close updates the trend; the decision fills at the NEXT
// candle's open, so the bot answers on the trend it can see now.
function decide(asset: Asset, closeStr: string): string {
  const st = stateFor(asset);
  const close = Number(closeStr) / 1e12;
  st.closes.push(close);
  st.candles += 1;

  const pos = positions.get(asset);
  const hasPosition = !!pos && pos.qty > 0n;

  // Warm-up: no signal until the slow average exists.
  if (st.closes.length < SLOW_LEN + 1) return HOLD;

  const fast = mean(st.closes.slice(-FAST_LEN));
  const slow = mean(st.closes.slice(-SLOW_LEN));

  // --- sell first: protect what is held ---
  if (hasPosition && pos) {
    const trendBroken = fast < slow * EXIT_GAP;
    const stoppedOut = close < pos.entry * STOP_PCT;
    if (trendBroken || stoppedOut) {
      // Sell the whole position: pct 100 of total holdings is always at
      // least the position, and the house sells the whole position then.
      const qty = pos.qty;
      pending.set(asset, { kind: "sell", qty });
      st.lastSellCandle = st.candles;
      st.buysThisTrend = 0;
      st.inUptrend = false;
      return '{"action":"sell","pct":100}\n';
    }
  }

  // --- buy: only a confirmed uptrend, only with room to hold it ---
  const uptrend = fast > slow * TREND_GAP && close > fast;
  if (!uptrend) {
    if (fast < slow) st.inUptrend = false;
    return HOLD;
  }
  if (!st.inUptrend) {
    // A fresh trend resets the per-trend buy count.
    st.inUptrend = true;
    st.buysThisTrend = 0;
  }
  if (hasPosition && st.buysThisTrend >= MAX_BUYS_PER_TREND) return HOLD;
  if (st.candles - st.lastBuyCandle < TOP_UP_GAP && st.buysThisTrend > 0) return HOLD;
  if (st.candles - st.lastSellCandle < SELL_COOLDOWN) return HOLD;
  if (st.candles > LAST_BUY_CANDLE) return HOLD;
  if (totalExposureRatio() + 0.2 >= MAX_EXPOSURE && !hasPosition) return HOLD;
  if (totalExposureRatio() >= MAX_EXPOSURE) return HOLD;

  // Size the buy: pct 20 of total holdings E, reserved from the BTC balance.
  const e = totalHoldings();
  const spend = (e * BigInt(BUY_PCT)) / 100n;
  // The house rejects a buy whose spend exceeds the free BTC balance
  // (less other pending buys); never promise what is not there.
  let reserved = 0n;
  for (const o of pending.values()) if (o.kind === "buy") reserved += o.spend;
  if (spend > btcBalance - reserved) return HOLD;

  pending.set(asset, { kind: "buy", spend });
  st.buysThisTrend += 1;
  st.lastBuyCandle = st.candles;
  return `{"action":"buy","pct":${BUY_PCT}}\n`;
}

// --- stdin line loop: one decision per candle line, in lockstep ---

async function* stdinLines(): AsyncGenerator<string> {
  let rest: Buffer = Buffer.alloc(0);
  for await (const chunk of process.stdin as AsyncIterable<Buffer>) {
    rest = rest.length === 0 ? chunk : Buffer.concat([rest, chunk]);
    for (let nl = rest.indexOf(0x0a); nl !== -1; nl = rest.indexOf(0x0a)) {
      yield rest.subarray(0, nl).toString("utf8");
      rest = rest.subarray(nl + 1);
    }
  }
  if (rest.length > 0) yield rest.toString("utf8");
}

for await (const line of stdinLines()) {
  let answer = HOLD;
  try {
    const candle = JSON.parse(line) as {
      asset: string;
      t: number;
      open: string;
      high: string;
      low: string;
      close: string;
      volume: string;
    };
    if (
      typeof candle.asset === "string" &&
      typeof candle.open === "string" &&
      typeof candle.close === "string"
    ) {
      const open = BigInt(candle.open);
      const close = BigInt(candle.close);
      // The pending order for this asset fills at this candle's open
      // before the line is answered, exactly as the house orders it.
      settlePending(candle.asset, open);
      latestClose.set(candle.asset, close);
      answer = decide(candle.asset, candle.close);
    }
  } catch {
    // An unreadable line is answered with a hold, never with a crash.
    answer = HOLD;
  }
  if (!process.stdout.write(answer)) {
    await new Promise<void>((resolve) => process.stdout.once("drain", resolve));
  }
}
