import { PriceAxis } from './priceAxis';
import { DEFAULT_BRICK_OPTIONS, autoBoxSize, kagi, lineBreak, pointFigure, rangeBars, renko, type BrickOptions } from './transforms';
import { OHLC_TYPES, PRICE_ACTION_TYPES, type Bar, type LineStyle, type SeriesKind, type Time, type ValuePoint } from './types';

export interface SeriesSettings {
    title: string;
    color: string;
    riseColor: string;
    fallColor: string;
    wickRiseColor?: string;
    wickFallColor?: string;
    borderRiseColor?: string;
    borderFallColor?: string;
    lineWidth: number;
    lineStyle: LineStyle;
    /** Area fill colours (top of the fill, fading to bottom). */
    fillTop?: string;
    fillBottom?: string;
    /** Baseline series: values above use riseColor, below fallColor. NaN = the first visible bar's value. */
    basePrice: number;
    visible: boolean;
    showLastValue: boolean;
    showPriceLine: boolean;
    /** 'overlay' puts the series on its own scale inside the pane (volume under the price). */
    scale: 'right' | 'overlay';
    overlayMarginTop: number;
    overlayMarginBottom: number;
    precision?: number;
    /** Values to format the label with (volume uses K/M/B). */
    format?: 'price' | 'volume' | 'percent';
    /** Shown in the legend. */
    legend: boolean;
    /** A compared symbol: drawn relative to the main series (see scaleFactor). */
    compare?: boolean;
    /** Box size, reversal and lines for Renko, Kagi, point & figure, line break and range bars. */
    brick: BrickOptions;
}

export type SeriesPoint = Bar | ValuePoint;

/**
 * What changed in a series. 'data' = everything may have changed. 'update', 'append' and 'tail' only
 * touch points with time >= `from`, so the chart and indicators can redo just the end.
 */
export type SeriesChange =
    | { kind: 'data' }
    | { kind: 'options' }
    | { kind: 'update' | 'append' | 'tail'; from: Time };

let seq = 0;

export class Series {
    readonly id: string;
    type: SeriesKind;
    options: SeriesSettings;
    /** Own scale when options.scale === 'overlay'. */
    readonly overlayAxis = new PriceAxis();

    /** Set by the chart: called after data or options change. */
    onChange?: (series: Series, change: SeriesChange) => void;

    /**
     * Compare series are multiplied by this so they start where the main series starts in the visible
     * range; with a percent or indexed scale that shows each one's own change. Set by the chart.
     */
    scaleFactor = 1;
    /** Box size in use for Renko, Kagi, point & figure and range bars (the 'auto' value resolved). */
    brickBox = 0;
    private raw: SeriesPoint[] = [];
    private data: SeriesPoint[] = [];
    private byIndex: (SeriesPoint | undefined)[] = [];

    constructor(type: SeriesKind, options: Partial<SeriesSettings>, defaults: { up: string; down: string; accent: string }) {
        this.id = `s${++seq}`;
        this.type = type;
        this.options = {
            title: '',
            color: defaults.accent,
            riseColor: defaults.up,
            fallColor: defaults.down,
            lineWidth: 2,
            lineStyle: 'solid',
            basePrice: NaN,
            visible: true,
            showLastValue: true,
            showPriceLine: false,
            scale: 'right',
            overlayMarginTop: 0.8,
            overlayMarginBottom: 0,
            legend: true,
            ...options,
            brick: { ...DEFAULT_BRICK_OPTIONS, ...options.brick },
        };
        this.syncOverlay();
    }

    get isOhlc(): boolean {
        return OHLC_TYPES.includes(this.type);
    }

    configure(options: Partial<SeriesSettings>): void {
        const rebrick = options.brick && this.priceAction;
        Object.assign(this.options, options, options.brick ? { brick: { ...this.options.brick, ...options.brick } } : {});
        this.syncOverlay();
        if (rebrick) {
            this.transform(true);
            this.onChange?.(this, { kind: 'data' });
        } else this.onChange?.(this, { kind: 'options' });
    }

