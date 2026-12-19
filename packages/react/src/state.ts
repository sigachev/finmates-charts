import { normalizeResolution, type BrickOptions, type PriceAxisMode, type Resolution, type SeriesKind, type TimeZoneMode } from '@finmates/charts-core';
import type { Drawing } from '@finmates/charts-drawings';
import type { IndicatorState } from '@finmates/charts-indicators';

export const CHART_STATE_VERSION = 2;

/** Everything needed to restore a chart: save it with your user, load it back with `initialState`. */
export interface ChartState {
    version: 2;
    symbol: string;
    interval: Resolution;
    chartType: SeriesKind;
    /** Box size, reversal and lines for Renko, Kagi, point & figure, line break and range. */
    brick?: Partial<BrickOptions>;
    scaleMode: PriceAxisMode;
    timeZone: TimeZoneMode | 'exchange';
    /** Symbols drawn on top of the main one for comparison. */
    compare?: string[];
    indicators: IndicatorState[];
    /** Drawings by symbol: each symbol keeps its own lines and shapes. */
    drawings: Record<string, Drawing[]>;
    /** What else is shown on the chart. */
    display?: DisplayOptions;
}

/** Optional extras on the chart, all off by default. */
export interface DisplayOptions {
    /** Price axis upside down (higher prices at the bottom). */
    invert?: boolean;
    /** Zooming in time zooms the price by the same amount, so slopes keep their angle. */
    lockRatio?: boolean;
    /** Time left until the current bar closes, under the last price. */
    countdown?: boolean;
    /** Labels at the highest and lowest price on screen. */
    highLow?: boolean;
    /** A dashed line where each day starts (intraday charts). */
    dayBreaks?: boolean;
    /** The symbol in large faint letters behind the chart. */
    watermark?: boolean;
}

export const DISPLAY_KEYS: (keyof DisplayOptions)[] = ['invert', 'lockRatio', 'countdown', 'highLow', 'dayBreaks', 'watermark'];

const TYPES: readonly string[] = [
    'candles', 'hollowCandles', 'bars', 'heikinAshi', 'volumeCandles', 'line', 'lineMarkers', 'stepLine', 'area', 'hlcArea',
    'baseline', 'columns', 'highLow', 'dots', 'renko', 'lineBreak', 'kagi', 'pointFigure', 'range',
];
const SCALES: readonly string[] = ['normal', 'log', 'percent', 'indexed'];

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined);

/**
 * Reads a saved state of any version (or anything else) and returns what can be used from it.
 * Version 1 kept one list of drawings; it becomes the drawings of that state's symbol.
 * Unknown fields are dropped and bad values left out, so a broken save can't break the chart.
 */
export function migrateChartState(raw: unknown): Partial<ChartState> | undefined {
    if (!isObj(raw)) return undefined;
    const out: Partial<ChartState> = { version: 2 };
    const symbol = str(raw.symbol);
    if (symbol) out.symbol = symbol;
    const interval = str(raw.interval);
    const r = interval ? normalizeResolution(interval) : null;
    if (r) out.interval = r;
    if (typeof raw.chartType === 'string' && TYPES.includes(raw.chartType)) out.chartType = raw.chartType as SeriesKind;
    if (typeof raw.scaleMode === 'string' && SCALES.includes(raw.scaleMode)) out.scaleMode = raw.scaleMode as PriceAxisMode;
    const tz = str(raw.timeZone);
    if (tz) out.timeZone = tz as ChartState['timeZone'];
    if (isObj(raw.brick)) out.brick = raw.brick as Partial<BrickOptions>;
    if (Array.isArray(raw.compare)) out.compare = raw.compare.filter((s): s is string => typeof s === 'string' && !!s).slice(0, 8);
    if (Array.isArray(raw.indicators)) out.indicators = raw.indicators.filter((i): i is IndicatorState => isObj(i) && typeof i.type === 'string');
    const okDrawing = (d: unknown): d is Drawing => isObj(d) && typeof d.type === 'string' && Array.isArray(d.points);
    if (Array.isArray(raw.drawings)) {
        // Version 1: one list, for the saved symbol.
        out.drawings = symbol ? { [symbol]: raw.drawings.filter(okDrawing) } : {};
    } else if (isObj(raw.drawings)) {
        out.drawings = {};
        for (const [k, v] of Object.entries(raw.drawings)) if (Array.isArray(v)) out.drawings[k] = v.filter(okDrawing);
    }
    if (isObj(raw.display)) {
        out.display = {};
        for (const k of DISPLAY_KEYS) if (typeof raw.display[k] === 'boolean') out.display[k] = raw.display[k] as boolean;
    }
    return out;
}
