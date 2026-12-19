import type { Chart, ChartPointer } from './chart';
import type { Pane, PanePrimitive, PaneView } from './pane';
import { setLineStyle, withAlpha } from './renderers';

export type PriceLineKind = 'alert' | 'order' | 'position' | 'custom';

/**
 * A labelled horizontal line the app controls: a price alert, a working order, an open position.
 * The chart draws it and reports drags and cancels; the app decides what they mean and sends the
 * updated lines back.
 */
export interface PriceLine {
    id: string;
    kind: PriceLineKind;
    price: number;
    /** Left part of the label, e.g. "Alert", "Limit buy", "Long". */
    title: string;
    /** Middle part, e.g. quantity "0.50". */
    quantity?: string;
    /** Right part for positions, e.g. "+$120.40"; colored by `pnl`. */
    text?: string;
    /** Profit or loss for coloring a position's text. */
    pnl?: number;
    color?: string;
    draggable?: boolean;
    cancellable?: boolean;
    /** Paused alert, pending order: drawn faded. */
    muted?: boolean;
}

export interface PriceLineEvents {
    /** While dragging (for a live label). */
    onDrag?: (line: PriceLine, price: number) => void;
    /** Released after a drag: the app should save the new price. */
    onMove?: (line: PriceLine, price: number) => void;
    onCancel?: (line: PriceLine) => void;
    onClick?: (line: PriceLine) => void;
}

const DEFAULT_COLORS: Record<PriceLineKind, string> = { alert: '#ff9800', order: '#2962ff', position: '#089981', custom: '#787b86' };

interface Box {
    line: PriceLine;
    y: number;
    label: { x: number; w: number };
    cancel: { x: number; w: number } | null;
}

export class PriceLines {
    private lines: PriceLine[] = [];
    private boxes: Box[] = [];
    private readonly prim: PanePrimitive;
    private detach: () => void;
    private drag: { line: PriceLine; price: number } | null = null;
    private hover: { id: string; part: 'line' | 'cancel' } | null = null;

    constructor(private readonly chart: Chart, private events: PriceLineEvents = {}, private readonly pane: Pane = chart.mainPane) {
        this.prim = {
            draw: () => undefined,
            drawOverlay: (v) => this.draw(v),
            axisLabels: () =>
                this.lines.map((l) => ({
                    price: this.drag?.line.id === l.id ? this.drag.price : l.price,
                    background: withAlpha(this.colorOf(l), l.muted ? 0.5 : 1),
                })),
        };
        pane.attachPrimitive(this.prim);
        this.detach = chart.addInteractionHandler({
            pointerDown: (p) => this.down(p),
            pointerMove: (p, dragging) => this.move(p, dragging),
            pointerUp: () => this.up(),
            cursor: (p) => {
                if (this.drag) return 'ns-resize';
                const h = this.hit(p);
                if (!h) return undefined;
                if (h.part === 'cancel') return 'pointer';
                return h.box.line.draggable ? 'ns-resize' : 'pointer';
            },
        });
    }

    setLines(lines: PriceLine[]): void {
        this.lines = lines;
        this.chart.invalidate();
    }

    setEvents(events: PriceLineEvents): void {
        this.events = events;
    }

    destroy(): void {
        this.pane.detachPrimitive(this.prim);
        this.detach();
        this.chart.invalidate();
    }

    private colorOf(l: PriceLine): string {
        return l.color ?? DEFAULT_COLORS[l.kind];
    }

