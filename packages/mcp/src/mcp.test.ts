import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildCatalog, guideSections } from './catalog';
import { handle, PROTOCOLS, TOOLS } from './protocol';

const root = resolve(__dirname, '../../..');
const catalog = buildCatalog(readFileSync(resolve(root, 'AGENTS.md'), 'utf8'));
const call = (name: string, args: Record<string, unknown> = {}) =>
    handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }, catalog) as { result: { content: { text: string }[]; isError?: boolean } };
const text = (name: string, args: Record<string, unknown> = {}) => call(name, args).result.content[0].text;

describe('the catalog comes from the library itself', () => {
    it('has every indicator, drawing tool, chart type and hideable part', () => {
        expect(catalog.indicators).toHaveLength(33);
        expect(catalog.drawingTools).toHaveLength(62);
        expect(catalog.chartTypes).toHaveLength(19);
        expect(catalog.features).toHaveLength(24);
        expect(catalog.indicators.find((i) => i.id === 'rsi')).toMatchObject({ category: 'Momentum', drawnOn: 'own pane' });
        expect(catalog.drawingTools.find((t) => t.type === 'brush')?.clicks).toMatch(/freehand/);
    });

    it('splits the guide at its headings', () => {
        expect(guideSections('# T\n\nintro\n\n## One two\nA\n\n## Three\nB\n')).toEqual([
            { id: 'one-two', title: 'One two', text: 'A' },
            { id: 'three', title: 'Three', text: 'B' },
        ]);
        expect(catalog.guide.map((g) => g.id)).toContain('rules');
    });
});

describe('the protocol', () => {
    it('answers the handshake with the version asked for when it knows it', () => {
        const init = (v: string) => (handle({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: v } }, catalog) as any).result;
        expect(init('2025-03-26').protocolVersion).toBe('2025-03-26');
        expect(init('1999-01-01').protocolVersion).toBe(PROTOCOLS[0]);
        expect(init('2025-06-18').capabilities).toEqual({ tools: {} });
        expect(init('2025-06-18').serverInfo.name).toBe('finmates-charts');
    });

    it('says nothing to notifications and refuses what it does not have', () => {
        expect(handle({ jsonrpc: '2.0', method: 'notifications/initialized' }, catalog)).toBeNull();
        expect(handle({ jsonrpc: '2.0', id: 7, method: 'ping' }, catalog)).toEqual({ jsonrpc: '2.0', id: 7, result: {} });
        expect((handle({ jsonrpc: '2.0', id: 8, method: 'resources/list' }, catalog) as any).error.code).toBe(-32601);
        expect((handle({ jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name: 'nope' } }, catalog) as any).error.code).toBe(-32602);
        expect((handle('hello', catalog) as any).error.code).toBe(-32600);
    });

    it('lists read-only tools with closed schemas', () => {
        const tools = (handle({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, catalog) as any).result.tools;
        expect(tools.map((t: any) => t.name)).toEqual(TOOLS.map((t) => t.name));
        for (const t of tools) {
            expect(t.annotations.readOnlyHint).toBe(true);
            expect(t.inputSchema.additionalProperties).toBe(false);
            expect(t.description.length).toBeGreaterThan(30);
        }
    });
});

