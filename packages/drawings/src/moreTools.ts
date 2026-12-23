import { setLineStyle, withAlpha } from '@finmates/charts-core';
import { distToSegment, polylineDistance } from './geometry';
import { BLUE, FIB_COLORS, label, pct } from './helpers';
import type { DrawContext, Pt, ToolBar, ToolDef, ToolGroup } from './types';

const GREEN = '#089981';
const RED = '#f23645';
const GREY = '#787b86';

/** What a tool looks like for the current points: everything is described once and used to draw and to hit-test. */
interface Shape {
    lines?: { a: Pt; b: Pt; color?: string; dashed?: boolean; width?: number }[];
    /** Open or closed outlines made of many points (curves, price lines). */
    paths?: { pts: Pt[]; color?: string; width?: number; closed?: boolean }[];
    circles?: { c: Pt; r: number; color?: string; half?: 'top' | 'bottom' }[];
    fills?: { pts: Pt[]; color: string }[];
    texts?: { text: string; x: number; y: number; color?: string; align?: 'left' | 'center' | 'right'; boxed?: string; size?: number }[];
    /** Areas that count as a hit anywhere inside. */
    solid?: Pt[][];
}

interface ShapeTool {
    type: string;
    name: string;
    group: ToolGroup;
    points: number;
    style?: ToolDef['style'];
    shape(c: DrawContext): Shape;
    axisPrices?: ToolDef['axisPrices'];
}

const mid = (a: Pt, b: Pt): Pt => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

/** The point where a ray from p in direction d leaves the pane. */
export function rayEnd(p: Pt, d: Pt, c: { width: number; top: number; bottom: number }): Pt {
    let t = Infinity;
    if (d.x > 0) t = Math.min(t, (c.width - p.x) / d.x);
    else if (d.x < 0) t = Math.min(t, -p.x / d.x);
    if (d.y > 0) t = Math.min(t, (c.bottom - p.y) / d.y);
    else if (d.y < 0) t = Math.min(t, (c.top - p.y) / d.y);
    if (!isFinite(t) || t <= 0) return p;
    return { x: p.x + d.x * t, y: p.y + d.y * t };
}

function insidePolygon(p: Pt, poly: Pt[]): boolean {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const a = poly[i];
        const b = poly[j];
        if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
    }
    return inside;
}

function drawShape(c: DrawContext, s: Shape): void {
    const { ctx } = c;
    const st = c.d.style;
    for (const f of s.fills ?? []) {
        if (f.pts.length < 3) continue;
        ctx.fillStyle = f.color;
        ctx.beginPath();
        f.pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
        ctx.closePath();
        ctx.fill();
    }
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const l of s.lines ?? []) {
        ctx.strokeStyle = l.color ?? st.color;
        setLineStyle(ctx, l.dashed ? 'dashed' : st.lineStyle, l.width ?? st.lineWidth);
        ctx.beginPath();
        ctx.moveTo(l.a.x, l.a.y);
        ctx.lineTo(l.b.x, l.b.y);
        ctx.stroke();
    }
    for (const p of s.paths ?? []) {
        if (p.pts.length < 2) continue;
        ctx.strokeStyle = p.color ?? st.color;
        setLineStyle(ctx, st.lineStyle, p.width ?? st.lineWidth);
        ctx.beginPath();
        p.pts.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
        if (p.closed) ctx.closePath();
        ctx.stroke();
    }
    for (const o of s.circles ?? []) {
        ctx.strokeStyle = o.color ?? st.color;
        setLineStyle(ctx, st.lineStyle, st.lineWidth);
        ctx.beginPath();
        if (o.half) ctx.arc(o.c.x, o.c.y, o.r, o.half === 'top' ? Math.PI : 0, o.half === 'top' ? Math.PI * 2 : Math.PI);
        else ctx.arc(o.c.x, o.c.y, o.r, 0, Math.PI * 2);
        ctx.stroke();
    }
    ctx.setLineDash([]);
    for (const t of s.texts ?? []) {
        if (t.boxed) {
            label(c, t.text, t.x, t.y, t.boxed, '#ffffff', t.align ?? 'center');
            continue;
        }
        ctx.font = `${t.size ?? c.theme.fontSize}px ${c.theme.fontFamily}`;
        ctx.fillStyle = t.color ?? st.color;
        ctx.textAlign = t.align ?? 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(t.text, t.x, t.y);
    }
}

function hitShape(s: Shape, x: number, y: number): number {
    const p = { x, y };
    let m = Infinity;
    for (const l of s.lines ?? []) m = Math.min(m, distToSegment(p, l.a, l.b));
    for (const q of s.paths ?? []) m = Math.min(m, polylineDistance(p, q.closed ? [...q.pts, q.pts[0]] : q.pts));
    for (const o of s.circles ?? []) {
        if (o.half && (o.half === 'top' ? y > o.c.y + 2 : y < o.c.y - 2)) continue;
        m = Math.min(m, Math.abs(dist(p, o.c) - o.r));
    }
    for (const poly of s.solid ?? []) {
        if (poly.length < 3) continue;
        if (insidePolygon(p, poly)) return 0;
        m = Math.min(m, polylineDistance(p, [...poly, poly[0]]));
    }
    return m;
}

