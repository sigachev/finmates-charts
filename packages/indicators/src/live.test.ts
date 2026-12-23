import { describe, expect, it } from 'vitest';
import { Emitter, Pane, type Bar, type Chart, type Series } from '@finmates/charts-core';
import { INDICATORS } from './catalog';
import { IndicatorManager } from './manager';

/** Just enough of a chart for the indicator manager: panes, series and the seriesData event. */
function fakeChart() {
    const em = new Emitter<Record<string, unknown>>();
    const panes: Pane[] = [];
    const hooks = {
        seriesAdded: (s: Series) => {
            s.onChange = (series, change) => {
                if (change.kind === 'options') return;
                em.emit('seriesData', { series, kind: change.kind === 'update' ? 'update' : 'data', from: change.kind === 'data' ? undefined : change.from });
            };
        },
        seriesRemoved: () => undefined,
        changed: () => undefined,
        defaults: () => ({ up: '#0f0', down: '#f00', accent: '#00f' }),
    };
    const chart = {
        on: em.on.bind(em),
        get mainPane() {
            return panes[0];
        },
        newPane: () => {
            const p = new Pane(hooks);
            panes.push(p);
            return p;
        },
        dropPane: () => undefined,
        invalidate: () => undefined,
        timeAxis: { intervalSeconds: 60 },
        options: { timeZone: 'UTC' },
    };
    chart.newPane();
    return chart as unknown as Chart;
}

function randomBars(n: number, seed = 1): Bar[] {
    let x = seed;
    const rnd = () => ((x = (x * 16807) % 2147483647) / 2147483647);
    const out: Bar[] = [];
    let p = 100;
    for (let i = 0; i < n; i++) {
        const o = p;
        p = Math.max(1, p * (1 + (rnd() - 0.5) * 0.02));
        out.push({ time: 1_700_000_000 + i * 60, open: o, high: Math.max(o, p) * (1 + rnd() * 0.004), low: Math.min(o, p) * (1 - rnd() * 0.004), close: p, volume: 10 + rnd() * 90 });
    }
    return out;
}

describe('live updates recompute only the end, with the same values as a full recompute', () => {
    for (const def of INDICATORS) {
        it(def.id, () => {
            const bars = randomBars(9000, def.id.length + 7);
            const chart = fakeChart();
            const price = chart.mainPane.newSeries('candles');
            price.setPoints(bars);
            const live = new IndicatorManager(chart, price);
            const inst = live.add(def.id);
            let tailRuns = 0;
            const compute = def.compute;
            def.compute = (b, i, c) => {
                if (b.length < price.getData().length) tailRuns++;
                return compute(b, i, c);
            };
            try {
                let last = bars[bars.length - 1];
                for (let k = 0; k < 12; k++) {
                    if (k % 3 === 2) last = { time: last.time + 60, open: last.close, high: last.close * 1.001, low: last.close * 0.999, close: last.close * 1.0005, volume: 5 };
                    else last = { ...last, close: last.close * (k % 2 ? 0.997 : 1.004), high: Math.max(last.high, last.close * 1.004), low: Math.min(last.low, last.close * 0.997), volume: (last.volume ?? 0) + 3 };
                    price.pushPoint(last);
                }
            } finally {
                def.compute = compute;
            }
            // Fresh chart with the final bars, computed in one go.
            const ref = fakeChart();
            const refPrice = ref.mainPane.newSeries('candles');
            refPrice.setPoints(price.getData());
            const refInst = new IndicatorManager(ref, refPrice).add(def.id);
            for (const plot of def.plots) {
                const a = inst.series.get(plot.id)!.getData();
                const b = refInst.series.get(plot.id)!.getData();
                expect(a.length, plot.id).toBe(b.length);
                for (let i = 0; i < a.length; i++) {
                    expect(a[i].time).toBe(b[i].time);
                    const va = 'value' in a[i] ? (a[i] as { value: number }).value : NaN;
                    const vb = 'value' in b[i] ? (b[i] as { value: number }).value : NaN;
                    expect(Math.abs(va - vb), `${plot.id} at ${i}`).toBeLessThanOrEqual(1e-6 * Math.max(1, Math.abs(vb)));
                    expect((a[i] as { color?: string }).color).toBe((b[i] as { color?: string }).color);
                }
            }
            // Most live ticks should have taken the short path.
            expect(tailRuns, 'recent-bars recomputes').toBeGreaterThan(6);
        });
    }
});
