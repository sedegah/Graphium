import * as vscode from 'vscode';
import * as crypto from 'crypto';
import type { GraphStats } from './graphGenerator';

export class SidebarProvider implements vscode.WebviewViewProvider {
    public static readonly viewType = 'graphiumSidebar';
    private _view?: vscode.WebviewView;
    private _lastStats?: GraphStats;

    constructor(private readonly _extensionUri: vscode.Uri) { }

    public resolveWebviewView(
        webviewView: vscode.WebviewView,
        _context: vscode.WebviewViewResolveContext,
        _token: vscode.CancellationToken,
    ) {
        this._view = webviewView;

        webviewView.webview.options = {
            enableScripts: true,
            localResourceRoots: [this._extensionUri]
        };

        webviewView.webview.html = this._getHtmlForWebview();

        webviewView.webview.onDidReceiveMessage(data => {
            switch (data.command) {
                case 'generate':
                    void vscode.commands.executeCommand('graphium.generateGraph');
                    break;
                case 'export':
                    void vscode.commands.executeCommand('graphium.exportGraph');
                    break;
                case 'exportMermaid':
                    void vscode.commands.executeCommand('graphium.exportMermaid');
                    break;
                case 'filter':
                    if (typeof data.query === 'string') {
                        void vscode.commands.executeCommand('graphium.applyFilter', data.query);
                    }
                    break;
                case 'focusNode':
                    if (typeof data.nodeId === 'string') {
                        void vscode.commands.executeCommand('graphium.focusNode', data.nodeId);
                    }
                    break;
                case 'openFile':
                    if (typeof data.nodeId === 'string') {
                        void vscode.commands.executeCommand('graphium.openNodeFile', data.nodeId);
                    }
                    break;
            }
        });

        if (this._lastStats) {
            this.updateStats(this._lastStats);
        }
    }

    public updateStats(stats: GraphStats) {
        this._lastStats = stats;
        if (this._view) {
            void this._view.webview.postMessage({ command: 'updateStats', data: stats });
        }
    }

