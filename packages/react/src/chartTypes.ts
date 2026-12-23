import type { SeriesKind } from '@finmates/charts-core';

/** Every chart type of the main series, in the order of the chart type menu. */
export const CHART_TYPES: { type: SeriesKind; label: string; group: 'Time' | 'Price action' }[] = [
    { type: 'bars', label: 'Bars', group: 'Time' },
    { type: 'candles', label: 'Candles', group: 'Time' },
    { type: 'hollowCandles', label: 'Hollow candles', group: 'Time' },
    { type: 'volumeCandles', label: 'Volume candles', group: 'Time' },
    { type: 'heikinAshi', label: 'Heikin Ashi', group: 'Time' },
    { type: 'line', label: 'Line', group: 'Time' },
    { type: 'lineMarkers', label: 'Line with markers', group: 'Time' },
    { type: 'stepLine', label: 'Step line', group: 'Time' },
    { type: 'area', label: 'Area', group: 'Time' },
    { type: 'hlcArea', label: 'HLC area', group: 'Time' },
    { type: 'baseline', label: 'Baseline', group: 'Time' },
    { type: 'columns', label: 'Columns', group: 'Time' },
    { type: 'highLow', label: 'High-low', group: 'Time' },
    { type: 'dots', label: 'Dots', group: 'Time' },
    { type: 'renko', label: 'Renko', group: 'Price action' },
    { type: 'lineBreak', label: 'Line break', group: 'Price action' },
    { type: 'kagi', label: 'Kagi', group: 'Price action' },
    { type: 'pointFigure', label: 'Point & figure', group: 'Price action' },
    { type: 'range', label: 'Range', group: 'Price action' },
];
