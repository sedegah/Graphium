const esbuild = require('esbuild');
const fs = require('fs');
const path = require('path');

function syncSharedAssets() {
    const root = path.join(__dirname, '..');
    const uiDir = path.join(root, 'packages', 'core', 'src', 'ui');
    const templatesDir = path.join(__dirname, 'templates');
    fs.mkdirSync(templatesDir, { recursive: true });
    fs.copyFileSync(path.join(uiDir, 'graph.css'), path.join(templatesDir, 'graph.css'));
    fs.copyFileSync(path.join(uiDir, 'graph.js'), path.join(templatesDir, 'graph.js'));

    const srcLibs = path.join(root, 'src', 'webview', 'libs');
    const dstLibs = path.join(templatesDir, 'libs');
    if (fs.existsSync(srcLibs)) {
        fs.mkdirSync(dstLibs, { recursive: true });
        for (const file of fs.readdirSync(srcLibs)) {
            fs.copyFileSync(path.join(srcLibs, file), path.join(dstLibs, file));
        }
    }
}

async function main() {
    syncSharedAssets();

    await esbuild.build({
        entryPoints: ['src/cli.ts'],
        bundle: true,
        platform: 'node',
        target: 'node16',
        format: 'cjs',
        outfile: 'dist/cli.js',
        external: ['@babel/parser', '@babel/traverse'],
        sourcemap: true,
        logLevel: 'info'
    });
}

main().catch(err => {
    console.error(err);
    process.exit(1);
});
