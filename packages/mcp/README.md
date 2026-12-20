# Finmates Charts MCP server

Lets an AI coding agent look up what Finmates Charts has before it writes code with it: the 33 indicators with their inputs, the 62 drawing tools (chart patterns included), the 19 chart types, the parts of the chart an app can hide, the developer guide and working examples.

It is one file with no dependencies. Everything it says is read from the library's own catalogs when the file is built, and a test fails when the two drift apart.

## Run it

You need Node 18 or newer.

```bash
# from a clone of this repository
node packages/mcp/server.mjs

# or just the one file
curl -fsSLo finmates-charts-mcp.mjs https://raw.githubusercontent.com/sigachev/finmates-charts/main/packages/mcp/server.mjs
node finmates-charts-mcp.mjs
```

The server talks MCP over standard input and output, so you don't start it yourself: you tell your agent how to.

**Claude Code**

```bash
claude mcp add finmates-charts -- node /absolute/path/to/packages/mcp/server.mjs
```

**Cursor, Claude Desktop and other clients with a JSON config**

```json
{
    "mcpServers": {
        "finmates-charts": {
            "command": "node",
            "args": ["/absolute/path/to/packages/mcp/server.mjs"]
        }
    }
}
```

## Tools

| Tool | What it answers |
|---|---|
| `list_indicators` | The built-in indicators and their ids; filter by `category` or a `query` word |
| `get_indicator` | One indicator: inputs with defaults and limits, the lines it draws, how to add it |
| `list_drawing_tools` | Drawing tools by group (Lines, Channels, Pitchforks, Fibonacci, Gann, Patterns, Shapes, Measure, Positions, Annotations) and how many clicks each takes |
| `list_chart_types` | Candles, bars, lines, Renko, Kagi and the rest, with the value for `chartType` |
| `list_features` | The parts of `<FinmatesChart>` that `features` can turn off |
| `get_guide` | The developer guide by topic: packages, which component to pick, the datafeed, React props, the engine, custom layers, adding things, rules, commands, common mistakes |
| `get_example` | Code to start from: full chart, simple view, plain time chart with marks, sparkline, alerts and signals, sharing, custom indicator, custom layer, engine without React |
| `search` | One word across all of the above |

All tools only read; none takes more than a couple of short strings.

## Protocol

It speaks the handshake-based MCP revisions (2025-11-25, 2025-06-18, 2025-03-26, 2024-11-05) over stdio. Newer clients that first probe for the 2026 revision get "method not found" and fall back to the handshake, as the specification describes.

## Rebuild after changing the library

```bash
npm run build:mcp     # reads the catalogs and AGENTS.md, writes src/catalog.json and server.mjs
npm test              # fails if server.mjs no longer matches the library
```

Examples live in `src/examples.ts`; the guide is `AGENTS.md` at the root, split at its `##` headings.
