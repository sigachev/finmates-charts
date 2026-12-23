import { Fragment, forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import {
    mountChart,
    darkTheme,
    lightTheme,
    DataController,
    resolutionLabel,
    normalizeResolution,
    formatPrice,
    withAlpha,
    type Chart,
    type BrickOptions,
    type ChartTheme,
    PriceLines,
    SignalLevels,
    draftSignal,
    tidyPrice,
    isResolution,
    resolutionSeconds,
    type ChartPointer,
    type TradeSignal,
    MarksLayer,
    ReplayController,
    formatCrosshairTime,
    type ReplayState,
    type PriceLine,
    type Datafeed,
    type DataStatus,
    type PriceAxisMode,
    type Resolution,
    type Series,
    type SeriesPoint,
    type SeriesKind,
    type TimeZoneMode,
} from '@finmates/charts-core';
import { DrawingManager, TOOLS, type Drawing, type MagnetMode, type ToolDef } from '@finmates/charts-drawings';
import type { IndicatorState } from '@finmates/charts-indicators';
import { IndicatorManager, type IndicatorInstance } from '@finmates/charts-indicators';
import { IndicatorPicker, IndicatorSettings, SymbolSearch } from './dialogs';
import { DISPLAY_KEYS, migrateChartState, type ChartState, type DisplayOptions } from './state';
import { ObjectList } from './ObjectList';
import { SignalForm } from './SignalForm';
import { DrawingStyleForm } from './DrawingStyle';
import { Icons } from './icons';
import { Legend } from './Legend';
import { featureOn, type ChartFeature, type ChartFeatures } from './features';
import { CHART_TYPES } from './chartTypes';
import { injectCss, themeVars } from './styles';
import { ColorPicker, IconButton, MenuItem, Modal, Popover, pointAnchor, type Anchor } from './ui';
import { localIndicatorSetStore, type IndicatorSet, type IndicatorSetStore, type LayoutInfo, type LayoutStore } from './layouts';

export { CHART_TYPES };

export interface FinmatesChartProps {
    datafeed: Datafeed;
    symbol: string;
    interval?: Resolution;
    /** Interval buttons on the toolbar. */
    intervals?: Resolution[];
    chartType?: SeriesKind;
    theme?: 'dark' | 'light';
    /** Your own colors on top of the light or dark theme (background, up/down, fonts...). */
    themeOverrides?: Partial<ChartTheme>;
    /** 'exchange' uses the symbol's own time zone (stocks), else 'local', 'UTC' or an IANA zone. */
    timeZone?: TimeZoneMode | 'exchange';
    volume?: boolean;
    /** Default indicators on a fresh chart, e.g. [{ type: 'ema', inputs: { length: 21 } }]. */
    defaultIndicators?: { type: string; inputs?: Record<string, number | string | boolean> }[];
    /** A saved state (any version; older ones are upgraded). */
    initialState?: Partial<ChartState> | unknown;
    /** Called (debounced) when anything worth saving changed. */
    onStateChange?: (state: ChartState) => void;
    onSymbolChange?: (symbol: string) => void;
    onIntervalChange?: (interval: Resolution) => void;
    /** Shows a theme switch on the toolbar and reports clicks. */
    onThemeToggle?: () => void;
    /** Alerts, orders and positions to draw as labelled lines. Send updated lines back after a move or cancel. */
    priceLines?: PriceLine[];
    /** A line was dragged to a new price (alerts and orders). */
    onPriceLineMove?: (line: PriceLine, price: number) => void;
    /** The × on a line was clicked. */
    onPriceLineCancel?: (line: PriceLine) => void;
    onPriceLineClick?: (line: PriceLine) => void;
    /** Shows "Add alert" on the toolbar and in the right-click menu; save the alert and add it to priceLines. */
    onCreateAlert?: (price: number, symbol: string) => void;
    /**
     * Trade signals to draw: an entry line with a target and a stop. Use it for the user's own signals
     * (`editable`, `cancellable`) and for signals from people they follow (`muted`, `label: '@name'`).
     */
    signals?: TradeSignal[];
    /** A line of an editable signal was dragged to a new price. Save `next` and send it back in `signals`. */
    onSignalChange?: (signal: TradeSignal, next: TradeSignal) => void;
    /** The × on a signal was clicked. */
    onSignalCancel?: (signal: TradeSignal) => void;
    onSignalClick?: (signal: TradeSignal) => void;
    /**
     * Lets the user place a signal by hand (toolbar, right-click, the + on the price axis, Alt+S): they pick
     * long or short, drag entry, target and stop, and confirm. Save it and add it to `signals`.
     * Throw (or reject) with a message to keep the form open and show it.
     */
    onCreateSignal?: (signal: { symbol: string; side: 'long' | 'short'; entry: number; target?: number; stop?: number }) => void | Promise<void>;
    /** Text of the confirm button of a new signal. Default "Create signal". */
    signalActionLabel?: string;
    /**
     * 'market': a new signal always opens at the price right now. The entry follows the last price and
     * can't be typed or dragged; only target and stop are chosen. Default 'free'.
     */
    signalEntry?: 'free' | 'market';
    /** More fields for a new signal, shown in the form above its buttons (how long it runs, a reason...). */
    signalExtras?: ReactNode;
    /**
     * Shows a share button; you get a picture of the chart, its state (symbol, interval, indicators, drawings)
     * and the stretch of time on screen. Give `state` and `view` back as `initialState` and `initialView` to
     * show someone else the same chart.
     */
    onShare?: (share: { picture: Blob | null; state: ChartState | null; view: ChartView | null }) => void;
    /** Opens on this stretch of time instead of the newest bars (older history is loaded when needed). */
    initialView?: ChartView;
    /**
     * 'simple': a few date ranges, candles or a line, and the buttons you gave callbacks for (signal, alert,
     * share). No drawing tools, indicators menu or scale row. 'advanced' (default): everything. The same
     * chart is behind both, so drawings and indicators stay on screen when the view changes.
     */
    mode?: 'simple' | 'advanced';
    /** Shows the Advanced / Simple button; keep `mode` in your app. */
    onModeChange?: (mode: 'simple' | 'advanced') => void;
    /** The date range a fresh chart (no saved state) opens with in the simple view, e.g. '1M'. */
    defaultRange?: string;
    /**
     * Your own buttons at the right end of the toolbar, next to the full screen button, in both views.
     * Use `<ToolbarButton>` so they look like the chart's own.
     */
    toolbarEnd?: ReactNode;
    /** Where named indicator sets are kept (default: this browser). */
    indicatorSetStore?: IndicatorSetStore;
    /** Date range buttons and scale switches under the chart. Default true. */
    rangeBar?: boolean;
    /** Saves named layouts (see localLayoutStore); shows the layouts menu on the toolbar. */
    layoutStore?: LayoutStore;
    /** The chart exists: attach your own layers here (range bands, marks...). Return a cleanup. */
    onMount?: (api: { chart: Chart; price: Series; indicators: IndicatorManager; drawings: DrawingManager }) => void | (() => void);
    toolbar?: boolean;
    drawingToolbar?: boolean;
    /**
     * Show or hide single parts of the chart: `{ themeSwitch: false, replay: false }`. Everything is shown
     * unless turned off; CHART_FEATURES lists the parts. Works in the simple and the advanced view.
     */
    features?: ChartFeatures;
    className?: string;
    style?: CSSProperties;
    height?: number | string;
}

/** A stretch of time on the chart: the first and last bar on screen, in Unix seconds. */
export interface ChartView {
    from: number;
    to: number;
}

export interface FinmatesChartHandle {
    chart: Chart | null;
    indicators: IndicatorManager | null;
    drawings: DrawingManager | null;
    getState(): ChartState | null;
    /** Loads a saved state (any version): symbol, interval, chart type, indicators, drawings. */
    setState(state: Partial<ChartState> | unknown): void;
    /** Scrolls to a date, loading older history when needed. */
    goTo(time: number): Promise<void>;
    /** The stretch of time on screen now. */
    getView(): ChartView | null;
    screenshot(): Promise<Blob | null>;
}

const DEFAULT_INTERVALS: Resolution[] = ['1m', '5m', '15m', '1h', '4h', '1d', '1w'];
const TIME_ZONES: { value: TimeZoneMode | 'exchange'; label: string }[] = [
    { value: 'exchange', label: 'Exchange' },
    { value: 'local', label: 'My time zone' },
    { value: 'UTC', label: 'UTC' },
    { value: 'America/New_York', label: 'New York' },
    { value: 'Europe/London', label: 'London' },
    { value: 'Asia/Tokyo', label: 'Tokyo' },
];
const GROUPS: ToolDef['group'][] = ['Lines', 'Channels', 'Pitchforks', 'Fibonacci', 'Gann', 'Patterns', 'Shapes', 'Measure', 'Positions', 'Annotations'];

/** Date ranges under the chart. `days: 0` = from the start of the year; `null` = everything. */
const RANGES: { id: string; title: string; days: number | null }[] = [
    { id: '1D', title: 'Last day', days: 1 },
    { id: '5D', title: 'Last 5 days', days: 5 },
    { id: '1M', title: 'Last month', days: 30 },
    { id: '3M', title: 'Last 3 months', days: 91 },
    { id: '6M', title: 'Last 6 months', days: 182 },
    { id: 'YTD', title: 'This year so far', days: 0 },
    { id: '1Y', title: 'Last year', days: 365 },
    { id: '5Y', title: 'Last 5 years', days: 1826 },
    { id: 'All', title: 'All history', days: null },
];
/** The line of the simple view: green above the first price on screen, red below it. */
const SIMPLE_LINE: SeriesKind = 'baseline';
const LINE_TYPES = new Set<SeriesKind>(['line', 'area', 'stepLine', 'lineMarkers', 'baseline']);
const SIMPLE_LINE_TITLE = 'Line: green above where the period started, red below';
/** The shorter list of the simple view. */
const SIMPLE_RANGES: typeof RANGES = [
    { id: '1D', title: 'Last day', days: 1 },
    { id: '1W', title: 'Last week', days: 7 },
    { id: '1M', title: 'Last month', days: 30 },
    { id: '1Y', title: 'Last year', days: 365 },
    { id: 'All', title: 'All history', days: null },
];

/** Alt + key picks a drawing tool. */
const TOOL_KEYS: Record<string, string> = { KeyT: 'trendLine', KeyH: 'horizontalLine', KeyV: 'verticalLine', KeyC: 'crossLine', KeyF: 'fibRetracement', KeyR: 'rectangle', KeyB: 'brush', KeyN: 'note', KeyM: 'datePriceRange' };

const DISPLAY_LABELS: Record<keyof DisplayOptions, string> = {
    invert: 'Upside-down price axis',
    lockRatio: 'Lock price to bar ratio',
    countdown: 'Time left in the bar',
    highLow: 'High and low labels',
    dayBreaks: 'Day separators',
    watermark: 'Symbol behind the chart',
};

type Menu = {
    kind: 'type' | 'interval' | 'settings' | 'tools' | 'color' | 'style' | 'alert' | 'layouts' | 'goto' | 'context' | 'objects' | 'sets';
    anchor: Anchor;
    group?: ToolDef['group'];
    /** Right-click: where, and what was under the pointer. */
    at?: { price: number; time: number; drawingId?: string; indicatorUid?: string; paneIndex: number };
} | null;
type Dialog = { kind: 'indicators' } | { kind: 'indicatorSettings'; uid: string } | { kind: 'symbol' } | { kind: 'compare' } | { kind: 'shortcuts' } | null;

const COMPARE_COLORS = ['#ff9800', '#9c27b0', '#00bcd4', '#e91e63', '#8bc34a', '#795548'];

export interface CompareEntry {
    symbol: string;
    color: string;
    series: Series;
}

function GoToForm({ onGo }: { onGo: (time: number) => void }) {
    const [value, setValue] = useState('');
    const t = value ? Date.parse(value) : NaN;
    return (
        <form
            style={{ padding: 8, display: 'grid', gap: 8, width: 240 }}
            onSubmit={(e) => {
                e.preventDefault();
                if (isFinite(t)) onGo(Math.floor(t / 1000));
            }}
        >
            <div className="fmc-title">Go to date</div>
            <input className="fmc-input" autoFocus type="datetime-local" aria-label="Date and time" value={value} onChange={(e) => setValue(e.target.value)} />
            <button type="submit" className="fmc-btn fmc-primary" disabled={!isFinite(t)}>
                Go to
            </button>
        </form>
    );
}

function LayoutsMenu({ store, getState, onLoad }: { store: LayoutStore; getState: () => ChartState | null; onLoad: (s: ChartState) => void }) {
    const [list, setList] = useState<LayoutInfo[] | null>(null);
    const [name, setName] = useState('');
    const [error, setError] = useState<string | null>(null);
    const refresh = useCallback(() => {
        store.list().then(setList, (e) => setError(e instanceof Error ? e.message : 'Could not load layouts'));
    }, [store]);
    useEffect(refresh, [refresh]);
    const save = async (id?: string, as?: string) => {
        const st = getState();
        if (!st) return;
        try {
            await store.save(as ?? name.trim(), st, id);
            setName('');
            refresh();
        } catch (e) {
            setError(e instanceof Error ? e.message : 'Could not save');
        }
    };
    return (
        <div style={{ width: 280 }}>
            <form
                style={{ display: 'flex', gap: 6, padding: 6 }}
                onSubmit={(e) => {
                    e.preventDefault();
                    if (name.trim()) void save();
                }}
            >
                <input className="fmc-input" placeholder="Layout name" aria-label="Layout name" value={name} onChange={(e) => setName(e.target.value)} />
                <button type="submit" className="fmc-btn fmc-primary" disabled={!name.trim()}>
                    Save
                </button>
            </form>
            {error && <div className="fmc-group" style={{ color: 'var(--fmc-down)', textTransform: 'none' }}>{error}</div>}
            <div className="fmc-group">Saved layouts</div>
            {list === null && <div className="fmc-item fmc-mut">Loading…</div>}
            {list?.length === 0 && <div className="fmc-item fmc-mut">Nothing saved yet</div>}
            {list?.map((l) => (
                <div key={l.id} style={{ display: 'flex', alignItems: 'center' }}>
                    <button type="button" className="fmc-item" onClick={() => store.load(l.id).then(onLoad, (e) => setError(e instanceof Error ? e.message : 'Could not load'))}>
                        <span>{l.name}</span>
                        <span className="fmc-hint">{l.symbol}</span>
                    </button>
                    <IconButton icon="copy" title={`Save over ${l.name}`} onClick={() => void save(l.id, l.name)} />
                    <IconButton icon="trash" title={`Delete ${l.name}`} onClick={() => store.remove(l.id).then(refresh)} />
                </div>
            ))}
        </div>
    );
}

const defaultSets = localIndicatorSetStore();

function CustomInterval({ onAdd }: { onAdd: (r: Resolution) => void }) {
    const [value, setValue] = useState('');
    const r = normalizeResolution(value.trim().toLowerCase().replace(/^(\d+)(min|mins)$/, '$1m'));
    const ok = !!r && isResolution(r);
    return (
        <form
            style={{ display: 'flex', gap: 6, padding: 6, width: 220 }}
            onSubmit={(e) => {
                e.preventDefault();
                if (ok && r) onAdd(r);
            }}
        >
            <input className="fmc-input" placeholder="Other: 2h, 45m, 3d" aria-label="Custom interval" aria-invalid={value.trim() !== '' && !ok} value={value} onChange={(e) => setValue(e.target.value)} />
            <button type="submit" className="fmc-btn fmc-primary" disabled={!ok}>
                Show
            </button>
        </form>
    );
}

function IndicatorSets({ store, current, onApply }: { store: IndicatorSetStore; current: () => IndicatorState[]; onApply: (list: IndicatorState[]) => void }) {
    const [list, setList] = useState<IndicatorSet[] | null>(null);
    const [name, setName] = useState('');
    const [error, setError] = useState<string | null>(null);
    const refresh = useCallback(() => {
        store.list().then(setList, () => setError('Could not load your indicator sets'));
    }, [store]);
    useEffect(refresh, [refresh]);
    const count = current().length;
    return (
        <div style={{ width: 280 }}>
            <form
                style={{ display: 'flex', gap: 6, padding: 6 }}
                onSubmit={(e) => {
                    e.preventDefault();
                    if (!name.trim() || !count) return;
                    store.save(name.trim(), current()).then(
                        () => (setName(''), refresh()),
                        () => setError('Could not save'),
                    );
                }}
            >
                <input className="fmc-input" placeholder="Name this set" aria-label="Indicator set name" value={name} onChange={(e) => setName(e.target.value)} />
                <button type="submit" className="fmc-btn fmc-primary" disabled={!name.trim() || !count} title={count ? undefined : 'Add an indicator first'}>
                    Save
                </button>
            </form>
            {error && <div className="fmc-group" style={{ color: 'var(--fmc-down)', textTransform: 'none' }}>{error}</div>}
            <div className="fmc-group">Indicator sets</div>
            {list === null && <div className="fmc-item fmc-mut">Loading…</div>}
            {list?.length === 0 && <div className="fmc-item fmc-mut">Save the indicators on this chart as a set to reuse them.</div>}
            {list?.map((x) => (
                <div key={x.id} style={{ display: 'flex', alignItems: 'center' }}>
                    <button type="button" className="fmc-item" onClick={() => onApply(x.indicators)} title="Replace the indicators on this chart with this set">
                        <span>{x.name}</span>
                        <span className="fmc-hint">{x.indicators.length}</span>
                    </button>
                    <IconButton icon="trash" title={`Delete ${x.name}`} onClick={() => store.remove(x.id).then(refresh)} />
                </div>
            ))}
        </div>
    );
}

function Shortcuts({ signals, alerts, onClose }: { signals: boolean; alerts: boolean; onClose: () => void }) {
    const rows: [string, string][] = [
        ['Alt + T', 'Trend line'],
        ['Alt + H', 'Horizontal line'],
        ['Alt + V', 'Vertical line'],
        ['Alt + C', 'Cross line'],
        ['Alt + F', 'Fib retracement'],
        ['Alt + R', 'Rectangle'],
        ['Alt + B', 'Brush'],
        ['Alt + N', 'Note'],
        ['Alt + M', 'Measure (date and price range)'],
        ...(signals ? ([['Alt + S', 'New signal at the last price']] as [string, string][]) : []),
        ...(alerts ? ([['Alt + A', 'Alert at the last price']] as [string, string][]) : []),
        ['Alt + L', 'Logarithmic scale on or off'],
        ['Alt + I', 'Turn the price axis upside down'],
        ['Enter or double-click', 'Finish a polyline or path'],
        ['Esc', 'Cancel the tool, deselect'],
        ['Del', 'Delete the selected drawing'],
        ['Ctrl + Z / Ctrl + Y', 'Undo / redo'],
        ['← →', 'Scroll'],
        ['+ −', 'Zoom'],
    ];
    return (
        <Modal title="Keyboard shortcuts" onClose={onClose}>
            <div style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '8px 16px', padding: 8, alignItems: 'center' }}>
                {rows.map(([k, what]) => (
                    <Fragment key={k}>
                        <span>
                            {k.split(' + ').map((part, i) => (
                                <Fragment key={i}>
                                    {i > 0 && ' + '}
                                    <span className="fmc-kbd">{part}</span>
                                </Fragment>
                            ))}
                        </span>
                        <span>{what}</span>
                    </Fragment>
                ))}
            </div>
        </Modal>
    );
}

