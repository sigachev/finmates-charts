import { Emitter } from './events';
import { Pane, type PaneLayer, type PaneView } from './pane';
import { formatPrice, formatVolume, niceStep, type PriceAxis } from './priceAxis';
import { crisp, renderSeries, setLineStyle } from './renderers';
import { Series, type SeriesChange, type SeriesPoint } from './series';
import { formatCrosshairTime, parts, timeMarks, valueMarks, type TimeZoneMode } from './timeLabels';
import { TimeAxis } from './timeAxis';
import { darkTheme, type ChartTheme, type PriceAxisMode, type Time } from './types';

export interface ChartSettings {
    theme: ChartTheme;
    timeZone: TimeZoneMode;
    /** Seconds per bar; used past the ends of the data. Inferred from the data when 0. */
    interval: number;
    timeAxisHeight: number;
    minPriceAxisWidth: number;
    crosshair: 'magnet' | 'free' | 'hidden';
    /** true: lines both ways; 'horizontal' or 'vertical': only those; false: none. */
    grid: boolean | 'horizontal' | 'vertical';
    /** Wheel zooms (true) or scrolls (false). */
    wheelZoom: boolean;
    /** false: the wheel is left to the page (charts inside a scrolling page). */
    wheel: boolean;
    /**
     * false: a fixed view. No dragging, pinching, zooming, stretching the axes or moving with the keys; the
     * same stretch of time stays on screen when the chart changes width. Hovering or touching still shows
     * values, lines with handlers can still be dragged, and on touch screens the page scrolls under the finger.
     */
    scroll: boolean;
    /** Always shows all the data across the full width (small charts with a fixed view). */
    fitAll: boolean;
    /**
     * The x axis shows numbers instead of dates: the points' `time` is then any rising number (a price, a
     * strike) and this turns it into the label. For charts by price: liquidity or trades at each price, a payoff.
     */
    xFormat: ((value: number) => string) | null;
    /** Time left in the current bar, under the last price on the axis. */
    countdown: boolean;
    /** Marks the highest and lowest visible prices. */
    highLow: boolean;
    /** Dashed lines where a new day starts (intraday charts). */
    dayBreaks: boolean;
    /** Large faint text behind the price pane (the symbol, a brand). */
    watermark: string;
    /** A "+" next to the price axis at the pointer; a click reports `priceAction` (add an alert, a signal...). */
    axisPlus: boolean;
    /** Zooming the time axis zooms the price axis by the same amount, so slopes keep their angle. */
    lockRatio: boolean;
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
    hover: CrosshairInfo;
    viewChange: { from: number; to: number; logicalFrom: number; logicalTo: number };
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
    /** The "+" next to the price axis was clicked. */
    priceAction: ChartPointer;
}

type DragMode =
    | { kind: 'pan'; lastX: number; lastY: number; pane: Pane | null; samples: { t: number; x: number }[] }
    | { kind: 'priceAxis'; pane: Pane; lastY: number; scale: PriceAxis }
    | { kind: 'timeAxis'; lastX: number }
    | { kind: 'resize'; above: Pane; below: Pane; lastY: number }
    | { kind: 'handler'; handler: InteractionHandler };

const SEPARATOR_HIT = 4;
const COLLAPSED_HEIGHT = 24;

export function mountChart(container: HTMLElement, options: Partial<ChartSettings> = {}): Chart {
    return new Chart(container, options);
}

export class Chart extends Emitter<ChartEvents> {
    readonly timeAxis = new TimeAxis();
    readonly panes: Pane[] = [];
    options: ChartSettings;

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
    private maximized: Pane | null = null;
    private fixedTimes: Time[] | null = null;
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
    private clock: ReturnType<typeof setInterval> | null = null;

