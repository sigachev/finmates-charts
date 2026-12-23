<div align="center">

# Finmates Charts

**Fast, good-looking financial charts for the web: candles, 33 indicators, drawing tools, and DeFi liquidity views.**<br>
Written from scratch in TypeScript. No dependencies. About 95 KB gzipped for everything.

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

- **A full trading chart in one component.** 19 chart types including Renko, Kagi and point & figure, 33 indicators (plus your own), 62 drawing tools, trade signals placed by hand, symbol comparison, multi-chart layouts, alerts and order lines, bar replay, saved layouts, right-click menus, undo and redo, picture download, full screen (on iPhone it fills the window).
- **Simple for visitors, complete for traders.** One prop switches between a short toolbar (date ranges, candles or line) and every tool, on the same chart. Any single part, from the theme button to the drawing tools, can be hidden.
- **Crypto, stocks and anything with a price.** Exchange time zones for stocks (session VWAP resets on the exchange's day), 24/7 markets for crypto, and any custom series (funding rates, TVL, yields) in its own pane.
- **Made for DeFi.** Liquidity-pool range bands you can drag, liquidity by price, LP event markers, an expected-move cone and option strikes. See [Crypto and DeFi](#crypto-and-defi).
- **Light and dark.** Every color comes from one theme object, so the chart blends into your site.
- **Fast.** Canvas rendering with a separate layer for the crosshair, so moving the mouse never redraws the candles. Only the bars on screen are drawn, and live ticks recompute only the newest bars. With 100,000 bars and five indicators a tick takes under 10 ms (`npm run e2e` checks it).
- **Small and dependency-free.** Engine about 30 KB gzipped. Use only the parts you need.
- **Saves, restores and shares.** One JSON object holds the symbol, interval, indicators and drawings, ready to store per user. Hand it to someone else with the time that was on screen and they see the same chart, view-only if you want.
- **Ready for AI assistants.** [AGENTS.md](AGENTS.md) is a working map for coding agents, and a one-file [MCP server](packages/mcp) lets them look up indicators, drawing tools, settings and examples.

## Gallery

<table>
<tr>
<td width="50%"><img src="docs/images/liquidity-pool.png" alt="ETH/USDC pool: draggable range band, liquidity by price, add/collect/rebalance markers, expected-move cone and a put strike"><br><b>Liquidity pool view.</b> Drag the range edges, see liquidity by price, your LP history and the expected move.</td>
<td width="50%"><img src="docs/images/indicators.png" alt="Indicator search dialog"><br><b>33 indicators</b>, searchable, each with its own settings and colors.</td>
</tr>
<tr>
<td><img src="docs/images/multi-chart.png" alt="Four charts in a grid with a synced crosshair"><br><b>Multi-chart layouts</b>: 1 to 8 charts with synced symbol, interval, crosshair and dates.</td>
<td><img src="docs/images/compare.png" alt="BTC compared with ETH and SOL on a percent scale"><br><b>Compare symbols</b> on a percent or indexed-to-100 scale.</td>
</tr>
<tr>
<td><img src="docs/images/replay-alerts.png" alt="Bar replay controls, an alert line, a limit order and an open position"><br><b>Bar replay, alerts, orders and positions.</b> Drag lines to move them, × to cancel.</td>
<td><img src="docs/images/chart-types.png" alt="All 19 chart types"><br><b>19 chart types</b>, from candles to Renko, Kagi and point &amp; figure.</td>
</tr>
<tr>
<td><img src="docs/images/signal.png" alt="A trade signal being placed by hand: entry, target and stop lines with a small form"><br><b>Signals placed by hand.</b> Long or short, drag entry, target and stop, see the risk/reward, publish.</td>
<td><img src="docs/images/tools.png" alt="Regression channel, XABCD pattern, anchored VWAP, volume profile, forecast and a note on one chart"><br><b>62 drawing tools</b>: channels, pitchforks, Fibonacci, Gann, patterns, anchored VWAP, volume profile and more.</td>
</tr>
<tr>
<td><img src="docs/images/sparklines-dark.png" alt="Token list with line, area, bar and mini-candle sparklines"><br><b>Sparklines</b> for token lists and cards: line, area, bars, mini candles.</td>
<td align="center"><img src="docs/images/mobile.png" alt="Chart on a phone" width="60%"><br><b>Works on phones</b>: pinch to zoom, drag to scroll.</td>
</tr>
</table>

## Packages

| Package | What it does |
|---|---|
| `@finmates/charts-core` | The engine: panes, price and time scales, 19 chart types, crosshair, zoom and scroll, data loading, alert and order lines, trade signals, marks, bar replay, sparklines. Works without React. |
| `@finmates/charts-indicators` | 33 indicators, your own through `registerIndicator`, and a manager that keeps them up to date as new bars arrive. |
| `@finmates/charts-drawings` | 62 drawing tools with select, move, edit, magnet, settings, undo and redo. |
| `@finmates/charts-crypto` | DeFi views: LP range band, liquidity and volume profiles, event markers, expected-move cone, option strikes, pool tick math. |
| `@finmates/charts-react` | `<FinmatesChart>` (the complete chart with toolbars), `<FinmatesMultiChart>`, `<TimeChart>` (plain lines, areas and bars over time), `<Sparkline>`, the simple and advanced views, saved layouts. |
| `@finmates/charts-mcp` | A small MCP server that tells AI coding agents what the library has: indicators, drawing tools, chart types, settings, guide and examples. |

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
                interval="1h"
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
    async lookupSymbol(symbol) {
        return { symbol, name: 'Bitcoin', type: 'crypto', resolutions: ['1m', '1h', '1d'], precision: 2 };
    },
    async loadBars(symbol, resolution, to, limit) {
        const rows = await fetch(`/api/candles/${symbol}?interval=${resolution}&to=${to}&limit=${limit}`).then((r) => r.json());
        // time in seconds, oldest first
        return { bars: rows, noMore: rows.length < limit };
    },
    watchBars(symbol, resolution, onBar) {
        const ws = new WebSocket(`wss://example.com/stream/${symbol}`);
        ws.onmessage = (e) => onBar(JSON.parse(e.data));
        return () => ws.close();
    },
    async findSymbols(query) {
        return fetch(`/api/search?q=${query}`).then((r) => r.json());
    },
};
```

Resolutions are written as a number and a unit: `1m`, `5m`, `1h`, `4h`, `1d`, `1w`, `1mo`. List the ones your server has in `resolutions`; the others are built from them.

For stocks, give the symbol its exchange time zone and pick `timeZone="exchange"`, so the time axis and session VWAP follow the exchange's day:

```ts
return { symbol: 'AAPL', name: 'Apple', type: 'stock', exchange: 'NASDAQ', timezone: 'America/New_York', session: '0930-1600', resolutions: ['1m', '5m', '1d'] };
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

### A simple view for visitors

<p align="center"><img src="docs/images/simple-view.png" alt="The simple view: five date ranges, candles or line, alert, signal and share buttons, and a line that is green above the period's start and red below" width="900"></p>

Not every visitor wants sixty drawing tools. `mode="simple"` shows a short toolbar in grouped pill buttons: a line or candles, the buttons you wired up (signal, alert, share), five date ranges and a log switch. The chart itself is quieter too: only the price grid lines, one calm colour for volume under a line, and a dotted line with a label where the period started. `mode="advanced"` shows everything. It is the same chart behind both, so switching reloads nothing and what was drawn stays on screen.

```tsx
const [mode, setMode] = useState<'simple' | 'advanced'>('simple');

<FinmatesChart
    datafeed={datafeed}
    symbol="BTC"
    mode={mode}
    onModeChange={setMode}            // shows the Advanced / Simple button
    defaultRange="1M"                 // a fresh chart opens on the last month
    features={{ wheel: mode === 'advanced' }}   // in the simple view the mouse wheel scrolls the page
    // on a phone, a chart inside a page reads better fixed: features={{ panZoom: false }}
/>
```

In the simple view the line is green where the price is above the first price on screen and red where it is below, so the colour answers "up or down since the period started" at a glance.

### Full screen, and your own button on the toolbar

The chart has a full screen button (on iPhone, where page elements can't go full screen, it fills the window instead). Anything else is up to your app: `toolbarEnd` puts your own buttons next to it, in both views. A larger chart in your app's own pop-up is a wrapper that changes size around the same chart, so nothing reloads and a half-drawn line survives:

```tsx
import { FinmatesChart, ToolbarButton } from '@finmates/charts-react';

<div className={large ? 'my-popup' : 'my-card'}>
    <FinmatesChart
        datafeed={datafeed}
        symbol="BTC"
        toolbarEnd={
            <ToolbarButton title={large ? 'Close' : 'Open large'} onClick={() => setLarge(!large)}>
                <MyIcon />
            </ToolbarButton>
        }
    />
</div>
```

### Show someone the same chart

`onShare` adds a share button and gives you a picture, the chart's state and the stretch of time on screen. Save the last two and hand them back to open the chart exactly as its author left it, with today's prices under their drawings and notes:

```tsx
<FinmatesChart datafeed={datafeed} symbol="BTC" onShare={({ picture, state, view }) => save({ picture, state, view })} />

// later, for the reader
<FinmatesChart
    datafeed={datafeed}
    symbol={saved.state.symbol}
    initialState={saved.state}
    initialView={saved.view}          // { from, to } in Unix seconds; older history is loaded when needed
    mode="simple"
    features={{ drawingTools: false, indicators: false, viewSwitch: false, contextMenu: false }}
/>
```

With `drawingTools` off, the drawings on the chart can't be selected, moved or deleted; with `indicators` off, the legend shows values without buttons. The reader can still scroll, zoom and change the range.

### Show only what you need

Every part of the chart can be turned off on its own, in both views. Everything is shown unless you say otherwise:

```tsx
<FinmatesChart
    datafeed={datafeed}
    symbol="BTC"
    features={{ themeSwitch: false, replay: false, indicatorSets: false, symbolSearch: false }}
/>
```

| Part | What it covers |
|---|---|
| `symbolSearch` `intervals` `chartTypes` `compare` | The symbol button, bar lengths, chart type menu, comparing symbols |
| `indicators` `indicatorSets` | The Indicators button and dialog; named sets of indicators |
| `drawingTools` `undoRedo` `objects` | The drawing toolbar and its shortcuts; undo and redo; the list of objects |
| `goToDate` `replay` `layouts` | Calendar, bar replay, saved layouts |
| `signals` `alerts` `share` | Their toolbar buttons, right-click items and shortcuts |
| `themeSwitch` `settings` `picture` | Light / dark button, the gear menu, download a picture |
| `viewSwitch` `fullScreen` | The Simple / Advanced button; the full screen button |
| `dateRanges` `scaleSwitches` | The 1D 1M 1Y… buttons; the %, log and auto buttons |
| `legend` `contextMenu` | The rows at the top left of the chart; the right-click menu |
| `wheel` | Zooming and moving with the mouse wheel. Off: the wheel scrolls the page (dragging, the date ranges and pinch still work) |
| `panZoom` | Moving and zooming by hand at all: drag, pinch, wheel, stretching the axes, keys. Off: a fixed chart. The date ranges still change what it shows, a finger scrolls the page past it, and touching or hovering still shows the values |

`CHART_FEATURES` is the same list as data (id, label, what it covers), for a settings screen of your own. Turning a part off also turns off its keyboard shortcut and its right-click items. Parts that need a callback (`onCreateAlert`, `onCreateSignal`, `onShare`, `onThemeToggle`, `onModeChange`, `layoutStore`) only appear once you give it.

### The props in one place

| Prop | What it does |
|---|---|
| `datafeed`, `symbol`, `interval`, `intervals` | Where bars come from, what to show, and the bar lengths on the toolbar |
| `theme`, `themeOverrides`, `onThemeToggle` | Light or dark, your own colours and font, a theme button |
| `chartType`, `volume`, `timeZone`, `defaultIndicators` | How a fresh chart starts |
| `initialState`, `onStateChange` | Restore and save everything the user set up |
| `initialView`, `defaultRange` | Open on a stretch of time, or on a range such as `1M` |
| `mode`, `onModeChange` | Simple or advanced view, and the button that switches |
| `toolbarEnd` | Your own buttons at the right end of the toolbar |
| `features` | Hide single parts |
| `priceLines`, `onPriceLineMove`, `onPriceLineCancel`, `onPriceLineClick`, `onCreateAlert` | Alerts, orders and positions as lines |
| `signals`, `onCreateSignal`, `onSignalChange`, `onSignalCancel`, `onSignalClick`, `signalEntry`, `signalExtras`, `signalActionLabel` | Trade signals |
| `onShare` | A share button: picture, state and the time on screen |
| `layoutStore`, `indicatorSetStore` | Where saved layouts and indicator sets are kept |
| `onMount` | The chart exists: attach your own layers |
| `toolbar`, `drawingToolbar`, `rangeBar`, `height`, `className`, `style` | Layout |

The ref gives `chart`, `indicators`, `drawings`, `getState()`, `setState(state)`, `getView()`, `goTo(time)` and `screenshot()`.

### Plain time charts

For a value over time without toolbars (portfolio value, profit per month, pool history, a price inside an article):

```tsx
import { TimeChart } from '@finmates/charts-react';

<TimeChart
    height={260}
    theme="dark"
    themeOverrides={{ background: 'transparent' }}
    format={(v) => `$${Math.round(v).toLocaleString('en-US')}`}
    series={[
        { id: 'value', type: 'area', data: value },                       // [{ time, value }], oldest first
        { id: 'invested', type: 'stepLine', lineStyle: 'dashed', color: '#8b8f98', lineWidth: 1, data: invested },
    ]}
    marks={[{ time: depositDay, kind: 'buy', shape: 'up', caption: '+$1,500' }]}
    lines={[{ id: 'goal', kind: 'custom', price: 30000, title: 'Goal' }]}
    onHover={(h) => setShown(h ? h.values.value : null)}                  // null when the pointer leaves
/>
```

Marks put an event on the line: a deposit, a withdrawal, a trade, a news item. Each has a `time`, a `kind` (`buy`, `sell`, `news`, `alert`, `info`), a `shape` (`up` or `down` arrow, or a lettered `dot`), an optional `caption` that is always shown and `text` shown on hover. Several marks on one bar stack, and captions that would overlap are left for the hover.

Series types are the same as the big chart (`line`, `area`, `stepLine`, `histogram`, `baseline`, `candles`...). A `baseline` series is green above its `basePrice` and red below; without one, the base is the first value on screen. Series with different dates line up on one time axis. By default the view is fixed and shows everything, and the page scrolls normally over it (wheel and touch); `interactive` lets the reader drag and pinch.

### Charts by price

Some charts have a price, not a date, along the bottom: liquidity at each price in a pool, trades at each price, an option payoff. Give `xFormat` and put the price in each point's `time` (rising):

```tsx
<TimeChart
    xFormat={(p) => p.toFixed(0)}                                          // labels the x axis and the pointer
    format={(v) => `$${Math.round(v).toLocaleString('en-US')}`}
    series={[{ id: 'liquidity', type: 'histogram', data: buckets }]}       // [{ time: price, value, color? }]
/>
```

### Sparklines for lists

```tsx
import { Sparkline } from '@finmates/charts-react';

<Sparkline data={closes} type="area" width={120} height={36} theme="dark" lastDot label="BTC, last 7 days" />
<Sparkline data={dailyBars} type="candles" />
```

Types: `line`, `area`, `bars` and `candles`. Each one is a single canvas with no listeners, so a page of 100 tokens stays light. Without React, call `drawSparkline(canvas, data, options)` from `@finmates/charts-core`.

### Without React

```ts
import { mountChart, DataController } from '@finmates/charts-core';
import { IndicatorManager } from '@finmates/charts-indicators';
import { DrawingManager } from '@finmates/charts-drawings';

const chart = mountChart(document.getElementById('chart')!, { timeZone: 'UTC' });
const price = chart.mainPane.newSeries('candles');
chart.setMainSeries(price);

new DataController(chart, price, myDatafeed).load('ETH', '1h');

const indicators = new IndicatorManager(chart, price);
indicators.add('bb');
indicators.add('macd');

const drawings = new DrawingManager(chart);
drawings.setTool('fibRetracement'); // the next clicks place it
```

## What's inside

**Chart types (19):** bars, candles, hollow candles, volume candles (width follows volume), Heikin-Ashi, line, line with markers, step line, area, HLC area, baseline, columns, high-low and dots, plus the price-action types that ignore time: Renko, line break, Kagi, point & figure and range bars, each with its own box size, reversal or line count (auto by default from the ATR).

**Scales:** regular, logarithmic, percent and indexed to 100, upside down, or locked to the bar width so slopes keep their angle. Each pane has its own price scale, and volume can share the price pane on its own scale. Buttons under the chart switch percent, log and auto-fit and jump to a date range (1D to 5Y, year to date, all), picking a bar length that fits.

**Panes:** drag the borders to resize, move a pane up or down, fold it to a strip or give it the whole chart.

**On the chart, if you want them:** time left in the current bar, labels at the highest and lowest price on screen, day separators and the symbol as a watermark.

**Compare:** add any symbols from the datafeed on top of the main one. The chart switches to a percent scale, so each line shows its own change from the first visible bar.

**Indicators (33):**

| | |
|---|---|
| Moving averages | SMA, EMA, WMA, VWMA, Hull |
| Trend | Ichimoku Cloud, SuperTrend, Parabolic SAR, Directional Movement (ADX), Aroon, Envelope, Linear Regression |
| Momentum | RSI, MACD, Stochastic, Stochastic RSI, CCI, Williams %R, Rate of Change, Momentum, Awesome Oscillator, TRIX |
| Volatility | Bollinger Bands, Keltner Channels, Donchian Channels, ATR, Standard Deviation, Historical Volatility |
| Volume | VWAP (per session, in the exchange's time zone), Volume, Money Flow Index, On Balance Volume, Chaikin Money Flow |

Indicator values are checked in tests against pandas reference results and a published RSI worked example. Every indicator has a row in the legend with hide, settings and remove buttons, and the Indicators dialog lists what is on the chart.

**Your own indicators:** `registerIndicator({ id, name, inputs, plots, compute })` adds one to the picker; it is saved, restored and updated live like the built-in ones. **Indicator sets** save the indicators on a chart under a name and put them on any other chart in one click.

**Drawing tools (62):**

| | |
|---|---|
| Lines | trend line, ray, extended line, arrow, trend angle, info line, horizontal line and ray, vertical line, cross line |
| Channels | parallel channel, regression trend (fitted to the closes), flat top or bottom, disjoint channel |
| Pitchforks | pitchfork, Schiff, modified Schiff |
| Fibonacci | retracement, extension, fan, time zones, channel, circles, arcs |
| Gann | fan, box |
| Patterns | XABCD and ABCD (with leg ratios), three drives, head and shoulders, triangle, Elliott impulse, correction, triangle and double combination |
| Shapes | rectangle, rotated rectangle, ellipse, circle, triangle, curve, polyline, path with arrow, brush, highlighter, arrow up and down |
| Measure | price range, date range, date and price range, forecast, anchored VWAP, volume profile of a date range |
| Positions | long and short with risk/reward |
| Notes | text, callout, note, price label, signpost, flag, emoji |

Each has settings for colour, line, fill, extending and levels. Drawings are kept per symbol, and the objects list shows everything on the chart with show, hide, lock and delete.

Drawings are stored as time and price, so they stay in place when you zoom, scroll or change the interval. They support a magnet to the candle's open, high, low or close (hold Ctrl to toggle it), locking, hiding, cloning, Delete to remove, and undo and redo with Ctrl+Z and Ctrl+Y.

**Interaction:** drag to scroll with momentum, wheel or pinch to zoom, drag the price axis to stretch prices and the time axis to stretch time, double-click an axis to reset it, drag pane borders to resize, and use the keyboard to move around. Older history loads as you scroll back.

## Alerts, orders and positions

Give the chart labelled lines and handle what users do with them. The chart draws, the app decides.

```tsx
<FinmatesChart
    priceLines={[
        { id: 'a1', kind: 'alert', price: 40500, title: 'Alert', draggable: true, cancellable: true },
        { id: 'o1', kind: 'order', price: 38200, title: 'Limit buy', quantity: '0.25', draggable: true, cancellable: true },
        { id: 'p1', kind: 'position', price: 37900, title: 'Long', quantity: '0.40', text: '+$412.30', pnl: 412.3 },
    ]}
    onPriceLineMove={(line, price) => api.moveOrder(line.id, price)}
    onPriceLineCancel={(line) => api.cancel(line.id)}
    onCreateAlert={(price, symbol) => api.createAlert(symbol, price)}
    {...rest}
/>
```

`onCreateAlert` adds a bell to the toolbar and "Add alert at …" to the right-click menu and to horizontal lines.

## Trade signals placed by hand

A signal is an entry price with an optional target and stop. With `onCreateSignal` the user can place one right on the chart: from the toolbar, the right-click menu, the **+** next to the price axis or Alt+S. They pick long or short, drag the three lines (or type the prices), see the risk/reward, and confirm. Saved signals come back through `signals`: the user's own can be dragged and cancelled, and signals from people they follow can be shown faded with a name.

<p align="center"><img src="docs/images/signal.png" alt="Placing a trade signal on the chart" width="900"></p>

```tsx
<FinmatesChart
    signals={[
        { id: 's1', side: 'long', entry: 39400, target: 41200, stop: 38600, label: 'Your signal', editable: true, cancellable: true },
        { id: 's2', side: 'short', entry: 40900, target: 39900, stop: 41500, label: '@alice', muted: true },
    ]}
    onCreateSignal={(s) => api.createSignal(s)}            // { symbol, side, entry, target, stop }; throw to show an error in the form
    onSignalChange={(signal, next) => api.updateSignal(next)}
    onSignalCancel={(signal) => api.closeSignal(signal.id)}
    signalActionLabel="Publish signal"
    {...rest}
/>
```

Without React, `new SignalLevels(chart, events)` draws the same lines; `draftSignal`, `withLevel`, `flipSignal` and `riskReward` are the pure helpers behind the form.

## Multi-chart layouts

```tsx
import { FinmatesMultiChart } from '@finmates/charts-react';

<FinmatesMultiChart datafeed={myDatafeed} symbols={['BTC', 'ETH', 'SOL', 'AAPL']} layout="4" sync={{ crosshair: true, interval: true }} />
```

Layouts: 1, 2 side by side, 2 stacked, 3 (one large), 4, 6 and 8. Symbol, interval, crosshair and visible dates can follow the active chart.

## Bar replay, layouts, marks and more

- **Bar replay:** pick a bar and the chart hides everything after it, then plays the bars back one by one (0.5 to 10 bars a second) or step by step. Indicators update as bars appear. Live data keeps arriving in the background and is shown again on "Back to live".
- **Saved layouts:** pass a `layoutStore` to get a layouts menu (save, load, overwrite, delete). `localLayoutStore()` keeps them in the browser; implement the four-method `LayoutStore` interface to keep them on your server per user.
- **Marks:** if the datafeed has `loadMarks`, its trades, news and alerts appear on the bars with hover text.
- **Go to date:** jumps to any date and loads older history on the way.
- **Keyboard:** Alt+T trend line, Alt+H horizontal line, Alt+F Fib retracement, Alt+R rectangle and more; the full list is under Settings.
- **Take it with you:** download or copy a picture, download the loaded bars as CSV, and `onShare` hands your app a picture, the chart's state and the time on screen for a share card (see [Show someone the same chart](#show-someone-the-same-chart)).
- **Any bar length:** type 2h, 45m or 3d in the interval menu; the chart builds it from the bars your datafeed has.
- **Right-click menus:** on the chart (add alert, horizontal line, copy price, reset view), on drawings (clone, lock, hide, bring to front, delete) and on indicator panes (settings, hide, remove).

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

`ChartState` is plain JSON: `{ symbol, interval, chartType, brick, scaleMode, timeZone, compare, indicators, drawings, display }`. Store it in localStorage or on your server, per user. Indicators, interval and chart type are one setup for all symbols; drawings are kept per symbol inside it. Older saved versions load through `migrateChartState`.

The state doesn't hold where the user was looking, so a returning user gets the newest bars. When you do want a place in time (a shared chart, a link to a date), pass `initialView={{ from, to }}`; the ref's `getView()` reads the current one.

## Run the demo

```bash
git clone https://github.com/sigachev/finmates-charts.git
cd finmates-charts
npm install
npm run dev        # http://127.0.0.1:5173
npm test           # engine, chart types, indicators (checked against pandas), drawings, DeFi math, MCP server
npm run e2e        # browser tests of the demo, light and dark, desktop and phone width, 100k-bar speed
npm run build
npm run build:mcp  # the MCP server, from the library's own catalogs
npm run check:ts49 # the published types work from a TypeScript 4.9 project
```

Demo pages, combined with `&`: `?fresh` (forget the saved chart), `?theme=light`, `?view=simple` or `?view=advanced` (the app keeps the view), `?own` (a button of the app's own on the toolbar), `?off=themeSwitch,replay` (hide parts), `?signals`, `?demo=lp` (liquidity pool), `?demo=multi` (four charts), `?demo=time` (plain time charts).

## Browser support

Current Chrome, Edge, Firefox and Safari, on desktop and mobile. Uses Canvas 2D, `ResizeObserver` and pointer events.

## Roadmap

- Publish to npm
- A second price axis on the left, and more than one scale per pane
- Session breaks and extended hours for stocks
- Translations
- Indicators in a Web Worker for very long histories

Have an idea? [Open an issue](https://github.com/sigachev/finmates-charts/issues).

## Building with an AI assistant

[AGENTS.md](AGENTS.md) is a working map for coding agents (Claude Code, Cursor, Copilot and others): which package does what, which piece to pick for a job, the exact names of the API, how to add an indicator, a drawing tool or your own layer, the rules of the repo and the mistakes people make. Point your assistant at it before asking it to build on Finmates Charts.

Agents that speak MCP can also ask the library directly. [`packages/mcp`](packages/mcp) is a one-file server with eight read-only tools: list the indicators and get one's inputs, list the drawing tools and chart patterns, the chart types and the parts an app can hide, read the guide by topic, fetch example code, or search all of it.

```bash
claude mcp add finmates-charts -- node /absolute/path/to/finmates-charts/packages/mcp/server.mjs
```

Other clients take the same command in their MCP settings; see the [server's README](packages/mcp/README.md).

## Contributing

Pull requests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md). If Finmates Charts helps you, a ⭐ helps others find it.

## License

[MIT](LICENSE) © Finmates. Written from scratch; no code from other chart libraries.
