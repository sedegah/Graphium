# Graphium CLI (`graphium-cli`)

Generate the **same fluid interactive dependency graph** as the Graphium VS Code extension—directly from your terminal or CI pipeline.

## Features

- **Fluid interactive HTML** — damped spring physics on drag (`Physics` toggle), smooth eased layouts, folder clustering, **Cycles** only filter, live search (`Ctrl/Cmd+K`), direction-aware neighborhood highlighting, floating node inspector, and Architecture Insights drawer (Cycles, Hubs, Orphans).
- **Accurate Babel AST engine** — ES imports, barrel re-exports (`export *` / `export { a } from './b'`), CommonJS `require`, dynamic `import()`, TypeScript `.js`→`.ts` specifiers, `index.*` probing, and `tsconfig.json`/`jsconfig.json` path aliases.
- **Full cycle detection** — Tarjan's Strongly Connected Components (SCC) detects and highlights every edge in multi-node cycles and self-loops.
- **Offline-ready** — pass `--self-contained` to inline all vendored Cytoscape libraries directly into the HTML output.
- **CI-ready exports** — output `--json`, `--mermaid`, and fail builds with `--fail-on-cycle` (exit code `2`).

## Installation

```bash
npm install -g graphium-cli
```

Or run without installing:

```bash
npx graphium-cli ./my-project
```

## Usage

```bash
graphium [project-path] [output-file] [options]
```

### Options

| Option | Description |
|--------|-------------|
| `-h, --help` | Show help message |
| `-v, --version` | Show CLI version |
| `--no-open` | Do not open the generated HTML in a browser |
| `--exclude <dirs>` | Comma-separated directories to exclude (repeatable) |
| `--json` | Output structured JSON report (to `output-file` or stdout) |
| `--mermaid` | Output Mermaid flowchart (to `output-file` or stdout) |
| `--fail-on-cycle` | Exit with code `2` if circular dependencies are detected |
| `--self-contained` | Inline vendored graph libraries into HTML for offline viewing |

### Examples

```bash
# Scan current folder and open interactive graph
graphium

# Self-contained offline report
graphium ./my-app graph.html --no-open --self-contained

# CI gate on circular dependencies
graphium ./my-app --json --fail-on-cycle

# Export Mermaid diagram
graphium ./my-app graph.mmd --mermaid
```

## Publishing

```bash
npm login
npm publish --access public
```

## License

MIT — see [LICENSE](../LICENSE).
