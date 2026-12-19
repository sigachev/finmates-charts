import { Emitter } from './events';
import { Pane, type PanePrimitive, type PaneView } from './pane';
import { formatPrice, formatVolume, niceStep, type PriceScale } from './priceScale';
import { crisp, renderSeries, setLineStyle } from './renderers';
import { Series, type SeriesChange, type SeriesPoint } from './series';
import { formatCrosshairTime, timeMarks, type TimeZoneMode } from './timeLabels';
import { TimeScale } from './timeScale';
import { darkTheme, type ChartTheme, type PriceScaleMode, type Time } from './types';

export interface ChartOptions {
    theme: ChartTheme;
    timeZone: TimeZoneMode;
    /** Seconds per bar; used past the ends of the data. Inferred from the data when 0. */
    interval: number;
    timeAxisHeight: number;
    minPriceAxisWidth: number;
    crosshair: 'magnet' | 'free' | 'hidden';
    grid: boolean;
    /** Wheel zooms (true) or scrolls (false). */
    wheelZoom: boolean;
}

/** Where the pointer is, in chart terms. Given to interaction handlers (drawing tools). */
export interface ChartPointer {
    x: number;
    y: number;
    pane: Pane | null;
    /** Fractional bar index under x. */
    index: number;
    time: Time;
    price: number;
    shift: boolean;
    ctrl: boolean;
    alt: boolean;
    button: number;
    event: PointerEvent | MouseEvent;
}

/** Plugins that can take pointer input before the chart pans (drawing tools). */
export interface InteractionHandler {
    /** Return true to take the drag (the chart then won't pan). */
    pointerDown?(p: ChartPointer): boolean;
    pointerMove?(p: ChartPointer, dragging: boolean): void;
    pointerUp?(p: ChartPointer): void;
    /** Cursor to show when hovering; undefined leaves it to the chart. */
    cursor?(p: ChartPointer): string | undefined;
    doubleClick?(p: ChartPointer): boolean;
    keyDown?(e: KeyboardEvent): boolean;
    contextMenu?(p: ChartPointer): boolean;
}

export interface CrosshairInfo {
    index: number | null;
    time: Time | null;
    pane: Pane | null;
    price: number | null;
    x: number;
    y: number;
    /** Each series' point at the crosshair (or at the last bar when the pointer left). */
    points: Map<Series, SeriesPoint | undefined>;
}

export interface ChartEvents extends Record<string, unknown> {
    crosshairMove: CrosshairInfo;
    visibleRangeChange: { from: number; to: number; logicalFrom: number; logicalTo: number };
    /** The user scrolled close to the oldest bar: load more history. */
    needHistory: { firstTime: Time };
    click: ChartPointer;
    layoutChange: void;
    dataChange: void;
    /**
     * A series' data changed ('data' = replaced or bar added, 'update' = last bar changed). When only the
     * end changed, `from` is the time of the first changed point; earlier points are as they were.
     */
    seriesData: { series: Series; kind: 'data' | 'update'; from?: Time };
    contextMenu: ChartPointer;
}

type DragMode =
    | { kind: 'pan'; lastX: number; lastY: number; pane: Pane | null; samples: { t: number; x: number }[] }
    | { kind: 'priceScale'; pane: Pane; lastY: number; scale: PriceScale }
    | { kind: 'timeScale'; lastX: number }
    | { kind: 'resize'; above: Pane; below: Pane; lastY: number }
    | { kind: 'handler'; handler: InteractionHandler };

const SEPARATOR_HIT = 4;

export function createChart(container: HTMLElement, options: Partial<ChartOptions> = {}): Chart {
    return new Chart(container, options);
}

export class Chart extends Emitter<ChartEvents> {
    readonly timeScale = new TimeScale();
    readonly panes: Pane[] = [];
    options: ChartOptions;

    private root: HTMLDivElement;
    private base: HTMLCanvasElement;
    private overlay: HTMLCanvasElement;
    private bctx: CanvasRenderingContext2D;
    private octx: CanvasRenderingContext2D;
    private dpr = 1;
    private width = 0;
    private height = 0;
    private priceAxisWidth = 60;
    private mainSeries: Series | null = null;
    private indexOf = new Map<Time, number>();
    private handlers: InteractionHandler[] = [];
    private drag: DragMode | null = null;
    private pointers = new Map<number, { x: number; y: number }>();
    private pinch: { dist: number; mid: number } | null = null;
    private crosshair: { x: number; y: number } | null = null;
    private baseDirty = false;
    private overlayDirty = false;
    private frame = 0;
    private kinetic = 0;
    private resizeObserver: ResizeObserver;
    private historyAskedFor: Time | null = null;
    private syncedTime: Time | null = null;
    private lastRange = '';
    private destroyed = false;

    constructor(container: HTMLElement, options: Partial<ChartOptions>) {
        super();
        this.options = {
            theme: darkTheme,
            timeZone: 'local',
            interval: 0,
            timeAxisHeight: 26,
            minPriceAxisWidth: 56,
            crosshair: 'magnet',
            grid: true,
            wheelZoom: true,
            ...options,
        };
        this.root = document.createElement('div');
        this.root.style.cssText = 'position:relative;width:100%;height:100%;overflow:hidden;user-select:none;touch-action:none;';
        this.base = document.createElement('canvas');
        this.overlay = document.createElement('canvas');
        for (const c of [this.base, this.overlay]) {
            c.style.cssText = 'position:absolute;left:0;top:0;';
            this.root.appendChild(c);
        }
        this.overlay.tabIndex = 0;
        this.overlay.style.outline = 'none';
        // Keys go to the chart (arrows scroll, +/- zoom); screen readers get a short description.
        this.overlay.setAttribute('role', 'application');
        this.overlay.setAttribute('aria-roledescription', 'chart');
        this.overlay.setAttribute('aria-label', 'Price chart. Arrow keys scroll, plus and minus zoom, Home shows all, End goes to the latest bar.');
        container.appendChild(this.root);
        this.bctx = this.base.getContext('2d')!;
        this.octx = this.overlay.getContext('2d')!;
        this.addPane(3);
        this.bindEvents();
        this.resizeObserver = new ResizeObserver(() => this.resize());
        this.resizeObserver.observe(this.root);
        this.resize();
    }

