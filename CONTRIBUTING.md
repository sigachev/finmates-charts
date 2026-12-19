# Contributing

Thanks for helping. Bug reports, ideas and pull requests are all welcome.

## Setup

```bash
npm install
npm run dev        # demo at http://127.0.0.1:5173 (?demo=lp for the liquidity pool view, ?theme=light)
npm test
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

- **No copied code.** Everything here is original. Don't paste code from other chart libraries, even with a compatible license: it keeps the license simple for everyone.
- **No runtime dependencies** in the packages.
- **New indicators come with a test.** Compare against a trusted reference (we use pandas: `scripts/golden.py` writes `packages/indicators/src/__fixtures__/golden.json`).
- **Colors come from the theme** (`ChartTheme`), so both light and dark work.
- Keep pull requests small and say what you checked (screenshots for visual changes help).

## Adding an indicator

Add a definition to `packages/indicators/src/catalog.ts`: `id`, `name`, `category`, `overlay`, `inputs`, `plots`, and a `compute(bars, inputs, ctx)` that returns one value per bar (`NaN` where there isn't one yet). The toolbar, legend, settings dialog and save/load pick it up by themselves.

## Adding a drawing tool

Add a `ToolDef` to `packages/drawings/src/tools.ts` with `draw` and `hit`, and an icon in `packages/react/src/icons.tsx`.
