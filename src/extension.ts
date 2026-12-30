import * as vscode from 'vscode';
import { SidebarProvider } from './sidebarProvider';
import {
    currentPanel,
    generateDependencyGraph,
    invalidateCacheForFile,
    openGraphNodeFile,
    postMessageToPanel
} from './graphGenerator';

export function activate(context: vscode.ExtensionContext) {
    const sidebarProvider = new SidebarProvider(context.extensionUri);

    const runGraphGeneration = async () => {
        try {
            const stats = await generateDependencyGraph(context);
            if (stats) {
                sidebarProvider.updateStats(stats);
            }
        } catch (error) {
            const errorMessage = error instanceof Error ? error.message : String(error);
            console.error('Graphium: Failed to generate dependency graph.', error);
            void vscode.window.showErrorMessage(`Graphium: ${errorMessage}`);
        }
    };

    const generateGraphCmd = vscode.commands.registerCommand('graphium.generateGraph', async () => {
        await runGraphGeneration();
    });

    const refreshGraphCmd = vscode.commands.registerCommand('graphium.refreshGraph', async () => {
        await runGraphGeneration();
    });

    const exportGraphCmd = vscode.commands.registerCommand('graphium.exportGraph', () => {
        if (currentPanel) {
            void currentPanel.webview.postMessage({ command: 'triggerExport' });
        } else {
            void vscode.window.showErrorMessage('Graphium: No active graph to export. Please generate one first.');
        }
    });

    const exportMermaidCmd = vscode.commands.registerCommand('graphium.exportMermaid', () => {
        if (currentPanel) {
            void currentPanel.webview.postMessage({ command: 'triggerExportMermaid' });
        } else {
            void vscode.window.showErrorMessage('Graphium: No active graph to export. Please generate one first.');
        }
    });

    const toggleFilterCmd = vscode.commands.registerCommand('graphium.toggleFilter', () => {
        if (!postMessageToPanel({ command: 'focusFilter' })) {
            void vscode.window.showInformationMessage('Graphium: Generate a dependency graph first to filter nodes.');
        }
    });

    const applyFilterCmd = vscode.commands.registerCommand('graphium.applyFilter', (query: string) => {
        if (currentPanel) {
            void currentPanel.webview.postMessage({ command: 'applyFilter', query });
        }
    });

    const focusNodeCmd = vscode.commands.registerCommand('graphium.focusNode', (nodeId: string) => {
        postMessageToPanel({ command: 'focusNode', nodeId });
    });

    const openNodeFileCmd = vscode.commands.registerCommand('graphium.openNodeFile', async (nodeId: string) => {
        await openGraphNodeFile(nodeId);
    });

    const saveWatcher = vscode.workspace.onDidSaveTextDocument(doc => {
        invalidateCacheForFile(doc.uri.fsPath);
    });

    context.subscriptions.push(
        vscode.window.registerWebviewViewProvider(
            SidebarProvider.viewType,
            sidebarProvider
        ),
        generateGraphCmd,
        refreshGraphCmd,
        exportGraphCmd,
        exportMermaidCmd,
        toggleFilterCmd,
        applyFilterCmd,
        focusNodeCmd,
        openNodeFileCmd,
        saveWatcher
    );
}

export function deactivate() { }
