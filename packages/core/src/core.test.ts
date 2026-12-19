import { describe, expect, it } from 'vitest';
import { PriceScale, niceStep } from './priceScale';
import { aggregateBars, baseResolutionFor, bucketStart, resolutionSeconds } from './resolution';
import { Series, heikinAshi } from './series';
import { TimeScale } from './timeScale';
import { timeMarks } from './timeLabels';
import { UndoStack } from './history';
import { DataController } from './datafeed';
import type { Bar } from './types';

const bar = (time: number, o: number, h: number, l: number, c: number, v = 1): Bar => ({ time, open: o, high: h, low: l, close: c, volume: v });

describe('resolutions', () => {
    it('knows the length of each resolution', () => {
        expect(resolutionSeconds('1')).toBe(60);
        expect(resolutionSeconds('240')).toBe(14400);
        expect(resolutionSeconds('1D')).toBe(86400);
        expect(resolutionSeconds('1W')).toBe(604800);
    });

    it('starts weeks on Monday', () => {
        const wed = Date.UTC(2026, 11, 16, 15) / 1000; // Wednesday 16 Dec 2026
        expect(new Date(bucketStart(wed, '1W') * 1000).toISOString()).toBe('2026-12-14T00:00:00.000Z');
        expect(new Date(bucketStart(wed, '1M') * 1000).toISOString()).toBe('2026-12-01T00:00:00.000Z');
    });

    it('builds 4h bars from 1h bars', () => {
        const t0 = Date.UTC(2026, 0, 1) / 1000;
        const hours = [0, 1, 2, 3, 4].map((i) => bar(t0 + i * 3600, 10 + i, 12 + i, 9 + i, 11 + i, 2));
        const out = aggregateBars(hours, '240');
        expect(out).toHaveLength(2);
        expect(out[0]).toEqual({ time: t0, open: 10, high: 15, low: 9, close: 14, volume: 8 });
        expect(out[1]).toEqual({ time: t0 + 4 * 3600, open: 14, high: 16, low: 13, close: 15, volume: 2 });
    });

    it('picks the largest base resolution that divides the target', () => {
        expect(baseResolutionFor('240', ['1', '60', '1D'])).toBe('60');
        expect(baseResolutionFor('5', ['1', '60'])).toBe('1');
        expect(baseResolutionFor('1W', ['1', '60', '1D'])).toBe('1D');
        expect(baseResolutionFor('1M', ['1', '60', '1D'])).toBe('1D');
        expect(baseResolutionFor('7', ['5'])).toBeNull();
    });
});

describe('time scale', () => {
    const ts = new TimeScale();
    ts.width = 800;
    ts.setTimes(Array.from({ length: 1000 }, (_, i) => i * 60), 60);
    ts.barSpacing = 10;
    ts.rightOffset = 0;

    it('maps indices to x and back', () => {
        expect(ts.indexToX(999)).toBe(795);
        expect(ts.xToIndex(795)).toBeCloseTo(999);
        expect(ts.visibleRange()).toEqual({ from: 919, to: 999 });
    });

    it('zooms around the anchor', () => {
        const t = new TimeScale();
        t.width = 800;
        t.setTimes(Array.from({ length: 1000 }, (_, i) => i * 60), 60);
        t.barSpacing = 10;
        t.rightOffset = 0;
        const before = t.xToIndex(400);
        t.zoom(2, 400);
        expect(t.barSpacing).toBe(20);
        expect(t.xToIndex(400)).toBeCloseTo(before);
    });

    it('extrapolates times past the data', () => {
        expect(ts.indexToTime(1002)).toBe(999 * 60 + 180);
        expect(ts.timeToIndex(999 * 60 + 120)).toBe(1001);
        expect(ts.timeToIndex(-120)).toBe(-2);
        expect(ts.timeToIndex(130)).toBe(2);
    });

    it('keeps the view when history is prepended', () => {
        const t = new TimeScale();
        t.width = 800;
        t.setTimes([100, 160, 220], 60);
        const x = t.indexToX(2);
        t.setTimes([-80, -20, 40, 100, 160, 220], 60);
        expect(t.indexToX(5)).toBe(x);
    });

    it('never pans every bar off screen', () => {
        const t = new TimeScale();
        t.width = 800;
        t.setTimes(Array.from({ length: 100 }, (_, i) => i), 1);
        t.pan(1e6);
        expect(t.visibleRange().to).toBeGreaterThanOrEqual(1);
        t.pan(-1e6);
        expect(t.visibleRange().from).toBeLessThanOrEqual(98);
    });
});

describe('price scale', () => {
    it('round-trips prices in every mode', () => {
        for (const mode of ['normal', 'log', 'percent'] as const) {
            const ps = new PriceScale();
            ps.mode = mode;
            ps.base = 100;
            ps.top = 0;
            ps.height = 400;
            ps.fit(50, 200);
            for (const p of [50, 77.7, 123, 200]) expect(ps.yToPrice(ps.priceToY(p))).toBeCloseTo(p, 6);
            expect(ps.priceToY(200)).toBeLessThan(ps.priceToY(50));
        }
    });

    it('gives nice tick steps', () => {
        expect(niceStep(0.37)).toBe(0.5);
        expect(niceStep(17)).toBe(20);
        expect(niceStep(2.2)).toBe(2.5);
        const ps = new PriceScale();
        ps.height = 340;
        ps.fit(100, 200);
        const ticks = ps.ticks();
        expect(ticks.length).toBeGreaterThan(3);
        expect(ticks.every((t) => Number.isInteger(t / 10))).toBe(true);
    });

    it('formats percent mode against the base', () => {
        const ps = new PriceScale();
        ps.mode = 'percent';
        ps.base = 200;
        expect(ps.format(210)).toBe('+5.00%');
        expect(ps.format(190)).toBe('-5.00%');
    });
});

