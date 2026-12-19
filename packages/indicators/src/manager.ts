import {
    Emitter, isBar, setLineStyle, withAlpha,
    type Bar, type Chart, type LineStyle, type Pane, type PanePrimitive, type PaneView, type Series, type SeriesType,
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
            const hi = Math.min(a.length - 1, to + 1);
            for (let i = lo; i < hi; i++) {
                const a0 = a[i], a1 = a[i + 1], b0 = b[i], b1 = b[i + 1];
                if ([a0, a1, b0, b1].some((v) => isNaN(v))) continue;
                const x0 = ts.indexToX(i);
                const x1 = ts.indexToX(i + 1);
                ctx.fillStyle = f.colorBelow && a0 + a1 < b0 + b1 ? f.colorBelow : f.color;
                ctx.beginPath();
                ctx.moveTo(x0, ps.priceToY(a0));
                ctx.lineTo(x1, ps.priceToY(a1));
                ctx.lineTo(x1, ps.priceToY(b1));
                ctx.lineTo(x0, ps.priceToY(b0));
                ctx.closePath();
                ctx.fill();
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
        this.unsub = chart.on('seriesData', ({ series }) => {
            if (series === this.source) this.items.forEach((it) => this.compute(it));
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

    private compute(inst: IndicatorInstance): void {
        const bars = (this.source.priceAction ? this.source.getDisplayData() : this.source.getData()).filter(isBar) as Bar[];
        let result: IndicatorResult;
        try {
            result = inst.def.compute(bars, inst.inputs, { interval: this.chart.timeScale.intervalSeconds, timeZone: this.chart.options.timeZone });
        } catch (e) {
            console.error(`finmates-charts: ${inst.def.id} failed`, e);
            result = {};
        }
        inst.result = result;
        for (const plot of inst.def.plots) {
            const values = plotValues(result, plot.id);
            const colors = result.colors?.[plot.id];
            const points = [];
            for (let i = 0; i < bars.length; i++) {
                const v = values[i];
                if (v === undefined || isNaN(v)) continue;
                points.push(colors?.[i] ? { time: bars[i].time, value: v, color: colors[i] } : { time: bars[i].time, value: v });
            }
            inst.series.get(plot.id)?.setData(points);
        }
    }
}
