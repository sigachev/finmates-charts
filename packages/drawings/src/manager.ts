import { Emitter, UndoStack, formatPrice, type Chart, type ChartPointer, type Pane, type PaneLayer, type PaneView, type Time } from '@finmates/charts-core';
import { TOOL_BY_TYPE } from './tools';
import type { Anchor, DrawContext, Drawing, DrawingStyle, Pt, ToolBar, ToolDef } from './types';

const HIT = 6;
const HANDLE = 5;

export type MagnetMode = 'off' | 'weak' | 'strong';

export interface DrawingEvents extends Record<string, unknown> {
    /** The list or a drawing changed (save point for persistence). */
    change: Drawing[];
    select: Drawing | null;
    toolChange: string | null;
    /** Double-click on a drawing: open its settings. */
    edit: Drawing;
}

type Drag =
    | { kind: 'create'; drawing: Drawing; before: Drawing[] }
    | { kind: 'move'; drawing: Drawing; startIndex: number; startPrice: number; orig: Anchor[]; before: Drawing[] }
    | { kind: 'handle'; drawing: Drawing; handle: number; before: Drawing[] };

let seq = 0;
const newId = () => `d${Date.now().toString(36)}${(seq++).toString(36)}`;

export function formatDuration(seconds: number): string {
    const d = Math.floor(seconds / 86400);
    const h = Math.floor((seconds % 86400) / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    if (d) return h ? `${d}d ${h}h` : `${d}d`;
    if (h) return m ? `${h}h ${m}m` : `${h}h`;
    return `${m}m`;
}

/**
 * Drawing tools on a chart: placing, selecting, moving, editing points, undo/redo, save/load.
 * Drawings are stored as (time, price) anchors, so they stay put across zoom, scroll and timeframe changes.
 */
export class DrawingManager extends Emitter<DrawingEvents> {
    private drawings: Drawing[] = [];
    private tool: ToolDef | null = null;
    private drag: Drag | null = null;
    /** Points of a drawing being placed by clicks (not by dragging). */
    private placing: Drawing | null = null;
    private hoverId: string | null = null;
    private selectedId: string | null = null;
    private showOnly = false;
    private layers = new Map<Pane, PaneLayer>();
    private detach: () => void;
    private unsub: (() => void)[] = [];
    readonly history: UndoStack<Drawing[]>;
    magnet: MagnetMode = 'off';
    /** Keep the tool after placing a drawing (otherwise go back to the cursor). */
    stayInDrawingMode = false;
    /** Default style overrides per tool type (user's last choices). */
    defaults: Record<string, Partial<DrawingStyle>> = {};

    constructor(private readonly chart: Chart) {
        super();
        this.history = new UndoStack<Drawing[]>((s) => this.replace(s, false));
        this.detach = chart.addInteractionHandler({
            pointerDown: (p) => !this.viewOnly && this.onDown(p),
            pointerMove: (p, dragging) => (this.viewOnly ? undefined : this.onMove(p, dragging)),
            pointerUp: (p) => (this.viewOnly ? undefined : this.onUp(p)),
            cursor: (p) => (this.viewOnly ? undefined : this.cursor(p)),
            doubleClick: (p) => !this.viewOnly && this.onDoubleClick(p),
            keyDown: (e) => !this.viewOnly && this.onKey(e),
        });
        this.unsub.push(chart.on('layoutChange', () => this.syncPrimitives()));
        this.syncPrimitives();
    }

    // ---------- public API ----------

    /** Drawings are shown, and clicks, drags and keys leave them alone (a chart shown to a reader). */
    get viewOnly(): boolean {
        return this.showOnly;
    }
    set viewOnly(on: boolean) {
        if (on === this.showOnly) return;
        this.showOnly = on;
        if (on) {
            this.cancelPlacing();
            this.setTool(null);
            this.select(null);
        }
    }

    get list(): readonly Drawing[] {
        return this.drawings;
    }

    get selected(): Drawing | null {
        return this.drawings.find((d) => d.id === this.selectedId) ?? null;
    }

    get activeTool(): string | null {
        return this.tool?.type ?? null;
    }

    setTool(type: string | null): void {
        this.cancelPlacing();
        this.tool = type ? TOOL_BY_TYPE[type] ?? null : null;
        this.emit('toolChange', this.activeTool);
        this.chart.invalidateOverlay();
    }

    add(type: string, points: Anchor[], style: Partial<DrawingStyle> = {}, pane = 0): Drawing {
        const tool = TOOL_BY_TYPE[type];
        if (!tool) throw new Error(`Unknown drawing tool: ${type}`);
        const d = this.make(tool, points, pane);
        Object.assign(d.style, style);
        this.commit('Add drawing', () => this.drawings.push(d));
        return d;
    }

    update(id: string, patch: { style?: Partial<DrawingStyle>; points?: Anchor[]; locked?: boolean; visible?: boolean }): void {
        this.commit('Edit drawing', () => {
            const d = this.find(id);
            if (!d) return;
            if (patch.style) {
                Object.assign(d.style, patch.style);
                this.defaults[d.type] = { ...this.defaults[d.type], ...patch.style, text: undefined };
            }
            if (patch.points) d.points = patch.points.map((p) => ({ ...p }));
            if (patch.locked !== undefined) d.locked = patch.locked;
            if (patch.visible !== undefined) d.visible = patch.visible;
        });
    }

    remove(id: string): void {
        this.commit('Delete drawing', () => {
            this.drawings = this.drawings.filter((d) => d.id !== id);
            if (this.selectedId === id) this.select(null);
        });
    }

    deleteAll(): void {
        this.commit('Remove all drawings', () => {
            this.drawings = [];
            this.select(null);
        });
    }

    setAllLocked(locked: boolean): void {
        this.commit(locked ? 'Lock drawings' : 'Unlock drawings', () => this.drawings.forEach((d) => (d.locked = locked)));
    }

    setAllVisible(visible: boolean): void {
        this.commit(visible ? 'Show drawings' : 'Hide drawings', () => this.drawings.forEach((d) => (d.visible = visible)));
    }

    clone(id: string): Drawing | null {
        const d = this.find(id);
        if (!d) return null;
        const interval = this.chart.timeAxis.intervalSeconds;
        const copy: Drawing = { ...structuredClone(d), id: newId(), points: d.points.map((p) => ({ ...p, time: p.time + interval * 5 })) };
        this.commit('Clone drawing', () => this.drawings.push(copy));
        this.select(copy.id);
        return copy;
    }

    bringToFront(id: string): void {
        this.commit('Bring to front', () => {
            const d = this.find(id);
            if (!d) return;
            this.drawings = [...this.drawings.filter((x) => x !== d), d];
        });
    }

    select(id: string | null): void {
        if (this.selectedId === id) return;
        this.selectedId = id;
        this.emit('select', this.selected);
        this.chart.invalidate();
    }

    toJSON(): Drawing[] {
        return structuredClone(this.drawings);
    }

    load(drawings: Drawing[]): void {
        this.replace(structuredClone(drawings), true);
    }

    undo(): boolean {
        return this.history.undo();
    }

    redo(): boolean {
        return this.history.redo();
    }

    destroy(): void {
        this.detach();
        this.unsub.forEach((u) => u());
        for (const [pane, prim] of this.layers) pane.removeLayer(prim);
        this.layers.clear();
        super.clear();
    }

    // ---------- internals ----------

    private find(id: string): Drawing | undefined {
        return this.drawings.find((d) => d.id === id);
    }

    private make(tool: ToolDef, points: Anchor[], pane: number): Drawing {
        return {
            id: newId(),
            type: tool.type,
            pane,
            points: points.map((p) => ({ ...p })),
            style: { color: '#2962ff', lineWidth: 2, lineStyle: 'solid', ...tool.style, ...this.defaults[tool.type] },
            locked: false,
            visible: true,
        };
    }

    private replace(state: Drawing[], clearHistory: boolean): void {
        this.drawings = state;
        if (clearHistory) this.history.clear();
        if (this.selectedId && !this.find(this.selectedId)) this.select(null);
        this.syncPrimitives();
        this.emit('change', this.drawings);
        this.chart.invalidate();
    }

    /** Applies a change and records it for undo. */
    private commit(label: string, fn: () => void): void {
        const before = structuredClone(this.drawings);
        fn();
        this.history.push(label, before, this.drawings);
        this.syncPrimitives();
        this.emit('change', this.drawings);
        this.chart.invalidate();
    }

    private syncPrimitives(): void {
        const panes = this.chart.panes;
        for (const [pane, prim] of this.layers) {
            if (!panes.includes(pane)) this.layers.delete(pane);
            else if (!this.drawings.some((d) => this.paneOf(d) === pane)) {
                pane.removeLayer(prim);
                this.layers.delete(pane);
            }
        }
        for (const d of this.drawings) {
            const pane = this.paneOf(d);
            if (pane && !this.layers.has(pane)) {
                const prim = this.primitiveFor(pane);
                this.layers.set(pane, prim);
                pane.addLayer(prim);
            }
        }
        if (this.placing) {
            const pane = this.paneOf(this.placing);
            if (pane && !this.layers.has(pane)) {
                const prim = this.primitiveFor(pane);
                this.layers.set(pane, prim);
                pane.addLayer(prim);
            }
        }
    }

    private paneOf(d: Drawing): Pane | undefined {
        return this.chart.panes[d.pane];
    }

    private primitiveFor(pane: Pane): PaneLayer {
        return {
            draw: (v) => {
                for (const d of this.drawings) if (d.visible && this.paneOf(d) === pane && d !== this.dragged()) this.drawOne(d, v, false);
            },
            drawOverlay: (v) => {
                const live = this.dragged() ?? this.placing;
                if (live && this.paneOf(live) === pane) this.drawOne(live, v, true);
                const sel = this.selected;
                for (const d of [sel, this.hoverId ? this.find(this.hoverId) : null]) {
                    if (d && d.visible && this.paneOf(d) === pane && d !== live) this.drawHandles(d, v, d === sel);
                }
                if (live && this.paneOf(live) === pane) this.drawHandles(live, v, true);
            },
            axisLabels: () => {
                const out: { price: number; background: string; color?: string }[] = [];
                for (const d of this.drawings) {
                    if (!d.visible || this.paneOf(d) !== pane) continue;
                    const tool = TOOL_BY_TYPE[d.type];
                    for (const price of tool?.axisPrices?.(d, d.id === this.selectedId) ?? []) out.push({ price, background: d.style.color, color: '#ffffff' });
                }
                return out;
            },
        };
    }

    private dragged(): Drawing | null {
        return this.drag?.drawing ?? null;
    }

    private toPt(a: Anchor, v: { ps: PaneView['ps'] }): Pt {
        return { x: this.chart.timeToX(a.time), y: v.ps.priceToY(a.price) };
    }

    private context(d: Drawing, v: PaneView, selected: boolean): DrawContext {
        const ts = this.chart.timeAxis;
        return {
            ctx: v.ctx,
            pts: d.points.map((p) => this.toPt(p, v)),
            d,
            width: v.width,
            top: v.top,
            bottom: v.bottom,
            theme: v.theme,
            selected,
            hovered: d.id === this.hoverId,
            priceAt: (y) => v.ps.yToPrice(y),
            formatPrice: (p) => v.ps.format(p),
            barsBetween: (a, b) => Math.abs(ts.indexOfTime(b.time) - ts.indexOfTime(a.time)),
            formatDuration,
            xOfTime: (t: Time) => this.chart.timeToX(t),
            yOfPrice: (p) => v.ps.priceToY(p),
            bars: (from, to) => this.barsIn(from, to),
        };
    }

    /** Bars of the main series between two times (binary search, so tools can ask on every frame). */
    private barsIn(from: Time, to: Time): ToolBar[] {
        const data = this.chart.getMainSeries()?.getData() ?? [];
        let lo = 0;
        let hi = data.length;
        while (lo < hi) {
            const m = (lo + hi) >> 1;
            if (data[m].time < from) lo = m + 1;
            else hi = m;
        }
        const out: ToolBar[] = [];
        for (let i = lo; i < data.length && data[i].time <= to; i++) {
            const b = data[i] as { time: Time; open?: number; high?: number; low?: number; close?: number; value?: number; volume?: number };
            const close = b.close ?? b.value;
            if (close === undefined) continue;
            out.push({ time: b.time, open: b.open ?? close, high: b.high ?? close, low: b.low ?? close, close, volume: b.volume ?? 0 });
        }
        return out;
    }

    private drawOne(d: Drawing, v: PaneView, selected: boolean): void {
        const tool = TOOL_BY_TYPE[d.type];
        if (!tool) return;
        v.ctx.save();
        try {
            tool.draw(this.context(d, v, selected || d.id === this.selectedId));
        } finally {
            v.ctx.restore();
        }
    }

    private drawHandles(d: Drawing, v: PaneView, selected: boolean): void {
        if (TOOL_BY_TYPE[d.type]?.points === 0) return;
        const ctx = v.ctx;
        ctx.save();
        for (const a of d.points) {
            const p = this.toPt(a, v);
            ctx.beginPath();
            ctx.arc(p.x, p.y, HANDLE, 0, Math.PI * 2);
            ctx.fillStyle = selected ? v.theme.background : d.style.color;
            ctx.strokeStyle = d.style.color;
            ctx.lineWidth = 1.5;
            ctx.fill();
            ctx.stroke();
        }
        ctx.restore();
    }

    private viewFor(pane: Pane): { ps: Pane['priceAxis']; width: number; top: number; bottom: number } {
        return { ps: pane.priceAxis, width: this.chart.plotWidth, top: pane.top, bottom: pane.top + pane.height };
    }

    /** Hit test: the topmost drawing under the pointer, and the handle index if on one. */
    /** The drawing under the pointer (and the handle index when on one). */
    drawingAt(p: ChartPointer): { drawing: Drawing; handle: number } | null {
        if (!p.pane) return null;
        const v = this.viewFor(p.pane);
        const y = p.y;
        for (let i = this.drawings.length - 1; i >= 0; i--) {
            const d = this.drawings[i];
            if (!d.visible || this.paneOf(d) !== p.pane) continue;
            const tool = TOOL_BY_TYPE[d.type];
            if (!tool) continue;
            if (tool.points !== 0) {
                const handle = d.points.findIndex((a) => {
                    const q = this.toPt(a, v);
                    return Math.hypot(q.x - p.x, q.y - y) <= HANDLE + 3;
                });
                if (handle >= 0 && (d.id === this.selectedId || d.id === this.hoverId)) return { drawing: d, handle };
            }
            const ctx = this.measureCtx();
            const c: DrawContext = {
                ...this.context(d, { ...v, ctx, theme: this.chart.options.theme } as unknown as PaneView, false),
            };
            if (tool.hit(c, p.x, y) <= HIT) return { drawing: d, handle: -1 };
        }
        return null;
    }

    private measure: CanvasRenderingContext2D | null = null;
    private measureCtx(): CanvasRenderingContext2D {
        if (!this.measure) this.measure = document.createElement('canvas').getContext('2d');
        return this.measure as CanvasRenderingContext2D;
    }

    /** Pointer position as an anchor, snapped to the bar and (with the magnet) to its OHLC. */
    private anchorAt(p: ChartPointer, snap = true): Anchor {
        const ts = this.chart.timeAxis;
        const index = Math.round(p.index);
        let price = p.price;
        const mode = p.ctrl ? (this.magnet === 'off' ? 'strong' : 'off') : this.magnet;
        const main = this.chart.getMainSeries();
        if (snap && mode !== 'off' && main && p.pane === this.chart.mainPane) {
            const bar = main.at(index);
            if (bar && 'open' in bar) {
                const ps = p.pane.priceAxis;
                let best = price;
                let bestDist = Infinity;
                for (const v of [bar.open, bar.high, bar.low, bar.close]) {
                    const dist = Math.abs(ps.priceToY(v) - p.y);
                    if (dist < bestDist) {
                        bestDist = dist;
                        best = v;
                    }
                }
                if (mode === 'strong' || bestDist < 20) price = best;
            }
        }
        return { time: ts.timeOfIndex(index), price };
    }

    private paneIndex(p: ChartPointer): number {
        return p.pane ? this.chart.panes.indexOf(p.pane) : 0;
    }

    private cancelPlacing(): void {
        if (this.placing) {
            this.placing = null;
            this.syncPrimitives();
            this.chart.invalidate();
        }
    }

    /** Ends a drawing with any number of points (polyline, path): double-click or Enter. */
    private finishOpen(): boolean {
        const d = this.placing;
        if (!d || TOOL_BY_TYPE[d.type]?.points !== Infinity) return false;
        // The last point follows the pointer, and a double-click adds the same spot twice.
        const pts = d.points.filter((a, i) => i === 0 || a.time !== d.points[i - 1].time || a.price !== d.points[i - 1].price);
        if (pts.length < 2) {
            this.cancelPlacing();
            return true;
        }
        d.points = pts;
        this.drag = null;
        this.finish(d, structuredClone(this.drawings));
        return true;
    }

    private finish(d: Drawing, before: Drawing[]): void {
        const tool = TOOL_BY_TYPE[d.type];
        if (tool?.complete) d.points = tool.complete(d.points, { interval: this.chart.timeAxis.intervalSeconds });
        this.drawings.push(d);
        this.history.push('Add drawing', before, this.drawings);
        this.placing = null;
        this.syncPrimitives();
        this.select(d.id);
        this.emit('change', this.drawings);
        if (!this.stayInDrawingMode) this.setTool(null);
        this.chart.invalidate();
    }

    private onDown(p: ChartPointer): boolean {
        if (p.button !== 0 || !p.pane) return false;
        if (this.tool) {
            const tool = this.tool;
            const before = structuredClone(this.drawings);
            const a = this.anchorAt(p);
            if (tool.points === 0) {
                const d = this.make(tool, [a], this.paneIndex(p));
                this.drag = { kind: 'create', drawing: d, before };
                this.syncTemp(d);
                return true;
            }
            if (this.placing) {
                this.placing.points[this.placing.points.length - 1] = a;
                if (this.placing.points.length >= tool.points) {
                    this.finish(this.placing, before);
                } else {
                    this.placing.points.push({ ...a });
                }
                this.chart.invalidateOverlay();
                return true;
            }
            const d = this.make(tool, [a], this.paneIndex(p));
            if (tool.points === 1) {
                this.finish(d, before);
                return true;
            }
            d.points.push({ ...a });
            // Dragging places the second point; releasing far from the start finishes 2-point tools.
            this.placing = d;
            this.drag = { kind: 'create', drawing: d, before };
            this.syncPrimitives();
            this.chart.invalidateOverlay();
            return true;
        }
        const hit = this.drawingAt(p);
        if (!hit) {
            this.select(null);
            return false;
        }
        this.select(hit.drawing.id);
        if (hit.drawing.locked) return true;
        const before = structuredClone(this.drawings);
        if (hit.handle >= 0) this.drag = { kind: 'handle', drawing: hit.drawing, handle: hit.handle, before };
        else
            this.drag = {
                kind: 'move',
                drawing: hit.drawing,
                startIndex: this.chart.timeAxis.xToIndex(p.x),
                startPrice: p.price,
                orig: hit.drawing.points.map((a) => ({ ...a })),
                before,
            };
        this.chart.invalidate();
        return true;
    }

    private syncTemp(d: Drawing): void {
        const pane = this.paneOf(d);
        if (pane && !this.layers.has(pane)) {
            const prim = this.primitiveFor(pane);
            this.layers.set(pane, prim);
            pane.addLayer(prim);
        }
    }

    private onMove(p: ChartPointer, dragging: boolean): void {
        const drag = this.drag;
        if (this.placing && !(drag && drag.kind === 'create' && TOOL_BY_TYPE[drag.drawing.type]?.points === 0)) {
            this.placing.points[this.placing.points.length - 1] = this.anchorAt(p);
            this.chart.invalidateOverlay();
            return;
        }
        if (!drag || !dragging) {
            const hit = this.tool ? null : this.drawingAt(p);
            const id = hit?.drawing.id ?? null;
            if (id !== this.hoverId) {
                this.hoverId = id;
                this.chart.invalidate();
            }
            return;
        }
        const ts = this.chart.timeAxis;
        if (drag.kind === 'create') {
            drag.drawing.points.push(this.anchorAt(p, false));
        } else if (drag.kind === 'handle') {
            const a = this.anchorAt(p);
            const d = drag.drawing;
            // Position tools: target/stop keep the entry time, the end point keeps the entry price.
            if (d.type === 'longPosition' || d.type === 'shortPosition') {
                if (drag.handle === 1 || drag.handle === 2) d.points[drag.handle] = { time: d.points[0].time, price: a.price };
                else if (drag.handle === 3) d.points[3] = { time: a.time, price: d.points[0].price };
                else {
                    // Moving the entry keeps target and stop at the same distance.
                    const dp = a.price - d.points[0].price;
                    const dt = ts.indexOfTime(a.time) - ts.indexOfTime(d.points[0].time);
                    d.points = d.points.map((q) => ({ time: ts.timeOfIndex(ts.indexOfTime(q.time) + dt), price: q.price + dp }));
                }
            } else d.points[drag.handle] = a;
        } else {
            const di = Math.round(ts.xToIndex(p.x) - drag.startIndex);
            const dp = p.price - drag.startPrice;
            drag.drawing.points = drag.orig.map((a) => ({ time: ts.timeOfIndex(ts.indexOfTime(a.time) + di), price: a.price + dp }));
        }
        this.chart.invalidate();
    }

    private onUp(p: ChartPointer): void {
        const drag = this.drag;
        this.drag = null;
        if (!drag) return;
        if (drag.kind === 'create') {
            const tool = TOOL_BY_TYPE[drag.drawing.type];
            if (tool?.points === 0) {
                if (drag.drawing.points.length > 1) this.finish(drag.drawing, drag.before);
                return;
            }
            // Click-click: keep placing. Drag-release (moved > 5 px) on a 2-point tool: finish now.
            const d = drag.drawing;
            if (tool?.points === 2 && d.points.length === 2) {
                const v = p.pane ? this.viewFor(p.pane) : null;
                if (v) {
                    const a = this.toPt(d.points[0], v);
                    if (Math.hypot(a.x - p.x, a.y - p.y) > 5) {
                        d.points[1] = this.anchorAt(p);
                        this.finish(d, drag.before);
                    }
                }
            }
            return;
        }
        this.history.push(drag.kind === 'move' ? 'Move drawing' : 'Edit drawing', drag.before, this.drawings);
        this.emit('change', this.drawings);
        this.chart.invalidate();
    }

    private cursor(p: ChartPointer): string | undefined {
        if (this.tool || this.placing) return 'crosshair';
        if (this.drag) return this.drag.kind === 'move' ? 'grabbing' : 'pointer';
        const hit = this.drawingAt(p);
        if (!hit) return undefined;
        if (hit.drawing.locked) return 'default';
        return hit.handle >= 0 ? 'pointer' : 'move';
    }

    private onDoubleClick(p: ChartPointer): boolean {
        if (this.placing) {
            this.finishOpen();
            return true;
        }
        const hit = this.drawingAt(p);
        if (!hit) return false;
        this.select(hit.drawing.id);
        this.emit('edit', hit.drawing);
        return true;
    }

    private onKey(e: KeyboardEvent): boolean {
        const mod = e.ctrlKey || e.metaKey;
        if (e.key === 'Escape') {
            if (this.placing || this.tool) {
                this.cancelPlacing();
                this.setTool(null);
                return true;
            }
            if (this.selectedId) {
                this.select(null);
                return true;
            }
            return false;
        }
        if (e.key === 'Enter' && this.placing) return this.finishOpen();
        if ((e.key === 'Delete' || e.key === 'Backspace') && this.selectedId) {
            this.remove(this.selectedId);
            return true;
        }
        if (mod && e.key.toLowerCase() === 'z') return e.shiftKey ? this.redo() : this.undo();
        if (mod && e.key.toLowerCase() === 'y') return this.redo();
        return false;
    }
}

export { formatPrice };