    // ---------- panes and series ----------

    get mainPane(): Pane {
        return this.panes[0];
    }

    addPane(weight = 1, index?: number): Pane {
        const pane = new Pane(
            {
                seriesAdded: (s) => this.seriesAdded(s),
                seriesRemoved: (s) => this.seriesRemoved(s),
                changed: () => this.invalidate(),
                defaults: () => ({ up: this.options.theme.up, down: this.options.theme.down, accent: this.options.theme.accent }),
            },
            weight,
        );
        if (index === undefined) this.panes.push(pane);
        else this.panes.splice(index, 0, pane);
        this.layout();
        this.emit('layoutChange', undefined);
        return pane;
    }

    removePane(pane: Pane): void {
        if (pane === this.mainPane) return;
        const i = this.panes.indexOf(pane);
        if (i < 0) return;
        [...pane.series].forEach((s) => pane.removeSeries(s));
        this.panes.splice(i, 1);
        this.layout();
        this.emit('layoutChange', undefined);
    }

    movePane(pane: Pane, toIndex: number): void {
        const i = this.panes.indexOf(pane);
        if (i <= 0 || toIndex <= 0 || toIndex >= this.panes.length) return;
        this.panes.splice(i, 1);
        this.panes.splice(toIndex, 0, pane);
        this.layout();
        this.emit('layoutChange', undefined);
    }

    paneOf(series: Series): Pane | undefined {
        return this.panes.find((p) => p.series.includes(series));
    }

    /** The series whose bars define the time axis (by default the first series added). */
    setMainSeries(series: Series): void {
        this.mainSeries = series;
        this.rebuildTimeline();
    }

    getMainSeries(): Series | null {
        return this.mainSeries;
    }

    addInteractionHandler(h: InteractionHandler): () => void {
        this.handlers.unshift(h);
        return () => {
            this.handlers = this.handlers.filter((x) => x !== h);
        };
    }

    applyOptions(options: Partial<ChartOptions>): void {
        Object.assign(this.options, options);
        if (options.interval !== undefined) this.rebuildTimeline();
        this.invalidate();
    }

    setPriceScaleMode(mode: PriceScaleMode, pane: Pane = this.mainPane): void {
        pane.priceScale.mode = mode;
        pane.priceScale.autoScale = true;
        this.invalidate();
    }

    // ---------- coordinates (for plugins) ----------

    timeToX(time: Time): number {
        return this.timeScale.indexToX(this.timeScale.timeToIndex(time));
    }

    xToTime(x: number): Time {
        return this.timeScale.indexToTime(this.timeScale.xToNearestIndex(x));
    }

    get plotWidth(): number {
        return this.timeScale.width;
    }

    paneAt(y: number): Pane | null {
        return this.panes.find((p) => y >= p.top && y < p.top + p.height) ?? null;
    }

    /** Image of the chart (both layers) for sharing. */
    takeScreenshot(): HTMLCanvasElement {
        const c = document.createElement('canvas');
        c.width = this.base.width;
        c.height = this.base.height;
        const ctx = c.getContext('2d')!;
        ctx.drawImage(this.base, 0, 0);
        ctx.drawImage(this.overlay, 0, 0);
        return c;
    }

    get element(): HTMLElement {
        return this.root;
    }

    focus(): void {
        this.overlay.focus();
    }

    /** What screen readers announce for the chart (symbol, interval, last price). */
    setAccessibleLabel(text: string): void {
        this.overlay.setAttribute('aria-label', `${text} Arrow keys scroll, plus and minus zoom, Home shows all, End goes to the latest bar.`);
    }

    // ---------- rendering ----------

    invalidate(): void {
        this.baseDirty = true;
        this.overlayDirty = true;
        this.schedule();
    }

    invalidateOverlay(): void {
        this.overlayDirty = true;
        this.schedule();
    }

    resize(): void {
        const r = this.root.getBoundingClientRect();
        const w = Math.max(1, Math.floor(r.width));
        const h = Math.max(1, Math.floor(r.height));
        const dpr = window.devicePixelRatio || 1;
        if (w === this.width && h === this.height && dpr === this.dpr) return;
        this.width = w;
        this.height = h;
        this.dpr = dpr;
        for (const c of [this.base, this.overlay]) {
            c.width = Math.round(w * dpr);
            c.height = Math.round(h * dpr);
            c.style.width = `${w}px`;
            c.style.height = `${h}px`;
        }
        this.layout();
        this.invalidate();
    }

    destroy(): void {
        this.destroyed = true;
        cancelAnimationFrame(this.frame);
        cancelAnimationFrame(this.kinetic);
        this.resizeObserver.disconnect();
        this.root.remove();
        this.clear();
    }

    private schedule(): void {
        if (this.frame || this.destroyed) return;
        this.frame = requestAnimationFrame(() => {
            this.frame = 0;
            if (this.baseDirty) this.renderBase();
            if (this.overlayDirty) this.renderOverlay();
            this.baseDirty = false;
            this.overlayDirty = false;
        });
    }

