import { withAlpha, type Bar, type Chart, type Pane, type PanePrimitive, type PaneView } from '@finmates/charts-core';

/** One price bucket: liquidity at a tick range, or volume traded at a price. */
export interface ProfileBucket {
    price: number;
    /** Height of the bucket in price; defaults to the gap to the next bucket. */
    size?: number;
    value: number;
    /** Optional split, e.g. buy/sell volume or token0/token1 liquidity. */
    valueB?: number;
}

export interface PriceProfileOptions {
    /** Share of the pane width the longest bar takes. */
    widthRatio: number;
    side: 'right' | 'left';
    color: string;
    colorB: string;
    /** Bucket containing the last price is highlighted. */
    highlightCurrent: boolean;
    /** Draw the value area (70% of the total around the largest bucket), like a volume profile. */
    valueArea: boolean;
    opacity: number;
}

/**
 * Horizontal histogram along the price axis: pool liquidity by price for DEX pools,
 * or volume by price for any market (stocks too).
 */
export class PriceProfile {
    private readonly prim: PanePrimitive;
    private o: PriceProfileOptions;

    constructor(private readonly chart: Chart, private buckets: ProfileBucket[], options: Partial<PriceProfileOptions> = {}, private readonly pane: Pane = chart.mainPane) {
        this.o = { widthRatio: 0.25, side: 'right', color: '#2688eb', colorB: '#ff9800', highlightCurrent: true, valueArea: false, opacity: 0.35, ...options };
        this.prim = { zOrder: 'bottom', draw: (v) => this.draw(v) };
        pane.attachPrimitive(this.prim);
    }

    setData(buckets: ProfileBucket[]): void {
        this.buckets = buckets;
        this.chart.invalidate();
    }

    update(options: Partial<PriceProfileOptions>): void {
        Object.assign(this.o, options);
        this.chart.invalidate();
    }

    destroy(): void {
        this.pane.detachPrimitive(this.prim);
        this.chart.invalidate();
    }

    private draw(v: PaneView): void {
        const b = [...this.buckets].sort((x, y) => x.price - y.price);
        if (!b.length) return;
        const { ctx, ps, width } = v;
        const max = Math.max(...b.map((x) => x.value + (x.valueB ?? 0)));
        if (max <= 0) return;
        const full = width * this.o.widthRatio;
        const lastPoint = this.chart.getMainSeries()?.lastPoint();
        const last = lastPoint ? ('close' in lastPoint ? lastPoint.close : lastPoint.value) : NaN;
        const area = this.o.valueArea ? valueArea(b) : null;
        b.forEach((x, i) => {
            const size = x.size ?? (b[i + 1] ? b[i + 1].price - x.price : i ? x.price - b[i - 1].price : 0);
            const y0 = ps.priceToY(x.price + size);
            const y1 = ps.priceToY(x.price);
            const h = Math.max(1, Math.abs(y1 - y0) - 1);
            const top = Math.min(y0, y1);
            if (top > v.bottom || top + h < v.top) return;
            const current = this.o.highlightCurrent && last >= x.price && last < x.price + size;
            const inArea = !area || (i >= area.from && i <= area.to);
            const alpha = (current ? 0.85 : this.o.opacity) * (inArea ? 1 : 0.5);
            const wa = (full * x.value) / max;
            const wb = (full * (x.valueB ?? 0)) / max;
            const xa = this.o.side === 'right' ? width - wa : 0;
            ctx.fillStyle = withAlpha(this.o.color, alpha);
            ctx.fillRect(xa, top, wa, h);
            if (wb) {
                ctx.fillStyle = withAlpha(this.o.colorB, alpha);
                ctx.fillRect(this.o.side === 'right' ? xa - wb : wa, top, wb, h);
            }
        });
    }
}

/** Indices of the smallest run of buckets around the biggest that holds 70% of the total. */
export function valueArea(b: readonly ProfileBucket[], share = 0.7): { from: number; to: number; poc: number } {
    const val = (i: number) => b[i].value + (b[i].valueB ?? 0);
    const total = b.reduce((s, _, i) => s + val(i), 0);
    let poc = 0;
    for (let i = 1; i < b.length; i++) if (val(i) > val(poc)) poc = i;
    let from = poc;
    let to = poc;
    let sum = val(poc);
    while (sum < total * share && (from > 0 || to < b.length - 1)) {
        const up = to < b.length - 1 ? val(to + 1) : -1;
        const down = from > 0 ? val(from - 1) : -1;
        if (up >= down) sum += val(++to);
        else sum += val(--from);
    }
    return { from, to, poc };
}

/**
 * Volume by price from bars: each bar's volume spread evenly over its high-low range.
 * Up bars count as buy (value), down bars as sell (valueB).
 */
export function volumeProfile(bars: readonly Bar[], buckets = 40): ProfileBucket[] {
    if (!bars.length) return [];
    let lo = Infinity;
    let hi = -Infinity;
    for (const x of bars) {
        lo = Math.min(lo, x.low);
        hi = Math.max(hi, x.high);
    }
    if (hi <= lo) return [{ price: lo, size: 1, value: bars.reduce((s, x) => s + (x.volume ?? 0), 0) }];
    const size = (hi - lo) / buckets;
    const out: ProfileBucket[] = Array.from({ length: buckets }, (_, i) => ({ price: lo + i * size, size, value: 0, valueB: 0 }));
    for (const x of bars) {
        const vol = x.volume ?? 0;
        if (!vol) continue;
        const a = Math.min(buckets - 1, Math.floor((x.low - lo) / size));
        const z = Math.min(buckets - 1, Math.floor((x.high - lo) / size));
        const per = vol / (z - a + 1);
        for (let i = a; i <= z; i++) {
            if (x.close >= x.open) out[i].value += per;
            else out[i].valueB! += per;
        }
    }
    return out;
}
