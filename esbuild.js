const esbuild = require('esbuild');
const fs = require('fs');
const path = require('path');

const production = process.argv.includes('--production');
const watch = process.argv.includes('--watch');

function syncSharedUi() {
	const uiDir = path.join(__dirname, 'packages', 'core', 'src', 'ui');
	const webviewDir = path.join(__dirname, 'src', 'webview');
	fs.mkdirSync(webviewDir, { recursive: true });
	fs.copyFileSync(path.join(uiDir, 'graph.css'), path.join(webviewDir, 'style.css'));
	fs.copyFileSync(path.join(uiDir, 'graph.js'), path.join(webviewDir, 'script.js'));
}

async function main() {
	syncSharedUi();

	const ctx = await esbuild.context({
		entryPoints: ['src/extension.ts'],
		bundle: true,
		format: 'cjs',
		minify: production,
		sourcemap: !production,
		sourcesContent: false,
		platform: 'node',
		outfile: 'out/extension.js',
		external: ['vscode'],
		logLevel: 'info',
		metafile: true,
	});

	if (watch) {
		await ctx.watch();
	} else {
		await ctx.rebuild();
		await ctx.dispose();
	}
}

main().catch(e => {
	console.error(e);
	process.exit(1);
});
