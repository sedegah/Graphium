import * as path from 'path';
import { CycleEdge, FileMetadata, GraphMetrics, GraphResult } from './types';
import { JS_EXTENSIONS, TS_EXTENSIONS } from './resolver';

/**
 * Finds all strongly connected components (Tarjan's algorithm) that represent
 * circular dependencies (components of size >= 2, plus self-loops).
 * Every edge (u, v) whose endpoints belong to the same cycle group is included
 * in cycleEdges so multi-node cycles (A -> B -> C -> A) highlight completely.
 */
export function analyzeDependencyGraph(
    dependencyMap: Record<string, FileMetadata>
): GraphResult {
    const nodes = Object.keys(dependencyMap).sort();
    const localFiles = new Set(nodes);

    // Build deduplicated local adjacency list and degree counters
    const adjacency = new Map<string, string[]>();
    const inDegree = new Map<string, number>();
    const outDegree = new Map<string, number>();

    for (const node of nodes) {
        inDegree.set(node, 0);
        outDegree.set(node, 0);
    }

    let totalEdges = 0;
    for (const source of nodes) {
        const deps = dependencyMap[source]?.dependencies || [];
        const targets: string[] = [];
        const seen = new Set<string>();

        for (const dep of deps) {
            if (localFiles.has(dep.path) && !seen.has(dep.path)) {
                seen.add(dep.path);
                targets.push(dep.path);
                inDegree.set(dep.path, (inDegree.get(dep.path) || 0) + 1);
                totalEdges++;
            }
        }

        adjacency.set(source, targets);
        outDegree.set(source, targets.length);
    }

    // Tarjan's Strongly Connected Components
    let index = 0;
    const indices = new Map<string, number>();
    const lowlink = new Map<string, number>();
    const onStack = new Set<string>();
    const stack: string[] = [];
    const cycleGroups: string[][] = [];

    function strongConnect(v: string) {
        indices.set(v, index);
        lowlink.set(v, index);
        index++;
        stack.push(v);
        onStack.add(v);

        const neighbors = adjacency.get(v) || [];
        for (const w of neighbors) {
            if (!indices.has(w)) {
                strongConnect(w);
                lowlink.set(v, Math.min(lowlink.get(v)!, lowlink.get(w)!));
            } else if (onStack.has(w)) {
                lowlink.set(v, Math.min(lowlink.get(v)!, indices.get(w)!));
            }
        }

        if (lowlink.get(v) === indices.get(v)) {
            const component: string[] = [];
            while (true) {
                const w = stack.pop()!;
                onStack.delete(w);
                component.push(w);
                if (w === v) {
                    break;
                }
            }

            if (component.length > 1) {
                cycleGroups.push(component.sort());
            } else if (component.length === 1) {
                // Check for self-loop
                const single = component[0];
                if ((adjacency.get(single) || []).includes(single)) {
                    cycleGroups.push([single]);
                }
            }
        }
    }

    for (const node of nodes) {
        if (!indices.has(node)) {
            strongConnect(node);
        }
    }

    const cycleEdges: CycleEdge[] = [];
    const circularNodeSet = new Set<string>();

    for (const group of cycleGroups) {
        const groupSet = new Set(group);
        for (const node of group) {
            circularNodeSet.add(node);
            const neighbors = adjacency.get(node) || [];
            for (const target of neighbors) {
                if (groupSet.has(target)) {
                    cycleEdges.push([node, target]);
                }
            }
        }
    }

    let tsFiles = 0;
    let jsFiles = 0;
    const orphanFiles: string[] = [];

    for (const node of nodes) {
        const ext = path.extname(node).toLowerCase();
        if (TS_EXTENSIONS.has(ext)) {
            tsFiles++;
        } else if (JS_EXTENSIONS.has(ext)) {
            jsFiles++;
        }

        if ((inDegree.get(node) || 0) === 0) {
            orphanFiles.push(node);
        }
    }

    const topHubs = nodes
        .map(node => ({
            path: node,
            inDegree: inDegree.get(node) || 0,
            outDegree: outDegree.get(node) || 0
        }))
        .filter(h => h.inDegree > 0)
        .sort((a, b) => b.inDegree - a.inDegree || a.path.localeCompare(b.path))
        .slice(0, 10);

    const metrics: GraphMetrics = {
        totalFiles: nodes.length,
        tsFiles,
        jsFiles,
        totalEdges,
        cycleGroups,
        cycleEdges,
        circularNodes: Array.from(circularNodeSet).sort(),
        orphanFiles,
        topHubs
    };

    return {
        dependencyMap,
        cycles: cycleEdges,
        cycleGroups,
        metrics
    };
}

export function escapeHtml(input: string): string {
    return String(input)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

export function escapeForInlineScript(json: string): string {
    return json
        .replace(/<\//g, '<\\/')
        .replace(/<!--/g, '<\\!--')
        .replace(/\u2028/g, '\\u2028')
        .replace(/\u2029/g, '\\u2029');
}

export function toMermaid(result: GraphResult): string {
    const lines: string[] = ['flowchart LR'];
    const nodes = Object.keys(result.dependencyMap).sort();
    const localFiles = new Set(nodes);
    const idMap = new Map<string, string>();
    const cycleEdgeSet = new Set(result.cycles.map(([s, t]) => `${s}->${t}`));
    const circularNodes = new Set(result.metrics.circularNodes);

    nodes.forEach((node, idx) => {
        const id = `N${idx}`;
        idMap.set(node, id);
        const safeLabel = node.replace(/"/g, '\\"');
        lines.push(`    ${id}["${safeLabel}"]`);
        if (circularNodes.has(node)) {
            lines.push(`    style ${id} stroke:#f85149,stroke-width:2px`);
        }
    });

    const cycleLinkIndices: number[] = [];
    let linkIndex = 0;

    for (const source of nodes) {
        const seen = new Set<string>();
        for (const dep of result.dependencyMap[source]?.dependencies || []) {
            if (!localFiles.has(dep.path) || seen.has(dep.path)) {
                continue;
            }
            seen.add(dep.path);
            const fromId = idMap.get(source)!;
            const toId = idMap.get(dep.path)!;
            lines.push(`    ${fromId} --> ${toId}`);
            if (cycleEdgeSet.has(`${source}->${dep.path}`)) {
                cycleLinkIndices.push(linkIndex);
            }
            linkIndex++;
        }
    }

    for (const idx of cycleLinkIndices) {
        lines.push(`    linkStyle ${idx} stroke:#f85149,stroke-width:2px`);
    }

    return lines.join('\n') + '\n';
}
