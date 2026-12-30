(function () {
    const COLORS = {
        ts: '#3178c6',
        js: '#f1e05a',
        jsx: '#38bdf8',
        edge: '#6c7684',
        incoming: '#3fb950',
        outgoing: '#58a6ff',
        cycle: '#ff7a45',
        text: '#f5f6f8',
        bg: '#111418'
    };

    const host = window.__GRAPHIUM_HOST__ || {
        mode: 'cli',
        projectName: window.projectName || 'Project',
        openFile: null,
        savePng: null,
        saveMermaid: null,
        reportError: function (msg) {
            const display = document.getElementById('error-display');
            if (display) {
                display.style.display = 'block';
                display.textContent += 'Error: ' + msg + '\n';
            }
        }
    };

    function escapeHtml(value) {
        return String(value)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function getExtColor(filename) {
        if (filename.endsWith('.ts') || filename.endsWith('.tsx') || filename.endsWith('.mts') || filename.endsWith('.cts')) {
            return COLORS.ts;
        }
        if (filename.endsWith('.jsx')) {
            return COLORS.jsx;
        }
        if (filename.endsWith('.js') || filename.endsWith('.mjs') || filename.endsWith('.cjs')) {
            return COLORS.js;
        }
        return '#8c96a4';
    }

    function getFolder(fileId) {
        const idx = fileId.lastIndexOf('/');
        return idx === -1 ? '(root)' : fileId.slice(0, idx);
    }

    const graphData = window.graphData || {};
    const cycleData = Array.isArray(window.cycleData) ? window.cycleData : [];
    const cycleGroups = Array.isArray(window.cycleGroups) ? window.cycleGroups : [];
    const metrics = window.graphMetrics || null;

    const cyclePairs = new Set(cycleData.map((pair) => pair[0] + '->' + pair[1]));
    const circularNodes = new Set();
    cycleData.forEach((pair) => {
        if (Array.isArray(pair) && pair.length >= 2) {
            circularNodes.add(pair[0]);
            circularNodes.add(pair[1]);
        }
    });

    const nodeList = Object.keys(graphData).sort().map((id) => {
        const data = graphData[id] || {};
        return {
            id,
            label: id.split('/').pop() || id,
            folder: getFolder(id),
            searchText: id.toLowerCase(),
            color: getExtColor(id),
            isCircular: circularNodes.has(id),
            classes: Array.isArray(data.classes) ? data.classes : [],
            functions: Array.isArray(data.functions) ? data.functions : [],
            exports: Array.isArray(data.exports) ? data.exports : []
        };
    });

    const localSet = new Set(nodeList.map((n) => n.id));
    const edgeList = [];
    const inCounts = new Map();
    const outCounts = new Map();

    Object.keys(graphData).sort().forEach((source) => {
        const metadata = graphData[source] || {};
        const deps = Array.isArray(metadata.dependencies) ? metadata.dependencies : [];
        const seen = new Set();
        deps.forEach((dep) => {
            const depPath = typeof dep === 'string' ? dep : dep.path;
            if (localSet.has(depPath) && !seen.has(depPath)) {
                seen.add(depPath);
                edgeList.push({
                    id: source + '->' + depPath,
                    source,
                    target: depPath,
                    isCircular: cyclePairs.has(source + '->' + depPath),
                    symbols: Array.isArray(dep.symbols) ? dep.symbols.join(', ') : ''
                });
                outCounts.set(source, (outCounts.get(source) || 0) + 1);
                inCounts.set(depPath, (inCounts.get(depPath) || 0) + 1);
            }
        });
    });

    nodeList.forEach((n) => {
        n.inDegree = inCounts.get(n.id) || 0;
        n.outDegree = outCounts.get(n.id) || 0;
        n.nodeSize = Math.min(44, 22 + Math.sqrt(n.inDegree) * 6);
    });

    const derivedOrphans = metrics && Array.isArray(metrics.orphanFiles)
        ? metrics.orphanFiles
        : nodeList.filter((n) => n.inDegree === 0).map((n) => n.id);

    const derivedHubs = metrics && Array.isArray(metrics.topHubs)
        ? metrics.topHubs
        : nodeList
            .filter((n) => n.inDegree > 0)
            .map((n) => ({ path: n.id, inDegree: n.inDegree, outDegree: n.outDegree }))
            .sort((a, b) => b.inDegree - a.inDegree || a.path.localeCompare(b.path))
            .slice(0, 12);

    const derivedCycleGroups = cycleGroups.length > 0
        ? cycleGroups
        : (circularNodes.size > 0 ? [Array.from(circularNodes).sort()] : []);

    function buildMermaidText() {
        const lines = ['flowchart LR'];
        const idMap = new Map();
        nodeList.forEach((n, idx) => {
            const id = 'N' + idx;
            idMap.set(n.id, id);
            lines.push('    ' + id + '["' + n.id.replace(/"/g, '\\"') + '"]');
            if (n.isCircular) {
                lines.push('    style ' + id + ' stroke:#ff7a45,stroke-width:2px');
            }
        });
        edgeList.forEach((e, idx) => {
            const from = idMap.get(e.source);
            const to = idMap.get(e.target);
            if (!from || !to) return;
            lines.push('    ' + from + ' --> ' + to);
            if (e.isCircular) {
                lines.push('    linkStyle ' + idx + ' stroke:#ff7a45,stroke-width:2px');
            }
        });
        return lines.join('\n') + '\n';
    }

    const perfMode = {
        large: nodeList.length > 220 || edgeList.length > 500,
        huge: nodeList.length > 550 || edgeList.length > 1400
    };

    let cy = null;
    let lastLayoutName = 'cose';
    let fallbackApi = null;
    let groupByFolders = false;
    let cyclesOnly = false;
    let physicsEnabled = !perfMode.large;
    let selectedNodeId = null;
    let activeDrawerTab = 'cycles';
    let drawerOpen = false;
    let filterDebounceHandle = null;

    // Fluid damped spring physics (wakes on drag, sleeps at rest)
    let physicsRaf = null;
    let draggedNodeId = null;
    const velocities = new Map();

    // DOM refs
    const statFiles = document.getElementById('stat-files');
    const statEdges = document.getElementById('stat-edges');
    const statCycles = document.getElementById('stat-cycles');
    const statCycleWrap = document.getElementById('stat-cycle-wrap');
    const projectLabel = document.getElementById('brand-project');

    const filterInput = document.getElementById('filter');
    const togglePhysicsBtn = document.getElementById('toggle-physics');
    const toggleFoldersBtn = document.getElementById('toggle-folders');
    const toggleCyclesBtn = document.getElementById('toggle-cycles');
    const toggleDrawerBtn = document.getElementById('toggle-drawer');
    const fitButton = document.getElementById('fit');
    const resetButton = document.getElementById('reset');
    const exportPngBtn = document.getElementById('export');
    const exportMermaidBtn = document.getElementById('export-mermaid');

    const drawer = document.getElementById('drawer');
    const drawerClose = document.getElementById('drawer-close');
    const drawerBody = document.getElementById('drawer-body');
    const tabCountCycles = document.getElementById('tab-count-cycles');
    const tabCountHubs = document.getElementById('tab-count-hubs');
    const tabCountOrphans = document.getElementById('tab-count-orphans');

    const inspector = document.getElementById('inspector');
    const inspectorTitle = document.getElementById('inspector-title');
    const inspectorCyclePill = document.getElementById('inspector-cycle-pill');
    const inspectorPath = document.getElementById('inspector-path');
    const inspectorMetrics = document.getElementById('inspector-metrics');
    const inspectorOpen = document.getElementById('inspector-open');
    const inspectorClear = document.getElementById('inspector-clear');
    const inspectorClose = document.getElementById('inspector-close');

    // Populate header stats
    if (projectLabel) {
        projectLabel.textContent = host.projectName || 'Workspace';
        projectLabel.title = host.projectName || '';
    }
    if (statFiles) statFiles.textContent = String(nodeList.length);
    if (statEdges) statEdges.textContent = String(edgeList.length);
    if (statCycles) statCycles.textContent = String(derivedCycleGroups.length);
    if (statCycleWrap) statCycleWrap.classList.toggle('has-cycles', derivedCycleGroups.length > 0);
    if (tabCountCycles) tabCountCycles.textContent = String(derivedCycleGroups.length);
    if (tabCountHubs) tabCountHubs.textContent = String(derivedHubs.length);
    if (tabCountOrphans) tabCountOrphans.textContent = String(derivedOrphans.length);
    if (togglePhysicsBtn) togglePhysicsBtn.classList.toggle('active', physicsEnabled);
    if (inspectorOpen && typeof host.openFile !== 'function') {
        inspectorOpen.style.display = 'none';
    }

    function setDrawerOpen(open) {
        drawerOpen = Boolean(open);
        if (drawer) drawer.classList.toggle('hidden', !drawerOpen);
        if (toggleDrawerBtn) toggleDrawerBtn.classList.toggle('active', drawerOpen);
        if (inspector) inspector.classList.toggle('shifted', drawerOpen);
    }

    function focusNodeById(nodeId) {
        if (!cy || typeof nodeId !== 'string') {
            return;
        }
        const node = cy.getElementById(nodeId);
        if (node && node.length > 0 && !node.data('isFolder')) {
            cy.elements().show();
            focusNodeNeighborhood(node);
            cy.animate({
                center: { eles: node },
                zoom: Math.max(cy.zoom(), 1.15)
            }, { duration: 420, easing: 'ease-out-cubic' });
        }
    }

    function renderDrawerTab() {
        if (!drawerBody) return;
        drawerBody.textContent = '';

        if (activeDrawerTab === 'cycles') {
            if (derivedCycleGroups.length === 0) {
                const empty = document.createElement('div');
                empty.className = 'insight-empty';
                empty.textContent = 'No circular dependencies detected.';
                drawerBody.appendChild(empty);
                return;
            }
            derivedCycleGroups.forEach((group, idx) => {
                const card = document.createElement('div');
                card.className = 'cycle-card';
                const title = document.createElement('div');
                title.className = 'cycle-card-title';
                title.textContent = 'Cycle #' + (idx + 1) + ' (' + group.length + ' files)';
                card.appendChild(title);

                group.forEach((file) => {
                    const row = document.createElement('div');
                    row.className = 'cycle-card-file';
                    row.textContent = file;
                    row.title = typeof host.openFile === 'function'
                        ? 'Click to focus, double-click to open'
                        : 'Click to focus in graph';
                    row.addEventListener('click', () => focusNodeById(file));
                    if (typeof host.openFile === 'function') {
                        row.addEventListener('dblclick', () => host.openFile(file));
                    }
                    card.appendChild(row);
                });
                drawerBody.appendChild(card);
            });
            return;
        }

        if (activeDrawerTab === 'hubs') {
            if (derivedHubs.length === 0) {
                const empty = document.createElement('div');
                empty.className = 'insight-empty';
                empty.textContent = 'No imported hub files found.';
                drawerBody.appendChild(empty);
                return;
            }
            derivedHubs.forEach((hub) => {
                const row = document.createElement('div');
                row.className = 'insight-item';
                const p = document.createElement('span');
                p.className = 'insight-path';
                p.textContent = hub.path;
                const badge = document.createElement('span');
                badge.className = 'insight-badge';
                badge.textContent = hub.inDegree + ' in';
                row.appendChild(p);
                row.appendChild(badge);
                row.addEventListener('click', () => focusNodeById(hub.path));
                if (typeof host.openFile === 'function') {
                    row.addEventListener('dblclick', () => host.openFile(hub.path));
                }
                drawerBody.appendChild(row);
            });
            return;
        }

        // Orphans
        if (derivedOrphans.length === 0) {
            const empty = document.createElement('div');
            empty.className = 'insight-empty';
            empty.textContent = 'No orphan files found.';
            drawerBody.appendChild(empty);
            return;
        }
        derivedOrphans.slice(0, 120).forEach((file) => {
            const row = document.createElement('div');
            row.className = 'insight-item';
            const p = document.createElement('span');
            p.className = 'insight-path';
            p.textContent = file;
            const badge = document.createElement('span');
            badge.className = 'insight-badge';
            badge.textContent = '0 in';
            row.appendChild(p);
            row.appendChild(badge);
            row.addEventListener('click', () => focusNodeById(file));
            if (typeof host.openFile === 'function') {
                row.addEventListener('dblclick', () => host.openFile(file));
            }
            drawerBody.appendChild(row);
        });
    }

    function stopPhysics() {
        if (physicsRaf !== null) {
            window.cancelAnimationFrame(physicsRaf);
            physicsRaf = null;
        }
        velocities.clear();
    }

    function wakePhysics() {
        if (!physicsEnabled || !cy || perfMode.large || physicsRaf !== null) {
            return;
        }

        const step = () => {
            if (!cy || !physicsEnabled) {
                stopPhysics();
                return;
            }

            const fileNodes = cy.nodes().not('[?isFolder]').filter(':visible');
            const edges = cy.edges().filter(':visible');
            const forces = new Map();

            fileNodes.forEach((n) => {
                forces.set(n.id(), { fx: 0, fy: 0 });
                if (!velocities.has(n.id())) {
                    velocities.set(n.id(), { vx: 0, vy: 0 });
                }
            });

            // Edge spring attraction
            const idealLength = 130;
            const springK = 0.018;
            edges.forEach((edge) => {
                const src = edge.source();
                const tgt = edge.target();
                if (!src.visible() || !tgt.visible()) return;
                const p1 = src.position();
                const p2 = tgt.position();
                const dx = p2.x - p1.x;
                const dy = p2.y - p1.y;
                const dist = Math.hypot(dx, dy) || 0.001;
                const force = springK * (dist - idealLength);
                const fx = (dx / dist) * force;
                const fy = (dy / dist) * force;
                const f1 = forces.get(src.id());
                const f2 = forces.get(tgt.id());
                if (f1) { f1.fx += fx; f1.fy += fy; }
                if (f2) { f2.fx -= fx; f2.fy -= fy; }
            });

            // Soft local repulsion
            const nodeArr = fileNodes.toArray();
            const repulsionK = 2800;
            const maxRepelDistSq = 230 * 230;
            for (let i = 0; i < nodeArr.length; i++) {
                const a = nodeArr[i];
                const pa = a.position();
                const fa = forces.get(a.id());
                for (let j = i + 1; j < nodeArr.length; j++) {
                    const b = nodeArr[j];
                    const pb = b.position();
                    const dx = pb.x - pa.x;
                    const dy = pb.y - pa.y;
                    const distSq = dx * dx + dy * dy;
                    if (distSq > maxRepelDistSq) continue;
                    const dist = Math.sqrt(distSq) || 0.5;
                    const rep = repulsionK / (distSq + 180);
                    const fx = (dx / dist) * rep;
                    const fy = (dy / dist) * rep;
                    const fb = forces.get(b.id());
                    if (fa) { fa.fx -= fx; fa.fy -= fy; }
                    if (fb) { fb.fx += fx; fb.fy += fy; }
                }
            }

            let totalEnergy = 0;
            const damping = 0.82;
            const maxSpeed = 18;

            cy.batch(() => {
                nodeArr.forEach((node) => {
                    const id = node.id();
                    if (id === draggedNodeId) {
                        velocities.set(id, { vx: 0, vy: 0 });
                        return;
                    }
                    const f = forces.get(id);
                    const v = velocities.get(id);
                    if (!f || !v) return;
                    v.vx = (v.vx + f.fx) * damping;
                    v.vy = (v.vy + f.fy) * damping;
                    const speed = Math.hypot(v.vx, v.vy);
                    if (speed > maxSpeed) {
                        v.vx = (v.vx / speed) * maxSpeed;
                        v.vy = (v.vy / speed) * maxSpeed;
                    }
                    if (speed > 0.04) {
                        const pos = node.position();
                        node.position({ x: pos.x + v.vx, y: pos.y + v.vy });
                        totalEnergy += speed;
                    }
                });
            });

            if (draggedNodeId !== null || totalEnergy > 0.35) {
                physicsRaf = window.requestAnimationFrame(step);
            } else {
                physicsRaf = null;
            }
        };

        physicsRaf = window.requestAnimationFrame(step);
    }

    function hideInspector() {
        selectedNodeId = null;
        if (inspector) {
            inspector.style.display = 'none';
        }
    }

    function showInspector(nodeData) {
        if (!inspector || !nodeData) {
            return;
        }
        selectedNodeId = nodeData.id;
        inspectorTitle.textContent = nodeData.label;
        inspectorPath.textContent = nodeData.id;
        if (inspectorCyclePill) {
            inspectorCyclePill.style.display = nodeData.isCircular ? 'inline-block' : 'none';
        }
        inspectorMetrics.textContent = '';

        const items = [
            ['Dependents', String(nodeData.inDegree || 0)],
            ['Dependencies', String(nodeData.outDegree || 0)],
            ['Exports', String((nodeData.exports || []).length)],
            ['Classes / Fns', String((nodeData.classes || []).length) + ' / ' + String((nodeData.functions || []).length)]
        ];

        items.forEach(([label, val]) => {
            const chip = document.createElement('div');
            chip.className = 'metric-chip';
            const l = document.createElement('span');
            l.textContent = label;
            const s = document.createElement('strong');
            s.textContent = val;
            chip.appendChild(l);
            chip.appendChild(s);
            inspectorMetrics.appendChild(chip);
        });

        inspector.classList.toggle('shifted', drawerOpen);
        inspector.style.display = 'block';
    }

    function registerPluginsIfAvailable() {
        try {
            if (typeof window.cytoscape !== 'function') return;
            if (typeof window.cytoscapeFcose !== 'undefined') {
                window.cytoscape.use(window.cytoscapeFcose);
            }
        } catch (e) {
            host.reportError('Plugin registration failed: ' + String(e));
        }
    }

    function getNodeClientRect(node, container) {
        const cRect = container.getBoundingClientRect();
        const bb = node.renderedBoundingBox({ includeLabels: false });
        return {
            width: bb.w,
            height: bb.h,
            top: cRect.top + bb.y1,
            bottom: cRect.top + bb.y2,
            left: cRect.left + bb.x1,
            right: cRect.left + bb.x2,
            x: cRect.left + bb.x1,
            y: cRect.top + bb.y1
        };
    }

    function buildCytoscapeElements(withFolders) {
        const elements = [];
        if (withFolders) {
            const folders = Array.from(new Set(nodeList.map((n) => n.folder))).sort();
            folders.forEach((folder) => {
                elements.push({
                    data: { id: 'folder:' + folder, label: folder, isFolder: true }
                });
            });
        }
        nodeList.forEach((node) => {
            elements.push({
                data: Object.assign({}, node, withFolders ? { parent: 'folder:' + node.folder } : {})
            });
        });
        edgeList.forEach((edge) => {
            elements.push({ data: edge });
        });
        return elements;
    }

    function runLayout() {
        if (!cy) return;
        stopPhysics();
        cy.layout({
            name: lastLayoutName,
            fit: true,
            padding: 64,
            animate: !perfMode.large,
            animationDuration: 620,
            animationEasing: 'ease-out-cubic',
            nodeDimensionsIncludeLabels: true
        }).run();
    }

    function clearSelectionHighlight() {
        hideInspector();
        if (cy) {
            cy.elements().removeClass('selected incoming outgoing dimmed');
        }
    }

    function focusNodeNeighborhood(node) {
        if (!cy || !node || node.length === 0 || node.data('isFolder')) return;
        cy.elements().removeClass('selected incoming outgoing dimmed');

        const incomers = node.incomers();
        const outgoers = node.outgoers();
        const keep = node.union(incomers).union(outgoers);

        cy.elements().not(keep).not('[?isFolder]').addClass('dimmed');
        node.addClass('selected');
        incomers.addClass('incoming');
        outgoers.addClass('outgoing');
        showInspector(node.data());
    }

    function applyCombinedFilters() {
        const query = (filterInput && filterInput.value ? filterInput.value : '').trim().toLowerCase();

        if (cy) {
            cy.batch(() => {
                const fileNodes = cy.nodes().not('[?isFolder]');
                const edges = cy.edges();
                const folders = cy.nodes('[?isFolder]');

                if (!query && !cyclesOnly) {
                    cy.elements().show();
                    return;
                }

                fileNodes.hide();
                edges.hide();

                let matched = fileNodes;
                if (cyclesOnly) {
                    matched = matched.filter((n) => Boolean(n.data('isCircular')));
                }
                if (query) {
                    matched = matched.filter((n) => (n.data('searchText') || '').indexOf(query) >= 0);
                }

                matched.show();

                if (cyclesOnly && !query) {
                    edges.filter((e) => Boolean(e.data('isCircular'))).show();
                } else {
                    const connected = matched.connectedEdges();
                    connected.show();
                    connected.connectedNodes().show();
                }

                folders.forEach((folder) => {
                    if (folder.children().some((c) => c.visible())) {
                        folder.show();
                    } else {
                        folder.hide();
                    }
                });
            });
            return;
        }

        if (fallbackApi) {
            fallbackApi.applyFilter(query, cyclesOnly);
        }
    }

    function renderWithCytoscape(container) {
        if (typeof window.cytoscape !== 'function') return false;

        const canUseFcose = typeof window.cytoscapeFcose !== 'undefined';
        lastLayoutName = canUseFcose && !perfMode.large ? 'fcose' : 'cose';

        if (cy) {
            cy.destroy();
            cy = null;
        }

        container.innerHTML = '';

        const crispPixelRatio = perfMode.huge
            ? 1
            : Math.min(Math.max(window.devicePixelRatio || 1, 2), 3);

        cy = window.cytoscape({
            container,
            elements: buildCytoscapeElements(groupByFolders),
            pixelRatio: crispPixelRatio,
            hideEdgesOnViewport: perfMode.huge,
            textureOnViewport: perfMode.huge,
            wheelSensitivity: 0.25,
            minZoom: 0.12,
            maxZoom: 3.5,
            style: [
                {
                    selector: 'node[?isFolder]',
                    style: {
                        'background-color': '#181c22',
                        'background-opacity': 0.55,
                        'border-color': 'rgba(245, 246, 248, 0.16)',
                        'border-width': 1,
                        'border-style': 'dashed',
                        'label': 'data(label)',
                        'color': '#8c96a4',
                        'font-size': '10px',
                        'font-weight': 600,
                        'text-valign': 'top',
                        'text-halign': 'center',
                        'text-margin-y': -6,
                        'padding': '20px',
                        'shape': 'roundrectangle'
                    }
                },
                {
                    selector: 'node[!isFolder]',
                    style: {
                        'background-color': 'data(color)',
                        'label': 'data(label)',
                        'color': COLORS.text,
                        'font-size': '11px',
                        'font-weight': 500,
                        'text-outline-width': 2,
                        'text-outline-color': COLORS.bg,
                        'text-outline-opacity': 0.88,
                        'min-zoomed-font-size': perfMode.large ? 11 : 7,
                        'text-valign': 'bottom',
                        'text-halign': 'center',
                        'text-margin-y': 7,
                        'width': 'data(nodeSize)',
                        'height': 'data(nodeSize)',
                        'border-width': 2,
                        'border-color': '#f5f6f8',
                        'transition-property': 'opacity, border-color, border-width, background-color',
                        'transition-duration': '180ms',
                        'transition-timing-function': 'ease-out'
                    }
                },
                {
                    selector: 'edge',
                    style: {
                        'width': 1.5,
                        'line-color': COLORS.edge,
                        'target-arrow-color': COLORS.edge,
                        'target-arrow-shape': 'triangle',
                        'curve-style': perfMode.huge ? 'haystack' : 'bezier',
                        'opacity': 0.68,
                        'transition-property': 'opacity, line-color, target-arrow-color, width',
                        'transition-duration': '180ms',
                        'transition-timing-function': 'ease-out'
                    }
                },
                {
                    selector: 'node[?isCircular]',
                    style: {
                        'border-width': 3,
                        'border-color': COLORS.cycle
                    }
                },
                {
                    selector: 'edge[?isCircular]',
                    style: {
                        'line-color': COLORS.cycle,
                        'target-arrow-color': COLORS.cycle,
                        'width': 2.5,
                        'opacity': 1
                    }
                },
                {
                    selector: '.dimmed',
                    style: { 'opacity': 0.14 }
                },
                {
                    selector: 'node.selected',
                    style: {
                        'border-width': 3.5,
                        'border-color': '#ffffff',
                        'opacity': 1
                    }
                },
                {
                    selector: 'node.incoming',
                    style: {
                        'border-width': 3,
                        'border-color': COLORS.incoming,
                        'opacity': 1
                    }
                },
                {
                    selector: 'edge.incoming',
                    style: {
                        'line-color': COLORS.incoming,
                        'target-arrow-color': COLORS.incoming,
                        'width': 2.5,
                        'opacity': 1
                    }
                },
                {
                    selector: 'node.outgoing',
                    style: {
                        'border-width': 3,
                        'border-color': COLORS.outgoing,
                        'opacity': 1
                    }
                },
                {
                    selector: 'edge.outgoing',
                    style: {
                        'line-color': COLORS.outgoing,
                        'target-arrow-color': COLORS.outgoing,
                        'width': 2.5,
                        'opacity': 1
                    }
                }
            ],
            layout: {
                name: lastLayoutName,
                fit: true,
                padding: 64,
                animate: !perfMode.large,
                animationDuration: 650,
                animationEasing: 'ease-out-cubic',
                nodeDimensionsIncludeLabels: true
            }
        });

        cy.on('tap', 'node[!isFolder]', (evt) => {
            focusNodeNeighborhood(evt.target);
        });

        cy.on('dbltap', 'node[!isFolder]', (evt) => {
            if (typeof host.openFile === 'function') {
                host.openFile(evt.target.id());
            }
        });

        cy.on('tap', (evt) => {
            if (evt.target === cy) {
                clearSelectionHighlight();
            }
        });

        cy.on('grab', 'node[!isFolder]', (evt) => {
            draggedNodeId = evt.target.id();
            wakePhysics();
        });

        cy.on('drag', 'node[!isFolder]', () => {
            wakePhysics();
        });

        cy.on('free', 'node[!isFolder]', () => {
            draggedNodeId = null;
            wakePhysics();
        });

        if (typeof window.tippy === 'function' && !perfMode.large) {
            cy.nodes().not('[?isFolder]').forEach((node) => {
                const data = node.data();
                const content =
                    '<div class="tt-simple">' +
                    '<div class="tt-title">' + escapeHtml(data.label) + '</div>' +
                    '<div class="tt-path">' + escapeHtml(data.id) + '</div>' +
                    '<hr class="tt-divider">' +
                    '<div>In: ' + (data.inDegree || 0) + ' &middot; Out: ' + (data.outDegree || 0) + '</div>' +
                    '<div>Exports: ' + (data.exports ? data.exports.length : 0) +
                    ' &middot; Classes: ' + (data.classes ? data.classes.length : 0) +
                    ' &middot; Functions: ' + (data.functions ? data.functions.length : 0) + '</div>' +
                    (data.isCircular ? '<div class="tt-cycle">Part of a circular dependency</div>' : '') +
                    '</div>';

                try {
                    const tip = window.tippy(document.createElement('div'), {
                        getReferenceClientRect: () => getNodeClientRect(node, container),
                        content,
                        allowHTML: true,
                        interactive: false,
                        appendTo: document.body
                    });
                    node.on('mouseover', () => tip.show());
                    node.on('mouseout', () => tip.hide());
                    node.on('drag', () => tip.hide());
                } catch {
                    // Non-critical
                }
            });
        }

        applyCombinedFilters();
        return true;
    }

    function renderFallbackSvg(container) {
        const width = Math.max(container.clientWidth || 900, 900);
        const height = Math.max(container.clientHeight || 600, 600);
        const xmlns = 'http://www.w3.org/2000/svg';
        const svg = document.createElementNS(xmlns, 'svg');
        svg.setAttribute('xmlns', xmlns);
        svg.setAttribute('viewBox', '0 0 ' + width + ' ' + height);
        svg.setAttribute('width', '100%');
        svg.setAttribute('height', '100%');
        svg.style.display = 'block';
        svg.style.background = COLORS.bg;

        const cx = width / 2;
        const cyPos = height / 2;
        const radius = Math.max(150, Math.min(width, height) * 0.34);
        const positions = new Map();
        nodeList.forEach((node, idx) => {
            const angle = (idx / Math.max(nodeList.length, 1)) * Math.PI * 2;
            positions.set(node.id, { x: cx + radius * Math.cos(angle), y: cyPos + radius * Math.sin(angle) });
        });

        const edgeRefs = [];
        edgeList.forEach((edge) => {
            const src = positions.get(edge.source);
            const dst = positions.get(edge.target);
            if (!src || !dst) return;
            const line = document.createElementNS(xmlns, 'line');
            line.setAttribute('x1', String(src.x));
            line.setAttribute('y1', String(src.y));
            line.setAttribute('x2', String(dst.x));
            line.setAttribute('y2', String(dst.y));
            line.setAttribute('stroke', edge.isCircular ? COLORS.cycle : COLORS.edge);
            line.setAttribute('stroke-width', edge.isCircular ? '2.2' : '1.4');
            svg.appendChild(line);
            edgeRefs.push({ edge, line });
        });

        const nodeRefs = [];
        nodeList.forEach((node) => {
            const p = positions.get(node.id);
            if (!p) return;
            const g = document.createElementNS(xmlns, 'g');
            g.style.cursor = 'pointer';
            const circle = document.createElementNS(xmlns, 'circle');
            circle.setAttribute('cx', String(p.x));
            circle.setAttribute('cy', String(p.y));
            circle.setAttribute('r', '12');
            circle.setAttribute('fill', node.color);
            circle.setAttribute('stroke', node.isCircular ? COLORS.cycle : '#f5f6f8');
            circle.setAttribute('stroke-width', node.isCircular ? '2.5' : '1.8');
            const label = document.createElementNS(xmlns, 'text');
            label.setAttribute('x', String(p.x));
            label.setAttribute('y', String(p.y + 24));
            label.setAttribute('fill', '#f5f6f8');
            label.setAttribute('font-size', '11');
            label.setAttribute('text-anchor', 'middle');
            label.textContent = node.label;
            g.appendChild(circle);
            g.appendChild(label);
            if (typeof host.openFile === 'function') {
                g.addEventListener('click', () => host.openFile(node.id));
            }
            svg.appendChild(g);
            nodeRefs.push({ node, g });
        });

        container.innerHTML = '';
        container.appendChild(svg);

        return {
            applyFilter(raw, onlyCycles) {
                const value = (raw || '').toLowerCase();
                const visible = new Set();
                nodeRefs.forEach((entry) => {
                    const hit = (!onlyCycles || entry.node.isCircular) &&
                        (!value || entry.node.id.toLowerCase().indexOf(value) >= 0);
                    entry.g.style.display = hit ? '' : 'none';
                    if (hit) visible.add(entry.node.id);
                });
                edgeRefs.forEach((entry) => {
                    entry.line.style.display =
                        (visible.has(entry.edge.source) && visible.has(entry.edge.target)) ? '' : 'none';
                });
            },
            reset() { this.applyFilter('', false); },
            exportPng() {
                const serialized = new XMLSerializer().serializeToString(svg);
                const blob = new Blob([serialized], { type: 'image/svg+xml;charset=utf-8' });
                const url = URL.createObjectURL(blob);
                const img = new Image();
                img.onload = () => {
                    try {
                        const canvas = document.createElement('canvas');
                        canvas.width = width;
                        canvas.height = height;
                        const ctx = canvas.getContext('2d');
                        if (ctx) {
                            ctx.fillStyle = COLORS.bg;
                            ctx.fillRect(0, 0, width, height);
                            ctx.drawImage(img, 0, 0);
                            const b64 = canvas.toDataURL('image/png').replace(/^data:image\/png;base64,/, '');
                            triggerPngSave(b64);
                        }
                    } finally {
                        URL.revokeObjectURL(url);
                    }
                };
                img.onerror = () => URL.revokeObjectURL(url);
                img.src = url;
            }
        };
    }

    function triggerPngSave(base64Data) {
        if (typeof host.savePng === 'function') {
            host.savePng(base64Data);
            return;
        }
        const byteChars = atob(base64Data);
        const bytes = new Uint8Array(byteChars.length);
        for (let i = 0; i < byteChars.length; i++) {
            bytes[i] = byteChars.charCodeAt(i);
        }
        const blob = new Blob([bytes], { type: 'image/png' });
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = (host.projectName || 'graphium').replace(/[^a-z0-9-_]+/gi, '-').toLowerCase() + '-graph.png';
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 1500);
    }

    function triggerExportPng() {
        if (cy) {
            const b64 = cy.png({ output: 'base64', bg: COLORS.bg, full: true, scale: 2 });
            triggerPngSave(b64);
            return;
        }
        if (fallbackApi) {
            fallbackApi.exportPng();
        }
    }

    function triggerExportMermaid() {
        const mmd = buildMermaidText();
        if (typeof host.saveMermaid === 'function') {
            host.saveMermaid(mmd);
            return;
        }
        const blob = new Blob([mmd], { type: 'text/plain;charset=utf-8' });
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = (host.projectName || 'graphium').replace(/[^a-z0-9-_]+/gi, '-').toLowerCase() + '-graph.mmd';
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 1500);
    }

    // Boot
    renderDrawerTab();
    if (host.mode === 'cli' && derivedCycleGroups.length > 0) {
        setDrawerOpen(true);
    }

    (function boot() {
        const container = document.getElementById('cy');
        if (!container) return;
        if (nodeList.length === 0) {
            container.innerHTML = '<div class="loading-state">No JS/TS files found to visualize.</div>';
            return;
        }
        registerPluginsIfAvailable();
        try {
            const ok = renderWithCytoscape(container);
            if (!ok) {
                fallbackApi = renderFallbackSvg(container);
            }
        } catch (e) {
            host.reportError('Cytoscape initialization failed: ' + String(e));
            fallbackApi = renderFallbackSvg(container);
        }
    })();

    // Bind controls
    if (filterInput) {
        filterInput.addEventListener('input', () => {
            if (filterDebounceHandle) window.clearTimeout(filterDebounceHandle);
            filterDebounceHandle = window.setTimeout(applyCombinedFilters, 90);
        });
    }

    if (togglePhysicsBtn) {
        togglePhysicsBtn.addEventListener('click', () => {
            physicsEnabled = !physicsEnabled;
            togglePhysicsBtn.classList.toggle('active', physicsEnabled);
            if (!physicsEnabled) stopPhysics();
            else wakePhysics();
        });
    }

    if (toggleFoldersBtn) {
        toggleFoldersBtn.addEventListener('click', () => {
            groupByFolders = !groupByFolders;
            toggleFoldersBtn.classList.toggle('active', groupByFolders);
            stopPhysics();
            clearSelectionHighlight();
            const container = document.getElementById('cy');
            if (container) renderWithCytoscape(container);
        });
    }

    if (toggleCyclesBtn) {
        toggleCyclesBtn.addEventListener('click', () => {
            cyclesOnly = !cyclesOnly;
            toggleCyclesBtn.classList.toggle('active', cyclesOnly);
            applyCombinedFilters();
        });
    }

    if (toggleDrawerBtn) {
        toggleDrawerBtn.addEventListener('click', () => setDrawerOpen(!drawerOpen));
    }
    if (drawerClose) {
        drawerClose.addEventListener('click', () => setDrawerOpen(false));
    }
    document.querySelectorAll('.drawer-tab').forEach((tab) => {
        tab.addEventListener('click', () => {
            document.querySelectorAll('.drawer-tab').forEach((t) => t.classList.remove('active'));
            tab.classList.add('active');
            activeDrawerTab = tab.dataset.tab || 'cycles';
            renderDrawerTab();
        });
    });

    if (fitButton) {
        fitButton.addEventListener('click', () => {
            if (cy) {
                cy.animate({
                    fit: { eles: cy.elements(':visible'), padding: 64 },
                    duration: 420,
                    easing: 'ease-out-cubic'
                });
            }
        });
    }

    if (resetButton) {
        resetButton.addEventListener('click', () => {
            if (filterInput) filterInput.value = '';
            cyclesOnly = false;
            if (toggleCyclesBtn) toggleCyclesBtn.classList.remove('active');
            clearSelectionHighlight();
            if (cy) {
                cy.elements().show();
                runLayout();
                return;
            }
            if (fallbackApi) fallbackApi.reset();
        });
    }

    if (inspectorOpen) {
        inspectorOpen.addEventListener('click', () => {
            if (selectedNodeId && typeof host.openFile === 'function') {
                host.openFile(selectedNodeId);
            }
        });
    }
    if (inspectorClear) inspectorClear.addEventListener('click', clearSelectionHighlight);
    if (inspectorClose) inspectorClose.addEventListener('click', clearSelectionHighlight);
    if (exportPngBtn) exportPngBtn.addEventListener('click', triggerExportPng);
    if (exportMermaidBtn) exportMermaidBtn.addEventListener('click', triggerExportMermaid);

    window.addEventListener('keydown', (evt) => {
        if ((evt.metaKey || evt.ctrlKey) && evt.key.toLowerCase() === 'k') {
            evt.preventDefault();
            if (filterInput) {
                filterInput.focus();
                filterInput.select();
            }
        } else if (evt.key === 'Escape') {
            if (filterInput && filterInput.value) {
                filterInput.value = '';
                applyCombinedFilters();
            }
            clearSelectionHighlight();
        }
    });

    // External command API (used by VS Code extension postMessage)
    window.__GRAPHIUM_API__ = {
        triggerExportPng,
        triggerExportMermaid,
        focusNode: focusNodeById,
        focusFilter() {
            if (filterInput) {
                filterInput.focus();
                filterInput.select();
            }
        },
        applyFilter(query) {
            if (filterInput) {
                filterInput.value = typeof query === 'string' ? query : '';
                applyCombinedFilters();
            }
        }
    };
})();
