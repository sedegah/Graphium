import * as fs from 'fs';
import * as path from 'path';
import { FileMetadata, GraphResult, TsConfigPaths } from './types';
import { SOURCE_EXTENSIONS, normalizePath } from './resolver';
import { loadTsConfigPaths } from './tsconfig';
import { parseFileForDependenciesAsync } from './parser';
import { analyzeDependencyGraph } from './analyzer';

export const DEFAULT_EXCLUDE_DIRS = [
    'node_modules',
    'out',
    'dist',
    '.next',
    'coverage',
    '.git',
    'src/webview/libs',
    'media',
    'build',
    '__pycache__',
    '.vscode'
] as const;

export const MAX_SCAN_FILES = 4000;
const DEFAULT_CONCURRENCY = 24;

export interface CacheEntry {
    mtime: number;
    metadata: FileMetadata;
}

export interface ScanFilesOptions {
    rootPath: string;
    files: string[];
    cache?: Map<string, CacheEntry>;
    concurrency?: number;
    tsConfig?: TsConfigPaths | null;
    isCancelled?: () => boolean;
    onProgress?: (completed: number, total: number) => void;
    onError?: (filePath: string, error: unknown) => void;
}

export function discoverSourceFiles(
    rootPath: string,
    extraExcludes: string[] = [],
    maxFiles = MAX_SCAN_FILES
): { files: string[]; totalFound: number; truncated: boolean } {
    const results: string[] = [];
    const excludeSet = new Set<string>([...DEFAULT_EXCLUDE_DIRS, ...extraExcludes]);
    const validExts = new Set<string>(SOURCE_EXTENSIONS);
    let totalFound = 0;

    function walk(dir: string) {
        let entries: fs.Dirent[];
        try {
            entries = fs.readdirSync(dir, { withFileTypes: true });
        } catch {
            return;
        }

        for (const entry of entries) {
            const fullPath = path.join(dir, entry.name);
            const relPath = normalizePath(path.relative(rootPath, fullPath));

            if (entry.isDirectory()) {
                if (
                    excludeSet.has(entry.name) ||
                    excludeSet.has(relPath) ||
                    entry.name.startsWith('.')
                ) {
                    continue;
                }
                walk(fullPath);
            } else if (entry.isFile()) {
                const ext = path.extname(entry.name).toLowerCase();
                if (
                    validExts.has(ext) &&
                    !entry.name.endsWith('.d.ts') &&
                    !entry.name.endsWith('.min.js')
                ) {
                    totalFound++;
                    if (results.length < maxFiles) {
                        results.push(fullPath);
                    }
                }
            }
        }
    }

    walk(rootPath);
    return {
        files: results,
        totalFound,
        truncated: totalFound > maxFiles
    };
}

export async function scanFilesForGraph(
    options: ScanFilesOptions
): Promise<GraphResult | null> {
    const {
        rootPath,
        files,
        cache,
        concurrency = DEFAULT_CONCURRENCY,
        isCancelled,
        onProgress,
        onError
    } = options;

    const tsConfig = options.tsConfig !== undefined ? options.tsConfig : loadTsConfigPaths(rootPath);

    // Pre-build O(1) normalized file lookup set to avoid per-import fs.existsSync syscalls
    const fileSet = new Set<string>(
        files.map(f => normalizePath(path.relative(rootPath, f)))
    );

    const dependencyMap: Record<string, FileMetadata> = {};
    let nextIndex = 0;
    let completed = 0;
    let cancelled = false;

    const workerCount = Math.max(1, Math.min(concurrency, files.length));

    async function worker() {
        while (true) {
            if (cancelled || isCancelled?.()) {
                cancelled = true;
                return;
            }
            const currentIndex = nextIndex++;
            if (currentIndex >= files.length) {
                return;
            }

            const filePath = files[currentIndex];
            const relativePath = normalizePath(path.relative(rootPath, filePath));

            try {
                const stat = await fs.promises.stat(filePath);
                const mtime = stat.mtimeMs;
                const cached = cache?.get(filePath);

                if (cached && cached.mtime === mtime) {
                    dependencyMap[relativePath] = cached.metadata;
                } else {
                    const metadata = await parseFileForDependenciesAsync(filePath, rootPath, {
                        fileSet,
                        tsConfig
                    });
                    cache?.set(filePath, { mtime, metadata });
                    dependencyMap[relativePath] = metadata;
                }
            } catch (error) {
                onError?.(filePath, error);
            }

            completed++;
            if (completed % 25 === 0 || completed === files.length) {
                onProgress?.(completed, files.length);
            }
        }
    }

    await Promise.all(Array.from({ length: workerCount }, () => worker()));

    if (cancelled || isCancelled?.()) {
        return null;
    }

    return analyzeDependencyGraph(dependencyMap);
}