const shapeTool = (t: ShapeTool): ToolDef => ({
    type: t.type,
    name: t.name,
    group: t.group,
    points: t.points,
    style: t.style ?? {},
    draw: (c) => drawShape(c, t.shape(c)),
    hit: (c, x, y) => hitShape(t.shape(c), x, y),
    axisPrices: t.axisPrices,
});

const fibColor = (i: number) => FIB_COLORS[i % FIB_COLORS.length];
const deg = (a: Pt, b: Pt) => (Math.atan2(a.y - b.y, b.x - a.x) * 180) / Math.PI;

// ---------- pitchforks ----------

function pitchfork(type: string, name: string, origin: (a: Pt, b: Pt) => Pt): ToolDef {
    return shapeTool({
        type,
        name,
        group: 'Pitchforks',
        points: 3,
        style: { fill: withAlpha(BLUE, 0.08) },
        shape(c) {
            const [a, b, p] = c.pts;
            if (!p) return { lines: [{ a, b, dashed: true }] };
            const o = origin(a, b);
            const m = mid(b, p);
            const d = { x: m.x - o.x, y: m.y - o.y };
            const eb = rayEnd(b, d, c);
            const ep = rayEnd(p, d, c);
            const hb = mid(b, m);
            const hp = mid(p, m);
            return {
                fills: c.d.style.fill ? [{ pts: [b, eb, ep, p], color: c.d.style.fill }] : [],
                lines: [
                    { a, b, dashed: true, color: withAlpha(c.d.style.color, 0.6), width: 1 },
                    { a: b, b: p },
                    { a: o, b: rayEnd(m, d, c) },
                    { a: b, b: eb },
                    { a: p, b: ep },
                    { a: hb, b: rayEnd(hb, d, c), color: withAlpha(c.d.style.color, 0.5), width: 1 },
                    { a: hp, b: rayEnd(hp, d, c), color: withAlpha(c.d.style.color, 0.5), width: 1 },
                ],
            };
        },
    });
}

// ---------- patterns ----------

interface WaveOptions {
    labels: string[];
    /** Triangles to shade, as point indices. */
    fills?: number[][];
    /** Dashed helper lines with the ratio of two legs: [from, to, legA, legB] shows |legB| / |legA|. */
    ratios?: [number, number, [number, number], [number, number]][];
    /** Dashed line through two points, drawn across the pattern (a neckline). */
    neckline?: [number, number];
}

function wave(type: string, name: string, o: WaveOptions): ToolDef {
    return shapeTool({
        type,
        name,
        group: 'Patterns',
        points: o.labels.length,
        style: { fill: withAlpha(BLUE, 0.12) },
        shape(c) {
            const pts = c.pts;
            const price = c.d.points;
            const s: Shape = { paths: [{ pts }], texts: [], fills: [], lines: [], solid: [] };
            pts.forEach((p, i) => {
                if (!o.labels[i]) return;
                // Labels go above peaks and below troughs.
                const prev = pts[i - 1] ?? pts[i + 1];
                const up = prev ? p.y <= prev.y : true;
                s.texts!.push({ text: o.labels[i], x: p.x, y: p.y + (up ? -12 : 12), size: c.theme.fontSize + 1 });
            });
            for (const f of o.fills ?? []) {
                if (f.every((i) => pts[i])) {
                    const poly = f.map((i) => pts[i]);
                    if (c.d.style.fill) s.fills!.push({ pts: poly, color: c.d.style.fill });
                    s.solid!.push(poly);
                }
            }
            for (const [from, to, legA, legB] of o.ratios ?? []) {
                if (!pts[from] || !pts[to] || !price[legA[1]] || !price[legB[1]]) continue;
                s.lines!.push({ a: pts[from], b: pts[to], dashed: true, width: 1, color: withAlpha(c.d.style.color, 0.7) });
                const base = Math.abs(price[legA[1]].price - price[legA[0]].price);
                const leg = Math.abs(price[legB[1]].price - price[legB[0]].price);
                const m = mid(pts[from], pts[to]);
                if (base > 0) s.texts!.push({ text: (leg / base).toFixed(3), x: m.x, y: m.y, boxed: c.d.style.color });
            }
            if (o.neckline && pts[o.neckline[0]] && pts[o.neckline[1]]) {
                const a = pts[o.neckline[0]];
                const b = pts[o.neckline[1]];
                const slope = (b.y - a.y) / (b.x - a.x || 1);
                const x0 = pts[0].x;
                const x1 = pts[pts.length - 1].x;
                s.lines!.push({ a: { x: x0, y: a.y + slope * (x0 - a.x) }, b: { x: x1, y: a.y + slope * (x1 - a.x) }, dashed: true, width: 1 });
            }
            return s;
        },
    });
}

// ---------- tools computed from bars ----------

