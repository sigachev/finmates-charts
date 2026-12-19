import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';

const pkg = (name: string) => resolve(__dirname, `../../packages/${name}/src/index.ts`);

export default defineConfig({
    plugins: [react()],
    resolve: {
        dedupe: ['react', 'react-dom'],
        alias: {
            '@finmates/charts-core': pkg('core'),
            '@finmates/charts-indicators': pkg('indicators'),
            '@finmates/charts-drawings': pkg('drawings'),
            '@finmates/charts-crypto': pkg('crypto'),
            '@finmates/charts-react': pkg('react'),
        },
    },
    server: { port: 5173, host: '127.0.0.1' },
});