describe('the tools', () => {
    it('lists and filters indicators', () => {
        expect(text('list_indicators')).toContain('33 of 33');
        const momentum = text('list_indicators', { category: 'momentum' });
        expect(momentum).toContain('`rsi`');
        expect(momentum).not.toContain('`ema`');
        expect(text('list_indicators', { query: 'bollinger' })).toContain('`bb`');
        expect(text('list_indicators', { query: 'zzzz' })).toMatch(/^No indicator/);
    });

    it('describes every indicator, by id or by name', () => {
        for (const i of catalog.indicators) expect(text('get_indicator', { id: i.id })).toContain(`indicators.add('${i.id}'`);
        expect(text('get_indicator', { id: 'RSI' })).toContain('default 14');
        const missing = call('get_indicator', { id: 'nope' });
        expect(missing.result.isError).toBe(true);
        expect(missing.result.content[0].text).toContain('rsi');
    });

    it('lists drawing tools by group, chart types and hideable parts', () => {
        expect(text('list_drawing_tools', { group: 'patterns' })).toContain('`headShoulders`');
        expect(text('list_drawing_tools', { query: 'fib' })).toContain('`fibRetracement`');
        expect(text('list_chart_types')).toContain('`renko`');
        expect(text('list_features')).toContain('`themeSwitch`');
    });

    it('serves the guide and the examples', () => {
        expect(text('get_guide')).toContain('`the-react-component`');
        for (const g of catalog.guide) expect(text('get_guide', { topic: g.id })).toContain(g.title);
        expect(text('get_guide', { topic: 'datafeed' })).toContain('loadBars');
        expect(call('get_guide', { topic: 'no such thing at all' }).result.isError).toBe(true);
        expect(text('get_example')).toContain('`time-chart`');
        for (const e of catalog.examples) expect(text('get_example', { name: e.id })).toContain('```tsx');
    });

    it('searches across everything', () => {
        const found = text('search', { query: 'fib' });
        expect(found).toContain('Drawing tools');
        expect(found).toContain('`fibRetracement`');
        expect(text('search', { query: 'qqqqqq' })).toMatch(/^Nothing matches/);
        expect(call('search', { query: 'a' }).result.isError).toBe(true);
    });

    it('ignores arguments of the wrong kind instead of failing', () => {
        expect(text('list_indicators', { category: 5 as unknown as string })).toContain('33 of 33');
        const odd = handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'list_chart_types', arguments: 'x' } }, catalog) as any;
        expect(odd.result.content[0].text).toContain('19 chart types');
    });
});

describe('the built server.mjs', () => {
    const ask = (lines: object[]) =>
        execFileSync('node', [resolve(__dirname, '../server.mjs')], { input: lines.map((l) => JSON.stringify(l)).join('\n') + '\n', encoding: 'utf8' })
            .trim()
            .split('\n')
            .map((l) => JSON.parse(l));

    it('talks over stdin and stdout, one message per line', () => {
        const out = ask([
            { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } } },
            { jsonrpc: '2.0', method: 'notifications/initialized' },
            { jsonrpc: '2.0', id: 2, method: 'tools/list' },
        ]);
        expect(out).toHaveLength(2);
        expect(out[0].result.protocolVersion).toBe('2025-06-18');
        expect(out[1].result.tools).toHaveLength(TOOLS.length);
    });

    it('is up to date with the library: rebuild it with `npm run build:mcp` when this fails', () => {
        const calls = [
            { name: 'list_indicators', arguments: {} },
            ...catalog.indicators.map((i) => ({ name: 'get_indicator', arguments: { id: i.id } })),
            { name: 'list_drawing_tools', arguments: {} },
            { name: 'list_chart_types', arguments: {} },
            { name: 'list_features', arguments: {} },
            ...catalog.guide.map((g) => ({ name: 'get_guide', arguments: { topic: g.id } })),
            ...catalog.examples.map((e) => ({ name: 'get_example', arguments: { name: e.id } })),
        ];
        const messages = calls.map((params, i) => ({ jsonrpc: '2.0', id: i + 1, method: 'tools/call', params }));
        const built = ask(messages);
        expect(built).toHaveLength(messages.length);
        built.forEach((answer, i) => expect(answer).toEqual(handle(messages[i], catalog)));
    });

    it('answers bad JSON with a parse error and keeps going', () => {
        const out = execFileSync('node', [resolve(__dirname, '../server.mjs')], { input: 'not json\n{"jsonrpc":"2.0","id":3,"method":"ping"}\n', encoding: 'utf8' }).trim().split('\n').map((l) => JSON.parse(l));
        expect(out[0].error.code).toBe(-32700);
        expect(out[1]).toEqual({ jsonrpc: '2.0', id: 3, result: {} });
    });
});