/** Least-squares line through the closes; returns the value at the first and last bar and the standard deviation around it. */
export function regression(bars: readonly ToolBar[]): { start: number; end: number; deviation: number } | null {
    const n = bars.length;
    if (n < 2) return null;
    let sx = 0;
    let sy = 0;
    let sxy = 0;
    let sxx = 0;
    bars.forEach((b, i) => {
        sx += i;
        sy += b.close;
        sxy += i * b.close;
        sxx += i * i;
    });
    const slope = (n * sxy - sx * sy) / (n * sxx - sx * sx);
    const intercept = (sy - slope * sx) / n;
    let sq = 0;
    bars.forEach((b, i) => (sq += (b.close - (intercept + slope * i)) ** 2));
    return { start: intercept, end: intercept + slope * (n - 1), deviation: Math.sqrt(sq / n) };
}

/** Volume-weighted average price from the first bar on, one value per bar. */
export function anchoredVwap(bars: readonly ToolBar[]): number[] {
    let pv = 0;
    let vol = 0;
    return bars.map((b) => {
        const typical = (b.high + b.low + b.close) / 3;
        pv += typical * b.volume;
        vol += b.volume;
        return vol > 0 ? pv / vol : typical;
    });
}

/** Volume traded in each of `rows` equal price bands between the lowest low and highest high. */
export function volumeByPrice(bars: readonly ToolBar[], rows = 24): { low: number; high: number; volumes: number[] } | null {
    if (!bars.length) return null;
    let low = Infinity;
    let high = -Infinity;
    for (const b of bars) {
        low = Math.min(low, b.low);
        high = Math.max(high, b.high);
    }
    if (!(high > low)) return null;
    const volumes = new Array<number>(rows).fill(0);
    const step = (high - low) / rows;
    for (const b of bars) {
        // A bar's volume is spread evenly over the bands its range touches.
        const first = Math.min(rows - 1, Math.floor((b.low - low) / step));
        const last = Math.min(rows - 1, Math.floor((b.high - low) / step));
        const share = b.volume / (last - first + 1);
        for (let i = first; i <= last; i++) volumes[i] += share;
    }
    return { low, high, volumes };
}

const barsOf = (c: DrawContext, from: number, to: number): ToolBar[] => c.bars(Math.min(from, to), Math.max(from, to)) ?? [];

// ---------- the tools ----------

const pinPath = (p: Pt, w: number, h: number): Pt[] => [p, { x: p.x - w / 2, y: p.y - h * 0.45 }, { x: p.x - w / 2, y: p.y - h }, { x: p.x + w / 2, y: p.y - h }, { x: p.x + w / 2, y: p.y - h * 0.45 }];

const arrowMark = (type: string, name: string, up: boolean): ToolDef =>
    shapeTool({
        type,
        name,
        group: 'Shapes',
        points: 1,
        style: { color: up ? GREEN : RED },
        shape(c) {
            const p = c.pts[0];
            const k = up ? 1 : -1;
            const poly = [p, { x: p.x - 8, y: p.y + 10 * k }, { x: p.x - 3, y: p.y + 10 * k }, { x: p.x - 3, y: p.y + 22 * k }, { x: p.x + 3, y: p.y + 22 * k }, { x: p.x + 3, y: p.y + 10 * k }, { x: p.x + 8, y: p.y + 10 * k }];
            return { fills: [{ pts: poly, color: c.d.style.color }], solid: [poly] };
        },
    });

