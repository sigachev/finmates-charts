import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { darkTheme, lightTheme, type Chart, type Resolution } from '@finmates/charts-core';
import { FinmatesChart, type FinmatesChartProps } from './FinmatesChart';
import type { ChartState } from './state';
import { injectCss, themeVars } from './styles';

export type MultiLayout = '1' | '2h' | '2v' | '3' | '4' | '6' | '8';

export interface SyncOptions {
    symbol: boolean;
    interval: boolean;
    crosshair: boolean;
    time: boolean;
}

export interface MultiChartState {
    layout: MultiLayout;
    sync: SyncOptions;
    charts: Partial<ChartState>[];
}

export interface FinmatesMultiChartProps extends Omit<FinmatesChartProps, 'initialState' | 'onStateChange' | 'symbol' | 'interval'> {
    /** Symbols for the charts; the last one repeats when the layout has more charts. */
    symbols: string[];
    interval?: Resolution;
    layout?: MultiLayout;
    sync?: Partial<SyncOptions>;
    initialState?: Partial<MultiChartState>;
    onStateChange?: (state: MultiChartState) => void;
}

const COUNT: Record<MultiLayout, number> = { '1': 1, '2h': 2, '2v': 2, '3': 3, '4': 4, '6': 6, '8': 8 };
const GRID: Record<MultiLayout, CSSProperties> = {
    '1': { gridTemplate: '1fr / 1fr' },
    '2h': { gridTemplate: '1fr / 1fr 1fr' },
    '2v': { gridTemplate: '1fr 1fr / 1fr' },
    '3': { gridTemplate: '1fr 1fr / 2fr 1fr', gridTemplateAreas: '"a b" "a c"' },
    '4': { gridTemplate: '1fr 1fr / 1fr 1fr' },
    '6': { gridTemplate: '1fr 1fr / 1fr 1fr 1fr' },
    '8': { gridTemplate: '1fr 1fr / 1fr 1fr 1fr 1fr' },
};
const AREAS = ['a', 'b', 'c', 'd'];

const LayoutIcon = ({ layout }: { layout: MultiLayout }) => {
    const r = { '1': ['M4 5h16v14H4z'], '2h': ['M4 5h7v14H4z', 'M13 5h7v14h-7z'], '2v': ['M4 5h16v6H4z', 'M4 13h16v6H4z'], '3': ['M4 5h9v14H4z', 'M15 5h5v6h-5z', 'M15 13h5v6h-5z'], '4': ['M4 5h7v6H4z', 'M13 5h7v6h-7z', 'M4 13h7v6H4z', 'M13 13h7v6h-7z'], '6': ['M3 5h18v14H3z', 'M3 12h18', 'M9 5v14', 'M15 5v14'], '8': ['M3 5h18v14H3z', 'M3 12h18', 'M7.5 5v14', 'M12 5v14', 'M16.5 5v14'] }[layout];
    return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} aria-hidden="true">
            {r.map((d) => (
                <path key={d} d={d} />
            ))}
        </svg>
    );
};

/**
 * Several charts side by side. Symbol, interval, crosshair and visible dates can follow the
 * active chart (the one last clicked).
 */