    private draw(v: PaneView): void {
        const { ctx, ps, width, dpr, theme } = v;
        this.boxes = [];
        ctx.font = `${theme.fontSize}px ${theme.fontFamily}`;
        ctx.textBaseline = 'middle';
        for (const l of this.lines) {
            const price = this.drag?.line.id === l.id ? this.drag.price : l.price;
            const y = (Math.round(ps.priceToY(price) * dpr) + 0.5) / dpr;
            if (y < v.top - 10 || y > v.bottom + 10) continue;
            const color = this.colorOf(l);
            ctx.globalAlpha = l.muted ? 0.55 : 1;
            ctx.strokeStyle = color;
            setLineStyle(ctx, l.kind === 'position' ? 'solid' : 'dashed', this.hover?.id === l.id ? 2 : 1);
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(width, y);
            ctx.stroke();
            ctx.setLineDash([]);

            // Label: [title | quantity | text] [×], placed near the right edge like a ticket.
            const parts = [l.title, l.quantity, l.text].filter((x): x is string => !!x);
            const widths = parts.map((p) => ctx.measureText(p).width + 14);
            const h = theme.fontSize + 9;
            const cancelW = l.cancellable ? h : 0;
            const total = widths.reduce((a, b) => a + b, 0) + cancelW;
            let x = Math.max(4, width - total - 64);
            const startX = x;
            parts.forEach((p, k) => {
                const w = widths[k];
                const isText = p === l.text && l.text !== undefined && k === parts.length - 1 && l.kind === 'position';
                const bg = k === 0 ? color : theme.background;
                ctx.fillStyle = bg;
                ctx.fillRect(x, y - h / 2, w, h);
                ctx.strokeStyle = color;
                ctx.lineWidth = 1;
                ctx.strokeRect(x + 0.5, y - h / 2 + 0.5, w - 1, h - 1);
                ctx.fillStyle = k === 0 ? '#ffffff' : isText && l.pnl !== undefined ? (l.pnl >= 0 ? theme.up : theme.down) : theme.text;
                ctx.textAlign = 'center';
                ctx.fillText(p, x + w / 2, y + 0.5);
                x += w;
            });
            let cancel: Box['cancel'] = null;
            if (l.cancellable) {
                ctx.fillStyle = this.hover?.id === l.id && this.hover.part === 'cancel' ? color : theme.background;
                ctx.fillRect(x, y - h / 2, cancelW, h);
                ctx.strokeStyle = color;
                ctx.strokeRect(x + 0.5, y - h / 2 + 0.5, cancelW - 1, h - 1);
                ctx.strokeStyle = this.hover?.id === l.id && this.hover.part === 'cancel' ? '#ffffff' : color;
                ctx.lineWidth = 1.5;
                const c = x + cancelW / 2;
                ctx.beginPath();
                ctx.moveTo(c - 3.5, y - 3.5);
                ctx.lineTo(c + 3.5, y + 3.5);
                ctx.moveTo(c + 3.5, y - 3.5);
                ctx.lineTo(c - 3.5, y + 3.5);
                ctx.stroke();
                cancel = { x, w: cancelW };
            }
            ctx.globalAlpha = 1;
            this.boxes.push({ line: l, y, label: { x: startX, w: x - startX }, cancel });
        }
    }

    private hit(p: ChartPointer): { box: Box; part: 'line' | 'cancel' } | null {
        if (p.pane !== this.pane) return null;
        for (let k = this.boxes.length - 1; k >= 0; k--) {
            const b = this.boxes[k];
            const h = this.chart.options.theme.fontSize + 9;
            if (b.cancel && Math.abs(p.y - b.y) <= h / 2 && p.x >= b.cancel.x && p.x <= b.cancel.x + b.cancel.w) return { box: b, part: 'cancel' };
            const onLabel = Math.abs(p.y - b.y) <= h / 2 && p.x >= b.label.x && p.x <= b.label.x + b.label.w;
            if (onLabel || (b.line.draggable && Math.abs(p.y - b.y) <= 4)) return { box: b, part: 'line' };
        }
        return null;
    }

    private down(p: ChartPointer): boolean {
        if (p.button !== 0) return false;
        const h = this.hit(p);
        if (!h) return false;
        if (h.part === 'cancel') {
            this.events.onCancel?.(h.box.line);
            return true;
        }
        if (h.box.line.draggable) this.drag = { line: h.box.line, price: h.box.line.price };
        else this.events.onClick?.(h.box.line);
        return true;
    }

    private move(p: ChartPointer, dragging: boolean): void {
        if (this.drag && dragging) {
            this.drag.price = p.price;
            this.events.onDrag?.(this.drag.line, p.price);
            this.chart.invalidate();
            return;
        }
        const h = this.hit(p);
        const next = h ? { id: h.box.line.id, part: h.part } : null;
        if (next?.id !== this.hover?.id || next?.part !== this.hover?.part) {
            this.hover = next;
            this.chart.invalidateOverlay();
        }
    }

    private up(): void {
        const d = this.drag;
        this.drag = null;
        if (d && d.price !== d.line.price) this.events.onMove?.(d.line, d.price);
        this.chart.invalidate();
    }
}
