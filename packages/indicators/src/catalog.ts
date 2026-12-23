import type { Bar } from '@finmates/charts-core';
import {
    change, ema, highest, lowest, maByType, nan, rma, sma, source, stdev, sum, trueRange, wma, zip,
    type Source, type Values, SOURCES,
} from './math';
import type { IndicatorDefinition, InputDef, InputValue } from './types';
import { dayKey } from './session';

const C = {
    blue: '#2962ff',
    orange: '#ff9800',
    purple: '#7e57c2',
    teal: '#26a69a',
    red: '#ef5350',
    green: '#4caf50',
    yellow: '#fbc02d',
    pink: '#e91e63',
    cyan: '#00bcd4',
    grey: '#787b86',
};

const len = (id = 'length', def = 14, label = 'Length'): InputDef => ({ id, label, type: 'int', default: def, min: 1, max: 1000, step: 1, lookback: true });
const num = (id: string, label: string, def: number, step = 0.1, min = 0): InputDef => ({ id, label, type: 'float', default: def, step, min });
const src = (def: Source = 'close'): InputDef => ({ id: 'source', label: 'Source', type: 'source', default: def, options: SOURCES });
const maType = (def = 'SMA'): InputDef => ({ id: 'maType', label: 'Smoothing', type: 'select', default: def, options: ['SMA', 'EMA', 'WMA', 'RMA'] });

const n = (i: Record<string, InputValue>, k: string) => Number(i[k]);
const s = (i: Record<string, InputValue>, k: string) => String(i[k]);

function rsiOf(v: Values, length: number): Values {
    const ch = change(v);
    const up = rma(ch.map((x) => (isNaN(x) ? NaN : Math.max(x, 0))), length);
    const down = rma(ch.map((x) => (isNaN(x) ? NaN : -Math.min(x, 0))), length);
    return up.map((u, k) => {
        const d = down[k];
        if (isNaN(u) || isNaN(d)) return NaN;
        if (d === 0) return 100;
        if (u === 0) return 0;
        return 100 - 100 / (1 + u / d);
    });
}

function atrOf(bars: Bar[], length: number): Values {
    return rma(trueRange(bars), length);
}

/** Moves values by `by` bars; a forward shift adds bars past the end (the Ichimoku cloud ahead of price). */
function shift(v: Values, by: number): Values {
    const out = nan(v.length + Math.max(0, by));
    for (let i = 0; i < v.length; i++) {
        const j = i - by;
        if (j >= 0 && j < v.length) out[i] = v[j];
    }
    for (let i = v.length; i < out.length; i++) {
        const j = i - by;
        if (j >= 0 && j < v.length) out[i] = v[j];
    }
    return out;
}

const ma = (id: string, name: string, f: (v: Values, l: number) => Values, def = 20, color = C.blue): IndicatorDefinition => ({
    id,
    name,
    shortName: id.toUpperCase(),
    category: 'Moving averages',
    overlay: true,
    inputs: [len('length', def), src()],
    plots: [{ id: 'ma', title: id.toUpperCase(), kind: 'line', color, lineWidth: 1.5 }],
    compute: (bars, i) => ({ ma: f(source(bars, s(i, 'source') as Source), n(i, 'length')) }),
});