export const MORE_TOOLS: ToolDef[] = [
    // ----- lines -----
    shapeTool({
        type: 'trendAngle',
        name: 'Trend angle',
        group: 'Lines',
        points: 2,
        shape(c) {
            const [a, b] = c.pts;
            const angle = deg(a, b);
            const r = 28;
            const arc: Pt[] = [];
            for (let k = 0; k <= 12; k++) {
                const t = ((angle * k) / 12) * (Math.PI / 180);
                arc.push({ x: a.x + r * Math.cos(t), y: a.y - r * Math.sin(t) });
            }
            return {
                lines: [{ a, b }, { a, b: { x: a.x + 60, y: a.y }, dashed: true, width: 1 }],
                paths: [{ pts: arc, width: 1 }],
                texts: [{ text: `${angle.toFixed(1)}°`, x: a.x + 66, y: a.y - 10 * Math.sign(angle || 1), align: 'left' }],
            };
        },
    }),
    shapeTool({
        type: 'crossLine',
        name: 'Cross line',
        group: 'Lines',
        points: 1,
        shape: (c) => ({
            lines: [
                { a: { x: 0, y: c.pts[0].y }, b: { x: c.width, y: c.pts[0].y } },
                { a: { x: c.pts[0].x, y: c.top }, b: { x: c.pts[0].x, y: c.bottom } },
            ],
        }),
        axisPrices: (d) => [d.points[0].price],
    }),
    shapeTool({
        type: 'infoLine',
        name: 'Info line',
        group: 'Lines',
        points: 2,
        shape(c) {
            const [a, b] = c.pts;
            const [pa, pb] = c.d.points;
            const diff = pb.price - pa.price;
            const text = `${diff >= 0 ? '+' : ''}${c.formatPrice(diff)} (${pct(pa.price, pb.price)})\n${c.barsBetween(pa, pb)} bars, ${c.formatDuration(Math.abs(pb.time - pa.time))}\n${deg(a, b).toFixed(1)}°`;
            const m = mid(a, b);
            return { lines: [{ a, b }], texts: [{ text, x: m.x + 50, y: m.y - 30, boxed: c.d.style.color }] };
        },
    }),

    // ----- channels -----
    shapeTool({
        type: 'regressionTrend',
        name: 'Regression trend',
        group: 'Channels',
        points: 2,
        style: { fill: withAlpha(BLUE, 0.08), levels: [2] },
        shape(c) {
            const [pa, pb] = c.d.points;
            const bars = barsOf(c, pa.time, pb.time);
            const r = regression(bars);
            // Without bars (or while placing) show the span that will be measured.
            if (!r) return { lines: [{ a: c.pts[0], b: c.pts[1], dashed: true }] };
            const x0 = c.xOfTime(bars[0].time);
            const x1 = c.xOfTime(bars[bars.length - 1].time);
            const k = (c.d.style.levels ?? [2])[0] ?? 2;
            const at = (v: number, x: number): Pt => ({ x, y: c.yOfPrice(v) });
            const up0 = at(r.start + k * r.deviation, x0);
            const up1 = at(r.end + k * r.deviation, x1);
            const dn0 = at(r.start - k * r.deviation, x0);
            const dn1 = at(r.end - k * r.deviation, x1);
            return {
                fills: c.d.style.fill ? [{ pts: [up0, up1, dn1, dn0], color: c.d.style.fill }] : [],
                lines: [{ a: at(r.start, x0), b: at(r.end, x1), dashed: true }, { a: up0, b: up1 }, { a: dn0, b: dn1 }],
                solid: [[up0, up1, dn1, dn0]],
            };
        },
    }),
    shapeTool({
        type: 'flatChannel',
        name: 'Flat top or bottom',
        group: 'Channels',
        points: 3,
        style: { fill: withAlpha(BLUE, 0.1) },
        shape(c) {
            const [a, b, p] = c.pts;
            if (!p) return { lines: [{ a, b }] };
            const a2 = { x: a.x, y: p.y };
            const b2 = { x: b.x, y: p.y };
            return { fills: c.d.style.fill ? [{ pts: [a, b, b2, a2], color: c.d.style.fill }] : [], lines: [{ a, b }, { a: a2, b: b2 }] };
        },
    }),
    shapeTool({
        type: 'disjointChannel',
        name: 'Disjoint channel',
        group: 'Channels',
        points: 3,
        style: { fill: withAlpha(BLUE, 0.1) },
        shape(c) {
            const [a, b, p] = c.pts;
            if (!p) return { lines: [{ a, b }] };
            // The second line starts at the third point's height and mirrors the first line's slope.
            const a2 = { x: a.x, y: p.y };
            const b2 = { x: b.x, y: p.y - (b.y - a.y) };
            return { fills: c.d.style.fill ? [{ pts: [a, b, b2, a2], color: c.d.style.fill }] : [], lines: [{ a, b }, { a: a2, b: b2 }] };
        },
    }),

    // ----- pitchforks -----
    pitchfork('pitchfork', 'Pitchfork', (a) => a),
    pitchfork('schiffPitchfork', 'Schiff pitchfork', (a, b) => ({ x: a.x, y: (a.y + b.y) / 2 })),
    pitchfork('modifiedSchiffPitchfork', 'Modified Schiff pitchfork', (a, b) => mid(a, b)),

    // ----- Fibonacci -----
    shapeTool({
        type: 'fibFan',
        name: 'Fib fan',
        group: 'Fibonacci',
        points: 2,
        style: { levels: [0.236, 0.382, 0.5, 0.618, 0.786, 1], showLabels: true },
        shape(c) {
            const [a, b] = c.pts;
            const s: Shape = { lines: [{ a, b, dashed: true, width: 1, color: withAlpha(c.d.style.color, 0.6) }], texts: [] };
            (c.d.style.levels ?? []).forEach((l, i) => {
                const t = { x: b.x, y: a.y + (b.y - a.y) * l };
                const end = rayEnd(a, { x: t.x - a.x, y: t.y - a.y }, c);
                s.lines!.push({ a, b: end, color: fibColor(i), width: 1 });
                if (c.d.style.showLabels !== false) s.texts!.push({ text: String(l), x: t.x + 4, y: t.y, color: fibColor(i), align: 'left' });
            });
            return s;
        },
    }),
    shapeTool({
        type: 'fibTimeZones',
        name: 'Fib time zones',
        group: 'Fibonacci',
        points: 2,
        style: { levels: [0, 1, 2, 3, 5, 8, 13, 21, 34], showLabels: true },
        shape(c) {
            const [a, b] = c.pts;
            const s: Shape = { lines: [{ a, b, dashed: true, width: 1, color: withAlpha(c.d.style.color, 0.6) }], texts: [] };
            (c.d.style.levels ?? []).forEach((n, i) => {
                const x = a.x + (b.x - a.x) * n;
                if (x < -1 || x > c.width + 1) return;
                s.lines!.push({ a: { x, y: c.top }, b: { x, y: c.bottom }, color: fibColor(i), width: 1 });
                if (c.d.style.showLabels !== false) s.texts!.push({ text: String(n), x: x + 4, y: c.bottom - 10, color: fibColor(i), align: 'left' });
            });
            return s;
        },
    }),
    shapeTool({
        type: 'fibChannel',
        name: 'Fib channel',
        group: 'Fibonacci',
        points: 3,
        style: { levels: [0, 0.382, 0.618, 1, 1.618], showLabels: true },
        shape(c) {
            const [a, b, p] = c.pts;
            if (!p) return { lines: [{ a, b }] };
            const off = p.y - (a.y + ((b.y - a.y) * (p.x - a.x)) / (b.x - a.x || 1));
            const s: Shape = { lines: [], texts: [] };
            (c.d.style.levels ?? []).forEach((l, i) => {
                s.lines!.push({ a: { x: a.x, y: a.y + off * l }, b: { x: b.x, y: b.y + off * l }, color: fibColor(i), width: l === 0 || l === 1 ? undefined : 1 });
                if (c.d.style.showLabels !== false) s.texts!.push({ text: String(l), x: Math.max(a.x, b.x) + 4, y: (a.x > b.x ? a.y : b.y) + off * l, color: fibColor(i), align: 'left' });
            });
            return s;
        },
    }),
    shapeTool({
        type: 'fibCircles',
        name: 'Fib circles',
        group: 'Fibonacci',
        points: 2,
        style: { levels: [0.382, 0.618, 1, 1.618], showLabels: true },
        shape(c) {
            const [a, b] = c.pts;
            const r = dist(a, b);
            const s: Shape = { lines: [{ a, b, dashed: true, width: 1, color: withAlpha(c.d.style.color, 0.6) }], circles: [], texts: [] };
            (c.d.style.levels ?? []).forEach((l, i) => {
                s.circles!.push({ c: a, r: r * l, color: fibColor(i) });
                if (c.d.style.showLabels !== false) s.texts!.push({ text: String(l), x: a.x, y: a.y - r * l - 8, color: fibColor(i) });
            });
            return s;
        },
    }),
    shapeTool({
        type: 'fibArcs',
        name: 'Fib arcs',
        group: 'Fibonacci',
        points: 2,
        style: { levels: [0.382, 0.5, 0.618, 1], showLabels: true },
        shape(c) {
            const [a, b] = c.pts;
            const r = dist(a, b);
            // Arcs open towards the start of the move.
            const half = a.y >= b.y ? 'bottom' : 'top';
            const s: Shape = { lines: [{ a, b, dashed: true, width: 1, color: withAlpha(c.d.style.color, 0.6) }], circles: [], texts: [] };
            (c.d.style.levels ?? []).forEach((l, i) => {
                s.circles!.push({ c: b, r: r * l, color: fibColor(i), half });
                if (c.d.style.showLabels !== false) s.texts!.push({ text: String(l), x: b.x + r * l + 4, y: b.y + (half === 'bottom' ? 8 : -8), color: fibColor(i), align: 'left' });
            });
            return s;
        },
    }),

    // ----- Gann -----
    shapeTool({
        type: 'gannFan',
        name: 'Gann fan',
        group: 'Gann',
        points: 2,
        shape(c) {
            const [a, b] = c.pts;
            const dx = b.x - a.x;
            const dy = b.y - a.y;
            const s: Shape = { lines: [], texts: [] };
            // The second point sets the 1/1 line; the others rise 8, 4, 3 or 2 times faster or slower.
            const fans: [string, number, number][] = [['1/8', 1, 1 / 8], ['1/4', 1, 1 / 4], ['1/3', 1, 1 / 3], ['1/2', 1, 1 / 2], ['1/1', 1, 1], ['2/1', 1 / 2, 1], ['3/1', 1 / 3, 1], ['4/1', 1 / 4, 1], ['8/1', 1 / 8, 1]];
            fans.forEach(([name, fx, fy], i) => {
                const t = { x: a.x + dx * fx, y: a.y + dy * fy };
                s.lines!.push({ a, b: rayEnd(a, { x: t.x - a.x, y: t.y - a.y }, c), color: fibColor(i), width: name === '1/1' ? undefined : 1 });
                s.texts!.push({ text: name, x: t.x + 4, y: t.y, color: fibColor(i), align: 'left' });
            });
            return s;
        },
    }),
    shapeTool({
        type: 'gannBox',
        name: 'Gann box',
        group: 'Gann',
        points: 2,
        style: { fill: withAlpha(BLUE, 0.05), levels: [0, 0.25, 0.382, 0.5, 0.618, 0.75, 1], showLabels: true },
        shape(c) {
            const [a, b] = c.pts;
            const rect = [a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }];
            const s: Shape = { fills: c.d.style.fill ? [{ pts: rect, color: c.d.style.fill }] : [], lines: [], texts: [] };
            (c.d.style.levels ?? []).forEach((l, i) => {
                const x = a.x + (b.x - a.x) * l;
                const y = a.y + (b.y - a.y) * l;
                const edge = l === 0 || l === 1;
                s.lines!.push({ a: { x, y: a.y }, b: { x, y: b.y }, color: fibColor(i), width: edge ? undefined : 1 });
                s.lines!.push({ a: { x: a.x, y }, b: { x: b.x, y }, color: fibColor(i), width: edge ? undefined : 1 });
                if (c.d.style.showLabels !== false) {
                    s.texts!.push({ text: String(l), x, y: Math.min(a.y, b.y) - 8, color: fibColor(i) });
                    s.texts!.push({ text: String(l), x: Math.min(a.x, b.x) - 4, y, color: fibColor(i), align: 'right' });
                }
            });
            s.lines!.push({ a, b, dashed: true, width: 1 }, { a: rect[1], b: rect[3], dashed: true, width: 1 });
            return s;
        },
    }),

    // ----- patterns -----
    wave('xabcd', 'XABCD pattern', {
        labels: ['X', 'A', 'B', 'C', 'D'],
        fills: [[0, 1, 2], [2, 3, 4]],
        ratios: [[0, 2, [0, 1], [1, 2]], [1, 3, [1, 2], [2, 3]], [2, 4, [2, 3], [3, 4]], [0, 4, [0, 1], [1, 4]]],
    }),
    wave('abcd', 'ABCD pattern', { labels: ['A', 'B', 'C', 'D'], ratios: [[0, 2, [0, 1], [1, 2]], [1, 3, [1, 2], [2, 3]]] }),
    wave('threeDrives', 'Three drives', { labels: ['', '1', '', '2', '', '3', ''], ratios: [[1, 3, [0, 1], [2, 3]], [3, 5, [2, 3], [4, 5]]] }),
    wave('headShoulders', 'Head and shoulders', { labels: ['', 'Left shoulder', '', 'Head', '', 'Right shoulder', ''], fills: [[2, 3, 4]], neckline: [2, 4] }),
    wave('trianglePattern', 'Triangle pattern', { labels: ['A', 'B', 'C', 'D'], fills: [[0, 1, 2], [1, 2, 3]] }),
    wave('elliottImpulse', 'Elliott impulse wave (1-2-3-4-5)', { labels: ['(0)', '(1)', '(2)', '(3)', '(4)', '(5)'] }),
    wave('elliottCorrection', 'Elliott correction wave (A-B-C)', { labels: ['(0)', '(A)', '(B)', '(C)'] }),
    wave('elliottTriangle', 'Elliott triangle wave (A-B-C-D-E)', { labels: ['(0)', '(A)', '(B)', '(C)', '(D)', '(E)'] }),
    wave('elliottCombo', 'Elliott double combination (W-X-Y)', { labels: ['(0)', '(W)', '(X)', '(Y)'] }),

    // ----- shapes -----
    shapeTool({
        type: 'triangle',
        name: 'Triangle',
        group: 'Shapes',
        points: 3,
        style: { fill: withAlpha(BLUE, 0.15) },
        shape: (c) => ({ fills: c.d.style.fill && c.pts.length > 2 ? [{ pts: c.pts, color: c.d.style.fill }] : [], paths: [{ pts: c.pts, closed: c.pts.length > 2 }], solid: [c.pts] }),
    }),
    shapeTool({
        type: 'rotatedRectangle',
        name: 'Rotated rectangle',
        group: 'Shapes',
        points: 3,
        style: { fill: withAlpha(BLUE, 0.15) },
        shape(c) {
            const [a, b, p] = c.pts;
            if (!p) return { lines: [{ a, b }] };
            // The third point sets the width, measured at right angles to the first side.
            const len = dist(a, b) || 1;
            const n = { x: -(b.y - a.y) / len, y: (b.x - a.x) / len };
            const w = (p.x - a.x) * n.x + (p.y - a.y) * n.y;
            const poly = [a, b, { x: b.x + n.x * w, y: b.y + n.y * w }, { x: a.x + n.x * w, y: a.y + n.y * w }];
            return { fills: c.d.style.fill ? [{ pts: poly, color: c.d.style.fill }] : [], paths: [{ pts: poly, closed: true }], solid: [poly] };
        },
    }),
    shapeTool({
        type: 'circle',
        name: 'Circle',
        group: 'Shapes',
        points: 2,
        style: { fill: withAlpha(BLUE, 0.12) },
        shape(c) {
            const [a, b] = c.pts;
            const r = dist(a, b);
            const ring: Pt[] = [];
            for (let k = 0; k < 48; k++) ring.push({ x: a.x + r * Math.cos((k / 48) * Math.PI * 2), y: a.y + r * Math.sin((k / 48) * Math.PI * 2) });
            return { fills: c.d.style.fill ? [{ pts: ring, color: c.d.style.fill }] : [], circles: [{ c: a, r }], solid: [ring] };
        },
    }),
    shapeTool({
        type: 'curve',
        name: 'Curve',
        group: 'Shapes',
        points: 3,
        shape(c) {
            const [a, b, p] = c.pts;
            if (!p) return { lines: [{ a, b }] };
            // A smooth curve from the first point to the second that passes through the third.
            const ctrl = { x: 2 * p.x - (a.x + b.x) / 2, y: 2 * p.y - (a.y + b.y) / 2 };
            const pts: Pt[] = [];
            for (let k = 0; k <= 32; k++) {
                const t = k / 32;
                pts.push({ x: (1 - t) ** 2 * a.x + 2 * (1 - t) * t * ctrl.x + t * t * b.x, y: (1 - t) ** 2 * a.y + 2 * (1 - t) * t * ctrl.y + t * t * b.y });
            }
            return { paths: [{ pts }] };
        },
    }),
    shapeTool({
        type: 'polyline',
        name: 'Polyline',
        group: 'Shapes',
        points: Infinity,
        shape: (c) => ({ paths: [{ pts: c.pts }] }),
    }),
    shapeTool({
        type: 'arrowPath',
        name: 'Path with arrow',
        group: 'Shapes',
        points: Infinity,
        shape(c) {
            const pts = c.pts;
            const s: Shape = { paths: [{ pts }], lines: [] };
            if (pts.length > 1) {
                const q = pts[pts.length - 1];
                const p = pts[pts.length - 2];
                const ang = Math.atan2(q.y - p.y, q.x - p.x);
                const len = 10 + c.d.style.lineWidth * 2;
                for (const k of [-0.45, 0.45]) s.lines!.push({ a: q, b: { x: q.x - len * Math.cos(ang + k), y: q.y - len * Math.sin(ang + k) } });
            }
            return s;
        },
    }),
    shapeTool({
        type: 'highlighter',
        name: 'Highlighter',
        group: 'Shapes',
        points: 0,
        style: { color: '#ffeb3b', lineWidth: 4 },
        shape: (c) => ({ paths: [{ pts: c.pts, color: withAlpha(c.d.style.color, 0.4), width: c.d.style.lineWidth * 4 }] }),
    }),
    arrowMark('arrowUp', 'Arrow up', true),
    arrowMark('arrowDown', 'Arrow down', false),

    // ----- measure and forecast -----
    shapeTool({
        type: 'forecast',
        name: 'Forecast',
        group: 'Measure',
        points: 2,
        shape(c) {
            const [a, b] = c.pts;
            const [pa, pb] = c.d.points;
            const color = pb.price >= pa.price ? GREEN : RED;
            const text = `${c.formatPrice(pb.price)} (${pct(pa.price, pb.price)})\nin ${c.barsBetween(pa, pb)} bars, ${c.formatDuration(Math.abs(pb.time - pa.time))}`;
            const ang = Math.atan2(b.y - a.y, b.x - a.x);
            return {
                lines: [
                    { a, b, dashed: true, color },
                    { a: b, b: { x: b.x - 10 * Math.cos(ang - 0.45), y: b.y - 10 * Math.sin(ang - 0.45) }, color },
                    { a: b, b: { x: b.x - 10 * Math.cos(ang + 0.45), y: b.y - 10 * Math.sin(ang + 0.45) }, color },
                ],
                // Near the right edge the label goes left of the arrow so it stays readable.
                texts: [{ text, x: b.x > c.width - 110 ? b.x - 8 : b.x, y: b.y + (b.y <= a.y ? -26 : 26), boxed: color, align: b.x > c.width - 110 ? 'right' : 'center' }],
            };
        },
    }),
    shapeTool({
        type: 'anchoredVwap',
        name: 'Anchored VWAP',
        group: 'Measure',
        points: 1,
        style: { color: '#ff9800' },
        shape(c) {
            const bars = barsOf(c, c.d.points[0].time, Infinity);
            const p = c.pts[0];
            const anchor: Shape = { lines: [{ a: { x: p.x, y: p.y - 8 }, b: { x: p.x, y: p.y + 8 } }] };
            if (bars.length < 2) return anchor;
            const v = anchoredVwap(bars);
            return { ...anchor, paths: [{ pts: bars.map((b, i) => ({ x: c.xOfTime(b.time), y: c.yOfPrice(v[i]) })) }] };
        },
    }),
    shapeTool({
        type: 'rangeVolumeProfile',
        name: 'Volume profile (fixed range)',
        group: 'Measure',
        points: 2,
        style: { fill: withAlpha(BLUE, 0.35) },
        shape(c) {
            const [a, b] = c.pts;
            const [pa, pb] = c.d.points;
            const x0 = Math.min(a.x, b.x);
            const x1 = Math.max(a.x, b.x);
            const vp = volumeByPrice(barsOf(c, pa.time, pb.time));
            if (!vp) return { lines: [{ a: { x: x0, y: c.top }, b: { x: x0, y: c.bottom }, dashed: true }, { a: { x: x1, y: c.top }, b: { x: x1, y: c.bottom }, dashed: true }] };
            const step = (vp.high - vp.low) / vp.volumes.length;
            const max = Math.max(...vp.volumes) || 1;
            const top = c.yOfPrice(vp.high);
            const bottom = c.yOfPrice(vp.low);
            const s: Shape = { fills: [], lines: [], solid: [[{ x: x0, y: top }, { x: x1, y: top }, { x: x1, y: bottom }, { x: x0, y: bottom }]] };
            vp.volumes.forEach((v, i) => {
                const y0 = c.yOfPrice(vp.low + step * (i + 1));
                const y1 = c.yOfPrice(vp.low + step * i);
                const w = (x1 - x0) * (v / max);
                const gap = Math.min(1, Math.abs(y1 - y0) * 0.15);
                // The busiest band (point of control) is drawn stronger.
                s.fills!.push({ pts: [{ x: x0, y: y0 + gap }, { x: x0 + w, y: y0 + gap }, { x: x0 + w, y: y1 - gap }, { x: x0, y: y1 - gap }], color: v === max ? withAlpha(c.d.style.color, 0.75) : c.d.style.fill ?? withAlpha(BLUE, 0.35) });
            });
            s.lines!.push({ a: { x: x0, y: top }, b: { x: x0, y: bottom }, width: 1 }, { a: { x: x1, y: top }, b: { x: x1, y: bottom }, width: 1, dashed: true });
            return s;
        },
    }),

    // ----- annotations -----
    shapeTool({
        type: 'priceLabel',
        name: 'Price label',
        group: 'Annotations',
        points: 1,
        shape(c) {
            const p = c.pts[0];
            const text = c.formatPrice(c.d.points[0].price);
            return { lines: [{ a: p, b: { x: p.x + 18, y: p.y - 18 }, width: 1 }], texts: [{ text, x: p.x + 18, y: p.y - 28, boxed: c.d.style.color, align: 'left' }], solid: [[{ x: p.x + 16, y: p.y - 40 }, { x: p.x + 90, y: p.y - 40 }, { x: p.x + 90, y: p.y - 16 }, { x: p.x + 16, y: p.y - 16 }]] };
        },
    }),
    shapeTool({
        type: 'flag',
        name: 'Flag',
        group: 'Annotations',
        points: 1,
        style: { color: RED },
        shape(c) {
            const p = c.pts[0];
            const cloth = [{ x: p.x, y: p.y - 26 }, { x: p.x + 16, y: p.y - 21 }, { x: p.x, y: p.y - 15 }];
            return { lines: [{ a: p, b: { x: p.x, y: p.y - 26 }, width: 2 }], fills: [{ pts: cloth, color: c.d.style.color }], solid: [[{ x: p.x - 4, y: p.y }, { x: p.x - 4, y: p.y - 28 }, { x: p.x + 18, y: p.y - 28 }, { x: p.x + 18, y: p.y }]] };
        },
    }),
    shapeTool({
        type: 'signpost',
        name: 'Signpost',
        group: 'Annotations',
        points: 1,
        style: { text: 'Note', color: GREY },
        shape(c) {
            const p = c.pts[0];
            const y = p.y - 44;
            return { lines: [{ a: p, b: { x: p.x, y: y + 10 }, width: 1, dashed: true }], texts: [{ text: c.d.style.text || 'Note', x: p.x, y, boxed: c.d.style.color }], solid: [[{ x: p.x - 40, y: y - 12 }, { x: p.x + 40, y: y - 12 }, { x: p.x + 40, y: y + 12 }, { x: p.x - 40, y: y + 12 }]] };
        },
    }),
    shapeTool({
        type: 'note',
        name: 'Note',
        group: 'Annotations',
        points: 1,
        style: { text: 'Note', color: '#ff9800' },
        shape(c) {
            const p = c.pts[0];
            const pin = pinPath(p, 16, 24);
            const s: Shape = { fills: [{ pts: pin, color: c.d.style.color }], solid: [pin], texts: [] };
            // The text shows when the pointer is on the pin or the note is selected.
            if (c.selected || c.hovered) s.texts!.push({ text: c.d.style.text || 'Note', x: p.x + 14, y: p.y - 34, boxed: c.theme.labelBackground, align: 'left' });
            return s;
        },
    }),
    shapeTool({
        type: 'emoji',
        name: 'Emoji',
        group: 'Annotations',
        points: 1,
        style: { text: '🚀', fontSize: 28 },
        shape(c) {
            const p = c.pts[0];
            const size = c.d.style.fontSize ?? 28;
            const h = size / 2 + 2;
            return { texts: [{ text: c.d.style.text || '🚀', x: p.x, y: p.y, size }], solid: [[{ x: p.x - h, y: p.y - h }, { x: p.x + h, y: p.y - h }, { x: p.x + h, y: p.y + h }, { x: p.x - h, y: p.y + h }]] };
        },
    }),
];
