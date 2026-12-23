import type { Chart, ChartPointer } from './chart';
import type { BarMark } from './datafeed';
import type { Pane, PaneLayer, PaneView } from './pane';

const KIND: Record<BarMark['kind'], { letter: string; color: string; below: boolean }> = {
    buy: { letter: 'B', color: '#089981', below: true },
    sell: { letter: 'S', color: '#f23645', below: false },
    news: { letter: 'N', color: '#787b86', below: false },
    alert: { letter: '!', color: '#ff9800', below: false },
    info: { letter: 'i', color: '#2962ff', below: false },
};

/** Marks from the datafeed (`loadMarks`): trades, news, alerts. Hover shows the text. */
export class MarksLayer {
    private marks: BarMark[] = [];
    private hovered: BarMark | null = null;
    private readonly prim: PaneLayer;
    private detach: () => void;
    private maxTime: number | null = null;
    /** Where each mark was drawn last frame (hit tests and the hover text use it). */
    private placed = new Map<BarMark, { x: number; y: number; r: number }>();

    constructor(private readonly chart: Chart, private readonly pane: Pane = chart.mainPane) {
        this.prim = { draw: (v) => this.draw(v), drawOverlay: (v) => this.tip(v) };
        pane.addLayer(this.prim);
        this.detach = chart.addInteractionHandler({
            pointerMove: (p) => this.move(p),
            cursor: () => (this.hovered ? 'pointer' : undefined),
        });
    }

    setMarks(marks: BarMark[]): void {
        this.marks = [...marks].sort((a, b) => a.time - b.time);
        this.hovered = null;
        this.chart.invalidate();
    }

    /** Hides marks after a time (bar replay must not show what happens next). null shows all. */
    setMaxTime(time: number | null): void {
        if (time === this.maxTime) return;
        this.maxTime = time;
        this.hovered = null;
        this.chart.invalidate();
    }

    destroy(): void {
        this.pane.removeLayer(this.prim);
        this.detach();
    }

    /** Positions of the marks on visible bars; marks on the same bar and side stack up. */
    private layout(v: PaneView): void {
        this.placed.clear();
        const ts = this.chart.timeAxis;
        if (!ts.count) return;
        const ps = this.pane.priceAxis;
        const r = Math.max(6, Math.min(9, ts.pxPerBar * 0.45));
        const main = this.chart.getMainSeries();
        const stack = new Map<string, number>();
        for (const m of this.marks) {
            if (this.maxTime !== null && m.time > this.maxTime) break;
            const index = ts.indexOfTime(m.time);
            if (index < v.from - 1 || index > v.to + 1) continue;
            const x = ts.indexToX(index);
            if (m.price !== undefined) {
                this.placed.set(m, { x, y: ps.priceToY(m.price), r });
                continue;
            }
            const bar = main?.at(index);
            if (!bar) continue;
            const k = { ...(KIND[m.kind] ?? KIND.info) };
            if (m.below !== undefined) k.below = m.below;
            const key = `${index}:${k.below}`;
            const n = stack.get(key) ?? 0;
            stack.set(key, n + 1);
            const off = (r * 2 + 2) * n;
            const hi = 'high' in bar ? bar.high : bar.value;
            const lo = 'low' in bar ? bar.low : bar.value;
            this.placed.set(m, { x, y: k.below ? ps.priceToY(lo) + r + 6 + off : ps.priceToY(hi) - r - 6 - off, r });
        }
    }

    private draw(v: PaneView): void {
        this.layout(v);
        const { ctx } = v;
        ctx.font = `600 ${v.theme.fontSize}px ${v.theme.fontFamily}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        // Captions that would run into the one before them (same side) are left out; hovering still shows them.
        const captionEnd = { above: -Infinity, below: -Infinity };
        for (const [m, at] of this.placed) {
            const k = KIND[m.kind] ?? KIND.info;
            const below = m.below ?? k.below;
            ctx.fillStyle = m.color ?? k.color;
            ctx.beginPath();
            if (m.shape === 'up' || m.shape === 'down') {
                const d = m.shape === 'up' ? -1 : 1;
                const w = at.r * 0.95;
                ctx.moveTo(at.x, at.y + d * at.r);
                ctx.lineTo(at.x - w, at.y - d * at.r * 0.7);
                ctx.lineTo(at.x + w, at.y - d * at.r * 0.7);
                ctx.closePath();
                ctx.fill();
            } else {
                ctx.arc(at.x, at.y, at.r, 0, Math.PI * 2);
                ctx.fill();
                ctx.fillStyle = '#ffffff';
                ctx.fillText((m.label ?? k.letter).slice(0, 2), at.x, at.y + 0.5);
            }
            if (m.caption) {
                ctx.fillStyle = m.color ?? k.color;
                const half = ctx.measureText(m.caption).width / 2;
                const cx = Math.max(half + 2, Math.min(v.width - half - 2, at.x));
                const side = below ? 'below' : 'above';
                if (cx - half < captionEnd[side] + 6) continue;
                captionEnd[side] = cx + half;
                ctx.fillText(m.caption, cx, at.y + (below ? 1 : -1) * (at.r + v.theme.fontSize * 0.75 + 1));
            }
        }
    }

    private tip(v: PaneView): void {
        const m = this.hovered;
        const at = m && this.placed.get(m);
        if (!m || !at || !(m.text ?? m.caption ?? m.label)) return;
        const text = m.text ?? m.caption ?? m.label ?? '';
        const ctx = v.ctx;
        ctx.font = `${v.theme.fontSize + 1}px ${v.theme.fontFamily}`;
        const w = Math.min(320, ctx.measureText(text).width + 16);
        const h = v.theme.fontSize + 12;
        const left = Math.max(4, Math.min(v.width - w - 4, at.x - w / 2));
        const top = at.y - at.r - h - 6 < v.top ? at.y + at.r + 6 : at.y - at.r - h - 6;
        ctx.fillStyle = v.theme.labelBackground;
        ctx.beginPath();
        ctx.roundRect(left, top, w, h, 4);
        ctx.fill();
        ctx.fillStyle = v.theme.labelText;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(text, left + 8, top + h / 2, w - 16);
    }

    private move(p: ChartPointer): void {
        let found: BarMark | null = null;
        if (p.pane === this.pane) {
            for (const [m, at] of this.placed) if (Math.hypot(at.x - p.x, at.y - p.y) <= at.r + 3) found = m;
        }
        if (found !== this.hovered) {
            this.hovered = found;
            this.chart.invalidateOverlay();
        }
    }
}
