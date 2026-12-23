import type { Chart } from './chart';
import { aggregateBars, baseResolutionFor, bucketStart, resolutionSeconds, type Resolution } from './resolution';
import type { Series } from './series';
import type { Bar, Time } from './types';

export interface SymbolDetails {
    symbol: string;
    name: string;
    description?: string;
    /** Decimals to show; computed from the price when absent. */
    precision?: number;
    /** Resolutions the datafeed can serve directly. Others are built from these. */
    resolutions: Resolution[];
    logoUrl?: string;
    exchange?: string;
    /** Exchange time zone (IANA), e.g. 'America/New_York' for US stocks, 'UTC' for crypto. */
    timezone?: string;
    /** Trading hours in the exchange time zone, e.g. '0930-1600' (stocks) or '24x7' (crypto). Display only. */
    session?: string;
    type?: 'crypto' | 'stock' | 'etf' | 'forex' | 'index' | 'futures' | 'commodity' | 'other';
    /** Currency prices are in, e.g. 'USD'. */
    currency?: string;
}

export interface BarMark {
    time: Time;
    /** Price to anchor at; omitted = above the bar. */
    price?: number;
    kind: 'buy' | 'sell' | 'news' | 'alert' | 'info';
    label?: string;
    text?: string;
    color?: string;
    /** 'up' and 'down' draw a small arrow instead of a lettered dot. */
    shape?: 'dot' | 'up' | 'down';
    /** Under the bar (true) or over it (false). Default: by kind. */
    below?: boolean;
    /** Short text always shown next to the mark, e.g. "+$500". */
    caption?: string;
}

/** The only way data gets into a chart. */
export interface Datafeed {
    lookupSymbol(symbol: string): Promise<SymbolDetails>;
    /** Bars with time < to (seconds), newest last, at most limit of them. noMore = no older data exists. */
    loadBars(symbol: string, resolution: Resolution, to: Time, limit: number): Promise<{ bars: Bar[]; noMore: boolean }>;
    /** Live bars (the newest bar updated or a new one). Return an unsubscribe function. */
    watchBars?(symbol: string, resolution: Resolution, onBar: (bar: Bar) => void): () => void;
    findSymbols?(query: string): Promise<SymbolDetails[]>;
    loadMarks?(symbol: string, from: Time, to: Time): Promise<BarMark[]>;
}

export interface DataStatus {
    loading: boolean;
    error: string | null;
    noMore: boolean;
    symbol: SymbolDetails | null;
    resolution: Resolution;
}

/**
 * Loads bars for one symbol and resolution into a series: the first screen, older history as the user
 * scrolls left, and live updates. Builds resolutions the datafeed doesn't serve from smaller ones.
 */
export class DataController {
    status: DataStatus;
    private unsub: (() => void) | null = null;
    private offHistory: () => void;
    private generation = 0;
    private baseBars: Bar[] = [];
    private loadingMore = false;
    private frozen = false;
    private listeners = new Set<(s: DataStatus) => void>();

    constructor(
        private readonly chart: Chart,
        private readonly series: Series,
        private readonly datafeed: Datafeed,
        private readonly pageSize = 500,
        /** false for compared symbols: they don't set the chart's interval or scroll it. */
        private readonly drivesChart = true,
    ) {
        this.status = { loading: false, error: null, noMore: false, symbol: null, resolution: '1d' };
        this.offHistory = chart.on('needHistory', () => void this.loadMore());
    }

    /**
     * While frozen (bar replay), live bars are kept but not shown and no history is loaded.
     * Unfreezing puts all bars back on the series.
     */
    freeze(on: boolean): void {
        if (this.frozen === on) return;
        this.frozen = on;
        if (!on && this.baseBars.length) {
            const r = this.status.resolution;
            const base = this.status.symbol ? baseResolutionFor(r, this.status.symbol.resolutions) : r;
            this.series.setPoints(this.build(base ?? r, r));
        }
    }

    /**
     * Bars to show. Built bars (4h from 1h) whose bucket starts before the oldest loaded bar may be missing
     * part of their data, so the oldest one is left out while older history exists.
     */
    private build(base: Resolution, resolution: Resolution, noMore = this.status.noMore): Bar[] {
        if (base === resolution) return this.baseBars;
        const bars = aggregateBars(this.baseBars, resolution);
        return !noMore && bars.length > 1 ? bars.slice(1) : bars;
    }

