import { niceStep } from './priceScale';
import type { Bar, Time } from './types';

/**
 * Chart types that build their own bars from price moves instead of time: Renko, line break,
 * Kagi, point & figure and range bars. Each output bar gets the time of the source bar that
 * completed it; several bars from one source bar get times one second apart so they stay unique.
 */

export interface BrickOptions {
    /** Box size in price; 'auto' = average true range of the data, rounded. */
    boxSize: number | 'auto';
    /** Boxes needed to reverse (point & figure). */
    reversal: number;
    /** Lines to break (line break). */
    lineBreak: number;
}

export const DEFAULT_BRICK_OPTIONS: BrickOptions = { boxSize: 'auto', reversal: 3, lineBreak: 3 };

/** Average true range over the data (Wilder), rounded to a nice step. */
export function autoBoxSize(bars: readonly Bar[], length = 14): number {
    if (bars.length < 2) return bars[0] ? Math.max(Math.abs(bars[0].close) * 0.01, 1e-8) : 1;
    let atr = 0;
    for (let i = 1; i < bars.length; i++) {
        const b = bars[i];
        const pc = bars[i - 1].close;
        const tr = Math.max(b.high - b.low, Math.abs(b.high - pc), Math.abs(b.low - pc));
        atr = i <= length ? atr + tr / Math.min(length, bars.length - 1) : (atr * (length - 1) + tr) / length;
    }
    return niceStep(atr || Math.abs(bars[bars.length - 1].close) * 0.01);
}

function boxOf(bars: readonly Bar[], o: BrickOptions): number {
    const b = o.boxSize === 'auto' ? autoBoxSize(bars) : o.boxSize;
    return b > 0 ? b : autoBoxSize(bars);
}

class TimeKeeper {
    private last = -Infinity;
    next(t: Time): Time {
        this.last = Math.max(this.last + 1, t);
        return this.last;
    }
}

const brick = (time: Time, open: number, close: number, volume?: number): Bar => ({
    time,
    open,
    close,
    high: Math.max(open, close),
    low: Math.min(open, close),
    volume,
});

export function renko(bars: readonly Bar[], options: Partial<BrickOptions> = {}): Bar[] {
    if (!bars.length) return [];
    const box = boxOf(bars, { ...DEFAULT_BRICK_OPTIONS, ...options });
    const out: Bar[] = [];
    const tk = new TimeKeeper();
    let top = Math.floor(bars[0].close / box) * box + box;
    let bottom = top - box;
    let dir = 0;
    let vol = 0;
    for (const b of bars) {
        vol += b.volume ?? 0;
        // Up: a new brick above the top. Down: below the bottom. A reversal needs one brick past the
        // previous brick's other side (two boxes), as in classic Renko.
        for (;;) {
            if (b.close >= top + box && dir >= 0) {
                out.push(brick(tk.next(b.time), top, top + box, vol));
                vol = 0;
                bottom = top;
                top += box;
                dir = 1;
            } else if (b.close <= bottom - box && dir <= 0) {
                out.push(brick(tk.next(b.time), bottom, bottom - box, vol));
                vol = 0;
                top = bottom;
                bottom -= box;
                dir = -1;
            } else if (dir > 0 && b.close <= bottom - box) {
                out.push(brick(tk.next(b.time), bottom, bottom - box, vol));
                vol = 0;
                top = bottom;
                bottom -= box;
                dir = -1;
            } else if (dir < 0 && b.close >= top + box) {
                out.push(brick(tk.next(b.time), top, top + box, vol));
                vol = 0;
                bottom = top;
                top += box;
                dir = 1;
            } else break;
        }
    }
    return out;
}

export function lineBreak(bars: readonly Bar[], options: Partial<BrickOptions> = {}): Bar[] {
    if (!bars.length) return [];
    const n = Math.max(1, options.lineBreak ?? DEFAULT_BRICK_OPTIONS.lineBreak);
    const out: Bar[] = [];
    const tk = new TimeKeeper();
    let vol = bars[0].volume ?? 0;
    let last = bars[0].close;
    for (let i = 1; i < bars.length; i++) {
        const b = bars[i];
        vol += b.volume ?? 0;
        if (!out.length) {
            if (b.close !== last) {
                out.push(brick(tk.next(b.time), last, b.close, vol));
                vol = 0;
            }
            continue;
        }
        const recent = out.slice(-n);
        const hi = Math.max(...recent.map((x) => x.high));
        const lo = Math.min(...recent.map((x) => x.low));
        const prev = out[out.length - 1];
        const up = prev.close > prev.open;
        if (b.close > (up ? prev.close : hi)) {
            out.push(brick(tk.next(b.time), up ? prev.close : prev.open, b.close, vol));
            vol = 0;
        } else if (b.close < (up ? lo : prev.close)) {
            out.push(brick(tk.next(b.time), up ? prev.open : prev.close, b.close, vol));
            vol = 0;
        }
        last = b.close;
    }
    return out;
}

