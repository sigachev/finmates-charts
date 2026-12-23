// Builds server.mjs: one file with no dependencies that any MCP client can start with `node server.mjs`.
import { execFileSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../..');
// 1. The catalog, read from the library's source through the same aliases the tests use.
execFileSync(resolve(root, 'node_modules/.bin/vite-node'), ['--config', resolve(root, 'vitest.config.ts'), resolve(here, 'write-catalog.ts')], { cwd: root, stdio: 'inherit' });
// 2. The server with the catalog inside.
await build({
    entryPoints: [resolve(here, '../src/server.ts')],
    outfile: resolve(here, '../server.mjs'),
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node18',
    banner: { js: '#!/usr/bin/env node\n// Finmates Charts MCP server. Built by packages/mcp/scripts/build.mjs; do not edit.' },
    legalComments: 'none',
});
console.log('wrote packages/mcp/server.mjs');
