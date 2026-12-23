import type { Catalog, IndicatorInfo } from './catalog';

/**
 * The Model Context Protocol over JSON-RPC, as much of it as a read-only catalog needs: the initialize
 * handshake, ping, tools/list and tools/call. One message in, one message (or none) out; no state.
 */
export const SERVER = { name: 'finmates-charts', version: '0.1.0' };
/** Handshake-based revisions this server speaks, newest first. */
export const PROTOCOLS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];

export interface Message {
    jsonrpc?: string;
    id?: string | number | null;
    method?: string;
    params?: Record<string, unknown>;
}

interface Tool {
    name: string;
    title: string;
    description: string;
    inputSchema: { type: 'object'; properties: Record<string, unknown>; required?: string[]; additionalProperties: false };
    run(args: Record<string, unknown>, c: Catalog): string;
}

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const has = (text: string, q: string) => text.toLowerCase().includes(q.toLowerCase());

class NotFound extends Error {}

function inputLine(i: IndicatorInfo['inputs'][number]): string {
    const limits = [i.min !== undefined ? `min ${i.min}` : '', i.max !== undefined ? `max ${i.max}` : '', i.options ? `one of ${i.options.join(', ')}` : ''].filter(Boolean).join(', ');
    return `- \`${i.id}\` (${i.type}, default ${JSON.stringify(i.default)}${limits ? `, ${limits}` : ''}): ${i.label}`;
}

function indicatorPage(i: IndicatorInfo): string {
    const defaults = Object.fromEntries(i.inputs.map((x) => [x.id, x.default]));
    return [
        `# ${i.name} (\`${i.id}\`)`,
        `Category: ${i.category}. Drawn on: ${i.drawnOn}. Legend name: ${i.shortName}.`,
        i.inputs.length ? `## Inputs\n${i.inputs.map(inputLine).join('\n')}` : '## Inputs\nNone.',
        `## Lines it draws\n${i.plots.map((p) => `- \`${p.id}\` (${p.kind}): ${p.title}`).join('\n')}`,
        i.levels ? `## Fixed levels\n${i.levels.map((l) => `- ${l.value}: ${l.title}`).join('\n')}` : '',
        i.range ? `Scale: fixed from ${i.range.min} to ${i.range.max}.` : '',
        [
            '## Use it',
            '```tsx',
            `indicators.add('${i.id}', ${JSON.stringify(defaults)}); // with an IndicatorManager`,
            `<FinmatesChart defaultIndicators={[{ type: '${i.id}', inputs: ${JSON.stringify(defaults)} }]} />`,
            '```',
        ].join('\n'),
    ]
        .filter(Boolean)
        .join('\n\n');
}

function byGroup<T>(items: T[], group: (x: T) => string, line: (x: T) => string): string {
    const groups = new Map<string, T[]>();
    for (const x of items) groups.set(group(x), [...(groups.get(group(x)) ?? []), x]);
    return [...groups].map(([g, list]) => `## ${g} (${list.length})\n${list.map(line).join('\n')}`).join('\n\n');
}

