import type { PriceScale } from './priceScale';
import { Series, type SeriesPoint } from './series';
import type { TimeScale } from './timeScale';
import type { Bar, LineStyle, ValuePoint } from './types';

export interface RenderContext {
    ctx: CanvasRenderingContext2D;
    dpr: number;
    ts: TimeScale;
    ps: PriceScale;
    from: number;
    to: number;
    /** Pane bounds in CSS px. */
    top: number;
    bottom: number;
    width: number;
}

/** Position on the device-pixel grid so 1px lines are sharp. */
export function crisp(v: number, dpr: number): number {
    return (Math.round(v * dpr) + 0.5) / dpr;
}

export function setLineStyle(ctx: CanvasRenderingContext2D, style: LineStyle, width: number): void {
    ctx.lineWidth = width;
    ctx.setLineDash(style === 'dashed' ? [6 * width, 4 * width] : style === 'dotted' ? [width, 3 * width] : []);
}

export function renderSeries(series: Series, rc: RenderContext): void {
    if (!series.options.visible) return;
    switch (series.type) {
        case 'candles':
        case 'heikinAshi':
            return drawCandles(series, rc, false);
        case 'hollowCandles':
            return drawCandles(series, rc, true);
        case 'bars':
            return drawOhlcBars(series, rc);
        case 'line':
            return drawLine(series, rc, false);
        case 'stepLine':
            return drawLine(series, rc, true);
        case 'area':
            return drawArea(series, rc);
        case 'baseline':
            return drawBaseline(series, rc);
        case 'histogram':
            return drawHistogram(series, rc);
        case 'dots':
            return drawDots(series, rc);
    }
}

function scaleFor(series: Series, rc: RenderContext): PriceScale {
    return series.options.scale === 'overlay' ? series.overlayScale : rc.ps;
}

function drawCandles(series: Series, rc: RenderContext, hollow: boolean): void {
    const { ctx, ts, dpr, from, to } = rc;
    const ps = scaleFor(series, rc);
    const o = series.options;
    const spacing = ts.barSpacing;
    const bodyW = Math.max(1, Math.floor(spacing * 0.72 * dpr) / dpr);
    const thin = spacing * dpr < 3;
    let prevClose: number | undefined;
    const prev = series.at(from - 1);
    if (prev && 'close' in prev) prevClose = prev.close;
    for (let i = from; i <= to; i++) {
        const b = series.at(i) as Bar | undefined;
        if (!b) continue;
        const x = ts.indexToX(i);
        const up = hollow ? b.close >= (prevClose ?? b.open) : b.close >= b.open;
        prevClose = b.close;
        const color = up ? o.upColor : o.downColor;
        const yH = ps.priceToY(b.high);
        const yL = ps.priceToY(b.low);
        const yO = ps.priceToY(b.open);
        const yC = ps.priceToY(b.close);
        const cx = crisp(x, dpr);
        ctx.strokeStyle = (up ? o.wickUpColor : o.wickDownColor) ?? color;
        ctx.lineWidth = 1 / dpr * Math.max(1, Math.round(dpr));
        ctx.beginPath();
        ctx.moveTo(cx, yH);
        ctx.lineTo(cx, yL);
        ctx.stroke();
        if (thin) continue;
        const left = Math.round((x - bodyW / 2) * dpr) / dpr;
        const top = Math.min(yO, yC);
        const h = Math.max(1 / dpr, Math.abs(yC - yO));
        const isHollow = hollow && b.close > b.open;
        if (isHollow) {
            ctx.fillStyle = ctx.canvas.dataset.bg ?? '#000';
            ctx.fillRect(left, top, bodyW, h);
            ctx.strokeStyle = (up ? o.borderUpColor : o.borderDownColor) ?? color;
            ctx.strokeRect(crisp(left, dpr), crisp(top, dpr), Math.max(0, bodyW - 1 / dpr), Math.max(0, h - 1 / dpr));
        } else {
            ctx.fillStyle = color;
            ctx.fillRect(left, top, bodyW, h);
            const border = up ? o.borderUpColor : o.borderDownColor;
            if (border && border !== color && bodyW > 3) {
                ctx.strokeStyle = border;
                ctx.strokeRect(crisp(left, dpr), crisp(top, dpr), bodyW - 1 / dpr, Math.max(0, h - 1 / dpr));
            }
        }
    }
}

