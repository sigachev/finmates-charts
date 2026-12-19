import {
    Emitter, isBar, setLineStyle, withAlpha,
    type Bar, type Chart, type LineStyle, type Pane, type PanePrimitive, type PaneView, type Series, type SeriesPoint, type SeriesType, type Time,
} from '@finmates/charts-core';
import { INDICATOR_BY_ID } from './catalog';
import { defaultInputs, plotValues, type IndicatorDefinition, type IndicatorResult, type InputValue } from './types';

export interface PlotStyle {
    color?: string;
    lineWidth?: number;
    lineStyle?: LineStyle;
    visible?: boolean;
}

/** Saved form of an indicator (part of the chart layout). */
export interface IndicatorState {
    uid: string;
    type: string;
    inputs: Record<string, InputValue>;
    styles: Record<string, PlotStyle>;
    visible: boolean;
}

const KIND_TO_SERIES: Record<string, SeriesType> = {
    line: 'line',
    histogram: 'histogram',
    stepLine: 'stepLine',
    area: 'area',
    dots: 'dots',
};

let uidSeq = 0;

export class IndicatorInstance {
    readonly series = new Map<string, Series>();
    result: IndicatorResult = {};
    /** Number of bars the result was computed from. */
    count = 0;
    readonly primitive: PanePrimitive;

    constructor(
        readonly uid: string,
        readonly def: IndicatorDefinition,
        public inputs: Record<string, InputValue>,
        public styles: Record<string, PlotStyle>,
        public visible: boolean,
        readonly pane: Pane,
        readonly ownPane: boolean,
    ) {
        const self = this;
        this.primitive = {
            zOrder: 'bottom',
            draw(view: PaneView) {
                if (self.visible) self.drawExtras(view);
            },
            autoscaleRange() {
                return self.visible && self.def.range ? self.def.range : null;
            },
        };
    }

    /** Legend text, e.g. "RSI 14 close". */
    get label(): string {
        const args = this.def.inputs.map((i) => this.inputs[i.id]).filter((v) => typeof v !== 'boolean');
        return [this.def.shortName, ...args].join(' ');
    }

    plotStyle(plotId: string): Required<PlotStyle> {
        const plot = this.def.plots.find((p) => p.id === plotId)!;
        const st = this.styles[plotId] ?? {};
        return {
            color: st.color ?? plot.color,
            lineWidth: st.lineWidth ?? plot.lineWidth ?? 1,
            lineStyle: st.lineStyle ?? plot.lineStyle ?? 'solid',
            visible: st.visible ?? true,
        };
    }

    /** Values of every plot at a bar index (for the legend). */
    valuesAt(index: number): { id: string; title: string; value: number; color: string }[] {
        return this.def.plots
            .filter((p) => this.plotStyle(p.id).visible)
            .map((p) => {
                const v = plotValues(this.result, p.id)[index] ?? NaN;
                const c = this.result.colors?.[p.id]?.[index] ?? this.plotStyle(p.id).color;
                return { id: p.id, title: p.title, value: v, color: c };
            });
    }

    toState(): IndicatorState {
        return { uid: this.uid, type: this.def.id, inputs: { ...this.inputs }, styles: JSON.parse(JSON.stringify(this.styles)), visible: this.visible };
    }

    private drawExtras(view: PaneView): void {
        const { ctx, ps, ts, from, to, width, dpr } = view;
        for (const f of this.def.fills ?? []) {
            const a = plotValues(this.result, f.from);
            const b = plotValues(this.result, f.to);
            if (!a.length || !b.length) continue;
            const lo = Math.max(0, from - 1);
            const hi = Math.min(a.length - 1, b.length - 1, to + 1);
            // One polygon per run of segments with the same colour (top edge forward, bottom edge back):
            // far cheaper than a shape per bar when thousands of bars are visible.
            const above = new Path2D();
            const below = new Path2D();
            let i = lo;
            while (i < hi) {
                const ok = (k: number) => !isNaN(a[k]) && !isNaN(a[k + 1]) && !isNaN(b[k]) && !isNaN(b[k + 1]);
                if (!ok(i)) {
                    i++;
                    continue;
                }
                const isBelow = (k: number) => !!f.colorBelow && a[k] + a[k + 1] < b[k] + b[k + 1];
                const kind = isBelow(i);
                let e = i;
                while (e + 1 < hi && ok(e + 1) && isBelow(e + 1) === kind) e++;
                const path = kind ? below : above;
                path.moveTo(ts.indexToX(i), ps.priceToY(a[i]));
                for (let k = i + 1; k <= e + 1; k++) path.lineTo(ts.indexToX(k), ps.priceToY(a[k]));
                for (let k = e + 1; k >= i; k--) path.lineTo(ts.indexToX(k), ps.priceToY(b[k]));
                path.closePath();
                i = e + 1;
            }
            ctx.fillStyle = f.color;
            ctx.fill(above);
            if (f.colorBelow) {
                ctx.fillStyle = f.colorBelow;
                ctx.fill(below);
            }
        }
        for (const l of this.def.levels ?? []) {
            const y = (Math.round(ps.priceToY(l.value) * dpr) + 0.5) / dpr;
            ctx.strokeStyle = l.color;
            setLineStyle(ctx, l.lineStyle ?? 'dashed', 1);
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(width, y);
            ctx.stroke();
            ctx.setLineDash([]);
        }
        if (this.def.levels?.length && this.def.range) {
            // Soft background between the outer levels (RSI 30-70 band).
            const vals = this.def.levels.map((l) => l.value);
            const top = ps.priceToY(Math.max(...vals));
            const bottom = ps.priceToY(Math.min(...vals));
            ctx.fillStyle = withAlpha(this.def.plots[0].color, 0.06);
            ctx.fillRect(0, top, width, bottom - top);
        }
    }
}