export const TOOLS: Tool[] = [
    {
        name: 'list_indicators',
        title: 'List indicators',
        description: 'The technical indicators built into Finmates Charts, with their ids. Optionally only one category (Trend, Momentum, Volatility, Volume, Moving averages, Other) or the ones matching a word.',
        inputSchema: { type: 'object', properties: { category: { type: 'string' }, query: { type: 'string', description: 'Part of a name or id, e.g. "average" or "rsi".' } }, additionalProperties: false },
        run(args, c) {
            const category = str(args.category), q = str(args.query);
            const list = c.indicators.filter((i) => (!category || same(i.category, category)) && (!q || has(`${i.id} ${i.name} ${i.shortName}`, q)));
            if (!list.length) return 'No indicator matches. Call list_indicators without arguments to see all of them.';
            return `${list.length} of ${c.indicators.length} indicators. Call get_indicator with an id for its inputs.\n\n` + byGroup(list, (i) => i.category, (i) => `- \`${i.id}\`: ${i.name} (${i.drawnOn})`);
        },
    },
    {
        name: 'get_indicator',
        title: 'Indicator details',
        description: 'Inputs with defaults and limits, the lines it draws, and how to add one indicator to a chart.',
        inputSchema: { type: 'object', properties: { id: { type: 'string', description: 'An id from list_indicators, e.g. "rsi".' } }, required: ['id'], additionalProperties: false },
        run(args, c) {
            const id = str(args.id);
            const found = c.indicators.find((i) => same(i.id, id)) ?? c.indicators.find((i) => same(i.shortName, id) || same(i.name, id));
            if (!found) throw new NotFound(`There is no indicator "${id}". Ids: ${c.indicators.map((i) => i.id).join(', ')}.`);
            return indicatorPage(found);
        },
    },
    {
        name: 'list_drawing_tools',
        title: 'List drawing tools',
        description: 'The drawing tools (lines, channels, pitchforks, Fibonacci, Gann, chart patterns, shapes, measures, positions, notes) with the type to pass to DrawingManager. Optionally only one group or the ones matching a word.',
        inputSchema: { type: 'object', properties: { group: { type: 'string', description: 'E.g. "Patterns" or "Fibonacci".' }, query: { type: 'string' } }, additionalProperties: false },
        run(args, c) {
            const group = str(args.group), q = str(args.query);
            const list = c.drawingTools.filter((t) => (!group || same(t.group, group)) && (!q || has(`${t.type} ${t.name}`, q)));
            if (!list.length) return `No drawing tool matches. Groups: ${[...new Set(c.drawingTools.map((t) => t.group))].join(', ')}.`;
            return (
                `${list.length} of ${c.drawingTools.length} drawing tools. \`drawings.setTool(type)\` lets the user place one; \`drawings.add(type, [{ time, price }, ...])\` places it from code.\n\n` +
                byGroup(list, (t) => t.group, (t) => `- \`${t.type}\`: ${t.name} (${t.clicks})`)
            );
        },
    },
    {
        name: 'list_chart_types',
        title: 'List chart types',
        description: 'The chart types of the main series (candles, bars, lines, Renko, Kagi...), with the value for the chartType prop.',
        inputSchema: { type: 'object', properties: {}, additionalProperties: false },
        run(_args, c) {
            return `${c.chartTypes.length} chart types. Use the type as \`chartType\` on <FinmatesChart> or \`pane.newSeries(type)\`.\n\n` + byGroup(c.chartTypes, (t) => (t.group === 'Time' ? 'One bar per time step' : 'Price action (not time based)'), (t) => `- \`${t.type}\`: ${t.label}`);
        },
    },
    {
        name: 'list_features',
        title: 'List the parts an app can hide',
        description: 'The parts of <FinmatesChart> that can be turned off one by one with the features prop (toolbar buttons, drawing tools, legend, right-click menu...).',
        inputSchema: { type: 'object', properties: {}, additionalProperties: false },
        run(_args, c) {
            return 'Everything is shown unless turned off: `<FinmatesChart features={{ themeSwitch: false, replay: false }} />`.\n\n' + c.features.map((f) => `- \`${f.id}\` (${f.label}): ${f.covers}`).join('\n');
        },
    },
    {
        name: 'get_guide',
        title: 'Read the developer guide',
        description: 'How the library is built and used: packages, which component to pick, the datafeed, the React component and its props, the engine without React, drawing a custom layer, adding indicators / drawing tools / chart types, rules, commands, common mistakes. Without a topic it lists the topics.',
        inputSchema: { type: 'object', properties: { topic: { type: 'string', description: 'A topic id from the list, or a word to look for.' } }, additionalProperties: false },
        run(args, c) {
            const topic = str(args.topic);
            if (!topic) return 'Topics of the guide (call get_guide with one):\n\n' + c.guide.map((g) => `- \`${g.id}\`: ${g.title}`).join('\n');
            const found = c.guide.find((g) => same(g.id, topic) || same(g.title, topic)) ?? c.guide.find((g) => has(g.title, topic));
            if (found) return `# ${found.title}\n\n${found.text}`;
            const mentions = c.guide.filter((g) => has(g.text, topic));
            if (!mentions.length) throw new NotFound(`Nothing in the guide about "${topic}". Topics: ${c.guide.map((g) => g.id).join(', ')}.`);
            return mentions.map((g) => `# ${g.title}\n\n${g.text}`).join('\n\n');
        },
    },
    {
        name: 'get_example',
        title: 'Get example code',
        description: 'Working code to start from: a full chart, the simple view, hiding parts, a plain time chart with marks, a sparkline, alerts and signals, sharing, a custom indicator, a custom layer, the engine without React. Without a name it lists the examples.',
        inputSchema: { type: 'object', properties: { name: { type: 'string', description: 'An example id from the list.' } }, additionalProperties: false },
        run(args, c) {
            const name = str(args.name);
            if (!name) return 'Examples (call get_example with one):\n\n' + c.examples.map((e) => `- \`${e.id}\`: ${e.title}. ${e.about}`).join('\n');
            const found = c.examples.find((e) => same(e.id, name)) ?? c.examples.find((e) => has(`${e.id} ${e.title} ${e.about}`, name));
            if (!found) throw new NotFound(`There is no example "${name}". Examples: ${c.examples.map((e) => e.id).join(', ')}.`);
            return `# ${found.title}\n\n${found.about}\n\n\`\`\`tsx\n${found.code}\n\`\`\``;
        },
    },
    {
        name: 'search',
        title: 'Search everything',
        description: 'Looks for a word in indicators, drawing tools, chart types, hideable parts, the guide and the examples, and says which tool gives the details.',
        inputSchema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'], additionalProperties: false },
        run(args, c) {
            const q = str(args.query);
            if (q.length < 2) throw new NotFound('Give at least two letters to search for.');
            const out: string[] = [];
            const add = (title: string, lines: string[]) => lines.length && out.push(`## ${title}\n${lines.slice(0, 12).join('\n')}`);
            add('Indicators (get_indicator)', c.indicators.filter((i) => has(`${i.id} ${i.name} ${i.shortName} ${i.category}`, q)).map((i) => `- \`${i.id}\`: ${i.name}`));
            add('Drawing tools (list_drawing_tools)', c.drawingTools.filter((t) => has(`${t.type} ${t.name} ${t.group}`, q)).map((t) => `- \`${t.type}\`: ${t.name} (${t.group})`));
            add('Chart types (list_chart_types)', c.chartTypes.filter((t) => has(`${t.type} ${t.label}`, q)).map((t) => `- \`${t.type}\`: ${t.label}`));
            add('Parts an app can hide (list_features)', c.features.filter((f) => has(`${f.id} ${f.label} ${f.covers}`, q)).map((f) => `- \`${f.id}\`: ${f.label}`));
            add('Guide (get_guide)', c.guide.filter((g) => has(`${g.title} ${g.text}`, q)).map((g) => `- \`${g.id}\`: ${g.title}`));
            add('Examples (get_example)', c.examples.filter((e) => has(`${e.id} ${e.title} ${e.about} ${e.code}`, q)).map((e) => `- \`${e.id}\`: ${e.title}`));
            return out.length ? out.join('\n\n') : `Nothing matches "${q}".`;
        },
    },
];

