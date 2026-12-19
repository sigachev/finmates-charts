import type { ChartState } from './FinmatesChart';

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