/**
 * Kagi: a segment per swing; the line turns when price reverses by the box size.
 * Bars are segments (open = start, close = end); the renderer draws them as connected lines
 * and makes them thick (yang) above the last shoulder and thin (yin) below the last waist.
 */
export function kagi(bars: readonly Bar[], options: Partial<BrickOptions> = {}): Bar[] {
    if (!bars.length) return [];
    const rev = boxOf(bars, { ...DEFAULT_BRICK_OPTIONS, ...options });
    const out: Bar[] = [];
    const tk = new TimeKeeper();
    let start = bars[0].close;
    let end = start;
    let dir = 0;
    let time = bars[0].time;
    let vol = 0;
    for (const b of bars) {
        vol += b.volume ?? 0;
        const p = b.close;
        if (dir >= 0 && p > end) {
            end = p;
            dir = dir || 1;
            time = b.time;
        } else if (dir <= 0 && p < end) {
            end = p;
            dir = dir || -1;
            time = b.time;
        } else if ((dir > 0 && p <= end - rev) || (dir < 0 && p >= end + rev)) {
            out.push(brick(tk.next(time), start, end, vol));
            vol = 0;
            start = end;
            end = p;
            dir = -dir;
            time = b.time;
        }
    }
    if (end !== start) out.push(brick(tk.next(time), start, end, vol));
    return out;
}

/** Point & figure: X columns up, O columns down, a reversal needs `reversal` boxes. */
export function pointFigure(bars: readonly Bar[], options: Partial<BrickOptions> = {}): Bar[] {
    if (!bars.length) return [];
    const o = { ...DEFAULT_BRICK_OPTIONS, ...options };
    const box = boxOf(bars, o);
    const out: Bar[] = [];
    const tk = new TimeKeeper();
    const snap = (p: number) => Math.floor(p / box) * box;
    let dir = 0;
    let lo = snap(bars[0].close);
    let hi = lo;
    let time = bars[0].time;
    let vol = 0;
    const push = () => out.push(dir > 0 ? { ...brick(tk.next(time), lo, hi, vol) } : { ...brick(tk.next(time), hi, lo, vol) });
    for (const b of bars) {
        vol += b.volume ?? 0;
        const up = snap(b.high);
        const down = snap(b.low) + (b.low % box === 0 ? 0 : box);
        if (dir >= 0) {
            if (up > hi) {
                hi = up;
                dir = 1;
                time = b.time;
            } else if (dir > 0 && down <= hi - box * o.reversal) {
                push();
                vol = 0;
                hi -= box;
                lo = down;
                dir = -1;
                time = b.time;
            } else if (dir === 0 && down < lo) {
                lo = down;
                dir = -1;
                time = b.time;
            }
        } else {
            if (down < lo) {
                lo = down;
                time = b.time;
            } else if (up >= lo + box * o.reversal) {
                push();
                vol = 0;
                lo += box;
                hi = up;
                dir = 1;
                time = b.time;
            }
        }
    }
    if (dir !== 0) push();
    return out;
}

/** Range bars: each bar spans the same high-low range; a new bar starts when price leaves it. */
export function rangeBars(bars: readonly Bar[], options: Partial<BrickOptions> = {}): Bar[] {
    if (!bars.length) return [];
    const range = boxOf(bars, { ...DEFAULT_BRICK_OPTIONS, ...options });
    const out: Bar[] = [];
    const tk = new TimeKeeper();
    let cur: Bar | null = null;
    let vol = 0;
    for (const b of bars) {
        vol += b.volume ?? 0;
        // Walk the bar's path open -> high/low -> close so ranges close in the right order.
        const path = b.close >= b.open ? [b.open, b.low, b.high, b.close] : [b.open, b.high, b.low, b.close];
        for (const p0 of path) {
            let p = p0;
            if (!cur) cur = { time: b.time, open: p, high: p, low: p, close: p };
            for (;;) {
                if (p > cur.low + range) {
                    const close: number = cur.low + range;
                    out.push({ ...cur, time: tk.next(b.time), high: close, close, volume: vol });
                    vol = 0;
                    cur = { time: b.time, open: close, high: close, low: close, close };
                } else if (p < cur.high - range) {
                    const close: number = cur.high - range;
                    out.push({ ...cur, time: tk.next(b.time), low: close, close, volume: vol });
                    vol = 0;
                    cur = { time: b.time, open: close, high: close, low: close, close };
                } else break;
            }
            cur.high = Math.max(cur.high, p);
            cur.low = Math.min(cur.low, p);
            cur.close = p;
            p = cur.close;
        }
    }
    // The bar still forming.
    if (cur) out.push({ ...cur, time: tk.next(bars[bars.length - 1].time), volume: vol });
    return out;
}
