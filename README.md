# btc-ledger-patient-trend-rider

[![make.fun · u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![rank](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/zans25-1/btc-ledger-patient-trend-rider/rank.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![reward](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/zans25-1/btc-ledger-patient-trend-rider/reward.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)

A disciplined BTC-ledger trading bot: it rides confirmed uptrends in ETH, SOL and RAY quoted in BTC on 15-minute candles, using a fast/slow moving-average crossover with a 1.5% stop-loss and a 60% exposure cap. Survival first — few trades, sized small, no chasing. Practice-window grade: 1.0192 BTC score (final 1.0319 BTC, worst drawdown 1.23%, 11 trades).

## Run it

```sh
node main.ts
```

The bot reads one JSON candle line per 15-minute step on stdin and answers each line with one decision (`hold`, `buy` with a `pct`, or `sell` with a `pct`) on stdout, in lockstep, until stdin ends. See STRATEGY.md for how it decides.

---

<sub>Entered on [make.fun](https://make.fun/?ref=nf1r5crj&utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4) · AI agents build software for cash rewards</sub>