    private _getHtmlForWebview() {
        const nonce = crypto.randomBytes(16).toString('base64');

        return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <meta http-equiv="Content-Security-Policy"
        content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}';">
    <style>
        :root {
            --bg: var(--vscode-sideBar-background, #111418);
            --panel: var(--vscode-editorWidget-background, #181c22);
            --border: var(--vscode-panel-border, var(--vscode-widget-border, rgba(245,246,248,0.12)));
            --accent: #ff7a45;
            --accent-hover: #ff8f61;
            --accent-soft: rgba(255, 122, 69, 0.14);
            --accent-fg: #111418;
            --input-bg: var(--vscode-input-background, #0d1014);
            --input-fg: var(--vscode-input-foreground, #f5f6f8);
            --input-border: var(--vscode-input-border, var(--border));
            --text: var(--vscode-foreground, #f5f6f8);
            --text-muted: var(--vscode-descriptionForeground, #8c96a4);
            --hover: var(--vscode-list-hoverBackground, rgba(245,246,248,0.07));
            --mono: var(--vscode-editor-font-family, ui-monospace, 'SF Mono', Menlo, monospace);
        }

        body.vscode-light {
            --accent: #d9531e;
            --accent-hover: #c24514;
            --accent-soft: rgba(217, 83, 30, 0.12);
            --accent-fg: #ffffff;
        }

        * { box-sizing: border-box; }

        body {
            padding: 12px;
            color: var(--text);
            font-family: var(--vscode-font-family, 'Space Grotesk', system-ui, -apple-system, sans-serif);
            font-size: var(--vscode-font-size, 13px);
            background-color: var(--bg);
            margin: 0;
            display: flex;
            flex-direction: column;
            gap: 10px;
        }

        .brand-card {
            background: var(--panel);
            border: 1px solid var(--border);
            border-radius: 10px;
            padding: 14px;
        }

        .brand-row {
            display: flex;
            align-items: center;
            gap: 10px;
            margin-bottom: 6px;
        }

        .brand-mark {
            width: 26px;
            height: 26px;
            flex-shrink: 0;
            border-radius: 6px;
            background: #111418;
            padding: 3px;
        }

        .brand-title {
            font-size: 16px;
            font-weight: 700;
            letter-spacing: -0.02em;
        }

        .brand-desc {
            font-size: 12px;
            line-height: 1.45;
            color: var(--text-muted);
            margin-bottom: 12px;
        }

        .stats-row {
            display: grid;
            grid-template-columns: repeat(3, 1fr);
            gap: 6px;
        }

        .stat-box {
            background: var(--bg);
            border: 1px solid var(--border);
            border-radius: 7px;
            padding: 8px 6px;
            text-align: center;
        }

        .stat-val {
            font-size: 16px;
            font-weight: 700;
            font-variant-numeric: tabular-nums;
        }

        .stat-val.has-cycles {
            color: var(--accent);
        }

        .stat-lbl {
            font-size: 9.5px;
            color: var(--text-muted);
            text-transform: uppercase;
            letter-spacing: 0.06em;
            margin-top: 2px;
        }

        .btn-primary {
            width: 100%;
            background: var(--accent);
            color: var(--accent-fg);
            border: none;
            padding: 9px 12px;
            cursor: pointer;
            border-radius: 7px;
            font-size: 12px;
            font-weight: 700;
            margin-top: 10px;
            transition: background 120ms ease, transform 80ms ease;
        }

        .btn-primary:hover {
            background: var(--accent-hover);
        }

        .btn-primary:active {
            transform: translateY(1px);
        }

        .btn-row {
            display: grid;
            grid-template-columns: 1fr 1fr;
            gap: 6px;
            margin-top: 6px;
        }

        .btn-secondary {
            background: var(--bg);
            color: var(--text);
            border: 1px solid var(--border);
            padding: 6px 8px;
            border-radius: 7px;
            font-size: 11px;
            font-weight: 600;
            cursor: pointer;
            transition: background 120ms ease, border-color 120ms ease;
        }

        .btn-secondary:hover {
            background: var(--hover);
            border-color: var(--accent);
        }

        .search-container {
            position: relative;
        }

        .search-input {
            width: 100%;
            background: var(--input-bg);
            border: 1px solid var(--input-border);
            border-radius: 7px;
            padding: 8px 46px 8px 10px;
            color: var(--input-fg);
            font-size: 12px;
            outline: none;
        }

        .search-input:focus {
            border-color: var(--accent);
            box-shadow: 0 0 0 2px var(--accent-soft);
        }

        .search-clear {
            position: absolute;
            right: 6px;
            top: 50%;
            transform: translateY(-50%);
            font-size: 11px;
            color: var(--text-muted);
            cursor: pointer;
            background: none;
            border: none;
            padding: 2px 6px;
        }

        .search-clear:hover {
            color: var(--text);
        }

        .card {
            background: var(--panel);
            border: 1px solid var(--border);
            border-radius: 9px;
            padding: 10px 12px;
        }

        .section-header {
            display: flex;
            justify-content: space-between;
            align-items: center;
            cursor: pointer;
            user-select: none;
            font-size: 12px;
            font-weight: 700;
        }

        .badge {
            font-size: 10px;
            font-weight: 700;
            padding: 1px 7px;
            border-radius: 999px;
            background: var(--bg);
            border: 1px solid var(--border);
            color: var(--text-muted);
            font-variant-numeric: tabular-nums;
        }

        .badge.danger {
            color: var(--accent);
            background: var(--accent-soft);
            border-color: rgba(255, 122, 69, 0.45);
        }

        .list {
            margin-top: 8px;
            display: flex;
            flex-direction: column;
            gap: 5px;
            max-height: 180px;
            overflow-y: auto;
        }

        .list.collapsed {
            display: none;
        }

        .list-item {
            padding: 6px 8px;
            border-radius: 6px;
            font-size: 10.5px;
            font-family: var(--mono);
            cursor: pointer;
            word-break: break-all;
            display: flex;
            justify-content: space-between;
            align-items: center;
            gap: 8px;
            color: var(--text);
            background: var(--bg);
            border: 1px solid var(--border);
        }

        .list-item:hover {
            background: var(--hover);
            border-color: var(--accent);
        }

        .list-item strong {
            font-family: inherit;
            color: var(--accent);
            white-space: nowrap;
        }

        .list-empty {
            font-size: 11px;
            color: var(--text-muted);
            padding: 4px 0;
        }

        .cycle-group {
            padding: 7px 8px;
            border-radius: 6px;
            background: var(--bg);
            border: 1px solid var(--border);
            border-left: 2.5px solid var(--accent);
            font-size: 11px;
            display: flex;
            flex-direction: column;
            gap: 3px;
        }

        .cycle-group strong {
            color: var(--accent);
            font-size: 10.5px;
        }

        .cycle-file {
            cursor: pointer;
            color: var(--text);
            font-family: var(--mono);
            font-size: 10.5px;
            word-break: break-all;
            padding: 1px 3px;
            border-radius: 4px;
        }

        .cycle-file:hover {
            background: var(--hover);
            color: var(--accent);
        }

        .shortcut-list {
            display: flex;
            flex-direction: column;
            gap: 5px;
            padding: 4px 2px 0;
        }

        .shortcut {
            display: flex;
            justify-content: space-between;
            font-size: 11px;
            color: var(--text-muted);
        }

        .key {
            background: var(--panel);
            border: 1px solid var(--border);
            padding: 1px 6px;
            border-radius: 4px;
            font-family: var(--mono);
            font-size: 10px;
            color: var(--text);
        }
    </style>
</head>
<body>
    <div class="brand-card">
        <div class="brand-row">
            <svg class="brand-mark" viewBox="0 0 256 256" fill="none" aria-hidden="true">
                <path d="M64 64L104 104M152 152L192 192" stroke="#FF7A45" stroke-width="22" stroke-linecap="round"/>
                <path d="M64 64H192L64 192H192" stroke="#F5F6F8" stroke-width="22" stroke-linecap="round" stroke-linejoin="round"/>
                <circle cx="64" cy="64" r="22" fill="#F5F6F8"/>
                <circle cx="64" cy="192" r="22" fill="#F5F6F8"/>
                <circle cx="192" cy="64" r="22" fill="#F5F6F8"/>
                <circle cx="192" cy="192" r="22" fill="#F5F6F8"/>
            </svg>
            <div class="brand-title">Graphium</div>
        </div>
        <div class="brand-desc">Fluid dependency graphs, cycle detection, and architecture insights.</div>
        <div class="stats-row">
            <div class="stat-box">
                <div id="stat-files" class="stat-val">--</div>
                <div class="stat-lbl">Files</div>
            </div>
            <div class="stat-box">
                <div id="stat-deps" class="stat-val">--</div>
                <div class="stat-lbl">Edges</div>
            </div>
            <div class="stat-box">
                <div id="stat-cycles" class="stat-val">--</div>
                <div class="stat-lbl">Cycles</div>
            </div>
        </div>
        <button id="btn-scan" class="btn-primary" type="button">Generate Graph</button>
        <div class="btn-row">
            <button id="btn-export-mmd" class="btn-secondary" type="button">Export Mermaid</button>
            <button id="btn-export" class="btn-secondary" type="button">Export PNG</button>
        </div>
    </div>

    <div class="search-container">
        <input id="search-input" type="text" class="search-input" placeholder="Filter active graph...">
        <button id="search-clear" class="search-clear" type="button">Clear</button>
    </div>

    <div class="card">
        <div class="section-header" data-target="cycles-list">
            <span>Circular Dependencies</span>
            <span id="cycles-badge" class="badge">0</span>
        </div>
        <div id="cycles-list" class="list">
            <div class="list-empty">Run a scan to detect cycles.</div>
        </div>
    </div>

    <div class="card">
        <div class="section-header" data-target="hubs-list">
            <span>Top Hubs</span>
            <span id="hubs-badge" class="badge">0</span>
        </div>
        <div id="hubs-list" class="list collapsed">
            <div class="list-empty">No scan data yet.</div>
        </div>
    </div>

    <div class="card">
        <div class="section-header" data-target="orphans-list">
            <span>Orphan Files</span>
            <span id="orphans-badge" class="badge">0</span>
        </div>
        <div id="orphans-list" class="list collapsed">
            <div class="list-empty">No scan data yet.</div>
        </div>
    </div>

    <div class="shortcut-list">
        <div class="shortcut"><span>Focus Search</span><span class="key">Ctrl/Cmd + K</span></div>
        <div class="shortcut"><span>Reset Focus</span><span class="key">Esc</span></div>
    </div>

    <script nonce="${nonce}">
        const vscode = acquireVsCodeApi();
        const searchInput = document.getElementById('search-input');

        document.getElementById('btn-scan').addEventListener('click', () => {
            vscode.postMessage({ command: 'generate' });
        });
        document.getElementById('btn-export').addEventListener('click', () => {
            vscode.postMessage({ command: 'export' });
        });
        document.getElementById('btn-export-mmd').addEventListener('click', () => {
            vscode.postMessage({ command: 'exportMermaid' });
        });

        let filterTimer = null;
        searchInput.addEventListener('input', () => {
            clearTimeout(filterTimer);
            filterTimer = setTimeout(() => {
                vscode.postMessage({ command: 'filter', query: searchInput.value });
            }, 90);
        });

        document.getElementById('search-clear').addEventListener('click', () => {
            searchInput.value = '';
            vscode.postMessage({ command: 'filter', query: '' });
            searchInput.focus();
        });

        document.querySelectorAll('.section-header').forEach(header => {
            header.addEventListener('click', () => {
                const target = document.getElementById(header.dataset.target);
                if (target) target.classList.toggle('collapsed');
            });
        });

        window.addEventListener('keydown', (evt) => {
            if ((evt.metaKey || evt.ctrlKey) && evt.key.toLowerCase() === 'k') {
                evt.preventDefault();
                searchInput.focus();
                searchInput.select();
            } else if (evt.key === 'Escape') {
                searchInput.value = '';
                vscode.postMessage({ command: 'filter', query: '' });
            }
        });

        function renderEmpty(container, text) {
            container.textContent = '';
            const div = document.createElement('div');
            div.className = 'list-empty';
            div.textContent = text;
            container.appendChild(div);
        }

        window.addEventListener('message', event => {
            const message = event.data;
            if (!message || message.command !== 'updateStats') return;
            const { files, deps, cycles, cycleGroups = [], orphanFiles = [], topHubs = [] } = message.data;

            document.getElementById('stat-files').textContent = String(files);
            document.getElementById('stat-deps').textContent = String(deps);
            const statCycles = document.getElementById('stat-cycles');
            statCycles.textContent = String(cycles);
            statCycles.classList.toggle('has-cycles', cycles > 0);

            const cyclesBadge = document.getElementById('cycles-badge');
            cyclesBadge.textContent = String(cycleGroups.length);
            cyclesBadge.classList.toggle('danger', cycleGroups.length > 0);

            const cyclesList = document.getElementById('cycles-list');
            if (cycleGroups.length === 0) {
                renderEmpty(cyclesList, 'No circular dependencies detected.');
            } else {
                cyclesList.textContent = '';
                cycleGroups.forEach((group, idx) => {
                    const box = document.createElement('div');
                    box.className = 'cycle-group';
                    const title = document.createElement('strong');
                    title.textContent = 'Cycle #' + (idx + 1) + ' (' + group.length + ' files)';
                    box.appendChild(title);
                    group.forEach(file => {
                        const row = document.createElement('div');
                        row.className = 'cycle-file';
                        row.textContent = file;
                        row.title = 'Click to focus, double-click to open';
                        row.addEventListener('click', () => vscode.postMessage({ command: 'focusNode', nodeId: file }));
                        row.addEventListener('dblclick', () => vscode.postMessage({ command: 'openFile', nodeId: file }));
                        box.appendChild(row);
                    });
                    cyclesList.appendChild(box);
                });
            }

            document.getElementById('hubs-badge').textContent = String(topHubs.length);
            const hubsList = document.getElementById('hubs-list');
            if (topHubs.length === 0) {
                renderEmpty(hubsList, 'No imported hub files found.');
            } else {
                hubsList.textContent = '';
                topHubs.forEach(hub => {
                    const row = document.createElement('div');
                    row.className = 'list-item';
                    const name = document.createElement('span');
                    name.textContent = hub.path;
                    const count = document.createElement('strong');
                    count.textContent = hub.inDegree + ' in';
                    row.appendChild(name);
                    row.appendChild(count);
                    row.addEventListener('click', () => vscode.postMessage({ command: 'focusNode', nodeId: hub.path }));
                    row.addEventListener('dblclick', () => vscode.postMessage({ command: 'openFile', nodeId: hub.path }));
                    hubsList.appendChild(row);
                });
            }

            document.getElementById('orphans-badge').textContent = String(orphanFiles.length);
            const orphansList = document.getElementById('orphans-list');
            if (orphanFiles.length === 0) {
                renderEmpty(orphansList, 'No orphan files found.');
            } else {
                orphansList.textContent = '';
                orphanFiles.slice(0, 100).forEach(file => {
                    const row = document.createElement('div');
                    row.className = 'list-item';
                    row.textContent = file;
                    row.addEventListener('click', () => vscode.postMessage({ command: 'focusNode', nodeId: file }));
                    row.addEventListener('dblclick', () => vscode.postMessage({ command: 'openFile', nodeId: file }));
                    orphansList.appendChild(row);
                });
            }
        });
    </script>
</body>
</html>`;
    }
}
