import type { ChartTheme } from './types';
import { darkTheme } from './types';

export type SparklineType = 'line' | 'area' | 'bars' | 'candles';

/** A value, or a bar for mini candles. */
export type SparkPoint = number | { open: number; high: number; low: number; close: number };

export interface SparklineOptions {
    type: SparklineType;
    theme: ChartTheme;
    /** Fixed color; by default up/down from the first to the last value. */
    color?: string;
    lineWidth: number;
    /** Dashed line at the first value (or at this price). */
    baseline?: boolean | number;
    /** Dot on the last value. */
    lastDot: boolean;
    /** Space around the drawing, in px. */
    padding: number;
}

const closeOf = (p: SparkPoint): number => (typeof p === 'number' ? p : p.close);

/**
 * Draws a small chart for lists (token rows, portfolio cards). No interaction, no axes:
 * one pass over the data, so hundreds of them on a page stay cheap.
 * The canvas is sized to its CSS box and the device pixel ratio.
 */
export function drawSparkline(canvas: HTMLCanvasElement, data: readonly SparkPoint[], options: Partial<SparklineOptions> = {}): void {
    const o: SparklineOptions = { type: 'line', theme: darkTheme, lineWidth: 1.5, lastDot: false, padding: 2, ...options };
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    const w = canvas.clientWidth || canvas.width;
    const h = canvas.clientHeight || canvas.height;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const pts = data.filter((p) => isFinite(closeOf(p)));
    if (pts.length < 2) return;

    let min = Infinity;
    let max = -Infinity;
    for (const p of pts) {
        const lo = typeof p === 'number' ? p : p.low;
        const hi = typeof p === 'number' ? p : p.high;
        if (lo < min) min = lo;
        if (hi > max) max = hi;
    }
    const base = typeof o.baseline === 'number' ? o.baseline : closeOf(pts[0]);
    if (o.baseline !== undefined && o.baseline !== false) {
        min = Math.min(min, base);
        max = Math.max(max, base);
    }
    if (max === min) {
        max += Math.abs(max) * 0.01 || 1;
        min -= Math.abs(min) * 0.01 || 1;
    }
    const pad = o.padding;
    const x = (i: number) => pad + ((w - pad * 2) * i) / (pts.length - 1);
    const y = (v: number) => pad + (h - pad * 2) * (1 - (v - min) / (max - min));
    const up = closeOf(pts[pts.length - 1]) >= closeOf(pts[0]);
    const color = o.color ?? (up ? o.theme.up : o.theme.down);

    if (o.baseline !== undefined && o.baseline !== false) {
        ctx.strokeStyle = o.theme.textMuted;
        ctx.globalAlpha = 0.5;
        ctx.lineWidth = 1;
        ctx.setLineDash([2, 2]);
        ctx.beginPath();
        ctx.moveTo(0, Math.round(y(base)) + 0.5);
        ctx.lineTo(w, Math.round(y(base)) + 0.5);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.globalAlpha = 1;
    }

    if (o.type === 'bars' || o.type === 'candles') {
        const slot = (w - pad * 2) / pts.length;
        const bw = Math.max(1, slot * 0.7);
        pts.forEach((p, i) => {
            const cx = pad + slot * (i + 0.5);
            if (o.type === 'bars') {
                const v = closeOf(p);
                const prev = i ? closeOf(pts[i - 1]) : v;
                ctx.fillStyle = o.color ?? (v >= prev ? o.theme.up : o.theme.down);
                const top = y(Math.max(v, base));
                const bottom = y(Math.min(v, base));
                ctx.fillRect(cx - bw / 2, top, bw, Math.max(1, bottom - top));
                return;
            }
            const b = typeof p === 'number' ? { open: i ? closeOf(pts[i - 1]) : p, high: p, low: p, close: p } : p;
            ctx.fillStyle = ctx.strokeStyle = b.close >= b.open ? o.theme.up : o.theme.down;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(Math.round(cx) + 0.5, y(b.high));
            ctx.lineTo(Math.round(cx) + 0.5, y(b.low));
            ctx.stroke();
            const top = y(Math.max(b.open, b.close));
            ctx.fillRect(cx - bw / 2, top, bw, Math.max(1, y(Math.min(b.open, b.close)) - top));
        });
        return;
    }

    ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(x(i), y(closeOf(p))) : ctx.moveTo(x(i), y(closeOf(p)))));
    if (o.type === 'area') {
        const grad = ctx.createLinearGradient(0, 0, 0, h);
        grad.addColorStop(0, withAlphaHex(color, 0.35));
        grad.addColorStop(1, withAlphaHex(color, 0));
        ctx.save();
        ctx.lineTo(x(pts.length - 1), h);
        ctx.lineTo(x(0), h);
        ctx.closePath();
        ctx.fillStyle = grad;
        ctx.fill();
        ctx.restore();
        ctx.beginPath();
        pts.forEach((p, i) => (i ? ctx.lineTo(x(i), y(closeOf(p))) : ctx.moveTo(x(i), y(closeOf(p)))));
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = o.lineWidth;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.stroke();
    if (o.lastDot) {
        const lx = x(pts.length - 1);
        const ly = y(closeOf(pts[pts.length - 1]));
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(lx, ly, o.lineWidth + 1.5, 0, Math.PI * 2);
        ctx.fill();
    }
}

function withAlphaHex(color: string, alpha: number): string {
    if (color.startsWith('#') && (color.length === 7 || color.length === 4)) {
        const full = color.length === 4 ? `#${color[1]}${color[1]}${color[2]}${color[2]}${color[3]}${color[3]}` : color;
        const r = parseInt(full.slice(1, 3), 16);
        const g = parseInt(full.slice(3, 5), 16);
        const b = parseInt(full.slice(5, 7), 16);
        return `rgba(${r},${g},${b},${alpha})`;
    }
    return color;
}