    /** Draws synchronously (tests, screenshots). */
    renderNow(): void {
        cancelAnimationFrame(this.frame);
        this.frame = 0;
        this.renderBase();
        this.renderOverlay();
        this.baseDirty = this.overlayDirty = false;
    }

    private layout(): void {
        const t = this.options.theme;
        this.bctx.font = `${t.fontSize}px ${t.fontFamily}`;
        const plotHeight = Math.max(0, this.height - this.options.timeAxisHeight);
        this.priceAxisWidth = this.measureAxisWidth();
        this.timeScale.width = Math.max(0, this.width - this.priceAxisWidth);
        const total = this.panes.reduce((s, p) => s + p.weight, 0) || 1;
        let y = 0;
        this.panes.forEach((p, i) => {
            const h = i === this.panes.length - 1 ? plotHeight - y : Math.round((plotHeight * p.weight) / total);
            p.top = y;
            p.height = Math.max(0, h);
            p.priceScale.top = y;
            p.priceScale.height = p.height;
            for (const s of p.series) {
                s.overlayScale.top = y;
                s.overlayScale.height = p.height;
            }
            y += h;
        });
        this.timeScale.clampOffset();
    }

    private measureAxisWidth(): number {
        const ctx = this.bctx;
        const t = this.options.theme;
        ctx.font = `${t.fontSize}px ${t.fontFamily}`;
        let widest = 0;
        for (const p of this.panes) {
            const ps = p.priceScale;
            const r = ps.range();
            for (const v of [r.min, r.max]) {
                const price = ps.untransform(v);
                // Ticks use the axis precision; last-value labels use the series' own (often more decimals).
                for (const text of [ps.format(price, this.axisPrecision(p)), ps.format(price), ...p.series.map((s) => ps.format(price, s.options.precision))]) {
                    widest = Math.max(widest, ctx.measureText(text).width);
                }
            }
        }
        return Math.max(this.options.minPriceAxisWidth, Math.ceil(widest + 18));
    }

    private axisPrecision(pane: Pane): number | undefined {
        const main = pane.series.find((s) => s.options.scale === 'right' && s.options.visible);
        if (main?.options.precision !== undefined) return main.options.precision;
        const ps = pane.priceScale;
        if (ps.mode !== 'normal') return undefined;
        const r = ps.range();
        const step = niceStep((r.max - r.min) / Math.max(2, Math.floor(ps.height / 34)));
        return Math.max(0, Math.min(10, -Math.floor(Math.log10(step)) + (step < 1 ? 1 : 0)));
    }

    private seriesAdded(s: Series): void {
        s.onChange = (series, change) => this.seriesChanged(series, change);
        const pane = this.paneOf(s);
        if (pane) {
            s.overlayScale.top = pane.top;
            s.overlayScale.height = pane.height;
        }
        if (!this.mainSeries) this.mainSeries = s;
        this.seriesChanged(s, { kind: 'data' });
    }

    private seriesRemoved(s: Series): void {
        if (s === this.mainSeries) {
            this.mainSeries = this.panes.flatMap((p) => p.series)[0] ?? null;
            this.rebuildTimeline();
        }
        this.invalidate();
    }

    private seriesChanged(s: Series, change: SeriesChange): void {
        if (change.kind === 'options') {
            this.invalidate();
            return;
        }
        const ts = this.timeScale;
        const lastTime = (): Time | undefined => ts.getTimes()[ts.count - 1];
        let from: Time | undefined = change.kind === 'data' ? undefined : change.from;
        if (s === this.mainSeries) {
            if (from === undefined || !this.extendTimeline(s, from)) {
                this.rebuildTimeline();
                from = undefined;
            }
        } else if (from !== undefined) s.alignTail(from, this.indexOf, ts.count, lastTime(), ts.intervalSeconds);
        else s.align(this.indexOf, ts.count, lastTime(), ts.intervalSeconds);
        this.invalidate();
        this.emit('seriesData', { series: s, kind: change.kind === 'update' ? 'update' : 'data', from });
        this.emit('dataChange', undefined);
        this.emitCrosshair();
    }

    /**
     * Fast path for live data: the main series only changed at its end. Updates the time axis in place and
     * re-aligns just the end of every series. Returns false when a full rebuild is needed.
     */
    private extendTimeline(main: Series, from: Time): boolean {
        const ts = this.timeScale;
        const times = ts.getTimes() as Time[];
        if (!times.length) return false;
        const data = main.getDisplayData();
        let j = data.length;
        while (j > 0 && data[j - 1].time >= from) j--;
        let k = times.length;
        while (k > 0 && times[k - 1] >= from) k--;
        // Everything before the change must be the same bars as before.
        if (j !== k || (k > 0 && times[k - 1] !== data[k - 1].time)) return false;
        for (let i = k; i < times.length; i++) this.indexOf.delete(times[i]);
        times.length = k;
        for (let i = j; i < data.length; i++) {
            this.indexOf.set(data[i].time, times.length);
            times.push(data[i].time);
        }
        ts.setTimes(times, this.options.interval || ts.intervalSeconds);
        const last = times[times.length - 1];
        for (const p of this.panes) for (const s of p.series) s.alignTail(from, this.indexOf, times.length, last, ts.intervalSeconds);
        ts.clampOffset();
        return true;
    }