interface ContextActions {
    alert: (price: number) => void;
    signal: (price: number) => void;
    resetView: () => void;
    copyPrice: (price: number) => void;
    horizontalLine: (price: number, time: number) => void;
    drawing: (action: 'delete' | 'clone' | 'lock' | 'hide' | 'front' | 'alert', id: string) => void;
    indicator: (action: 'remove' | 'settings' | 'hide', uid: string) => void;
    removeDrawings: () => void;
    removeIndicators: () => void;
}

function ContextMenu({
    at,
    fmt,
    drawing,
    indicator,
    canAlert,
    canSignal,
    marketSignal,
    simple,
    canIndicators = true,
    close,
    actions,
}: {
    at: NonNullable<NonNullable<Menu>['at']>;
    fmt: (v: number) => string;
    drawing?: Drawing;
    indicator?: IndicatorInstance;
    canAlert: boolean;
    canSignal: boolean;
    marketSignal?: boolean;
    simple?: boolean;
    canIndicators?: boolean;
    close: () => void;
    actions: ContextActions;
}) {
    const run = (fn: () => void) => () => {
        fn();
        close();
    };
    if (drawing)
        return (
            <>
                <div className="fmc-group">Drawing</div>
                <MenuItem icon={Icons.copy} label="Clone" onClick={run(() => actions.drawing('clone', drawing.id))} />
                <MenuItem icon={Icons[drawing.locked ? 'unlock' : 'lock']} label={drawing.locked ? 'Unlock' : 'Lock'} onClick={run(() => actions.drawing('lock', drawing.id))} />
                <MenuItem icon={Icons.eyeOff} label="Hide" onClick={run(() => actions.drawing('hide', drawing.id))} />
                <MenuItem label="Bring to front" onClick={run(() => actions.drawing('front', drawing.id))} />
                {canAlert && (drawing.type === 'horizontalLine' || drawing.type === 'horizontalRay') && (
                    <MenuItem icon={Icons.bell} label={`Add alert at ${fmt(drawing.points[0].price)}`} onClick={run(() => actions.drawing('alert', drawing.id))} />
                )}
                <MenuItem icon={Icons.trash} label="Delete" hint="Del" onClick={run(() => actions.drawing('delete', drawing.id))} />
            </>
        );
    return (
        <>
            {indicator && canIndicators && (
                <>
                    <div className="fmc-group">{indicator.def.name}</div>
                    <MenuItem icon={Icons.gear} label="Settings" onClick={run(() => actions.indicator('settings', indicator.uid))} />
                    <MenuItem icon={Icons.eyeOff} label="Hide" onClick={run(() => actions.indicator('hide', indicator.uid))} />
                    <MenuItem icon={Icons.trash} label="Remove" onClick={run(() => actions.indicator('remove', indicator.uid))} />
                    <div className="fmc-hsep" />
                </>
            )}
            {canSignal && <MenuItem icon={Icons.signal} label={marketSignal ? 'New signal at the price now' : `New signal at ${fmt(at.price)}`} hint="Alt+S" onClick={run(() => actions.signal(at.price))} />}
            {canAlert && <MenuItem icon={Icons.bell} label={`Add alert at ${fmt(at.price)}`} onClick={run(() => actions.alert(at.price))} />}
            {!simple && <MenuItem icon={Icons.horizontalLine} label={`Horizontal line at ${fmt(at.price)}`} onClick={run(() => actions.horizontalLine(at.price, at.time))} />}
            <MenuItem icon={Icons.copy} label={`Copy price ${fmt(at.price)}`} onClick={run(() => actions.copyPrice(at.price))} />
            <MenuItem label="Reset chart view" hint="Dbl-click axis" onClick={run(actions.resetView)} />
            {(!simple || canIndicators) && <div className="fmc-hsep" />}
            {!simple && <MenuItem icon={Icons.trash} label="Remove all drawings" onClick={run(actions.removeDrawings)} />}
            {canIndicators && <MenuItem icon={Icons.trash} label="Remove all indicators" onClick={run(actions.removeIndicators)} />}
        </>
    );
}

