import type { Time } from './types';

/**
 * Horizontal axis. Bars sit at integer indices 0..count-1; the view is described by the space between bars
 * (pxPerBar, px) and how many bars of empty space are right of the last bar (rightPad). Indices are
 * counted from the left, but positions are measured from the right edge, so prepending history does not
 * move what the user is looking at.
 */
export class TimeAxis {
    pxPerBar = 8;
    rightPad = 6;
    width = 0;
    minPxPerBar = 0.5;
    maxPxPerBar = 80;

    private times: Time[] = [];
    private interval = 60;

    get count(): number {
        return this.times.length;
    }

    get lastIndex(): number {
        return this.times.length - 1;
    }

    setTimes(times: Time[], intervalSeconds: number): void {
        this.times = times;
        this.interval = intervalSeconds > 0 ? intervalSeconds : 60;
    }

    getTimes(): readonly Time[] {
        return this.times;
    }

    get intervalSeconds(): number {
        return this.interval;
    }

    /** Centre x of a (possibly fractional) bar index. */
    indexToX(index: number): number {
        return this.width - (this.lastIndex + this.rightPad - index + 0.5) * this.pxPerBar;
    }

    xToIndex(x: number): number {
        return this.lastIndex + this.rightPad + 0.5 - (this.width - x) / this.pxPerBar;
    }

    /** Index of the bar under x, rounded to the nearest bar. */
    xToNearestIndex(x: number): number {
        return Math.round(this.xToIndex(x));
    }

    barWindow(): { from: number; to: number } {
        const from = Math.max(0, Math.floor(this.xToIndex(0)));
        const to = Math.min(this.lastIndex, Math.ceil(this.xToIndex(this.width)));
        return { from, to };
    }

    /** Logical range including empty space (may be negative or past the last bar). */
    indexWindow(): { from: number; to: number } {
        return { from: this.xToIndex(0), to: this.xToIndex(this.width) };
    }

    /** Time of an index; past either end it is extrapolated with the resolution. */
    timeOfIndex(index: number): Time {
        const n = this.times.length;
        if (n === 0) return 0;
        const i = Math.round(index);
        if (i < 0) return this.times[0] + i * this.interval;
        if (i >= n) return this.times[n - 1] + (i - n + 1) * this.interval;
        return this.times[i];
    }

    /** Index for a time: exact bar if it exists, else the bar that contains it, extrapolated past the ends. */
    indexOfTime(time: Time): number {
        const t = this.times;
        const n = t.length;
        if (n === 0) return 0;
        if (time <= t[0]) return Math.round((time - t[0]) / this.interval);
        if (time >= t[n - 1]) return n - 1 + Math.round((time - t[n - 1]) / this.interval);
        let lo = 0;
        let hi = n - 1;
        while (lo < hi) {
            const mid = (lo + hi + 1) >> 1;
            if (t[mid] <= time) lo = mid;
            else hi = mid - 1;
        }
        return lo;
    }

    zoom(factor: number, anchorX: number): void {
        const anchorIndex = this.xToIndex(anchorX);
        this.pxPerBar = clamp(this.pxPerBar * factor, this.minPxPerBar, this.maxPxPerBar);
        this.rightPad = (this.width - anchorX) / this.pxPerBar - 0.5 - this.lastIndex + anchorIndex;
        this.clampOffset();
    }

    /** Moves the view by dx pixels; positive dx shows older bars. */
    pan(dx: number): void {
        this.rightPad -= dx / this.pxPerBar;
        this.clampOffset();
    }

    showLatest(offset = 6): void {
        this.rightPad = offset;
    }

    showAll(): void {
        if (this.count === 0 || this.width <= 0) return;
        this.pxPerBar = clamp(this.width / (this.count + 4), this.minPxPerBar, this.maxPxPerBar);
        this.rightPad = 2;
        this.clampOffset();
    }

    /** Every bar across the full width, whatever the number of bars (ignores the zoom limits). */
    fitAll(): void {
        if (this.count === 0 || this.width <= 0) return;
        this.pxPerBar = this.width / this.count;
        this.rightPad = 0;
    }

    /** Shows indices from..to across the full width. */
    showIndices(from: number, to: number): void {
        if (to <= from || this.width <= 0) return;
        this.pxPerBar = clamp(this.width / (to - from + 1), this.minPxPerBar, this.maxPxPerBar);
        this.rightPad = to - this.lastIndex;
        this.clampOffset();
    }

    /** Keeps the same bars on screen after the width changed by `ratio` (set `width` first). */
    stretch(ratio: number): void {
        if (!(ratio > 0) || !isFinite(ratio)) return;
        this.pxPerBar = clamp(this.pxPerBar * ratio, this.minPxPerBar, this.maxPxPerBar);
        this.clampOffset();
    }

    clampOffset(): void {
        if (this.count === 0) {
            this.rightPad = 0;
            return;
        }
        const max = this.width / this.pxPerBar - 1.5;
        const min = 1 - this.lastIndex;
        this.rightPad = clamp(this.rightPad, Math.min(min, max), max);
    }
}

function clamp(v: number, lo: number, hi: number): number {
    return Math.max(lo, Math.min(hi, v));
}
