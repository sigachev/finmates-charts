import type { Time } from './types';

/**
 * Horizontal axis. Bars sit at integer indices 0..count-1; the view is described by the space between bars
 * (barSpacing, px) and how many bars of empty space are right of the last bar (rightOffset). Indices are
 * counted from the left, but positions are measured from the right edge, so prepending history does not
 * move what the user is looking at.
 */
export class TimeScale {
    barSpacing = 8;
    rightOffset = 6;
    width = 0;
    minBarSpacing = 0.5;
    maxBarSpacing = 80;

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
        return this.width - (this.lastIndex + this.rightOffset - index + 0.5) * this.barSpacing;
    }

    xToIndex(x: number): number {
        return this.lastIndex + this.rightOffset + 0.5 - (this.width - x) / this.barSpacing;
    }

    /** Index of the bar under x, rounded to the nearest bar. */
    xToNearestIndex(x: number): number {
        return Math.round(this.xToIndex(x));
    }

    visibleRange(): { from: number; to: number } {
        const from = Math.max(0, Math.floor(this.xToIndex(0)));
        const to = Math.min(this.lastIndex, Math.ceil(this.xToIndex(this.width)));
        return { from, to };
    }

    /** Logical range including empty space (may be negative or past the last bar). */
    logicalRange(): { from: number; to: number } {
        return { from: this.xToIndex(0), to: this.xToIndex(this.width) };
    }

    /** Time of an index; past either end it is extrapolated with the resolution. */
    indexToTime(index: number): Time {
        const n = this.times.length;
        if (n === 0) return 0;
        const i = Math.round(index);
        if (i < 0) return this.times[0] + i * this.interval;
        if (i >= n) return this.times[n - 1] + (i - n + 1) * this.interval;
        return this.times[i];
    }

    /** Index for a time: exact bar if it exists, else the bar that contains it, extrapolated past the ends. */
    timeToIndex(time: Time): number {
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
        this.barSpacing = clamp(this.barSpacing * factor, this.minBarSpacing, this.maxBarSpacing);
        this.rightOffset = (this.width - anchorX) / this.barSpacing - 0.5 - this.lastIndex + anchorIndex;
        this.clampOffset();
    }

    /** Moves the view by dx pixels; positive dx shows older bars. */
    pan(dx: number): void {
        this.rightOffset += dx / this.barSpacing;
        this.clampOffset();
    }

    scrollToRealtime(offset = 6): void {
        this.rightOffset = offset;
    }

    fitContent(): void {
        if (this.count === 0 || this.width <= 0) return;
        this.barSpacing = clamp(this.width / (this.count + 4), this.minBarSpacing, this.maxBarSpacing);
        this.rightOffset = 2;
        this.clampOffset();
    }

    /** Shows indices from..to across the full width. */
    setVisibleRange(from: number, to: number): void {
        if (to <= from || this.width <= 0) return;
        this.barSpacing = clamp(this.width / (to - from + 1), this.minBarSpacing, this.maxBarSpacing);
        this.rightOffset = to - this.lastIndex;
        this.clampOffset();
    }

    clampOffset(): void {
        if (this.count === 0) {
            this.rightOffset = 0;
            return;
        }
        const max = this.width / this.barSpacing - 1.5;
        const min = 1 - this.lastIndex;
        this.rightOffset = clamp(this.rightOffset, Math.min(min, max), max);
    }
}

function clamp(v: number, lo: number, hi: number): number {
    return Math.max(lo, Math.min(hi, v));
}
