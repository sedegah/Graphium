import * as fs from 'fs';
import * as path from 'path';
import {
    CacheEntry,
    GraphResult,
    MAX_SCAN_FILES,
    discoverSourceFiles,
    escapeForInlineScript,
    escapeHtml,
    scanFilesForGraph,
    toMermaid
} from '../../packages/core/src';

export type CliOutputFormat = 'html' | 'json' | 'mermaid';

export interface GenerateOptions {
    format?: CliOutputFormat;
    excludes?: string[];
    selfContained?: boolean;
}

const parseCache = new Map<string, CacheEntry>();

const CDN_LIBS = [
    '<link rel="stylesheet" href="https://unpkg.com/tippy.js@6.3.7/dist/tippy.css"/>',
    '<script src="https://cdnjs.cloudflare.com/ajax/libs/cytoscape/3.28.1/cytoscape.min.js"></script>',
    '<script src="https://unpkg.com/layout-base@2.0.1/layout-base.js"></script>',
    '<script src="https://unpkg.com/cose-base@2.2.0/cose-base.js"></script>',
    '<script src="https://unpkg.com/cytoscape-fcose@2.2.0/cytoscape-fcose.js"></script>',
    '<script src="https://unpkg.com/@popperjs/core@2.11.8/dist/umd/popper.min.js"></script>',
    '<script src="https://unpkg.com/tippy.js@6.3.7/dist/tippy.umd.min.js"></script>'
].join('\n    ');

/**
 * Safely embeds raw JavaScript source code inside an HTML `<script>` tag
 * without corrupting regex literals like `/</g`.
 */
function escapeRawJsForScriptTag(js: string): string {
    return js.replace(/<\/(script)/gi, '<\\/$1');
}

function loadSelfContainedLibs(): string | null {
    const candidateDirs = [
        path.join(__dirname, '..', 'templates', 'libs'),
        path.join(__dirname, '..', '..', 'src', 'webview', 'libs')
    ];

    const libDir = candidateDirs.find(dir => fs.existsSync(path.join(dir, 'cytoscape.min.js')));
    if (!libDir) {
        return null;
    }

    const cssFile = path.join(libDir, 'tippy.css');
    const jsFiles = [
        'cytoscape.min.js',
        'layout-base.js',
        'cose-base.js',
        'cytoscape-fcose.js',
        'popper.min.js',
        'tippy.umd.min.js'
    ];

    const parts: string[] = [];
    if (fs.existsSync(cssFile)) {
        const css = fs.readFileSync(cssFile, 'utf-8');
        parts.push(`<style>${css}</style>`);
    }

    for (const file of jsFiles) {
        const full = path.join(libDir, file);
        if (!fs.existsSync(full)) {
            return null;
        }
        const js = escapeRawJsForScriptTag(fs.readFileSync(full, 'utf-8'));
        parts.push(`<script>${js}</script>`);
    }

    return parts.join('\n    ');
}

export async function generateDependencyGraph(
    scanPath: string,
    outputPath: string,
    options: GenerateOptions = {}
): Promise<GraphResult | null> {
    const format = options.format || 'html';
    const rootPath = path.resolve(scanPath);

    if (!fs.existsSync(rootPath)) {
        throw new Error(`Path does not exist: ${scanPath}`);
    }

    const log = (msg: string) => {
        // Keep stdout clean when streaming JSON/Mermaid to stdout
        if (!outputPath && (format === 'json' || format === 'mermaid')) {
            console.error(msg);
        } else {
            console.log(msg);
        }
    };

    log(`[INFO] Scanning directory: ${rootPath}`);

    const { files, totalFound, truncated } = discoverSourceFiles(
        rootPath,
        options.excludes || [],
        MAX_SCAN_FILES
    );

    if (files.length === 0) {
        log('[INFO] No source files found to scan.');
        return null;
    }

    if (truncated) {
        log(`[WARN] Large workspace detected. Scanning first ${MAX_SCAN_FILES} files out of ${totalFound}.`);
    }

    log(`[INFO] Parsing ${files.length} files...`);

    const result = await scanFilesForGraph({
        rootPath,
        files,
        cache: parseCache,
        onError: (file, err) => {
            console.error(`[Graphium] Error parsing file ${file}`, err);
        }
    });

    if (!result) {
        return null;
    }

    log(`[INFO] Parsed ${result.metrics.totalFiles} files, ${result.metrics.totalEdges} edges`);
    if (result.cycleGroups.length > 0) {
        log(`[WARN] Found ${result.cycleGroups.length} circular dependency group(s) (${result.cycles.length} cycle edges)`);
    } else {
        log('[INFO] No circular dependencies detected');
    }

    let outputContent: string;
    if (format === 'json') {
        outputContent = JSON.stringify(result, null, 2) + '\n';
    } else if (format === 'mermaid') {
        outputContent = toMermaid(result);
    } else {
        outputContent = generateHTML(rootPath, result, Boolean(options.selfContained));
    }

    if (outputPath) {
        fs.writeFileSync(outputPath, outputContent, 'utf-8');
        log(`[INFO] Output written to: ${outputPath}`);
    } else {
        process.stdout.write(outputContent);
    }

    return result;
}

function generateHTML(
    rootPath: string,
    result: GraphResult,
    selfContained: boolean
): string {
    const templatesDir = path.join(__dirname, '..', 'templates');
    const templatePath = path.join(templatesDir, 'graph.html');
    let html = fs.readFileSync(templatePath, 'utf-8');

    const sharedCss = fs.readFileSync(path.join(templatesDir, 'graph.css'), 'utf-8');
    const sharedJs = fs.readFileSync(path.join(templatesDir, 'graph.js'), 'utf-8');

    const projectBaseName = path.basename(rootPath) || 'Project';
    const libScripts = (selfContained && loadSelfContainedLibs()) || CDN_LIBS;

    html = html
        .replaceAll('{{PROJECT_NAME_HTML}}', escapeHtml(projectBaseName))
        .replace('<!--LIB_SCRIPTS-->', () => libScripts)
        .replace('/*SHARED_CSS*/', () => sharedCss)
        .replace('<!--GRAPH_DATA_JSON-->', () => escapeForInlineScript(JSON.stringify(result.dependencyMap)))
        .replace('<!--CYCLE_DATA_JSON-->', () => escapeForInlineScript(JSON.stringify(result.cycles)))
        .replace('<!--CYCLE_GROUPS_JSON-->', () => escapeForInlineScript(JSON.stringify(result.cycleGroups)))
        .replace('<!--METRICS_JSON-->', () => escapeForInlineScript(JSON.stringify(result.metrics)))
        .replace('<!--PROJECT_NAME_JSON-->', () => escapeForInlineScript(JSON.stringify(projectBaseName)))
        .replace('/*SHARED_JS*/', () => escapeRawJsForScriptTag(sharedJs));

    return html;
}
