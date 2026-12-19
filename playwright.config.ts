import { defineConfig } from '@playwright/test';

// Browser tests of the playground. Locally you can point at an installed Chrome with CHROME_PATH.
export default defineConfig({
    testDir: 'e2e',
    timeout: 60_000,
    fullyParallel: true,
    retries: process.env.CI ? 1 : 0,
    reporter: process.env.CI ? 'github' : 'list',
    use: {
        baseURL: 'http://127.0.0.1:5173',
        viewport: { width: 1280, height: 800 },
        launchOptions: process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH, args: ['--no-sandbox'] } : {},
    },
    webServer: {
        command: 'npm run dev -w playground -- --host 127.0.0.1 --port 5173 --strictPort',
        url: 'http://127.0.0.1:5173',
        reuseExistingServer: !process.env.CI,
        timeout: 120_000,
    },
});
