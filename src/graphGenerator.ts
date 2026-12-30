import * as vscode from 'vscode';
import * as path from 'path';
import * as fs from 'fs';
import * as crypto from 'crypto';
import {
    CacheEntry,
    FileMetadata,
    HubMetric,
    MAX_SCAN_FILES,
    analyzeDependencyGraph,
    escapeForInlineScript,
    escapeHtml,
    scanFilesForGraph
} from '../packages/core/src';

const parseCache = new Map<string, CacheEntry>();
export let currentPanel: vscode.WebviewPanel | undefined;
let webviewMessageDisposable: vscode.Disposable | undefined;
let activeFilePathMap = new Map<string, string>();
let activeWorkspaceRoots: string[] = [];

export interface GraphStats {
    files: number;
    deps: number;
    cycles: number;
    cycleGroups: string[][];
    orphanFiles: string[];
    topHubs: HubMetric[];
}

export function invalidateCacheForFile(fsPath: string): void {
    parseCache.delete(fsPath);
}

export function postMessageToPanel(message: Record<string, unknown>): boolean {
    if (!currentPanel) {
        return false;
    }
    currentPanel.reveal(vscode.ViewColumn.One, false);
    void currentPanel.webview.postMessage(message);
    return true;
}

function isPathInsideRoot(candidatePath: string, rootPath: string): boolean {
    const resolvedCandidate = path.resolve(candidatePath);
    const resolvedRoot = path.resolve(rootPath);
    const relative = path.relative(resolvedRoot, resolvedCandidate);
    return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}

function resolveSafeFilePath(nodeId: string): string | null {
    const mapped = activeFilePathMap.get(nodeId);
    if (mapped) {
        const insideAnyRoot = activeWorkspaceRoots.some(root => isPathInsideRoot(mapped, root));
        if (insideAnyRoot && fs.existsSync(mapped)) {
            return mapped;
        }
    }

    for (const root of activeWorkspaceRoots) {
        const candidate = path.resolve(root, nodeId);
        if (isPathInsideRoot(candidate, root) && fs.existsSync(candidate)) {
            return candidate;
        }
    }

    return null;
}

export async function openGraphNodeFile(nodeId: string): Promise<void> {
    const safePath = resolveSafeFilePath(nodeId);
    if (!safePath) {
        void vscode.window.showErrorMessage(`Graphium: File not found or outside workspace: ${nodeId}`);
        return;
    }
    const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(safePath));
    await vscode.window.showTextDocument(doc);
}

