import { Series, setLineStyle, withAlpha, type Chart, type ChartPointer, type Pane, type PaneLayer, type PaneView, type Time } from '@finmates/charts-core';

export interface RangeBandOptions {
    lower: number;
    upper: number;
    /** 'position' = an open LP position (fixed); 'plan' = a range being chosen (edges can be dragged). */
    mode: 'position' | 'plan';
    label?: string;
    inRangeColor: string;
    outOfRangeColor: string;
    /** Called while an edge is dragged (plan mode). Snap the prices to ticks here and return them. */
    onChange?: (lower: number, upper: number) => { lower: number; upper: number } | void;
    /** Shown in the middle of the band, e.g. "Fees ~ $12/day · in range 82%". */
    caption?: string;
    /**
     * When the position was opened (and closed). With these the band covers only the position's life,
     * and each bar is shaded by whether its close was inside the range, so you can see when it earned fees.
     */
    from?: Time;
    to?: Time;
}

/**
 * A liquidity position's price range drawn across the chart: shaded when the price is inside, warning
 * color when it's outside, edge labels on the price axis. In plan mode both edges can be dragged.
 */
export class RangeBand {
    private readonly prim: PaneLayer;
    private detachHandler: () => void;
    private o: RangeBandOptions;
    private dragging: 'lower' | 'upper' | null = null;
    private hover: 'lower' | 'upper' | null = null;
    private shareKey = '';
    private share: number | null = null;

    constructor(private readonly chart: Chart, options: Partial<RangeBandOptions> & { lower: number; upper: number }, private readonly pane: Pane = chart.mainPane) {
        this.o = { mode: 'position', inRangeColor: '#2688eb', outOfRangeColor: '#ff9800', ...options };
        const self = this;
        this.prim = {
            depth: 'under',
            draw: (v) => self.draw(v),
            autoscaleRange: () => ({ min: Math.min(self.o.lower, self.o.upper), max: Math.max(self.o.lower, self.o.upper) }),
            axisLabels: () => [
                { price: self.o.upper, background: self.color() },
                { price: self.o.lower, background: self.color() },
            ],
        };
        pane.addLayer(this.prim);
        this.detachHandler = chart.addInteractionHandler({
            pointerDown: (p) => this.down(p),
            pointerMove: (p, d) => this.move(p, d),
            pointerUp: () => this.up(),
            cursor: (p) => (this.o.mode === 'plan' && (this.dragging || this.edgeAt(p)) ? 'ns-resize' : undefined),
        });
    }

    get lower(): number {
        return this.o.lower;
    }

    get upper(): number {
        return this.o.upper;
    }

    configure(options: Partial<RangeBandOptions>): void {
        Object.assign(this.o, options);
        this.chart.invalidate();
    }

    /** Share of bars (0-1) whose close was inside the range during the position's life; null without `from`. */
    timeInRange(): number | null {
        const s = this.chart.getMainSeries();
        if (!s || this.o.from === undefined) return null;
        const data = s.getDisplayData();
        const key = `${data.length}:${data[data.length - 1]?.time}:${Series.valueOf(data[data.length - 1] ?? { time: 0, value: 0 })}:${this.o.lower}:${this.o.upper}:${this.o.from}:${this.o.to}`;
        if (key === this.shareKey) return this.share;
        const lo = Math.min(this.o.lower, this.o.upper);
        const hi = Math.max(this.o.lower, this.o.upper);
        let n = 0;
        let inside = 0;
        for (const p of data) {
            if (p.time < this.o.from || (this.o.to !== undefined && p.time > this.o.to)) continue;
            const v = Series.valueOf(p);
            n++;
            if (v >= lo && v <= hi) inside++;
        }
        this.shareKey = key;
        this.share = n ? inside / n : null;
        return this.share;
    }

    /** Whether the last price is inside the range. */
    inRange(): boolean {
        const s = this.chart.getMainSeries();
        const last = s?.lastPoint();
        if (!last) return true;
        const v = 'close' in last ? last.close : last.value;
        return v >= Math.min(this.o.lower, this.o.upper) && v <= Math.max(this.o.lower, this.o.upper);
    }

    destroy(): void {
        this.pane.removeLayer(this.prim);
        this.detachHandler();
        this.chart.invalidate();
    }

    private color(): string {
        return this.inRange() ? this.o.inRangeColor : this.o.outOfRangeColor;
    }

