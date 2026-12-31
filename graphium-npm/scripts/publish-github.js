const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const rootDir = path.resolve(__dirname, '..');
const isDryRun = process.argv.includes('--dry-run');
const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';

function getGitHubToken() {
    if (process.env.GITHUB_TOKEN) {
        return process.env.GITHUB_TOKEN.trim();
    }
    try {
        return execFileSync('gh', ['auth', 'token'], { encoding: 'utf-8' }).trim();
    } catch {
        throw new Error(
            'No GitHub token found. Run `gh auth login` (with `write:packages` scope) or set GITHUB_TOKEN.'
        );
    }
}

function main() {
    console.log('[1/3] Building graphium-cli...');
    execFileSync(npmCmd, ['run', 'build'], { cwd: rootDir, stdio: 'inherit', shell: process.platform === 'win32' });

    const token = getGitHubToken();
    const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf-8'));

    const gprPkg = {
        ...pkg,
        name: '@sedegah/graphium-cli',
        publishConfig: {
            registry: 'https://npm.pkg.github.com/'
        }
    };
    if (gprPkg.scripts) {
        delete gprPkg.scripts.prepublishOnly;
    }

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'graphium-gpr-'));
    try {
        console.log(`[2/3] Staging @sedegah/graphium-cli@${pkg.version} for GitHub Packages...`);
        fs.writeFileSync(path.join(tmpDir, 'package.json'), JSON.stringify(gprPkg, null, 2) + '\n', 'utf-8');
        fs.writeFileSync(
            path.join(tmpDir, '.npmrc'),
            '@sedegah:registry=https://npm.pkg.github.com\n//npm.pkg.github.com/:_authToken=${NODE_AUTH_TOKEN}\n',
            'utf-8'
        );

        for (const entry of ['dist', 'templates', 'README.md']) {
            const src = path.join(rootDir, entry);
            if (fs.existsSync(src)) {
                fs.cpSync(src, path.join(tmpDir, entry), { recursive: true });
            }
        }

        const publishArgs = ['publish'];
        if (isDryRun) {
            publishArgs.push('--dry-run');
        }

        console.log(`[3/3] Publishing @sedegah/graphium-cli@${pkg.version} to https://npm.pkg.github.com/...`);
        execFileSync(npmCmd, publishArgs, {
            cwd: tmpDir,
            stdio: 'inherit',
            shell: process.platform === 'win32',
            env: {
                ...process.env,
                NODE_AUTH_TOKEN: token
            }
        });
    } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
}

try {
    main();
} catch (err) {
    console.error('[ERROR]', err && err.message ? err.message : err);
    process.exit(1);
}
