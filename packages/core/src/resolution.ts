import type { Bar, Time } from './types';

/**
 * Resolutions are strings: minutes as a number ("1", "5", "60", "240"), or "1D", "1W", "1M".
 */
export type Resolution = string;

export const RESOLUTIONS: Resolution[] = ['1', '5', '15', '30', '60', '240', '1D', '1W', '1M'];

export function resolutionSeconds(r: Resolution): number {
    const m = /^(\d*)([DWM])?$/.exec(r.trim().toUpperCase());
    if (!m) throw new Error(`Unknown resolution: ${r}`);
    const n = m[1] ? Number(m[1]) : 1;
    switch (m[2]) {
        case 'D': return n * 86400;
        case 'W': return n * 7 * 86400;
        case 'M': return n * 30 * 86400;
        default: return n * 60;
    }
}

export function resolutionLabel(r: Resolution): string {
    const s = resolutionSeconds(r);
    if (r.toUpperCase().endsWith('M') && !/^\d+$/.test(r)) return `${parseInt(r) || 1}M`;
    if (s % (7 * 86400) === 0 && r.toUpperCase().endsWith('W')) return `${s / (7 * 86400)}W`;
    if (s % 86400 === 0) return `${s / 86400}D`;
    if (s % 3600 === 0) return `${s / 3600}h`;
    return `${s / 60}m`;
}

const WEEK_ANCHOR = 4 * 86400; // 1970-01-05 is a Monday; 1970-01-01 + 4 days

/** Start of the bucket a time falls into (UTC). Weeks start on Monday, months on the 1st. */
export function bucketStart(time: Time, r: Resolution): Time {
    const up = r.toUpperCase();
    if (/M$/.test(up) && !/^\d+$/.test(up)) {
        const d = new Date(time * 1000);
        return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) / 1000;
    }
    const s = resolutionSeconds(r);
    if (up.endsWith('W')) return time - ((time - WEEK_ANCHOR) % s + s) % s;
    return time - ((time % s) + s) % s;
}

/** Builds bars of a larger resolution from smaller ones (e.g. 4h from 1h). Input must be sorted by time. */
export function aggregateBars(bars: Bar[], target: Resolution): Bar[] {
    const out: Bar[] = [];
    let cur: Bar | null = null;
    for (const b of bars) {
        const t = bucketStart(b.time, target);
        if (!cur || cur.time !== t) {
            if (cur) out.push(cur);
            cur = { time: t, open: b.open, high: b.high, low: b.low, close: b.close, volume: b.volume };
        } else {
            cur.high = Math.max(cur.high, b.high);
            cur.low = Math.min(cur.low, b.low);
            cur.close = b.close;
            if (b.volume !== undefined) cur.volume = (cur.volume ?? 0) + b.volume;
        }
    }
    if (cur) out.push(cur);
    return out;
}

/** Picks the largest resolution in `available` that evenly divides `target`. */
export function baseResolutionFor(target: Resolution, available: Resolution[]): Resolution | null {
    if (available.includes(target)) return target;
    const up = target.toUpperCase();
    const ts = resolutionSeconds(target);
    let best: Resolution | null = null;
    for (const a of available) {
        const as = resolutionSeconds(a);
        const monthly = /M$/.test(up) && !/^\d+$/.test(up);
        const fits = monthly ? as <= 86400 && 86400 % as === 0 : as <= ts && ts % as === 0;
        if (fits && (!best || as > resolutionSeconds(best))) best = a;
    }
    return best;
}
