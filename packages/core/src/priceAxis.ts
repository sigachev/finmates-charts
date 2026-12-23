import type { PriceAxisMode } from './types';

/**
 * Vertical axis of one pane (or of an overlay scale inside a pane). Works in "transformed" space:
 * the price itself, log10 of it, or the % change from a base price.
 */
export class PriceAxis {
    mode: PriceAxisMode = 'normal';
    autoFit = true;
    /** Your own text for values on this axis and its labels (e.g. "$1.2K"). Not used on percent and indexed scales. */
    formatter?: (value: number) => string;
    /** Fractions of the height kept empty at the top and bottom. */
    marginTop = 0.08;
    marginBottom = 0.08;
    top = 0;
    height = 0;
    /** Reference price for percent mode (first visible close). */
    base = 1;
    invert = false;

    private min = 0;
    private max = 1;

    transform(price: number): number {
        switch (this.mode) {
            case 'log': return Math.log10(Math.max(price, 1e-12));
            case 'percent': return this.base ? (price / this.base - 1) * 100 : 0;
            case 'indexed': return this.base ? (price / this.base) * 100 : 0;
            default: return price;
        }
    }

    untransform(v: number): number {
        switch (this.mode) {
            case 'log': return Math.pow(10, v);
            case 'percent': return this.base * (1 + v / 100);
            case 'indexed': return (this.base * v) / 100;
            default: return v;
        }
    }

    private get innerTop(): number {
        return this.top + this.height * this.marginTop;
    }

    private get innerHeight(): number {
        return Math.max(1, this.height * (1 - this.marginTop - this.marginBottom));
    }

    priceToY(price: number): number {
        const t = this.transform(price);
        const span = this.max - this.min || 1;
        const f = (this.max - t) / span;
        return this.invert ? this.innerTop + this.innerHeight * (1 - f) : this.innerTop + this.innerHeight * f;
    }

    yToPrice(y: number): number {
        const span = this.max - this.min || 1;
        let f = (y - this.innerTop) / this.innerHeight;
        if (this.invert) f = 1 - f;
        return this.untransform(this.max - f * span);
    }

    /** Fits the scale to a price range (only when auto-scale is on, unless forced). */
    fit(minPrice: number, maxPrice: number, force = false): void {
        if (!this.autoFit && !force) return;
        if (!isFinite(minPrice) || !isFinite(maxPrice)) return;
        let lo = this.transform(minPrice);
        let hi = this.transform(maxPrice);
        if (hi - lo < 1e-12) {
            const pad = Math.abs(hi) * 0.01 || 1;
            lo -= pad;
            hi += pad;
        }
        this.min = lo;
        this.max = hi;
    }

    /** Stretches the scale around its middle (dragging the price axis). factor > 1 zooms out. */
    scaleBy(factor: number): void {
        this.autoFit = false;
        const mid = (this.min + this.max) / 2;
        const half = ((this.max - this.min) / 2) * factor;
        this.min = mid - half;
        this.max = mid + half;
    }

    /** Moves the scale by dy pixels (dragging the plot vertically when auto-scale is off). */
    shift(dy: number): void {
        const span = this.max - this.min;
        const delta = (dy / this.innerHeight) * span;
        this.min += this.invert ? -delta : delta;
        this.max += this.invert ? -delta : delta;
    }

    range(): { min: number; max: number } {
        return { min: this.min, max: this.max };
    }

    setRange(min: number, max: number): void {
        this.min = min;
        this.max = max;
    }

    /** Tick prices for grid lines and labels, about one every `spacing` px. */
    ticks(spacing = 34): number[] {
        const count = Math.max(2, Math.floor(this.height / spacing));
        const span = this.max - this.min;
        if (span <= 0) return [];
        const step = niceStep(span / count);
        const out: number[] = [];
        const first = Math.ceil(this.min / step) * step;
        for (let v = first; v <= this.max + step * 1e-9; v += step) {
            const price = this.untransform(v);
            if (this.mode === 'log') out.push(roundSignificant(price, 3));
            else out.push(price);
            if (out.length > 200) break;
        }
        return this.mode === 'log' ? Array.from(new Set(out)) : out;
    }

    /** Text for a price on this scale. */
    format(price: number, precision?: number): string {
        if (this.formatter && this.mode !== 'percent' && this.mode !== 'indexed') return this.formatter(price);
        if (this.mode === 'percent') {
            const v = this.transform(price);
            return `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`;
        }
        if (this.mode === 'indexed') return this.transform(price).toFixed(2);
        return formatPrice(price, precision);
    }
}

export function niceStep(raw: number): number {
    if (raw <= 0 || !isFinite(raw)) return 1;
    const exp = Math.floor(Math.log10(raw));
    const f = raw / Math.pow(10, exp);
    const nice = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10;
    return nice * Math.pow(10, exp);
}

function roundSignificant(v: number, digits: number): number {
    if (v === 0) return 0;
    const p = Math.pow(10, digits - Math.ceil(Math.log10(Math.abs(v))));
    return Math.round(v * p) / p;
}

/** Decimals that suit a price: 2 for prices above 1, more for small prices. */
export function autoPrecision(price: number): number {
    const a = Math.abs(price);
    if (a >= 1000) return 2;
    if (a >= 1) return 2;
    if (a === 0) return 2;
    return Math.min(10, Math.max(2, -Math.floor(Math.log10(a)) + 3));
}

export function formatPrice(price: number, precision?: number): string {
    if (!isFinite(price)) return '';
    const p = precision ?? autoPrecision(price);
    return price.toLocaleString('en-US', { minimumFractionDigits: p, maximumFractionDigits: p });
}

export function formatVolume(v: number): string {
    const a = Math.abs(v);
    if (a >= 1e9) return `${(v / 1e9).toFixed(2)}B`;
    if (a >= 1e6) return `${(v / 1e6).toFixed(2)}M`;
    if (a >= 1e3) return `${(v / 1e3).toFixed(2)}K`;
    return v.toFixed(a < 10 ? 2 : 0);
}