export function FinmatesMultiChart(props: FinmatesMultiChartProps) {
    const { symbols, initialState, onStateChange, ...chartProps } = props;
    injectCss();
    const t = useMemo(() => ({ ...(props.theme === 'light' ? lightTheme : darkTheme), ...props.themeOverrides }), [props.theme, props.themeOverrides]);
    const [layout, setLayout] = useState<MultiLayout>(initialState?.layout ?? props.layout ?? '2h');
    const [sync, setSync] = useState<SyncOptions>({ symbol: false, interval: true, crosshair: true, time: false, ...props.sync, ...initialState?.sync });
    const [active, setActive] = useState(0);
    const [shared, setShared] = useState<{ symbol: string; interval: Resolution }>({
        symbol: initialState?.charts?.[0]?.symbol ?? symbols[0],
        interval: initialState?.charts?.[0]?.interval ?? props.interval ?? '1h',
    });
    const [own, setOwn] = useState(() =>
        [0, 1, 2, 3, 4, 5, 6, 7].map((i) => ({
            symbol: initialState?.charts?.[i]?.symbol ?? symbols[Math.min(i, symbols.length - 1)],
            interval: initialState?.charts?.[i]?.interval ?? props.interval ?? '1h',
        })),
    );
    const charts = useRef<(Chart | null)[]>(new Array(8).fill(null));
    const states = useRef<Partial<ChartState>[]>(initialState?.charts ?? []);
    const syncing = useRef(false);
    const [ready, setReady] = useState(0);
    const hovered = useRef<number | null>(null);
    const count = COUNT[layout];

    const report = useCallback(() => {
        onStateChange?.({ layout, sync, charts: states.current.slice(0, 8) });
    }, [layout, sync, onStateChange]);
    useEffect(report, [report]);

    // Crosshair and visible dates follow the chart under the pointer / the one being scrolled.
    useEffect(() => {
        const offs: (() => void)[] = [];
        charts.current.slice(0, count).forEach((c, i) => {
            if (!c) return;
            offs.push(
                c.on('hover', (x) => {
                    // Live updates on other charts also report the crosshair; only the hovered chart leads.
                    if (!sync.crosshair || hovered.current !== i) return;
                    charts.current.slice(0, count).forEach((o, j) => j !== i && o?.setSyncedCrosshair(x.index === null ? null : x.time));
                }),
                c.on('viewChange', () => {
                    if (!sync.time || syncing.current || i !== active) return;
                    const r = c.shownTimes();
                    if (!r) return;
                    syncing.current = true;
                    charts.current.slice(0, count).forEach((o, j) => j !== i && o?.showTimes(r.from, r.to));
                    syncing.current = false;
                }),
            );
        });
        return () => offs.forEach((o) => o());
    }, [count, sync, active, ready]);

    const symbolOf = (i: number) => (sync.symbol ? shared.symbol : own[i].symbol);
    const intervalOf = (i: number) => (sync.interval ? shared.interval : own[i].interval);
    const setFor = (i: number, patch: Partial<{ symbol: string; interval: Resolution }>) => {
        setOwn((o) => o.map((x, j) => (j === i ? { ...x, ...patch } : x)));
        if ((patch.symbol && sync.symbol) || (patch.interval && sync.interval)) setShared((s) => ({ ...s, ...patch }));
    };

    const toggle = (k: keyof SyncOptions) =>
        setSync((s) => {
            const next = { ...s, [k]: !s[k] };
            if (k === 'symbol' && next.symbol) setShared((x) => ({ ...x, symbol: own[active].symbol }));
            if (k === 'interval' && next.interval) setShared((x) => ({ ...x, interval: own[active].interval }));
            return next;
        });

    return (
        <div className="fmc" style={{ ...(themeVars(t) as CSSProperties), height: props.height ?? '100%', ...props.style }}>
            <div className="fmc-top" role="toolbar" aria-label="Layout">
                {(Object.keys(COUNT) as MultiLayout[]).map((l) => (
                    <button key={l} type="button" className={`fmc-btn${l === layout ? ' fmc-on' : ''}`} title={`${COUNT[l]} chart${COUNT[l] > 1 ? 's' : ''}`} aria-pressed={l === layout} onClick={() => setLayout(l)}>
                        <LayoutIcon layout={l} />
                    </button>
                ))}
                <span className="fmc-sep" />
                <span className="fmc-mut" style={{ padding: '0 4px' }}>
                    Sync
                </span>
                {(['symbol', 'interval', 'crosshair', 'time'] as (keyof SyncOptions)[]).map((k) => (
                    <button key={k} type="button" className={`fmc-btn${sync[k] ? ' fmc-on' : ''}`} aria-pressed={sync[k]} onClick={() => toggle(k)}>
                        {{ symbol: 'Symbol', interval: 'Interval', crosshair: 'Crosshair', time: 'Dates' }[k]}
                    </button>
                ))}
            </div>
            <div style={{ display: 'grid', gap: 1, flex: 1, minHeight: 0, background: 'var(--fmc-border)', ...GRID[layout] }}>
                {Array.from({ length: count }, (_, i) => (
                    <div
                        key={i}
                        onPointerDownCapture={() => setActive(i)}
                        onPointerEnter={() => (hovered.current = i)}
                        onPointerLeave={() => {
                            hovered.current = null;
                            charts.current.forEach((c) => c?.setSyncedCrosshair(null));
                        }}
                        style={{ minHeight: 0, minWidth: 0, gridArea: layout === '3' ? AREAS[i] : undefined, outline: count > 1 && i === active ? '1px solid var(--fmc-accent)' : undefined, outlineOffset: -1, position: 'relative' }}
                    >
                        <FinmatesChart
                            {...chartProps}
                            symbol={symbolOf(i)}
                            interval={intervalOf(i)}
                            initialState={states.current[i]}
                            drawingToolbar={chartProps.drawingToolbar ?? count <= 2}
                            rangeBar={chartProps.rangeBar ?? count <= 4}
                            onSymbolChange={(s) => setFor(i, { symbol: s })}
                            onIntervalChange={(r) => setFor(i, { interval: r })}
                            onStateChange={(s) => {
                                states.current[i] = s;
                                report();
                            }}
                            onMount={(api) => {
                                charts.current[i] = api.chart;
                                setReady((n) => n + 1);
                                const cleanup = chartProps.onMount?.(api);
                                return () => {
                                    charts.current[i] = null;
                                    if (typeof cleanup === 'function') cleanup();
                                };
                            }}
                            style={{ border: 0, borderRadius: 0 }}
                        />
                    </div>
                ))}
            </div>
        </div>
    );
}
