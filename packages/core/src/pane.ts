import { PriceScale } from './priceScale';
import type { RenderContext } from './renderers';
import { Series, type SeriesOptions } from './series';
import type { ChartTheme, SeriesType } from './types';

/** What a primitive (drawing, indicator band, marks) gets when it draws. */
export interface PaneView extends RenderContext {
    pane: Pane;
    theme: ChartTheme;
}

/** Anything drawn on a pane besides series: drawings, bands, trade marks, alert lines. */
export interface PanePrimitive {
    /** 'bottom' draws under the series, 'top' (default) over them. */
    zOrder?: 'bottom' | 'top';
    draw(view: PaneView): void;
    /** Drawn on the fast overlay layer, redrawn on every pointer move (hover, selection handles). */
    drawOverlay?(view: PaneView): void;
    /** Price range this primitive wants visible when the pane auto-scales. */
    autoscaleRange?(from: number, to: number): { min: number; max: number } | null;
    /** Labels on the price axis (alert lines, drawing prices). */
    axisLabels?(view: PaneView): { price: number; text?: string; background: string; color?: string }[];
}

let seq = 0;

export class Pane {
    readonly id: string;
    readonly priceScale = new PriceScale();
    readonly series: Series[] = [];
    readonly primitives: PanePrimitive[] = [];
    weight: number;
    /** Set by the chart from the layout. */
    top = 0;
    height = 0;

    constructor(
        private readonly hooks: {
            seriesAdded: (s: Series) => void;
            seriesRemoved: (s: Series) => void;
            changed: () => void;
            defaults: () => { up: string; down: string; accent: string };
        },
        weight = 1,
        id?: string,
    ) {
        this.id = id ?? `p${++seq}`;
        this.weight = weight;
    }

    addSeries(type: SeriesType, options: Partial<SeriesOptions> = {}): Series {
        const s = new Series(type, options, this.hooks.defaults());
        this.series.push(s);
        this.hooks.seriesAdded(s);
        return s;
    }

    removeSeries(series: Series): void {
        const i = this.series.indexOf(series);
        if (i < 0) return;
        this.series.splice(i, 1);
        series.onChange = undefined;
        this.hooks.seriesRemoved(series);
    }

    attachPrimitive(p: PanePrimitive): void {
        if (!this.primitives.includes(p)) this.primitives.push(p);
        this.hooks.changed();
    }

    detachPrimitive(p: PanePrimitive): void {
        const i = this.primitives.indexOf(p);
        if (i >= 0) this.primitives.splice(i, 1);
        this.hooks.changed();
    }
}