    private rebuildTimeline(): void {
        const data = this.mainSeries?.getDisplayData() ?? [];
        const times = data.map((p) => p.time);
        const oldCount = this.timeScale.count;
        const oldFirst = this.timeScale.getTimes()[0];
        this.indexOf = new Map(times.map((t, i) => [t, i]));
        this.timeScale.setTimes(times, this.options.interval || inferInterval(times));
        const interval = this.timeScale.intervalSeconds;
        for (const p of this.panes) for (const s of p.series) s.align(this.indexOf, times.length, times[times.length - 1], interval);
        // Prepended history keeps the view; first load shows the latest bars.
        if (oldCount === 0 && times.length > 0) this.timeScale.scrollToRealtime();
        if (oldFirst !== undefined && times[0] !== oldFirst) this.historyAskedFor = null;
        this.timeScale.clampOffset();
    }

    private autoscale(): void {
        const { from, to } = this.drawRange();
        for (const pane of this.panes) {
            const ps = pane.priceScale;
            let min = Infinity;
            let max = -Infinity;
            let base: number | undefined;
            const firstVisible = (s: Series) => {
                for (let i = Math.max(0, from); i <= to; i++) {
                    const p = s.at(i);
                    if (p) return Series.valueOf(p);
                }
                return undefined;
            };
            const relative = ps.mode === 'percent' || ps.mode === 'indexed';
            for (const s of pane.series) {
                if (!s.options.compare && s.options.scale !== 'overlay' && base === undefined && s.options.visible) base = firstVisible(s);
            }
            for (const s of pane.series) {
                s.scaleFactor = 1;
                if (s.options.compare && relative && base !== undefined) {
                    const v = firstVisible(s);
                    if (v) s.scaleFactor = base / v;
                }
                if (!s.options.visible) continue;
                const raw = s.minMax(from, to);
                if (!raw) continue;
                const mm = { min: raw.min * s.scaleFactor, max: raw.max * s.scaleFactor };
                if (s.options.scale === 'overlay') {
                    s.overlayScale.fit(Math.min(0, mm.min), mm.max, true);
                    continue;
                }
                if (base === undefined) base = firstVisible(s);
                min = Math.min(min, mm.min);
                max = Math.max(max, mm.max);
            }
            for (const prim of pane.primitives) {
                const r = prim.autoscaleRange?.(from, to);
                if (r) {
                    min = Math.min(min, r.min);
                    max = Math.max(max, r.max);
                }
            }
            if (base !== undefined) ps.base = base;
            if (isFinite(min) && isFinite(max)) ps.fit(min, max);
        }
    }

    /** Visible bar indices for drawing: like visibleRange, but reaching into the empty space right of the last bar. */
    private drawRange(): { from: number; to: number } {
        const ts = this.timeScale;
        const { from, to } = ts.visibleRange();
        return { from, to: Math.max(to, Math.min(Math.ceil(ts.xToIndex(ts.width)), ts.lastIndex + 1000)) };
    }

    private view(pane: Pane, ctx: CanvasRenderingContext2D, from: number, to: number): PaneView {
        return {
            ctx,
            dpr: this.dpr,
            ts: this.timeScale,
            ps: pane.priceScale,
            from,
            to,
            top: pane.top,
            bottom: pane.top + pane.height,
            width: this.timeScale.width,
            pane,
            theme: this.options.theme,
        };
    }

    private renderBase(): void {
        const ctx = this.bctx;
        const t = this.options.theme;
        const dpr = this.dpr;
        const ts = this.timeScale;
        const axisW = this.priceAxisWidth;
        this.autoscale();
        // Axis width can change with the visible prices; re-layout once if it did.
        const wanted = this.measureAxisWidth();
        if (Math.abs(wanted - axisW) > 4) {
            this.layout();
            this.autoscale();
        }
        const plotW = ts.width;
        const plotH = this.height - this.options.timeAxisHeight;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.font = `${t.fontSize}px ${t.fontFamily}`;
        ctx.textBaseline = 'middle';
        ctx.fillStyle = t.background;
        ctx.fillRect(0, 0, this.width, this.height);
        this.base.dataset.bg = t.background;

        const { from, to: lastVisible } = ts.visibleRange();
        const marks = ts.count ? timeMarks(ts.getTimes(), Math.max(0, from - 1), lastVisible, (i) => ts.indexToX(i), this.options.timeZone) : [];
        const { to } = this.drawRange();

        for (const pane of this.panes) {
            const v = this.view(pane, ctx, from, to);
            ctx.save();
            ctx.beginPath();
            ctx.rect(0, pane.top, plotW, pane.height);
            ctx.clip();
            if (this.options.grid) {
                ctx.strokeStyle = t.grid;
                ctx.lineWidth = 1 / dpr;
                ctx.beginPath();
                for (const m of marks) {
                    const x = crisp(ts.indexToX(m.index), dpr);
                    ctx.moveTo(x, pane.top);
                    ctx.lineTo(x, pane.top + pane.height);
                }
                for (const price of pane.priceScale.ticks()) {
                    const y = crisp(pane.priceScale.priceToY(price), dpr);
                    ctx.moveTo(0, y);
                    ctx.lineTo(plotW, y);
                }
                ctx.stroke();
            }
            for (const p of pane.primitives) if (p.zOrder === 'bottom') this.safeDraw(p, v);
            for (const s of pane.series) {
                if (s.options.priceLineVisible) this.drawPriceLine(s, v);
                renderSeries(s, v);
            }
            for (const p of pane.primitives) if (p.zOrder !== 'bottom') this.safeDraw(p, v);
            ctx.restore();
        }

        // Pane separators
        ctx.strokeStyle = t.border;
        ctx.lineWidth = 1 / dpr;
        ctx.beginPath();
        this.panes.slice(1).forEach((p) => {
            const y = crisp(p.top, dpr);
            ctx.moveTo(0, y);
            ctx.lineTo(this.width, y);
        });
        // Axis borders
        const ax = crisp(plotW, dpr);
        ctx.moveTo(ax, 0);
        ctx.lineTo(ax, plotH);
        const ty = crisp(plotH, dpr);
        ctx.moveTo(0, ty);
        ctx.lineTo(this.width, ty);
        ctx.stroke();

        // Price axes
        for (const pane of this.panes) this.drawPriceAxis(pane, from, to);

        // Time axis
        ctx.fillStyle = t.text;
        ctx.textAlign = 'center';
        const ty0 = plotH + this.options.timeAxisHeight / 2;
        for (const m of marks) {
            const x = ts.indexToX(m.index);
            if (x < 14 || x > plotW - 14) continue;
            ctx.font = `${m.weight >= 7 ? '600 ' : ''}${t.fontSize}px ${t.fontFamily}`;
            ctx.fillText(m.label, x, ty0);
        }
        ctx.font = `${t.fontSize}px ${t.fontFamily}`;
        this.checkRange();
    }

