import type { Chart, ChartPointer } from './chart';
import type { Mark } from './datafeed';
import type { Pane, PanePrimitive, PaneView } from './pane';

const KIND: Record<Mark['kind'], { letter: string; color: string; below: boolean }> = {
    buy: { letter: 'B', color: '#089981', below: true },
    sell: { letter: 'S', color: '#f23645', below: false },
    news: { letter: 'N', color: '#787b86', below: false },
    alert: { letter: '!', color: '#ff9800', below: false },
    info: { letter: 'i', color: '#2962ff', below: false },
};

/** Marks from the datafeed (`getMarks`): trades, news, alerts. Hover shows the text. */
export class MarksLayer {
    private marks: Mark[] = [];
    private hovered: Mark | null = null;
    private readonly prim: PanePrimitive;
    private detach: () => void;

    constructor(private readonly chart: Chart, private readonly pane: Pane = chart.mainPane) {
        this.prim = { draw: (v) => this.draw(v), drawOverlay: (v) => this.tip(v) };
        pane.attachPrimitive(this.prim);
        this.detach = chart.addInteractionHandler({
            pointerMove: (p) => this.move(p),
            cursor: () => (this.hovered ? 'pointer' : undefined),
        });
    }

    setMarks(marks: Mark[]): void {
        this.marks = marks;
        this.hovered = null;
        this.chart.invalidate();
    }

    destroy(): void {
        this.pane.detachPrimitive(this.prim);
        this.detach();
    }

    private place(m: Mark): { x: number; y: number; r: number } | null {
        const ts = this.chart.timeScale;
        if (!ts.count) return null;
        const index = ts.timeToIndex(m.time);
        const ps = this.pane.priceScale;
        const r = Math.max(6, Math.min(9, ts.barSpacing * 0.45));
        const k = KIND[m.kind] ?? KIND.info;
        if (m.price !== undefined) return { x: ts.indexToX(index), y: ps.priceToY(m.price), r };
        const bar = this.chart.getMainSeries()?.at(index);
        if (!bar) return null;
        const hi = 'high' in bar ? bar.high : bar.value;
        const lo = 'low' in bar ? bar.low : bar.value;
        // Stack marks on the same bar so they don't cover each other.
        const same = this.marks.filter((x) => x.price === undefined && ts.timeToIndex(x.time) === index && (KIND[x.kind] ?? KIND.info).below === k.below);
        const n = same.indexOf(m);
        const off = (r * 2 + 2) * Math.max(0, n);
        return { x: ts.indexToX(index), y: k.below ? ps.priceToY(lo) + r + 6 + off : ps.priceToY(hi) - r - 6 - off, r };
    }

    private draw(v: PaneView): void {
        const { ctx } = v;
        ctx.font = `600 ${v.theme.fontSize}px ${v.theme.fontFamily}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        for (const m of this.marks) {
            const at = this.place(m);
            if (!at || at.x < -20 || at.x > v.width + 20) continue;
            const k = KIND[m.kind] ?? KIND.info;
            ctx.fillStyle = m.color ?? k.color;
            ctx.beginPath();
            ctx.arc(at.x, at.y, at.r, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#ffffff';
            ctx.fillText((m.label ?? k.letter).slice(0, 2), at.x, at.y + 0.5);
        }
    }

    private tip(v: PaneView): void {
        const m = this.hovered;
        const at = m && this.place(m);
        if (!m || !at || !(m.text ?? m.label)) return;
        const text = m.text ?? m.label ?? '';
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
        let found: Mark | null = null;
        if (p.pane === this.pane) {
            for (const m of this.marks) {
                const at = this.place(m);
                if (at && Math.hypot(at.x - p.x, at.y - p.y) <= at.r + 3) found = m;
            }
        }
        if (found !== this.hovered) {
            this.hovered = found;
            this.chart.invalidateOverlay();
        }
    }
}