    constructor(container: HTMLElement, options: Partial<ChartSettings>) {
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
            wheel: true,
            scroll: true,
            fitAll: false,
            xFormat: null,
            countdown: false,
            highLow: false,
            dayBreaks: false,
            watermark: '',
            axisPlus: false,
            lockRatio: false,
            ...options,
        };
        this.root = document.createElement('div');
        this.root.style.cssText = `position:relative;width:100%;height:100%;overflow:hidden;user-select:none;touch-action:${this.options.scroll ? 'none' : 'pan-y'};`;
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
        this.newPane(3);
        this.bindEvents();
        this.resizeObserver = new ResizeObserver(() => this.resize());
        this.resizeObserver.observe(this.root);
        this.resize();
    }

    // ---------- panes and series ----------

    get mainPane(): Pane {
        return this.panes[0];
    }

    newPane(weight = 1, index?: number): Pane {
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

    dropPane(pane: Pane): void {
        if (pane === this.mainPane) return;
        const i = this.panes.indexOf(pane);
        if (i < 0) return;
        [...pane.series].forEach((s) => pane.dropSeries(s));
        this.panes.splice(i, 1);
        this.layout();
        this.emit('layoutChange', undefined);
    }

    /** Gives one pane the whole chart (null = back to normal). */
    maximizePane(pane: Pane | null): void {
        this.maximized = pane;
        this.layout();
        this.emit('layoutChange', undefined);
        this.invalidate();
    }

    get maximizedPane(): Pane | null {
        return this.maximized && this.panes.includes(this.maximized) ? this.maximized : null;
    }

    /** Folds a pane down to a thin strip, or opens it again. The main pane can't be collapsed. */
    collapsePane(pane: Pane, collapsed: boolean): void {
        if (pane === this.mainPane || pane.collapsed === collapsed) return;
        pane.collapsed = collapsed;
        this.layout();
        this.emit('layoutChange', undefined);
        this.invalidate();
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

    configure(options: Partial<ChartSettings>): void {
        Object.assign(this.options, options);
        if (options.interval !== undefined) this.rebuildTimeline();
        if (options.countdown !== undefined) this.syncClock();
        if (options.scroll !== undefined) this.root.style.touchAction = this.options.scroll ? 'none' : 'pan-y';
        this.invalidate();
    }

    /**
     * Sets the time axis yourself instead of taking it from the main series: every series is then placed
     * on these times. Use it when several series don't share the same points. null goes back to the main series.
     */
    setTimes(times: readonly Time[] | null): void {
        this.fixedTimes = times ? [...new Set(times)].sort((a, b) => a - b) : null;
        this.rebuildTimeline();
        this.invalidate();
    }

    setPriceAxisMode(mode: PriceAxisMode, pane: Pane = this.mainPane): void {
        pane.priceAxis.mode = mode;
        pane.priceAxis.autoFit = true;
        this.invalidate();
    }

    // ---------- coordinates (for plugins) ----------

    timeToX(time: Time): number {
        return this.timeAxis.indexToX(this.timeAxis.indexOfTime(time));
    }

    xToTime(x: number): Time {
        return this.timeAxis.timeOfIndex(this.timeAxis.xToNearestIndex(x));
    }

    get plotWidth(): number {
        return this.timeAxis.width;
    }

    paneAt(y: number): Pane | null {
        return this.panes.find((p) => y >= p.top && y < p.top + p.height) ?? null;
    }

    /** Image of the chart (both layers) for sharing. */
    snapshot(): HTMLCanvasElement {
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

    /** The countdown needs a redraw every second. */
    private syncClock(): void {
        if (this.options.countdown && !this.clock && !this.destroyed) this.clock = setInterval(() => this.invalidate(), 1000);
        else if (!this.options.countdown && this.clock) {
            clearInterval(this.clock);
            this.clock = null;
        }
    }

    /** Zooms the time axis; with lockRatio the price axis of the main pane follows. */
    private zoomTime(factor: number, anchorX: number): void {
        const ts = this.timeAxis;
        const before = ts.pxPerBar;
        ts.zoom(factor, anchorX);
        if (this.options.lockRatio && ts.pxPerBar !== before) this.mainPane.priceAxis.scaleBy(before / ts.pxPerBar);
    }

    destroy(): void {
        this.destroyed = true;
        if (this.clock) clearInterval(this.clock);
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
        const widthBefore = this.timeAxis.width;
        this.timeAxis.width = Math.max(0, this.width - this.priceAxisWidth);
        if (this.options.fitAll) this.timeAxis.fitAll();
        // A fixed view keeps the same stretch of time when the chart gets wider or narrower.
        else if (!this.options.scroll && widthBefore > 0 && this.timeAxis.width > 0 && this.timeAxis.width !== widthBefore) this.timeAxis.stretch(this.timeAxis.width / widthBefore);
        const big = this.maximized && this.panes.includes(this.maximized) ? this.maximized : null;
        const share = (p: Pane) => (big ? (p === big ? 1 : 0) : p.collapsed ? 0 : p.weight);
        // Collapsed panes keep a thin strip so their name stays visible and they can be opened again.
        const strip = big ? 0 : COLLAPSED_HEIGHT;
        const fixed = this.panes.reduce((s, p) => s + (!big && p.collapsed ? strip : 0), 0);
        const free = Math.max(0, plotHeight - fixed);
        const total = this.panes.reduce((s, p) => s + share(p), 0) || 1;
        const heights = this.panes.map((p) => (!big && p.collapsed ? strip : Math.round((free * share(p)) / total)));
        // Rounding leftovers go to the last open pane.
        let last = -1;
        this.panes.forEach((p, i) => share(p) > 0 && (last = i));
        if (last >= 0) heights[last] += plotHeight - heights.reduce((a, b) => a + b, 0);
        let y = 0;
        this.panes.forEach((p, i) => {
            const h = heights[i];
            p.top = y;
            p.height = Math.max(0, h);
            p.priceAxis.top = y;
            p.priceAxis.height = p.height;
            for (const s of p.series) {
                s.overlayAxis.top = y;
                s.overlayAxis.height = p.height;
            }
            y += h;
        });
        this.timeAxis.clampOffset();
    }

    private measureAxisWidth(): number {
        const ctx = this.bctx;
        const t = this.options.theme;
        ctx.font = `${t.fontSize}px ${t.fontFamily}`;
        let widest = 0;
        for (const p of this.panes) {
            const ps = p.priceAxis;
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
        const ps = pane.priceAxis;
        if (ps.mode !== 'normal') return undefined;
        const r = ps.range();
        const step = niceStep((r.max - r.min) / Math.max(2, Math.floor(ps.height / 34)));
        return Math.max(0, Math.min(10, -Math.floor(Math.log10(step)) + (step < 1 ? 1 : 0)));
    }

    private seriesAdded(s: Series): void {
        s.onChange = (series, change) => this.seriesChanged(series, change);
        const pane = this.paneOf(s);
        if (pane) {
            s.overlayAxis.top = pane.top;
            s.overlayAxis.height = pane.height;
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
        const ts = this.timeAxis;
        const lastTime = (): Time | undefined => ts.getTimes()[ts.count - 1];
        let from: Time | undefined = change.kind === 'data' ? undefined : change.from;
        if (s === this.mainSeries && !this.fixedTimes) {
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
        const ts = this.timeAxis;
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
        const times = this.fixedTimes ?? (this.mainSeries?.getDisplayData() ?? []).map((p) => p.time);
        const oldCount = this.timeAxis.count;
        const oldFirst = this.timeAxis.getTimes()[0];
        this.indexOf = new Map(times.map((t, i) => [t, i]));
        this.timeAxis.setTimes(times, this.options.interval || inferInterval(times));
        const interval = this.timeAxis.intervalSeconds;
        for (const p of this.panes) for (const s of p.series) s.align(this.indexOf, times.length, times[times.length - 1], interval);
        // Prepended history keeps the view; first load shows the latest bars.
        if (oldCount === 0 && times.length > 0) this.timeAxis.showLatest();
        if (oldFirst !== undefined && times[0] !== oldFirst) this.historyAskedFor = null;
        this.timeAxis.clampOffset();
    }

    private autoscale(): void {
        const { from, to } = this.drawRange();
        for (const pane of this.panes) {
            const ps = pane.priceAxis;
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
                    s.overlayAxis.fit(Math.min(0, mm.min), mm.max, true);
                    continue;
                }
                if (base === undefined) base = firstVisible(s);
                min = Math.min(min, mm.min);
                max = Math.max(max, mm.max);
            }
            for (const prim of pane.layers) {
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

    /** Visible bar indices for drawing: like barWindow, but reaching into the empty space right of the last bar. */
    private drawRange(): { from: number; to: number } {
        const ts = this.timeAxis;
        const { from, to } = ts.barWindow();
        return { from, to: Math.max(to, Math.min(Math.ceil(ts.xToIndex(ts.width)), ts.lastIndex + 1000)) };
    }

    private view(pane: Pane, ctx: CanvasRenderingContext2D, from: number, to: number): PaneView {
        return {
            ctx,
            dpr: this.dpr,
            ts: this.timeAxis,
            ps: pane.priceAxis,
            from,
            to,
            top: pane.top,
            bottom: pane.top + pane.height,
            width: this.timeAxis.width,
            pane,
            theme: this.options.theme,
        };
    }

    private renderBase(): void {
        const ctx = this.bctx;
        const t = this.options.theme;
        const dpr = this.dpr;
        const ts = this.timeAxis;
        const axisW = this.priceAxisWidth;
        if (this.options.fitAll) ts.fitAll();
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
        // Cleared first so a transparent background shows what is behind the chart.
        ctx.clearRect(0, 0, this.width, this.height);
        ctx.fillStyle = t.background;
        ctx.fillRect(0, 0, this.width, this.height);
        this.base.dataset.bg = t.background;

        const { from, to: lastVisible } = ts.barWindow();
        const xFormat = this.options.xFormat;
        const marks = !ts.count
            ? []
            : xFormat
              ? valueMarks(ts.getTimes(), from, lastVisible, ts.pxPerBar, xFormat)
              : timeMarks(ts.getTimes(), Math.max(0, from - 1), lastVisible, (i) => ts.indexToX(i), this.options.timeZone);
        const { to } = this.drawRange();

        for (const pane of this.panes) {
            // Hidden (another pane is maximized) or folded to a strip: nothing to draw.
            if (pane.height <= COLLAPSED_HEIGHT) continue;
            const v = this.view(pane, ctx, from, to);
            ctx.save();
            ctx.beginPath();
            ctx.rect(0, pane.top, plotW, pane.height);
            ctx.clip();
            if (this.options.grid) {
                ctx.strokeStyle = t.grid;
                ctx.lineWidth = 1 / dpr;
                ctx.beginPath();
                for (const m of this.options.grid === 'horizontal' ? [] : marks) {
                    const x = crisp(ts.indexToX(m.index), dpr);
                    ctx.moveTo(x, pane.top);
                    ctx.lineTo(x, pane.top + pane.height);
                }
                for (const price of this.options.grid === 'vertical' ? [] : pane.priceAxis.ticks()) {
                    const y = crisp(pane.priceAxis.priceToY(price), dpr);
                    ctx.moveTo(0, y);
                    ctx.lineTo(plotW, y);
                }
                ctx.stroke();
            }
            if (pane === this.mainPane && this.options.watermark) this.drawWatermark(pane);
            if (this.options.dayBreaks) this.drawDayBreaks(pane, from, to);
            for (const p of pane.layers) if (p.depth === 'under') this.safeDraw(p, v);
            for (const s of pane.series) {
                if (s.options.showPriceLine) this.drawPriceLine(s, v);
                renderSeries(s, v);
            }
            if (this.options.highLow && this.mainSeries && pane.series.includes(this.mainSeries)) this.drawHighLow(this.mainSeries, v);
            for (const p of pane.layers) if (p.depth !== 'under') this.safeDraw(p, v);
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

    private drawWatermark(pane: Pane): void {
        const ctx = this.bctx;
        const t = this.options.theme;
        const text = this.options.watermark;
        let size = Math.min(pane.height / 3.5, 96);
        ctx.save();
        ctx.font = `700 ${size}px ${t.fontFamily}`;
        const w = ctx.measureText(text).width;
        const room = this.timeAxis.width * 0.8;
        if (w > room) {
            size *= room / w;
            ctx.font = `700 ${size}px ${t.fontFamily}`;
        }
        ctx.fillStyle = t.text;
        ctx.globalAlpha = 0.06;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(text, this.timeAxis.width / 2, pane.top + pane.height / 2);
        ctx.restore();
    }

    /** Dashed vertical lines at the first bar of each day, when days are wide enough to tell apart. */
    private drawDayBreaks(pane: Pane, from: number, to: number): void {
        const ts = this.timeAxis;
        const interval = ts.intervalSeconds;
        if (interval >= 86400 || (86400 / interval) * ts.pxPerBar < 48) return;
        const times = ts.getTimes();
        const ctx = this.bctx;
        ctx.save();
        ctx.strokeStyle = this.options.theme.border;
        setLineStyle(ctx, 'dashed', 1);
        ctx.beginPath();
        let prev = from > 0 ? parts(times[from - 1], this.options.timeZone).d : -1;
        for (let i = from; i <= to && i < times.length; i++) {
            const d = parts(times[i], this.options.timeZone).d;
            if (prev !== -1 && d !== prev) {
                const x = crisp(ts.indexToX(i) - ts.pxPerBar / 2, this.dpr);
                ctx.moveTo(x, pane.top);
                ctx.lineTo(x, pane.top + pane.height);
            }
            prev = d;
        }
        ctx.stroke();
        ctx.restore();
    }

    /** Labels at the highest high and lowest low on screen. */
    private drawHighLow(s: Series, v: PaneView): void {
        let hi = -Infinity;
        let lo = Infinity;
        let hiAt = -1;
        let loAt = -1;
        const last = Math.min(v.to, this.timeAxis.lastIndex);
        for (let i = v.from; i <= last; i++) {
            const p = s.at(i);
            if (!p) continue;
            const h = 'high' in p ? p.high : p.value;
            const l = 'low' in p ? p.low : p.value;
            if (h > hi) { hi = h; hiAt = i; }
            if (l < lo) { lo = l; loAt = i; }
        }
        if (hiAt < 0 || hiAt === loAt && hi === lo) return;
        const { ctx, ps, theme } = v;
        ctx.save();
        ctx.font = `${theme.fontSize}px ${theme.fontFamily}`;
        ctx.fillStyle = theme.textMuted;
        ctx.strokeStyle = theme.textMuted;
        ctx.lineWidth = 1;
        ctx.textBaseline = 'middle';
        for (const [price, at, up] of [[hi, hiAt, true], [lo, loAt, false]] as const) {
            const x = this.timeAxis.indexToX(at);
            const y = ps.priceToY(price * s.scaleFactor);
            // The label goes to the side with more room; it sits just outside the bar.
            const right = x < v.width - 110;
            const dy = (ps.invert ? !up : up) ? -9 : 9;
            ctx.beginPath();
            ctx.moveTo(x, y);
            ctx.lineTo(x + (right ? 14 : -14), y + dy);
            ctx.stroke();
            ctx.textAlign = right ? 'left' : 'right';
            ctx.fillText(`${up ? 'High' : 'Low'} ${formatPrice(price, s.options.precision)}`, x + (right ? 18 : -18), y + dy);
        }
        ctx.restore();
    }

    /** "04:12" left in the current bar; empty when the bar is already over or bars don't follow time. */
    private countdownText(s: Series): string {
        if (s.priceAction) return '';
        const data = s.getData();
        const last = data[data.length - 1];
        if (!last) return '';
        const left = Math.floor(last.time + this.timeAxis.intervalSeconds - Date.now() / 1000);
        if (left <= 0 || left > this.timeAxis.intervalSeconds) return '';
        const d = Math.floor(left / 86400);
        const h = Math.floor((left % 86400) / 3600);
        const m = Math.floor((left % 3600) / 60);
        const sec = left % 60;
        const two = (n: number) => String(n).padStart(2, '0');
        if (d) return `${d}d ${h}h`;
        return h ? `${h}:${two(m)}:${two(sec)}` : `${two(m)}:${two(sec)}`;
    }

    private safeDraw(p: PaneLayer, v: PaneView): void {
        try {
            p.draw(v);
        } catch (e) {
            console.error('finmates-charts: a layer failed to draw', e);
        }
    }

    private drawPriceLine(s: Series, v: PaneView): void {
        const last = s.lastPoint();
        if (!last) return;
        const scale = s.options.scale === 'overlay' ? s.overlayAxis : v.ps;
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
        if (p && 'close' in p && s.isOhlc) return p.close >= p.open ? s.options.riseColor : s.options.fallColor;
        if (p && 'color' in p && p.color) return p.color;
        if (s.type === 'baseline' && p) return Series.valueOf(p) >= (isFinite(s.options.basePrice) ? s.options.basePrice : this.paneOf(s)?.priceAxis.base ?? 0) ? s.options.riseColor : s.options.fallColor;
        return s.options.color;
    }

    private drawPriceAxis(pane: Pane, from: number, to: number): void {
        if (pane.height <= COLLAPSED_HEIGHT) return;
        const ctx = this.bctx;
        const t = this.options.theme;
        const ps = pane.priceAxis;
        const x0 = this.timeAxis.width;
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
            if (!s.options.visible || !s.options.showLastValue) continue;
            const last = s.lastPoint();
            if (!last) continue;
            const value = Series.valueOf(last) * s.scaleFactor;
            const scale = s.options.scale === 'overlay' ? s.overlayAxis : ps;
            const text = s.options.format === 'volume'
                ? formatVolume(value)
                : scale === ps ? ps.format(value, s.options.precision) : formatPrice(value, s.options.precision);
            labels.push({ y: scale.priceToY(value), text, bg: this.seriesColor(s, last), fg: '#ffffff' });
            if (this.options.countdown && s === this.mainSeries) {
                const left = this.countdownText(s);
                if (left) labels.push({ y: scale.priceToY(value) + 0.01, text: left, bg: this.seriesColor(s, last), fg: '#ffffff' });
            }
        }
        const view = this.view(pane, ctx, from, to);
        for (const prim of pane.layers) {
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
        roundRect(ctx, x0 + 1, cy - h / 2, this.priceAxisWidth - 2, h, 4);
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
            if (pane.height <= COLLAPSED_HEIGHT) continue;
            const v = this.view(pane, ctx, from, to);
            ctx.save();
            ctx.beginPath();
            ctx.rect(0, pane.top, this.timeAxis.width, pane.height);
            ctx.clip();
            for (const p of pane.layers) {
                try {
                    p.drawOverlay?.(v);
                } catch (e) {
                    console.error('finmates-charts: a layer overlay failed', e);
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
    showTimes(from: Time, to: Time): void {
        const ts = this.timeAxis;
        ts.showIndices(ts.indexOfTime(from), ts.indexOfTime(to));
        this.invalidate();
    }

    shownTimes(): { from: Time; to: Time } | null {
        const ts = this.timeAxis;
        if (!ts.count) return null;
        const r = ts.indexWindow();
        return { from: ts.timeOfIndex(Math.round(r.from)), to: ts.timeOfIndex(Math.round(r.to)) };
    }

    private drawSyncedCrosshair(ctx: CanvasRenderingContext2D): void {
        const ts = this.timeAxis;
        if (!ts.count || this.syncedTime === null) return;
        const x = crisp(ts.indexToX(ts.indexOfTime(this.syncedTime)), this.dpr);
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
        const ts = this.timeAxis;
        const plotH = this.height - this.options.timeAxisHeight;
        if (c.x > ts.width || c.y > plotH) return;
        const pane = this.paneAt(c.y);
        const index = ts.xToNearestIndex(c.x);
        const x = crisp(ts.indexToX(index), this.dpr);
        const y = pane ? this.snappedY(c, pane) : c.y;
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
            const price = pane.priceAxis.yToPrice(y);
            this.axisLabel(ctx, ts.width, y, pane.priceAxis.format(price, this.axisPrecision(pane)), t.labelBackground, t.labelText, pane.top, pane.top + pane.height);
            if (this.options.axisPlus && pane === this.mainPane && !this.drag) {
                const size = t.fontSize + 8;
                const bx = ts.width - size - 1;
                const by = Math.max(pane.top, Math.min(pane.top + pane.height - size, y - size / 2));
                ctx.fillStyle = c.x >= bx ? t.accent : t.labelBackground;
                roundRect(ctx, bx, by, size, size, 3);
                ctx.fill();
                ctx.strokeStyle = t.labelText;
                ctx.lineWidth = 1.5;
                ctx.beginPath();
                ctx.moveTo(bx + size / 2 - 4, by + size / 2);
                ctx.lineTo(bx + size / 2 + 4, by + size / 2);
                ctx.moveTo(bx + size / 2, by + size / 2 - 4);
                ctx.lineTo(bx + size / 2, by + size / 2 + 4);
                ctx.stroke();
            }
        }
        if (ts.count) {
            const at = ts.timeOfIndex(index);
            const label = this.options.xFormat ? this.options.xFormat(at) : formatCrosshairTime(at, ts.intervalSeconds, this.options.timeZone);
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

    /** The crosshair's y: with the magnet it sticks to the nearest open, high, low or close within 30 px. */
    private snappedY(c: { x: number; y: number }, pane: Pane): number {
        if (this.options.crosshair !== 'magnet') return c.y;
        const index = this.timeAxis.xToNearestIndex(c.x);
        const s = pane.series.find((ss) => ss.options.visible && ss.options.scale === 'right');
        const p = s?.at(index);
        if (!p) return c.y;
        let best = c.y;
        let dist = Infinity;
        for (const v of 'high' in p ? [p.open, p.high, p.low, p.close] : [p.value]) {
            const yy = pane.priceAxis.priceToY(v);
            if (Math.abs(yy - c.y) < dist) {
                dist = Math.abs(yy - c.y);
                best = yy;
            }
        }
        return dist < 30 ? best : c.y;
    }

    private checkRange(): void {
        const ts = this.timeAxis;
        const { from, to } = ts.barWindow();
        const logical = ts.indexWindow();
        const key = `${from}:${to}:${ts.pxPerBar.toFixed(3)}:${ts.rightPad.toFixed(3)}`;
        if (key !== this.lastRange) {
            this.lastRange = key;
            this.emit('viewChange', { from, to, logicalFrom: logical.from, logicalTo: logical.to });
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
        const index = this.timeAxis.xToIndex(x);
        return {
            x,
            y,
            pane,
            index,
            time: this.timeAxis.timeOfIndex(Math.round(index)),
            price: pane ? pane.priceAxis.yToPrice(y) : NaN,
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
        if (x >= this.timeAxis.width) return 'priceAxis';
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
        if (!this.options.scroll) {
            // A fixed view: only layers with handlers (draggable lines) react to a press.
            const p = this.pointerFor(e);
            if (this.region(p.x, p.y) !== 'plot') return;
            // A touch has no hover before it, so the values show from the first contact.
            this.crosshair = { x: p.x, y: p.y };
            this.invalidateOverlay();
            this.emitCrosshair();
            for (const h of this.handlers) {
                if (h.pointerDown?.(p)) {
                    this.drag = { kind: 'handler', handler: h };
                    this.invalidate();
                    return;
                }
            }
            return;
        }
        if (this.pointers.size === 2) {
            const [a, b] = [...this.pointers.values()];
            this.drag = null;
            this.pinch = { dist: Math.hypot(a.x - b.x, a.y - b.y), mid: (a.x + b.x) / 2 - this.overlay.getBoundingClientRect().left };
            return;
        }
        const p = this.pointerFor(e);
        const region = this.region(p.x, p.y);
        if (region === 'plot') {
            if (this.overPlus(p) && e.button === 0) {
                this.emit('priceAction', { ...p, price: this.crosshairPrice() ?? p.price });
                return;
            }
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
            if (pane) this.drag = { kind: 'priceAxis', pane, lastY: p.y, scale: pane.priceAxis };
        } else if (region === 'timeAxis') {
            this.drag = { kind: 'timeAxis', lastX: p.x };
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
            if (this.pinch.dist > 0) this.zoomTime(dist / this.pinch.dist, this.pinch.mid);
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
            this.timeAxis.pan(p.x - d.lastX);
            if (d.pane && !d.pane.priceAxis.autoFit) d.pane.priceAxis.shift(p.y - d.lastY);
            d.lastX = p.x;
            d.lastY = p.y;
            d.samples.push({ t: performance.now(), x: p.x });
            if (d.samples.length > 8) d.samples.shift();
            this.invalidate();
        } else if (d?.kind === 'priceAxis') {
            d.scale.scaleBy(Math.exp((p.y - d.lastY) * 0.006));
            d.lastY = p.y;
            this.invalidate();
        } else if (d?.kind === 'timeAxis') {
            this.zoomTime(Math.exp(-(p.x - d.lastX) * 0.006), this.timeAxis.width);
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

    /** Whether the pointer is on the "+" strip next to the price axis. */
    private overPlus(p: ChartPointer): boolean {
        return this.options.axisPlus && p.pane === this.mainPane && this.crosshair !== null && p.x >= this.timeAxis.width - (this.options.theme.fontSize + 9) && p.x < this.timeAxis.width;
    }

    /** Price at the crosshair line (after the magnet), in the main pane. */
    private crosshairPrice(): number | null {
        const c = this.crosshair;
        const pane = c ? this.paneAt(c.y) : null;
        if (!c || !pane) return null;
        return pane.priceAxis.yToPrice(this.snappedY(c, pane));
    }

    private cursorFor(p: ChartPointer): string {
        const region = this.region(p.x, p.y);
        if (region === 'plot' && this.overPlus(p)) return 'pointer';
        if (!this.options.scroll && region !== 'plot') return 'default';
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
            this.timeAxis.pan(v * dt);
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
        if (!this.options.wheel || !this.options.scroll) return;
        e.preventDefault();
        this.stopKinetic();
        const p = this.pointerFor(e);
        const region = this.region(p.x, p.y);
        const unit = e.deltaMode === 1 ? 16 : 1;
        const dx = e.deltaX * unit;
        const dy = e.deltaY * unit;
        if (region === 'priceAxis') {
            const pane = this.paneAt(p.y);
            pane?.priceAxis.scaleBy(Math.exp(dy * 0.002));
        } else if (Math.abs(dx) > Math.abs(dy) || (e.shiftKey && !e.ctrlKey)) {
            this.timeAxis.pan(-(Math.abs(dx) > Math.abs(dy) ? dx : dy));
        } else if (this.options.wheelZoom || e.ctrlKey) {
            this.zoomTime(Math.exp(-dy * (e.ctrlKey ? 0.01 : 0.002)), Math.min(p.x, this.timeAxis.width));
        } else {
            this.timeAxis.pan(-dy);
        }
        this.invalidate();
    }

    private onDoubleClick(e: MouseEvent): void {
        const p = this.pointerFor(e);
        const region = this.region(p.x, p.y);
        if (!this.options.scroll && region !== 'plot') return;
        if (region === 'priceAxis') {
            const pane = this.paneAt(p.y);
            if (pane) pane.priceAxis.autoFit = true;
        } else if (region === 'timeAxis') {
            this.timeAxis.pxPerBar = 8;
            this.timeAxis.showLatest();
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
        if (!this.options.scroll) return;
        const ts = this.timeAxis;
        const step = e.shiftKey ? ts.pxPerBar * 10 : ts.pxPerBar;
        switch (e.key) {
            case 'ArrowLeft': ts.pan(step); break;
            case 'ArrowRight': ts.pan(-step); break;
            case 'ArrowUp': case '+': case '=': this.zoomTime(1.15, ts.width); break;
            case 'ArrowDown': case '-': this.zoomTime(1 / 1.15, ts.width); break;
            case 'Home': ts.showAll(); break;
            case 'End': ts.showLatest(); break;
            default: return;
        }
        e.preventDefault();
        this.invalidate();
    }

    private emitCrosshair(): void {
        const c = this.crosshair;
        const ts = this.timeAxis;
        const points = new Map<Series, SeriesPoint | undefined>();
        let index: number | null = null;
        if (c && c.x <= ts.width) index = Math.min(ts.lastIndex, Math.max(0, ts.xToNearestIndex(c.x)));
        const at = index ?? ts.lastIndex;
        for (const pane of this.panes) for (const s of pane.series) points.set(s, at >= 0 ? s.at(at) : undefined);
        const pane = c ? this.paneAt(c.y) : null;
        this.emit('hover', {
            index,
            time: index !== null ? ts.timeOfIndex(index) : null,
            pane,
            price: c && pane ? pane.priceAxis.yToPrice(c.y) : null,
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
