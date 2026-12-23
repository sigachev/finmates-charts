# Contributing

Thanks for helping. Bug reports, ideas and pull requests are all welcome.

Working with an AI coding assistant? Have it read [AGENTS.md](AGENTS.md) first.

## Setup

```bash
npm install
npm run dev        # demo at http://127.0.0.1:5173 (?demo=lp for the liquidity pool view, ?theme=light)
npm test
npm run e2e        # browser tests (set CHROME_PATH to use an installed Chrome)
npm run typecheck
```

## Layout

- `packages/core`: engine (scales, panes, renderers, interaction, datafeed)
- `packages/indicators`: indicator math and the manager
- `packages/drawings`: drawing tools
- `packages/crypto`: DeFi layers and pool math
- `packages/react`: React components
- `apps/playground`: the demo

## Rules

- **No copied code.** Everything here is original. Don't paste code from other chart libraries, even with a compatible license: it keeps the license simple for everyone. `npm run check:originality` (also in CI) compares the source with the published builds of other chart libraries and fails on long shared runs.
- **Our own names.** Name methods and options in our own words rather than after another library's API (we use `mountChart`, `newSeries`, `pushPoint`, `lookupSymbol`, `loadBars`...).
- **No runtime dependencies** in the packages.
- **New indicators come with a test.** Compare against a trusted reference (we use pandas: `scripts/golden.py` writes `packages/indicators/src/__fixtures__/golden.json`).
- **Colors come from the theme** (`ChartTheme`), so both light and dark work.
- Keep pull requests small and say what you checked (screenshots for visual changes help).

## Adding an indicator

Add a definition to `packages/indicators/src/catalog.ts`: `id`, `name`, `category`, `overlay`, `inputs`, `plots`, and a `compute(bars, inputs, ctx)` that returns one value per bar (`NaN` where there isn't one yet). The toolbar, legend, settings dialog and save/load pick it up by themselves.

## Adding a drawing tool

Add a `ToolDef` to `packages/drawings/src/moreTools.ts` (the `shapeTool` helper turns one description of lines, fills and texts into both drawing and hit-testing), and an icon with the same key in `packages/react/src/icons.tsx`.
