import { describe, expect, it } from 'vitest';
import type { Bar } from '@finmates/charts-core';
import golden from './__fixtures__/golden.json';
import { INDICATOR_BY_ID, INDICATORS } from './catalog';
import { defaultInputs, plotValues, type IndicatorResult } from './types';
import { ema, highest, lowest, sma, sum } from './math';
import { dayKey } from './session';

const bars = golden.bars as Bar[];
const ctx = { interval: 86400, timeZone: 'UTC' };

function run(id: string, inputs: Record<string, number | string> = {}): IndicatorResult {
    const def = INDICATOR_BY_ID[id];
    return def.compute(bars, { ...defaultInputs(def), ...inputs }, ctx);
}

/** Compares where both sides have a value; the reference must have values where we do. */
function expectClose(actual: number[], expected: (number | null)[], digits = 6) {
    let compared = 0;
    expected.forEach((e, i) => {
        if (e === null) return;
        expect(actual[i], `index ${i}`).toBeCloseTo(e, digits);
        compared++;
    });
    expect(compared).toBeGreaterThan(200);
}

describe('indicators match pandas reference values', () => {
    it('SMA, EMA, WMA', () => {
        expectClose(plotValues(run('sma'), 'ma'), golden.sma20);
        expectClose(plotValues(run('ema'), 'ma'), golden.ema20);
        expectClose(plotValues(run('wma'), 'ma'), golden.wma20);
    });
    it('Bollinger Bands', () => expectClose(plotValues(run('bb'), 'upper'), golden.bb_upper));
    it('RSI', () => expectClose(plotValues(run('rsi'), 'rsi'), golden.rsi14));
    it('ATR', () => expectClose(plotValues(run('atr'), 'atr'), golden.atr14));
    it('MACD', () => {
        const r = run('macd');
        expectClose(plotValues(r, 'macd'), golden.macd);
        expectClose(plotValues(r, 'signal'), golden.macd_signal);
    });
    it('Stochastic %K', () => expectClose(plotValues(run('stoch'), 'k'), golden.stoch_k));
    it('CCI', () => expectClose(plotValues(run('cci'), 'cci'), golden.cci20));
    it('Williams %R', () => expectClose(plotValues(run('willr'), 'r'), golden.willr14));
    it('OBV', () => expectClose(plotValues(run('obv'), 'obv'), golden.obv, 4));
    it('MFI', () => expectClose(plotValues(run('mfi'), 'mfi'), golden.mfi14));
});

describe('RSI matches the published Wilder example', () => {
    // Closes and RSI(14) from StockCharts' RSI worksheet.
    const closes = [44.3389, 44.0902, 44.1497, 43.6124, 44.3278, 44.8264, 45.0955, 45.4245, 45.8433, 46.0826, 45.8931, 46.0328, 45.614, 46.282, 46.282, 46.0028, 46.0328, 46.4116, 46.2222, 45.6439, 46.2122, 46.2521, 45.7137, 46.4515, 45.7835, 45.3548, 44.0288, 44.1783, 44.2181, 44.5672, 43.4205, 42.6628, 43.1314];
    const expected = [70.53, 66.32, 66.55, 69.41, 66.36, 57.97, 62.93, 63.26, 56.06, 62.38, 54.71, 50.42, 39.99, 41.46, 41.87, 45.46, 37.3, 33.08, 37.77];
    it('gives the same values', () => {
        const b = closes.map((c, i) => ({ time: i * 86400, open: c, high: c, low: c, close: c }));
        const r = plotValues(INDICATOR_BY_ID.rsi.compute(b, defaultInputs(INDICATOR_BY_ID.rsi), ctx), 'rsi');
        expected.forEach((e, k) => expect(r[14 + k]).toBeCloseTo(e, 1));
    });
});

