import type { Chart, ChartPointer } from './chart';
import type { Pane, PaneLayer, PaneView } from './pane';
import { setLineStyle, withAlpha } from './renderers';
import type { Time } from './types';
import { sidestep, type Box } from './labelLayout';

/**
 * A trade idea drawn on the chart: an entry price with an optional target and stop.
 * The app owns the list (the user's own signals, signals from people they follow, a draft being placed).
 */
export interface TradeSignal {
    id: string;
    side: 'long' | 'short';
    entry: number;
    target?: number;
    stop?: number;
    /** Shown on the entry line, e.g. "Your signal" or "@alice". */
    label?: string;
    /** When it was opened: the lines start at that bar. Omitted = across the whole chart. */
    time?: Time;
    /** The three lines can be dragged. */
    editable?: boolean;
    /** The entry can't be dragged (it is the price at the moment the signal is published); target and stop still can. */
    lockEntry?: boolean;
    /** Shows a × on the entry line. */
    cancellable?: boolean;
    /** Closed or someone else's: drawn faded. */
    muted?: boolean;
}

export type SignalLevel = 'entry' | 'target' | 'stop';

export interface SignalEvents {
    /** While a line is dragged. */
    onDrag?: (signal: TradeSignal, next: TradeSignal) => void;
    /** A line was dragged to a new price and released. */
    onChange?: (signal: TradeSignal, next: TradeSignal) => void;
    onCancel?: (signal: TradeSignal) => void;
    onClick?: (signal: TradeSignal) => void;
}

/** Reward divided by risk; null when either side is missing or zero. */
export function riskReward(s: Pick<TradeSignal, 'entry' | 'target' | 'stop'>): number | null {
    if (s.target === undefined || s.stop === undefined) return null;
    const risk = Math.abs(s.entry - s.stop);
    return risk > 0 ? Math.abs(s.target - s.entry) / risk : null;
}

/** Rounds a price to a readable number of decimals for its size: 2 from 1,000 up, 4 from 1 up, else 6 significant digits. */
export function tidyPrice(v: number): number {
    if (!isFinite(v) || v === 0) return v;
    const a = Math.abs(v);
    return a >= 1000 ? Math.round(v * 100) / 100 : a >= 1 ? Math.round(v * 1e4) / 1e4 : Number(v.toPrecision(6));
}

/** A starting signal around a price: target 2% away, stop 1% away, on the right sides for long or short. */
export function draftSignal(price: number, side: 'long' | 'short' = 'long', targetPct = 2, stopPct = 1): TradeSignal {
    const dir = side === 'long' ? 1 : -1;
    return { id: 'draft', side, entry: tidyPrice(price), target: tidyPrice(price * (1 + (dir * targetPct) / 100)), stop: tidyPrice(price * (1 - (dir * stopPct) / 100)), editable: true };
}

/**
 * Keeps target and stop on the correct sides of the entry after one level moved
 * (a long's target stays above its entry and its stop below; the reverse for a short).
 */
export function withLevel(s: TradeSignal, level: SignalLevel, price: number): TradeSignal {
    const next = { ...s, [level]: price };
    const dir = s.side === 'long' ? 1 : -1;
    const gap = Math.abs(next.entry) * 1e-4 || 1e-8;
    if (next.target !== undefined && (next.target - next.entry) * dir < gap) {
        if (level === 'target') next.target = next.entry + dir * gap;
        else next.target = next.entry + dir * Math.max(gap, Math.abs((s.target ?? s.entry) - s.entry));
    }
    if (next.stop !== undefined && (next.entry - next.stop) * dir < gap) {
        if (level === 'stop') next.stop = next.entry - dir * gap;
        else next.stop = next.entry - dir * Math.max(gap, Math.abs(s.entry - (s.stop ?? s.entry)));
    }
    return next;
}

/** Turns a long into a short (or back), mirroring target and stop around the entry. */
export function flipSignal(s: TradeSignal): TradeSignal {
    return {
        ...s,
        side: s.side === 'long' ? 'short' : 'long',
        target: s.target === undefined ? undefined : 2 * s.entry - s.target,
        stop: s.stop === undefined ? undefined : 2 * s.entry - s.stop,
    };
}

interface Hit {
    signal: TradeSignal;
    level: SignalLevel | 'cancel';
}

interface Row {
    signal: TradeSignal;
    level: SignalLevel;
    y: number;
    x0: number;
    label: { x: number; w: number };
    cancel: { x: number; w: number } | null;
}

/** Draws trade signals as entry, target and stop lines with profit and loss zones, and reports drags. */
export class SignalLevels {
    private signals: TradeSignal[] = [];
    private rows: Row[] = [];
    private readonly layer: PaneLayer;
    private detach: () => void;
    private drag: { signal: TradeSignal; level: SignalLevel; next: TradeSignal } | null = null;
    private hover: { id: string; level: SignalLevel | 'cancel' } | null = null;