export interface IndicatorEvents extends Record<string, unknown> {
    change: void;
}

/** Adds indicators to a chart and keeps them computed from the main series' bars. */
export class IndicatorManager extends Emitter<IndicatorEvents> {
    private items: IndicatorInstance[] = [];
    private unsub: () => void;

    constructor(private readonly chart: Chart, private source: Series) {
        super();
        this.unsub = chart.on('seriesData', ({ series, from }) => {
            if (series !== this.source) return;
            const bars = this.sourceBars();
            this.items.forEach((it) => {
                if (from === undefined || this.source.priceAction || !this.computeTail(it, bars, from)) this.compute(it, bars);
            });
        });
    }

    setSource(series: Series): void {
        this.source = series;
        this.items.forEach((it) => this.compute(it));
    }

    list(): readonly IndicatorInstance[] {
        return this.items;
    }

    get(uid: string): IndicatorInstance | undefined {
        return this.items.find((i) => i.uid === uid);
    }

    add(type: string, inputs: Partial<Record<string, InputValue>> = {}, opts: { uid?: string; styles?: Record<string, PlotStyle>; visible?: boolean } = {}): IndicatorInstance {
        const def = INDICATOR_BY_ID[type];
        if (!def) throw new Error(`Unknown indicator: ${type}`);
        const pane = def.overlay ? this.chart.mainPane : this.chart.addPane(1);
        const inst = new IndicatorInstance(
            opts.uid ?? `ind${Date.now().toString(36)}${++uidSeq}`,
            def,
            { ...defaultInputs(def), ...(inputs as Record<string, InputValue>) },
            opts.styles ?? {},
            opts.visible ?? true,
            pane,
            !def.overlay,
        );
        for (const plot of def.plots) {
            const st = inst.plotStyle(plot.id);
            const s = pane.addSeries(KIND_TO_SERIES[plot.kind], {
                title: plot.title,
                color: st.color,
                lineWidth: st.lineWidth,
                lineStyle: st.lineStyle,
                visible: inst.visible && st.visible,
                lastValueVisible: plot.kind !== 'histogram' || !def.overlay,
                precision: def.precision,
                format: type === 'volume' && plot.kind === 'histogram' ? 'volume' : 'price',
                legend: false,
            });
            inst.series.set(plot.id, s);
        }
        pane.attachPrimitive(inst.primitive);
        this.items.push(inst);
        this.compute(inst);
        this.emit('change', undefined);
        return inst;
    }

    update(uid: string, patch: { inputs?: Partial<Record<string, InputValue>>; styles?: Record<string, PlotStyle>; visible?: boolean }): void {
        const inst = this.get(uid);
        if (!inst) return;
        if (patch.inputs) inst.inputs = { ...inst.inputs, ...(patch.inputs as Record<string, InputValue>) };
        if (patch.styles) inst.styles = { ...inst.styles, ...patch.styles };
        if (patch.visible !== undefined) inst.visible = patch.visible;
        for (const plot of inst.def.plots) {
            const st = inst.plotStyle(plot.id);
            inst.series.get(plot.id)?.applyOptions({ color: st.color, lineWidth: st.lineWidth, lineStyle: st.lineStyle, visible: inst.visible && st.visible });
        }
        if (patch.inputs) this.compute(inst);
        this.chart.invalidate();
        this.emit('change', undefined);
    }

    remove(uid: string): void {
        const inst = this.get(uid);
        if (!inst) return;
        inst.series.forEach((s) => inst.pane.removeSeries(s));
        inst.pane.detachPrimitive(inst.primitive);
        if (inst.ownPane && inst.pane.series.length === 0) this.chart.removePane(inst.pane);
        this.items = this.items.filter((i) => i !== inst);
        this.emit('change', undefined);
    }

    clear(): void {
        [...this.items].forEach((i) => this.remove(i.uid));
    }

    toJSON(): IndicatorState[] {
        return this.items.map((i) => i.toState());
    }

