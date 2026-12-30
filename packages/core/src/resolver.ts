import * as fs from 'fs';
import * as path from 'path';
import { ResolveOptions, TsConfigPaths } from './types';

export const SOURCE_EXTENSIONS = [
    '.ts',
    '.tsx',
    '.mts',
    '.cts',
    '.js',
    '.jsx',
    '.mjs',
    '.cjs'
] as const;

export const TS_EXTENSIONS = new Set(['.ts', '.tsx', '.mts', '.cts']);
export const JS_EXTENSIONS = new Set(['.js', '.jsx', '.mjs', '.cjs']);

const JS_TO_TS_EXTENSION_MAP: Record<string, string[]> = {
    '.js': ['.ts', '.tsx', '.js', '.jsx'],
    '.jsx': ['.tsx', '.jsx', '.ts', '.js'],
    '.mjs': ['.mts', '.mjs'],
    '.cjs': ['.cts', '.cjs']
};

export function normalizePath(p: string): string {
    return p.replace(/\\/g, '/');
}

function fileExists(
    absoluteCandidate: string,
    rootPath: string,
    fileSet?: ReadonlySet<string>
): string | null {
    const rel = normalizePath(path.relative(rootPath, absoluteCandidate));
    if (rel.startsWith('..') || path.isAbsolute(rel)) {
        return null;
    }

    if (fileSet) {
        return fileSet.has(rel) ? rel : null;
    }

    try {
        if (fs.existsSync(absoluteCandidate) && fs.statSync(absoluteCandidate).isFile()) {
            return rel;
        }
    } catch {
        // Ignore inaccessible paths
    }
    return null;
}

function probeCandidate(
    absoluteBase: string,
    rootPath: string,
    fileSet?: ReadonlySet<string>
): string | null {
    const ext = path.extname(absoluteBase).toLowerCase();

    // 1. Exact match if extension is present
    if (ext) {
        const exact = fileExists(absoluteBase, rootPath, fileSet);
        if (exact) {
            return exact;
        }

        // 2. TypeScript ESM imports often use .js/.jsx/.mjs/.cjs to refer to .ts/.tsx/.mts/.cts
        const remapped = JS_TO_TS_EXTENSION_MAP[ext];
        if (remapped) {
            const stem = absoluteBase.slice(0, -ext.length);
            for (const candidateExt of remapped) {
                const hit = fileExists(stem + candidateExt, rootPath, fileSet);
                if (hit) {
                    return hit;
                }
            }
        }
    }

    // 3. Extensionless file probing (also handles dotted filenames like foo.service)
    for (const candidateExt of SOURCE_EXTENSIONS) {
        const hit = fileExists(absoluteBase + candidateExt, rootPath, fileSet);
        if (hit) {
            return hit;
        }
    }

    // 4. Directory index probing
    for (const candidateExt of SOURCE_EXTENSIONS) {
        const hit = fileExists(path.join(absoluteBase, `index${candidateExt}`), rootPath, fileSet);
        if (hit) {
            return hit;
        }
    }

    return null;
}

function resolveAliasCandidates(importPath: string, tsConfig: TsConfigPaths): string[] {
    const candidates: string[] = [];
    const baseDir = tsConfig.baseUrl
        ? path.resolve(tsConfig.configDir, tsConfig.baseUrl)
        : tsConfig.configDir;

    if (tsConfig.paths) {
        // Sort patterns: exact matches first, then longest prefix before '*'
        const entries = Object.entries(tsConfig.paths).sort(([a], [b]) => {
            const aWild = a.includes('*');
            const bWild = b.includes('*');
            if (aWild !== bWild) {
                return aWild ? 1 : -1;
            }
            return b.length - a.length;
        });

        for (const [pattern, targets] of entries) {
            if (!Array.isArray(targets)) {
                continue;
            }

            const starIdx = pattern.indexOf('*');
            if (starIdx === -1) {
                if (importPath === pattern) {
                    for (const target of targets) {
                        candidates.push(path.resolve(baseDir, target));
                    }
                }
            } else {
                const prefix = pattern.slice(0, starIdx);
                const suffix = pattern.slice(starIdx + 1);
                if (
                    importPath.startsWith(prefix) &&
                    importPath.endsWith(suffix) &&
                    importPath.length >= prefix.length + suffix.length
                ) {
                    const matched = importPath.slice(
                        prefix.length,
                        suffix.length > 0 ? -suffix.length : undefined
                    );
                    for (const target of targets) {
                        candidates.push(path.resolve(baseDir, target.replace('*', matched)));
                    }
                }
            }
        }
    }

    if (tsConfig.baseUrl) {
        candidates.push(path.resolve(baseDir, importPath));
    }

    return candidates;
}

export function resolveImportPath(
    importPath: string,
    fromFile: string,
    rootPath: string,
    options: ResolveOptions = {}
): string {
    const { fileSet, tsConfig } = options;

    if (importPath.startsWith('.')) {
        const absoluteImport = path.resolve(path.dirname(fromFile), importPath);
        const hit = probeCandidate(absoluteImport, rootPath, fileSet);
        if (hit) {
            return hit;
        }
        return normalizePath(path.relative(rootPath, absoluteImport));
    }

    if (tsConfig) {
        const aliasCandidates = resolveAliasCandidates(importPath, tsConfig);
        for (const candidate of aliasCandidates) {
            const hit = probeCandidate(candidate, rootPath, fileSet);
            if (hit) {
                return hit;
            }
        }
    }

    return importPath;
}
