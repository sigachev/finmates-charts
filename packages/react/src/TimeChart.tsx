import { useEffect, useMemo, useRef, type CSSProperties } from 'react';
import {
    MarksLayer,
    PriceLines,
    darkTheme,
    lightTheme,
    mountChart,
    type Bar,
    type BarMark,
    type Chart,
    type ChartTheme,
    type LineStyle,
    type PriceAxisMode,
    type PriceLine,
    type Series,
    type SeriesKind,
    type Time,
    type TimeZoneMode,
    type ValuePoint,
} from '@finmates/charts-core';

/** One line, area or set of bars in a `<TimeChart>`. */
export interface TimeChartSeries {
    id: string;
    /** Default 'line'. */
    type?: SeriesKind;
    /** Oldest first. Times are Unix seconds. */
    data: readonly (ValuePoint | Bar)[];
    color?: string;
    /** Candles, bars and baselines: the colours for up and down. Default: the theme's. */
    riseColor?: string;
    fallColor?: string;
    lineWidth?: number;
    lineStyle?: LineStyle;
    /** Area fill: [top, bottom]. Give the same colour twice for a solid band. */
    fill?: readonly [string, string];
    /** Baseline charts: values above are drawn in the up colour, below in the down colour. */
    basePrice?: number;
    /** A label with the last value on the axis. Default false. */
    lastValue?: boolean;
    /** 'overlay' draws the series on its own scale (volume under a price). */
    scale?: 'right' | 'overlay';
    hidden?: boolean;
}

/** What is under the pointer: the time and each series' value there (by series id). */
export interface TimeChartHover {
    time: Time;
    values: Record<string, number | undefined>;
    points: Record<string, ValuePoint | Bar | undefined>;
}

export interface TimeChartProps {
    series: readonly TimeChartSeries[];
    height?: number | string;
    theme?: 'dark' | 'light';
    themeOverrides?: Partial<ChartTheme>;
    /** Arrows or lettered dots on dates (deposits, trades, range changes). */
    marks?: readonly BarMark[];
    /** Horizontal lines with a label (a range edge, an average cost, an alert). */
    lines?: readonly PriceLine[];
    onLineMove?: (line: PriceLine, price: number) => void;
    /** Text for values on the axis and its labels, e.g. (v) => `$${Math.round(v)}`. */
    format?: (value: number) => string;
    scaleMode?: PriceAxisMode;
    timeZone?: TimeZoneMode;
    /** Seconds between points when they are evenly spaced; worked out from the data when omitted. */
    interval?: number;
    /** Only this part of the data is shown (the rest stays loaded). Default: everything. */
    from?: Time;
    to?: Time;
    /** true: the reader can drag and pinch to move around. Default false: a fixed view that shows everything. */
    interactive?: boolean;
    grid?: boolean;
    /** Called with what is under the pointer, and with null when it leaves. */
    onHover?: (hover: TimeChartHover | null) => void;
    /** Read out to screen readers, e.g. "Portfolio value, last 12 months". */
    label?: string;
    className?: string;
    style?: CSSProperties;
}

const valueOf = (p: ValuePoint | Bar | undefined) => (p ? ('close' in p ? p.close : p.value) : undefined);

function settings(s: TimeChartSeries, t: ChartTheme) {
    return {
        title: s.id,
        color: s.color ?? t.accent,
        riseColor: s.riseColor ?? t.up,
        fallColor: s.fallColor ?? t.down,
        lineWidth: s.lineWidth ?? 2,
        lineStyle: s.lineStyle ?? ('solid' as LineStyle),
        fillTop: s.fill?.[0],
        fillBottom: s.fill?.[1],
        basePrice: s.basePrice ?? NaN,
        showLastValue: !!s.lastValue,
        showPriceLine: false,
        scale: s.scale ?? ('right' as const),
        visible: !s.hidden,
        legend: false,
    };
}

/**
 * A plain time-series chart: lines, areas and bars over time with hover values, no toolbars.
 * For portfolio value, profit per month, pool history, a price in an article. Use `<FinmatesChart>`
 * when the reader needs intervals, indicators and drawing tools.
 */