    constructor(private readonly chart: Chart, private events: SignalEvents = {}, private readonly pane: Pane = chart.mainPane) {
        this.layer = {
            depth: 'under',
            draw: (v) => this.zones(v),
            drawOverlay: (v) => this.lines(v),
            axisLabels: (v) => this.axis(v),
        };
        pane.addLayer(this.layer);
        this.detach = chart.addInteractionHandler({
            pointerDown: (p) => this.down(p),
            pointerMove: (p, dragging) => this.move(p, dragging),
            pointerUp: () => this.up(),
            cursor: (p) => {
                if (this.drag) return 'ns-resize';
                const h = this.hit(p);
                if (!h) return undefined;
                if (h.level === 'entry' && h.signal.lockEntry) return 'default';
                return h.level !== 'cancel' && h.signal.editable ? 'ns-resize' : 'pointer';
            },
        });
    }

    setSignals(signals: TradeSignal[]): void {
        this.signals = signals;
        this.chart.invalidate();
    }

    setEvents(events: SignalEvents): void {
        this.events = events;
    }

    destroy(): void {
        this.pane.removeLayer(this.layer);
        this.detach();
        this.chart.invalidate();
    }

    private current(s: TradeSignal): TradeSignal {
        return this.drag?.signal.id === s.id ? this.drag.next : s;
    }

    private colors(v: PaneView): Record<SignalLevel, string> & { long: string; short: string } {
        return { entry: v.theme.accent, target: v.theme.up, stop: v.theme.down, long: v.theme.up, short: v.theme.down };
    }

    private startX(s: TradeSignal): number {
        return s.time === undefined ? 0 : Math.max(0, this.chart.timeToX(s.time));
    }

    /** Shaded profit and loss areas, under the candles. */
    private zones(v: PaneView): void {
        const { ctx, ps, width } = v;
        const c = this.colors(v);
        for (const raw of this.signals) {
            const s = this.current(raw);
            const x0 = this.startX(s);
            if (x0 >= width) continue;
            const yE = ps.priceToY(s.entry);
            const a = s.muted ? 0.04 : 0.09;
            if (s.target !== undefined) {
                const y = ps.priceToY(s.target);
                ctx.fillStyle = withAlpha(c.target, a);
                ctx.fillRect(x0, Math.min(y, yE), width - x0, Math.abs(y - yE));
            }
            if (s.stop !== undefined) {
                const y = ps.priceToY(s.stop);
                ctx.fillStyle = withAlpha(c.stop, a);
                ctx.fillRect(x0, Math.min(y, yE), width - x0, Math.abs(y - yE));
            }
        }
    }

