# Finmates Charts: guide for AI agents

Read this before changing the library or building on it. It says what the library is, where things live, the exact names to use, and the rules. The [README](README.md) is the user-facing tour; this file is the working map.

## What it is

A financial chart library written from scratch in TypeScript: canvas engine, indicators, drawing tools, DeFi layers and a ready React component. No runtime dependencies, no code from other chart libraries. MIT.

Time is always **Unix seconds (UTC)**. Prices are plain numbers. Everything a user can save is plain JSON.

## Packages

| Package | Folder | Use it for |
|---|---|---|
| `@finmates/charts-core` | `packages/core` | The engine: `mountChart`, panes, series, axes, datafeed, price lines, signals, marks, replay, sparkline drawing. No React. |
| `@finmates/charts-indicators` | `packages/indicators` | 33 indicators, `IndicatorManager`, `registerIndicator`. |
| `@finmates/charts-drawings` | `packages/drawings` | 62 drawing tools, `DrawingManager`. |
| `@finmates/charts-crypto` | `packages/crypto` | LP range band, liquidity/volume profile, event marks, expected-move cone, option strikes, pool math. |
| `@finmates/charts-react` | `packages/react` | `<FinmatesChart>` (full chart with toolbars), `<FinmatesMultiChart>`, `<TimeChart>`, `<Sparkline>`, save/restore. |
| `@finmates/charts-mcp` | `packages/mcp` | MCP server for AI agents: what the library has, read from its catalogs. `server.mjs` and `src/catalog.json` are built files. |
| playground | `apps/playground` | Demo and the page the browser tests drive. |

Dependencies point one way: react → drawings, indicators, crypto → core. Core must never import from the others.

## Pick the right piece

| You need | Use |
|---|---|
| A full trading chart in a React page | `<FinmatesChart datafeed symbol />` |
| The same chart for casual visitors | `mode="simple"` (+ `onModeChange` for the Advanced button, `features={{ wheel: false }}` so the wheel scrolls the page) |
| A chart that can't be moved or zoomed by hand (inside a page on a phone) | `features={{ panZoom: false }}`; the date ranges still work |
| The chart in your app's own pop-up or panel | a wrapper that changes size around the same chart, opened by your button in `toolbarEnd` (`<ToolbarButton>`) |
| A chart without some of its buttons | `features={{ themeSwitch: false, replay: false }}` |
| Someone else's chart, to look at only | `initialState` + `initialView` + `features={{ drawingTools: false, indicators: false }}` |
| A value over time without toolbars (portfolio value, profit per month, a chart in an article) | `<TimeChart series={[{ id, type, data }]} format marks lines onHover />` |
| A tiny chart in a table row or card | `<Sparkline data={[...]} type="line|area|bars|candles" />` |
| Several charts side by side | `<FinmatesMultiChart symbols layout="4" />` |
| A chart without React | `mountChart(el)` + `DataController`, or `series.setPoints(bars)` yourself |
| A horizontal line with a label (alert, order, position, any level) | `priceLines` prop / `PriceLines` class |
| An entry + target + stop the user can drag | `signals` prop / `SignalLevels` class |
| A dot, letter or arrow on a bar (trade, deposit, news) | `<TimeChart marks>`, datafeed `loadMarks` on the big chart, or `EventMarks` from charts-crypto. A mark is `{ time, kind, shape?: 'dot'|'up'|'down', below?, color?, caption?, text?, price? }` |
| Green above a level, red below | series type `baseline` (`basePrice`; without it, the first value on screen) |
| A Uniswap range on the chart | `RangeBand` (`mode: 'position'` fixed, `'plan'` draggable) |
| Liquidity or volume by price | `PriceProfile` |
| Bars or a line with a price on the x axis (liquidity at each price, a payoff) | `<TimeChart xFormat={(p) => p.toFixed(2)}>`: each point's `time` is the price |
| Anything else drawn on the chart | your own `PaneLayer` (see below) |
| An AI agent that needs to know what the library has | the MCP server in `packages/mcp` (see below) |

## The datafeed: the only way data gets in

```ts
import type { Datafeed } from '@finmates/charts-core';

const datafeed: Datafeed = {
    // name, precision, which bar lengths you can serve, exchange time zone
    lookupSymbol: async (symbol) => ({ symbol, name: 'Bitcoin', resolutions: ['1m', '1h', '1d'], timezone: 'UTC', type: 'crypto' }),
    // bars with time < to, oldest first, at most `limit`; noMore = there is nothing older
    loadBars: async (symbol, resolution, to, limit) => ({ bars, noMore }),
    // optional: live bars; return an unsubscribe function
    watchBars: (symbol, resolution, onBar) => () => {},
    findSymbols: async (query) => [],           // optional: enables symbol search and compare
    loadMarks: async (symbol, from, to) => [],  // optional: { time, kind: 'buy'|'sell'|'news'|'alert'|'info', text }
};
```