export function TimeChart({
    series,
    height = 240,
    theme = 'dark',
    themeOverrides,
    marks,
    lines,
    onLineMove,
    format,
    scaleMode = 'normal',
    timeZone = 'UTC',
    interval = 0,
    from,
    to,
    interactive = false,
    grid = true,
    onHover,
    label,
    className,
    style,
}: TimeChartProps) {
    const host = useRef<HTMLDivElement>(null);
    const chartRef = useRef<Chart | null>(null);
    const made = useRef(new Map<string, Series>());
    const extras = useRef<{ marks: MarksLayer; lines: PriceLines } | null>(null);
    const hoverRef = useRef(onHover);
    hoverRef.current = onHover;
    const moveRef = useRef(onLineMove);
    moveRef.current = onLineMove;
    // Keyed by content: an inline `themeOverrides={{...}}` must not rebuild the chart's theme on every render.
    const overridesKey = JSON.stringify(themeOverrides ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    const t = useMemo<ChartTheme>(() => ({ ...(theme === 'light' ? lightTheme : darkTheme), ...themeOverrides }), [theme, overridesKey]);
    const lastHover = useRef('');

    useEffect(() => {
        const el = host.current;
        if (!el) return;
        const chart = mountChart(el, { theme: t, timeZone, interval, grid, scroll: interactive, wheel: false, fitAll: !interactive });
        chartRef.current = chart;
        extras.current = {
            marks: new MarksLayer(chart),
            lines: new PriceLines(chart, { onMove: (line, price) => moveRef.current?.(line, price) }),
        };
        const off = chart.on('hover', (h) => {
            const cb = hoverRef.current;
            if (!cb) return;
            if (h.index === null || h.time === null) {
                if (lastHover.current !== '') cb(null);
                lastHover.current = '';
                return;
            }
            const values: TimeChartHover['values'] = {};
            const points: TimeChartHover['points'] = {};
            for (const [id, s] of made.current) {
                const p = h.points.get(s) as ValuePoint | Bar | undefined;
                points[id] = p;
                values[id] = valueOf(p);
            }
            // Only when it changed: a callback that sets state must not be called again by its own re-render.
            const key = `${h.time}:${Object.values(values).join(',')}`;
            if (key === lastHover.current) return;
            lastHover.current = key;
            cb({ time: h.time, values, points });
        });
        const known = made.current;
        return () => {
            off();
            extras.current?.marks.destroy();
            extras.current?.lines.destroy();
            extras.current = null;
            chart.destroy();
            chartRef.current = null;
            known.clear();
        };
        // The chart is made once; later changes are applied below.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useEffect(() => {
        chartRef.current?.configure({ theme: t, timeZone, interval, grid, scroll: interactive, fitAll: !interactive });
    }, [t, timeZone, interval, grid, interactive]);

    useEffect(() => {
        const chart = chartRef.current;
        if (!chart) return;
        chart.mainPane.priceAxis.formatter = format;
        chart.setPriceAxisMode(scaleMode);
    }, [format, scaleMode]);

    useEffect(() => {
        const chart = chartRef.current;
        if (!chart) return;
        const known = made.current;
        const inWindow = (p: { time: Time }) => (from === undefined || p.time >= from) && (to === undefined || p.time <= to);
        const windowed = from !== undefined || to !== undefined;
        const seen = new Set<string>();
        const times = new Set<Time>();
        const shown = series.map((s) => ({ s, data: windowed ? s.data.filter(inWindow) : s.data }));
        for (const { data } of shown) for (const p of data) times.add(p.time);
        // The time axis is every time any series has, so series with different dates line up.
        chart.setTimes([...times]);
        for (const { s, data } of shown) {
            seen.add(s.id);
            let made1 = known.get(s.id);
            if (!made1) {
                made1 = chart.mainPane.newSeries(s.type ?? 'line', settings(s, t));
                known.set(s.id, made1);
            } else {
                if (made1.type !== (s.type ?? 'line')) made1.setType(s.type ?? 'line');
                made1.configure(settings(s, t));
            }
            made1.setPoints(data as (ValuePoint | Bar)[]);
        }
        for (const [id, s] of known) {
            if (seen.has(id)) continue;
            chart.mainPane.dropSeries(s);
            known.delete(id);
        }
        chart.mainPane.priceAxis.autoFit = true;
        if (interactive) chart.timeAxis.showAll();
        chart.invalidate();
    }, [series, t, from, to, interactive]);

    useEffect(() => {
        extras.current?.marks.setMarks([...(marks ?? [])]);
    }, [marks]);
    useEffect(() => {
        extras.current?.lines.setLines([...(lines ?? [])]);
    }, [lines]);

    return <div ref={host} className={className} role="img" aria-label={label} style={{ width: '100%', height, position: 'relative', ...style }} />;
}
