import { mountChart, type Bar } from '@finmates/charts-core';
import { IndicatorManager } from '@finmates/charts-indicators';

/** Builds a chart with many bars and indicators and times the hot paths. Open /?demo=bench. */
export async function runBench(el: HTMLElement, bars = 100_000, indicators = ['ema', 'bb', 'rsi', 'macd', 'ichimoku'], type: 'candles' | 'line' | 'bars' = 'candles'): Promise<Record<string, number>> {
    const data: Bar[] = [];
    let p = 30000;
    const t0 = 1_600_000_000;
    for (let i = 0; i < bars; i++) {
        const o = p;
        p *= 1 + (Math.sin(i / 50) * 0.0005 + (((i * 7919) % 1000) / 1000 - 0.5) * 0.004);
        data.push({ time: t0 + i * 60, open: o, high: Math.max(o, p) * 1.001, low: Math.min(o, p) * 0.999, close: p, volume: 10 + (i % 97) });
    }
    const chart = mountChart(el);
    const price = chart.mainPane.newSeries(type, {});
    const vol = chart.mainPane.newSeries('histogram', { scale: 'overlay', format: 'volume' });
    const out: Record<string, number> = {};
    const time = (name: string, fn: () => void, n = 1) => {
        const a = performance.now();
        for (let i = 0; i < n; i++) fn();
        out[name] = +((performance.now() - a) / n).toFixed(2);
    };
    time('setPoints', () => {
        price.setPoints(data);
        vol.setPoints(data.map((b) => ({ time: b.time, value: b.volume ?? 0 })));
        chart.renderNow();
    });
    const ind = new IndicatorManager(chart, price);
    time('addIndicators', () => {
        for (const t of indicators) ind.add(t);
        chart.renderNow();
    });
    time('render', () => chart.renderNow(), 20);
    time('pan', () => {
        chart.timeAxis.pan(7);
        chart.renderNow();
    }, 50);
    chart.timeAxis.pxPerBar = 0.5;
    time('renderZoomedOut', () => chart.renderNow(), 10);
    chart.timeAxis.pxPerBar = 8;
    chart.timeAxis.showLatest();
    let last = data[data.length - 1];
    time('tickSameBar', () => {
        last = { ...last, close: last.close * 1.0001, high: Math.max(last.high, last.close * 1.0001) };
        price.pushPoint(last);
        vol.pushPoint({ time: last.time, value: (last.volume ?? 0) + 1 });
        chart.renderNow();
    }, 50);
    time('tickNewBar', () => {
        last = { time: last.time + 60, open: last.close, high: last.close, low: last.close, close: last.close, volume: 1 };
        price.pushPoint(last);
        vol.pushPoint({ time: last.time, value: 1 });
        chart.renderNow();
    }, 20);
    out.bars = chart.timeAxis.count;
    chart.destroy();
    return out;
}
