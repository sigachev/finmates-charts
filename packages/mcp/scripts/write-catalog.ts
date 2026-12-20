import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildCatalog } from '../src/catalog';

const root = resolve(__dirname, '../../..');
const catalog = buildCatalog(readFileSync(resolve(root, 'AGENTS.md'), 'utf8'));
const json = JSON.stringify(catalog);
writeFileSync(resolve(__dirname, '../src/catalog.json'), json);
console.log(`catalog: ${catalog.indicators.length} indicators, ${catalog.drawingTools.length} drawing tools, ${catalog.chartTypes.length} chart types, ${catalog.features.length} parts, ${catalog.guide.length} guide topics, ${catalog.examples.length} examples`);
console.log('sha256 ' + createHash('sha256').update(json).digest('hex'));
