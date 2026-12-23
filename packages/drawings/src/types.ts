import type { ChartTheme, LineStyle, Time } from '@finmates/charts-core';

/** A point on the chart: a bar time and a price. Survives zooming, scrolling and changing the timeframe. */
export interface Anchor {
    time: Time;
    price: number;
}

export interface DrawingStyle {
    color: string;
    lineWidth: number;
    lineStyle: LineStyle;
    /** Fill for shapes (rectangle, ellipse, channel, ranges). */
    fill?: string;
    text?: string;
    fontSize?: number;
    extendLeft?: boolean;
    extendRight?: boolean;
    /** Fibonacci levels. */
    levels?: number[];
    showLabels?: boolean;
}

export interface Drawing {
    id: string;
    type: string;
    /** Index of the pane it sits on (0 = price pane). */
    pane: number;
    points: Anchor[];
    style: DrawingStyle;
    locked: boolean;
    visible: boolean;
}

/** Pixel position of an anchor. */
export interface Pt {
    x: number;
    y: number;
}

export interface DrawContext {
    ctx: CanvasRenderingContext2D;
    pts: Pt[];
    d: Drawing;
    width: number;
    top: number;
    bottom: number;
    theme: ChartTheme;
    selected: boolean;
    hovered: boolean;
    /** Price/time helpers for labels. */
    priceAt(y: number): number;
    formatPrice(p: number): string;
    barsBetween(a: Anchor, b: Anchor): number;
    formatDuration(seconds: number): string;
    xOfTime(t: Time): number;
    yOfPrice(p: number): number;
    /** Bars of the main series with from <= time <= to (tools computed from prices: regression, VWAP, volume profile). */
    bars(from: Time, to: Time): ToolBar[];
}

export type ToolGroup = 'Lines' | 'Channels' | 'Pitchforks' | 'Fibonacci' | 'Gann' | 'Patterns' | 'Shapes' | 'Measure' | 'Positions' | 'Annotations';

/** A bar as drawing tools see it. */
export interface ToolBar {
    time: Time;
    open: number;
    high: number;
    low: number;
    close: number;
    volume: number;
}

export interface ToolDef {
    type: string;
    name: string;
    group: ToolGroup;
    /** Clicks needed to place it; 0 = freehand (brush); Infinity = any number, finished with a double-click or Enter. */
    points: number;
    style: Partial<DrawingStyle>;
    draw(c: DrawContext): void;
    /** Distance in px from (x, y) to the drawing's body (not its handles); Infinity = miss. */
    hit(c: DrawContext, x: number, y: number): number;
    /** Points to fill in after the first clicks (positions build their target/stop from the entry). */
    complete?(points: Anchor[], helpers: { interval: number }): Anchor[];
    /** Price labels to show on the axis when selected (or always for horizontal lines). */
    axisPrices?(d: Drawing, selected: boolean): number[];
}
