import { setLineStyle, withAlpha, type Chart, type ChartPointer, type Pane, type PanePrimitive, type PaneView, type Time } from '@finmates/charts-core';

export type EventKind = 'buy' | 'sell' | 'add' | 'remove' | 'collect' | 'rebalance' | 'alert' | 'news' | 'earnings' | 'dividend' | 'split';

export interface ChartEvent {
    time: Time;
    kind: EventKind;
    /** Price of the fill; marks without one sit above or below the bar. */
    price?: number;
    /** Short text on hover, e.g. "Bought 0.5 ETH at $2,410". */
    text?: string;
    color?: string;
}

const STYLE: Record<EventKind, { letter: string; color: string; below: boolean }> = {
    buy: { letter: 'B', color: '#089981', below: true },
    sell: { letter: 'S', color: '#f23645', below: false },
    add: { letter: '+', color: '#2688eb', below: true },
    remove: { letter: '−', color: '#ff9800', below: false },
    collect: { letter: '$', color: '#9c27b0', below: true },
    rebalance: { letter: 'R', color: '#00bcd4', below: true },
    alert: { letter: '!', color: '#ff9800', below: false },
    news: { letter: 'N', color: '#787b86', below: false },
    earnings: { letter: 'E', color: '#2962ff', below: false },
    dividend: { letter: 'D', color: '#089981', below: false },
    split: { letter: 'S', color: '#787b86', below: false },
};

/**
 * Markers on bars: your trades and LP actions (add, remove, collect fees, rebalance),
 * alerts, news, and for stocks earnings, dividends and splits. Hover shows the text.
 */
export class EventMarks {
    private readonly prim: PanePrimitive;
    private detachHandler: () => void;
    private hovered: ChartEvent | null = null;

    constructor(private readonly chart: Chart, private events: ChartEvent[], private readonly pane: Pane = chart.mainPane) {
        this.prim = { draw: (v) => this.draw(v), drawOverlay: (v) => this.drawTip(v) };
        pane.attachPrimitive(this.prim);
        this.detachHandler = chart.addInteractionHandler({
            pointerMove: (p) => this.move(p),
            cursor: () => (this.hovered ? 'pointer' : undefined),
        });
    }

    setEvents(events: ChartEvent[]): void {
        this.events = events;
        this.chart.invalidate();
    }

    destroy(): void {
        this.pane.detachPrimitive(this.prim);
        this.detachHandler();
        this.chart.invalidate();
    }

    private place(e: ChartEvent, v: { ps: PaneView['ps']; top: number }): { x: number; y: number; r: number } {
        const ts = this.chart.timeScale;
        const index = ts.timeToIndex(e.time);
        const x = ts.indexToX(index);
        const r = Math.max(6, Math.min(9, ts.barSpacing * 0.45));
        const st = STYLE[e.kind];
        if (e.price !== undefined) return { x, y: v.ps.priceToY(e.price), r };
        const bar = this.chart.getMainSeries()?.at(index);
        const hi = bar ? ('high' in bar ? bar.high : bar.value) : NaN;
        const lo = bar ? ('low' in bar ? bar.low : bar.value) : NaN;
        const y = st.below ? v.ps.priceToY(lo) + r + 6 : v.ps.priceToY(hi) - r - 6;
        return { x, y: isFinite(y) ? y : v.top + 20, r };
    }

