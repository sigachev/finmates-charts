import { createInterface } from 'node:readline';
import type { Catalog } from './catalog';
import { handle } from './protocol';
// Written by scripts/build.mjs from the library's own catalogs.
import data from './catalog.json';

/** stdio transport: one JSON-RPC message per line in, one per line out. Nothing else is written to stdout. */
const catalog = data as unknown as Catalog;
const send = (message: object) => process.stdout.write(JSON.stringify(message) + '\n');

createInterface({ input: process.stdin, crlfDelay: Infinity }).on('line', (line) => {
    if (!line.trim()) return;
    let message: unknown;
    try {
        message = JSON.parse(line);
    } catch {
        return send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
    }
    // A batch (older revisions): answer each request, in one array.
    if (Array.isArray(message)) {
        const answers = message.map((m) => handle(m, catalog)).filter((a): a is object => a !== null);
        if (answers.length) send(answers);
        return;
    }
    const answer = handle(message, catalog);
    if (answer) send(answer);
});
