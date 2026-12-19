import { PriceAxis } from './priceAxis';
import type { RenderContext } from './renderers';
import { Series, type SeriesSettings } from './series';
import type { ChartTheme, SeriesKind } from './types';

/** What a layer (drawing, indicator band, marks) gets when it draws. */
export interface PaneView extends RenderContext {
    pane: Pane;
    theme: ChartTheme;
}

/** Anything drawn on a pane besides series: drawings, bands, trade marks, alert lines. */
export interface PaneLayer {
    /** 'bottom' draws under the series, 'top' (default) over them. */
    depth?: 'under' | 'over';
    draw(view: PaneView): void;
    /** Drawn on the fast overlay layer, redrawn on every pointer move (hover, selection handles). */
    drawOverlay?(view: PaneView): void;
    /** Price range this layer wants visible when the pane auto-scales. */
    autoscaleRange?(from: number, to: number): { min: number; max: number } | null;
    /** Labels on the price axis (alert lines, drawing prices). */
    axisLabels?(view: PaneView): { price: number; text?: string; background: string; color?: string }[];
}

let seq = 0;

export class Pane {
    readonly id: string;
    readonly priceAxis = new PriceAxis();
    readonly series: Series[] = [];
    readonly layers: PaneLayer[] = [];
    weight: number;
    /** Folded down to a thin strip (set with chart.collapsePane). */
    collapsed = false;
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

    newSeries(type: SeriesKind, options: Partial<SeriesSettings> = {}): Series {
        const s = new Series(type, options, this.hooks.defaults());
        this.series.push(s);
        this.hooks.seriesAdded(s);
        return s;
    }

    dropSeries(series: Series): void {
        const i = this.series.indexOf(series);
        if (i < 0) return;
        this.series.splice(i, 1);
        series.onChange = undefined;
        this.hooks.seriesRemoved(series);
    }

    addLayer(p: PaneLayer): void {
        if (!this.layers.includes(p)) this.layers.push(p);
        this.hooks.changed();
    }

    removeLayer(p: PaneLayer): void {
        const i = this.layers.indexOf(p);
        if (i >= 0) this.layers.splice(i, 1);
        this.hooks.changed();
    }
}