    onStatus(fn: (s: DataStatus) => void): () => void {
        this.listeners.add(fn);
        return () => this.listeners.delete(fn);
    }

    async load(symbol: string, resolution: Resolution): Promise<void> {
        const gen = ++this.generation;
        this.unsub?.();
        this.unsub = null;
        this.baseBars = [];
        this.setStatus({ loading: true, error: null, noMore: false, resolution });
        try {
            const info = await this.datafeed.lookupSymbol(symbol);
            if (gen !== this.generation) return;
            const base = baseResolutionFor(resolution, info.resolutions);
            if (!base) throw new Error(`${resolution} isn't available for ${info.symbol}`);
            this.setStatus({ symbol: info });
            const ratio = Math.max(1, Math.round(resolutionSeconds(resolution) / resolutionSeconds(base)));
            const now = Math.floor(Date.now() / 1000) + resolutionSeconds(base);
            const { bars, noMore } = await this.datafeed.loadBars(info.symbol, base, now, this.pageSize * ratio);
            if (gen !== this.generation) return;
            this.baseBars = bars;
            if (this.drivesChart) this.chart.configure({ interval: resolutionSeconds(resolution) });
            if (info.precision !== undefined) this.series.configure({ precision: info.precision });
            this.series.setPoints(this.build(base, resolution, noMore));
            if (this.drivesChart) this.chart.timeAxis.showLatest();
            this.setStatus({ loading: false, noMore });
            if (this.datafeed.watchBars) {
                this.unsub = this.datafeed.watchBars(info.symbol, base, (bar) => {
                    if (gen !== this.generation) return;
                    this.onLiveBar(bar, base, resolution);
                });
            }
        } catch (e) {
            if (gen !== this.generation) return;
            this.setStatus({ loading: false, error: e instanceof Error ? e.message : String(e) });
        }
    }

    /** Loads the page of bars before the oldest one shown. */
    async loadMore(): Promise<void> {
        const s = this.status;
        if (this.frozen || this.loadingMore || s.loading || s.noMore || !s.symbol || !this.baseBars.length) return;
        const gen = this.generation;
        const base = baseResolutionFor(s.resolution, s.symbol.resolutions)!;
        const ratio = Math.max(1, Math.round(resolutionSeconds(s.resolution) / resolutionSeconds(base)));
        this.loadingMore = true;
        try {
            const first = this.baseBars[0].time;
            const { bars, noMore } = await this.datafeed.loadBars(s.symbol.symbol, base, first, this.pageSize * ratio);
            if (gen !== this.generation) return;
            const older = bars.filter((b) => b.time < first);
            this.baseBars = [...older, ...this.baseBars];
            if (older.length) {
                this.series.setPoints(this.build(base, s.resolution, noMore || older.length === 0));
            }
            this.setStatus({ noMore: noMore || older.length === 0 });
        } catch (e) {
            if (gen === this.generation) this.setStatus({ error: e instanceof Error ? e.message : String(e) });
        } finally {
            this.loadingMore = false;
        }
    }

    destroy(): void {
        this.generation++;
        this.unsub?.();
        this.offHistory();
        this.listeners.clear();
    }

    private onLiveBar(bar: Bar, base: Resolution, resolution: Resolution): void {
        const last = this.baseBars[this.baseBars.length - 1];
        if (last && bar.time < last.time) return;
        if (last && bar.time === last.time) this.baseBars[this.baseBars.length - 1] = bar;
        else this.baseBars.push(bar);
        if (this.frozen) return;
        if (base === resolution) {
            this.series.pushPoint(bar);
            return;
        }
        // Rebuild only the bucket the live bar belongs to.
        const start = bucketStart(bar.time, resolution);
        let i = this.baseBars.length - 1;
        while (i > 0 && this.baseBars[i - 1].time >= start) i--;
        const merged = aggregateBars(this.baseBars.slice(i), resolution);
        const out = merged[merged.length - 1];
        if (out) this.series.pushPoint(out);
    }

    private setStatus(patch: Partial<DataStatus>): void {
        this.status = { ...this.status, ...patch };
        this.listeners.forEach((l) => l(this.status));
    }
}
