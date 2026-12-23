import { defineConfig } from 'vite';
import dts from 'vite-plugin-dts';

export default defineConfig({
    plugins: [dts({ rollupTypes: false, entryRoot: 'src', aliasesExclude: [/^@finmates\//], tsconfigPath: '../../tsconfig.json', include: ['src'], exclude: ['src/**/*.test.ts'] })],
    build: {
        lib: { entry: 'src/index.ts', formats: ['es', 'cjs'], fileName: (f) => (f === 'es' ? 'index.js' : 'index.cjs') },
        rollupOptions: { external: [/^@finmates\//, 'react', 'react-dom', 'react/jsx-runtime'] },
        sourcemap: true,
    },
});
