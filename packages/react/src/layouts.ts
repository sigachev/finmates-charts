import type { IndicatorState } from '@finmates/charts-indicators';
import type { ChartState } from './state';

export interface LayoutInfo {
    id: string;
    name: string;
    symbol?: string;
    updatedAt: number;
}

/**
 * Where named chart layouts are saved. Implement it against your API to keep layouts per user on the
 * server; `localLayoutStore` keeps them in this browser.
 */
export interface LayoutStore {
    list(): Promise<LayoutInfo[]>;
    load(id: string): Promise<ChartState>;
    /** Creates a layout, or replaces it when `id` is given. */
    save(name: string, state: ChartState, id?: string): Promise<LayoutInfo>;
    remove(id: string): Promise<void>;
}

export function localLayoutStore(key = 'finmates-charts-layouts'): LayoutStore {
    const read = (): Record<string, { info: LayoutInfo; state: ChartState }> => {
        try {
            return JSON.parse(localStorage.getItem(key) ?? '{}');
        } catch {
            return {};
        }
    };
    const write = (all: Record<string, { info: LayoutInfo; state: ChartState }>) => localStorage.setItem(key, JSON.stringify(all));
    return {
        async list() {
            return Object.values(read())
                .map((x) => x.info)
                .sort((a, b) => b.updatedAt - a.updatedAt);
        },
        async load(id) {
            const hit = read()[id];
            if (!hit) throw new Error('Layout not found');
            return hit.state;
        },
        async save(name, state, id) {
            const all = read();
            const info: LayoutInfo = { id: id ?? `l${Date.now().toString(36)}`, name, symbol: state.symbol, updatedAt: Date.now() };
            all[info.id] = { info, state };
            write(all);
            return info;
        },
        async remove(id) {
            const all = read();
            delete all[id];
            write(all);
        },
    };
}

/** A named set of indicators with their settings, to put on any chart in one click. */
export interface IndicatorSet {
    id: string;
    name: string;
    indicators: IndicatorState[];
}

/** Where indicator sets are saved. Implement it against your API to keep them per user; the default keeps them in this browser. */
export interface IndicatorSetStore {
    list(): Promise<IndicatorSet[]>;
    save(name: string, indicators: IndicatorState[]): Promise<IndicatorSet>;
    remove(id: string): Promise<void>;
}

export function localIndicatorSetStore(key = 'finmates-charts-indicator-sets'): IndicatorSetStore {
    const read = (): IndicatorSet[] => {
        try {
            const v = JSON.parse(localStorage.getItem(key) ?? '[]');
            return Array.isArray(v) ? v : [];
        } catch {
            return [];
        }
    };
    return {
        async list() {
            return read();
        },
        async save(name, indicators) {
            const all = read().filter((s) => s.name !== name);
            const set: IndicatorSet = { id: `s${Date.now().toString(36)}`, name, indicators };
            localStorage.setItem(key, JSON.stringify([set, ...all].slice(0, 50)));
            return set;
        },
        async remove(id) {
            localStorage.setItem(key, JSON.stringify(read().filter((s) => s.id !== id)));
        },
    };
}