    /** True for Renko, Kagi and the other types whose bars don't follow time. */
    get priceAction(): boolean {
        return PRICE_ACTION_TYPES.includes(this.type);
    }

    setType(type: SeriesKind): void {
        this.type = type;
        this.transform(true);
        this.onChange?.(this, { kind: 'data' });
    }

    setPoints(points: readonly SeriesPoint[]): void {
        const raw = [...points];
        for (let i = 1; i < raw.length; i++) {
            if (raw[i].time < raw[i - 1].time) {
                raw.sort((a, b) => a.time - b.time);
                break;
            }
        }
        this.raw = raw;
        this.transform(true);
        this.onChange?.(this, { kind: 'data' });
    }

    /**
     * Replaces every point at or after `from` with `points` (sorted, all at or after `from`). Cheaper than
     * setPoints when only the end changed (live indicator values, a re-aggregated last bucket).
     */
    replaceFrom(from: Time, points: readonly SeriesPoint[]): void {
        let i = this.raw.length;
        while (i > 0 && this.raw[i - 1].time >= from) i--;
        this.raw.length = i;
        for (const p of points) this.raw.push(p);
        if (!this.transformTail(i)) this.transform(false);
        this.onChange?.(this, this.priceAction ? { kind: 'data' } : { kind: 'tail', from });
    }

    /** Adds a point or replaces the last one with the same time. Returns true if a new point was added. */
    pushPoint(point: SeriesPoint): boolean {
        const last = this.raw[this.raw.length - 1];
        let added = false;
        if (last && last.time === point.time) this.raw[this.raw.length - 1] = point;
        else if (!last || point.time > last.time) {
            this.raw.push(point);
            added = true;
        } else return false;
        if (!this.transformTail(this.raw.length - 1)) this.transform(false);
        this.onChange?.(this, this.priceAction ? { kind: 'data' } : { kind: added ? 'append' : 'update', from: point.time });
        return added;
    }

    getData(): readonly SeriesPoint[] {
        return this.raw;
    }

    /** The data as drawn (Heikin-Ashi bars for that type). */
    getDisplayData(): readonly SeriesPoint[] {
        return this.data;
    }

    /**
     * Lines the series up with the chart's bars. Points past the last bar (indicators drawn ahead, like the
     * Ichimoku cloud) are placed at the bar they would fall on, counted with `interval`.
     */
    align(indexOf: Map<Time, number>, count: number, lastTime?: Time, interval = 0): void {
        this.byIndex = new Array(count);
        this.placeFrom(0, indexOf, count, lastTime, interval);
    }

    /** Re-aligns only points with time >= from (after update, append or replaceFrom). */
    alignTail(from: Time, indexOf: Map<Time, number>, count: number, lastTime?: Time, interval = 0): void {
        let k = this.byIndex.length;
        while (k > 0 && (!this.byIndex[k - 1] || this.byIndex[k - 1]!.time >= from)) k--;
        this.byIndex.length = k;
        if (k < count) this.byIndex.length = count;
        let j = this.data.length;
        while (j > 0 && this.data[j - 1].time >= from) j--;
        this.placeFrom(j, indexOf, count, lastTime, interval);
    }

    private placeFrom(j: number, indexOf: Map<Time, number>, count: number, lastTime: Time | undefined, interval: number): void {
        for (; j < this.data.length; j++) {
            const p = this.data[j];
            let i = indexOf.get(p.time);
            if (i === undefined && lastTime !== undefined && interval > 0 && p.time > lastTime) i = count - 1 + Math.round((p.time - lastTime) / interval);
            if (i !== undefined) this.byIndex[i] = p;
        }
    }

    at(index: number): SeriesPoint | undefined {
        return this.byIndex[index];
    }

    get alignedLength(): number {
        return this.byIndex.length;
    }

    /** Value used for scales, lines and labels. */
    static valueOf(p: SeriesPoint): number {
        return 'close' in p ? p.close : p.value;
    }