export async function generateDependencyGraph(
    context: vscode.ExtensionContext
): Promise<GraphStats | undefined> {
    const workspaceFolders = vscode.workspace.workspaceFolders;
    if (!workspaceFolders || workspaceFolders.length === 0) {
        void vscode.window.showErrorMessage('Graphium: No workspace folder open.');
        return;
    }

    const isMultiRoot = workspaceFolders.length > 1;
    const excludePattern = '**/{node_modules,out,dist,build,.next,coverage,.git,.vscode,src/webview/libs,media}/**';

    const folderFileGroups: { folder: vscode.WorkspaceFolder; files: string[] }[] = [];
    let totalDiscovered = 0;

    for (const folder of workspaceFolders) {
        const pattern = new vscode.RelativePattern(folder, '**/*.{js,ts,jsx,tsx,mjs,cjs,mts,cts}');
        const found = await vscode.workspace.findFiles(pattern, excludePattern);
        const filtered = found
            .map(f => f.fsPath)
            .filter(p => !p.endsWith('.d.ts') && !p.endsWith('.min.js'));
        totalDiscovered += filtered.length;
        folderFileGroups.push({ folder, files: filtered });
    }

    if (totalDiscovered === 0) {
        void vscode.window.showInformationMessage('Graphium: No source files found to scan.');
        return { files: 0, deps: 0, cycles: 0, cycleGroups: [], orphanFiles: [], topHubs: [] };
    }

    if (totalDiscovered > MAX_SCAN_FILES) {
        void vscode.window.showWarningMessage(
            `Graphium: Large workspace detected. Scanning first ${MAX_SCAN_FILES} files out of ${totalDiscovered} to keep VS Code responsive.`
        );
    }

    const generationResult = await vscode.window.withProgress(
        {
            location: vscode.ProgressLocation.Notification,
            title: 'Graphium: Generating dependency graph...',
            cancellable: true
        },
        async (progress, token) => {
            const mergedDependencyMap: Record<string, FileMetadata> = {};
            const filePathMap = new Map<string, string>();
            let remainingBudget = MAX_SCAN_FILES;

            for (const group of folderFileGroups) {
                if (token.isCancellationRequested || remainingBudget <= 0) {
                    break;
                }

                const rootPath = group.folder.uri.fsPath;
                const slice = group.files.slice(0, remainingBudget);
                remainingBudget -= slice.length;

                const folderResult = await scanFilesForGraph({
                    rootPath,
                    files: slice,
                    cache: parseCache,
                    isCancelled: () => token.isCancellationRequested,
                    onProgress: (completed, total) => {
                        const prefix = isMultiRoot ? `[${group.folder.name}] ` : '';
                        progress.report({ message: `${prefix}Parsing files ${completed}/${total}` });
                    },
                    onError: (filePath, err) => {
                        console.error(`Graphium: Error parsing file ${filePath}`, err);
                    }
                });

                if (!folderResult) {
                    void vscode.window.showInformationMessage('Graphium: Scan cancelled.');
                    return null;
                }

                const prefix = isMultiRoot ? `${group.folder.name}/` : '';
                for (const [relPath, metadata] of Object.entries(folderResult.dependencyMap)) {
                    const nodeId = prefix + relPath;
                    mergedDependencyMap[nodeId] = {
                        ...metadata,
                        dependencies: metadata.dependencies.map(dep => ({
                            ...dep,
                            path: folderResult.dependencyMap[dep.path] ? prefix + dep.path : dep.path
                        }))
                    };
                    filePathMap.set(nodeId, path.join(rootPath, relPath));
                }
            }

            if (token.isCancellationRequested) {
                void vscode.window.showInformationMessage('Graphium: Scan cancelled.');
                return null;
            }

            const analyzed = analyzeDependencyGraph(mergedDependencyMap);
            return { analyzed, filePathMap };
        }
    );

    if (!generationResult) {
        return;
    }

    const { analyzed, filePathMap } = generationResult;
    activeFilePathMap = filePathMap;
    activeWorkspaceRoots = workspaceFolders.map(f => f.uri.fsPath);
    const primaryRoot = activeWorkspaceRoots[0];
    const projectLabel = isMultiRoot
        ? `${workspaceFolders.length} workspace folders`
        : path.basename(primaryRoot) || 'Workspace';

    // Create or reveal webview
    if (currentPanel) {
        currentPanel.reveal(vscode.ViewColumn.One);
    } else {
        currentPanel = vscode.window.createWebviewPanel(
            'graphiumView',
            'Dependency Graph',
            vscode.ViewColumn.One,
            {
                enableScripts: true,
                retainContextWhenHidden: true,
                localResourceRoots: [vscode.Uri.joinPath(context.extensionUri, 'src', 'webview')]
            }
        );

        currentPanel.iconPath = {
            light: vscode.Uri.file(path.join(context.extensionPath, 'media', 'graphium-sidebar.svg')),
            dark: vscode.Uri.file(path.join(context.extensionPath, 'media', 'graphium-sidebar.svg'))
        };

        currentPanel.onDidDispose(() => {
            currentPanel = undefined;
            webviewMessageDisposable?.dispose();
            webviewMessageDisposable = undefined;
        }, null, context.subscriptions);
    }

    const htmlPath = vscode.Uri.joinPath(context.extensionUri, 'src', 'webview', 'index.html').fsPath;
    const webview = currentPanel.webview;
    const extensionUri = context.extensionUri;
    const nonce = crypto.randomBytes(16).toString('base64');

    const cssUri = webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'src', 'webview', 'style.css'));
    const jsUri = webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'src', 'webview', 'script.js'));

    const libCytoscape = webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'src', 'webview', 'libs', 'cytoscape.min.js'));
    const libLayoutBase = webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'src', 'webview', 'libs', 'layout-base.js'));
    const libCoseBase = webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'src', 'webview', 'libs', 'cose-base.js'));
    const libFcose = webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'src', 'webview', 'libs', 'cytoscape-fcose.js'));
    const libPopper = webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'src', 'webview', 'libs', 'popper.min.js'));
    const libTippy = webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'src', 'webview', 'libs', 'tippy.umd.min.js'));
    const libCyPopper = webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'src', 'webview', 'libs', 'cytoscape-popper.js'));
    const libTippyCss = webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'src', 'webview', 'libs', 'tippy.css'));

    let htmlContent = fs.readFileSync(htmlPath, 'utf8');

    // Replace all occurrences (especially {{cspSource}} and {{nonce}}!)
    htmlContent = htmlContent
        .replaceAll('{{cspSource}}', webview.cspSource)
        .replaceAll('{{nonce}}', nonce)
        .replaceAll('{{projectNameHtml}}', escapeHtml(projectLabel))
        .replaceAll('{{styleUri}}', cssUri.toString())
        .replaceAll('{{scriptUri}}', jsUri.toString())
        .replaceAll('{{libCytoscape}}', libCytoscape.toString())
        .replaceAll('{{libLayoutBase}}', libLayoutBase.toString())
        .replaceAll('{{libCoseBase}}', libCoseBase.toString())
        .replaceAll('{{libFcose}}', libFcose.toString())
        .replaceAll('{{libPopper}}', libPopper.toString())
        .replaceAll('{{libTippy}}', libTippy.toString())
        .replaceAll('{{libCyPopper}}', libCyPopper.toString())
        .replaceAll('{{libTippyCss}}', libTippyCss.toString())
        .replace('{{graphData}}', () => escapeForInlineScript(JSON.stringify(analyzed.dependencyMap)))
        .replace('{{cycleData}}', () => escapeForInlineScript(JSON.stringify(analyzed.cycles)))
        .replace('{{cycleGroupsData}}', () => escapeForInlineScript(JSON.stringify(analyzed.cycleGroups)))
        .replace('{{metricsData}}', () => escapeForInlineScript(JSON.stringify(analyzed.metrics)))
        .replace('{{projectNameJson}}', () => escapeForInlineScript(JSON.stringify(projectLabel)));

    webview.html = htmlContent;

    webviewMessageDisposable?.dispose();

    webviewMessageDisposable = webview.onDidReceiveMessage(
        async message => {
            switch (message.command) {
                case 'log':
                    console.log(`[Webview Log]: ${message.text}`);
                    return;
                case 'error':
                    console.error(`[Webview Error]: ${message.text}`);
                    void vscode.window.showErrorMessage(`Graphium Webview Error: ${message.text}`);
                    return;
                case 'openFile':
                    if (typeof message.text === 'string') {
                        await openGraphNodeFile(message.text);
                    }
                    return;
                case 'saveImage': {
                    if (typeof message.data !== 'string') {
                        return;
                    }
                    const uri = await vscode.window.showSaveDialog({
                        defaultUri: vscode.Uri.file(path.join(primaryRoot, 'graphium-export.png')),
                        filters: { 'Images': ['png'] }
                    });
                    if (uri) {
                        await fs.promises.writeFile(uri.fsPath, Buffer.from(message.data, 'base64'));
                        void vscode.window.showInformationMessage('Graphium: Exported graph to ' + path.basename(uri.fsPath));
                    }
                    return;
                }
                case 'saveMermaid': {
                    if (typeof message.data !== 'string') {
                        return;
                    }
                    const uri = await vscode.window.showSaveDialog({
                        defaultUri: vscode.Uri.file(path.join(primaryRoot, 'graphium-export.mmd')),
                        filters: { 'Mermaid Diagram': ['mmd', 'md'] }
                    });
                    if (uri) {
                        await fs.promises.writeFile(uri.fsPath, message.data, 'utf8');
                        void vscode.window.showInformationMessage('Graphium: Exported Mermaid diagram to ' + path.basename(uri.fsPath));
                    }
                    return;
                }
            }
        },
        undefined,
        context.subscriptions
    );

    return {
        files: analyzed.metrics.totalFiles,
        deps: analyzed.metrics.totalEdges,
        cycles: analyzed.metrics.cycleGroups.length,
        cycleGroups: analyzed.metrics.cycleGroups,
        orphanFiles: analyzed.metrics.orphanFiles,
        topHubs: analyzed.metrics.topHubs
    };
}