describe('heikin-ashi', () => {
    it('averages the bar and smooths the open', () => {
        const ha = heikinAshi([bar(0, 10, 14, 8, 12), bar(60, 12, 16, 11, 15)]);
        expect(ha[0].close).toBe(11);
        expect(ha[0].open).toBe(11);
        expect(ha[1].open).toBe(11);
        expect(ha[1].close).toBe(13.5);
        expect(ha[1].high).toBe(16);
        expect(ha[1].low).toBe(11);
    });
});

describe('time labels', () => {
    it('prefers day boundaries over hours', () => {
        const t0 = Date.UTC(2026, 11, 18, 18) / 1000;
        const times = Array.from({ length: 24 }, (_, i) => t0 + i * 3600);
        const marks = timeMarks(times, 0, 23, (i) => i * 40, 'UTC', 80);
        const dayMark = marks.find((m) => m.label === '19');
        expect(dayMark).toBeDefined();
    });
});

describe('undo', () => {
    it('undoes and redoes', () => {
        let state = { n: 0 };
        const u = new UndoStack<{ n: number }>((s) => (state = s));
        u.push('one', { n: 0 }, { n: 1 });
        state = { n: 1 };
        u.push('two', { n: 1 }, { n: 2 });
        state = { n: 2 };
        expect(u.undo()).toBe(true);
        expect(state.n).toBe(1);
        expect(u.undo()).toBe(true);
        expect(state.n).toBe(0);
        expect(u.undo()).toBe(false);
        expect(u.redo()).toBe(true);
        expect(state.n).toBe(1);
    });

    it('ignores changes that change nothing', () => {
        const u = new UndoStack<number>(() => {});
        u.push('same', 1, 1);
        expect(u.canUndo).toBe(false);
    });
});

describe('series live updates', () => {
    const defaults = { up: 'g', down: 'r', accent: 'b' };
    const bars = Array.from({ length: 50 }, (_, i) => bar(1000 + i * 60, 10 + i, 12 + i, 9 + i, 10 + i + (i % 3) - 1));

    for (const type of ['candles', 'heikinAshi', 'line', 'area'] as const) {
        it(`${type}: updating the end gives the same data as setting it all`, () => {
            const live = new Series(type, {}, defaults);
            live.setData(bars.slice(0, 40));
            for (let i = 40; i < 50; i++) {
                live.update({ ...bars[i], close: bars[i].close - 1 });
                live.update(bars[i]);
            }
            const full = new Series(type, {}, defaults);
            full.setData(bars);
            expect(live.getDisplayData()).toEqual(full.getDisplayData());
        });
    }

    it('setTail replaces points from a time on', () => {
        const s = new Series('line', {}, defaults);
        s.setData(bars.map((b) => ({ time: b.time, value: b.close })));
        s.setTail(bars[45].time, [{ time: bars[46].time, value: 1 }, { time: bars[49].time + 60, value: 2 }]);
        const d = s.getData();
        expect(d.length).toBe(47);
        expect(d[44].time).toBe(bars[44].time);
        expect(d[45]).toEqual({ time: bars[46].time, value: 1 });
    });

    it('alignTail places the end like a full align, including points past the last bar', () => {
        const times = bars.map((b) => b.time);
        const indexOf = new Map(times.map((t, i) => [t, i]));
        const last = times[times.length - 1];
        const pts = [...bars.map((b) => ({ time: b.time, value: b.close })), { time: last + 120, value: 5 }];
        const a = new Series('line', {}, defaults);
        a.setData(pts.slice(0, 30));
        a.align(indexOf, times.length, last, 60);
        a.setTail(pts[25].time, pts.slice(25));
        a.alignTail(pts[25].time, indexOf, times.length, last, 60);
        const b = new Series('line', {}, defaults);
        b.setData(pts);
        b.align(indexOf, times.length, last, 60);
        for (let i = 0; i < times.length + 3; i++) expect(a.at(i)).toEqual(b.at(i));
        expect(a.at(times.length + 1)).toEqual({ time: last + 120, value: 5 });
    });
});

describe('data controller', () => {
    it('leaves out the oldest built bar while it may be missing older data', async () => {
        const t0 = Date.UTC(2026, 0, 1, 1) / 1000; // 01:00, inside the 00:00-04:00 bucket
        const hours = Array.from({ length: 12 }, (_, i) => bar(t0 + i * 3600, 10, 11, 9, 10));
        const feed = {
            resolveSymbol: async () => ({ symbol: 'X', name: 'X', resolutions: ['60'] }),
            getBars: async () => ({ bars: hours, noMore: false }),
        };
        const fakeChart = { on: () => () => undefined, applyOptions: () => undefined, timeScale: { scrollToRealtime: () => undefined } };
        const s = new Series('candles', {}, { up: 'g', down: 'r', accent: 'b' });
        const dc = new DataController(fakeChart as never, s, feed);
        await dc.load('X', '240');
        // Buckets 00:00 (partial, left out), 04:00, 08:00, 12:00.
        expect(s.getData().map((b) => new Date(b.time * 1000).getUTCHours())).toEqual([4, 8, 12]);
    });
});