    private draw(v: PaneView): void {
        const { ctx, ps, width, dpr } = v;
        const c = this.color();
        const yU = ps.priceToY(Math.max(this.o.lower, this.o.upper));
        const yL = ps.priceToY(Math.min(this.o.lower, this.o.upper));
        let x0 = 0;
        let x1 = width;
        if (this.o.from !== undefined) {
            const ts = this.chart.timeAxis;
            x0 = Math.max(0, ts.indexToX(ts.indexOfTime(this.o.from)) - ts.pxPerBar / 2);
            if (this.o.to !== undefined) x1 = Math.min(width, ts.indexToX(ts.indexOfTime(this.o.to)) + ts.pxPerBar / 2);
            if (x1 <= x0) return;
            this.shadeBars(v, yU, yL);
        } else {
            ctx.fillStyle = withAlpha(c, this.o.mode === 'plan' ? 0.14 : 0.09);
            ctx.fillRect(0, yU, width, yL - yU);
        }
        for (const [y, edge] of [
            [yU, 'upper'],
            [yL, 'lower'],
        ] as const) {
            const yy = (Math.round(y * dpr) + 0.5) / dpr;
            ctx.strokeStyle = c;
            setLineStyle(ctx, this.o.mode === 'plan' ? 'solid' : 'dashed', this.hover === edge || this.dragging === edge ? 2 : 1);
            ctx.beginPath();
            ctx.moveTo(x0, yy);
            ctx.lineTo(x1, yy);
            ctx.stroke();
            if (this.o.mode === 'plan') {
                // Grip in the middle of the edge.
                ctx.setLineDash([]);
                ctx.fillStyle = v.theme.background;
                ctx.strokeStyle = c;
                ctx.lineWidth = 1.5;
                ctx.beginPath();
                ctx.roundRect(width / 2 - 14, yy - 5, 28, 10, 4);
                ctx.fill();
                ctx.stroke();
            }
        }
        ctx.setLineDash([]);
        const text = [this.o.label, this.o.caption].filter(Boolean).join(' · ');
        if (text) {
            ctx.font = `${v.theme.fontSize}px ${v.theme.fontFamily}`;
            ctx.fillStyle = c;
            ctx.textAlign = 'left';
            ctx.textBaseline = 'bottom';
            ctx.fillText(text, x0 + 8, yU - 4 < v.top + 12 ? yU + 16 : yU - 4);
        }
        const pct = ((Math.max(this.o.lower, this.o.upper) / Math.min(this.o.lower, this.o.upper) - 1) * 100).toFixed(1);
        // Top-left inside the band: the right side is often taken by a liquidity profile.
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillStyle = v.theme.textMuted;
        const share = this.timeInRange();
        const life = share === null ? '' : ` · in range ${Math.round(share * 100)}% of the time`;
        ctx.fillText(`${this.inRange() ? 'In range' : 'Out of range'} · width ${pct}%${life}`, x0 + 8, yU + 4);
    }

    /** One column per bar of the position's life: in-range colour when the close was inside, else the warning colour. */
    private shadeBars(v: PaneView, yU: number, yL: number): void {
        const s = this.chart.getMainSeries();
        if (!s) return;
        const { ctx, ts, from, to } = v;
        const lo = Math.min(this.o.lower, this.o.upper);
        const hi = Math.max(this.o.lower, this.o.upper);
        const inside = new Path2D();
        const outside = new Path2D();
        const w = ts.pxPerBar;
        for (let i = from; i <= to; i++) {
            const p = s.at(i);
            if (!p || p.time < this.o.from! || (this.o.to !== undefined && p.time > this.o.to)) continue;
            const val = Series.valueOf(p);
            (val >= lo && val <= hi ? inside : outside).rect(ts.indexToX(i) - w / 2, yU, w, yL - yU);
        }
        const a = this.o.mode === 'plan' ? 0.16 : 0.12;
        ctx.fillStyle = withAlpha(this.o.inRangeColor, a);
        ctx.fill(inside);
        ctx.fillStyle = withAlpha(this.o.outOfRangeColor, a);
        ctx.fill(outside);
    }

    private edgeAt(p: ChartPointer): 'lower' | 'upper' | null {
        if (p.pane !== this.pane) return null;
        const ps = this.pane.priceAxis;
        if (Math.abs(ps.priceToY(this.o.upper) - p.y) < 6) return 'upper';
        if (Math.abs(ps.priceToY(this.o.lower) - p.y) < 6) return 'lower';
        return null;
    }

    private down(p: ChartPointer): boolean {
        if (this.o.mode !== 'plan' || p.button !== 0) return false;
        this.dragging = this.edgeAt(p);
        return this.dragging !== null;
    }

    private move(p: ChartPointer, dragging: boolean): void {
        if (!this.dragging || !dragging) {
            const h = this.o.mode === 'plan' ? this.edgeAt(p) : null;
            if (h !== this.hover) {
                this.hover = h;
                this.chart.invalidate();
            }
            return;
        }
        let lower = this.dragging === 'lower' ? p.price : this.o.lower;
        let upper = this.dragging === 'upper' ? p.price : this.o.upper;
        if (lower > upper) [lower, upper] = [upper, lower];
        const snapped = this.o.onChange?.(lower, upper);
        this.o.lower = snapped ? snapped.lower : lower;
        this.o.upper = snapped ? snapped.upper : upper;
        this.chart.invalidate();
    }

    private up(): void {
        this.dragging = null;
    }
}