- A `Bar` is `{ time, open, high, low, close, volume? }`.
- Resolutions are a number and a unit: `1m 5m 15m 30m 1h 4h 1d 1w 1mo`. Any other length (`2h`, `45m`, `3d`) is built from the ones in `resolutions`. Older spellings (`'60'`, `'1D'`) are read through `normalizeResolution`.
- `loadBars` is called again with an earlier `to` when the user scrolls left.

## The React component

```tsx
import { FinmatesChart, type ChartState } from '@finmates/charts-react';

<FinmatesChart
    datafeed={datafeed}
    symbol="BTC"
    interval="1h"
    theme="dark"                               // or "light"; themeOverrides={{ background, up, down, accent, fontFamily }}
    initialState={saved}                       // from onStateChange; any older version loads
    onStateChange={(s: ChartState) => save(s)} // debounced
    priceLines={lines}   onPriceLineMove={...} onPriceLineCancel={...} onCreateAlert={(price, symbol) => ...}
    signals={signals}    onCreateSignal={...}  onSignalChange={...}    onSignalCancel={...}
    onShare={({ picture, state, view }) => ...} // view = { from, to } on screen, Unix seconds
    mode="simple" onModeChange={setMode}       // short toolbar; "advanced" (default) shows everything
    features={{ themeSwitch: false }}          // hide single parts
    onMount={({ chart, price, indicators, drawings }) => { /* attach layers; return a cleanup */ }}
/>
```

Rules of the component:

