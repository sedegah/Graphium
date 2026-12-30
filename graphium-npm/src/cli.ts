#!/usr/bin/env node

import * as path from 'path';
import { spawn } from 'child_process';
import { platform } from 'os';
import { generateDependencyGraph, CliOutputFormat } from './graphGenerator';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const pkg = require('../package.json');

interface ParsedArgs {
    targetDir: string;
    outputFile: string;
    openBrowser: boolean;
    failOnCycle: boolean;
    selfContained: boolean;
    format: CliOutputFormat;
    excludes: string[];
    showHelp: boolean;
    showVersion: boolean;
}

function parseArgs(argv: string[]): ParsedArgs {
    const positionals: string[] = [];
    const excludes: string[] = [];
    let openBrowser = true;
    let failOnCycle = false;
    let selfContained = false;
    let format: CliOutputFormat = 'html';
    let showHelp = false;
    let showVersion = false;

    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        switch (arg) {
            case '-h':
            case '--help':
                showHelp = true;
                break;
            case '-v':
            case '--version':
                showVersion = true;
                break;
            case '--no-open':
                openBrowser = false;
                break;
            case '--fail-on-cycle':
                failOnCycle = true;
                break;
            case '--self-contained':
                selfContained = true;
                break;
            case '--json':
                format = 'json';
                openBrowser = false;
                break;
            case '--mermaid':
                format = 'mermaid';
                openBrowser = false;
                break;
            case '--exclude':
            case '-e': {
                const next = argv[++i];
                if (next) {
                    excludes.push(...next.split(',').map(s => s.trim()).filter(Boolean));
                }
                break;
            }
            default:
                if (arg.startsWith('--exclude=')) {
                    const val = arg.slice('--exclude='.length);
                    excludes.push(...val.split(',').map(s => s.trim()).filter(Boolean));
                } else if (!arg.startsWith('-')) {
                    positionals.push(arg);
                } else {
                    throw new Error(`Unknown option: ${arg}. Run with --help to see available options.`);
                }
                break;
        }
    }

    const defaultOutput =
        format === 'json' ? '' :
            format === 'mermaid' ? '' :
                'dependency.html';

    return {
        targetDir: positionals[0] || process.cwd(),
        outputFile: positionals[1] || defaultOutput,
        openBrowser,
        failOnCycle,
        selfContained,
        format,
        excludes,
        showHelp,
        showVersion
    };
}

function printHelp(): void {
    console.log(`
Graphium CLI v${pkg.version} - Interactive JS/TS Dependency Graph Generator

Usage:
  graphium [project-path] [output-file] [options]

Options:
  -h, --help            Show this help message
  -v, --version         Show CLI version
  --no-open             Do not automatically open the generated HTML in a browser
  --exclude <dirs>      Comma-separated directories to exclude (repeatable)
  --json                Output structured JSON report (to output-file or stdout)
  --mermaid             Output Mermaid flowchart (to output-file or stdout)
  --fail-on-cycle       Exit with code 2 if circular dependencies are detected
  --self-contained      Inline graph libraries into HTML for offline viewing

Examples:
  graphium ./my-app
  graphium ./my-app graph.html --no-open
  graphium ./my-app --json --fail-on-cycle
  graphium ./my-app graph.mmd --mermaid
`.trim());
}

function openInBrowser(filePath: string): void {
    const absolutePath = path.resolve(filePath);
    const fileUrl = `file://${absolutePath}`;

    try {
        const osPlatform = platform();
        let child;
        if (osPlatform === 'darwin') {
            child = spawn('open', [absolutePath], { detached: true, stdio: 'ignore' });
        } else if (osPlatform === 'win32') {
            child = spawn('rundll32', ['url.dll,FileProtocolHandler', absolutePath], {
                detached: true,
                stdio: 'ignore'
            });
        } else {
            child = spawn('xdg-open', [absolutePath], { detached: true, stdio: 'ignore' });
        }
        child.on('error', () => {
            console.log(`[INFO] View the graph at: ${fileUrl}`);
        });
        child.unref();
    } catch {
        console.log(`[INFO] View the graph at: ${fileUrl}`);
    }
}

async function main(): Promise<void> {
    const args = parseArgs(process.argv.slice(2));

    if (args.showHelp) {
        printHelp();
        return;
    }

    if (args.showVersion) {
        console.log(pkg.version);
        return;
    }

    const result = await generateDependencyGraph(args.targetDir, args.outputFile, {
        format: args.format,
        excludes: args.excludes,
        selfContained: args.selfContained
    });

    if (!result) {
        return;
    }

    if (args.format === 'html' && args.openBrowser && args.outputFile) {
        openInBrowser(args.outputFile);
    }

    if (args.failOnCycle && result.cycleGroups.length > 0) {
        console.error(
            `[ERROR] Detected ${result.cycleGroups.length} circular dependency group(s). Failing due to --fail-on-cycle.`
        );
        process.exit(2);
    }
}

main().catch((err: Error) => {
    console.error('[ERROR]', err.message);
    process.exit(1);
});
