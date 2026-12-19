import { defineConfig } from 'vitest/config';
import { resolve } from 'node:path';

export default defineConfig({
    resolve: {
        alias: {
            '@finmates/charts-core': resolve(__dirname, 'packages/core/src/index.ts'),
            '@finmates/charts-indicators': resolve(__dirname, 'packages/indicators/src/index.ts'),
            '@finmates/charts-drawings': resolve(__dirname, 'packages/drawings/src/index.ts'),
            '@finmates/charts-crypto': resolve(__dirname, 'packages/crypto/src/index.ts'),
        },
    },
    test: { include: ['packages/*/src/**/*.test.ts'], environment: 'node' },
});