describe('every indicator', () => {
    it.each(INDICATORS.map((d) => [d.id]))('%s computes without errors and returns every plot', (id) => {
        const def = INDICATOR_BY_ID[id];
        const r = def.compute(bars, defaultInputs(def), ctx);
        for (const p of def.plots) {
            const v = plotValues(r, p.id);
            // Plots drawn ahead of price (Ichimoku leading spans) have extra values past the last bar.
            expect(v.length).toBeGreaterThanOrEqual(bars.length);
            if (v.length > bars.length) expect(id).toBe('ichimoku');
            expect(v.some((x) => isFinite(x))).toBe(true);
        }
    });
});

describe('math helpers', () => {
    it('Ichimoku leading spans reach 25 bars past the last bar', () => {
        const r = run('ichimoku');
        expect(plotValues(r, 'spanA')).toHaveLength(bars.length + 25);
        expect(isFinite(plotValues(r, 'spanB')[bars.length + 24])).toBe(true);
    });
    it('sum skips windows with missing values', () => {
        expect(sum([1, NaN, 2, 3, 4], 2).map((x) => (isNaN(x) ? null : x))).toEqual([null, null, null, 5, 7]);
    });
    it('sma restarts after a gap and ema seeds with the sma', () => {
        expect(sma([1, 2, 3, NaN, 5, 6], 2).map((x) => (isNaN(x) ? null : x))).toEqual([null, 1.5, 2.5, null, null, 5.5]);
        expect(ema([2, 4, 6], 2)[1]).toBe(3);
    });
    it('session days follow the exchange time zone', () => {
        const t = Date.UTC(2026, 11, 19, 3, 0) / 1000; // 22:00 on the 18th in New York
        expect(dayKey(t, 'UTC')).toBe('2026-12-19');
        expect(dayKey(t, 'America/New_York')).toBe('2026-12-18');
    });
});

describe('highest and lowest', () => {
    it('match a plain window scan, including gaps', () => {
        const v = Array.from({ length: 400 }, (_, i) => (i % 37 === 5 ? NaN : Math.sin(i * 1.7) * 100 + (i % 13)));
        for (const n of [1, 2, 7, 30]) {
            const hi = highest(v, n);
            const lo = lowest(v, n);
            for (let i = 0; i < v.length; i++) {
                const w = i >= n - 1 ? v.slice(i - n + 1, i + 1) : [NaN];
                const h = w.some((x) => isNaN(x)) ? NaN : Math.max(...w);
                const l = w.some((x) => isNaN(x)) ? NaN : Math.min(...w);
                expect(Object.is(hi[i], h) || hi[i] === h, `hi ${n} ${i}`).toBe(true);
                expect(Object.is(lo[i], l) || lo[i] === l, `lo ${n} ${i}`).toBe(true);
            }
        }
    });
});

describe('your own indicators', () => {
    it('adds one to the catalog, replaces it by id and removes it', async () => {
        const { INDICATORS, INDICATOR_BY_ID, registerIndicator, unregisterIndicator } = await import('./catalog');
        const before = INDICATORS.length;
        const def = {
            id: 'midpoint',
            name: 'Midpoint',
            shortName: 'MID',
            category: 'Other' as const,
            overlay: true,
            inputs: [],
            plots: [{ id: 'mid', title: 'Mid', kind: 'line' as const, color: '#888' }],
            compute: (bars: { high: number; low: number }[]) => ({ mid: bars.map((b) => (b.high + b.low) / 2) }),
        };
        registerIndicator(def as never);
        expect(INDICATORS.length).toBe(before + 1);
        expect(INDICATOR_BY_ID.midpoint.name).toBe('Midpoint');
        registerIndicator({ ...def, name: 'Middle' } as never);
        expect(INDICATORS.length).toBe(before + 1);
        expect(INDICATOR_BY_ID.midpoint.name).toBe('Middle');
        unregisterIndicator('midpoint');
        expect(INDICATORS.length).toBe(before);
        expect(INDICATOR_BY_ID.midpoint).toBeUndefined();
        expect(() => registerIndicator({ id: '', name: 'x' } as never)).toThrow();
    });
});
