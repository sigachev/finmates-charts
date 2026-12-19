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
        case 'volumeCandles':
            return drawVolumeCandles(series, rc);
        case 'lineMarkers':
            drawLine(series, rc, false);
            return drawDots(series, rc, Math.max(2, series.options.lineWidth + 1));
        case 'hlcArea':
            return drawHlcArea(series, rc);
        case 'highLow':
            return drawHighLow(series, rc);
        case 'columns':
            return drawColumns(series, rc);
        case 'renko':
        case 'lineBreak':
        case 'range':
            return drawCandles(series, rc, false);
        case 'kagi':
            return drawKagi(series, rc);
        case 'pointFigure':
            return drawPointFigure(series, rc);
    }
}

function scaleFor(series: Series, rc: RenderContext): PriceScale {
    const ps = series.options.scale === 'overlay' ? series.overlayScale : rc.ps;
    const f = series.scaleFactor;
    if (f === 1) return ps;
    // Compared symbols are drawn scaled to the main series' start.
    const scaled = Object.create(ps) as PriceScale;
    scaled.priceToY = (price: number) => ps.priceToY(price * f);
    return scaled;
}

/**
 * Collects shapes by colour and draws each colour with one fill or stroke call. Drawing bar by bar
 * (a stroke per candle) is what makes zoomed-out charts with thousands of bars slow.
 */
class Batch {
    private fills = new Map<string, Path2D>();
    private strokes = new Map<string, Path2D>();

    rect(color: string, x: number, y: number, w: number, h: number): void {
        this.path(this.fills, color).rect(x, y, w, h);
    }

    line(color: string, x0: number, y0: number, x1: number, y1: number): void {
        const p = this.path(this.strokes, color);
        p.moveTo(x0, y0);
        p.lineTo(x1, y1);
    }

    strokeRect(color: string, x: number, y: number, w: number, h: number): void {
        this.path(this.strokes, color).rect(x, y, w, h);
    }

    circle(color: string, x: number, y: number, r: number): void {
        const p = this.path(this.fills, color);
        p.moveTo(x + r, y);
        p.arc(x, y, r, 0, Math.PI * 2);
    }

    /** Strokes first (wicks), then fills (bodies) on top. */
    flush(ctx: CanvasRenderingContext2D, lineWidth: number): void {
        ctx.lineWidth = lineWidth;
        for (const [c, p] of this.strokes) {
            ctx.strokeStyle = c;
            ctx.stroke(p);
        }
        for (const [c, p] of this.fills) {
            ctx.fillStyle = c;
            ctx.fill(p);
        }
        this.fills.clear();
        this.strokes.clear();
    }

    private path(m: Map<string, Path2D>, color: string): Path2D {
        let p = m.get(color);
        if (!p) m.set(color, (p = new Path2D()));
        return p;
    }
}

function drawCandles(series: Series, rc: RenderContext, hollow: boolean): void {
    const { ctx, ts, dpr, from, to } = rc;
    const ps = scaleFor(series, rc);
    const o = series.options;
    const spacing = ts.barSpacing;
    const bodyW = Math.max(1, Math.floor(spacing * 0.72 * dpr) / dpr);
    const thin = spacing * dpr < 3;
    const wickW = (1 / dpr) * Math.max(1, Math.round(dpr));
    const bg = ctx.canvas.dataset.bg ?? '#000';
    const wicks = new Batch();
    const bodies = new Batch();
    const outlines = new Batch();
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
        wicks.line((up ? o.wickUpColor : o.wickDownColor) ?? color, cx, yH, cx, yL);
        if (thin) continue;
        const left = Math.round((x - bodyW / 2) * dpr) / dpr;
        const top = Math.min(yO, yC);
        const h = Math.max(1 / dpr, Math.abs(yC - yO));
        if (hollow && b.close > b.open) {
            bodies.rect(bg, left, top, bodyW, h);
            outlines.strokeRect((up ? o.borderUpColor : o.borderDownColor) ?? color, crisp(left, dpr), crisp(top, dpr), Math.max(0, bodyW - 1 / dpr), Math.max(0, h - 1 / dpr));
        } else {
            bodies.rect(color, left, top, bodyW, h);
            const border = up ? o.borderUpColor : o.borderDownColor;
            if (border && border !== color && bodyW > 3) outlines.strokeRect(border, crisp(left, dpr), crisp(top, dpr), bodyW - 1 / dpr, Math.max(0, h - 1 / dpr));
        }
    }
    wicks.flush(ctx, wickW);
    bodies.flush(ctx, wickW);
    outlines.flush(ctx, wickW);
}

