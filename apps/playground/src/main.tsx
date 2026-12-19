import { createChart, DataController } from '@finmates/charts-core';
import { demoDatafeed } from './demoDatafeed';

const root = document.getElementById('root')!;
const chart = createChart(root, { timeZone: 'UTC' });
const price = chart.mainPane.addSeries('candles', { title: 'BTC', priceLineVisible: true });
const volume = chart.mainPane.addSeries('histogram', { scale: 'overlay', format: 'volume', lastValueVisible: false, legend: false });
chart.setMainSeries(price);
chart.on('seriesData', ({ series }) => {
    if (series !== price) return;
    volume.setData(
        price.getData().map((b) => ('close' in b ? { time: b.time, value: b.volume ?? 0, color: b.close >= b.open ? 'rgba(38,166,154,0.45)' : 'rgba(239,83,80,0.45)' } : b)),
    );
});
const rsiPane = chart.addPane(1);
const line = rsiPane.addSeries('line', { color: '#b388ff', lineWidth: 1.5 });
const feed = new DataController(chart, price, demoDatafeed);
void feed.load('BTC', '60').then(() => {
    const closes = price.getData().map((b) => ('close' in b ? { time: b.time, value: b.close } : b));
    line.setData(closes);
});
(window as unknown as Record<string, unknown>).chart = chart;