    private safeDraw(p: PanePrimitive, v: PaneView): void {
        try {
            p.draw(v);
        } catch (e) {
            console.error('finmates-charts: a primitive failed to draw', e);
        }
    }

    private drawPriceLine(s: Series, v: PaneView): void {
        const last = s.lastPoint();
        if (!last) return;
        const scale = s.options.scale === 'overlay' ? s.overlayScale : v.ps;
        const y = crisp(scale.priceToY(Series.valueOf(last) * s.scaleFactor), this.dpr);
        const { ctx } = v;
        ctx.strokeStyle = this.seriesColor(s, last);
        setLineStyle(ctx, 'dotted', 1);
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(v.width, y);
        ctx.stroke();
        ctx.setLineDash([]);
    }

    seriesColor(s: Series, p?: SeriesPoint): string {
        if (p && 'close' in p && s.isOhlc) return p.close >= p.open ? s.options.upColor : s.options.downColor;
        if (p && 'color' in p && p.color) return p.color;
        if (s.type === 'baseline' && p) return Series.valueOf(p) >= (isFinite(s.options.baseValue) ? s.options.baseValue : this.paneOf(s)?.priceScale.base ?? 0) ? s.options.upColor : s.options.downColor;
        return s.options.color;
    }

    private drawPriceAxis(pane: Pane, from: number, to: number): void {
        const ctx = this.bctx;
        const t = this.options.theme;
        const ps = pane.priceScale;
        const x0 = this.timeScale.width;
        const top = pane.top;
        const bottom = pane.top + pane.height;
        ctx.save();
        ctx.beginPath();
        ctx.rect(x0, top, this.priceAxisWidth, pane.height);
        ctx.clip();
        ctx.fillStyle = t.text;
        ctx.textAlign = 'left';
        const prec = this.axisPrecision(pane);
        for (const price of ps.ticks()) {
            const y = ps.priceToY(price);
            if (y < top + 6 || y > bottom - 6) continue;
            ctx.fillText(ps.format(price, prec), x0 + 8, y);
        }
        const labels: { y: number; text: string; bg: string; fg: string }[] = [];
        for (const s of pane.series) {
            if (!s.options.visible || !s.options.lastValueVisible) continue;
            const last = s.lastPoint();
            if (!last) continue;
            const value = Series.valueOf(last) * s.scaleFactor;
            const scale = s.options.scale === 'overlay' ? s.overlayScale : ps;
            const text = s.options.format === 'volume'
                ? formatVolume(value)
                : scale === ps ? ps.format(value, s.options.precision) : formatPrice(value, s.options.precision);
            labels.push({ y: scale.priceToY(value), text, bg: this.seriesColor(s, last), fg: '#ffffff' });
        }
        const view = this.view(pane, ctx, from, to);
        for (const prim of pane.primitives) {
            for (const l of prim.axisLabels?.(view) ?? []) {
                labels.push({ y: ps.priceToY(l.price), text: l.text ?? ps.format(l.price), bg: l.background, fg: l.color ?? '#ffffff' });
            }
        }
        // Spread labels that would overlap, keeping their order.
        const h = this.options.theme.fontSize + 9;
        labels.sort((a, b) => a.y - b.y);
        for (let i = 1; i < labels.length; i++) labels[i].y = Math.max(labels[i].y, labels[i - 1].y + h);
        const overflow = labels.length ? labels[labels.length - 1].y + h / 2 - bottom : 0;
        if (overflow > 0) {
            labels[labels.length - 1].y -= overflow;
            for (let i = labels.length - 2; i >= 0; i--) labels[i].y = Math.min(labels[i].y, labels[i + 1].y - h);
        }
        for (const l of labels) this.axisLabel(ctx, x0, l.y, l.text, l.bg, l.fg, top, bottom);
        ctx.restore();
    }

    private axisLabel(ctx: CanvasRenderingContext2D, x0: number, y: number, text: string, bg: string, fg: string, top: number, bottom: number): void {
        const h = this.options.theme.fontSize + 8;
        const cy = Math.max(top + h / 2, Math.min(bottom - h / 2, y));
        ctx.fillStyle = bg;
        roundRect(ctx, x0 + 1, cy - h / 2, this.priceAxisWidth - 2, h, 3);
        ctx.fill();
        ctx.fillStyle = fg;
        ctx.textAlign = 'left';
        ctx.fillText(text, x0 + 8, cy);
    }