function AlertForm({ symbol, initial, onCreate }: { symbol: string; initial: number; onCreate: (price: number) => void }) {
    const [value, setValue] = useState(String(Number(initial.toPrecision(8))));
    const price = Number(value);
    const ok = value.trim() !== '' && isFinite(price) && price > 0;
    return (
        <form
            style={{ padding: 8, display: 'grid', gap: 8, width: 220 }}
            onSubmit={(e) => {
                e.preventDefault();
                if (ok) onCreate(price);
            }}
        >
            <div className="fmc-title">Alert on {symbol}</div>
            <label className="fmc-mut" style={{ display: 'grid', gap: 4 }}>
                When the price crosses
                <input className="fmc-input" autoFocus type="number" step="any" value={value} onChange={(e) => setValue(e.target.value)} />
            </label>
            <button type="submit" className="fmc-btn fmc-primary" disabled={!ok}>
                Create alert
            </button>
        </form>
    );
}

export const FinmatesChart = forwardRef<FinmatesChartHandle, FinmatesChartProps>(function FinmatesChart(props, ref) {
    const {
        datafeed,
        theme = 'dark',
        themeOverrides,
        intervals: intervalsProp = DEFAULT_INTERVALS,
        toolbar = true,
        drawingToolbar = true,
        volume = true,
        onStateChange,
    } = props;
    injectCss();
    // Older spellings ('60', '1D') still work.
    const norm = (r: string) => normalizeResolution(r) ?? r;
    const intervals = useMemo(() => intervalsProp.map(norm), [intervalsProp.join()]); // eslint-disable-line react-hooks/exhaustive-deps
    const t = useMemo<ChartTheme>(() => ({ ...(theme === 'light' ? lightTheme : darkTheme), ...themeOverrides }), [theme, themeOverrides]);

    const rootRef = useRef<HTMLDivElement>(null);
    const plotRef = useRef<HTMLDivElement>(null);
    const [chart, setChart] = useState<Chart | null>(null);
    const parts = useRef<{ price: Series; volume: Series; feed: DataController; indicators: IndicatorManager; drawings: DrawingManager; lines: PriceLines; signals: SignalLevels; replay: ReplayController; marks: MarksLayer } | null>(null);
    const [replay, setReplay] = useState<ReplayState | null>(null);
    const [pickingReplay, setPickingReplay] = useState(false);
    const init = useMemo(() => migrateChartState(props.initialState), []); // eslint-disable-line react-hooks/exhaustive-deps
    const [symbol, setSymbol] = useState(init?.symbol ?? props.symbol);
    const [interval, setIntervalState] = useState<Resolution>(init?.interval ?? norm(props.interval ?? '1d'));
    const [chartType, setChartType] = useState<SeriesKind>(init?.chartType ?? props.chartType ?? 'candles');
    const [scaleMode, setScaleMode] = useState<PriceAxisMode>(init?.scaleMode ?? 'normal');
    const [brick, setBrick] = useState<Partial<BrickOptions>>(init?.brick ?? {});
    const [compare, setCompare] = useState<string[]>(init?.compare ?? []);
    const compareRef = useRef(new Map<string, { series: Series; feed: DataController; color: string }>());
    const [compareEntries, setCompareEntries] = useState<CompareEntry[]>([]);
    const [tzChoice, setTzChoice] = useState<TimeZoneMode | 'exchange'>(init?.timeZone ?? props.timeZone ?? 'local');
    const [status, setStatus] = useState<DataStatus | null>(null);
    const [menu, setMenu] = useState<Menu>(null);
    const [dialog, setDialog] = useState<Dialog>(null);
    const [tool, setTool] = useState<string | null>(null);
    const [groupTool, setGroupTool] = useState<Partial<Record<ToolDef['group'], string>>>({});
    const [magnet, setMagnet] = useState<MagnetMode>('off');
    const [selected, setSelected] = useState<Drawing | null>(null);
    const [display, setDisplay] = useState<DisplayOptions>(init?.display ?? {});
    /** A signal being placed by hand (not saved yet). */
    const [draft, setDraft] = useState<TradeSignal | null>(null);
    const [draftBusy, setDraftBusy] = useState(false);
    const [draftError, setDraftError] = useState<string | null>(null);
    const [customIntervals, setCustomIntervals] = useState<Resolution[]>([]);
    const [range, setRange] = useState<string | null>(null);
    /** A date range waiting for its bars to load: start time, or null for everything. */
    const pendingRange = useRef<{ from: number | null; to?: number } | undefined>(undefined);
    const simple = (props.mode ?? 'advanced') === 'simple';
    const lineType = LINE_TYPES.has(chartType);
    // Simple view: only the lines across (prices), and where the period started is marked on the line chart.
    const baseMark = useRef(false);
    baseMark.current = simple && chartType === 'baseline';
    useEffect(() => {
        chart?.configure({ grid: simple ? 'horizontal' : true });
    }, [chart, simple]);
    useEffect(() => chart?.invalidate(), [chart, simple, chartType]);
    const on = (f: ChartFeature) => featureOn(props.features, f);
    const [barWidth, setBarWidth] = useState(1200);
    useEffect(() => {
        const el = rootRef.current;
        if (!el || typeof ResizeObserver === 'undefined') return;
        const ro = new ResizeObserver(() => setBarWidth(el.clientWidth));
        ro.observe(el);
        setBarWidth(el.clientWidth);
        return () => ro.disconnect();
    }, []);
    const featuresRef = useRef(props.features);
    featuresRef.current = props.features;
    const drawTools = drawingToolbar && on('drawingTools');
    /** Filling the window: only where the browser has no full screen for page elements (iPhone). */
    const [filled, setFilled] = useState(false);
    const [nativeFull, setNativeFull] = useState(false);
    useEffect(() => {
        const sync = () => setNativeFull(!!rootRef.current && document.fullscreenElement === rootRef.current);
        document.addEventListener('fullscreenchange', sync);
        return () => document.removeEventListener('fullscreenchange', sync);
    }, []);
    useEffect(() => {
        if (!filled) return;
        const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !e.defaultPrevented && setFilled(false);
        const before = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        document.addEventListener('keydown', onKey);
        return () => {
            document.body.style.overflow = before;
            document.removeEventListener('keydown', onKey);
        };
    }, [filled]);
    const [, setRev] = useState(0);
    const bump = useCallback(() => setRev((r) => r + 1), []);

    // Props that change later win over the saved state (on mount the saved state wins). Compares with the
    // previous value rather than skipping the first run, which breaks under React StrictMode.
    const prevProps = useRef({ symbol: props.symbol, interval: props.interval });
    useEffect(() => {
        if (prevProps.current.symbol === props.symbol) return;
        prevProps.current.symbol = props.symbol;
        setSymbol(props.symbol);
    }, [props.symbol]);
    useEffect(() => {
        if (prevProps.current.interval === props.interval) return;
        prevProps.current.interval = props.interval;
        if (props.interval) setIntervalState(norm(props.interval));
    }, [props.interval]); // eslint-disable-line react-hooks/exhaustive-deps
    // Drawings of the other symbols (the current symbol's are in the drawing manager).
    const drawingsBySymbol = useRef<Record<string, Drawing[]>>({ ...init?.drawings });
    const drawingsSymbol = useRef(symbol);

    // ---------- create the chart once ----------
    useEffect(() => {
        const el = plotRef.current!;
        const c = mountChart(el, { theme: t });
        const price = c.mainPane.newSeries(chartType, { showPriceLine: true });
        const vol = c.mainPane.newSeries('histogram', { scale: 'overlay', format: 'volume', showLastValue: false, legend: false, visible: volume });
        c.setMainSeries(price);
        const feed = new DataController(c, price, datafeed);
        const indicators = new IndicatorManager(c, price);
        const drawings = new DrawingManager(c);
        const lines = new PriceLines(c);
        const signals = new SignalLevels(c);
        const replayCtl = new ReplayController(c, price, feed);
        const marks = new MarksLayer(c);
        parts.current = { price, volume: vol, feed, indicators, drawings, lines, signals, replay: replayCtl, marks };
        // Where the period started: a dotted line across with its price at the left (simple line chart).
        c.mainPane.addLayer({
            draw(v) {
                if (!baseMark.current || price.type !== 'baseline') return;
                const base = isFinite(price.options.basePrice) ? price.options.basePrice : v.ps.base;
                const y = v.ps.priceToY(base);
                if (!isFinite(y) || y < v.top + 4 || y > v.bottom - 4) return;
                const { ctx, theme } = v;
                ctx.save();
                ctx.strokeStyle = theme.textMuted;
                ctx.lineWidth = 1;
                ctx.setLineDash([1, 4]);
                ctx.beginPath();
                ctx.moveTo(0, Math.round(y) + 0.5);
                ctx.lineTo(v.width, Math.round(y) + 0.5);
                ctx.stroke();
                ctx.setLineDash([]);
                const text = v.ps.format(base);
                ctx.font = `${theme.fontSize}px ${theme.fontFamily}`;
                const w = ctx.measureText(text).width + 12;
                const h = theme.fontSize + 8;
                ctx.fillStyle = theme.labelBackground;
                ctx.globalAlpha = 0.85;
                ctx.beginPath();
                ctx.roundRect(4, y - h / 2, w, h, 4);
                ctx.fill();
                ctx.globalAlpha = 1;
                ctx.fillStyle = theme.labelText;
                ctx.textAlign = 'left';
                ctx.textBaseline = 'middle';
                ctx.fillText(text, 10, y + 0.5);
                ctx.restore();
            },
        });
        if (init?.indicators?.length) indicators.load(init.indicators);
        else for (const d of props.defaultIndicators ?? []) indicators.add(d.type, d.inputs);
        drawings.load(drawingsBySymbol.current[symbol] ?? []);
        const openContext = (p: ChartPointer, priceOnly: boolean) => {
            const root = rootRef.current;
            if (!root || !p.pane) return;
            if (!priceOnly && !featureOn(featuresRef.current, 'contextMenu')) return;
            const r = c.element.getBoundingClientRect();
            const hit = priceOnly ? null : drawings.drawingAt(p);
            const ind = !priceOnly && p.pane !== c.mainPane ? indicators.list().find((x) => x.pane === p.pane) : undefined;
            if (hit) drawings.select(hit.drawing.id);
            setMenu({
                kind: 'context',
                anchor: pointAnchor(r.left + p.x, r.top + p.y),
                at: { price: p.price, time: p.time, drawingId: hit?.drawing.id, indicatorUid: ind?.uid, paneIndex: c.panes.indexOf(p.pane) },
            });
        };
        const offs = [
            feed.onStatus(setStatus),
            indicators.on('change', bump),
            drawings.history.subscribe(bump),
            replayCtl.on('change', (r) => {
                setReplay(r.active ? { ...r } : null);
                marks.setMaxTime(r.active ? r.time : null);
            }),
            c.on('contextMenu', (p) => openContext(p, false)),
            // The + next to the price axis: the same menu, for that exact price.
            c.on('priceAction', (p) => openContext(p, true)),
            drawings.on('toolChange', (x) => setTool(x)),
            drawings.on('select', (d) => setSelected(d ? { ...d } : null)),
            drawings.on('change', () => {
                const s = drawings.selected;
                setSelected(s ? { ...s } : null);
            }),
            drawings.on('edit', (d) => {
                // Double-click: open the drawing's settings next to it.
                const r = c.element.getBoundingClientRect();
                const pane = c.panes[d.pane] ?? c.mainPane;
                const a = d.points[0];
                drawings.select(d.id);
                setMenu({ kind: 'style', anchor: pointAnchor(r.left + c.timeToX(a.time), r.top + pane.priceAxis.priceToY(a.price)) });
            }),
        ];
        setChart(c);
        const cleanup = props.onMount?.({ chart: c, price, indicators, drawings });
        return () => {
            if (typeof cleanup === 'function') cleanup();
            offs.forEach((o) => o());
            feed.destroy();
            indicators.destroy();
            drawings.destroy();
            lines.destroy();
            signals.destroy();
            replayCtl.destroy();
            marks.destroy();
            c.destroy();
            parts.current = null;
            setChart(null);
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [datafeed]);

    // ---------- keep the chart in sync with state ----------
    useEffect(() => {
        if (!chart || !parts.current) return;
        chart.configure({ theme: t });
        const { price, volume: vol } = parts.current;
        // Under candles the volume bars take the candle's colour; under a line they are one quiet colour.
        const calm = withAlpha(t.textMuted, 0.3);
        const up = lineType ? calm : withAlpha(t.up, 0.4);
        const down = lineType ? calm : withAlpha(t.down, 0.4);
        const point = (b: SeriesPoint): SeriesPoint => ('close' in b ? { time: b.time, value: b.volume ?? 0, color: b.close >= b.open ? up : down } : { time: b.time, value: 0 });
        const bars = () => (price.priceAction ? price.getDisplayData() : price.getData());
        vol.setPoints(bars().map(point));
        return chart.on('seriesData', ({ series, from }) => {
            if (series !== price) return;
            const all = bars();
            if (from === undefined || price.priceAction) return vol.setPoints(all.map(point));
            // Live tick: only the last bar(s) changed.
            let i = all.length;
            while (i > 0 && all[i - 1].time >= from) i--;
            vol.replaceFrom(from, all.slice(i).map(point));
        });
    }, [chart, t, lineType]);

    useEffect(() => {
        const l = parts.current?.lines;
        if (!l) return;
        l.setLines(props.priceLines ?? []);
        l.setEvents({ onMove: props.onPriceLineMove, onCancel: props.onPriceLineCancel, onClick: props.onPriceLineClick });
    }, [chart, props.priceLines, props.onPriceLineMove, props.onPriceLineCancel, props.onPriceLineClick]);

    // Signals: the app's list plus the one being placed.
    useEffect(() => {
        const sl = parts.current?.signals;
        if (!sl) return;
        sl.setSignals(draft ? [...(props.signals ?? []), draft] : props.signals ?? []);
        sl.setEvents({
            onDrag: (sig, next) => sig.id === draft?.id && setDraft(next),
            onChange: (sig, next) => {
                if (sig.id === draft?.id) return setDraft(next);
                const tidy = (v: number | undefined) => (v === undefined ? undefined : tidyPrice(v));
                props.onSignalChange?.(sig, { ...next, entry: tidyPrice(next.entry), target: tidy(next.target), stop: tidy(next.stop) });
            },
            onCancel: (sig) => (sig.id === draft?.id ? setDraft(null) : props.onSignalCancel?.(sig)),
            onClick: props.onSignalClick,
        });
    }, [chart, draft, props.signals, props.onSignalChange, props.onSignalCancel, props.onSignalClick]);

    // The + on the price axis is there when a click can do something.
    const canAlert = !!props.onCreateAlert && on('alerts');
    const canSignal = !!props.onCreateSignal && on('signals');

    // A signal that opens at the market price: its entry follows the live price until it is published.
    const draftLocked = !!draft?.lockEntry;
    useEffect(() => {
        if (!chart || !draftLocked) return;
        const price = parts.current?.price;
        return chart.on('seriesData', ({ series }) => {
            if (series !== price) return;
            const last = price.lastPoint();
            const now = last ? ('close' in last ? last.close : last.value) : 0;
            if (now > 0) setDraft((d) => (d && d.lockEntry && d.entry !== now ? { ...d, entry: now } : d));
        });
    }, [chart, draftLocked]);
    useEffect(() => {
        chart?.configure({ axisPlus: canAlert || canSignal });
    }, [chart, canAlert, canSignal]);
    const wheel = on('wheel');
    // Off: a fixed view. The date ranges still move it; hands don't.
    const panZoom = on('panZoom');
    useEffect(() => {
        chart?.configure({ wheel, scroll: panZoom });
    }, [chart, wheel, panZoom]);

    const symbolName = status?.symbol?.symbol ?? symbol;
    useEffect(() => {
        if (!chart) return;
        chart.configure({
            countdown: !!display.countdown,
            highLow: !!display.highLow,
            dayBreaks: !!display.dayBreaks,
            lockRatio: !!display.lockRatio,
            watermark: display.watermark ? symbolName : '',
        });
        chart.mainPane.priceAxis.invert = !!display.invert;
        chart.invalidate();
    }, [chart, display, symbolName]);

    useEffect(() => {
        parts.current?.volume.configure({ visible: volume });
    }, [chart, volume]);

    useEffect(() => {
        parts.current?.price.configure({ brick: { boxSize: 'auto', reversal: 3, lineBreak: 3, ...brick } });
        parts.current?.price.setType(chartType);
    }, [chart, chartType, brick]);

    useEffect(() => {
        if (chart) chart.setPriceAxisMode(scaleMode);
    }, [chart, scaleMode]);

    const timeZone: TimeZoneMode = tzChoice === 'exchange' ? status?.symbol?.timezone ?? 'UTC' : tzChoice;
    useEffect(() => {
        chart?.configure({ timeZone });
    }, [chart, timeZone]);

    // Each symbol has its own drawings: park the old symbol's, bring out the new one's.
    useEffect(() => {
        const dm = parts.current?.drawings;
        if (!dm || drawingsSymbol.current === symbol) return;
        drawingsBySymbol.current[drawingsSymbol.current] = dm.toJSON();
        drawingsSymbol.current = symbol;
        dm.load(drawingsBySymbol.current[symbol] ?? []);
        dm.history.clear();
    }, [chart, symbol]);

    useEffect(() => {
        if (!chart || !parts.current) return;
        parts.current.replay.stop();
        setPickingReplay(false);
        void parts.current.feed.load(symbol, interval);
    }, [chart, symbol, interval]);

    // A signal being placed belongs to the symbol it was started on.
    useEffect(() => {
        setDraft(null);
        setDraftError(null);
    }, [symbol]);

    // Screen readers: symbol, interval, type and the last price.
    useEffect(() => {
        if (!chart || !parts.current) return;
        const { price } = parts.current;
        const name = status?.symbol?.name ?? symbol;
        const label = CHART_TYPES.find((c) => c.type === chartType)?.label ?? chartType;
        const describe = () => {
            const d = price.getData();
            const last = d[d.length - 1];
            const v = last ? ('close' in last ? last.close : last.value) : undefined;
            chart.setAccessibleLabel(`${name}, ${resolutionLabel(interval)} ${label.toLowerCase()} chart${v !== undefined ? `, last price ${formatPrice(v, price.options.precision)}` : ''}.`);
        };
        describe();
        return chart.on('seriesData', ({ series, kind }) => series === price && kind === 'data' && describe());
    }, [chart, status?.symbol, symbol, interval, chartType]);

    // Marks from the datafeed, for the loaded date range.
    useEffect(() => {
        if (!chart || !parts.current || !datafeed.loadMarks || !status?.symbol || status.loading) return;
        const { price, marks } = parts.current;
        let alive = true;
        let first: number | undefined;
        const fetchMarks = () => {
            const data = price.getData();
            if (!data.length || data[0].time === first) return;
            first = data[0].time;
            datafeed.loadMarks!(status.symbol!.symbol, first, data[data.length - 1].time + chart.timeAxis.intervalSeconds).then(
                (m) => alive && marks.setMarks(m),
                () => undefined,
            );
        };
        fetchMarks();
        const off = chart.on('seriesData', ({ series, kind }) => series === price && kind === 'data' && fetchMarks());
        return () => {
            alive = false;
            off();
            marks.setMarks([]);
        };
    }, [chart, datafeed, status?.symbol, status?.loading, status?.resolution]);

    // Replay: the next click on the chart picks the starting bar.
    useEffect(() => {
        if (!chart || !pickingReplay) return;
        const off = chart.addInteractionHandler({
            pointerDown: (p) => {
                if (p.button !== 0) return false;
                parts.current?.replay.start(p.time);
                setPickingReplay(false);
                return true;
            },
            cursor: () => 'crosshair',
            keyDown: (e) => {
                if (e.key !== 'Escape') return false;
                setPickingReplay(false);
                return true;
            },
        });
        return off;
    }, [chart, pickingReplay]);

    // Compared symbols: one line and one data controller each, reloaded when the interval changes.
    useEffect(() => {
        if (!chart) return;
        const map = compareRef.current;
        for (const [sym, c] of map) {
            if (!compare.includes(sym)) {
                c.feed.destroy();
                chart.mainPane.dropSeries(c.series);
                map.delete(sym);
            }
        }
        compare.forEach((sym) => {
            let c = map.get(sym);
            if (!c) {
                const used = new Set([...map.values()].map((x) => x.color));
                const color = COMPARE_COLORS.find((x) => !used.has(x)) ?? COMPARE_COLORS[map.size % COMPARE_COLORS.length];
                const series = chart.mainPane.newSeries('line', { compare: true, color, lineWidth: 1.5, title: sym, showPriceLine: false });
                c = { series, feed: new DataController(chart, series, datafeed, 500, false), color };
                map.set(sym, c);
            }
            // Only (re)load what's new or on another interval; adding one symbol doesn't reload the others.
            if (c.feed.status.resolution !== interval || (!c.feed.status.symbol && !c.feed.status.loading)) void c.feed.load(sym, interval);
        });
        setCompareEntries([...map.entries()].map(([sym, c]) => ({ symbol: sym, color: c.color, series: c.series })));
    }, [chart, compare, interval, datafeed]);

    useEffect(
        () => () => {
            for (const c of compareRef.current.values()) c.feed.destroy();
            compareRef.current.clear();
        },
        [chart],
    );

    useEffect(() => {
        if (compare.length && scaleMode === 'normal') setScaleMode('percent');
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [compare.length]);

    useEffect(() => {
        if (parts.current) parts.current.drawings.magnet = magnet;
    }, [chart, magnet]);

    // ---------- saving ----------
    const getState = useCallback((): ChartState | null => {
        const p = parts.current;
        if (!p) return null;
        const drawings: Record<string, Drawing[]> = {};
        for (const [k, v] of Object.entries(drawingsBySymbol.current)) if (v.length && k !== drawingsSymbol.current) drawings[k] = v;
        const own = p.drawings.toJSON();
        if (own.length) drawings[drawingsSymbol.current] = own;
        return { version: 2, symbol, interval, chartType, brick, scaleMode, timeZone: tzChoice, compare, indicators: p.indicators.toJSON(), drawings, display };
    }, [symbol, interval, chartType, brick, scaleMode, tzChoice, compare, display]);

    useEffect(() => {
        if (!onStateChange || !chart || !parts.current) return;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const fire = () => {
            clearTimeout(timer);
            timer = setTimeout(() => {
                const s = getState();
                if (s) onStateChange(s);
            }, 400);
        };
        const offs = [parts.current.indicators.on('change', fire), parts.current.drawings.on('change', fire)];
        fire();
        return () => {
            clearTimeout(timer);
            offs.forEach((o) => o());
        };
    }, [chart, getState, onStateChange]);

    const applyState = useCallback((raw: Partial<ChartState> | unknown) => {
        const p = parts.current;
        const st = migrateChartState(raw);
        if (!p || !st) return;
        drawingsBySymbol.current = { ...st.drawings };
        const sym = st.symbol ?? drawingsSymbol.current;
        drawingsSymbol.current = sym;
        if (st.symbol) setSymbol(st.symbol);
        if (st.interval) setIntervalState(st.interval);
        if (st.chartType) setChartType(st.chartType);
        setBrick(st.brick ?? {});
        if (st.scaleMode) setScaleMode(st.scaleMode);
        if (st.timeZone) setTzChoice(st.timeZone);
        setCompare(st.compare ?? []);
        setDisplay(st.display ?? {});
        p.indicators.load(st.indicators ?? []);
        p.drawings.load(drawingsBySymbol.current[sym] ?? []);
        p.drawings.history.clear();
    }, []);

    /** Zooms to the waiting date range once its bars are there, loading older pages when needed. */
    const applyRange = useCallback(async () => {
        const p = parts.current;
        const want = pendingRange.current;
        if (!chart || !p || !want || p.feed.status.loading) return;
        pendingRange.current = undefined;
        for (let k = 0; k < 40; k++) {
            const first = p.price.getData()[0]?.time;
            if (first === undefined || p.feed.status.noMore || (want.from !== null && first <= want.from)) break;
            await p.feed.loadMore();
            if (p.price.getData()[0]?.time === first) break;
        }
        const ts = chart.timeAxis;
        if (want.from === null) ts.showAll();
        else if (want.to !== undefined) ts.showIndices(Math.floor(ts.indexOfTime(want.from)), Math.ceil(ts.indexOfTime(want.to)));
        else ts.showIndices(Math.max(0, Math.floor(ts.indexOfTime(want.from))), ts.lastIndex + 2);
        chart.panes.forEach((pn) => (pn.priceAxis.autoFit = true));
        chart.invalidate();
    }, [chart]);

    useEffect(() => {
        if (status && !status.loading && status.resolution === interval) void applyRange();
    }, [status?.loading, status?.resolution, interval, applyRange]); // eslint-disable-line react-hooks/exhaustive-deps

    // Scrolling or zooming by hand leaves the chosen range.
    useEffect(() => {
        if (!chart || !range || !panZoom) return;
        const off = chart.addInteractionHandler({
            pointerDown: () => {
                setRange(null);
                return false;
            },
        });
        return off;
    }, [chart, range, panZoom]);

    const goTo = useCallback(
        async (time: number) => {
            const p = parts.current;
            if (!chart || !p) return;
            // Load older pages until the date is in the data (or there is no more history).
            for (let k = 0; k < 40; k++) {
                const first = p.price.getData()[0]?.time;
                if (first === undefined || first <= time || p.feed.status.noMore) break;
                await p.feed.loadMore();
                if (p.price.getData()[0]?.time === first) break;
            }
            const ts = chart.timeAxis;
            const half = Math.max(10, Math.round(ts.width / ts.pxPerBar / 2));
            const i = ts.indexOfTime(time);
            ts.showIndices(i - half, i + half);
            chart.setSyncedCrosshair(time);
            chart.invalidate();
            setTimeout(() => chart.setSyncedCrosshair(null), 2500);
        },
        [chart],
    );

    const getView = useCallback((): ChartView | null => {
        if (!chart || !chart.timeAxis.count) return null;
        const w = chart.timeAxis.indexWindow();
        return { from: chart.timeAxis.timeOfIndex(Math.floor(w.from)), to: chart.timeAxis.timeOfIndex(Math.ceil(w.to)) };
    }, [chart]);

    const screenshot = useCallback(
        () =>
            new Promise<Blob | null>((resolve) => {
                if (!chart) return resolve(null);
                chart.snapshot().toBlob((b) => resolve(b), 'image/png');
            }),
        [chart],
    );

    useImperativeHandle(ref, () => ({
        chart,
        indicators: parts.current?.indicators ?? null,
        drawings: parts.current?.drawings ?? null,
        getState,
        setState: applyState,
        goTo,
        getView,
        screenshot,
    }));

    // ---------- actions ----------
    const changeSymbol = (s: string) => {
        setSymbol(s);
        props.onSymbolChange?.(s);
        setDialog(null);
    };
    const changeInterval = (r: Resolution) => {
        setIntervalState(r);
        props.onIntervalChange?.(r);
        setMenu(null);
    };
    const pickTool = (type: string | null) => {
        parts.current?.drawings.setTool(type);
        setMenu(null);
        chart?.focus();
    };
    const download = async () => {
        const blob = await screenshot();
        if (!blob) return;
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `${symbol}-${resolutionLabel(interval)}.png`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    };
    // Full screen: the browser's own where it exists; on iPhone (no full screen for page elements) the
    // chart fills the window instead.
    const fullscreen = () => {
        const el = rootRef.current;
        if (!el) return;
        if (document.fullscreenElement) return void document.exitFullscreen();
        if (filled) return setFilled(false);
        if (typeof el.requestFullscreen === 'function') el.requestFullscreen().catch(() => setFilled(true));
        else setFilled(true);
    };
    const expandButtons = (
        <>
            {props.toolbarEnd}
            {on('fullScreen') && <IconButton icon="expand" title={filled || nativeFull ? 'Exit full screen' : 'Full screen'} on={filled || nativeFull} onClick={fullscreen} />}
        </>
    );
    const lastPrice = () => {
        const last = parts.current?.price.lastPoint();
        return last ? ('close' in last ? last.close : last.value) : 0;
    };
    /** Starts placing a signal by hand at a price (default: the last price). */
    const startSignal = (price?: number) => {
        const at = price && price > 0 ? price : lastPrice();
        if (!(at > 0)) return;
        setDraftError(null);
        const market = props.signalEntry === 'market';
        const entry = market ? lastPrice() : at;
        if (!(entry > 0)) return;
        setDraft({ ...draftSignal(entry, draft?.side ?? 'long'), label: 'New', cancellable: true, lockEntry: market });
        setMenu(null);
    };
    const submitSignal = async () => {
        if (!draft || !props.onCreateSignal) return;
        setDraftBusy(true);
        setDraftError(null);
        try {
            const tidy = (v: number | undefined) => (v === undefined ? undefined : tidyPrice(v));
            await props.onCreateSignal({ symbol: symbolName, side: draft.side, entry: tidyPrice(draft.entry), target: tidy(draft.target), stop: tidy(draft.stop) });
            setDraft(null);
        } catch (e) {
            setDraftError(e instanceof Error && e.message ? e.message : 'The signal was not saved. Try again.');
        } finally {
            setDraftBusy(false);
        }
    };
    const share = async () => props.onShare?.({ picture: await screenshot(), state: getState(), view: getView() });
    const copyPicture = async () => {
        const blob = await screenshot();
        if (!blob || !navigator.clipboard || typeof ClipboardItem === 'undefined') return void download();
        try {
            await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        } catch {
            void download();
        }
    };
    /** The loaded bars as a CSV file: time (UTC), open, high, low, close, volume. */
    const downloadData = () => {
        const data = parts.current?.price.getData() ?? [];
        if (!data.length) return;
        const rows = data.map((b) => {
            const time = new Date(b.time * 1000).toISOString();
            return 'close' in b ? [time, b.open, b.high, b.low, b.close, b.volume ?? ''].join(',') : [time, '', '', '', b.value, ''].join(',');
        });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([['time,open,high,low,close,volume', ...rows].join('\n')], { type: 'text/csv' }));
        a.download = `${symbol}-${resolutionLabel(interval)}.csv`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    };
    /** Shows a date range: picks a bar length that gives a readable number of bars, then zooms to it. */
    const showRange = (r: (typeof RANGES)[number]) => {
        const p = parts.current;
        if (!chart || !p) return;
        setRange(r.id);
        const now = Math.floor(Date.now() / 1000);
        const from = r.days === null ? null : r.days === 0 ? Date.UTC(new Date().getUTCFullYear(), 0, 1) / 1000 : now - r.days * 86400;
        pendingRange.current = { from };
        let next = interval;
        if (from !== null) {
            const span = now - from;
            // About 200 bars on screen reads well; take the offered bar length closest to that.
            const score = (x: Resolution) => Math.abs(Math.log(span / resolutionSeconds(x) / 200));
            next = [...intervals].sort((a, b) => score(a) - score(b))[0] ?? interval;
        }
        // Everything, in the simple view: the longest bars, so years of history stay readable.
        else if (simple) next = [...intervals].sort((a, b) => resolutionSeconds(b) - resolutionSeconds(a))[0] ?? interval;
        if (next !== interval) changeInterval(next);
        else void applyRange();
    };
    // A fresh chart opens on the range the app asked for.
    const openedRange = useRef(false);
    useEffect(() => {
        if (openedRange.current || !chart || !parts.current) return;
        const view = props.initialView;
        if (view && isFinite(view.from) && isFinite(view.to) && view.to > view.from) {
            openedRange.current = true;
            pendingRange.current = { from: view.from, to: view.to };
            void applyRange();
            return;
        }
        if (!props.defaultRange) return;
        openedRange.current = true;
        const r = (simple ? SIMPLE_RANGES : RANGES).find((x) => x.id === props.defaultRange);
        if (r) showRange(r);
    }, [chart]); // eslint-disable-line react-hooks/exhaustive-deps
    // Without drawing tools, the drawings already on the chart are only shown.
    useEffect(() => {
        if (parts.current) parts.current.drawings.viewOnly = !drawTools;
    }, [chart, drawTools]);
    // The simple view has no drawing tools: put down the one in hand.
    useEffect(() => {
        if (simple && tool) pickTool(null);
    }, [simple]); // eslint-disable-line react-hooks/exhaustive-deps
    const openMenu = (kind: NonNullable<Menu>['kind'], e: { currentTarget: HTMLElement }, group?: ToolDef['group']) => {
        // Read the button now: React clears currentTarget before a state updater runs.
        const anchor = e.currentTarget;
        setMenu((m) => (m && m.kind === kind && m.group === group ? null : { kind, anchor, group }));
    };

    // Keyboard: Alt + a letter picks a tool, starts a signal or an alert.
    const onKeys = useRef<(e: KeyboardEvent) => boolean>(() => false);
    onKeys.current = (e) => {
        if (e.key === 'Escape' && draft) {
            setDraft(null);
            return true;
        }
        if (!e.altKey || e.ctrlKey || e.metaKey) return false;
        if (e.code === 'KeyS' && canSignal) return startSignal(), true;
        if (e.code === 'KeyA' && canAlert) return props.onCreateAlert?.(lastPrice(), symbolName), true;
        if (e.code === 'KeyI') return setDisplay((d) => ({ ...d, invert: !d.invert })), true;
        if (e.code === 'KeyL') return setScaleMode((m) => (m === 'log' ? 'normal' : 'log')), true;
        const type = TOOL_KEYS[e.code];
        if (!type || simple || !drawTools) return false;
        pickTool(type);
        return true;
    };
    useEffect(() => {
        if (!chart) return;
        return chart.addInteractionHandler({ keyDown: (e) => onKeys.current(e) });
    }, [chart]);

    const dm = parts.current?.drawings;
    const im = parts.current?.indicators;
    const allIntervals = [...intervals, ...customIntervals.filter((r) => !intervals.includes(r))];
    const sets = props.indicatorSetStore ?? defaultSets;
    // Fewer bar lengths on the toolbar when the chart is narrow; the list next to them has all of them.
    const quick = intervals.slice(0, barWidth >= 1000 ? 7 : barWidth >= 760 ? 5 : 3);
    const typeDef = CHART_TYPES.find((c) => c.type === chartType)!;
    const canShare = !!props.onShare && on('share');
    const canSwitchView = !!props.onModeChange && on('viewSwitch');
    const lineLike = lineType;
    const toolsIn = (g: ToolDef['group']) => TOOLS.filter((x) => x.group === g);

    return (
        <div
            ref={rootRef}
            className={`fmc${filled ? ' fmc-fill' : ''} ${props.className ?? ''}`}
            style={{ ...(themeVars(t) as CSSProperties), height: props.height ?? '100%', ...props.style }}
        >
            {toolbar && simple && (
                <div className="fmc-top fmc-top-simple" role="toolbar" aria-label="Chart toolbar">
                    {on('chartTypes') && (
                        <>
                            <span className="fmc-seg fmc-wide">
                                <IconButton icon="area" title={SIMPLE_LINE_TITLE} on={lineLike} onClick={() => setChartType(SIMPLE_LINE)} />
                                <IconButton icon="candles" title="Candles" on={!lineLike} onClick={() => setChartType('candles')} />
                            </span>
                            {/* Narrow screens: one button that switches between the two. */}
                            <span className="fmc-seg fmc-narrow">
                                <IconButton icon={lineLike ? 'area' : 'candles'} title={lineLike ? 'Line. Switch to candles' : 'Candles. Switch to a line'} onClick={() => setChartType(lineLike ? 'candles' : SIMPLE_LINE)} />
                            </span>
                        </>
                    )}
                    {canSignal && <IconButton icon="signal" title="New signal" on={!!draft} onClick={() => (draft ? setDraft(null) : startSignal())} />}
                    {canAlert && <IconButton icon="bell" title="Add alert" onClick={(e) => openMenu('alert', e)} />}
                    {canShare && <IconButton icon="share" title="Share this chart" onClick={() => void share()} />}
                    <span className="fmc-grow" />
                    {(on('dateRanges') || on('scaleSwitches')) && (
                        <span className="fmc-seg">
                            {on('dateRanges') &&
                                SIMPLE_RANGES.map((r) => (
                                    <button key={r.id} type="button" className={`fmc-btn${range === r.id ? ' fmc-on' : ''}`} title={r.title} aria-pressed={range === r.id} onClick={() => showRange(r)}>
                                        {r.id}
                                    </button>
                                ))}
                            {on('scaleSwitches') && (
                                <span className="fmc-wide">
                                    {on('dateRanges') && <span className="fmc-seg-sep" />}
                                    <button type="button" className={`fmc-btn${scaleMode === 'log' ? ' fmc-on' : ''}`} title="Logarithmic scale: equal moves in percent look the same size" aria-pressed={scaleMode === 'log'} onClick={() => setScaleMode((m) => (m === 'log' ? 'normal' : 'log'))}>
                                        Log
                                    </button>
                                </span>
                            )}
                        </span>
                    )}
                    <span className="fmc-pin">
                        {canSwitchView && (
                            <button type="button" className="fmc-btn fmc-outline fmc-hide-sm" title="Indicators, drawing tools and every interval" onClick={() => props.onModeChange?.('advanced')}>
                                Advanced
                            </button>
                        )}
                        {expandButtons}
                    </span>
                </div>
            )}
            {toolbar && !simple && (
                <div className="fmc-top" role="toolbar" aria-label="Chart toolbar">
                    {on('symbolSearch') && (
                        <>
                            <button type="button" className="fmc-btn" onClick={() => setDialog({ kind: 'symbol' })} title="Change symbol" disabled={!datafeed.findSymbols}>
                                {status?.symbol?.logoUrl && <img src={status.symbol.logoUrl} alt="" width={18} height={18} style={{ borderRadius: 9 }} />}
                                <span className="fmc-sym">{status?.symbol?.symbol ?? symbol}</span>
                                {datafeed.findSymbols && Icons.search}
                            </button>
                            <span className="fmc-sep" />
                        </>
                    )}
                    {on('intervals') && (
                        <>
                            {quick.map((r) => (
                                <button key={r} type="button" className={`fmc-btn${r === interval ? ' fmc-on' : ''}`} onClick={() => changeInterval(r)}>
                                    {resolutionLabel(r)}
                                </button>
                            ))}
                            {!quick.includes(interval) && (
                                <button type="button" className="fmc-btn fmc-on" onClick={(e) => openMenu('interval', e)}>
                                    {resolutionLabel(interval)}
                                </button>
                            )}
                            <IconButton icon="chevron" title="More intervals" onClick={(e) => openMenu('interval', e)} />
                            <span className="fmc-sep" />
                        </>
                    )}
                    {on('chartTypes') && <IconButton icon={chartType} title={`Chart type: ${typeDef.label}`} onClick={(e) => openMenu('type', e)} />}
                    {on('compare') && <IconButton icon="plus" title="Compare symbol" disabled={!datafeed.findSymbols} onClick={() => setDialog({ kind: 'compare' })} />}
                    {on('indicators') && (
                        <button type="button" className="fmc-btn" onClick={() => setDialog({ kind: 'indicators' })}>
                            {Icons.indicators}
                            <span className="fmc-hide-sm">Indicators</span>
                        </button>
                    )}
                    {on('indicatorSets') && <IconButton icon="template" title="Indicator sets" onClick={(e) => openMenu('sets', e)} />}
                    {drawTools && on('undoRedo') && (
                        <>
                            <span className="fmc-sep" />
                            <IconButton icon="undo" title="Undo (Ctrl+Z)" disabled={!dm?.history.canUndo} onClick={() => dm?.undo()} />
                            <IconButton icon="redo" title="Redo (Ctrl+Y)" disabled={!dm?.history.canRedo} onClick={() => dm?.redo()} />
                        </>
                    )}
                    <span className="fmc-grow" />
                    {on('goToDate') && <IconButton icon="calendar" title="Go to date" onClick={(e) => openMenu('goto', e)} />}
                    {props.layoutStore && on('layouts') && <IconButton icon="layouts" title="Saved layouts" onClick={(e) => openMenu('layouts', e)} />}
                    {(on('replay') || replay) && (
                        <IconButton
                            icon="replay"
                            title={replay ? 'Exit replay' : 'Bar replay'}
                            on={!!replay || pickingReplay}
                            onClick={() => {
                                if (replay) parts.current?.replay.stop();
                                else setPickingReplay((x) => !x);
                            }}
                        />
                    )}
                    {canSignal && <IconButton icon="signal" title="New signal (Alt+S)" on={!!draft} onClick={() => (draft ? setDraft(null) : startSignal())} />}
                    {canAlert && <IconButton icon="bell" title="Add alert" onClick={(e) => openMenu('alert', e)} />}
                    {on('objects') && <IconButton icon="objects" title="Objects on the chart" onClick={(e) => openMenu('objects', e)} />}
                    {props.onThemeToggle && on('themeSwitch') && <IconButton icon={theme === 'dark' ? 'sun' : 'moon'} title="Switch theme" onClick={props.onThemeToggle} />}
                    {on('settings') && <IconButton icon="gear" title="Settings" onClick={(e) => openMenu('settings', e)} />}
                    {on('picture') && <IconButton icon="camera" title="Download picture" onClick={() => void download()} />}
                    {canShare && <IconButton icon="share" title="Share this chart" onClick={() => void share()} />}
                    {/* Stays at the right edge when the toolbar is wider than the chart and scrolls. */}
                    <span className="fmc-pin">
                        {canSwitchView && (
                            <button type="button" className="fmc-btn fmc-outline" title="Back to the simple chart" onClick={() => props.onModeChange?.('simple')}>
                                Simple
                            </button>
                        )}
                        {expandButtons}
                    </span>
                </div>
            )}
            <div className="fmc-body">
                {drawTools && !simple && (
                    <div className="fmc-left" role="toolbar" aria-label="Drawing tools" aria-orientation="vertical">
                        <IconButton icon="cursor" title="Cursor" on={!tool} onClick={() => pickTool(null)} />
                        <div className="fmc-hsep" />
                        {GROUPS.map((g) => {
                            const list = toolsIn(g);
                            const current = list.find((x) => x.type === (groupTool[g] ?? list[0].type))!;
                            const active = list.some((x) => x.type === tool);
                            return (
                                <IconButton
                                    key={g}
                                    icon={active ? tool! : current.type}
                                    title={g}
                                    on={active}
                                    onClick={(e) => (list.length === 1 ? pickTool(list[0].type) : openMenu('tools', e, g))}
                                />
                            );
                        })}
                        <div className="fmc-hsep" />
                        <IconButton icon="magnet" title={`Magnet: ${magnet === 'off' ? 'off' : magnet}`} on={magnet !== 'off'} onClick={() => setMagnet((m) => (m === 'off' ? 'weak' : m === 'weak' ? 'strong' : 'off'))} />
                        <IconButton icon="lock" title="Lock all drawings" onClick={() => dm?.setAllLocked(!dm.list.every((d) => d.locked))} />
                        <IconButton icon="eye" title="Show or hide drawings" onClick={() => dm?.setAllVisible(!dm.list.every((d) => d.visible))} />
                        <IconButton icon="trash" title="Remove all drawings" disabled={!dm?.list.length} onClick={() => dm?.deleteAll()} />
                    </div>
                )}
                <div className="fmc-plot">
                    <div ref={plotRef} style={{ position: 'absolute', inset: 0 }} />
                    {chart && parts.current && on('legend') && (
                        <Legend
                            chart={chart}
                            price={parts.current.price}
                            indicators={parts.current.indicators}
                            title={status?.symbol?.name ?? symbol}
                            interval={resolutionLabel(interval)}
                            compare={compareEntries}
                            onRemoveCompare={(sym) => setCompare((c) => c.filter((x) => x !== sym))}
                            exchange={status?.symbol?.exchange}
                            onSettings={(uid) => setDialog({ kind: 'indicatorSettings', uid })}
                            fixed={!on('indicators')}
                        />
                    )}
                    {status?.loading && !parts.current?.price.getData().length && <div className="fmc-status">Loading…</div>}
                    {status?.error && <div className="fmc-status">{status.error}</div>}
                    {pickingReplay && (
                        <div className="fmc-float" style={{ left: '50%', top: 8, transform: 'translateX(-50%)', padding: '6px 12px' }} role="status">
                            Click a bar to start the replay from there · Esc to cancel
                        </div>
                    )}
                    {replay && parts.current && (
                        <div className="fmc-float" style={{ left: '50%', bottom: 40, transform: 'translateX(-50%)' }} role="toolbar" aria-label="Replay">
                            <IconButton icon={replay.playing ? 'pause' : 'play'} title={replay.playing ? 'Pause' : 'Play'} disabled={!replay.remaining} onClick={() => (replay.playing ? parts.current!.replay.pause() : parts.current!.replay.play())} />
                            <IconButton icon="stepForward" title="Next bar" disabled={!replay.remaining} onClick={() => parts.current!.replay.step()} />
                            <select className="fmc-input" style={{ width: 96, height: 30 }} aria-label="Speed" value={replay.speed} onChange={(e) => parts.current!.replay.setSpeed(Number(e.target.value))}>
                                {[0.5, 1, 2, 5, 10].map((v) => (
                                    <option key={v} value={v}>
                                        {v} bar/s
                                    </option>
                                ))}
                            </select>
                            <span className="fmc-num fmc-mut" style={{ padding: '0 6px' }}>
                                {replay.time !== null ? formatCrosshairTime(replay.time, chart?.timeAxis.intervalSeconds ?? 60, timeZone) : ''}
                            </span>
                            <IconButton icon="replay" title="Pick another start" onClick={() => setPickingReplay(true)} />
                            <button type="button" className="fmc-btn" onClick={() => parts.current!.replay.stop()}>
                                Back to live
                            </button>
                        </div>
                    )}
                    {selected && dm && (
                        <div className="fmc-float" style={{ left: '50%', bottom: replay ? 84 : 40, transform: 'translateX(-50%)' }} role="toolbar" aria-label="Drawing">
                            <button type="button" className="fmc-btn" title="Color" onClick={(e) => openMenu('color', e)}>
                                <span className="fmc-swatch" style={{ background: selected.style.color }} />
                            </button>
                            <select
                                className="fmc-input"
                                style={{ width: 64, height: 30 }}
                                aria-label="Line width"
                                value={selected.style.lineWidth}
                                onChange={(e) => dm.update(selected.id, { style: { lineWidth: Number(e.target.value) } })}
                            >
                                {[1, 2, 3, 4].map((w) => (
                                    <option key={w} value={w}>
                                        {w}px
                                    </option>
                                ))}
                            </select>
                            <select
                                className="fmc-input"
                                style={{ width: 84, height: 30 }}
                                aria-label="Line style"
                                value={selected.style.lineStyle}
                                onChange={(e) => dm.update(selected.id, { style: { lineStyle: e.target.value as Drawing['style']['lineStyle'] } })}
                            >
                                <option value="solid">Solid</option>
                                <option value="dashed">Dashed</option>
                                <option value="dotted">Dotted</option>
                            </select>
                            <IconButton icon="gear" title="Drawing settings" onClick={(e) => openMenu('style', e)} />
                            <IconButton icon={selected.locked ? 'lock' : 'unlock'} title={selected.locked ? 'Unlock' : 'Lock'} onClick={() => dm.update(selected.id, { locked: !selected.locked })} />
                            <IconButton icon="copy" title="Clone" onClick={() => dm.clone(selected.id)} />
                            <IconButton icon="trash" title="Delete" onClick={() => dm.remove(selected.id)} />
                        </div>
                    )}
                </div>
            </div>

            {draft && canSignal && (
                <SignalForm
                    symbol={symbolName}
                    draft={draft}
                    busy={draftBusy}
                    error={draftError}
                    actionLabel={props.signalActionLabel ?? 'Create signal'}
                    extras={props.signalExtras}
                    onChange={setDraft}
                    onCancel={() => setDraft(null)}
                    onSubmit={() => void submitSignal()}
                />
            )}
            {(props.rangeBar ?? true) && !simple && (on('dateRanges') || on('scaleSwitches')) && (
                <div className="fmc-bottom" role="toolbar" aria-label="Date range and price scale">
                    {on('dateRanges') &&
                        RANGES.map((r) => (
                            <button key={r.id} type="button" className={`fmc-btn${range === r.id ? ' fmc-on' : ''}`} title={r.title} onClick={() => showRange(r)}>
                                {r.id}
                            </button>
                        ))}
                    <span className="fmc-grow" />
                    {on('scaleSwitches') && (
                        <>
                    <button type="button" className={`fmc-btn${scaleMode === 'percent' ? ' fmc-on' : ''}`} title="Percent scale" aria-pressed={scaleMode === 'percent'} onClick={() => setScaleMode((m) => (m === 'percent' ? 'normal' : 'percent'))}>
                        %
                    </button>
                    <button type="button" className={`fmc-btn${scaleMode === 'log' ? ' fmc-on' : ''}`} title="Logarithmic scale (Alt+L)" aria-pressed={scaleMode === 'log'} onClick={() => setScaleMode((m) => (m === 'log' ? 'normal' : 'log'))}>
                        log
                    </button>
                    <button
                        type="button"
                        className={`fmc-btn${chart?.mainPane.priceAxis.autoFit ? ' fmc-on' : ''}`}
                        title="Fit the price axis to the bars on screen"
                        onClick={() => {
                            if (!chart) return;
                            chart.mainPane.priceAxis.autoFit = !chart.mainPane.priceAxis.autoFit;
                            chart.invalidate();
                            bump();
                        }}
                    >
                        auto
                    </button>
                        </>
                    )}
                </div>
            )}

            {menu && rootRef.current && (
                <Popover anchor={menu.anchor} root={rootRef.current} side={menu.kind === 'tools' ? 'right' : 'bottom'} onClose={() => setMenu(null)}>
                    {menu.kind === 'type' &&
                        (['Time', 'Price action'] as const).map((g) => (
                            <div key={g}>
                                <div className="fmc-group">{g === 'Time' ? 'Chart type' : 'Price action (not time based)'}</div>
                                {CHART_TYPES.filter((c) => c.group === g).map((c) => (
                                    <MenuItem
                                        key={c.type}
                                        icon={Icons[c.type]}
                                        label={c.label}
                                        on={c.type === chartType}
                                        onClick={() => {
                                            setChartType(c.type);
                                            setMenu(null);
                                        }}
                                    />
                                ))}
                            </div>
                        ))}
                    {menu.kind === 'interval' && (
                        <>
                            {allIntervals.map((r) => (
                                <MenuItem key={r} label={resolutionLabel(r)} on={r === interval} onClick={() => changeInterval(r)} />
                            ))}
                            <div className="fmc-hsep" />
                            <CustomInterval
                                onAdd={(r) => {
                                    setCustomIntervals((c) => (c.includes(r) || intervals.includes(r) ? c : [...c, r]));
                                    changeInterval(r);
                                }}
                            />
                        </>
                    )}
                    {menu.kind === 'objects' && dm && im && (
                        <ObjectList
                            drawings={dm}
                            indicators={im}
                            selectedId={selected?.id}
                            onIndicatorSettings={(uid) => {
                                setMenu(null);
                                setDialog({ kind: 'indicatorSettings', uid });
                            }}
                            onDrawingSettings={(d) => {
                                dm.select(d.id);
                                setMenu({ kind: 'style', anchor: menu.anchor });
                            }}
                        />
                    )}
                    {menu.kind === 'sets' && im && (
                        <IndicatorSets
                            store={sets}
                            current={() => im.toJSON()}
                            onApply={(list) => {
                                im.load(list);
                                setMenu(null);
                            }}
                        />
                    )}
                    {menu.kind === 'tools' &&
                        menu.group &&
                        toolsIn(menu.group).map((x) => (
                            <MenuItem
                                key={x.type}
                                icon={Icons[x.type]}
                                label={x.name}
                                on={x.type === tool}
                                onClick={() => {
                                    setGroupTool((g) => ({ ...g, [menu.group!]: x.type }));
                                    pickTool(x.type);
                                }}
                            />
                        ))}
                    {menu.kind === 'color' && selected && dm && (
                        <ColorPicker
                            value={selected.style.color}
                            onChange={(color) => {
                                dm.update(selected.id, { style: { color } });
                                setMenu(null);
                            }}
                        />
                    )}
                    {menu.kind === 'style' && selected && dm && (
                        <DrawingStyleForm key={selected.id} drawing={selected} onChange={(style) => dm.update(selected.id, { style })} />
                    )}
                    {menu.kind === 'goto' && (
                        <GoToForm
                            onGo={(t) => {
                                setMenu(null);
                                void goTo(t);
                            }}
                        />
                    )}
                    {menu.kind === 'layouts' && props.layoutStore && <LayoutsMenu store={props.layoutStore} getState={getState} onLoad={(st) => (applyState(st), setMenu(null))} />}
                    {menu.kind === 'context' && menu.at && (
                        <ContextMenu
                            at={menu.at}
                            fmt={(v) => chart?.panes[menu.at!.paneIndex]?.priceAxis.format(v) ?? String(v)}
                            drawing={menu.at.drawingId ? dm?.list.find((d) => d.id === menu.at!.drawingId) : undefined}
                            indicator={menu.at.indicatorUid ? im?.get(menu.at.indicatorUid) : undefined}
                            canAlert={!!props.onCreateAlert && menu.at.paneIndex === 0}
                            canSignal={canSignal && menu.at.paneIndex === 0}
                            marketSignal={props.signalEntry === 'market'}
                            simple={simple || !drawTools}
                            canIndicators={on('indicators')}
                            close={() => setMenu(null)}
                            actions={{
                                alert: (price) => props.onCreateAlert?.(price, status?.symbol?.symbol ?? symbol),
                                signal: (price) => startSignal(price),
                                resetView: () => {
                                    chart?.timeAxis.showLatest();
                                    chart?.panes.forEach((pn) => (pn.priceAxis.autoFit = true));
                                    chart?.invalidate();
                                },
                                copyPrice: (price) => void navigator.clipboard?.writeText(chart?.mainPane.priceAxis.format(price) ?? String(price)),
                                horizontalLine: (price, time) => dm?.add('horizontalLine', [{ time, price }], {}, menu.at!.paneIndex),
                                drawing: (action, id) => {
                                    if (!dm) return;
                                    const d = dm.list.find((x) => x.id === id);
                                    if (!d) return;
                                    if (action === 'delete') dm.remove(id);
                                    if (action === 'clone') dm.clone(id);
                                    if (action === 'lock') dm.update(id, { locked: !d.locked });
                                    if (action === 'hide') dm.update(id, { visible: false });
                                    if (action === 'front') dm.bringToFront(id);
                                    if (action === 'alert') props.onCreateAlert?.(d.points[0].price, status?.symbol?.symbol ?? symbol);
                                },
                                indicator: (action, uid) => {
                                    if (action === 'remove') im?.remove(uid);
                                    if (action === 'settings') setDialog({ kind: 'indicatorSettings', uid });
                                    if (action === 'hide') im?.update(uid, { visible: false });
                                },
                                removeDrawings: () => dm?.deleteAll(),
                                removeIndicators: () => im?.clear(),
                            }}
                        />
                    )}
                    {menu.kind === 'alert' && props.onCreateAlert && (
                        <AlertForm
                            symbol={status?.symbol?.symbol ?? symbol}
                            initial={(() => {
                                const last = parts.current?.price.lastPoint();
                                return last ? ('close' in last ? last.close : last.value) : 0;
                            })()}
                            onCreate={(price) => {
                                props.onCreateAlert?.(price, status?.symbol?.symbol ?? symbol);
                                setMenu(null);
                            }}
                        />
                    )}
                    {menu.kind === 'settings' && (
                        <>
                            {parts.current?.price.priceAction && (
                                <>
                                    <div className="fmc-group">{CHART_TYPES.find((c) => c.type === chartType)?.label}</div>
                                    <label className="fmc-field">
                                        <span>{chartType === 'kagi' ? 'Reversal' : chartType === 'range' ? 'Range' : 'Box size'}</span>
                                        <input
                                            className="fmc-input"
                                            type="number"
                                            min={0}
                                            step="any"
                                            placeholder={`Auto (${parts.current.price.brickBox})`}
                                            value={typeof brick.boxSize === 'number' ? brick.boxSize : ''}
                                            onChange={(e) => setBrick({ ...brick, boxSize: e.target.value ? Number(e.target.value) : 'auto' })}
                                        />
                                    </label>
                                    {chartType === 'pointFigure' && (
                                        <label className="fmc-field">
                                            <span>Reversal (boxes)</span>
                                            <input className="fmc-input" type="number" min={1} value={brick.reversal ?? 3} onChange={(e) => setBrick({ ...brick, reversal: Math.max(1, Number(e.target.value) || 3) })} />
                                        </label>
                                    )}
                                    {chartType === 'lineBreak' && (
                                        <label className="fmc-field">
                                            <span>Lines</span>
                                            <input className="fmc-input" type="number" min={1} value={brick.lineBreak ?? 3} onChange={(e) => setBrick({ ...brick, lineBreak: Math.max(1, Number(e.target.value) || 3) })} />
                                        </label>
                                    )}
                                </>
                            )}
                            <div className="fmc-group">Price scale</div>
                            {(['normal', 'log', 'percent', 'indexed'] as PriceAxisMode[]).map((m) => (
                                <MenuItem
                                    key={m}
                                    label={{ normal: 'Regular', log: 'Logarithmic', percent: 'Percent', indexed: 'Indexed to 100' }[m]}
                                    on={scaleMode === m}
                                    onClick={() => setScaleMode(m)}
                                />
                            ))}
                            <div className="fmc-group">Time zone</div>
                            {TIME_ZONES.filter((z) => z.value !== 'exchange' || status?.symbol?.timezone).map((z) => (
                                <MenuItem
                                    key={z.value}
                                    label={z.label}
                                    hint={z.value === 'exchange' ? status?.symbol?.timezone : undefined}
                                    on={tzChoice === z.value}
                                    onClick={() => setTzChoice(z.value)}
                                />
                            ))}
                            <div className="fmc-group">Chart</div>
                            <MenuItem
                                label="Grid lines"
                                on={!!chart?.options.grid}
                                onClick={() => {
                                    chart?.configure({ grid: !chart.options.grid });
                                    bump();
                                }}
                            />
                            <MenuItem
                                label="Crosshair snaps to price"
                                on={chart?.options.crosshair === 'magnet'}
                                onClick={() => {
                                    chart?.configure({ crosshair: chart.options.crosshair === 'magnet' ? 'free' : 'magnet' });
                                    bump();
                                }}
                            />
                            {DISPLAY_KEYS.map((k) => (
                                <MenuItem key={k} label={DISPLAY_LABELS[k]} hint={k === 'invert' ? 'Alt+I' : undefined} on={!!display[k]} onClick={() => setDisplay((d) => ({ ...d, [k]: !d[k] }))} />
                            ))}
                            <MenuItem
                                label="Keep drawing tool after use"
                                on={dm?.stayInDrawingMode}
                                onClick={() => {
                                    if (dm) dm.stayInDrawingMode = !dm.stayInDrawingMode;
                                    bump();
                                }}
                            />
                            <div className="fmc-group">More</div>
                            <MenuItem icon={Icons.copy} label="Copy picture" onClick={() => (setMenu(null), void copyPicture())} />
                            <MenuItem icon={Icons.download} label="Download data (CSV)" onClick={() => (setMenu(null), downloadData())} />
                            <MenuItem icon={Icons.keyboard} label="Keyboard shortcuts" onClick={() => (setMenu(null), setDialog({ kind: 'shortcuts' }))} />
                        </>
                    )}
                </Popover>
            )}

            {dialog?.kind === 'indicators' && im && (
                <IndicatorPicker
                    indicators={im}
                    onPick={(id) => {
                        im.add(id);
                        setDialog(null);
                    }}
                    onSettings={(uid) => setDialog({ kind: 'indicatorSettings', uid })}
                    onClose={() => setDialog(null)}
                />
            )}
            {dialog?.kind === 'indicatorSettings' && im && im.get(dialog.uid) && (
                <IndicatorSettings
                    instance={im.get(dialog.uid) as IndicatorInstance}
                    onApply={(inputs, styles) => {
                        im.update(dialog.uid, { inputs, styles });
                        setDialog(null);
                    }}
                    onClose={() => setDialog(null)}
                />
            )}
            {dialog?.kind === 'shortcuts' && <Shortcuts signals={canSignal} alerts={canAlert} onClose={() => setDialog(null)} />}
            {dialog?.kind === 'symbol' && <SymbolSearch datafeed={datafeed} onPick={changeSymbol} onClose={() => setDialog(null)} />}
            {dialog?.kind === 'compare' && (
                <SymbolSearch
                    title="Compare symbol"
                    datafeed={datafeed}
                    onPick={(sym) => {
                        const up = sym.toUpperCase();
                        if (up !== symbol.toUpperCase()) setCompare((c) => (c.includes(up) ? c : [...c, up].slice(0, COMPARE_COLORS.length)));
                        setDialog(null);
                    }}
                    onClose={() => setDialog(null)}
                />
            )}
        </div>
    );
});
