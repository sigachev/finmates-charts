import { PriceScale } from './priceScale';
import { DEFAULT_BRICK_OPTIONS, autoBoxSize, kagi, lineBreak, pointFigure, rangeBars, renko, type BrickOptions } from './transforms';
import { OHLC_TYPES, PRICE_ACTION_TYPES, type Bar, type LineStyle, type SeriesType, type Time, type ValuePoint } from './types';

export interface SeriesOptions {
    title: string;
    color: string;
    upColor: string;
    downColor: string;
    wickUpColor?: string;
    wickDownColor?: string;
    borderUpColor?: string;
    borderDownColor?: string;
    lineWidth: number;
    lineStyle: LineStyle;
    /** Area fill colours (top of the fill, fading to bottom). */
    topColor?: string;
    bottomColor?: string;
    /** Baseline series: values above use upColor, below downColor. NaN = the first visible bar's value. */
    baseValue: number;
    visible: boolean;
    lastValueVisible: boolean;
    priceLineVisible: boolean;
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

let seq = 0;

export class Series {
    readonly id: string;
    type: SeriesType;
    options: SeriesOptions;
    /** Own scale when options.scale === 'overlay'. */
    readonly overlayScale = new PriceScale();

    /** Set by the chart: called after data or options change. */
    onChange?: (series: Series, kind: 'data' | 'update' | 'options') => void;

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

    constructor(type: SeriesType, options: Partial<SeriesOptions>, defaults: { up: string; down: string; accent: string }) {
        this.id = `s${++seq}`;
        this.type = type;
        this.options = {
            title: '',
            color: defaults.accent,
            upColor: defaults.up,
            downColor: defaults.down,
            lineWidth: 2,
            lineStyle: 'solid',
            baseValue: NaN,
            visible: true,
            lastValueVisible: true,
            priceLineVisible: false,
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

    applyOptions(options: Partial<SeriesOptions>): void {
        const rebrick = options.brick && this.priceAction;
        Object.assign(this.options, options, options.brick ? { brick: { ...this.options.brick, ...options.brick } } : {});
        this.syncOverlay();
        if (rebrick) {
            this.transform();
            this.onChange?.(this, 'data');
        } else this.onChange?.(this, 'options');
    }

    /** True for Renko, Kagi and the other types whose bars don't follow time. */
    get priceAction(): boolean {
        return PRICE_ACTION_TYPES.includes(this.type);
    }

    setType(type: SeriesType): void {
        this.type = type;
        this.transform();
        this.onChange?.(this, 'data');
    }

    setData(points: SeriesPoint[]): void {
        this.raw = [...points].sort((a, b) => a.time - b.time);
        this.transform();
        this.onChange?.(this, 'data');
    }

    /** Adds a point or replaces the last one with the same time. Returns true if a new point was added. */
    update(point: SeriesPoint): boolean {
        const last = this.raw[this.raw.length - 1];
        let added = false;
        if (last && last.time === point.time) this.raw[this.raw.length - 1] = point;
        else if (!last || point.time > last.time) {
            this.raw.push(point);
            added = true;
        } else return false;
        this.transform();
        this.onChange?.(this, added ? 'data' : 'update');
        return added;
    }

    getData(): readonly SeriesPoint[] {
        return this.raw;
    }

    /** The data as drawn (Heikin-Ashi bars for that type). */
    getDisplayData(): readonly SeriesPoint[] {
        return this.data;
    }

    /** Lines the series up with the chart's bars. */
    align(indexOf: Map<Time, number>, count: number): void {
        this.byIndex = new Array(count);
        for (const p of this.data) {
            const i = indexOf.get(p.time);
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
        if (this.type === 'baseline' && isFinite(this.options.baseValue)) {
            min = Math.min(min, this.options.baseValue);
            max = Math.max(max, this.options.baseValue);
        }
        return min <= max ? { min, max } : null;
    }

    private syncOverlay(): void {
        this.overlayScale.marginTop = this.options.overlayMarginTop;
        this.overlayScale.marginBottom = this.options.overlayMarginBottom;
    }

    private transform(): void {
        const bars = () => this.raw.filter(isBarPoint);
        if (this.priceAction) {
            const b = this.options.brick.boxSize;
            this.brickBox = typeof b === 'number' && b > 0 ? b : autoBoxSize(bars());
        }
        const o = { ...this.options.brick, boxSize: this.brickBox };
        if (this.type === 'heikinAshi') this.data = heikinAshi(bars());
        else if (this.type === 'renko') this.data = renko(bars(), o);
        else if (this.type === 'lineBreak') this.data = lineBreak(bars(), o);
        else if (this.type === 'kagi') this.data = kagi(bars(), o);
        else if (this.type === 'pointFigure') this.data = pointFigure(bars(), o);
        else if (this.type === 'range') this.data = rangeBars(bars(), o);
        else if (this.isOhlc || !this.raw.length || !('close' in this.raw[0])) this.data = this.raw;
        else this.data = this.raw.map((p) => ('close' in p ? { time: p.time, value: p.close } : p));
    }
}

function isBarPoint(p: SeriesPoint): p is Bar {
    return 'close' in p;
}

export function heikinAshi(bars: Bar[]): Bar[] {
    const out: Bar[] = [];
    let prevOpen = 0;
    let prevClose = 0;
    bars.forEach((b, i) => {
        const close = (b.open + b.high + b.low + b.close) / 4;
        const open = i === 0 ? (b.open + b.close) / 2 : (prevOpen + prevClose) / 2;
        out.push({ time: b.time, open, close, high: Math.max(b.high, open, close), low: Math.min(b.low, open, close), volume: b.volume });
        prevOpen = open;
        prevClose = close;
    });
    return out;
}
