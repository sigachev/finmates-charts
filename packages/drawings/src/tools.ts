import { setLineStyle, withAlpha } from '@finmates/charts-core';
import { distToSegment, extend, inRect, polylineDistance, rectEdgeDistance } from './geometry';
import type { Anchor, DrawContext, Pt, ToolDef } from './types';

const BLUE = '#2962ff';
export const FIB_LEVELS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];
/** Trend-based Fibonacci extension levels (multiples of the first move, from the pullback). */
export const FIB_EXT_LEVELS = [0, 0.618, 1, 1.618, 2.618];
const FIB_COLORS = ['#787b86', '#f23645', '#ff9800', '#4caf50', '#089981', '#00bcd4', '#787b86'];

function stroke(c: DrawContext): void {
    const s = c.d.style;
    c.ctx.strokeStyle = s.color;
    setLineStyle(c.ctx, s.lineStyle, s.lineWidth);
    c.ctx.lineCap = 'round';
}

function line(c: DrawContext, a: Pt, b: Pt): void {
    c.ctx.beginPath();
    c.ctx.moveTo(a.x, a.y);
    c.ctx.lineTo(b.x, b.y);
    c.ctx.stroke();
}

/** Rounded label box with text, centred on (x, y). */
export function label(c: DrawContext, text: string, x: number, y: number, bg: string, fg = '#ffffff', align: 'center' | 'left' | 'right' = 'center'): void {
    const ctx = c.ctx;
    const size = c.theme.fontSize;
    ctx.font = `${size}px ${c.theme.fontFamily}`;
    const lines = text.split('\n');
    const w = Math.max(...lines.map((l) => ctx.measureText(l).width)) + 12;
    const h = lines.length * (size + 4) + 6;
    const left = align === 'center' ? x - w / 2 : align === 'left' ? x : x - w;
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.roundRect(left, y - h / 2, w, h, 4);
    ctx.fill();
    ctx.fillStyle = fg;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    lines.forEach((l, i) => ctx.fillText(l, left + w / 2, y - h / 2 + 3 + (size + 4) * (i + 0.5)));
}

function pct(a: number, b: number): string {
    const v = a ? ((b - a) / Math.abs(a)) * 100 : 0;
    return `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`;
}

const segmentTool = (type: string, name: string, left: boolean, right: boolean, arrow = false): ToolDef => ({
    type,
    name,
    group: 'Lines',
    points: 2,
    style: { extendLeft: left, extendRight: right },
    draw(c) {
        stroke(c);
        const [a, b] = extend(c.pts[0], c.pts[1], c.width, !!c.d.style.extendLeft, !!c.d.style.extendRight);
        line(c, a, b);
        if (arrow) {
            const [p, q] = c.pts;
            const ang = Math.atan2(q.y - p.y, q.x - p.x);
            const len = 10 + c.d.style.lineWidth * 2;
            c.ctx.setLineDash([]);
            c.ctx.beginPath();
            c.ctx.moveTo(q.x - len * Math.cos(ang - 0.45), q.y - len * Math.sin(ang - 0.45));
            c.ctx.lineTo(q.x, q.y);
            c.ctx.lineTo(q.x - len * Math.cos(ang + 0.45), q.y - len * Math.sin(ang + 0.45));
            c.ctx.stroke();
        }
    },
    hit(c, x, y) {
        const [a, b] = extend(c.pts[0], c.pts[1], c.width, !!c.d.style.extendLeft, !!c.d.style.extendRight);
        return distToSegment({ x, y }, a, b);
    },
});

const rangeBox = (c: DrawContext, a: Pt, b: Pt, color: string) => {
    c.ctx.fillStyle = withAlpha(color, 0.15);
    c.ctx.fillRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
};

