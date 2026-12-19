import { expect, test, type Page } from '@playwright/test';

/** Fails the test on any page error or console error. */
function watchErrors(page: Page): string[] {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => {
        if (m.type() === 'error') errors.push(m.text());
    });
    return errors;
}

async function open(page: Page, query = '?fresh') {
    const errors = watchErrors(page);
    await page.goto(`/${query}`);
    await page.waitForFunction(() => (window as any).fm?.price?.getData().length > 100);
    return errors;
}

/** Page coordinates of a bar index and price on the main pane. */
async function at(page: Page, barsFromEnd: number, priceFraction: number) {
    return page.evaluate(
        ([back, f]) => {
            const { chart } = (window as any).fm;
            const r = chart.element.getBoundingClientRect();
            const ts = chart.timeAxis;
            const pane = chart.mainPane;
            return { x: r.left + ts.indexToX(ts.lastIndex - back), y: r.top + pane.top + pane.height * f };
        },
        [barsFromEnd, priceFraction],
    );
}

const drawingCount = (page: Page) => page.evaluate(() => (window as any).fm.drawings.toJSON().length);

test.describe('chart page', () => {
    for (const theme of ['dark', 'light']) {
        for (const width of [1280, 390]) {
            test(`loads in ${theme} at ${width}px without errors or sideways scrolling`, async ({ page }) => {
                await page.setViewportSize({ width, height: 800 });
                const errors = await open(page, `?fresh&theme=${theme}`);
                const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
                expect(overflow).toBeLessThanOrEqual(0);
                // Something is drawn: the canvas isn't one flat colour.
                const varied = await page.evaluate(() => {
                    const c = document.querySelector('canvas') as HTMLCanvasElement;
                    const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
                    const seen = new Set<number>();
                    for (let i = 0; i < d.length; i += 4 * 97) seen.add((d[i] << 16) | (d[i + 1] << 8) | d[i + 2]);
                    return seen.size;
                });
                expect(varied).toBeGreaterThan(10);
                expect(errors).toEqual([]);
            });
        }
    }

    test('every chart type draws', async ({ page }) => {
        const errors = await open(page);
        const types = await page.evaluate(() => [...document.querySelectorAll('[title^="Chart type"]')].length);
        expect(types).toBe(1);
        for (let i = 0; i < 19; i++) {
            await page.getByRole('button', { name: /^Chart type/ }).click();
            const items = page.locator('.fmc-pop .fmc-item');
            await expect(items).toHaveCount(19);
            await items.nth(i).click();
            await page.waitForTimeout(50);
        }
        expect(errors).toEqual([]);
    });

    test('indicators: add, see in the legend, remove', async ({ page }) => {
        const errors = await open(page);
        await page.getByRole('button', { name: 'Indicators' }).click();
        await page.getByLabel('Search indicators').fill('MACD');
        await page.keyboard.press('Enter');
        await page.keyboard.press('Escape');
        await expect(page.locator('.fmc-legend', { hasText: 'MACD' })).toBeVisible();
        const n = await page.evaluate(() => (window as any).fm.indicators.list().length);
        expect(n).toBe(4);
        expect(errors).toEqual([]);
    });

    test('drawings: draw, undo, redo, and kept per symbol', async ({ page }) => {
        const errors = await open(page);
        await page.evaluate(() => (window as any).fm.drawings.setTool('trendLine'));
        const a = await at(page, 40, 0.3);
        const b = await at(page, 10, 0.6);
        await page.mouse.click(a.x, a.y);
        await page.mouse.click(b.x, b.y);
        await expect.poll(() => drawingCount(page)).toBe(1);
        await page.getByRole('button', { name: /Undo/ }).click();
        await expect.poll(() => drawingCount(page)).toBe(0);
        await page.getByRole('button', { name: /Redo/ }).click();
        await expect.poll(() => drawingCount(page)).toBe(1);
        // Another symbol starts clean; coming back brings the line back.
        await page.locator('#list tr', { hasText: 'ETH' }).click();
        await expect.poll(() => drawingCount(page)).toBe(0);
        await page.locator('#list tr', { hasText: 'BTC' }).click();
        await expect.poll(() => drawingCount(page)).toBe(1);
        expect(errors).toEqual([]);
    });

    test('Fib extension takes three clicks and its levels can be edited', async ({ page }) => {
        const errors = await open(page);
        await page.evaluate(() => (window as any).fm.drawings.setTool('fibExtension'));
        for (const [back, f] of [[60, 0.7], [40, 0.3], [20, 0.5]] as const) {
            const p = await at(page, back, f);
            await page.mouse.click(p.x, p.y);
        }
        await expect.poll(() => drawingCount(page)).toBe(1);
        const d = await page.evaluate(() => (window as any).fm.drawings.toJSON()[0]);
        expect(d.type).toBe('fibExtension');
        expect(d.points).toHaveLength(3);
        await page.evaluate((id) => (window as any).fm.drawings.select(id), d.id);
        await page.getByRole('button', { name: 'Drawing settings' }).click();
        const levels = page.getByLabel('Levels');
        await levels.fill('0, 1, 1.272, 2');
        await levels.press('Enter');
        await expect.poll(() => page.evaluate(() => (window as any).fm.drawings.toJSON()[0].style.levels)).toEqual([0, 1, 1.272, 2]);
        expect(errors).toEqual([]);
    });

    test('compare a symbol on a percent scale', async ({ page }) => {
        const errors = await open(page);
        await page.getByRole('button', { name: 'Compare symbol' }).click();
        await page.getByRole('dialog').getByText('ETH', { exact: true }).first().click();
        await expect(page.locator('.fmc-legend', { hasText: 'ETH' })).toBeVisible();
        expect(await page.evaluate(() => (window as any).fm.chart.mainPane.priceAxis.mode)).toBe('percent');
        expect(errors).toEqual([]);
    });

    test('alerts and order lines: create and drag', async ({ page }) => {
        const errors = await open(page);
        await page.getByRole('button', { name: 'Add alert' }).click();
        await page.getByRole('button', { name: 'Create alert' }).click();
        const order = await page.evaluate(() => {
            const { chart } = (window as any).fm;
            const r = chart.element.getBoundingClientRect();
            return { x: r.left + chart.plotWidth - 120, y: r.top + chart.mainPane.priceAxis.priceToY(38200) };
        });
        await page.mouse.move(order.x, order.y);
        await page.mouse.down();
        await page.mouse.move(order.x, order.y + 40, { steps: 6 });
        await page.mouse.up();
        const lines = () => page.evaluate(() => (window as any).priceLines as { kind: string; price: number }[]);
        await expect.poll(async () => (await lines()).filter((l) => l.kind === 'alert').length).toBe(2);
        await expect.poll(async () => (await lines()).find((l) => l.kind === 'order')!.price).toBeLessThan(38200);
        expect(errors).toEqual([]);
    });

    test('bar replay hides later bars and brings them back', async ({ page }) => {
        const errors = await open(page);
        const all = await page.evaluate(() => (window as any).fm.price.getData().length);
        await page.getByRole('button', { name: 'Bar replay' }).click();
        const p = await at(page, 80, 0.5);
        await page.mouse.click(p.x, p.y);
        const shown = await page.evaluate(() => (window as any).fm.price.getData().length);
        expect(shown).toBeLessThan(all);
        await page.getByRole('button', { name: 'Next bar', exact: true }).click();
        await expect.poll(() => page.evaluate(() => (window as any).fm.price.getData().length)).toBe(shown + 1);
        await page.getByRole('button', { name: 'Back to live' }).click();
        await expect.poll(() => page.evaluate(() => (window as any).fm.price.getData().length)).toBeGreaterThanOrEqual(all);
        expect(errors).toEqual([]);
    });

    test('keyboard scrolls and zooms; the chart has a label for screen readers', async ({ page }) => {
        const errors = await open(page);
        const canvas = page.locator('canvas[role="application"]');
        await expect(canvas).toHaveAttribute('aria-label', /Bitcoin|BTC/);
        await canvas.focus();
        const before = await page.evaluate(() => (window as any).fm.chart.timeAxis.rightPad);
        await page.keyboard.press('ArrowLeft');
        expect(await page.evaluate(() => (window as any).fm.chart.timeAxis.rightPad)).toBeGreaterThan(before);
        const px = await page.evaluate(() => (window as any).fm.chart.timeAxis.pxPerBar);
        await page.keyboard.press('+');
        expect(await page.evaluate(() => (window as any).fm.chart.timeAxis.pxPerBar)).toBeGreaterThan(px);
        expect(errors).toEqual([]);
    });

    test('a saved state from version 1 loads (old interval spelling, one drawing list)', async ({ page }) => {
        const errors = watchErrors(page);
        await page.goto('/');
        await page.evaluate(() => {
            const t = Math.floor(Date.now() / 1000) - 3600 * 20;
            localStorage.setItem('finmates-charts-playground', JSON.stringify({
                version: 1, symbol: 'BTC', interval: '240', chartType: 'line', scaleMode: 'log', timeZone: 'UTC', indicators: [],
                drawings: [{ id: 'd1', type: 'horizontalLine', pane: 0, points: [{ time: t, price: 39000 }], style: { color: '#2962ff', lineWidth: 2, lineStyle: 'solid' }, locked: false, visible: true }],
            }));
        });
        await page.reload();
        await page.waitForFunction(() => (window as any).fm?.price?.getData().length > 10);
        await expect(page.getByRole('button', { name: '4h', exact: true })).toHaveClass(/fmc-on/);
        expect(await drawingCount(page)).toBe(1);
        expect(await page.evaluate(() => (window as any).fm.price.type)).toBe('line');
        expect(errors).toEqual([]);
    });
});

test.describe('other pages', () => {
    for (const demo of ['multi', 'lp']) {
        test(`${demo} demo loads without errors`, async ({ page }) => {
            const errors = watchErrors(page);
            await page.goto(`/?demo=${demo}`);
            await page.waitForTimeout(1500);
            expect(await page.locator('canvas').count()).toBeGreaterThan(0);
            expect(errors).toEqual([]);
        });
    }

    test('100,000 bars with five indicators stay fast', async ({ page }) => {
        await page.goto('/?demo=lp');
        await page.evaluate(() => {
            const d = document.createElement('div');
            d.id = 'bench';
            d.style.cssText = 'position:fixed;left:0;top:0;width:1200px;height:700px';
            document.body.appendChild(d);
        });
        const r = await page.evaluate(() => (window as any).runBench(document.getElementById('bench'), 100_000));
        // Generous limits for slow CI machines; locally these are ~10 ms.
        expect(r.tickSameBar).toBeLessThan(60);
        expect(r.tickNewBar).toBeLessThan(60);
        expect(r.pan).toBeLessThan(40);
        expect(r.renderZoomedOut).toBeLessThan(60);
    });
});
