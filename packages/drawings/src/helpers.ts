import { setLineStyle } from '@finmates/charts-core';
import type { DrawContext, Pt } from './types';

export const BLUE = '#2962ff';
export const FIB_LEVELS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];
/** Trend-based Fibonacci extension levels (multiples of the first move, from the pullback). */
export const FIB_EXT_LEVELS = [0, 0.618, 1, 1.618, 2.618];
export const FIB_COLORS = ['#787b86', '#f23645', '#ff9800', '#4caf50', '#089981', '#00bcd4', '#787b86'];

export function stroke(c: DrawContext): void {
    const s = c.d.style;
    c.ctx.strokeStyle = s.color;
    setLineStyle(c.ctx, s.lineStyle, s.lineWidth);
    c.ctx.lineCap = 'round';
}

export function line(c: DrawContext, a: Pt, b: Pt): void {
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

export function pct(a: number, b: number): string {
    const v = a ? ((b - a) / Math.abs(a)) * 100 : 0;
    return `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`;
}