export const INSTRUCTIONS =
    'Finmates Charts is a financial chart library for the web (TypeScript, canvas, React component). Use these tools to see what it has before writing code with it: ' +
    'list_indicators / get_indicator, list_drawing_tools, list_chart_types, list_features, get_guide and get_example. Times are Unix seconds. Everything in the library is free.';

const error = (id: Message['id'], code: number, message: string) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });
const result = (id: Message['id'], value: unknown) => ({ jsonrpc: '2.0', id, result: value });

/** Answers one message. Notifications (no id) get no answer. */
export function handle(message: unknown, catalog: Catalog): object | null {
    if (!message || typeof message !== 'object' || Array.isArray(message)) return error(null, -32600, 'Invalid request');
    const m = message as Message;
    const isRequest = m.id !== undefined && m.id !== null;
    if (typeof m.method !== 'string') return isRequest ? error(m.id, -32600, 'Invalid request') : null;
    if (!isRequest) return null;
    switch (m.method) {
        case 'initialize': {
            const asked = str(m.params?.protocolVersion);
            return result(m.id, {
                protocolVersion: PROTOCOLS.includes(asked) ? asked : PROTOCOLS[0],
                capabilities: { tools: {} },
                serverInfo: SERVER,
                instructions: INSTRUCTIONS,
            });
        }
        case 'ping':
            return result(m.id, {});
        case 'tools/list':
            return result(m.id, {
                tools: TOOLS.map((t) => ({ name: t.name, title: t.title, description: t.description, inputSchema: t.inputSchema, annotations: { readOnlyHint: true, openWorldHint: false } })),
            });
        case 'tools/call': {
            const tool = TOOLS.find((t) => t.name === m.params?.name);
            if (!tool) return error(m.id, -32602, `Unknown tool: ${String(m.params?.name)}`);
            const args = m.params?.arguments;
            try {
                const text = tool.run(args && typeof args === 'object' && !Array.isArray(args) ? (args as Record<string, unknown>) : {}, catalog);
                return result(m.id, { content: [{ type: 'text', text }] });
            } catch (e) {
                const text = e instanceof NotFound ? e.message : 'The tool failed.';
                return result(m.id, { content: [{ type: 'text', text }], isError: true });
            }
        }
        default:
            return error(m.id, -32601, `Method not found: ${m.method}`);
    }
}
