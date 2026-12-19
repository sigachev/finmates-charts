<div align="center">

# Finmates Charts

**Fast, good-looking financial charts for the web: candles, 33 indicators, drawing tools, and DeFi liquidity views.**<br>
Written from scratch in TypeScript. No dependencies. About 50 KB gzipped for everything.

[![MIT license](https://img.shields.io/badge/license-MIT-2688eb.svg)](LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178c6.svg)](https://www.typescriptlang.org/)
[![Dependencies](https://img.shields.io/badge/dependencies-0-089981.svg)](package.json)
[![Built by Finmates](https://img.shields.io/badge/built%20by-Finmates-2688eb.svg)](https://finmates.com)

<picture>
  <source media="(prefers-color-scheme: light)" srcset="docs/images/chart-light.png">
  <img alt="Bitcoin hourly candles with EMA, Bollinger Bands, RSI, a trend line, a Fibonacci retracement and a long position" src="docs/images/chart-dark.png" width="100%">
</picture>

</div>

## Why Finmates Charts

- **A full trading chart in one component.** Toolbar, interval switcher, 10 chart types, indicator search, drawing tools, legend with live values, undo and redo, picture download, full screen.
- **Crypto, stocks and anything with a price.** Exchange time zones for stocks (session VWAP resets on the exchange's day), 24/7 markets for crypto, and any custom series (funding rates, TVL, yields) in its own pane.
- **Made for DeFi.** Liquidity-pool range bands you can drag, liquidity by price, LP event markers, an expected-move cone and option strikes. See [Crypto and DeFi](#crypto-and-defi).
- **Light and dark.** Every color comes from one theme object, so the chart blends into your site.
- **Fast.** Canvas rendering with a separate layer for the crosshair, so moving the mouse never redraws the candles. Only the bars on screen are drawn.
- **Tiny and dependency-free.** Engine about 17 KB gzipped. Use only the parts you need.
- **Saves and restores.** One JSON object holds the symbol, interval, indicators and drawings, ready to store per user.

## Gallery

<table>
<tr>
<td width="50%"><img src="docs/images/liquidity-pool.png" alt="ETH/USDC pool: draggable range band, liquidity by price, add/collect/rebalance markers, expected-move cone and a put strike"><br><b>Liquidity pool view.</b> Drag the range edges, see liquidity by price, your LP history and the expected move.</td>
<td width="50%"><img src="docs/images/indicators.png" alt="Indicator search dialog"><br><b>33 indicators</b>, searchable, each with its own settings and colors.</td>
</tr>
<tr>
<td><img src="docs/images/sparklines-dark.png" alt="Token list with line, area, bar and mini-candle sparklines"><br><b>Sparklines</b> for token lists and cards: line, area, bars, mini candles.</td>
<td align="center"><img src="docs/images/mobile.png" alt="Chart on a phone" width="60%"><br><b>Works on phones</b>: pinch to zoom, drag to scroll.</td>
</tr>
</table>

## Packages

| Package | What it does |
|---|---|
| `@finmates/charts-core` | The engine: panes, price and time scales, 10 series types, crosshair, zoom and scroll, data loading, sparklines. Works without React. |
| `@finmates/charts-indicators` | 33 indicators and a manager that keeps them up to date as new bars arrive. |
| `@finmates/charts-drawings` | 20 drawing tools with select, move, edit, magnet, undo and redo. |
| `@finmates/charts-crypto` | DeFi views: LP range band, liquidity and volume profiles, event markers, expected-move cone, option strikes, pool tick math. |
| `@finmates/charts-react` | `<FinmatesChart>` (the complete chart with toolbars) and `<Sparkline>`. |

## Quick start

> The packages aren't on npm yet; the first release is coming soon. Until then, clone this repo and run `npm install && npm run build`, or try the demo with `npm run dev`.

```bash
npm install @finmates/charts-react
```

```tsx
import { FinmatesChart } from '@finmates/charts-react';
import { myDatafeed } from './datafeed';

export function TokenChart() {
    return (
        <div style={{ height: 560 }}>
            <FinmatesChart
                datafeed={myDatafeed}
                symbol="BTC"
                interval="60"
                theme="dark"
                defaultIndicators={[{ type: 'ema', inputs: { length: 21 } }, { type: 'rsi' }]}
                onStateChange={(state) => localStorage.setItem('chart', JSON.stringify(state))}
            />
        </div>
    );
}
```

### Connect your data

Charts get bars from a **datafeed**: an object with a few async methods. Paging back through history, live bars and building 4h or weekly bars from smaller ones are handled for you.

```ts
import type { Datafeed } from '@finmates/charts-core';

export const myDatafeed: Datafeed = {
    async resolveSymbol(symbol) {
        return { symbol, name: 'Bitcoin', type: 'crypto', resolutions: ['1', '60', '1D'], precision: 2 };
    },
    async getBars(symbol, resolution, to, countBack) {
        const rows = await fetch(`/api/candles/${symbol}?interval=${resolution}&to=${to}&limit=${countBack}`).then((r) => r.json());
        // time in seconds, oldest first
        return { bars: rows, noMore: rows.length < countBack };
    },
    subscribeBars(symbol, resolution, onBar) {
        const ws = new WebSocket(`wss://example.com/stream/${symbol}`);
        ws.onmessage = (e) => onBar(JSON.parse(e.data));
        return () => ws.close();
    },
    async searchSymbols(query) {
        return fetch(`/api/search?q=${query}`).then((r) => r.json());
    },
};
```

For stocks, give the symbol its exchange time zone and pick `timeZone="exchange"`, so the time axis and session VWAP follow the exchange's day:

```ts
return { symbol: 'AAPL', name: 'Apple', type: 'stock', exchange: 'NASDAQ', timezone: 'America/New_York', session: '0930-1600', resolutions: ['1', '5', '1D'] };
```

### Match your site's look

```tsx
<FinmatesChart
    theme={isDark ? 'dark' : 'light'}
    themeOverrides={{ background: '#101214', up: '#16c784', down: '#ea3943', fontFamily: 'Inter, sans-serif' }}
    onThemeToggle={() => setDark(!isDark)}
    {...rest}
/>
```

The toolbars, menus and dialogs take their colors from the same theme.

### Sparklines for lists

```tsx
import { Sparkline } from '@finmates/charts-react';

<Sparkline data={closes} type="area" width={120} height={36} theme="dark" lastDot label="BTC, last 7 days" />
<Sparkline data={dailyBars} type="candles" />
```

Types: `line`, `area`, `bars` and `candles`. Each one is a single canvas with no listeners, so a page of 100 tokens stays light. Without React, call `drawSparkline(canvas, data, options)` from `@finmates/charts-core`.

### Without React

```ts
import { createChart, DataController } from '@finmates/charts-core';
import { IndicatorManager } from '@finmates/charts-indicators';
import { DrawingManager } from '@finmates/charts-drawings';

const chart = createChart(document.getElementById('chart')!, { timeZone: 'UTC' });
const price = chart.mainPane.addSeries('candles');
chart.setMainSeries(price);

new DataController(chart, price, myDatafeed).load('ETH', '60');

const indicators = new IndicatorManager(chart, price);
indicators.add('bb');
indicators.add('macd');

const drawings = new DrawingManager(chart);
drawings.setTool('fibRetracement'); // the next clicks place it
```

## What's inside

**Chart types:** candles, hollow candles, Heikin-Ashi, OHLC bars, line, step line, area, baseline, columns and dots.

**Scales:** regular, logarithmic and percent. Each pane has its own price scale, and volume can share the price pane on its own scale.

**Indicators (33):**

| | |
|---|---|
| Moving averages | SMA, EMA, WMA, VWMA, Hull |
| Trend | Ichimoku Cloud, SuperTrend, Parabolic SAR, Directional Movement (ADX), Aroon, Envelope, Linear Regression |
| Momentum | RSI, MACD, Stochastic, Stochastic RSI, CCI, Williams %R, Rate of Change, Momentum, Awesome Oscillator, TRIX |
| Volatility | Bollinger Bands, Keltner Channels, Donchian Channels, ATR, Standard Deviation, Historical Volatility |
| Volume | VWAP (per session, in the exchange's time zone), Volume, Money Flow Index, On Balance Volume, Chaikin Money Flow |

Indicator values are checked in tests against pandas reference results and a published RSI worked example.

**Drawing tools (20):** trend line, ray, extended line, arrow, horizontal line and ray, vertical line, parallel channel, rectangle, ellipse, brush, text, callout, Fibonacci retracement, price range, date range, date and price range, and long and short positions with risk/reward.

Drawings are stored as time and price, so they stay in place when you zoom, scroll or change the interval. They support a magnet to the candle's open, high, low or close (hold Ctrl to toggle it), locking, hiding, cloning, Delete to remove, and undo and redo with Ctrl+Z and Ctrl+Y.

**Interaction:** drag to scroll with momentum, wheel or pinch to zoom, drag the price axis to stretch prices and the time axis to stretch time, double-click an axis to reset it, drag pane borders to resize, and use the keyboard to move around. Older history loads as you scroll back.

## Crypto and DeFi

`@finmates/charts-crypto` adds layers you won't find in general chart libraries:

```ts
import { RangeBand, PriceProfile, EventMarks, ExpectedMoveCone, StrikeLines, snapPrice } from '@finmates/charts-crypto';

// A liquidity position's range. In 'plan' mode the edges can be dragged; snap them to the pool's ticks.
new RangeBand(chart, {
    lower: 2180, upper: 2460, mode: 'plan', label: 'Your range',
    onChange: (lo, hi) => ({ lower: snapPrice(lo, 10, 18, 6).price, upper: snapPrice(hi, 10, 18, 6).price }),
});

// Liquidity by price for a pool, or volume by price for any market (stocks too).
new PriceProfile(chart, liquidityBuckets);

// Your history on the chart: adds, removals, fee collections, rebalances, trades, alerts, news.
new EventMarks(chart, [{ time, kind: 'collect', text: 'Collected $41.20 in fees' }]);

// Where the price could be in 30 bars at 1σ and 2σ for a given volatility, and option strikes.
new ExpectedMoveCone(chart, { volatility: 0.6, bars: 30 });
new StrikeLines(chart, [{ price: 2000, kind: 'put', label: 'Hedge: put' }]);
```

It also includes pool math: `tickToPrice`, `priceToTick`, `snapPrice`, `invertBars` (flip ETH/USDC to USDC/ETH), `impermanentLoss` and `rangePositionValue`.

## Save and restore

```tsx
<FinmatesChart initialState={savedState} onStateChange={save} {...rest} />
```

`ChartState` is plain JSON: `{ symbol, interval, chartType, scaleMode, timeZone, indicators, drawings }`. Store it in localStorage or on your server, per user and per symbol.

## Run the demo

```bash
git clone https://github.com/sigachev/finmates-charts.git
cd finmates-charts
npm install
npm run dev        # http://127.0.0.1:5173, add ?demo=lp for the liquidity pool view
npm test           # engine, indicators, drawings, DeFi math
npm run build
```

## Browser support

Current Chrome, Edge, Firefox and Safari, on desktop and mobile. Uses Canvas 2D, `ResizeObserver` and pointer events.

## Roadmap

- Publish to npm
- More indicators and drawing tools (pitchfork, Gann, Elliott waves, regression channel)
- Comparing symbols on one chart, and bars by volume, range or Renko
- Price alerts drawn on the chart
- Replay mode for practicing on past data

Have an idea? [Open an issue](https://github.com/sigachev/finmates-charts/issues).

## Contributing

Pull requests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md). If Finmates Charts helps you, a ⭐ helps others find it.

## License

[MIT](LICENSE) © Finmates. Written from scratch; no code from other chart libraries.