    private lines(v: PaneView): void {
        const { ctx, ps, width, dpr, theme } = v;
        const c = this.colors(v);
        this.rows = [];
        ctx.font = `${theme.fontSize}px ${theme.fontFamily}`;
        ctx.textBaseline = 'middle';
        const h = theme.fontSize + 9;
        const pctFrom = (entry: number, p: number) => {
            const x = entry ? ((p - entry) / Math.abs(entry)) * 100 : 0;
            return `${x >= 0 ? '+' : ''}${x.toFixed(2)}%`;
        };
        const placed: Box[] = [];
        for (const raw of this.signals) {
            const s = this.current(raw);
            const x0 = this.startX(s);
            if (x0 >= width) continue;
            ctx.globalAlpha = s.muted ? 0.55 : 1;
            const rr = riskReward(s);
            const levels: { level: SignalLevel; price: number; parts: string[] }[] = [
                {
                    level: 'entry',
                    price: s.entry,
                    parts: [`${s.side === 'long' ? 'Long' : 'Short'}${s.label ? ` · ${s.label}` : ''}`, ps.format(s.entry), ...(rr !== null ? [`R:R ${rr.toFixed(2)}`] : [])],
                },
            ];
            if (s.target !== undefined) levels.push({ level: 'target', price: s.target, parts: ['Target', pctFrom(s.entry, s.target)] });
            if (s.stop !== undefined) levels.push({ level: 'stop', price: s.stop, parts: ['Stop', pctFrom(s.entry, s.stop)] });
            for (const l of levels) {
                const y = (Math.round(ps.priceToY(l.price) * dpr) + 0.5) / dpr;
                if (y < v.top - 10 || y > v.bottom + 10) continue;
                const color = l.level === 'entry' ? c[s.side] : c[l.level];
                const hot = this.hover?.id === s.id && this.hover.level === l.level;
                ctx.strokeStyle = color;
                setLineStyle(ctx, l.level === 'entry' ? 'solid' : 'dashed', hot || this.drag?.level === l.level && this.drag.signal.id === s.id ? 2 : 1);
                ctx.beginPath();
                ctx.moveTo(x0, y);
                ctx.lineTo(width, y);
                ctx.stroke();
                ctx.setLineDash([]);
                const widths = l.parts.map((p) => ctx.measureText(p).width + 14);
                const canCancel = l.level === 'entry' && !!s.cancellable;
                const total = widths.reduce((a, b) => a + b, 0) + (canCancel ? h : 0);
                // Labels sit left of where alert and order labels go, so the two don't cover each other.
                let x = Math.max(x0 + 4, Math.min(width - total - 8, Math.max(x0 + 4, width * 0.45)));
                // Levels a few pixels apart: each label stays on its own line and steps aside, left first.
                x = sidestep(placed, x, y, total, h, width);
                placed.push({ x, y, w: total });
                const startX = x;
                l.parts.forEach((text, k) => {
                    const w = widths[k];
                    ctx.fillStyle = k === 0 ? color : theme.background;
                    ctx.fillRect(x, y - h / 2, w, h);
                    ctx.strokeStyle = color;
                    ctx.lineWidth = 1;
                    ctx.strokeRect(x + 0.5, y - h / 2 + 0.5, w - 1, h - 1);
                    ctx.fillStyle = k === 0 ? '#ffffff' : theme.text;
                    ctx.textAlign = 'center';
                    ctx.fillText(text, x + w / 2, y + 0.5);
                    x += w;
                });
                let cancel: Row['cancel'] = null;
                if (canCancel) {
                    const on = this.hover?.id === s.id && this.hover.level === 'cancel';
                    ctx.fillStyle = on ? color : theme.background;
                    ctx.fillRect(x, y - h / 2, h, h);
                    ctx.strokeStyle = color;
                    ctx.strokeRect(x + 0.5, y - h / 2 + 0.5, h - 1, h - 1);
                    ctx.strokeStyle = on ? '#ffffff' : color;
                    ctx.lineWidth = 1.5;
                    const m = x + h / 2;
                    ctx.beginPath();
                    ctx.moveTo(m - 3.5, y - 3.5);
                    ctx.lineTo(m + 3.5, y + 3.5);
                    ctx.moveTo(m + 3.5, y - 3.5);
                    ctx.lineTo(m - 3.5, y + 3.5);
                    ctx.stroke();
                    cancel = { x, w: h };
                    x += h;
                }
                this.rows.push({ signal: raw, level: l.level, y, x0, label: { x: startX, w: x - startX }, cancel });
            }
            ctx.globalAlpha = 1;
        }
    }

    private axis(v: PaneView): { price: number; background: string }[] {
        const c = this.colors(v);
        const out: { price: number; background: string }[] = [];
        for (const raw of this.signals) {
            const s = this.current(raw);
            const a = s.muted ? 0.5 : 1;
            out.push({ price: s.entry, background: withAlpha(c[s.side], a) });
            if (s.target !== undefined) out.push({ price: s.target, background: withAlpha(c.target, a) });
            if (s.stop !== undefined) out.push({ price: s.stop, background: withAlpha(c.stop, a) });
        }
        return out;
    }

    private hit(p: ChartPointer): Hit | null {
        if (p.pane !== this.pane) return null;
        const h = this.chart.options.theme.fontSize + 9;
        for (let k = this.rows.length - 1; k >= 0; k--) {
            const r = this.rows[k];
            const near = Math.abs(p.y - r.y);
            if (r.cancel && near <= h / 2 && p.x >= r.cancel.x && p.x <= r.cancel.x + r.cancel.w) return { signal: r.signal, level: 'cancel' };
            const onLabel = near <= h / 2 && p.x >= r.label.x && p.x <= r.label.x + r.label.w;
            if (onLabel || (r.signal.editable && near <= 4 && p.x >= r.x0)) return { signal: r.signal, level: r.level };
        }
        return null;
    }

    private down(p: ChartPointer): boolean {
        if (p.button !== 0) return false;
        const h = this.hit(p);
        if (!h) return false;
        if (h.level === 'cancel') this.events.onCancel?.(h.signal);
        else if (h.signal.editable && !(h.signal.lockEntry && h.level === 'entry')) this.drag = { signal: h.signal, level: h.level, next: h.signal };
        else if (h.signal.editable) return true;
        else this.events.onClick?.(h.signal);
        return true;
    }

    private move(p: ChartPointer, dragging: boolean): void {
        if (this.drag && dragging) {
            this.drag.next = withLevel(this.drag.signal, this.drag.level, p.price);
            this.events.onDrag?.(this.drag.signal, this.drag.next);
            this.chart.invalidate();
            return;
        }
        const h = this.hit(p);
        const next = h ? { id: h.signal.id, level: h.level } : null;
        if (next?.id !== this.hover?.id || next?.level !== this.hover?.level) {
            this.hover = next;
            this.chart.invalidateOverlay();
        }
    }

    private up(): void {
        const d = this.drag;
        this.drag = null;
        if (d && d.next !== d.signal) this.events.onChange?.(d.signal, d.next);
        this.chart.invalidate();
    }
}