    private draw(v: PaneView): void {
        const { ctx } = v;
        ctx.font = `600 ${v.theme.fontSize}px ${v.theme.fontFamily}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        for (const e of this.events) {
            const { x, y, r } = this.place(e, v);
            if (x < -20 || x > v.width + 20) continue;
            const st = STYLE[e.kind];
            const color = e.color ?? st.color;
            if (e.price !== undefined) {
                // Fill price: a small arrow pointing at the price.
                ctx.fillStyle = color;
                ctx.beginPath();
                const dir = st.below ? 1 : -1;
                ctx.moveTo(x, y);
                ctx.lineTo(x - r * 0.8, y + dir * r * 1.4);
                ctx.lineTo(x + r * 0.8, y + dir * r * 1.4);
                ctx.closePath();
                ctx.fill();
                continue;
            }
            ctx.fillStyle = color;
            ctx.beginPath();
            ctx.arc(x, y, r, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#ffffff';
            ctx.fillText(st.letter, x, y + 0.5);
        }
    }

    private drawTip(v: PaneView): void {
        const e = this.hovered;
        if (!e?.text) return;
        const { x, y, r } = this.place(e, v);
        const ctx = v.ctx;
        ctx.font = `${v.theme.fontSize + 1}px ${v.theme.fontFamily}`;
        const w = ctx.measureText(e.text).width + 16;
        const h = v.theme.fontSize + 12;
        const left = Math.max(4, Math.min(v.width - w - 4, x - w / 2));
        const top = y - r - h - 6 < v.top ? y + r + 6 : y - r - h - 6;
        ctx.fillStyle = v.theme.labelBackground;
        ctx.beginPath();
        ctx.roundRect(left, top, w, h, 4);
        ctx.fill();
        ctx.fillStyle = v.theme.labelText;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(e.text, left + 8, top + h / 2);
    }

    private move(p: ChartPointer): void {
        let found: ChartEvent | null = null;
        if (p.pane === this.pane) {
            const v = { ps: this.pane.priceScale, top: this.pane.top };
            for (const e of this.events) {
                const m = this.place(e, v);
                if (Math.hypot(m.x - p.x, m.y - p.y) <= m.r + 3) found = e;
            }
        }
        if (found !== this.hovered) {
            this.hovered = found;
            this.chart.invalidateOverlay();
        }
    }
}

export interface ConeOptions {
    /** Annualized volatility as a fraction, e.g. 0.65 = 65% (options IV or realized). */
    volatility: number;
    /** Bars forward the cone reaches. */
    bars: number;
    /** Standard deviations drawn: 1 ≈ 68% of outcomes, 2 ≈ 95%. */
    sigmas: number[];
    color: string;
}

/** Expected-move cone from the last price: where the price lands with 68% / 95% odds if volatility holds. */
export class ExpectedMoveCone {
    private readonly prim: PanePrimitive;
    private o: ConeOptions;

    constructor(private readonly chart: Chart, options: Partial<ConeOptions> & { volatility: number }, private readonly pane: Pane = chart.mainPane) {
        this.o = { bars: 30, sigmas: [1, 2], color: '#9c27b0', ...options };
        this.prim = { zOrder: 'bottom', draw: (v) => this.draw(v), autoscaleRange: () => this.range() };
        pane.attachPrimitive(this.prim);
    }

    update(options: Partial<ConeOptions>): void {
        Object.assign(this.o, options);
        this.chart.invalidate();
    }

    destroy(): void {
        this.pane.detachPrimitive(this.prim);
        this.chart.invalidate();
    }

    /** Price bounds after `bars` bars for each sigma. */
    bounds(bars: number): { sigma: number; low: number; high: number }[] {
        const last = this.chart.getMainSeries()?.lastPoint();
        if (!last) return [];
        const p = 'close' in last ? last.close : last.value;
        const years = (bars * this.chart.timeScale.intervalSeconds) / (365 * 86400);
        const s = this.o.volatility * Math.sqrt(years);
        return this.o.sigmas.map((k) => ({ sigma: k, low: p * Math.exp(-k * s), high: p * Math.exp(k * s) }));
    }

    private range(): { min: number; max: number } | null {
        const b = this.bounds(this.o.bars);
        if (!b.length) return null;
        const inner = b[0];
        return { min: inner.low, max: inner.high };
    }

    private draw(v: PaneView): void {
        const s = this.chart.getMainSeries();
        if (!s || !s.alignedLength) return;
        const ts = this.chart.timeScale;
        const i0 = s.alignedLength - 1;
        const x0 = ts.indexToX(i0);
        const { ctx, ps } = v;
        const steps = 24;
        for (const k of [...this.o.sigmas].sort((a, b) => b - a)) {
            const up: { x: number; y: number }[] = [];
            const down: { x: number; y: number }[] = [];
            for (let j = 0; j <= steps; j++) {
                const n = (this.o.bars * j) / steps;
                const b = this.bounds(n).find((x) => x.sigma === k)!;
                const x = ts.indexToX(i0 + n);
                up.push({ x, y: ps.priceToY(b.high) });
                down.push({ x, y: ps.priceToY(b.low) });
            }
            ctx.fillStyle = withAlpha(this.o.color, k === Math.min(...this.o.sigmas) ? 0.16 : 0.08);
            ctx.beginPath();
            ctx.moveTo(x0, up[0].y);
            up.forEach((p) => ctx.lineTo(p.x, p.y));
            [...down].reverse().forEach((p) => ctx.lineTo(p.x, p.y));
            ctx.closePath();
            ctx.fill();
            ctx.strokeStyle = withAlpha(this.o.color, 0.7);
            setLineStyle(ctx, 'dashed', 1);
            for (const line of [up, down]) {
                ctx.beginPath();
                line.forEach((p, j) => (j ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
                ctx.stroke();
            }
            const end = this.bounds(this.o.bars).find((x) => x.sigma === k)!;
            ctx.setLineDash([]);
            ctx.font = `${v.theme.fontSize}px ${v.theme.fontFamily}`;
            ctx.fillStyle = this.o.color;
            const xe = Math.min(up[up.length - 1].x + 4, v.width - 4);
            ctx.textAlign = xe < up[up.length - 1].x + 4 ? 'right' : 'left';
            ctx.textBaseline = 'middle';
            ctx.fillText(`${k}σ ${ps.format(end.high)}`, xe, up[up.length - 1].y);
            ctx.fillText(`${k}σ ${ps.format(end.low)}`, xe, down[down.length - 1].y);
        }
    }
}

export interface Strike {
    price: number;
    kind: 'call' | 'put';
    label?: string;
    /** Open interest or size: drawn as line thickness. */
    weight?: number;
}

/** Option strikes as horizontal lines (calls above, puts below), e.g. a hedge's legs or the biggest open interest. */
export class StrikeLines {
    private readonly prim: PanePrimitive;

    constructor(private readonly chart: Chart, private strikes: Strike[], private readonly pane: Pane = chart.mainPane) {
        this.prim = {
            draw: (v) => this.draw(v),
            axisLabels: () => this.strikes.map((s) => ({ price: s.price, background: s.kind === 'call' ? '#089981' : '#f23645' })),
        };
        pane.attachPrimitive(this.prim);
    }

    setStrikes(strikes: Strike[]): void {
        this.strikes = strikes;
        this.chart.invalidate();
    }

    destroy(): void {
        this.pane.detachPrimitive(this.prim);
        this.chart.invalidate();
    }

    private draw(v: PaneView): void {
        const { ctx, ps, width, dpr } = v;
        const maxW = Math.max(1, ...this.strikes.map((s) => s.weight ?? 1));
        for (const s of this.strikes) {
            const y = (Math.round(ps.priceToY(s.price) * dpr) + 0.5) / dpr;
            const color = s.kind === 'call' ? '#089981' : '#f23645';
            ctx.strokeStyle = withAlpha(color, 0.8);
            setLineStyle(ctx, 'dotted', 1 + (2 * (s.weight ?? 1)) / maxW);
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(width, y);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.font = `${v.theme.fontSize}px ${v.theme.fontFamily}`;
            ctx.fillStyle = color;
            ctx.textAlign = 'right';
            ctx.textBaseline = 'bottom';
            ctx.fillText(s.label ?? `${s.kind === 'call' ? 'Call' : 'Put'} ${ps.format(s.price)}`, width - 8, y - 2);
        }
    }
}
