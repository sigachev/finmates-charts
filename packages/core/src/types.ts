/** Unix time in seconds (UTC). */
export type Time = number;

export interface Bar {
    time: Time;
    open: number;
    high: number;
    low: number;
    close: number;
    volume?: number;
}

export interface ValuePoint {
    time: Time;
    value: number;
    /** Optional per-point colour (histograms, coloured lines). */
    color?: string;
}

export type SeriesType =
    | 'candles'
    | 'hollowCandles'
    | 'heikinAshi'
    | 'bars'
    | 'line'
    | 'stepLine'
    | 'area'
    | 'baseline'
    | 'histogram'
    | 'dots'
    | 'volumeCandles'
    | 'lineMarkers'
    | 'hlcArea'
    | 'highLow'
    | 'columns'
    | 'renko'
    | 'lineBreak'
    | 'kagi'
    | 'pointFigure'
    | 'range';

/** Types drawn from open/high/low/close (the rest draw one value per bar). */
export const OHLC_TYPES: readonly SeriesType[] = [
    'candles', 'hollowCandles', 'heikinAshi', 'bars', 'volumeCandles', 'hlcArea', 'highLow', 'columns',
    'renko', 'lineBreak', 'kagi', 'pointFigure', 'range',
];

/** Types that build their own bars from price moves, so the time axis follows those bars. */
export const PRICE_ACTION_TYPES: readonly SeriesType[] = ['renko', 'lineBreak', 'kagi', 'pointFigure', 'range'];

/** 'indexed' = the first visible value is 100 (comparing symbols). */
export type PriceScaleMode = 'normal' | 'log' | 'percent' | 'indexed';

export type LineStyle = 'solid' | 'dashed' | 'dotted';

export interface ChartTheme {
    background: string;
    text: string;
    textMuted: string;
    grid: string;
    border: string;
    crosshair: string;
    labelBackground: string;
    labelText: string;
    up: string;
    down: string;
    accent: string;
    fontFamily: string;
    fontSize: number;
}

export const darkTheme: ChartTheme = {
    background: '#141518',
    text: '#d6d8de',
    textMuted: '#8b8f98',
    grid: 'rgba(255,255,255,0.05)',
    border: 'rgba(255,255,255,0.10)',
    crosshair: 'rgba(214,216,222,0.55)',
    labelBackground: '#363a45',
    labelText: '#f2f3f5',
    up: '#26a69a',
    down: '#ef5350',
    accent: '#2688eb',
    fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
    fontSize: 11,
};

export const lightTheme: ChartTheme = {
    background: '#ffffff',
    text: '#1f2329',
    textMuted: '#6b7280',
    grid: 'rgba(0,0,0,0.06)',
    border: 'rgba(0,0,0,0.12)',
    crosshair: 'rgba(31,35,41,0.5)',
    labelBackground: '#1f2329',
    labelText: '#ffffff',
    up: '#089981',
    down: '#f23645',
    accent: '#2688eb',
    fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
    fontSize: 11,
};

export function isBar(p: unknown): p is Bar {
    return typeof p === 'object' && p !== null && 'open' in p && 'close' in p;
}