    lastPoint(): SeriesPoint | undefined {
        for (let i = this.byIndex.length - 1; i >= 0; i--) if (this.byIndex[i]) return this.byIndex[i];
        return undefined;
    }

    /** Min/max price over indices from..to (inclusive). */
    minMax(from: number, to: number): { min: number; max: number } | null {
        let min = Infinity;
        let max = -Infinity;
        for (let i = Math.max(0, from); i <= to && i < this.byIndex.length; i++) {
            const p = this.byIndex[i];
            if (!p) continue;
            if ('high' in p) {
                if (p.low < min) min = p.low;
                if (p.high > max) max = p.high;
            } else if (isFinite(p.value)) {
                if (p.value < min) min = p.value;
                if (p.value > max) max = p.value;
            }
        }
        if (this.type === 'histogram' && min > 0) min = 0;
        if (this.type === 'baseline' && isFinite(this.options.basePrice)) {
            min = Math.min(min, this.options.basePrice);
            max = Math.max(max, this.options.basePrice);
        }
        return min <= max ? { min, max } : null;
    }

    private syncOverlay(): void {
        this.overlayAxis.marginTop = this.options.overlayMarginTop;
        this.overlayAxis.marginBottom = this.options.overlayMarginBottom;
    }

    /** Updates display data from raw index `i` on. Returns false when a full transform is needed. */
    private transformTail(i: number): boolean {
        if (this.priceAction) return false;
        if (this.data === this.raw) return true;
        if (this.type === 'heikinAshi') {
            if (i === 0) return false;
            const prev = this.data[i - 1] as Bar | undefined;
            if (!prev || prev.time !== this.raw[i - 1].time) return false;
            this.data.length = i;
            for (let k = i; k < this.raw.length; k++) {
                const b = this.raw[k];
                if (!isBarPoint(b)) return false;
                const p = this.data[k - 1] as Bar;
                this.data.push(haBar(b, (p.open + p.close) / 2));
            }
            return true;
        }
        if (this.data.length < i) return false;
        this.data.length = i;
        for (let k = i; k < this.raw.length; k++) {
            const p = this.raw[k];
            this.data.push('close' in p ? { time: p.time, value: p.close } : p);
        }
        return true;
    }

    /** `full` also recomputes the automatic box size (on new data, not on every live tick). */
    private transform(full: boolean): void {
        const bars = () => this.raw.filter(isBarPoint);
        if (this.priceAction) {
            const b = this.options.brick.boxSize;
            if (typeof b === 'number' && b > 0) this.brickBox = b;
            else if (full || !this.brickBox) this.brickBox = autoBoxSize(bars());
        }
        const o = { ...this.options.brick, boxSize: this.brickBox };
        if (this.type === 'heikinAshi') this.data = heikinAshi(bars());
        else if (this.type === 'renko') this.data = renko(bars(), o);
        else if (this.type === 'lineBreak') this.data = lineBreak(bars(), o);
        else if (this.type === 'kagi') this.data = kagi(bars(), o);
        else if (this.type === 'pointFigure') this.data = pointFigure(bars(), o);
        else if (this.type === 'range') this.data = rangeBars(bars(), o);
        else if (this.isOhlc || (this.raw.length && !('close' in this.raw[0]))) this.data = this.raw;
        else this.data = this.raw.map((p) => ('close' in p ? { time: p.time, value: p.close } : p));
    }
}

function isBarPoint(p: SeriesPoint): p is Bar {
    return 'close' in p;
}

function haBar(b: Bar, open: number): Bar {
    const close = (b.open + b.high + b.low + b.close) / 4;
    return { time: b.time, open, close, high: Math.max(b.high, open, close), low: Math.min(b.low, open, close), volume: b.volume };
}

export function heikinAshi(bars: Bar[]): Bar[] {
    const out: Bar[] = [];
    bars.forEach((b, i) => {
        const p = out[i - 1];
        out.push(haBar(b, p ? (p.open + p.close) / 2 : (b.open + b.close) / 2));
    });
    return out;
}