function drawOhlcBars(series: Series, rc: RenderContext): void {
    const { ctx, ts, dpr, from, to } = rc;
    const ps = scaleFor(series, rc);
    const o = series.options;
    const tick = Math.max(1, Math.floor(ts.barSpacing * 0.35));
    ctx.lineWidth = Math.max(1, Math.min(2, Math.floor(ts.barSpacing / 6))) ;
    for (let i = from; i <= to; i++) {
        const b = series.at(i) as Bar | undefined;
        if (!b) continue;
        const x = crisp(ts.indexToX(i), dpr);
        ctx.strokeStyle = b.close >= b.open ? o.upColor : o.downColor;
        const yO = ps.priceToY(b.open);
        const yC = ps.priceToY(b.close);
        ctx.beginPath();
        ctx.moveTo(x, ps.priceToY(b.high));
        ctx.lineTo(x, ps.priceToY(b.low));
        if (ts.barSpacing > 3) {
            ctx.moveTo(x - tick, crisp(yO, dpr));
            ctx.lineTo(x, crisp(yO, dpr));
            ctx.moveTo(x, crisp(yC, dpr));
            ctx.lineTo(x + tick, crisp(yC, dpr));
        }
        ctx.stroke();
    }
}

/** Points of a value series in the visible range (one before and after so lines reach the edges). */
function linePoints(series: Series, rc: RenderContext): { x: number; y: number; p: SeriesPoint }[] {
    const ps = scaleFor(series, rc);
    const pts: { x: number; y: number; p: SeriesPoint }[] = [];
    const from = Math.max(0, rc.from - 1);
    const to = Math.min(series.alignedLength - 1, rc.to + 1);
    for (let i = from; i <= to; i++) {
        const p = series.at(i);
        if (!p) continue;
        const v = Series.valueOf(p);
        if (!isFinite(v)) continue;
        pts.push({ x: rc.ts.indexToX(i), y: ps.priceToY(v), p });
    }
    return pts;
}

function tracePath(ctx: CanvasRenderingContext2D, pts: { x: number; y: number }[], step: boolean): void {
    pts.forEach((pt, k) => {
        if (k === 0) ctx.moveTo(pt.x, pt.y);
        else if (step) {
            ctx.lineTo(pt.x, pts[k - 1].y);
            ctx.lineTo(pt.x, pt.y);
        } else ctx.lineTo(pt.x, pt.y);
    });
}

function drawLine(series: Series, rc: RenderContext, step: boolean): void {
    const { ctx } = rc;
    const o = series.options;
    const pts = linePoints(series, rc);
    if (pts.length < 1) return;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    setLineStyle(ctx, o.lineStyle, o.lineWidth);
    const coloured = pts.some((p) => (p.p as ValuePoint).color);
    if (!coloured) {
        ctx.strokeStyle = o.color;
        ctx.beginPath();
        tracePath(ctx, pts, step);
        ctx.stroke();
    } else {
        for (let k = 1; k < pts.length; k++) {
            ctx.strokeStyle = (pts[k].p as ValuePoint).color ?? o.color;
            ctx.beginPath();
            tracePath(ctx, [pts[k - 1], pts[k]], step);
            ctx.stroke();
        }
    }
    ctx.setLineDash([]);
}

