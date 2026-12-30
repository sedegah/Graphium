import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import {
    analyzeDependencyGraph,
    discoverSourceFiles,
    escapeForInlineScript,
    escapeHtml,
    loadTsConfigPaths,
    parseCodeForDependencies,
    resolveImportPath,
    scanFilesForGraph,
    stripJsonComments,
    toMermaid
} from '../src';

test('parseCodeForDependencies extracts ES imports, re-exports, CommonJS, and dynamic imports', () => {
    const root = path.resolve('/repo');
    const filePath = path.join(root, 'src', 'index.ts');
    const fileSet = new Set([
        'src/index.ts',
        'src/a.ts',
        'src/b.tsx',
        'src/c/index.jsx',
        'src/d.ts',
        'src/e.mjs'
    ]);

    const code = `
        import foo, { bar } from './a.js';
        export { baz } from './b';
        export * from './c';
        const d = require('./d');
        async function load() { return import('./e.mjs'); }
        const castVal = <string>foo;
        export interface MyType { id: string }
        export class Service {}
    `;

    const meta = parseCodeForDependencies(code, filePath, root, { fileSet });
    const depPaths = meta.dependencies.map(d => d.path).sort();

    assert.deepEqual(depPaths, [
        'src/a.ts',
        'src/b.tsx',
        'src/c/index.jsx',
        'src/d.ts',
        'src/e.mjs'
    ]);
    assert.ok(meta.exports.includes('baz'));
    assert.ok(meta.exports.includes('MyType'));
    assert.ok(meta.exports.includes('Service'));
    assert.ok(meta.classes.includes('Service'));
    assert.ok(meta.functions.includes('load'));
});

test('resolveImportPath resolves tsconfig paths and baseUrl aliases', () => {
    const root = path.resolve('/repo');
    const fromFile = path.join(root, 'src', 'pages', 'home.tsx');
    const fileSet = new Set([
        'src/pages/home.tsx',
        'src/components/Button.tsx',
        'src/utils/index.ts'
    ]);

    const tsConfig = {
        configDir: root,
        baseUrl: '.',
        paths: {
            '@/*': ['src/*'],
            '@utils': ['src/utils']
        }
    };

    assert.equal(
        resolveImportPath('@/components/Button', fromFile, root, { fileSet, tsConfig }),
        'src/components/Button.tsx'
    );
    assert.equal(
        resolveImportPath('@utils', fromFile, root, { fileSet, tsConfig }),
        'src/utils/index.ts'
    );
    assert.equal(
        resolveImportPath('react', fromFile, root, { fileSet, tsConfig }),
        'react'
    );
});

test('stripJsonComments handles JSONC comments, strings with slashes, and trailing commas', () => {
    const raw = `{
        // single line comment
        "compilerOptions": {
            /* block comment */
            "baseUrl": ".",
            "paths": {
                "@/*": ["src/*"], // trailing comma
            },
        }
    }`;
    const parsed = JSON.parse(stripJsonComments(raw));
    assert.equal(parsed.compilerOptions.baseUrl, '.');
    assert.deepEqual(parsed.compilerOptions.paths['@/*'], ['src/*']);
});

test('analyzeDependencyGraph highlights ALL edges in 3-node cycles and self-loops via Tarjan SCC', () => {
    const map = {
        'a.ts': { dependencies: [{ path: 'b.ts', symbols: [] }], exports: [], classes: [], functions: [] },
        'b.ts': { dependencies: [{ path: 'c.ts', symbols: [] }], exports: [], classes: [], functions: [] },
        'c.ts': { dependencies: [{ path: 'a.ts', symbols: [] }], exports: [], classes: [], functions: [] },
        'entry.ts': { dependencies: [{ path: 'a.ts', symbols: [] }, { path: 'leaf.ts', symbols: [] }], exports: [], classes: [], functions: [] },
        'leaf.ts': { dependencies: [], exports: [], classes: [], functions: [] },
        'self.ts': { dependencies: [{ path: 'self.ts', symbols: [] }], exports: [], classes: [], functions: [] }
    };

    const result = analyzeDependencyGraph(map);

    assert.equal(result.cycleGroups.length, 2);
    assert.deepEqual(result.cycleGroups[0], ['a.ts', 'b.ts', 'c.ts']);
    assert.deepEqual(result.cycleGroups[1], ['self.ts']);

    const cycleEdgeStrings = result.cycles.map(([s, t]) => `${s}->${t}`).sort();
    assert.deepEqual(cycleEdgeStrings, [
        'a.ts->b.ts',
        'b.ts->c.ts',
        'c.ts->a.ts',
        'self.ts->self.ts'
    ]);

    assert.deepEqual(result.metrics.orphanFiles, ['entry.ts']);
    assert.equal(result.metrics.topHubs[0].path, 'a.ts');
    assert.equal(result.metrics.topHubs[0].inDegree, 2);
});

test('escapeHtml, escapeForInlineScript, and toMermaid produce safe output', () => {
    assert.equal(escapeHtml(`<script>'x' & "y"</script>`), '&lt;script&gt;&#39;x&#39; &amp; &quot;y&quot;&lt;/script&gt;');
    assert.equal(escapeForInlineScript('{"a":"</script><!--"}'), '{"a":"<\\/script><\\!--"}');

    const analyzed = analyzeDependencyGraph({
        'a.ts': { dependencies: [{ path: 'b.ts', symbols: [] }], exports: [], classes: [], functions: [] },
        'b.ts': { dependencies: [{ path: 'a.ts', symbols: [] }], exports: [], classes: [], functions: [] }
    });
    const mmd = toMermaid(analyzed);
    assert.ok(mmd.startsWith('flowchart LR'));
    assert.ok(mmd.includes('linkStyle 0 stroke:#f85149'));
    assert.ok(mmd.includes('linkStyle 1 stroke:#f85149'));
});

test('scanFilesForGraph scans a real fixture directory with tsconfig aliases', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'graphium-test-'));
    try {
        fs.mkdirSync(path.join(tmpDir, 'src', 'utils'), { recursive: true });
        fs.writeFileSync(
            path.join(tmpDir, 'tsconfig.json'),
            JSON.stringify({
                compilerOptions: {
                    baseUrl: '.',
                    paths: { '@/*': ['src/*'] }
                }
            })
        );
        fs.writeFileSync(
            path.join(tmpDir, 'src', 'main.ts'),
            `import { helper } from '@/utils';\nexport { helper };\n`
        );
        fs.writeFileSync(
            path.join(tmpDir, 'src', 'utils', 'index.ts'),
            `export * from './helper.js';\n`
        );
        fs.writeFileSync(
            path.join(tmpDir, 'src', 'utils', 'helper.ts'),
            `export function helper() { return 42; }\n`
        );

        const tsConfig = loadTsConfigPaths(tmpDir);
        assert.ok(tsConfig?.paths?.['@/*']);

        const discovered = discoverSourceFiles(tmpDir);
        assert.equal(discovered.files.length, 3);

        const result = await scanFilesForGraph({
            rootPath: tmpDir,
            files: discovered.files
        });

        assert.ok(result);
        assert.equal(result.metrics.totalFiles, 3);
        assert.equal(result.metrics.totalEdges, 2);
        assert.equal(result.cycleGroups.length, 0);
        assert.deepEqual(
            result.dependencyMap['src/main.ts'].dependencies.map(d => d.path),
            ['src/utils/index.ts']
        );
        assert.deepEqual(
            result.dependencyMap['src/utils/index.ts'].dependencies.map(d => d.path),
            ['src/utils/helper.ts']
        );
    } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
});
