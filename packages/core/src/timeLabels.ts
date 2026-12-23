import type { Time } from './types';

/** 'local' (the viewer's clock), 'UTC', or an IANA zone such as 'America/New_York' (exchange time for stocks). */
export type TimeZoneMode = 'local' | 'UTC' | (string & {});

export interface AxisTick {
    index: number;
    weight: number;
    label: string;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export interface Parts {
    y: number;
    mo: number;
    d: number;
    h: number;
    mi: number;
}

const formatters = new Map<string, Intl.DateTimeFormat>();

/** Calendar parts of a time in a time zone. */
export function parts(time: Time, tz: TimeZoneMode): Parts {
    const dt = new Date(time * 1000);
    if (tz === 'UTC') return { y: dt.getUTCFullYear(), mo: dt.getUTCMonth(), d: dt.getUTCDate(), h: dt.getUTCHours(), mi: dt.getUTCMinutes() };
    if (tz === 'local' || !tz) return { y: dt.getFullYear(), mo: dt.getMonth(), d: dt.getDate(), h: dt.getHours(), mi: dt.getMinutes() };
    let f = formatters.get(tz);
    if (!f) {
        f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' });
        formatters.set(tz, f);
    }
    const o: Record<string, number> = {};
    for (const p of f.formatToParts(dt)) if (p.type !== 'literal') o[p.type] = Number(p.value);
    return { y: o.year, mo: o.month - 1, d: o.day, h: o.hour % 24, mi: o.minute };
}

const pad = (n: number) => String(n).padStart(2, '0');

/** How important the boundary between two consecutive bars is (year > month > day > hours > minutes). */
function boundaryWeight(prev: Parts, cur: Parts): number {
    if (cur.y !== prev.y) return 9;
    if (cur.mo !== prev.mo) return 8;
    if (cur.d !== prev.d) return 7;
    if (cur.h !== prev.h) {
        if (cur.h % 12 === 0) return 6;
        if (cur.h % 6 === 0) return 5;
        if (cur.h % 3 === 0) return 4;
        return 3;
    }
    if (cur.mi !== prev.mi) {
        if (cur.mi % 30 === 0) return 2.5;
        if (cur.mi % 15 === 0) return 2;
        if (cur.mi % 5 === 0) return 1.5;
        return 1;
    }
    return 0;
}

function labelFor(p: Parts, weight: number): string {
    if (weight >= 9) return String(p.y);
    if (weight >= 8) return MONTHS[p.mo];
    if (weight >= 7) return String(p.d);
    return `${pad(p.h)}:${pad(p.mi)}`;
}

/**
 * Picks the time-axis labels for the visible bars: the most important boundaries first, keeping at least
 * `minSpacing` px between labels.
 */
export function timeMarks(
    times: readonly Time[],
    from: number,
    to: number,
    indexToX: (i: number) => number,
    tz: TimeZoneMode,
    minSpacing = 80,
): AxisTick[] {
    const candidates: AxisTick[] = [];
    const start = Math.max(1, from);
    let prev = parts(times[start - 1] ?? times[0], tz);
    for (let i = start; i <= to && i < times.length; i++) {
        const cur = parts(times[i], tz);
        const w = boundaryWeight(prev, cur);
        if (w > 0) candidates.push({ index: i, weight: w, label: labelFor(cur, w) });
        prev = cur;
    }
    candidates.sort((a, b) => b.weight - a.weight || a.index - b.index);
    const placed: { x: number; mark: AxisTick }[] = [];
    for (const c of candidates) {
        const x = indexToX(c.index);
        if (placed.every((p) => Math.abs(p.x - x) >= minSpacing)) placed.push({ x, mark: c });
        if (placed.length > 60) break;
    }
    return placed.sort((a, b) => a.x - b.x).map((p) => p.mark);
}

/**
 * Labels for an x axis that shows numbers, not dates (see `xFormat`): every n-th point, counted from the
 * first one so the labels stay put while the view moves, at least `minSpacing` px apart.
 */
export function valueMarks(values: readonly number[], from: number, to: number, pxPerBar: number, format: (value: number) => string, minSpacing = 80): AxisTick[] {
    const step = Math.max(1, Math.ceil(minSpacing / Math.max(pxPerBar, 1e-6)));
    const out: AxisTick[] = [];
    for (let i = Math.ceil(Math.max(0, from) / step) * step; i <= to && i < values.length; i += step) {
        out.push({ index: i, weight: 0, label: format(values[i]) });
    }
    return out;
}

/** Full date and time for the crosshair label. */
export function formatCrosshairTime(time: Time, intervalSeconds: number, tz: TimeZoneMode): string {
    const p = parts(time, tz);
    const day = `${p.d} ${MONTHS[p.mo]} '${String(p.y).slice(2)}`;
    return intervalSeconds >= 86400 ? day : `${day}  ${pad(p.h)}:${pad(p.mi)}`;
}
