import type { Bar, LineStyle } from '@finmates/charts-core';
import type { Values } from './math';

export type InputValue = number | string | boolean;

export interface InputDef {
    id: string;
    label: string;
    type: 'int' | 'float' | 'source' | 'select' | 'bool';
    default: InputValue;
    min?: number;
    max?: number;
    step?: number;
    options?: string[];
    /** A number of bars to look back (sets how much history live updates recompute). */
    lookback?: boolean;
}

export interface PlotDef {
    id: string;
    title: string;
    kind: 'line' | 'histogram' | 'stepLine' | 'area' | 'dots';
    color: string;
    lineWidth?: number;
    lineStyle?: LineStyle;
}

/** Fill between two plots (Bollinger Bands, Ichimoku cloud). */
export interface FillDef {
    id: string;
    title: string;
    from: string;
    to: string;
    color: string;
    /** Colour when `from` is below `to` (Ichimoku cloud turns red). */
    colorBelow?: string;
}

/** Horizontal reference lines (RSI 70/30). */
export interface LevelDef {
    value: number;
    title: string;
    color: string;
    lineStyle?: LineStyle;
}

export type ColorMap = Record<string, (string | undefined)[]>;

/** Plot values by plot id; `colors` holds optional per-bar colours by plot id. */
export type IndicatorResult = { [plot: string]: Values | ColorMap | undefined; colors?: ColorMap };

/** Facts about the data an indicator may need (session-anchored VWAP, annualised volatility). */
export interface ComputeContext {
    /** Seconds per bar. */
    interval: number;
    /** Time zone sessions are counted in ('UTC', 'local' or an IANA name like 'America/New_York'). */
    timeZone: string;
}

export function plotValues(r: IndicatorResult, id: string): Values {
    const v = r[id];
    return Array.isArray(v) ? v : [];
}

export interface IndicatorDefinition {
    id: string;
    name: string;
    /** Short name for the legend, e.g. "RSI". */
    shortName: string;
    category: 'Trend' | 'Momentum' | 'Volatility' | 'Volume' | 'Moving averages' | 'Other';
    /** true = drawn over the price; false = own pane. */
    overlay: boolean;
    inputs: InputDef[];
    plots: PlotDef[];
    fills?: FillDef[];
    levels?: LevelDef[];
    /** Fixed scale range (oscillators) instead of auto-fit. */
    range?: { min: number; max: number };
    precision?: number;
    /**
     * A running total from the first bar (OBV): recomputing only recent bars gives the same shape shifted
     * by a constant, which live updates correct for.
     */
    cumulative?: boolean;
    /** Bars of history a value needs to settle (defaults to 40x the largest length input, at least 300). */
    warmup?: (inputs: Record<string, InputValue>) => number;
    compute(bars: Bar[], inputs: Record<string, InputValue>, ctx: ComputeContext): IndicatorResult;
}

export function defaultInputs(def: IndicatorDefinition): Record<string, InputValue> {
    return Object.fromEntries(def.inputs.map((i) => [i.id, i.default]));
}
