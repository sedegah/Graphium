# Changelog

All notable changes to this project will be documented in this file.

## 0.3.1

- Fixed `cytoscape-popper` v4 `popperFactory` plugin registration error by positioning Tippy tooltips directly via `node.renderedBoundingBox()`.
- Fixed blurry graph rendering on HiDPI displays (`pixelRatio` supersampling, crisp label outlines, and disabled viewport texture downscaling for normal graphs).

## 0.3.0

- **Logo & UI Redesign**: New minimal 4-node Z mark (`#111418` / `#F5F6F8` / `#FF7A45`) across the Marketplace icon, Activity Bar icon, sidebar, VS Code graph view, and CLI HTML output.
- **Unified Shared Core & UI**: Extracted `packages/core` (AST parser, O(1) in-memory resolver, `tsconfig`/`jsconfig` alias support, Tarjan SCC cycle analyzer, async bounded-concurrency scanner) and shared fluid graph UI (`graph.css` / `graph.js`) used identically by both the VS Code extension and `graphium-npm`.
- **Fluid Graph Experience**: Added damped spring physics on drag (`Physics` toggle), smooth eased layout and camera transitions, direction-aware neighborhood highlighting, node inspector, folder compound-node clustering, Cycles Only filter, and interactive Architecture Insights drawer (Cycles, Hubs, Orphans).
- **Fixed CSP & Parsing Bugs**: Fixed partial `{{cspSource}}` replacement that blocked scripts/styles in VS Code, fixed barrel re-exports and TypeScript `.js`→`.ts` import resolution, and switched to full Tarjan SCC cycle highlighting.
- **New Export & Security Hardening**: Added Mermaid (`.mmd`) export in VS Code, strict nonce-based CSP, workspace path validation for `openFile`, HTML escaping across tooltips/templates, and safe CLI browser launching.
- **Multi-Root Support & Tests**: Added multi-root workspace scanning, save-triggered cache invalidation, and automated unit tests (`npm test`).

## 0.2.4

- Bundled extension with esbuild and added sidebar launcher with scan stats.

## 0.1.0

- Initial Marketplace release.
- Interactive dependency graph for JavaScript and TypeScript workspaces.
- Circular dependency highlighting.
- Node filtering, reset view, and PNG export.