export const TOOLS: ToolDef[] = [
    segmentTool('trendLine', 'Trend line', false, false),
    segmentTool('ray', 'Ray', false, true),
    segmentTool('extendedLine', 'Extended line', true, true),
    segmentTool('arrow', 'Arrow', false, false, true),
    {
        type: 'horizontalLine',
        name: 'Horizontal line',
        group: 'Lines',
        points: 1,
        style: {},
        draw(c) {
            stroke(c);
            line(c, { x: 0, y: c.pts[0].y }, { x: c.width, y: c.pts[0].y });
        },
        hit: (c, _x, y) => Math.abs(y - c.pts[0].y),
        axisPrices: (d) => [d.points[0].price],
    },
    {
        type: 'horizontalRay',
        name: 'Horizontal ray',
        group: 'Lines',
        points: 1,
        style: {},
        draw(c) {
            stroke(c);
            line(c, c.pts[0], { x: c.width, y: c.pts[0].y });
        },
        hit: (c, x, y) => distToSegment({ x, y }, c.pts[0], { x: c.width, y: c.pts[0].y }),
        axisPrices: (d) => [d.points[0].price],
    },
    {
        type: 'verticalLine',
        name: 'Vertical line',
        group: 'Lines',
        points: 1,
        style: {},
        draw(c) {
            stroke(c);
            line(c, { x: c.pts[0].x, y: c.top }, { x: c.pts[0].x, y: c.bottom });
        },
        hit: (c, x) => Math.abs(x - c.pts[0].x),
    },
    {
        type: 'parallelChannel',
        name: 'Parallel channel',
        group: 'Channels',
        points: 3,
        style: { fill: withAlpha(BLUE, 0.1) },
        draw(c) {
            const [a, b, p] = c.pts;
            const off = c.pts.length > 2 ? p.y - (a.y + ((b.y - a.y) * (p.x - a.x)) / (b.x - a.x || 1)) : 0;
            const a2 = { x: a.x, y: a.y + off };
            const b2 = { x: b.x, y: b.y + off };
            c.ctx.fillStyle = c.d.style.fill ?? withAlpha(c.d.style.color, 0.1);
            c.ctx.beginPath();
            c.ctx.moveTo(a.x, a.y);
            c.ctx.lineTo(b.x, b.y);
            c.ctx.lineTo(b2.x, b2.y);
            c.ctx.lineTo(a2.x, a2.y);
            c.ctx.closePath();
            c.ctx.fill();
            stroke(c);
            line(c, a, b);
            line(c, a2, b2);
            setLineStyle(c.ctx, 'dashed', 1);
            line(c, { x: a.x, y: (a.y + a2.y) / 2 }, { x: b.x, y: (b.y + b2.y) / 2 });
        },
        hit(c, x, y) {
            const [a, b, p] = c.pts;
            const off = p.y - (a.y + ((b.y - a.y) * (p.x - a.x)) / (b.x - a.x || 1));
            const q = { x, y };
            return Math.min(distToSegment(q, a, b), distToSegment(q, { x: a.x, y: a.y + off }, { x: b.x, y: b.y + off }));
        },
    },
    {
        type: 'rectangle',
        name: 'Rectangle',
        group: 'Shapes',
        points: 2,
        style: { fill: withAlpha(BLUE, 0.12) },
        draw(c) {
            const [a, b] = c.pts;
            c.ctx.fillStyle = c.d.style.fill ?? withAlpha(c.d.style.color, 0.12);
            c.ctx.fillRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
            stroke(c);
            c.ctx.strokeRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
        },
        hit: (c, x, y) => (inRect({ x, y }, c.pts[0], c.pts[1]) ? Math.min(3, rectEdgeDistance({ x, y }, c.pts[0], c.pts[1])) : rectEdgeDistance({ x, y }, c.pts[0], c.pts[1])),
    },
    {
        type: 'ellipse',
        name: 'Ellipse',
        group: 'Shapes',
        points: 2,
        style: { fill: withAlpha(BLUE, 0.12) },
        draw(c) {
            const [a, b] = c.pts;
            c.ctx.beginPath();
            c.ctx.ellipse((a.x + b.x) / 2, (a.y + b.y) / 2, Math.abs(b.x - a.x) / 2, Math.abs(b.y - a.y) / 2, 0, 0, Math.PI * 2);
            c.ctx.fillStyle = c.d.style.fill ?? withAlpha(c.d.style.color, 0.12);
            c.ctx.fill();
            stroke(c);
            c.ctx.stroke();
        },
        hit(c, x, y) {
            const [a, b] = c.pts;
            const rx = Math.abs(b.x - a.x) / 2 || 1;
            const ry = Math.abs(b.y - a.y) / 2 || 1;
            const nx = (x - (a.x + b.x) / 2) / rx;
            const ny = (y - (a.y + b.y) / 2) / ry;
            const r = Math.hypot(nx, ny);
            return r <= 1 ? Math.min(3, Math.abs(1 - r) * Math.min(rx, ry)) : Math.abs(1 - r) * Math.min(rx, ry);
        },
    },
    {
        type: 'brush',
        name: 'Brush',
        group: 'Shapes',
        points: 0,
        style: { lineWidth: 2 },
        draw(c) {
            stroke(c);
            c.ctx.lineJoin = 'round';
            c.ctx.beginPath();
            c.pts.forEach((p, i) => (i ? c.ctx.lineTo(p.x, p.y) : c.ctx.moveTo(p.x, p.y)));
            c.ctx.stroke();
        },
        hit: (c, x, y) => polylineDistance({ x, y }, c.pts),
    },
    {
        type: 'text',
        name: 'Text',
        group: 'Annotations',
        points: 1,
        style: { text: 'Text', fontSize: 14 },
        draw(c) {
            const s = c.d.style;
            const ctx = c.ctx;
            ctx.font = `${s.fontSize ?? 14}px ${c.theme.fontFamily}`;
            ctx.fillStyle = s.color;
            ctx.textAlign = 'left';
            ctx.textBaseline = 'top';
            (s.text ?? '').split('\n').forEach((l, i) => ctx.fillText(l, c.pts[0].x, c.pts[0].y + i * ((s.fontSize ?? 14) + 4)));
        },
        hit(c, x, y) {
            const s = c.d.style;
            c.ctx.font = `${s.fontSize ?? 14}px ${c.theme.fontFamily}`;
            const lines = (s.text ?? '').split('\n');
            const w = Math.max(...lines.map((l) => c.ctx.measureText(l).width));
            const h = lines.length * ((s.fontSize ?? 14) + 4);
            const p = c.pts[0];
            return inRect({ x, y }, p, { x: p.x + w, y: p.y + h }, 2) ? 0 : Infinity;
        },
    },
    {
        type: 'callout',
        name: 'Callout',
        group: 'Annotations',
        points: 2,
        style: { text: 'Note', fontSize: 13, fill: BLUE },
        draw(c) {
            const [a, b] = c.pts;
            stroke(c);
            line(c, a, b);
            label(c, c.d.style.text ?? '', b.x, b.y, c.d.style.fill ?? c.d.style.color);
        },
        hit: (c, x, y) => Math.min(distToSegment({ x, y }, c.pts[0], c.pts[1]), Math.hypot(x - c.pts[1].x, y - c.pts[1].y) < 24 ? 0 : Infinity),
    },
    {
        type: 'fibRetracement',
        name: 'Fib retracement',
        group: 'Fibonacci',
        points: 2,
        style: { levels: FIB_LEVELS, showLabels: true, extendRight: false },
        draw(c) {
            const [a, b] = c.pts;
            const levels = c.d.style.levels ?? FIB_LEVELS;
            const x0 = Math.min(a.x, b.x);
            const x1 = c.d.style.extendRight ? c.width : Math.max(a.x, b.x);
            const p0 = c.d.points[0].price;
            const p1 = c.d.points[1].price;
            const ys = levels.map((l) => c.yOfPrice(p1 + (p0 - p1) * l));
            for (let i = 0; i < levels.length - 1; i++) {
                c.ctx.fillStyle = withAlpha(FIB_COLORS[i % FIB_COLORS.length], 0.08);
                c.ctx.fillRect(x0, Math.min(ys[i], ys[i + 1]), x1 - x0, Math.abs(ys[i + 1] - ys[i]));
            }
            levels.forEach((l, i) => {
                c.ctx.strokeStyle = FIB_COLORS[i % FIB_COLORS.length];
                setLineStyle(c.ctx, 'solid', 1);
                line(c, { x: x0, y: ys[i] }, { x: x1, y: ys[i] });
                if (c.d.style.showLabels !== false) {
                    c.ctx.fillStyle = FIB_COLORS[i % FIB_COLORS.length];
                    c.ctx.font = `${c.theme.fontSize}px ${c.theme.fontFamily}`;
                    c.ctx.textAlign = 'right';
                    c.ctx.textBaseline = 'bottom';
                    c.ctx.fillText(`${l} (${c.formatPrice(p1 + (p0 - p1) * l)})`, x0 - 4, ys[i] + 5);
                }
            });
            c.ctx.strokeStyle = withAlpha(c.d.style.color, 0.6);
            setLineStyle(c.ctx, 'dashed', 1);
            line(c, a, b);
        },
        hit(c, x, y) {
            const [a, b] = c.pts;
            const levels = c.d.style.levels ?? FIB_LEVELS;
            const x0 = Math.min(a.x, b.x);
            const x1 = c.d.style.extendRight ? c.width : Math.max(a.x, b.x);
            if (x < x0 - 4 || x > x1 + 4) return Infinity;
            const p0 = c.d.points[0].price;
            const p1 = c.d.points[1].price;
            return Math.min(...levels.map((l) => Math.abs(y - c.yOfPrice(p1 + (p0 - p1) * l))));
        },
    },
    {
        // Trend-based extension: A to B is the move, C the pullback; levels project the move from C.
        type: 'fibExtension',
        name: 'Fib extension',
        group: 'Fibonacci',
        points: 3,
        style: { levels: FIB_EXT_LEVELS, showLabels: true, extendRight: false },
        draw(c) {
            const [a, b, p] = c.pts;
            const [pa, pb, pc] = c.d.points;
            stroke(c);
            c.ctx.strokeStyle = withAlpha(c.d.style.color, 0.6);
            setLineStyle(c.ctx, 'dashed', 1);
            line(c, a, b);
            if (!p || !pc) return;
            line(c, b, p);
            const levels = c.d.style.levels ?? FIB_EXT_LEVELS;
            const x0 = p.x;
            const x1 = c.d.style.extendRight ? c.width : p.x + Math.max(40, Math.abs(b.x - a.x));
            const move = pb.price - pa.price;
            levels.forEach((l, i) => {
                const price = pc.price + move * l;
                const y = c.yOfPrice(price);
                const color = FIB_COLORS[i % FIB_COLORS.length];
                c.ctx.strokeStyle = color;
                setLineStyle(c.ctx, 'solid', 1);
                line(c, { x: x0, y }, { x: x1, y });
                if (c.d.style.showLabels !== false) {
                    c.ctx.fillStyle = color;
                    c.ctx.font = `${c.theme.fontSize}px ${c.theme.fontFamily}`;
                    c.ctx.textAlign = 'left';
                    c.ctx.textBaseline = 'bottom';
                    c.ctx.fillText(`${l} (${c.formatPrice(price)})`, x1 + 4, y + 5);
                }
            });
        },
        hit(c, x, y) {
            const [a, b, p] = c.pts;
            const segs = Math.min(distToSegment({ x, y }, a, b), p ? distToSegment({ x, y }, b, p) : Infinity);
            if (!p) return segs;
            const [pa, pb, pc] = c.d.points;
            const x1 = c.d.style.extendRight ? c.width : p.x + Math.max(40, Math.abs(b.x - a.x));
            if (x < p.x - 4 || x > x1 + 4) return segs;
            const levels = c.d.style.levels ?? FIB_EXT_LEVELS;
            return Math.min(segs, ...levels.map((l) => Math.abs(y - c.yOfPrice(pc.price + (pb.price - pa.price) * l))));
        },
    },
    {
        type: 'priceRange',
        name: 'Price range',
        group: 'Measure',
        points: 2,
        style: {},
        draw(c) {
            const [a, b] = c.pts;
            const [pa, pb] = c.d.points;
            const color = pb.price >= pa.price ? BLUE : '#f23645';
            rangeBox(c, a, b, color);
            c.ctx.strokeStyle = color;
            setLineStyle(c.ctx, 'solid', 1);
            const mx = (a.x + b.x) / 2;
            line(c, { x: mx, y: a.y }, { x: mx, y: b.y });
            line(c, { x: a.x, y: a.y }, { x: b.x, y: a.y });
            line(c, { x: a.x, y: b.y }, { x: b.x, y: b.y });
            const diff = pb.price - pa.price;
            label(c, `${diff >= 0 ? '+' : ''}${c.formatPrice(diff)} (${pct(pa.price, pb.price)})`, mx, b.y + (b.y < a.y ? -14 : 14), color);
        },
        hit: (c, x, y) => (inRect({ x, y }, c.pts[0], c.pts[1]) ? 0 : Infinity),
    },
    {
        type: 'dateRange',
        name: 'Date range',
        group: 'Measure',
        points: 2,
        style: {},
        draw(c) {
            const [a, b] = c.pts;
            const [pa, pb] = c.d.points;
            rangeBox(c, a, b, BLUE);
            c.ctx.strokeStyle = BLUE;
            setLineStyle(c.ctx, 'solid', 1);
            const my = (a.y + b.y) / 2;
            line(c, { x: a.x, y: my }, { x: b.x, y: my });
            line(c, { x: a.x, y: a.y }, { x: a.x, y: b.y });
            line(c, { x: b.x, y: a.y }, { x: b.x, y: b.y });
            label(c, `${c.barsBetween(pa, pb)} bars, ${c.formatDuration(Math.abs(pb.time - pa.time))}`, (a.x + b.x) / 2, Math.max(a.y, b.y) + 14, BLUE);
        },
        hit: (c, x, y) => (inRect({ x, y }, c.pts[0], c.pts[1]) ? 0 : Infinity),
    },
    {
        type: 'datePriceRange',
        name: 'Date and price range',
        group: 'Measure',
        points: 2,
        style: {},
        draw(c) {
            const [a, b] = c.pts;
            const [pa, pb] = c.d.points;
            const color = pb.price >= pa.price ? BLUE : '#f23645';
            rangeBox(c, a, b, color);
            c.ctx.strokeStyle = color;
            setLineStyle(c.ctx, 'solid', 1);
            line(c, { x: a.x, y: (a.y + b.y) / 2 }, { x: b.x, y: (a.y + b.y) / 2 });
            line(c, { x: (a.x + b.x) / 2, y: a.y }, { x: (a.x + b.x) / 2, y: b.y });
            const diff = pb.price - pa.price;
            label(
                c,
                `${diff >= 0 ? '+' : ''}${c.formatPrice(diff)} (${pct(pa.price, pb.price)})\n${c.barsBetween(pa, pb)} bars, ${c.formatDuration(Math.abs(pb.time - pa.time))}`,
                (a.x + b.x) / 2,
                Math.max(a.y, b.y) + 22,
                color,
            );
        },
        hit: (c, x, y) => (inRect({ x, y }, c.pts[0], c.pts[1]) ? 0 : Infinity),
    },
    positionTool('longPosition', 'Long position', true),
    positionTool('shortPosition', 'Short position', false),
];