    private renderOverlay(): void {
        const ctx = this.octx;
        const t = this.options.theme;
        ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
        ctx.clearRect(0, 0, this.width, this.height);
        ctx.font = `${t.fontSize}px ${t.fontFamily}`;
        ctx.textBaseline = 'middle';
        const { from, to } = this.drawRange();
        for (const pane of this.panes) {
            const v = this.view(pane, ctx, from, to);
            ctx.save();
            ctx.beginPath();
            ctx.rect(0, pane.top, this.timeScale.width, pane.height);
            ctx.clip();
            for (const p of pane.primitives) {
                try {
                    p.drawOverlay?.(v);
                } catch (e) {
                    console.error('finmates-charts: a primitive overlay failed', e);
                }
            }
            ctx.restore();
        }
        this.drawCrosshair(ctx);
        if (!this.crosshair && this.syncedTime !== null) this.drawSyncedCrosshair(ctx);
    }

    /** Crosshair time from another chart (multi-chart layouts): a vertical line at that time. */
    setSyncedCrosshair(time: Time | null): void {
        if (time === this.syncedTime) return;
        this.syncedTime = time;
        this.invalidateOverlay();
    }

    /** Shows the bars between two times (other charts in a layout follow the same dates). */
    setVisibleTimeRange(from: Time, to: Time): void {
        const ts = this.timeScale;
        ts.setVisibleRange(ts.timeToIndex(from), ts.timeToIndex(to));
        this.invalidate();
    }

    visibleTimeRange(): { from: Time; to: Time } | null {
        const ts = this.timeScale;
        if (!ts.count) return null;
        const r = ts.logicalRange();
        return { from: ts.indexToTime(Math.round(r.from)), to: ts.indexToTime(Math.round(r.to)) };
    }

