import type { Bar, Time } from './types';

/**
 * A bar length: a number and a unit. m = minutes, h = hours, d = days, w = weeks (from Monday),
 * mo = calendar months. Examples: '1m', '15m', '1h', '4h', '1d', '1w', '1mo'.
 */
export type Resolution = string;

export const RESOLUTIONS: Resolution[] = ['1m', '5m', '15m', '30m', '1h', '4h', '1d', '1w', '1mo'];

const UNIT_SECONDS: Record<string, number> = { m: 60, h: 3600, d: 86400, w: 7 * 86400, mo: 30 * 86400 };

/** Splits '4h' into 4 and 'h'. Throws on anything else. */
export function parseResolution(r: Resolution): { n: number; unit: 'm' | 'h' | 'd' | 'w' | 'mo' } {
    const m = /^(\d+)(mo|m|h|d|w)$/.exec(r.trim());
    if (!m || Number(m[1]) < 1) throw new Error(`Unknown resolution: ${r} (use e.g. 1m, 1h, 1d, 1w, 1mo)`);
    return { n: Number(m[1]), unit: m[2] as 'm' | 'h' | 'd' | 'w' | 'mo' };
}

export function isResolution(r: unknown): r is Resolution {
    return typeof r === 'string' && /^\d+(mo|m|h|d|w)$/.test(r) && !/^0+\D/.test(r);
}

/** Length in seconds; months count as 30 days (only used for spacing and sorting). */
export function resolutionSeconds(r: Resolution): number {
    const { n, unit } = parseResolution(r);
    return n * UNIT_SECONDS[unit];
}

export function resolutionLabel(r: Resolution): string {
    const { n, unit } = parseResolution(r);
    return `${n}${{ m: 'm', h: 'h', d: 'D', w: 'W', mo: 'M' }[unit]}`;
}

const WEEK_ANCHOR = 4 * 86400; // 1970-01-01 was a Thursday; 4 days later is Monday 1970-01-05

/** Start of the bucket a time falls into (UTC). Weeks start on Monday, months on the 1st. */
export function bucketStart(time: Time, r: Resolution): Time {
    const { n, unit } = parseResolution(r);
    if (unit === 'mo') {
        const d = new Date(time * 1000);
        const months = d.getUTCFullYear() * 12 + d.getUTCMonth();
        const start = months - (months % n);
        return Date.UTC(Math.floor(start / 12), start % 12, 1) / 1000;
    }
    const s = n * UNIT_SECONDS[unit];
    if (unit === 'w') return time - ((((time - WEEK_ANCHOR) % s) + s) % s);
    return time - (((time % s) + s) % s);
}

/** Builds bars of a larger resolution from smaller ones (e.g. 4h from 1h). Input must be sorted by time. */
export function aggregateBars(bars: readonly Bar[], target: Resolution): Bar[] {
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

/** Picks the largest resolution in `available` that the target can be built from. */
export function baseResolutionFor(target: Resolution, available: Resolution[]): Resolution | null {
    if (available.includes(target)) return target;
    const t = parseResolution(target);
    const ts = resolutionSeconds(target);
    let best: Resolution | null = null;
    for (const a of available) {
        const as = resolutionSeconds(a);
        // Months have no fixed length: build them from daily or shorter bars that divide a day.
        const fits = t.unit === 'mo' ? as <= 86400 && 86400 % as === 0 : as <= ts && ts % as === 0;
        if (fits && (!best || as > resolutionSeconds(best))) best = a;
    }
    return best;
}

/** Reads older resolution spellings ('60', '1D', '1W', '1M') as the current ones ('1h', '1d', '1w', '1mo'). */
export function normalizeResolution(r: string): Resolution | null {
    if (/^\d+(mo|m|h|d|w)$/.test(r)) return r;
    const m = /^(\d*)([DWMS])?$/i.exec(r.trim());
    if (!m || (!m[1] && !m[2])) return null;
    const n = m[1] ? Number(m[1]) : 1;
    if (!n) return null;
    switch (m[2]?.toUpperCase()) {
        case 'D': return `${n}d`;
        case 'W': return `${n}w`;
        case 'M': return `${n}mo`;
        case undefined: return n % 60 === 0 ? `${n / 60}h` : `${n}m`;
        default: return null;
    }
}