/**
 * Risk/reward box. Points: [entry, target, stop, end]; target and stop share the entry time, end sets the width.
 * One click places it with a 2% target and 1% stop over 20 bars.
 */
function positionTool(type: string, name: string, long: boolean): ToolDef {
    return {
        type,
        name,
        group: 'Positions',
        points: 1,
        style: {},
        complete(points: Anchor[], { interval }) {
            const e = points[0];
            const dir = long ? 1 : -1;
            return [
                e,
                { time: e.time, price: e.price * (1 + 0.02 * dir) },
                { time: e.time, price: e.price * (1 - 0.01 * dir) },
                { time: e.time + interval * 20, price: e.price },
            ];
        },
        draw(c) {
            if (c.pts.length < 4) return;
            const [e, t, s, end] = c.pts;
            const [pe, pt, ps] = c.d.points;
            const x0 = Math.min(e.x, end.x);
            const w = Math.abs(end.x - e.x);
            c.ctx.fillStyle = 'rgba(8,153,129,0.2)';
            c.ctx.fillRect(x0, Math.min(e.y, t.y), w, Math.abs(t.y - e.y));
            c.ctx.fillStyle = 'rgba(242,54,69,0.2)';
            c.ctx.fillRect(x0, Math.min(e.y, s.y), w, Math.abs(s.y - e.y));
            c.ctx.strokeStyle = c.theme.textMuted;
            setLineStyle(c.ctx, 'solid', 1);
            line(c, { x: x0, y: e.y }, { x: x0 + w, y: e.y });
            const reward = Math.abs(pt.price - pe.price);
            const risk = Math.abs(ps.price - pe.price);
            const rr = risk ? reward / risk : 0;
            if (c.selected || c.hovered) {
                label(c, `Target ${c.formatPrice(pt.price)} (${pct(pe.price, pt.price)})`, x0 + w / 2, t.y + (long ? -12 : 12), '#089981');
                label(c, `Stop ${c.formatPrice(ps.price)} (${pct(pe.price, ps.price)})`, x0 + w / 2, s.y + (long ? 12 : -12), '#f23645');
            }
            label(c, `${long ? 'Long' : 'Short'}  R:R ${rr.toFixed(2)}`, x0 + w / 2, e.y, c.theme.labelBackground, c.theme.labelText);
        },
        hit(c, x, y) {
            if (c.pts.length < 4) return Infinity;
            const [e, t, s, end] = c.pts;
            const top = Math.min(t.y, s.y);
            const bottom = Math.max(t.y, s.y);
            return inRect({ x, y }, { x: e.x, y: top }, { x: end.x, y: bottom }) ? 0 : Infinity;
        },
        axisPrices: (d, selected) => (selected ? [d.points[0].price, d.points[1].price, d.points[2].price] : []),
    };
}

export const TOOL_BY_TYPE: Record<string, ToolDef> = Object.fromEntries(TOOLS.map((t) => [t.type, t]));
