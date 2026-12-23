import type { Bar } from '@finmates/charts-core';

/** Series values are plain number arrays aligned with the bars; NaN = no value yet. */
export type Values = number[];

export type Source = 'close' | 'open' | 'high' | 'low' | 'hl2' | 'hlc3' | 'ohlc4' | 'volume';

export const SOURCES: Source[] = ['close', 'open', 'high', 'low', 'hl2', 'hlc3', 'ohlc4'];

export function source(bars: Bar[], src: Source): Values {
    switch (src) {
        case 'open': return bars.map((b) => b.open);
        case 'high': return bars.map((b) => b.high);
        case 'low': return bars.map((b) => b.low);
        case 'hl2': return bars.map((b) => (b.high + b.low) / 2);
        case 'hlc3': return bars.map((b) => (b.high + b.low + b.close) / 3);
        case 'ohlc4': return bars.map((b) => (b.open + b.high + b.low + b.close) / 4);
        case 'volume': return bars.map((b) => b.volume ?? 0);
        default: return bars.map((b) => b.close);
    }
}

export const nan = (n: number): Values => new Array(n).fill(NaN);

/** Simple moving average. NaN inputs restart the window. */
export function sma(v: Values, n: number): Values {
    const out = nan(v.length);
    let sum = 0;
    let count = 0;
    for (let i = 0; i < v.length; i++) {
        if (isNaN(v[i])) {
            sum = 0;
            count = 0;
            continue;
        }
        sum += v[i];
        count++;
        if (count > n) {
            sum -= v[i - n];
            count = n;
        }
        if (count === n) out[i] = sum / n;
    }
    return out;
}

/** Exponential moving average with smoothing alpha; seeded with the SMA of the first n values. */
function smoothed(v: Values, n: number, alpha: number): Values {
    const out = nan(v.length);
    let start = v.findIndex((x) => !isNaN(x));
    if (start < 0) return out;
    let sum = 0;
    let i = start;
    for (; i < v.length && i < start + n; i++) {
        if (isNaN(v[i])) return out;
        sum += v[i];
    }
    if (i - start < n) return out;
    let prev = sum / n;
    out[start + n - 1] = prev;
    for (let k = start + n; k < v.length; k++) {
        if (isNaN(v[k])) continue;
        prev = alpha * v[k] + (1 - alpha) * prev;
        out[k] = prev;
    }
    return out;
}

export function ema(v: Values, n: number): Values {
    return smoothed(v, n, 2 / (n + 1));
}

/** Wilder's moving average (RSI, ATR, ADX). */
export function rma(v: Values, n: number): Values {
    return smoothed(v, n, 1 / n);
}

export function wma(v: Values, n: number): Values {
    const out = nan(v.length);
    const denom = (n * (n + 1)) / 2;
    for (let i = n - 1; i < v.length; i++) {
        let s = 0;
        let ok = true;
        for (let k = 0; k < n; k++) {
            const x = v[i - k];
            if (isNaN(x)) {
                ok = false;
                break;
            }
            s += x * (n - k);
        }
        if (ok) out[i] = s / denom;
    }
    return out;
}

/** Population standard deviation over n values. */
export function stdev(v: Values, n: number): Values {
    const mean = sma(v, n);
    const out = nan(v.length);
    for (let i = n - 1; i < v.length; i++) {
        if (isNaN(mean[i])) continue;
        let s = 0;
        for (let k = 0; k < n; k++) s += (v[i - k] - mean[i]) ** 2;
        out[i] = Math.sqrt(s / n);
    }
    return out;
}

/** Highest (sign 1) or lowest (sign -1) over the last n values in O(length); NaN while a NaN is in the window. */
function extreme(v: Values, n: number, sign: 1 | -1): Values {
    const out = nan(v.length);
    const q = new Int32Array(v.length);
    let head = 0;
    let tail = 0;
    let lastNaN = -Infinity;
    for (let i = 0; i < v.length; i++) {
        const x = v[i];
        if (isNaN(x)) {
            lastNaN = i;
            head = tail = 0;
            continue;
        }
        while (tail > head && (v[q[tail - 1]] - x) * sign <= 0) tail--;
        q[tail++] = i;
        while (q[head] <= i - n) head++;
        if (i >= n - 1 && i - lastNaN >= n) out[i] = v[q[head]];
    }
    return out;
}

export function highest(v: Values, n: number): Values {
    return extreme(v, n, 1);
}

export function lowest(v: Values, n: number): Values {
    return extreme(v, n, -1);
}

export function trueRange(bars: Bar[]): Values {
    return bars.map((b, i) => {
        if (i === 0) return b.high - b.low;
        const pc = bars[i - 1].close;
        return Math.max(b.high - b.low, Math.abs(b.high - pc), Math.abs(b.low - pc));
    });
}

export function change(v: Values, n = 1): Values {
    return v.map((x, i) => (i >= n ? x - v[i - n] : NaN));
}

export function zip(a: Values, b: Values, f: (x: number, y: number) => number): Values {
    return a.map((x, i) => f(x, b[i]));
}

/** Sum over the last n values; NaN while any value in the window is NaN. */
export function sum(v: Values, n: number): Values {
    const out = nan(v.length);
    let s = 0;
    let missing = 0;
    for (let i = 0; i < v.length; i++) {
        if (isNaN(v[i])) missing++;
        else s += v[i];
        if (i >= n) {
            if (isNaN(v[i - n])) missing--;
            else s -= v[i - n];
        }
        if (i >= n - 1 && missing === 0) out[i] = s;
    }
    return out;
}

export function maByType(v: Values, n: number, type: string): Values {
    switch (type) {
        case 'EMA': return ema(v, n);
        case 'WMA': return wma(v, n);
        case 'RMA': return rma(v, n);
        default: return sma(v, n);
    }
}
