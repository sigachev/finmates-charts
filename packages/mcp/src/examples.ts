/** Short, complete pieces of code an agent can start from. Kept in step with the README and AGENTS.md. */
export interface Example {
    id: string;
    title: string;
    about: string;
    code: string;
}

export const EXAMPLES: Example[] = [
    {
        id: 'full-chart',
        title: 'A full chart in React',
        about: 'Candles with toolbars, indicators, drawing tools and saved state.',
        code: `import { FinmatesChart, type ChartState } from '@finmates/charts-react';
import type { Datafeed } from '@finmates/charts-core';

const datafeed: Datafeed = {
    lookupSymbol: async (symbol) => ({ symbol, name: symbol, resolutions: ['1m', '1h', '1d'], timezone: 'UTC', type: 'crypto' }),
    // bars with time < to (Unix seconds), oldest first, at most limit
    loadBars: async (symbol, resolution, to, limit) => ({ bars: await myApi.bars(symbol, resolution, to, limit), noMore: false }),
};

export function PriceChart() {
    return (
        <div style={{ height: 520 }}>
            <FinmatesChart
                datafeed={datafeed}
                symbol="BTC"
                interval="1h"
                theme="dark"
                initialState={JSON.parse(localStorage.getItem('chart') ?? 'null') ?? undefined}
                onStateChange={(s: ChartState) => localStorage.setItem('chart', JSON.stringify(s))}
            />
        </div>
    );
}`,
    },
    {
        id: 'simple-view',
        title: 'Simple view with an Advanced switch',
        about: 'A short toolbar by default; the app keeps the view. In the simple view the wheel is left to the page.',
        code: `const [mode, setMode] = useState<'simple' | 'advanced'>('simple');

<FinmatesChart
    datafeed={datafeed}
    symbol="BTC"
    mode={mode}
    onModeChange={setMode}
    defaultRange="1M"
    features={{ wheel: mode === 'advanced' }}
/>`,
    },
    {
        id: 'toolbar-button',
        title: 'Your own toolbar button (a pop-up, a favourite star...)',
        about: 'The chart goes to real full screen by itself. Anything else, like opening it in your app\'s own pop-up, is your button on its toolbar.',
        code: `import { FinmatesChart, ToolbarButton } from '@finmates/charts-react';

const [large, setLarge] = useState(false);

// One chart: your wrapper changes size and place, the chart inside follows it.
<div className={large ? 'my-popup' : 'my-card'}>
    <FinmatesChart
        datafeed={datafeed}
        symbol="BTC"
        toolbarEnd={
            <ToolbarButton title={large ? 'Close' : 'Open large'} onClick={() => setLarge(!large)}>
                <MyIcon />
            </ToolbarButton>
        }
        features={{ fullScreen: large }}
    />
</div>`,
    },
    {
        id: 'features',
        title: 'Show only some parts',
        about: 'Every toolbar button, the drawing tools, legend and right-click menu can be turned off one by one.',
        code: `<FinmatesChart
    datafeed={datafeed}
    symbol="BTC"
    features={{ themeSwitch: false, replay: false, indicatorSets: false, symbolSearch: false }}
/>`,
    },
    {
        id: 'time-chart',
        title: 'A value over time without toolbars',
        about: 'Portfolio value, profit per month, a chart in an article. Times are Unix seconds.',
        code: `import { TimeChart } from '@finmates/charts-react';

<TimeChart
    height={260}
    series={[
        { id: 'value', type: 'area', data: points.map((p) => ({ time: p.time, value: p.value })) },
        { id: 'invested', type: 'line', lineStyle: 'dashed', data: invested },
    ]}
    marks={[{ time: 1767225600, kind: 'buy', shape: 'up', below: true, caption: '+$500', text: 'Deposit of $500' }]}
    format={(v) => '$' + Math.round(v).toLocaleString('en-US')}
    onHover={(h) => setHover(h)}
/>`,
    },
    {
        id: 'sparkline',
        title: 'A tiny chart in a table row',
        about: 'No axes, no interaction. Green or red from the first value when baseline is set.',
        code: `import { Sparkline } from '@finmates/charts-react';

<Sparkline data={closes} type="area" width={120} height={36} baseline />`,
    },
    {
        id: 'alerts-and-signals',
        title: 'Alerts and trade signals as lines the user can drag',
        about: 'Both lists are controlled: the chart reports a change, the app saves it and passes the new list back.',
        code: `<FinmatesChart
    datafeed={datafeed}
    symbol="BTC"
    priceLines={alerts.map((a) => ({ id: a.id, kind: 'alert', price: a.price, title: 'Alert', draggable: true, cancellable: true }))}
    onPriceLineMove={(line, price) => saveAlert(line.id, price)}
    onPriceLineCancel={(line) => removeAlert(line.id)}
    onCreateAlert={(price, symbol) => openAlertForm(symbol, price)}
    signals={signals /* { id, side: 'long' | 'short', entry, target, stop, label, editable, cancellable } */}
    onCreateSignal={async (s) => { await api.createSignal(s); }}
    onSignalChange={(signal, next) => api.updateSignal(next)}
    onSignalCancel={(signal) => api.closeSignal(signal.id)}
/>`,
    },
    {
        id: 'share',
        title: 'Share a chart and show it to someone else',
        about: 'onShare gives a picture, the state and the stretch of time on screen. A reader gets a view-only chart.',
        code: `<FinmatesChart datafeed={datafeed} symbol="BTC" onShare={({ picture, state, view }) => save({ picture, state, view })} />

// for the reader: same drawings and indicators, opened where the author was looking, nothing can be changed
<FinmatesChart
    datafeed={datafeed}
    symbol={saved.state.symbol}
    initialState={saved.state}
    initialView={saved.view}
    mode="simple"
    features={{ drawingTools: false, indicators: false, viewSwitch: false, contextMenu: false }}
/>`,
    },
    {
        id: 'custom-indicator',
        title: 'Add your own indicator',
        about: 'One value per bar; NaN where there is none yet. Mark inputs that count bars with lookback: true.',
        code: `import { registerIndicator } from '@finmates/charts-indicators';

registerIndicator({
    id: 'midpoint', name: 'Midpoint', shortName: 'MID', category: 'Other',
    overlay: true,
    inputs: [{ id: 'length', label: 'Length', type: 'int', default: 20, min: 1, lookback: true }],
    plots: [{ id: 'mid', title: 'Mid', kind: 'line', color: '#ff9800' }],
    compute: (bars) => ({ mid: bars.map((b) => (b.high + b.low) / 2) }),
});`,
    },
    {
        id: 'custom-layer',
        title: 'Draw your own layer on the chart',
        about: "A PaneLayer draws with the pane's scales; use the theme for every colour.",
        code: `<FinmatesChart
    datafeed={datafeed}
    symbol="BTC"
    onMount={({ chart }) => {
        const layer = {
            draw(v) {
                const y = v.ps.priceToY(40000);
                v.ctx.fillStyle = v.theme.accent;
                v.ctx.fillRect(0, y, v.width, 1);
            },
            autoscaleRange: () => ({ min: 39000, max: 41000 }),
        };
        chart.mainPane.addLayer(layer);
        return () => chart.mainPane.removeLayer(layer);
    }}
/>`,
    },
    {
        id: 'engine-only',
        title: 'The engine without React',
        about: 'mountChart, a series, indicators and drawings from plain TypeScript.',
        code: `import { mountChart, DataController, darkTheme } from '@finmates/charts-core';
import { IndicatorManager } from '@finmates/charts-indicators';
import { DrawingManager } from '@finmates/charts-drawings';

const chart = mountChart(el, { theme: darkTheme });
const price = chart.mainPane.newSeries('candles');
chart.setMainSeries(price);
new DataController(chart, price, datafeed).load('BTC', '1h');

const indicators = new IndicatorManager(chart, price);
indicators.add('rsi', { length: 14 });
const drawings = new DrawingManager(chart);
drawings.add('horizontalLine', [{ time: Math.floor(Date.now() / 1000), price: 40000 }]);`,
    },
];
