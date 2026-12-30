import * as fs from 'fs';
import * as path from 'path';
import { TsConfigPaths } from './types';

/**
 * Strips single-line comments, multi-line comments, and trailing commas
 * from JSONC files (tsconfig.json / jsconfig.json) while preserving string literals.
 */
export function stripJsonComments(input: string): string {
    let result = '';
    let inString = false;
    let inSingleLineComment = false;
    let inMultiLineComment = false;
    let escaped = false;

    for (let i = 0; i < input.length; i++) {
        const ch = input[i];
        const next = input[i + 1];

        if (inSingleLineComment) {
            if (ch === '\n' || ch === '\r') {
                inSingleLineComment = false;
                result += ch;
            }
            continue;
        }

        if (inMultiLineComment) {
            if (ch === '*' && next === '/') {
                inMultiLineComment = false;
                i++;
            }
            continue;
        }

        if (inString) {
            result += ch;
            if (escaped) {
                escaped = false;
            } else if (ch === '\\') {
                escaped = true;
            } else if (ch === '"') {
                inString = false;
            }
            continue;
        }

        if (ch === '"') {
            inString = true;
            result += ch;
        } else if (ch === '/' && next === '/') {
            inSingleLineComment = true;
            i++;
        } else if (ch === '/' && next === '*') {
            inMultiLineComment = true;
            i++;
        } else {
            result += ch;
        }
    }

    // Remove trailing commas before } or ]
    return result.replace(/,\s*([}\]])/g, '$1');
}

function readJsoncFile(filePath: string): Record<string, any> | null {
    try {
        if (!fs.existsSync(filePath)) {
            return null;
        }
        const raw = fs.readFileSync(filePath, 'utf-8');
        return JSON.parse(stripJsonComments(raw));
    } catch {
        return null;
    }
}

export function loadTsConfigPaths(rootPath: string): TsConfigPaths | null {
    const candidates = ['tsconfig.json', 'jsconfig.json'];

    for (const filename of candidates) {
        const fullPath = path.join(rootPath, filename);
        const parsed = readJsoncFile(fullPath);
        if (!parsed) {
            continue;
        }

        let baseUrl: string | undefined = parsed.compilerOptions?.baseUrl;
        let paths: Record<string, string[]> | undefined = parsed.compilerOptions?.paths;
        let configDir = rootPath;

        // Follow single-level local relative extends if needed
        if ((!baseUrl || !paths) && typeof parsed.extends === 'string' && parsed.extends.startsWith('.')) {
            const parentCandidate = path.resolve(rootPath, parsed.extends);
            const parentPath = parentCandidate.endsWith('.json')
                ? parentCandidate
                : `${parentCandidate}.json`;
            const parentConfig = readJsoncFile(parentPath);
            if (parentConfig?.compilerOptions) {
                if (!baseUrl && parentConfig.compilerOptions.baseUrl) {
                    baseUrl = parentConfig.compilerOptions.baseUrl;
                    configDir = path.dirname(parentPath);
                }
                if (!paths && parentConfig.compilerOptions.paths) {
                    paths = parentConfig.compilerOptions.paths;
                    configDir = path.dirname(parentPath);
                }
            }
        }

        if (baseUrl || paths) {
            return {
                configDir,
                baseUrl,
                paths
            };
        }
    }

    return null;
}