    /** Replaces all indicators with a saved set. */
    load(states: IndicatorState[]): void {
        this.clear();
        for (const st of states) {
            if (!INDICATOR_BY_ID[st.type]) continue;
            this.add(st.type, st.inputs, { uid: st.uid, styles: st.styles, visible: st.visible });
        }
    }

    destroy(): void {
        this.unsub();
        this.clear();
    }

    private sourceBars(): Bar[] {
        const d = this.source.priceAction ? this.source.getDisplayData() : this.source.getData();
        // Bar series hold only bars; skip the copy.
        if (d.length && isBar(d[0]) && isBar(d[d.length - 1])) return d as Bar[];
        return d.filter(isBar) as Bar[];
    }

    private run(inst: IndicatorInstance, bars: Bar[]): IndicatorResult {
        try {
            return inst.def.compute(bars, inst.inputs, { interval: this.chart.timeScale.intervalSeconds, timeZone: this.chart.options.timeZone });
        } catch (e) {
            console.error(`finmates-charts: ${inst.def.id} failed`, e);
            return {};
        }
    }

    private compute(inst: IndicatorInstance, bars: Bar[] = this.sourceBars()): void {
        const result = this.run(inst, bars);
        inst.result = result;
        inst.count = bars.length;
        for (const plot of inst.def.plots) inst.series.get(plot.id)?.setData(this.points(inst, plot.id, bars, 0));
    }

    /** Plot points from index `start` on; values past the last bar (forward shifts) get extrapolated times. */
    private points(inst: IndicatorInstance, plotId: string, bars: readonly Bar[], start: number): SeriesPoint[] {
        const values = plotValues(inst.result, plotId);
        const colors = inst.result.colors?.[plotId];
        const n = bars.length;
        const interval = this.chart.timeScale.intervalSeconds;
        const out: SeriesPoint[] = [];
        for (let i = start; i < values.length; i++) {
            const v = values[i];
            if (v === undefined || isNaN(v)) continue;
            const time = i < n ? bars[i].time : bars[n - 1].time + (i - n + 1) * interval;
            out.push(colors?.[i] ? { time, value: v, color: colors[i] } : { time, value: v });
        }
        return out;
    }

    /**
     * Live update: only bars from `from` on changed. Recomputes a window of recent bars, checks it matches
     * the full result where they overlap (so the values have settled), and patches the end. Returns false
     * when that isn't safe; the caller then recomputes everything.
     */
    private computeTail(inst: IndicatorInstance, bars: Bar[], from: Time): boolean {
        const n = bars.length;
        let c = n;
        while (c > 0 && bars[c - 1].time >= from) c--;
        // Bars before `from` are unchanged (the series says so); they must all have been computed already.
        if (c === 0 || n - c > 50 || c > inst.count) return false;
        const warm = warmupFor(inst.def, inst.inputs);
        const s = c - 2 * warm;
        if (s <= 0) return false;
        const q = s + warm;
        const tail = this.run(inst, bars.slice(s));
        const plots = inst.def.plots.map((p) => p.id);
        const offsets: Record<string, number> = {};
        for (const id of plots) {
            const a = plotValues(inst.result, id);
            const b = plotValues(tail, id);
            const off = inst.def.cumulative ? a[q] - b[q - s] : 0;
            for (const k of [q, q + 1]) {
                if (!same(a[k], b[k - s] + off)) return false;
            }
            offsets[id] = off;
        }
        // Patch the stored arrays in place: copying 100k values per tick adds up.
        const next: IndicatorResult = { ...inst.result, colors: { ...inst.result.colors } };
        for (const id of plots) {
            const a = plotValues(inst.result, id);
            const b = plotValues(tail, id);
            const off = offsets[id];
            a.length = q;
            for (let i = q - s; i < b.length; i++) a.push(b[i] + off);
            next[id] = a;
            const ca = inst.result.colors?.[id];
            const cb = tail.colors?.[id];
            if (ca || cb) {
                const merged = ca ?? [];
                merged.length = q;
                for (let i = q - s; i < (cb?.length ?? 0); i++) merged.push(cb![i]);
                next.colors![id] = merged;
            }
        }
        inst.result = next;
        inst.count = n;
        const time = bars[q].time;
        for (const id of plots) inst.series.get(id)?.setTail(time, this.points(inst, id, bars, q));
        return true;
    }
}

function warmupFor(def: IndicatorDefinition, inputs: Record<string, InputValue>): number {
    if (def.warmup) return def.warmup(inputs);
    let longest = 1;
    for (const i of def.inputs) {
        const v = inputs[i.id];
        if (i.lookback && typeof v === 'number' && v > longest) longest = v;
    }
    return Math.max(300, Math.ceil(longest) * 40);
}

function same(a: number | undefined, b: number | undefined): boolean {
    const x = a ?? NaN;
    const y = b ?? NaN;
    if (isNaN(x) || isNaN(y)) return isNaN(x) && isNaN(y);
    return Math.abs(x - y) <= 1e-7 * Math.max(1, Math.abs(x));
}
