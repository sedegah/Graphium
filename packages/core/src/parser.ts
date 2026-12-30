import * as fs from 'fs';
import * as path from 'path';
import * as babelParser from '@babel/parser';
import { FileMetadata, ResolveOptions } from './types';
import { resolveImportPath, TS_EXTENSIONS } from './resolver';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const traverseModule = require('@babel/traverse');
const traverse = traverseModule.default || traverseModule;

function getParserPlugins(filePath: string): babelParser.ParserPlugin[] {
    const ext = path.extname(filePath).toLowerCase();
    const isTs = TS_EXTENSIONS.has(ext);
    const allowJsx = ext === '.tsx' || ext === '.jsx' || ext === '.js' || ext === '.mjs' || ext === '.cjs';

    const plugins: babelParser.ParserPlugin[] = [
        'decorators-legacy',
        'classProperties',
        'classPrivateProperties',
        'classPrivateMethods',
        'dynamicImport',
        'importAttributes',
        'topLevelAwait',
        'optionalChaining',
        'nullishCoalescingOperator',
        'explicitResourceManagement'
    ];

    if (isTs) {
        plugins.push('typescript');
    }
    if (allowJsx) {
        plugins.push('jsx');
    }

    return plugins;
}

export function parseCodeForDependencies(
    code: string,
    filePath: string,
    rootPath: string,
    options: ResolveOptions = {}
): FileMetadata {
    const ast = babelParser.parse(code, {
        sourceType: 'unambiguous',
        errorRecovery: true,
        plugins: getParserPlugins(filePath)
    });

    const metadata: FileMetadata = {
        dependencies: [],
        exports: [],
        classes: [],
        functions: []
    };

    const addDependency = (importPath: string, symbols: string[] = [], isReExport = false) => {
        if (!importPath) {
            return;
        }
        const resolvedPath = resolveImportPath(importPath, filePath, rootPath, options);
        const existing = metadata.dependencies.find(d => d.path === resolvedPath);
        if (existing) {
            existing.symbols = Array.from(new Set([...existing.symbols, ...symbols]));
            if (isReExport) {
                existing.isReExport = true;
            }
        } else {
            metadata.dependencies.push({
                path: resolvedPath,
                symbols: Array.from(new Set(symbols)),
                ...(isReExport ? { isReExport: true } : {})
            });
        }
    };

    const getName = (node: any): string | null => {
        if (!node) {
            return null;
        }
        if (typeof node.name === 'string') {
            return node.name;
        }
        if (typeof node.value === 'string') {
            return node.value;
        }
        return null;
    };

    traverse(ast, {
        ImportDeclaration(pathNode: any) {
            const source = pathNode.node.source?.value;
            if (typeof source !== 'string') {
                return;
            }
            const symbols: string[] = [];
            for (const spec of pathNode.node.specifiers || []) {
                if (spec.type === 'ImportSpecifier') {
                    const name = getName(spec.imported);
                    if (name) {
                        symbols.push(name);
                    }
                } else if (spec.type === 'ImportDefaultSpecifier') {
                    symbols.push('default');
                } else if (spec.type === 'ImportNamespaceSpecifier') {
                    symbols.push('*');
                }
            }
            addDependency(source, symbols);
        },
        CallExpression(pathNode: any) {
            const callee = pathNode.node.callee;
            if (
                callee.type === 'Import' ||
                (callee.type === 'Identifier' && callee.name === 'require')
            ) {
                const arg = pathNode.node.arguments?.[0];
                if (arg && arg.type === 'StringLiteral') {
                    addDependency(arg.value);
                }
            }
        },
        ExportNamedDeclaration(pathNode: any) {
            const node = pathNode.node;
            const decl = node.declaration;

            if (decl) {
                if (decl.type === 'FunctionDeclaration') {
                    const name = getName(decl.id);
                    if (name) {
                        metadata.exports.push(name);
                        metadata.functions.push(name);
                    }
                } else if (decl.type === 'ClassDeclaration') {
                    const name = getName(decl.id);
                    if (name) {
                        metadata.exports.push(name);
                        metadata.classes.push(name);
                    }
                } else if (decl.type === 'VariableDeclaration') {
                    for (const item of decl.declarations || []) {
                        const name = getName(item.id);
                        if (name) {
                            metadata.exports.push(name);
                        }
                    }
                } else if (
                    decl.type === 'TSInterfaceDeclaration' ||
                    decl.type === 'TSTypeAliasDeclaration' ||
                    decl.type === 'TSEnumDeclaration'
                ) {
                    const name = getName(decl.id);
                    if (name) {
                        metadata.exports.push(name);
                    }
                }
            }

            const reExportSymbols: string[] = [];
            if (Array.isArray(node.specifiers)) {
                for (const spec of node.specifiers) {
                    const exportedName = getName(spec.exported);
                    if (exportedName) {
                        metadata.exports.push(exportedName);
                        reExportSymbols.push(exportedName);
                    }
                }
            }

            // Handle re-exports: export { foo } from './bar'
            if (node.source && typeof node.source.value === 'string') {
                addDependency(node.source.value, reExportSymbols, true);
            }
        },
        ExportAllDeclaration(pathNode: any) {
            // Handle barrel re-exports: export * from './bar'
            const source = pathNode.node.source?.value;
            if (typeof source === 'string') {
                const exported = getName(pathNode.node.exported);
                if (exported) {
                    metadata.exports.push(exported);
                }
                addDependency(source, [exported || '*'], true);
            }
        },
        ExportDefaultDeclaration(pathNode: any) {
            metadata.exports.push('default');
            const decl = pathNode.node.declaration;
            if (decl?.type === 'FunctionDeclaration') {
                const name = getName(decl.id);
                if (name) {
                    metadata.functions.push(name);
                }
            } else if (decl?.type === 'ClassDeclaration') {
                const name = getName(decl.id);
                if (name) {
                    metadata.classes.push(name);
                }
            }
        },
        ClassDeclaration(pathNode: any) {
            const name = getName(pathNode.node.id);
            if (name) {
                metadata.classes.push(name);
            }
        },
        FunctionDeclaration(pathNode: any) {
            const name = getName(pathNode.node.id);
            if (name) {
                metadata.functions.push(name);
            }
        }
    });

    metadata.exports = Array.from(new Set(metadata.exports));
    metadata.classes = Array.from(new Set(metadata.classes));
    metadata.functions = Array.from(new Set(metadata.functions));

    return metadata;
}

export function parseFileForDependencies(
    filePath: string,
    rootPath: string,
    options: ResolveOptions = {}
): FileMetadata {
    const code = fs.readFileSync(filePath, 'utf-8');
    return parseCodeForDependencies(code, filePath, rootPath, options);
}

export async function parseFileForDependenciesAsync(
    filePath: string,
    rootPath: string,
    options: ResolveOptions = {}
): Promise<FileMetadata> {
    const code = await fs.promises.readFile(filePath, 'utf-8');
    return parseCodeForDependencies(code, filePath, rootPath, options);
}
