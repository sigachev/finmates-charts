import { INDICATORS, type IndicatorDefinition } from '@finmates/charts-indicators';
import { TOOLS } from '@finmates/charts-drawings';
import { CHART_TYPES } from '../../react/src/chartTypes';
import { CHART_FEATURES } from '../../react/src/features';
import { EXAMPLES, type Example } from './examples';

/**
 * Everything the MCP server can tell an agent, read from the library's own catalogs so it can't drift from
 * the code. Built once by `npm run build -w @finmates/charts-mcp` and embedded in server.mjs.
 */
export interface Catalog {
    indicators: IndicatorInfo[];
    drawingTools: { type: string; name: string; group: string; clicks: string }[];
    chartTypes: { type: string; label: string; group: string }[];
    features: { id: string; label: string; covers: string }[];
    guide: { id: string; title: string; text: string }[];
    examples: Example[];
}

export interface IndicatorInfo {
    id: string;
    name: string;
    shortName: string;
    category: string;
    /** 'price' = drawn over the candles; 'own pane' = below them. */
    drawnOn: 'price' | 'own pane';
    inputs: { id: string; label: string; type: string; default: number | string | boolean; min?: number; max?: number; options?: string[] }[];
    plots: { id: string; title: string; kind: string }[];
    levels?: { value: number; title: string }[];
    range?: { min: number; max: number };
}

function indicator(def: IndicatorDefinition): IndicatorInfo {
    return {
        id: def.id,
        name: def.name,
        shortName: def.shortName,
        category: def.category,
        drawnOn: def.overlay ? 'price' : 'own pane',
        inputs: def.inputs.map((i) => ({
            id: i.id,
            label: i.label,
            type: i.type,
            default: i.default,
            ...(i.min !== undefined ? { min: i.min } : {}),
            ...(i.max !== undefined ? { max: i.max } : {}),
            ...(i.options ? { options: i.options } : {}),
        })),
        plots: def.plots.map((p) => ({ id: p.id, title: p.title, kind: p.kind })),
        ...(def.levels?.length ? { levels: def.levels.map((l) => ({ value: l.value, title: l.title })) } : {}),
        ...(def.range ? { range: def.range } : {}),
    };
}

const clicks = (n: number) => (n === 0 ? 'freehand: press and draw' : n === Infinity ? 'any number of clicks, ended by a double-click or Enter' : n === 1 ? '1 click' : `${n} clicks`);

const slug = (title: string) =>
    title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');

/** The sections of AGENTS.md (split at its "## " headings). */
export function guideSections(markdown: string): Catalog['guide'] {
    const parts = markdown.split(/^## /m).slice(1);
    return parts.map((part) => {
        const end = part.indexOf('\n');
        const title = part.slice(0, end).trim();
        return { id: slug(title), title, text: part.slice(end + 1).trim() };
    });
}

export function buildCatalog(agentsMd: string): Catalog {
    return {
        indicators: INDICATORS.map(indicator),
        drawingTools: TOOLS.map((t) => ({ type: t.type, name: t.name, group: t.group, clicks: clicks(t.points) })),
        chartTypes: CHART_TYPES.map((c) => ({ type: c.type, label: c.label, group: c.group })),
        features: CHART_FEATURES.map((f) => ({ ...f })),
        guide: guideSections(agentsMd),
        examples: EXAMPLES,
    };
}