    private drawSyncedCrosshair(ctx: CanvasRenderingContext2D): void {
        const ts = this.timeScale;
        if (!ts.count || this.syncedTime === null) return;
        const x = crisp(ts.indexToX(ts.timeToIndex(this.syncedTime)), this.dpr);
        if (x < 0 || x > ts.width) return;
        ctx.strokeStyle = this.options.theme.crosshair;
        setLineStyle(ctx, 'dashed', 1);
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, this.height - this.options.timeAxisHeight);
        ctx.stroke();
        ctx.setLineDash([]);
    }

    private drawCrosshair(ctx: CanvasRenderingContext2D): void {
        const c = this.crosshair;
        if (!c || this.options.crosshair === 'hidden' || this.drag?.kind === 'resize') return;
        const t = this.options.theme;
        const ts = this.timeScale;
        const plotH = this.height - this.options.timeAxisHeight;
        if (c.x > ts.width || c.y > plotH) return;
        const pane = this.paneAt(c.y);
        const index = ts.xToNearestIndex(c.x);
        const x = crisp(ts.indexToX(index), this.dpr);
        let y = c.y;
        if (this.options.crosshair === 'magnet' && pane) {
            const s = pane.series.find((ss) => ss.options.visible && ss.options.scale === 'right');
            const p = s?.at(index);
            if (p) {
                const candidates = 'high' in p ? [p.open, p.high, p.low, p.close] : [p.value];
                let best = y;
                let dist = Infinity;
                for (const v of candidates) {
                    const yy = pane.priceScale.priceToY(v);
                    if (Math.abs(yy - c.y) < dist) {
                        dist = Math.abs(yy - c.y);
                        best = yy;
                    }
                }
                if (dist < 30) y = best;
            }
        }
        const cy = crisp(y, this.dpr);
        ctx.strokeStyle = t.crosshair;
        setLineStyle(ctx, 'dashed', 1);
        ctx.lineWidth = 1 / this.dpr;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, plotH);
        if (pane) {
            ctx.moveTo(0, cy);
            ctx.lineTo(ts.width, cy);
        }
        ctx.stroke();
        ctx.setLineDash([]);
        if (pane) {
            const price = pane.priceScale.yToPrice(y);
            this.axisLabel(ctx, ts.width, y, pane.priceScale.format(price, this.axisPrecision(pane)), t.labelBackground, t.labelText, pane.top, pane.top + pane.height);
        }
        if (ts.count) {
            const label = formatCrosshairTime(ts.indexToTime(index), ts.intervalSeconds, this.options.timeZone);
            const w = ctx.measureText(label).width + 16;
            const lx = Math.max(0, Math.min(ts.width - w, x - w / 2));
            ctx.fillStyle = t.labelBackground;
            roundRect(ctx, lx, plotH + 2, w, this.options.timeAxisHeight - 4, 3);
            ctx.fill();
            ctx.fillStyle = t.labelText;
            ctx.textAlign = 'center';
            ctx.fillText(label, lx + w / 2, plotH + this.options.timeAxisHeight / 2);
        }
    }

    private checkRange(): void {
        const ts = this.timeScale;
        const { from, to } = ts.visibleRange();
        const logical = ts.logicalRange();
        const key = `${from}:${to}:${ts.barSpacing.toFixed(3)}:${ts.rightOffset.toFixed(3)}`;
        if (key !== this.lastRange) {
            this.lastRange = key;
            this.emit('visibleRangeChange', { from, to, logicalFrom: logical.from, logicalTo: logical.to });
        }
        if (ts.count > 0 && logical.from < 50) {
            const first = ts.getTimes()[0];
            if (this.historyAskedFor !== first) {
                this.historyAskedFor = first;
                this.emit('needHistory', { firstTime: first });
            }
        }
    }

    // ---------- interaction ----------

    private pointerFor(e: PointerEvent | MouseEvent): ChartPointer {
        const r = this.overlay.getBoundingClientRect();
        const x = e.clientX - r.left;
        const y = e.clientY - r.top;
        const pane = this.paneAt(y);
        const index = this.timeScale.xToIndex(x);
        return {
            x,
            y,
            pane,
            index,
            time: this.timeScale.indexToTime(Math.round(index)),
            price: pane ? pane.priceScale.yToPrice(y) : NaN,
            shift: e.shiftKey,
            ctrl: e.ctrlKey || e.metaKey,
            alt: e.altKey,
            button: e.button,
            event: e,
        };
    }

    private region(x: number, y: number): 'plot' | 'priceAxis' | 'timeAxis' | 'separator' {
        const plotH = this.height - this.options.timeAxisHeight;
        if (y >= plotH) return 'timeAxis';
        if (x >= this.timeScale.width) return 'priceAxis';
        if (this.panes.slice(1).some((p) => Math.abs(y - p.top) <= SEPARATOR_HIT)) return 'separator';
        return 'plot';
    }

    private bindEvents(): void {
        const el = this.overlay;
        el.addEventListener('pointerdown', (e) => this.onDown(e));
        el.addEventListener('pointermove', (e) => this.onMove(e));
        el.addEventListener('pointerup', (e) => this.onUp(e));
        el.addEventListener('pointercancel', (e) => this.onUp(e));
        el.addEventListener('pointerleave', () => {
            if (!this.drag) {
                this.crosshair = null;
                this.invalidateOverlay();
                this.emitCrosshair();
            }
        });
        el.addEventListener('wheel', (e) => this.onWheel(e), { passive: false });
        el.addEventListener('dblclick', (e) => this.onDoubleClick(e));
        el.addEventListener('contextmenu', (e) => {
            const p = this.pointerFor(e);
            e.preventDefault();
            if (this.handlers.some((h) => h.contextMenu?.(p))) return;
            this.emit('contextMenu', p);
        });
        el.addEventListener('keydown', (e) => this.onKey(e));
    }

    private onDown(e: PointerEvent): void {
        this.overlay.focus({ preventScroll: true });
        this.stopKinetic();
        this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        this.overlay.setPointerCapture(e.pointerId);
        if (this.pointers.size === 2) {
            const [a, b] = [...this.pointers.values()];
            this.drag = null;
            this.pinch = { dist: Math.hypot(a.x - b.x, a.y - b.y), mid: (a.x + b.x) / 2 - this.overlay.getBoundingClientRect().left };
            return;
        }
        const p = this.pointerFor(e);
        const region = this.region(p.x, p.y);
        if (region === 'plot') {
            for (const h of this.handlers) {
                if (h.pointerDown?.(p)) {
                    this.drag = { kind: 'handler', handler: h };
                    this.invalidate();
                    return;
                }
            }
            this.drag = { kind: 'pan', lastX: p.x, lastY: p.y, pane: p.pane, samples: [{ t: performance.now(), x: p.x }] };
            this.overlay.style.cursor = 'grabbing';
        } else if (region === 'priceAxis') {
            const pane = this.paneAt(p.y);
            if (pane) this.drag = { kind: 'priceScale', pane, lastY: p.y, scale: pane.priceScale };
        } else if (region === 'timeAxis') {
            this.drag = { kind: 'timeScale', lastX: p.x };
        } else {
            const below = this.panes.slice(1).find((pp) => Math.abs(p.y - pp.top) <= SEPARATOR_HIT)!;
            const above = this.panes[this.panes.indexOf(below) - 1];
            this.drag = { kind: 'resize', above, below, lastY: p.y };
        }
    }

    private onMove(e: PointerEvent): void {
        if (this.pointers.has(e.pointerId)) this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (this.pinch && this.pointers.size === 2) {
            const [a, b] = [...this.pointers.values()];
            const dist = Math.hypot(a.x - b.x, a.y - b.y);
            if (this.pinch.dist > 0) this.timeScale.zoom(dist / this.pinch.dist, this.pinch.mid);
            this.pinch.dist = dist;
            this.invalidate();
            return;
        }
        const p = this.pointerFor(e);
        const d = this.drag;
        if (d?.kind === 'handler') {
            d.handler.pointerMove?.(p, true);
            this.crosshair = { x: p.x, y: p.y };
            this.invalidate();
            return;
        }
        if (d?.kind === 'pan') {
            this.timeScale.pan(p.x - d.lastX);
            if (d.pane && !d.pane.priceScale.autoScale) d.pane.priceScale.shift(p.y - d.lastY);
            d.lastX = p.x;
            d.lastY = p.y;
            d.samples.push({ t: performance.now(), x: p.x });
            if (d.samples.length > 8) d.samples.shift();
            this.invalidate();
        } else if (d?.kind === 'priceScale') {
            d.scale.scaleBy(Math.exp((p.y - d.lastY) * 0.006));
            d.lastY = p.y;
            this.invalidate();
        } else if (d?.kind === 'timeScale') {
            this.timeScale.zoom(Math.exp(-(p.x - d.lastX) * 0.006), this.timeScale.width);
            d.lastX = p.x;
            this.invalidate();
        } else if (d?.kind === 'resize') {
            const dy = p.y - d.lastY;
            const total = d.above.height + d.below.height;
            const newAbove = Math.max(40, Math.min(total - 40, d.above.height + dy));
            const weights = d.above.weight + d.below.weight;
            d.above.weight = (weights * newAbove) / total;
            d.below.weight = weights - d.above.weight;
            d.lastY = p.y;
            this.layout();
            this.invalidate();
        } else {
            for (const h of this.handlers) h.pointerMove?.(p, false);
            this.overlay.style.cursor = this.cursorFor(p);
        }
        this.crosshair = { x: p.x, y: p.y };
        this.invalidateOverlay();
        this.emitCrosshair();
    }

    private cursorFor(p: ChartPointer): string {
        const region = this.region(p.x, p.y);
        if (region === 'priceAxis') return 'ns-resize';
        if (region === 'timeAxis') return 'ew-resize';
        if (region === 'separator') return 'row-resize';
        for (const h of this.handlers) {
            const c = h.cursor?.(p);
            if (c) return c;
        }
        return 'crosshair';
    }

    private onUp(e: PointerEvent): void {
        this.pointers.delete(e.pointerId);
        if (this.pointers.size < 2) this.pinch = null;
        const d = this.drag;
        this.drag = null;
        this.overlay.style.cursor = 'crosshair';
        if (!d) return;
        const p = this.pointerFor(e);
        if (d.kind === 'handler') {
            d.handler.pointerUp?.(p);
            this.invalidate();
        } else if (d.kind === 'pan') {
            const s = d.samples;
            const moved = s.length > 1 ? Math.abs(s[s.length - 1].x - s[0].x) : 0;
            if (moved < 3) this.emit('click', p);
            else this.startKinetic(s);
        }
    }

    private startKinetic(samples: { t: number; x: number }[]): void {
        const now = performance.now();
        const recent = samples.filter((s) => now - s.t < 100);
        if (recent.length < 2) return;
        const first = recent[0];
        const last = recent[recent.length - 1];
        let v = (last.x - first.x) / Math.max(1, last.t - first.t); // px per ms
        if (Math.abs(v) < 0.25) return;
        let prev = now;
        const step = () => {
            const t = performance.now();
            const dt = t - prev;
            prev = t;
            this.timeScale.pan(v * dt);
            v *= Math.pow(0.994, dt);
            this.invalidate();
            if (Math.abs(v) > 0.02) this.kinetic = requestAnimationFrame(step);
            else this.kinetic = 0;
        };
        this.kinetic = requestAnimationFrame(step);
    }

    private stopKinetic(): void {
        cancelAnimationFrame(this.kinetic);
        this.kinetic = 0;
    }

    private onWheel(e: WheelEvent): void {
        e.preventDefault();
        this.stopKinetic();
        const p = this.pointerFor(e);
        const region = this.region(p.x, p.y);
        const unit = e.deltaMode === 1 ? 16 : 1;
        const dx = e.deltaX * unit;
        const dy = e.deltaY * unit;
        if (region === 'priceAxis') {
            const pane = this.paneAt(p.y);
            pane?.priceScale.scaleBy(Math.exp(dy * 0.002));
        } else if (Math.abs(dx) > Math.abs(dy) || (e.shiftKey && !e.ctrlKey)) {
            this.timeScale.pan(-(Math.abs(dx) > Math.abs(dy) ? dx : dy));
        } else if (this.options.wheelZoom || e.ctrlKey) {
            this.timeScale.zoom(Math.exp(-dy * (e.ctrlKey ? 0.01 : 0.002)), Math.min(p.x, this.timeScale.width));
        } else {
            this.timeScale.pan(-dy);
        }
        this.invalidate();
    }

    private onDoubleClick(e: MouseEvent): void {
        const p = this.pointerFor(e);
        const region = this.region(p.x, p.y);
        if (region === 'priceAxis') {
            const pane = this.paneAt(p.y);
            if (pane) pane.priceScale.autoScale = true;
        } else if (region === 'timeAxis') {
            this.timeScale.barSpacing = 8;
            this.timeScale.scrollToRealtime();
        } else {
            this.handlers.some((h) => h.doubleClick?.(p));
        }
        this.invalidate();
    }

    private onKey(e: KeyboardEvent): void {
        if (this.handlers.some((h) => h.keyDown?.(e))) {
            this.invalidate();
            return;
        }
        const ts = this.timeScale;
        const step = e.shiftKey ? ts.barSpacing * 10 : ts.barSpacing;
        switch (e.key) {
            case 'ArrowLeft': ts.pan(step); break;
            case 'ArrowRight': ts.pan(-step); break;
            case 'ArrowUp': case '+': case '=': ts.zoom(1.15, ts.width); break;
            case 'ArrowDown': case '-': ts.zoom(1 / 1.15, ts.width); break;
            case 'Home': ts.fitContent(); break;
            case 'End': ts.scrollToRealtime(); break;
            default: return;
        }
        e.preventDefault();
        this.invalidate();
    }

    private emitCrosshair(): void {
        const c = this.crosshair;
        const ts = this.timeScale;
        const points = new Map<Series, SeriesPoint | undefined>();
        let index: number | null = null;
        if (c && c.x <= ts.width) index = Math.min(ts.lastIndex, Math.max(0, ts.xToNearestIndex(c.x)));
        const at = index ?? ts.lastIndex;
        for (const pane of this.panes) for (const s of pane.series) points.set(s, at >= 0 ? s.at(at) : undefined);
        const pane = c ? this.paneAt(c.y) : null;
        this.emit('crosshairMove', {
            index,
            time: index !== null ? ts.indexToTime(index) : null,
            pane,
            price: c && pane ? pane.priceScale.yToPrice(c.y) : null,
            x: c?.x ?? -1,
            y: c?.y ?? -1,
            points,
        });
    }
}

function inferInterval(times: Time[]): number {
    if (times.length < 2) return 60;
    const diffs: number[] = [];
    for (let i = 1; i < Math.min(times.length, 200); i++) diffs.push(times[i] - times[i - 1]);
    diffs.sort((a, b) => a - b);
    return diffs[Math.floor(diffs.length / 2)] || 60;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
}
