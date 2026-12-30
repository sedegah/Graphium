<p align="center">
  <img src="media/logo-lockup-dark.png" alt="Graphium" width="420">
</p>

<p align="center">
  Fluid interactive dependency graphs, full cycle detection, and architecture insights for JavaScript and TypeScript codebases — in VS Code and from the CLI.
</p>

## Highlights

- **Fluid spring-physics graph** — smooth eased layouts, damped spring dragging (`Physics` toggle), smooth Fit/Reset transitions, and automatic performance scaling for large repos.
- **Accurate Babel AST engine** — shared core (`packages/core`) supporting ES imports, barrel re-exports (`export *` / `export { a } from './b'`), CommonJS `require`, dynamic `import()`, TypeScript `.js`→`.ts` remapping, `index.*` probing, and `tsconfig.json`/`jsconfig.json` path aliases (`@/*`, `baseUrl`).
- **Complete circular dependency detection** — Tarjan's Strongly Connected Components (SCC) highlights every node and edge in multi-node cycles and self-loops.
- **Direction-aware inspection** — click any node to highlight incoming dependents (green), outgoing dependencies (blue), and cycles (`#FF7A45`).
- **Architecture Insights** — interactive panel listing Circular Dependencies, Top Hubs (most imported files), and Orphan Files (0 dependents).
- **Folder clustering & filters** — group files into collapsible directory containers, filter live with `Ctrl/Cmd+K`, and toggle **Cycles** only.
- **Exports** — high-resolution 2× PNG, Mermaid flowcharts (`.mmd`), and structured JSON reports.
- **Multi-root & CI-ready** — VS Code multi-root workspaces plus CLI flags (`--fail-on-cycle`, `--json`, `--mermaid`, `--self-contained`, `--exclude`).

## VS Code Commands

- `Graphium: Generate Dependency Graph`
- `Graphium: Refresh Graph`
- `Graphium: Export Graph (PNG)`
- `Graphium: Export Graph (Mermaid)`
- `Graphium: Focus Filter`

## CLI (`graphium-cli`)

```bash
# Interactive HTML report (opens in browser)
npx graphium-cli ./my-project

# Offline self-contained HTML without opening browser
npx graphium-cli ./my-project graph.html --no-open --self-contained

# CI check: fail with exit code 2 on circular dependencies
npx graphium-cli ./my-project --json --fail-on-cycle

# Export Mermaid flowchart
npx graphium-cli ./my-project graph.mmd --mermaid
```

## Development

```bash
npm install
npm run compile
npm test
npm --prefix graphium-npm install
npm --prefix graphium-npm run build
```

Press `F5` in VS Code to launch an Extension Development Host.

## Packaging & Publishing

- **VS Code Marketplace**: `npm run package` (builds `.vsix`) and `npm run publish`
- **npm / GitHub Packages**: `npm --prefix graphium-npm run build` and `npm --prefix graphium-npm publish`

## License

MIT — see [LICENSE](LICENSE).