function drawArea(series: Series, rc: RenderContext): void {
    const { ctx } = rc;
    const o = series.options;
    const pts = linePoints(series, rc);
    if (pts.length < 2) return;
    const grad = ctx.createLinearGradient(0, rc.top, 0, rc.bottom);
    grad.addColorStop(0, o.topColor ?? withAlpha(o.color, 0.32));
    grad.addColorStop(1, o.bottomColor ?? withAlpha(o.color, 0.02));
    ctx.beginPath();
    tracePath(ctx, pts, false);
    ctx.lineTo(pts[pts.length - 1].x, rc.bottom);
    ctx.lineTo(pts[0].x, rc.bottom);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.lineJoin = 'round';
    ctx.strokeStyle = o.color;
    setLineStyle(ctx, o.lineStyle, o.lineWidth);
    ctx.beginPath();
    tracePath(ctx, pts, false);
    ctx.stroke();
    ctx.setLineDash([]);
}

function drawBaseline(series: Series, rc: RenderContext): void {
    const { ctx } = rc;
    const o = series.options;
    const ps = scaleFor(series, rc);
    const pts = linePoints(series, rc);
    if (pts.length < 2) return;
    const baseY = Math.max(rc.top, Math.min(rc.bottom, ps.priceToY(o.baseValue)));
    const halves: [string, number, number][] = [
        [o.upColor, rc.top, baseY],
        [o.downColor, baseY, rc.bottom],
    ];
    for (const [color, y0, y1] of halves) {
        if (y1 <= y0) continue;
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, y0, rc.width, y1 - y0);
        ctx.clip();
        const grad = ctx.createLinearGradient(0, y0, 0, y1);
        const nearBaseIsBottom = y0 < baseY;
        grad.addColorStop(nearBaseIsBottom ? 0 : 1, withAlpha(color, 0.28));
        grad.addColorStop(nearBaseIsBottom ? 1 : 0, withAlpha(color, 0.03));
        ctx.beginPath();
        tracePath(ctx, pts, false);
        ctx.lineTo(pts[pts.length - 1].x, baseY);
        ctx.lineTo(pts[0].x, baseY);
        ctx.closePath();
        ctx.fillStyle = grad;
        ctx.fill();
        ctx.strokeStyle = color;
        setLineStyle(ctx, o.lineStyle, o.lineWidth);
        ctx.beginPath();
        tracePath(ctx, pts, false);
        ctx.stroke();
        ctx.restore();
    }
    ctx.setLineDash([]);
}

function drawHistogram(series: Series, rc: RenderContext): void {
    const { ctx, ts, dpr, from, to } = rc;
    const ps = scaleFor(series, rc);
    const o = series.options;
    const w = Math.max(1 / dpr, Math.floor(ts.barSpacing * 0.8 * dpr) / dpr);
    const zeroY = Math.min(rc.bottom, Math.max(rc.top, ps.priceToY(0)));
    for (let i = from; i <= to; i++) {
        const p = series.at(i) as ValuePoint | undefined;
        if (!p || !isFinite(p.value)) continue;
        const x = Math.round((ts.indexToX(i) - w / 2) * dpr) / dpr;
        const y = ps.priceToY(p.value);
        ctx.fillStyle = p.color ?? o.color;
        ctx.fillRect(x, Math.min(y, zeroY), w, Math.max(1 / dpr, Math.abs(zeroY - y)));
    }
}

function drawDots(series: Series, rc: RenderContext): void {
    const { ctx } = rc;
    const r = Math.max(1, Math.min(3, rc.ts.barSpacing / 4)) * (series.options.lineWidth / 2 || 1);
    for (const pt of linePoints(series, rc)) {
        ctx.fillStyle = (pt.p as ValuePoint).color ?? series.options.color;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
        ctx.fill();
    }
}

/** Adds alpha to a #rrggbb / #rgb / rgb() colour. */
export function withAlpha(color: string, alpha: number): string {
    if (color.startsWith('#')) {
        let h = color.slice(1);
        if (h.length === 3) h = h.split('').map((c) => c + c).join('');
        const n = parseInt(h.slice(0, 6), 16);
        return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
    }
    const m = /rgba?\(([^)]+)\)/.exec(color);
    if (m) {
        const [r, g, b] = m[1].split(',').map((s) => s.trim());
        return `rgba(${r},${g},${b},${alpha})`;
    }
    return color;
}
