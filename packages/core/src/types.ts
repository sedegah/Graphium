export interface Dependency {
    path: string;
    symbols: string[];
    isReExport?: boolean;
}

export interface FileMetadata {
    dependencies: Dependency[];
    exports: string[];
    classes: string[];
    functions: string[];
}

export type CycleEdge = [string, string];

export interface HubMetric {
    path: string;
    inDegree: number;
    outDegree: number;
}

export interface GraphMetrics {
    totalFiles: number;
    tsFiles: number;
    jsFiles: number;
    totalEdges: number;
    cycleGroups: string[][];
    cycleEdges: CycleEdge[];
    circularNodes: string[];
    orphanFiles: string[];
    topHubs: HubMetric[];
}

export interface GraphResult {
    dependencyMap: Record<string, FileMetadata>;
    cycles: CycleEdge[];
    cycleGroups: string[][];
    metrics: GraphMetrics;
}

export interface TsConfigPaths {
    configDir: string;
    baseUrl?: string;
    paths?: Record<string, string[]>;
}

export interface ResolveOptions {
    fileSet?: ReadonlySet<string>;
    tsConfig?: TsConfigPaths | null;
}