- **The app owns the data.** `priceLines` and `signals` are controlled lists: the chart reports a drag or a cancel, the app saves it and passes the new list back. Nothing is stored inside the chart.
- Features appear when their callback is given: `onCreateAlert` → bell and "Add alert at…"; `onCreateSignal` → "New signal", the **+** on the price axis, Alt+S; `layoutStore` → saved layouts; `onShare` → share button; `onThemeToggle` → theme button; `onModeChange` → Simple / Advanced button; `datafeed.findSymbols` → search and compare. `features` can still turn each of them off.
- `ChartState` = `{ version, symbol, interval, chartType, brick, scaleMode, timeZone, compare, indicators, drawings (per symbol), display }`. Always read saved states through `migrateChartState`. Indicators, interval and chart type are one setup for every symbol; only drawings are per symbol.
- The ref gives `chart`, `indicators`, `drawings`, `getState()`, `setState()`, `getView()`, `goTo(time)`, `screenshot()`.
- An indicator is removed from its legend row (hide, settings, remove) or from the "On the chart" list in the Indicators dialog.
- The toolbar adapts to the chart's width: fewer bar lengths are spelled out when it is narrow, and the Simple / Advanced and expand buttons stay pinned at the right (`.fmc-pin`). Put a new toolbar button before the pin, not after it.
- `mode="simple"` shows a short toolbar in pill groups (`.fmc-seg`: line or candles; signal, alert and share when you gave their callbacks; ranges 1D 1W 1M 1Y All and Log), draws only the horizontal grid lines (`chart.configure({ grid: 'horizontal' })`), marks where the period started on the line chart (a dotted line and a price label at the left) and hides the drawing toolbar, indicators menu and scale row; `mode="advanced"` (default) shows everything. Both are the same chart, so nothing reloads and drawings and indicators stay on screen. Give `onModeChange` to get the Advanced / Simple button, and keep `mode` in your app. `defaultRange="1M"` opens a fresh chart on that range.
- Full screen is the chart's own (`features.fullScreen`): the browser's real full screen, or filling the window on iPhone. The library has no pop-up or "large view" of its own: that belongs to the app, which wraps the chart in a container it resizes and opens it with its own button in `toolbarEnd` (rendered in the pinned end of both toolbars, before the full screen button; `<ToolbarButton title onClick active>` looks like the chart's buttons). App dialogs opened from the chart are outside it, so they are not visible while the chart is in real full screen: leave full screen first (`document.exitFullscreen()`).
- `features.wheel` (default on) is the mouse wheel and trackpad scroll over the chart. Off, the wheel scrolls the page; dragging, the date ranges and pinch still work. Good for a chart in the middle of a long page.
- `features.panZoom` (default on) is every way of moving or zooming the chart by hand: drag, pinch, wheel, stretching the axes, the arrow and plus / minus keys. Off, the chart is fixed (`chart.configure({ scroll: false })`): the date ranges, `goTo` and `initialView` still set what it shows, the same stretch of time stays on screen when the chart changes width, a finger scrolls the page past it, and hovering or touching still shows the values. Price lines, signals and drawings can still be dragged. Good for a chart inside a page on a phone.
- `initialView={{ from, to }}` (Unix seconds) opens on that stretch of time, loading older history when needed. `onShare` reports `{ picture, state, view }` and the ref has `getView()`. The view is not part of `ChartState`: a returning user gets the newest bars, a shared chart gets what its author saw.
- `features={{ themeSwitch: false, replay: false }}` hides single parts in both views; everything is on by default. The list is `ChartFeature` / `CHART_FEATURES` in `packages/react/src/features.ts`. A new toolbar button or menu gets its own entry there and is wrapped in `on('name')`; turning a part off also turns off its shortcut, its right-click items and, for indicators, the buttons on legend rows. `drawingTools: false` also makes the drawings already on the chart view-only (`DrawingManager.viewOnly`): use it to show a chart to a reader.
- The simple view's line is the `baseline` series with no `basePrice`: green above the first bar on screen, red below.
- Volume bars take the candle's colour under candles and one quiet colour under any line type.
- `grid` (chart setting and `<TimeChart grid>`) is `true`, `false`, `'horizontal'` or `'vertical'`. Axis text size is `theme.fontSize` (11 by default); pass `themeOverrides={{ fontSize: 12 }}` for larger labels.
- `signalEntry="market"`: a new signal opens at the price right now (the entry follows the last price and can't be moved). `signalExtras` adds your own fields to the form (duration, reason); keep their values in your app and read them in `onCreateSignal`.
- `<TimeChart>` is controlled by its props: pass new `series` to change data. Its view is fixed (fits everything, page scrolls over it) unless `interactive`. Engine switches behind it: `chart.configure({ scroll: false, fitAll: true, wheel: false })`, `chart.setTimes(times)`, `pane.priceAxis.formatter`.
- Give the chart a height: it fills its parent (`height: 100%`), so the parent needs one.

## The engine, without React

```ts
import { mountChart, DataController, PriceLines, SignalLevels, darkTheme } from '@finmates/charts-core';
import { IndicatorManager } from '@finmates/charts-indicators';
import { DrawingManager } from '@finmates/charts-drawings';

const chart = mountChart(el, { theme: darkTheme });
const price = chart.mainPane.newSeries('candles');
chart.setMainSeries(price);                       // its bars define the time axis
new DataController(chart, price, datafeed).load('BTC', '1h');
// or feed it yourself: price.setPoints(bars); price.pushPoint(bar) for live ticks

const indicators = new IndicatorManager(chart, price);
indicators.add('rsi', { length: 14 });
const drawings = new DrawingManager(chart);
drawings.setTool('trendLine');                    // the next clicks place it
drawings.add('horizontalLine', [{ time, price: 40000 }]);
chart.destroy();
```

Names you will need (these are ours; don't guess names from other libraries):

| Thing | Names |
|---|---|
| Chart | `mountChart`, `chart.configure(settings)`, `chart.mainPane`, `chart.panes`, `chart.newPane()`, `chart.dropPane()`, `chart.movePane()`, `chart.collapsePane()`, `chart.maximizePane()`, `chart.on(event, fn)`, `chart.invalidate()`, `chart.snapshot()`, `chart.timeToX(time)` |
| Indicators | `indicators.add(type, inputs)`, `update(uid, { inputs, styles, visible })`, `remove(uid)`, `list()`, `get(uid)`, `clear()`, `toJSON()`, `load(states)` |
| Drawings | `drawings.setTool(type)`, `add(type, points, style)`, `update(id, patch)`, `remove(id)`, `clone(id)`, `select(id)`, `list`, `selected`, `deleteAll()`, `setAllLocked()`, `setAllVisible()`, `undo()`, `redo()`, `toJSON()`, `load(drawings)`, `viewOnly` |
| Series | `pane.newSeries(kind, settings)`, `series.setPoints`, `series.pushPoint`, `series.replaceFrom(time, points)`, `series.configure`, `series.setType`, `series.getData()` |
| Axes | `chart.timeAxis` (`showLatest`, `showAll`, `showIndices`, `barWindow`, `indexWindow`, `indexOfTime`, `timeOfIndex`, `pxPerBar`), `pane.priceAxis` (`priceToY`, `yToPrice`, `format`, `autoFit`, `invert`, `mode`) |
| Events | `hover`, `viewChange`, `needHistory`, `click`, `contextMenu`, `priceAction`, `layoutChange`, `seriesData` |
| Series kinds | `candles hollowCandles bars heikinAshi volumeCandles line lineMarkers stepLine area hlcArea baseline columns highLow dots histogram renko lineBreak kagi pointFigure range` |
| Scale modes | `normal log percent indexed` |

## Drawing your own layer

A `PaneLayer` is how anything gets drawn on a pane. Bands, marks, signals and drawings are all layers.

```ts
const layer: PaneLayer = {
    depth: 'under',                 // under the candles; default is over
    draw(v) {                       // redrawn when data or view changes
        const y = v.ps.priceToY(40000);
        v.ctx.fillStyle = v.theme.accent;
        v.ctx.fillRect(0, y, v.width, 1);
    },
    drawOverlay(v) {},              // redrawn on every pointer move: hover and drag feedback only
    axisLabels: () => [{ price: 40000, background: '#2688eb' }],
    autoscaleRange: () => ({ min: 39000, max: 41000 }),   // keep it in view when the axis auto-fits
};
chart.mainPane.addLayer(layer);     // removeLayer(layer) to take it off
```

Pointer and keyboard go through `chart.addInteractionHandler({ pointerDown, pointerMove, pointerUp, cursor, doubleClick, keyDown })`. Return `true` from `pointerDown` to take the drag (the chart then won't scroll). A `ChartPointer` has `x, y, pane, time, price`.

`packages/core/src/priceLines.ts` and `signals.ts` are the two best examples to copy the shape from: a layer plus an interaction handler, with the app notified through callbacks.

## Adding things

**An indicator.** In an app: `registerIndicator(def)`. In the library: add a definition to `packages/indicators/src/catalog.ts`.

```ts
registerIndicator({
    id: 'midpoint', name: 'Midpoint', shortName: 'MID', category: 'Other',
    overlay: true,                                   // false = its own pane
    inputs: [{ id: 'length', label: 'Length', type: 'int', default: 20, min: 1, lookback: true }],
    plots: [{ id: 'mid', title: 'Mid', kind: 'line', color: '#ff9800' }],
    compute: (bars, inputs) => ({ mid: bars.map((b) => (b.high + b.low) / 2) }),   // one value per bar, NaN where none yet
});
```

Mark inputs that are a number of bars with `lookback: true`: live updates recompute only a window of recent bars sized from them. A running total from the first bar (like OBV) needs `cumulative: true`. `live.test.ts` checks every indicator's live result against a full recompute.

**A drawing tool.** Add a `ToolDef` in `packages/drawings/src/moreTools.ts` (use `shapeTool`: you describe lines, paths, circles, fills and texts once, and drawing and hit-testing both come from that) and an icon with the same key in `packages/react/src/icons.tsx`. `points` is the number of clicks (`0` = freehand, `Infinity` = any number, ended by a double-click). Tools that need prices use `c.bars(from, to)`. The catalog test draws and hit-tests every tool automatically.

**A chart type.** A transform in `packages/core/src/transforms.ts` if it reshapes bars (Renko, Kagi), a renderer in `renderers.ts`, the kind in `SeriesKind`, a row in `CHART_TYPES` (`packages/react/src/chartTypes.ts`), an icon, and the name in `TYPES` in `packages/react/src/state.ts`.

**A toolbar button, menu or dialog.** `packages/react/src/FinmatesChart.tsx`. Use `IconButton`, `MenuItem`, `Popover`, `Modal` from `ui.tsx` and the `fmc-*` classes in `styles.ts`. Give it an entry in `CHART_FEATURES` (`features.ts`) and show it only when `on('itsName')`, together with its shortcut and right-click items, so apps can hide it. Decide whether it belongs in the simple toolbar too.

**A new saved setting.** Add it to `ChartState` (optional field), read it in `migrateChartState`, and bump `CHART_STATE_VERSION` only when an old state can no longer be read as is.

**After any of these,** run `npm run build:mcp`: the MCP server carries the catalogs and this file, and a test fails when it is out of date. A new way to use the library deserves an example in `packages/mcp/src/examples.ts`.

## The MCP server

`packages/mcp` tells AI agents what the library has. `src/catalog.ts` reads the indicator, drawing tool, chart type and feature lists from the source and splits this file at its `##` headings; `src/protocol.ts` is the protocol and the eight read-only tools (`list_indicators`, `get_indicator`, `list_drawing_tools`, `list_chart_types`, `list_features`, `get_guide`, `get_example`, `search`); `src/server.ts` is the stdio loop. `npm run build:mcp` writes `src/catalog.json` and the one-file `server.mjs`; both are committed so the server runs with `node packages/mcp/server.mjs` and nothing else.

- It speaks the handshake-based MCP revisions over stdio and answers "method not found" to anything else, which newer clients treat as "fall back to the handshake".
- Tools only read and take a few short strings. Keep it that way: no file access, no network, no arguments that name a user.
- A new tool goes in `TOOLS` in `protocol.ts` with a closed input schema, and gets a test in `mcp.test.ts`.

## Rules

1. **No copied code.** Nothing from TradingView, Lightweight Charts, KLineChart or any other chart library, whatever the license. Knowing what a feature does is fine; write it yourself. `npm run check:originality` fails the build on long shared runs.
2. **Our own names.** Don't name methods, options or events after another library's API. If a new name would match one, choose different words.
3. **No runtime dependencies** in the packages (React is a peer of the react package only).
4. **Every colour comes from the theme.** `v.theme` in layers, `var(--fmc-*)` in React. Check light and dark. Green and red mean up and down only.
5. **Draw only what is on screen** and keep pointer-move work on the overlay (`drawOverlay`, `chart.invalidateOverlay()`). Live ticks must stay around 10 ms at 100,000 bars; a browser test checks it.
6. **Never show a made-up number.** Missing data is left out or shown as a dash, not as zero.
7. **Published types must work with TypeScript 4.9** (`npm run check:ts49`): no `const` type parameters, no `satisfies` in exported types, no `NoInfer`.
8. **Tests with the change.** Pure logic in Vitest next to the file; anything a user clicks in `e2e/chart.spec.ts`.
9. **Everything is free.** No paid tiers or feature gates in the library.
10. Plain words in the UI, sentence case, buttons say what happens.

## Commands

```bash
npm install
npm run dev              # playground at http://127.0.0.1:5173
npm run typecheck
npm test                 # Vitest: engine, indicators (checked against pandas), drawings, signals, DeFi math, the MCP server
npm run build
npm run build:mcp        # after changing an indicator, a drawing tool, a chart type, CHART_FEATURES, AGENTS.md or the MCP examples
npm run check:ts49       # the built types from a TypeScript 4.9 project
npm run check:originality
npm run e2e              # Playwright against the playground (CHROME_PATH=/path/to/chrome to use an installed browser)
```

Playground pages: `/?fresh` (ignore the saved state), `?theme=light`, `?view=simple` or `?view=advanced` (the app keeps the view), `?own` (the app's own toolbar button), `?off=themeSwitch,replay` (hide parts), `?window=FROM,TO` (open on that stretch of time, Unix seconds), `?signals` (sample signals), `?demo=lp` (liquidity pool), `?demo=multi`, `?demo=time` (plain time charts). In the browser console `fm` is `{ chart, price, indicators, drawings }`, `priceLines` and `signals` are the app's lists.

A change is done when typecheck, tests, build, both checks and the browser tests pass, it has been looked at in light and dark at 1280 px and 390 px, and README.md and this file say what is now true.

## Things that catch people out

- Times are seconds, not milliseconds.
- With `xFormat` (chart setting and `<TimeChart>` prop) the x axis is numbers, not dates: `time` holds the price (rising), and `xFormat` labels the axis and the pointer.
- `loadBars` returns bars oldest first, and only bars with `time < to`.
- The first series added to a chart (or the one given to `setMainSeries`) defines the time axis. Other series are aligned to its bars.
- Renko, line break, Kagi, point & figure and range charts don't have one bar per time step. Use `series.getDisplayData()` for what is drawn and `series.getData()` for the real bars.
- `priceLines` and `signals` are controlled: if a drag "snaps back", the app didn't pass the updated list.
- Drawings are stored as time and price, per symbol. A drawing's `points` are anchors, not pixels.
- The left drawing toolbar is hidden under 640 px; anything a phone user needs must also be reachable from the top toolbar.
- On iPhone there is no real full screen for page elements; the chart fills the window instead.
- `apps/playground` resolves the packages from source, so a change shows without a build. Apps outside this repo use the built `dist`.
- An app that installs packed builds of the packages keeps serving the old code until its bundler cache is cleared (Vite: delete `node_modules/.vite`).
- A part of the chart can be missing for two reasons: its callback wasn't given, or `features` turned it off. Check both.
- `drawingTools: false` is more than a hidden toolbar: drawings on the chart become view-only. The simple view hides the drawing toolbar but leaves drawings editable.
- Where the user is looking is not in `ChartState`. Use `getView()` / `initialView` for that.
- A `baseline` series without `basePrice` changes colour as the user scrolls, because its base is the first value on screen.
- `packages/mcp/server.mjs` and `src/catalog.json` are built files. Edit the sources and run `npm run build:mcp`; never edit them by hand.