export const INDICATORS: IndicatorDefinition[] = [
    ma('sma', 'Moving Average Simple', sma),
    ma('ema', 'Moving Average Exponential', ema, 20, C.orange),
    ma('wma', 'Moving Average Weighted', wma, 20, C.purple),
    {
        id: 'vwma',
        name: 'Volume Weighted Moving Average',
        shortName: 'VWMA',
        category: 'Moving averages',
        overlay: true,
        inputs: [len('length', 20), src()],
        plots: [{ id: 'ma', title: 'VWMA', kind: 'line', color: C.teal, lineWidth: 1.5 }],
        compute: (bars, i) => {
            const v = source(bars, s(i, 'source') as Source);
            const vol = source(bars, 'volume');
            const l = n(i, 'length');
            return { ma: zip(sum(zip(v, vol, (a, b) => a * b), l), sum(vol, l), (a, b) => (b ? a / b : NaN)) };
        },
    },
    {
        id: 'hma',
        name: 'Hull Moving Average',
        shortName: 'HMA',
        category: 'Moving averages',
        overlay: true,
        inputs: [len('length', 9), src()],
        plots: [{ id: 'ma', title: 'HMA', kind: 'line', color: C.cyan, lineWidth: 1.5 }],
        compute: (bars, i) => {
            const v = source(bars, s(i, 'source') as Source);
            const l = n(i, 'length');
            const diff = zip(wma(v, Math.max(1, Math.floor(l / 2))), wma(v, l), (a, b) => 2 * a - b);
            return { ma: wma(diff, Math.max(1, Math.round(Math.sqrt(l)))) };
        },
    },
    {
        id: 'vwap',
        name: 'VWAP (session)',
        shortName: 'VWAP',
        category: 'Volume',
        overlay: true,
        inputs: [src('hlc3')],
        plots: [{ id: 'vwap', title: 'VWAP', kind: 'line', color: C.pink, lineWidth: 1.5 }],
        compute: (bars, i, ctx) => {
            const v = source(bars, s(i, 'source') as Source);
            const out = nan(bars.length);
            let pv = 0;
            let vv = 0;
            let day = '';
            bars.forEach((b, k) => {
                const d = dayKey(b.time, ctx.timeZone);
                if (d !== day) {
                    day = d;
                    pv = 0;
                    vv = 0;
                }
                const vol = b.volume ?? 0;
                pv += v[k] * vol;
                vv += vol;
                out[k] = vv ? pv / vv : v[k];
            });
            return { vwap: out };
        },
    },
    {
        id: 'bb',
        name: 'Bollinger Bands',
        shortName: 'BB',
        category: 'Volatility',
        overlay: true,
        inputs: [len('length', 20), src(), num('mult', 'StdDev', 2)],
        plots: [
            { id: 'basis', title: 'Basis', kind: 'line', color: C.red, lineWidth: 1 },
            { id: 'upper', title: 'Upper', kind: 'line', color: C.blue, lineWidth: 1 },
            { id: 'lower', title: 'Lower', kind: 'line', color: C.blue, lineWidth: 1 },
        ],
        fills: [{ id: 'bg', title: 'Background', from: 'upper', to: 'lower', color: 'rgba(41,98,255,0.06)' }],
        compute: (bars, i) => {
            const v = source(bars, s(i, 'source') as Source);
            const l = n(i, 'length');
            const basis = sma(v, l);
            const dev = stdev(v, l).map((x) => x * n(i, 'mult'));
            return { basis, upper: zip(basis, dev, (a, b) => a + b), lower: zip(basis, dev, (a, b) => a - b) };
        },
    },
    {
        id: 'kc',
        name: 'Keltner Channels',
        shortName: 'KC',
        category: 'Volatility',
        overlay: true,
        inputs: [len('length', 20), num('mult', 'Multiplier', 2), len('atrLength', 10, 'ATR length')],
        plots: [
            { id: 'basis', title: 'Basis', kind: 'line', color: C.blue, lineWidth: 1 },
            { id: 'upper', title: 'Upper', kind: 'line', color: C.blue, lineWidth: 1 },
            { id: 'lower', title: 'Lower', kind: 'line', color: C.blue, lineWidth: 1 },
        ],
        fills: [{ id: 'bg', title: 'Background', from: 'upper', to: 'lower', color: 'rgba(41,98,255,0.05)' }],
        compute: (bars, i) => {
            const basis = ema(source(bars, 'close'), n(i, 'length'));
            const atr = atrOf(bars, n(i, 'atrLength'));
            const m = n(i, 'mult');
            return { basis, upper: zip(basis, atr, (a, b) => a + m * b), lower: zip(basis, atr, (a, b) => a - m * b) };
        },
    },
    {
        id: 'dc',
        name: 'Donchian Channels',
        shortName: 'DC',
        category: 'Volatility',
        overlay: true,
        inputs: [len('length', 20)],
        plots: [
            { id: 'upper', title: 'Upper', kind: 'line', color: C.blue, lineWidth: 1 },
            { id: 'basis', title: 'Basis', kind: 'line', color: C.orange, lineWidth: 1 },
            { id: 'lower', title: 'Lower', kind: 'line', color: C.blue, lineWidth: 1 },
        ],
        fills: [{ id: 'bg', title: 'Background', from: 'upper', to: 'lower', color: 'rgba(41,98,255,0.05)' }],
        compute: (bars, i) => {
            const upper = highest(source(bars, 'high'), n(i, 'length'));
            const lower = lowest(source(bars, 'low'), n(i, 'length'));
            return { upper, lower, basis: zip(upper, lower, (a, b) => (a + b) / 2) };
        },
    },
    {
        id: 'env',
        name: 'Envelope',
        shortName: 'Env',
        category: 'Trend',
        overlay: true,
        inputs: [len('length', 20), num('percent', 'Percent', 10, 0.5), src()],
        plots: [
            { id: 'basis', title: 'Basis', kind: 'line', color: C.orange, lineWidth: 1 },
            { id: 'upper', title: 'Upper', kind: 'line', color: C.blue, lineWidth: 1 },
            { id: 'lower', title: 'Lower', kind: 'line', color: C.blue, lineWidth: 1 },
        ],
        compute: (bars, i) => {
            const basis = sma(source(bars, s(i, 'source') as Source), n(i, 'length'));
            const k = n(i, 'percent') / 100;
            return { basis, upper: basis.map((x) => x * (1 + k)), lower: basis.map((x) => x * (1 - k)) };
        },
    },
    {
        id: 'ichimoku',
        name: 'Ichimoku Cloud',
        shortName: 'Ichimoku',
        category: 'Trend',
        overlay: true,
        inputs: [len('conversion', 9, 'Conversion line'), len('base', 26, 'Base line'), len('spanB', 52, 'Leading span B'), len('displacement', 26, 'Lagging span')],
        plots: [
            { id: 'conversion', title: 'Conversion', kind: 'line', color: C.blue, lineWidth: 1 },
            { id: 'base', title: 'Base', kind: 'line', color: '#b71c1c', lineWidth: 1 },
            { id: 'lagging', title: 'Lagging span', kind: 'line', color: '#43a047', lineWidth: 1 },
            { id: 'spanA', title: 'Leading span A', kind: 'line', color: '#a5d6a7', lineWidth: 1 },
            { id: 'spanB', title: 'Leading span B', kind: 'line', color: '#ef9a9a', lineWidth: 1 },
        ],
        fills: [{ id: 'cloud', title: 'Cloud', from: 'spanA', to: 'spanB', color: 'rgba(67,160,71,0.12)', colorBelow: 'rgba(244,67,54,0.12)' }],
        compute: (bars, i) => {
            const hi = source(bars, 'high');
            const lo = source(bars, 'low');
            const mid = (l: number) => zip(highest(hi, l), lowest(lo, l), (a, b) => (a + b) / 2);
            const conversion = mid(n(i, 'conversion'));
            const base = mid(n(i, 'base'));
            const d = n(i, 'displacement') - 1;
            return {
                conversion,
                base,
                lagging: shift(source(bars, 'close'), -d),
                spanA: shift(zip(conversion, base, (a, b) => (a + b) / 2), d),
                spanB: shift(mid(n(i, 'spanB')), d),
            };
        },
    },
    {
        id: 'supertrend',
        name: 'SuperTrend',
        shortName: 'SuperTrend',
        category: 'Trend',
        overlay: true,
        inputs: [len('atrLength', 10, 'ATR length'), num('factor', 'Factor', 3)],
        plots: [{ id: 'trend', title: 'SuperTrend', kind: 'line', color: C.green, lineWidth: 2 }],
        compute: (bars, i) => {
            const atr = atrOf(bars, n(i, 'atrLength'));
            const f = n(i, 'factor');
            const out = nan(bars.length);
            const colors: (string | undefined)[] = new Array(bars.length);
            let up = NaN;
            let dn = NaN;
            let dir = 1;
            for (let k = 0; k < bars.length; k++) {
                if (isNaN(atr[k])) continue;
                const hl2 = (bars[k].high + bars[k].low) / 2;
                const pc = k > 0 ? bars[k - 1].close : bars[k].close;
                let u = hl2 - f * atr[k];
                let d = hl2 + f * atr[k];
                if (!isNaN(up) && pc > up) u = Math.max(u, up);
                if (!isNaN(dn) && pc < dn) d = Math.min(d, dn);
                const c = bars[k].close;
                if (dir === -1 && !isNaN(dn) && c > dn) dir = 1;
                else if (dir === 1 && !isNaN(up) && c < up) dir = -1;
                up = u;
                dn = d;
                out[k] = dir === 1 ? u : d;
                colors[k] = dir === 1 ? C.green : C.red;
            }
            return { trend: out, colors: { trend: colors } };
        },
    },
    {
        id: 'psar',
        name: 'Parabolic SAR',
        shortName: 'SAR',
        category: 'Trend',
        overlay: true,
        inputs: [num('start', 'Start', 0.02, 0.01), num('increment', 'Increment', 0.02, 0.01), num('max', 'Maximum', 0.2, 0.01)],
        plots: [{ id: 'sar', title: 'SAR', kind: 'dots', color: C.blue, lineWidth: 2 }],
        compute: (bars, i) => {
            const out = nan(bars.length);
            if (bars.length < 2) return { sar: out };
            const start = n(i, 'start');
            const inc = n(i, 'increment');
            const max = n(i, 'max');
            let long = bars[1].close >= bars[0].close;
            let af = start;
            let ep = long ? bars[0].high : bars[0].low;
            let sar = long ? bars[0].low : bars[0].high;
            for (let k = 1; k < bars.length; k++) {
                const b = bars[k];
                sar = sar + af * (ep - sar);
                if (long) {
                    sar = Math.min(sar, bars[k - 1].low, bars[Math.max(0, k - 2)].low);
                    if (b.low < sar) {
                        long = false;
                        sar = ep;
                        ep = b.low;
                        af = start;
                    } else if (b.high > ep) {
                        ep = b.high;
                        af = Math.min(max, af + inc);
                    }
                } else {
                    sar = Math.max(sar, bars[k - 1].high, bars[Math.max(0, k - 2)].high);
                    if (b.high > sar) {
                        long = true;
                        sar = ep;
                        ep = b.high;
                        af = start;
                    } else if (b.low < ep) {
                        ep = b.low;
                        af = Math.min(max, af + inc);
                    }
                }
                out[k] = sar;
            }
            return { sar: out };
        },
    },
    {
        id: 'linreg',
        name: 'Linear Regression Curve',
        shortName: 'LinReg',
        category: 'Trend',
        overlay: true,
        inputs: [len('length', 100), src()],
        plots: [{ id: 'lr', title: 'LinReg', kind: 'line', color: C.orange, lineWidth: 1.5 }],
        compute: (bars, i) => {
            const v = source(bars, s(i, 'source') as Source);
            const l = n(i, 'length');
            const out = nan(v.length);
            const sx = (l * (l - 1)) / 2;
            const sxx = ((l - 1) * l * (2 * l - 1)) / 6;
            for (let k = l - 1; k < v.length; k++) {
                let sy = 0;
                let sxy = 0;
                for (let j = 0; j < l; j++) {
                    const y = v[k - l + 1 + j];
                    sy += y;
                    sxy += j * y;
                }
                const slope = (l * sxy - sx * sy) / (l * sxx - sx * sx);
                const icpt = (sy - slope * sx) / l;
                out[k] = icpt + slope * (l - 1);
            }
            return { lr: out };
        },
    },
    // ---------- own pane ----------
    {
        id: 'volume',
        name: 'Volume',
        shortName: 'Vol',
        category: 'Volume',
        overlay: false,
        inputs: [len('maLength', 20, 'MA length')],
        plots: [
            { id: 'volume', title: 'Volume', kind: 'histogram', color: C.teal },
            { id: 'ma', title: 'Volume MA', kind: 'line', color: C.blue, lineWidth: 1 },
        ],
        precision: 0,
        compute: (bars, i) => {
            const vol = source(bars, 'volume');
            const colors = bars.map((b) => (b.close >= b.open ? 'rgba(38,166,154,0.6)' : 'rgba(239,83,80,0.6)'));
            return { volume: vol, ma: sma(vol, n(i, 'maLength')), colors: { volume: colors } };
        },
    },
    {
        id: 'rsi',
        name: 'Relative Strength Index',
        shortName: 'RSI',
        category: 'Momentum',
        overlay: false,
        inputs: [len('length', 14), src()],
        plots: [{ id: 'rsi', title: 'RSI', kind: 'line', color: C.purple, lineWidth: 1.5 }],
        levels: [
            { value: 70, title: 'Overbought', color: C.grey, lineStyle: 'dashed' },
            { value: 50, title: 'Middle', color: 'rgba(120,123,134,0.5)', lineStyle: 'dotted' },
            { value: 30, title: 'Oversold', color: C.grey, lineStyle: 'dashed' },
        ],
        range: { min: 0, max: 100 },
        precision: 2,
        compute: (bars, i) => ({ rsi: rsiOf(source(bars, s(i, 'source') as Source), n(i, 'length')) }),
    },
    {
        id: 'macd',
        name: 'MACD',
        shortName: 'MACD',
        category: 'Momentum',
        overlay: false,
        inputs: [len('fast', 12, 'Fast length'), len('slow', 26, 'Slow length'), len('signal', 9, 'Signal smoothing'), src()],
        plots: [
            { id: 'hist', title: 'Histogram', kind: 'histogram', color: C.teal },
            { id: 'macd', title: 'MACD', kind: 'line', color: C.blue, lineWidth: 1.5 },
            { id: 'signal', title: 'Signal', kind: 'line', color: C.orange, lineWidth: 1.5 },
        ],
        compute: (bars, i) => {
            const v = source(bars, s(i, 'source') as Source);
            const macd = zip(ema(v, n(i, 'fast')), ema(v, n(i, 'slow')), (a, b) => a - b);
            const signal = ema(macd, n(i, 'signal'));
            const hist = zip(macd, signal, (a, b) => a - b);
            const colors = hist.map((h, k) => {
                if (isNaN(h)) return undefined;
                const rising = k > 0 && !isNaN(hist[k - 1]) && h > hist[k - 1];
                return h >= 0 ? (rising ? '#26a69a' : '#b2dfdb') : rising ? '#ffcdd2' : '#ff5252';
            });
            return { macd, signal, hist, colors: { hist: colors } };
        },
    },
    {
        id: 'stoch',
        name: 'Stochastic',
        shortName: 'Stoch',
        category: 'Momentum',
        overlay: false,
        inputs: [len('kLength', 14, '%K length'), len('kSmooth', 1, '%K smoothing'), len('dSmooth', 3, '%D smoothing')],
        plots: [
            { id: 'k', title: '%K', kind: 'line', color: C.blue, lineWidth: 1.5 },
            { id: 'd', title: '%D', kind: 'line', color: C.orange, lineWidth: 1.5 },
        ],
        levels: [
            { value: 80, title: 'Upper', color: C.grey, lineStyle: 'dashed' },
            { value: 20, title: 'Lower', color: C.grey, lineStyle: 'dashed' },
        ],
        range: { min: 0, max: 100 },
        compute: (bars, i) => {
            const l = n(i, 'kLength');
            const hh = highest(source(bars, 'high'), l);
            const ll = lowest(source(bars, 'low'), l);
            const raw = bars.map((b, k) => (hh[k] - ll[k] ? (100 * (b.close - ll[k])) / (hh[k] - ll[k]) : 50));
            const kk = sma(raw.map((x, k) => (isNaN(hh[k]) ? NaN : x)), n(i, 'kSmooth'));
            return { k: kk, d: sma(kk, n(i, 'dSmooth')) };
        },
    },
    {
        id: 'stochrsi',
        name: 'Stochastic RSI',
        shortName: 'Stoch RSI',
        category: 'Momentum',
        overlay: false,
        inputs: [len('kSmooth', 3, 'K'), len('dSmooth', 3, 'D'), len('rsiLength', 14, 'RSI length'), len('stochLength', 14, 'Stochastic length'), src()],
        plots: [
            { id: 'k', title: 'K', kind: 'line', color: C.blue, lineWidth: 1.5 },
            { id: 'd', title: 'D', kind: 'line', color: C.orange, lineWidth: 1.5 },
        ],
        levels: [
            { value: 80, title: 'Upper', color: C.grey, lineStyle: 'dashed' },
            { value: 20, title: 'Lower', color: C.grey, lineStyle: 'dashed' },
        ],
        range: { min: 0, max: 100 },
        compute: (bars, i) => {
            const r = rsiOf(source(bars, s(i, 'source') as Source), n(i, 'rsiLength'));
            const l = n(i, 'stochLength');
            const hh = highest(r, l);
            const ll = lowest(r, l);
            const raw = r.map((x, k) => (isNaN(hh[k]) || isNaN(ll[k]) ? NaN : hh[k] - ll[k] ? (100 * (x - ll[k])) / (hh[k] - ll[k]) : 0));
            const k = sma(raw, n(i, 'kSmooth'));
            return { k, d: sma(k, n(i, 'dSmooth')) };
        },
    },
    {
        id: 'cci',
        name: 'Commodity Channel Index',
        shortName: 'CCI',
        category: 'Momentum',
        overlay: false,
        inputs: [len('length', 20), src('hlc3')],
        plots: [{ id: 'cci', title: 'CCI', kind: 'line', color: C.blue, lineWidth: 1.5 }],
        levels: [
            { value: 100, title: 'Upper', color: C.grey, lineStyle: 'dashed' },
            { value: 0, title: 'Middle', color: 'rgba(120,123,134,0.5)', lineStyle: 'dotted' },
            { value: -100, title: 'Lower', color: C.grey, lineStyle: 'dashed' },
        ],
        compute: (bars, i) => {
            const v = source(bars, s(i, 'source') as Source);
            const l = n(i, 'length');
            const m = sma(v, l);
            const out = nan(v.length);
            for (let k = l - 1; k < v.length; k++) {
                let dev = 0;
                for (let j = 0; j < l; j++) dev += Math.abs(v[k - j] - m[k]);
                dev /= l;
                out[k] = dev ? (v[k] - m[k]) / (0.015 * dev) : 0;
            }
            return { cci: out };
        },
    },
    {
        id: 'mfi',
        name: 'Money Flow Index',
        shortName: 'MFI',
        category: 'Volume',
        overlay: false,
        inputs: [len('length', 14)],
        plots: [{ id: 'mfi', title: 'MFI', kind: 'line', color: C.purple, lineWidth: 1.5 }],
        levels: [
            { value: 80, title: 'Overbought', color: C.grey, lineStyle: 'dashed' },
            { value: 20, title: 'Oversold', color: C.grey, lineStyle: 'dashed' },
        ],
        range: { min: 0, max: 100 },
        compute: (bars, i) => {
            const tp = source(bars, 'hlc3');
            const pos = tp.map((x, k) => (k === 0 ? NaN : x > tp[k - 1] ? x * (bars[k].volume ?? 0) : 0));
            const neg = tp.map((x, k) => (k === 0 ? NaN : x < tp[k - 1] ? x * (bars[k].volume ?? 0) : 0));
            const l = n(i, 'length');
            return { mfi: zip(sum(pos, l), sum(neg, l), (p, q) => (isNaN(p) ? NaN : q === 0 ? 100 : 100 - 100 / (1 + p / q))) };
        },
    },
    {
        id: 'willr',
        name: 'Williams %R',
        shortName: '%R',
        category: 'Momentum',
        overlay: false,
        inputs: [len('length', 14)],
        plots: [{ id: 'r', title: '%R', kind: 'line', color: C.purple, lineWidth: 1.5 }],
        levels: [
            { value: -20, title: 'Upper', color: C.grey, lineStyle: 'dashed' },
            { value: -80, title: 'Lower', color: C.grey, lineStyle: 'dashed' },
        ],
        range: { min: -100, max: 0 },
        compute: (bars, i) => {
            const l = n(i, 'length');
            const hh = highest(source(bars, 'high'), l);
            const ll = lowest(source(bars, 'low'), l);
            return { r: bars.map((b, k) => (hh[k] - ll[k] ? (-100 * (hh[k] - b.close)) / (hh[k] - ll[k]) : isNaN(hh[k]) ? NaN : 0)) };
        },
    },
    {
        id: 'adx',
        name: 'Directional Movement Index',
        shortName: 'DMI',
        category: 'Trend',
        overlay: false,
        inputs: [len('length', 14, 'DI length'), len('adxSmoothing', 14, 'ADX smoothing')],
        plots: [
            { id: 'adx', title: 'ADX', kind: 'line', color: C.red, lineWidth: 1.5 },
            { id: 'plus', title: '+DI', kind: 'line', color: C.blue, lineWidth: 1 },
            { id: 'minus', title: '-DI', kind: 'line', color: C.orange, lineWidth: 1 },
        ],
        compute: (bars, i) => {
            const l = n(i, 'length');
            const plusDM: Values = [NaN];
            const minusDM: Values = [NaN];
            for (let k = 1; k < bars.length; k++) {
                const up = bars[k].high - bars[k - 1].high;
                const down = bars[k - 1].low - bars[k].low;
                plusDM.push(up > down && up > 0 ? up : 0);
                minusDM.push(down > up && down > 0 ? down : 0);
            }
            const tr = rma([NaN, ...trueRange(bars).slice(1)], l);
            const plus = zip(rma(plusDM, l), tr, (a, b) => (100 * a) / b);
            const minus = zip(rma(minusDM, l), tr, (a, b) => (100 * a) / b);
            const dx = zip(plus, minus, (a, b) => (Math.abs(a - b) / (a + b === 0 ? 1 : a + b)) * 100);
            return { adx: rma(dx, n(i, 'adxSmoothing')), plus, minus };
        },
    },
    {
        id: 'atr',
        name: 'Average True Range',
        shortName: 'ATR',
        category: 'Volatility',
        overlay: false,
        inputs: [len('length', 14), maType('RMA')],
        plots: [{ id: 'atr', title: 'ATR', kind: 'line', color: C.red, lineWidth: 1.5 }],
        compute: (bars, i) => ({ atr: maByType(trueRange(bars), n(i, 'length'), s(i, 'maType')) }),
    },
    {
        id: 'obv',
        name: 'On Balance Volume',
        shortName: 'OBV',
        category: 'Volume',
        overlay: false,
        inputs: [],
        plots: [{ id: 'obv', title: 'OBV', kind: 'line', color: C.blue, lineWidth: 1.5 }],
        precision: 0,
        cumulative: true,
        compute: (bars) => {
            let acc = 0;
            return {
                obv: bars.map((b, k) => {
                    if (k > 0) {
                        const v = b.volume ?? 0;
                        if (b.close > bars[k - 1].close) acc += v;
                        else if (b.close < bars[k - 1].close) acc -= v;
                    }
                    return acc;
                }),
            };
        },
    },
    {
        id: 'roc',
        name: 'Rate Of Change',
        shortName: 'ROC',
        category: 'Momentum',
        overlay: false,
        inputs: [len('length', 9), src()],
        plots: [{ id: 'roc', title: 'ROC', kind: 'line', color: C.blue, lineWidth: 1.5 }],
        levels: [{ value: 0, title: 'Zero', color: C.grey, lineStyle: 'dotted' }],
        compute: (bars, i) => {
            const v = source(bars, s(i, 'source') as Source);
            const l = n(i, 'length');
            return { roc: v.map((x, k) => (k >= l && v[k - l] ? (100 * (x - v[k - l])) / v[k - l] : NaN)) };
        },
    },
    {
        id: 'mom',
        name: 'Momentum',
        shortName: 'Mom',
        category: 'Momentum',
        overlay: false,
        inputs: [len('length', 10), src()],
        plots: [{ id: 'mom', title: 'Momentum', kind: 'line', color: C.blue, lineWidth: 1.5 }],
        levels: [{ value: 0, title: 'Zero', color: C.grey, lineStyle: 'dotted' }],
        compute: (bars, i) => ({ mom: change(source(bars, s(i, 'source') as Source), n(i, 'length')) }),
    },
    {
        id: 'aroon',
        name: 'Aroon',
        shortName: 'Aroon',
        category: 'Trend',
        overlay: false,
        inputs: [len('length', 14)],
        plots: [
            { id: 'up', title: 'Aroon Up', kind: 'line', color: C.orange, lineWidth: 1.5 },
            { id: 'down', title: 'Aroon Down', kind: 'line', color: C.blue, lineWidth: 1.5 },
        ],
        range: { min: 0, max: 100 },
        compute: (bars, i) => {
            const l = n(i, 'length');
            const up = nan(bars.length);
            const down = nan(bars.length);
            for (let k = l; k < bars.length; k++) {
                let hi = k;
                let lo = k;
                for (let j = k - l; j <= k; j++) {
                    if (bars[j].high >= bars[hi].high) hi = j;
                    if (bars[j].low <= bars[lo].low) lo = j;
                }
                up[k] = (100 * (l - (k - hi))) / l;
                down[k] = (100 * (l - (k - lo))) / l;
            }
            return { up, down };
        },
    },
    {
        id: 'cmf',
        name: 'Chaikin Money Flow',
        shortName: 'CMF',
        category: 'Volume',
        overlay: false,
        inputs: [len('length', 20)],
        plots: [{ id: 'cmf', title: 'CMF', kind: 'line', color: C.green, lineWidth: 1.5 }],
        levels: [{ value: 0, title: 'Zero', color: C.grey, lineStyle: 'dotted' }],
        precision: 3,
        compute: (bars, i) => {
            const mfv = bars.map((b) => (b.high - b.low ? ((b.close - b.low - (b.high - b.close)) / (b.high - b.low)) * (b.volume ?? 0) : 0));
            const l = n(i, 'length');
            return { cmf: zip(sum(mfv, l), sum(source(bars, 'volume'), l), (a, b) => (b ? a / b : 0)) };
        },
    },
    {
        id: 'stdev',
        name: 'Standard Deviation',
        shortName: 'StdDev',
        category: 'Volatility',
        overlay: false,
        inputs: [len('length', 20), src()],
        plots: [{ id: 'sd', title: 'StdDev', kind: 'line', color: C.blue, lineWidth: 1.5 }],
        compute: (bars, i) => ({ sd: stdev(source(bars, s(i, 'source') as Source), n(i, 'length')) }),
    },
    {
        id: 'hv',
        name: 'Historical Volatility',
        shortName: 'HV',
        category: 'Volatility',
        overlay: false,
        plots: [{ id: 'hv', title: 'HV', kind: 'line', color: C.blue, lineWidth: 1.5 }],
        inputs: [len('length', 10), { id: 'periods', label: 'Trading days per year', type: 'int', default: 365, min: 1, max: 366, step: 1 }],
        compute: (bars, i, ctx) => {
            const r = bars.map((b, k) => (k > 0 ? Math.log(b.close / bars[k - 1].close) : NaN));
            const barsPerDay = ctx.interval >= 86400 ? 86400 / ctx.interval : 86400 / Math.max(60, ctx.interval);
            const annual = Math.sqrt(n(i, 'periods') * barsPerDay);
            return { hv: stdev(r, n(i, 'length')).map((x) => x * 100 * annual) };
        },
    },
    {
        id: 'ao',
        name: 'Awesome Oscillator',
        shortName: 'AO',
        category: 'Momentum',
        overlay: false,
        inputs: [],
        plots: [{ id: 'ao', title: 'AO', kind: 'histogram', color: C.teal }],
        compute: (bars) => {
            const hl2 = source(bars, 'hl2');
            const ao = zip(sma(hl2, 5), sma(hl2, 34), (a, b) => a - b);
            const colors = ao.map((x, k) => (k > 0 && x >= ao[k - 1] ? '#26a69a' : '#ef5350'));
            return { ao, colors: { ao: colors } };
        },
    },
    {
        id: 'trix',
        name: 'TRIX',
        shortName: 'TRIX',
        category: 'Momentum',
        overlay: false,
        inputs: [len('length', 18)],
        plots: [{ id: 'trix', title: 'TRIX', kind: 'line', color: C.red, lineWidth: 1.5 }],
        levels: [{ value: 0, title: 'Zero', color: C.grey, lineStyle: 'dotted' }],
        precision: 4,
        compute: (bars, i) => {
            const l = n(i, 'length');
            const e = ema(ema(ema(bars.map((b) => Math.log(b.close)), l), l), l);
            return { trix: change(e).map((x) => x * 10000) };
        },
    },
];

export const INDICATOR_BY_ID: Record<string, IndicatorDefinition> = Object.fromEntries(INDICATORS.map((d) => [d.id, d]));

/**
 * Adds your own indicator to the catalog (or replaces one with the same id). It then shows in the indicator
 * picker, can be added with `indicators.add(id)` and is saved and restored like the built-in ones.
 */
export function registerIndicator(def: IndicatorDefinition): void {
    if (!def.id || !def.name || typeof def.compute !== 'function') throw new Error('An indicator needs an id, a name and a compute function');
    const i = INDICATORS.findIndex((d) => d.id === def.id);
    if (i >= 0) INDICATORS[i] = def;
    else INDICATORS.push(def);
    INDICATOR_BY_ID[def.id] = def;
}

/** Removes an indicator added with registerIndicator. */
export function unregisterIndicator(id: string): void {
    const i = INDICATORS.findIndex((d) => d.id === id);
    if (i >= 0) INDICATORS.splice(i, 1);
    delete INDICATOR_BY_ID[id];
}
