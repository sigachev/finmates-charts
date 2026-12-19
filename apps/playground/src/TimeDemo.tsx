import { useMemo, useState } from 'react';
import { aggregateBars, type BarMark, type PriceLine } from '@finmates/charts-core';
import { TimeChart, type TimeChartHover, type TimeChartSeries } from '@finmates/charts-react';
import { demoMinuteBars } from './demoDatafeed';

const usd = (v: number) => `$${Math.round(v).toLocaleString('en-US')}`;

/** Plain time-series charts: a value against money put in, profit per month, a stacked mix. */
export function TimeDemo({ theme }: { theme: 'dark' | 'light' }) {
    const days = useMemo(() => aggregateBars(demoMinuteBars('BTC'), '1d'), []);
    const [hover, setHover] = useState<TimeChartHover | null>(null);
    const muted = theme === 'dark' ? '#8b8f98' : '#6b7280';
    const value = useMemo<TimeChartSeries[]>(() => {
        let invested = 20000;
        return [
            { id: 'value', type: 'area', data: days.map((d) => ({ time: d.time, value: d.close * 0.6 })) },
            {
                id: 'invested',
                type: 'stepLine',
                color: muted,
                lineWidth: 1,
                lineStyle: 'dashed',
                data: days.map((d, i) => {
                    if (i > 0 && i % 9 === 0) invested += 1500;
                    return { time: d.time, value: invested };
                }),
            },
        ];
    }, [days, muted]);
    const marks = useMemo<BarMark[]>(
        () => days.filter((_, i) => i > 0 && i % 9 === 0).map((d) => ({ time: d.time, kind: 'buy', shape: 'up', caption: '+$1,500' })),
        [days],
    );
    const lines = useMemo<PriceLine[]>(() => [{ id: 'goal', kind: 'custom', price: days[days.length - 1].close * 0.62, title: 'Goal' }], [days]);
    const months = useMemo<TimeChartSeries[]>(
        () => [
            {
                id: 'profit',
                type: 'histogram',
                data: days.filter((_, i) => i % 5 === 0).map((d, i) => ({ time: d.time, value: (i % 3 === 0 ? -1 : 1) * (400 + i * 90), color: i % 3 === 0 ? '#ef5350' : '#26a69a' })),
            },
        ],
        [days],
    );
    const mix = useMemo<TimeChartSeries[]>(
        () => [
            { id: 'total', type: 'area', color: '#b0488f', fill: ['#b0488f', '#b0488f'], lineWidth: 1, data: days.map((d) => ({ time: d.time, value: d.close * 0.6 })) },
            { id: 'tokens', type: 'area', color: '#5f6aa8', fill: ['#5f6aa8', '#5f6aa8'], lineWidth: 1, data: days.map((d, i) => ({ time: d.time, value: d.close * (0.25 + (i % 7) * 0.01) })) },
        ],
        [days],
    );
    // A range the reader can drag, like a liquidity range on a pool's price history.
    const mid = days[days.length - 1].close;
    const [range, setRange] = useState({ lo: mid * 0.94, hi: mid * 1.05 });
    const price = useMemo<TimeChartSeries[]>(() => [{ id: 'price', type: 'area', data: days.map((d) => ({ time: d.time, value: d.close })) }], [days]);
    const edges = useMemo<PriceLine[]>(
        () => [
            { id: 'hi', kind: 'custom', price: range.hi, title: `Max ${Math.round(range.hi)}`, draggable: true, color: '#2688eb' },
            { id: 'lo', kind: 'custom', price: range.lo, title: `Min ${Math.round(range.lo)}`, draggable: true, color: '#2688eb' },
        ],
        [range],
    );
    const dragEdge = (line: PriceLine, v: number) => setRange((r) => (line.id === 'lo' ? { lo: Math.min(v, r.hi * 0.999), hi: r.hi } : { lo: r.lo, hi: Math.max(v, r.lo * 1.001) }));
    const bg = theme === 'dark' ? '#141518' : '#ffffff';
    const card = { background: bg, borderRadius: 12, padding: 16 } as const;
    return (
        <div style={{ display: 'grid', gap: 12, padding: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))' }}>
            <div style={{ ...card, gridColumn: '1 / -1' }}>
                <div data-testid="time-hover" style={{ fontSize: 13, minHeight: 20, color: muted }}>
                    {hover ? `${new Date(hover.time * 1000).toISOString().slice(0, 10)} · value ${usd(hover.values.value ?? 0)} · put in ${usd(hover.values.invested ?? 0)}` : 'Value and money put in'}
                </div>
                <div data-testid="time-value">
                    <TimeChart series={value} marks={marks} lines={lines} format={usd} theme={theme} themeOverrides={{ background: 'transparent' }} height={260} onHover={setHover} label="Value and money put in" />
                </div>
            </div>
            <div style={{ ...card, gridColumn: '1 / -1' }}>
                <div data-testid="time-range" style={{ fontSize: 13, color: muted }}>
                    Range {Math.round(range.lo)} to {Math.round(range.hi)}. Drag Min or Max.
                </div>
                <div data-testid="time-band">
                    <TimeChart
                        series={price}
                        lines={edges}
                        bands={[{ from: range.lo, to: range.hi, color: 'rgba(38,136,235,0.12)' }]}
                        onLineDrag={dragEdge}
                        onLineMove={dragEdge}
                        format={usd}
                        theme={theme}
                        themeOverrides={{ background: 'transparent' }}
                        height={220}
                        label="Price with a range"
                    />
                </div>
            </div>
            <div style={card} data-testid="time-months">
                <TimeChart series={months} format={usd} theme={theme} themeOverrides={{ background: 'transparent' }} height={200} label="Profit by month" />
            </div>
            <div style={card} data-testid="time-mix">
                <TimeChart series={mix} format={usd} theme={theme} themeOverrides={{ background: 'transparent' }} height={200} interactive label="Where the money was" />
            </div>
        </div>
    );
}
