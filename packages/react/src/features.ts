/**
 * The parts of the chart an app can show or hide. Everything is shown unless it is turned off:
 * `<FinmatesChart features={{ themeSwitch: false, replay: false }} />`.
 * A part that needs a callback (alerts, signals, share...) also needs that callback to be given.
 */
export type ChartFeature =
    | 'symbolSearch'
    | 'intervals'
    | 'chartTypes'
    | 'compare'
    | 'indicators'
    | 'indicatorSets'
    | 'undoRedo'
    | 'goToDate'
    | 'layouts'
    | 'replay'
    | 'signals'
    | 'alerts'
    | 'objects'
    | 'themeSwitch'
    | 'settings'
    | 'picture'
    | 'share'
    | 'viewSwitch'
    | 'fullScreen'
    | 'drawingTools'
    | 'dateRanges'
    | 'scaleSwitches'
    | 'legend'
    | 'contextMenu'
    | 'wheel'
    | 'panZoom';

export type ChartFeatures = Partial<Record<ChartFeature, boolean>>;

/** Every part with what it covers, for settings screens and docs. */
export const CHART_FEATURES: { id: ChartFeature; label: string; covers: string }[] = [
    { id: 'symbolSearch', label: 'Symbol', covers: 'The symbol button on the toolbar and the symbol search it opens.' },
    { id: 'intervals', label: 'Intervals', covers: 'The bar length buttons and the list of more intervals.' },
    { id: 'chartTypes', label: 'Chart types', covers: 'The chart type menu; in the simple view the candles and line buttons.' },
    { id: 'compare', label: 'Compare', covers: 'Adding other symbols to the chart.' },
    { id: 'indicators', label: 'Indicators', covers: 'The Indicators button and dialog, the hide, settings and remove buttons on legend rows, and the indicator items of the right-click menu. Off: indicators already on the chart are shown as they are.' },
    { id: 'indicatorSets', label: 'Indicator sets', covers: 'Saving and loading named sets of indicators.' },
    { id: 'undoRedo', label: 'Undo and redo', covers: 'The undo and redo buttons for drawings.' },
    { id: 'goToDate', label: 'Go to date', covers: 'The calendar button.' },
    { id: 'layouts', label: 'Saved layouts', covers: 'The layouts menu (needs layoutStore).' },
    { id: 'replay', label: 'Bar replay', covers: 'Replaying history bar by bar.' },
    { id: 'signals', label: 'Signals', covers: 'Placing a signal by hand: toolbar, right-click, the + on the price axis, Alt+S (needs onCreateSignal).' },
    { id: 'alerts', label: 'Alerts', covers: 'Adding an alert: toolbar, right-click, the + on the price axis, Alt+A (needs onCreateAlert).' },
    { id: 'objects', label: 'Objects', covers: 'The list of drawings and indicators on the chart.' },
    { id: 'themeSwitch', label: 'Theme switch', covers: 'The light / dark button (needs onThemeToggle).' },
    { id: 'settings', label: 'Settings', covers: 'The gear menu: time zone, grid, sessions and other display options.' },
    { id: 'picture', label: 'Download picture', covers: 'The camera button.' },
    { id: 'share', label: 'Share', covers: 'The share button (needs onShare).' },
    { id: 'viewSwitch', label: 'Simple / Advanced', covers: 'The button that switches the view (needs onModeChange).' },
    { id: 'fullScreen', label: 'Full screen', covers: 'The full screen button.' },
    { id: 'drawingTools', label: 'Drawing tools', covers: 'The drawing toolbar on the left, its keyboard shortcuts and the drawing items of the right-click menu. Off: drawings already on the chart are shown and can\'t be changed.' },
    { id: 'dateRanges', label: 'Date ranges', covers: 'The 1D, 1M, 1Y... buttons.' },
    { id: 'scaleSwitches', label: 'Scale switches', covers: 'The %, log and auto buttons under the chart.' },
    { id: 'legend', label: 'Legend', covers: 'The symbol, prices and indicator rows at the top left of the chart.' },
    { id: 'contextMenu', label: 'Right-click menu', covers: 'The menu on right-click and long press.' },
    { id: 'wheel', label: 'Mouse wheel', covers: 'Zooming and moving the chart with the mouse wheel or a trackpad scroll. Off: the wheel scrolls the page; dragging, the date ranges and pinch on touch screens still work.' },
    { id: 'panZoom', label: 'Moving and zooming', covers: 'Moving and zooming the chart by hand: dragging, pinching, the wheel, stretching the axes, the arrow, plus and minus keys. Off: the chart stays on the stretch of time the date ranges (or the app) put it on, a finger scrolls the page past it, and hovering or touching still shows the values.' },
];

export function featureOn(features: ChartFeatures | undefined, id: ChartFeature): boolean {
    return features?.[id] !== false;
}
