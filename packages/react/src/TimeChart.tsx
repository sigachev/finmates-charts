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

/** A shaded range of values across the whole chart. */
export interface TimeChartBand {
    from: number;
    to: number;
    /** Fill colour (give it its own transparency). */
    color: string;
    /** Colour of the two edges; none when omitted. */
    border?: string;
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
    /** Horizontal lines with a label (a range edge, an average cost, an alert). They always stay in view. */
    lines?: readonly PriceLine[];
    /** A draggable line was released at a new price. */
    onLineMove?: (line: PriceLine, price: number) => void;
    /** While a line is being dragged (for live numbers next to the chart). The price axis holds still meanwhile. */
    onLineDrag?: (line: PriceLine, price: number) => void;
    /** Shaded price ranges behind the series (a liquidity range, a target zone). */
    bands?: readonly TimeChartBand[];
    /** Text for values on the axis and its labels, e.g. (v) => `$${Math.round(v)}`. */
    format?: (value: number) => string;
    scaleMode?: PriceAxisMode;
    timeZone?: TimeZoneMode;
    /** Seconds between points when they are evenly spaced; worked out from the data when omitted. */
    interval?: number;
    /** Only this part of the data is shown (the rest stays loaded). Default: everything. */
    from?: Time;
    to?: Time;
    /**
     * Charts by price instead of time: each point's `time` is the price (any rising number) and this labels the
     * x axis and the pointer. Liquidity at each price, trades at each price, a payoff. Default: dates.
     */
    xFormat?: (value: number) => string;
    /** true: the reader can drag and pinch to move around. Default false: a fixed view that shows everything. */
    interactive?: boolean;
    grid?: boolean | 'horizontal' | 'vertical';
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
    onLineDrag,
    bands,
    format,
    scaleMode = 'normal',
    timeZone = 'UTC',
    interval = 0,
    from,
    to,
    interactive = false,
    xFormat,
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
    const linesRef = useRef(lines);
    linesRef.current = lines;
    const dragRef = useRef(onLineDrag);
    dragRef.current = onLineDrag;
    const bandsRef = useRef(bands);
    bandsRef.current = bands;
    const dragging = useRef(false);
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
            lines: new PriceLines(chart, {
                onMove: (line, price) => moveRef.current?.(line, price),
                onDrag: (line, price) => {
                    // The scale holds still during a drag, or the line would run away from the pointer.
                    dragging.current = true;
                    chart.mainPane.priceAxis.autoFit = false;
                    dragRef.current?.(line, price);
                },
            }),
        };
        const release = () => {
            if (!dragging.current) return;
            dragging.current = false;
            chart.mainPane.priceAxis.autoFit = true;
            chart.invalidate();
        };
        window.addEventListener('pointerup', release);
        window.addEventListener('pointercancel', release);
        chart.mainPane.addLayer({
            depth: 'under',
            draw: (v) => {
                for (const b of bandsRef.current ?? []) {
                    const y1 = v.ps.priceToY(Math.max(b.from, b.to));
                    const y2 = v.ps.priceToY(Math.min(b.from, b.to));
                    v.ctx.fillStyle = b.color;
                    v.ctx.fillRect(0, y1, v.width, y2 - y1);
                    if (!b.border) continue;
                    v.ctx.fillStyle = b.border;
                    v.ctx.fillRect(0, Math.round(y1), v.width, 1);
                    v.ctx.fillRect(0, Math.round(y2), v.width, 1);
                }
            },
            autoscaleRange: () => {
                const all = (bandsRef.current ?? []).flatMap((b) => [b.from, b.to]).filter((x) => isFinite(x));
                return all.length ? { min: Math.min(...all), max: Math.max(...all) } : null;
            },
        });
        // The lines count when the price axis fits itself, so a range edge far from the data is still shown.
        chart.mainPane.addLayer({
            draw: () => undefined,
            autoscaleRange: () => {
                const prices = (linesRef.current ?? []).map((l) => l.price).filter((v) => isFinite(v));
                return prices.length ? { min: Math.min(...prices), max: Math.max(...prices) } : null;
            },
        });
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
            window.removeEventListener('pointerup', release);
            window.removeEventListener('pointercancel', release);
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

    // The newest `xFormat` is always used; only having one or not changes the chart.
    const xFormatRef = useRef(xFormat);
    xFormatRef.current = xFormat;
    const hasXFormat = !!xFormat;
    useEffect(() => {
        chartRef.current?.configure({ xFormat: hasXFormat ? (v: number) => (xFormatRef.current ? xFormatRef.current(v) : String(v)) : null });
    }, [hasXFormat]);

    // The newest `format` is always used, without redoing anything when an inline function changes identity.
    const formatRef = useRef(format);
    formatRef.current = format;
    const hasFormat = !!format;
    useEffect(() => {
        const chart = chartRef.current;
        if (!chart) return;
        chart.mainPane.priceAxis.formatter = hasFormat ? (v) => (formatRef.current ? formatRef.current(v) : String(v)) : undefined;
        chart.invalidate();
    }, [hasFormat]);
    useEffect(() => {
        chartRef.current?.setPriceAxisMode(scaleMode);
    }, [scaleMode]);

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
        if (!dragging.current) chart.mainPane.priceAxis.autoFit = true;
        if (interactive) chart.timeAxis.showAll();
        chart.invalidate();
    }, [series, t, from, to, interactive]);

    useEffect(() => {
        extras.current?.marks.setMarks([...(marks ?? [])]);
    }, [marks]);
    useEffect(() => {
        extras.current?.lines.setLines([...(lines ?? [])]);
        const chart = chartRef.current;
        if (chart) {
            if (!dragging.current) chart.mainPane.priceAxis.autoFit = true;
            chart.invalidate();
        }
    }, [lines, bands]);

    return <div ref={host} className={className} role="img" aria-label={label} style={{ width: '100%', height, position: 'relative', ...style }} />;
}