function drawOhlcBars(series: Series, rc: RenderContext): void {
    const { ctx, ts, dpr, from, to } = rc;
    const ps = scaleFor(series, rc);
    const o = series.options;
    const tick = Math.max(1, Math.floor(ts.barSpacing * 0.35));
    const batch = new Batch();
    for (let i = from; i <= to; i++) {
        const b = series.at(i) as Bar | undefined;
        if (!b) continue;
        const x = crisp(ts.indexToX(i), dpr);
        const color = b.close >= b.open ? o.upColor : o.downColor;
        batch.line(color, x, ps.priceToY(b.high), x, ps.priceToY(b.low));
        if (ts.barSpacing > 3) {
            const yO = crisp(ps.priceToY(b.open), dpr);
            const yC = crisp(ps.priceToY(b.close), dpr);
            batch.line(color, x - tick, yO, x, yO);
            batch.line(color, x, yC, x + tick, yC);
        }
    }
    batch.flush(ctx, Math.max(1, Math.min(2, Math.floor(ts.barSpacing / 6))));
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
        let k = 1;
        while (k < pts.length) {
            const color = (pts[k].p as ValuePoint).color ?? o.color;
            let e = k;
            while (e + 1 < pts.length && ((pts[e + 1].p as ValuePoint).color ?? o.color) === color) e++;
            ctx.strokeStyle = color;
            ctx.beginPath();
            tracePath(ctx, pts.slice(k - 1, e + 1), step);
            ctx.stroke();
            k = e + 1;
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
    const base = isFinite(o.baseValue) ? o.baseValue : ps.base;
    const baseY = Math.max(rc.top, Math.min(rc.bottom, ps.priceToY(base)));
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
    const batch = new Batch();
    for (let i = from; i <= to; i++) {
        const p = series.at(i) as ValuePoint | undefined;
        if (!p || !isFinite(p.value)) continue;
        const x = Math.round((ts.indexToX(i) - w / 2) * dpr) / dpr;
        const y = ps.priceToY(p.value);
        batch.rect(p.color ?? o.color, x, Math.min(y, zeroY), w, Math.max(1 / dpr, Math.abs(zeroY - y)));
    }
    batch.flush(ctx, 1);
}

function drawDots(series: Series, rc: RenderContext, radius?: number): void {
    const r = radius ?? Math.max(1, Math.min(3, rc.ts.barSpacing / 4)) * (series.options.lineWidth / 2 || 1);
    const batch = new Batch();
    for (const pt of linePoints(series, rc)) batch.circle((pt.p as ValuePoint).color ?? series.options.color, pt.x, pt.y, r);
    batch.flush(rc.ctx, 1);
}

/** Candles whose width follows volume: wide bars traded more. */
function drawVolumeCandles(series: Series, rc: RenderContext): void {
    const { ctx, ts, dpr, from, to } = rc;
    const ps = scaleFor(series, rc);
    const o = series.options;
    let maxVol = 0;
    for (let i = from; i <= to; i++) {
        const b = series.at(i) as Bar | undefined;
        if (b?.volume && b.volume > maxVol) maxVol = b.volume;
    }
    const full = ts.barSpacing * 0.9;
    const wicks = new Batch();
    const bodies = new Batch();
    for (let i = from; i <= to; i++) {
        const b = series.at(i) as Bar | undefined;
        if (!b) continue;
        const x = ts.indexToX(i);
        const w = Math.max(1, maxVol ? full * Math.max(0.15, (b.volume ?? 0) / maxVol) : full * 0.7);
        const color = b.close >= b.open ? o.upColor : o.downColor;
        const cx = crisp(x, dpr);
        wicks.line(color, cx, ps.priceToY(b.high), cx, ps.priceToY(b.low));
        const yO = ps.priceToY(b.open);
        const yC = ps.priceToY(b.close);
        bodies.rect(color, x - w / 2, Math.min(yO, yC), w, Math.max(1 / dpr, Math.abs(yC - yO)));
    }
    wicks.flush(ctx, 1);
    bodies.flush(ctx, 1);
}

/** High and low lines with the close between them; filled up to the high and down to the low. */
function drawHlcArea(series: Series, rc: RenderContext): void {
    const { ctx, ts, from, to } = rc;
    const ps = scaleFor(series, rc);
    const o = series.options;
    const pts: { x: number; h: number; l: number; c: number }[] = [];
    for (let i = Math.max(0, from - 1); i <= Math.min(series.alignedLength - 1, to + 1); i++) {
        const b = series.at(i) as Bar | undefined;
        if (b) pts.push({ x: ts.indexToX(i), h: ps.priceToY(b.high), l: ps.priceToY(b.low), c: ps.priceToY(b.close) });
    }
    if (pts.length < 2) return;
    const band = (a: 'h' | 'l', color: string) => {
        ctx.beginPath();
        pts.forEach((p, k) => (k ? ctx.lineTo(p.x, p[a]) : ctx.moveTo(p.x, p[a])));
        for (let k = pts.length - 1; k >= 0; k--) ctx.lineTo(pts[k].x, pts[k].c);
        ctx.closePath();
        ctx.fillStyle = withAlpha(color, 0.18);
        ctx.fill();
    };
    band('h', o.upColor);
    band('l', o.downColor);
    const line = (a: 'h' | 'l' | 'c', color: string, width: number) => {
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.beginPath();
        pts.forEach((p, k) => (k ? ctx.lineTo(p.x, p[a]) : ctx.moveTo(p.x, p[a])));
        ctx.stroke();
    };
    line('h', withAlpha(o.upColor, 0.8), 1);
    line('l', withAlpha(o.downColor, 0.8), 1);
    line('c', o.color, o.lineWidth);
}

/** A bar from low to high per period, no open or close. */
function drawHighLow(series: Series, rc: RenderContext): void {
    const { ctx, ts, dpr, from, to } = rc;
    const ps = scaleFor(series, rc);
    const w = Math.max(1, Math.floor(ts.barSpacing * 0.6 * dpr) / dpr);
    ctx.fillStyle = series.options.color;
    for (let i = from; i <= to; i++) {
        const b = series.at(i) as Bar | undefined;
        if (!b) continue;
        const yH = ps.priceToY(b.high);
        ctx.fillRect(Math.round((ts.indexToX(i) - w / 2) * dpr) / dpr, yH, w, Math.max(1 / dpr, ps.priceToY(b.low) - yH));
    }
}

/** Price columns from the bottom of the pane, coloured by the change from the previous close. */
function drawColumns(series: Series, rc: RenderContext): void {
    const { ctx, ts, dpr, from, to } = rc;
    const ps = scaleFor(series, rc);
    const o = series.options;
    const w = Math.max(1 / dpr, Math.floor(ts.barSpacing * 0.8 * dpr) / dpr);
    let prev = (series.at(from - 1) as Bar | undefined)?.close;
    const up = withAlpha(o.upColor, 0.75);
    const down = withAlpha(o.downColor, 0.75);
    const batch = new Batch();
    for (let i = from; i <= to; i++) {
        const b = series.at(i) as Bar | undefined;
        if (!b) continue;
        const y = ps.priceToY(b.close);
        batch.rect(b.close >= (prev ?? b.open) ? up : down, Math.round((ts.indexToX(i) - w / 2) * dpr) / dpr, y, w, Math.max(0, rc.bottom - y));
        prev = b.close;
    }
    batch.flush(ctx, 1);
}

/**
 * Kagi: vertical swings joined by short horizontal steps. The line is thick (yang) after price
 * beats the previous shoulder and thin (yin) after it falls below the previous waist.
 */
function drawKagi(series: Series, rc: RenderContext): void {
    const { ctx, ts, from, to } = rc;
    const ps = scaleFor(series, rc);
    const o = series.options;
    let yang = true;
    let shoulder = -Infinity;
    let waist = Infinity;
    ctx.lineCap = 'square';
    for (let i = 0; i <= Math.min(to + 1, series.alignedLength - 1); i++) {
        const b = series.at(i) as Bar | undefined;
        if (!b) continue;
        const up = b.close > b.open;
        // Thickness changes at the price where the old shoulder or waist is crossed.
        const flipAt = up && !yang && b.close > shoulder ? shoulder : !up && yang && b.close < waist ? waist : null;
        if (i >= from - 1) {
            const x = ts.indexToX(i);
            const draw = (a: number, c: number, thick: boolean) => {
                ctx.strokeStyle = thick ? o.upColor : o.downColor;
                ctx.lineWidth = thick ? Math.max(2, o.lineWidth + 1) : 1;
                ctx.beginPath();
                ctx.moveTo(x, ps.priceToY(a));
                ctx.lineTo(x, ps.priceToY(c));
                ctx.stroke();
            };
            if (flipAt !== null) {
                draw(b.open, flipAt, yang);
                draw(flipAt, b.close, !yang);
            } else draw(b.open, b.close, yang);
            const next = series.at(i + 1);
            if (next) {
                ctx.lineWidth = flipAt !== null ? (yang ? 1 : Math.max(2, o.lineWidth + 1)) : yang ? Math.max(2, o.lineWidth + 1) : 1;
                ctx.strokeStyle = (flipAt !== null ? !yang : yang) ? o.upColor : o.downColor;
                ctx.beginPath();
                ctx.moveTo(x, ps.priceToY(b.close));
                ctx.lineTo(ts.indexToX(i + 1), ps.priceToY(b.close));
                ctx.stroke();
            }
        }
        if (flipAt !== null) yang = !yang;
        if (up) shoulder = b.close;
        else waist = b.close;
    }
}

/** Point & figure: a column of X (rising) or O (falling), one mark per box. */
function drawPointFigure(series: Series, rc: RenderContext): void {
    const { ctx, ts, from, to } = rc;
    const ps = scaleFor(series, rc);
    const o = series.options;
    const box = series.brickBox;
    if (!box) return;
    const size = Math.min(ts.barSpacing * 0.8, Math.abs(ps.priceToY(0) - ps.priceToY(box)) * 0.9 || ts.barSpacing * 0.8);
    const r = Math.max(1.5, size / 2 - 1);
    ctx.lineWidth = Math.max(1, Math.min(2, size / 8));
    for (let i = from; i <= to; i++) {
        const b = series.at(i) as Bar | undefined;
        if (!b) continue;
        const x = ts.indexToX(i);
        const up = b.close > b.open;
        ctx.strokeStyle = up ? o.upColor : o.downColor;
        const n = Math.round((b.high - b.low) / box);
        for (let k = 0; k <= n; k++) {
            const y = ps.priceToY(b.low + k * box + box / 2);
            ctx.beginPath();
            if (up) {
                ctx.moveTo(x - r, y - r);
                ctx.lineTo(x + r, y + r);
                ctx.moveTo(x + r, y - r);
                ctx.lineTo(x - r, y + r);
            } else ctx.arc(x, y, r, 0, Math.PI * 2);
            ctx.stroke();
        }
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
