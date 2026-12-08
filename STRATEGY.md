# STRATEGY.md — Patient Trend Rider (BTC Ledger)

## The market

The bot trades ETH, SOL and RAY against BTC on 15-minute candles. Every
candle is quoted in BTC, so a rising candle means the asset is beating BTC.
Score = final BTC × (1 − worst drawdown). The drawdown multiplier punishes
deep dips as hard as it rewards gains, so **survival comes first**: few
trades, sized small, with hard exits.

## How the bot decides

Each candle line carries one asset's 15-minute candle (`open`, `high`,
`low`, `close` in pBTC, `volume` always "0"). The bot keeps the close
history per asset and two moving averages of the close:

- **fast** = mean of the last 8 candles (2 hours)
- **slow** = mean of the last 32 candles (8 hours)

**Buy** (`{"action":"buy","pct":20}`) when all of these hold for that asset's
candle:

- at least 33 candles seen (the slow average exists),
- fast average is more than 0.4% above the slow average **and** the close is
  above the fast average — a confirmed uptrend, not a single green candle,
- no sell of this asset in the last 8 candles (cooldown against whipsaw),
- no buy already made in this trend (one buy per asset per trend),
- before candle 260 of the window (a late buy cannot earn back its fee),
- total exposure across all assets would stay under 60% of total holdings.

**Sell** (`{"action":"sell","pct":100}`, the whole position) when holding
the asset and either:

- the trend breaks: fast average falls below the slow average, or
- the stop trips: the close falls 1.5% below the volume-weighted average
  price the bot bought at.

Otherwise the bot answers **hold**.

## Sizing and risk

- Every buy is `pct` 20 of total holdings E (the minimum trade size), so
  no single candle can commit more than a fifth of the book.
- At most one buy per asset per trend, and total exposure capped at 60%
  of E — at least 40% always stays in BTC, which bounds the worst
  drawdown when all three assets fall together.
- The 0.3% fee is paid on every fill (buy and sell), so a round trip costs
  0.6%; the trend filter (0.4% gap plus close above the fast average) and
  the 8-candle sell cooldown exist to keep the bot from churning on noise.
- Orders fill at the *next* candle's open, so the bot tracks its own
  ledger exactly (BigInt pBTC): BTC balance, positions, pending orders,
  and total holdings E, mirroring the house rules, before it sizes any
  buy or sell.

## What it never does

- No network, no clock, no randomness, no external data: the same candle
  stream always produces the same decisions, so the two grading runs agree.
- No martingale, no all-in, no chasing: a buy needs a confirmed trend and
  room under the exposure cap; a sell is always the whole position, never
  a partial hope.
- No trades in the warm-up (first 32 candles) and none in the last 28
  candles of a window.
