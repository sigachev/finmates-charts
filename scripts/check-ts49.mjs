// Checks the built packages' type declarations from a TypeScript 4.9 project (finmates-front's version).
// Run after `npm run build`: node scripts/check-ts49.mjs
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { execSync } from 'node:child_process';

const root = resolve(import.meta.dirname, '..');
const dir = mkdtempSync(join(tmpdir(), 'fmc-ts49-'));
try {
    for (const p of ['core', 'indicators', 'drawings', 'crypto', 'react']) {
        const to = join(dir, 'node_modules', '@finmates', `charts-${p}`);
        mkdirSync(to, { recursive: true });
        cpSync(join(root, 'packages', p, 'dist'), join(to, 'dist'), { recursive: true });
        cpSync(join(root, 'packages', p, 'package.json'), join(to, 'package.json'));
    }
    symlinkSync(join(root, 'node_modules', 'react'), join(dir, 'node_modules', 'react'));
    symlinkSync(join(root, 'node_modules', '@types'), join(dir, 'node_modules', '@types'));
    cpSync(join(root, 'scripts', 'ts49-consumer.tsx'), join(dir, 'use.tsx'));
    writeFileSync(join(dir, 'tsconfig.json'), JSON.stringify({
        compilerOptions: { strict: true, jsx: 'react-jsx', module: 'esnext', moduleResolution: 'node', target: 'es2019', lib: ['dom', 'es2020'], noEmit: true, skipLibCheck: false, esModuleInterop: true,
            // Only React's types: the repo's own @types/node (for the MCP server and its tests) is written for newer compilers.
            types: ['react', 'react-dom'] },
        files: ['use.tsx'],
    }));
    execSync('npx -y -p typescript@4.9.5 tsc -p tsconfig.json', { cwd: dir, stdio: 'inherit' });
    console.log('Type declarations work with TypeScript 4.9.');
} finally {
    rmSync(dir, { recursive: true, force: true });
}
