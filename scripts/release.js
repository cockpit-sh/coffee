#!/usr/bin/env node
/**
 * Release automation for Cockpit tools (Coffee & CTC).
 *
 * For each product this:
 *  1. Copies the single-file CLI and installers into web/ (hosted downloads)
 *  2. Builds versioned release assets + SHA256SUMS + a Windows zip
 *  3. Updates web/version.json and rebuilds the apt repository
 *  4. Tags the commit, creates a GitHub Release with assets (via gh)
 *  5. Publishes to npm and deploys web/ to Surge when credentials are present
 *
 * Usage:
 *   node scripts/release.js coffee
 *   node scripts/release.js ctc
 *   node scripts/release.js all
 *   node scripts/release.js coffee --assets-only   # skip gh/npm/surge
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const which = process.argv[2] || 'all';
const assetsOnly = process.argv.includes('--assets-only');
const docsOnly = process.argv.includes('--docs-only');

const PRODUCTS = {
  coffee: {
    pkg: 'cockpit-coffee',
    npm: '@cockpit-dev/coffee',
    repo: 'cockpit-sh/coffee',
    version: require('../package.json').version,
    cli: 'bin/coffee.js',
    hostCli: 'web/coffee.js',
    installSh: 'scripts/install.sh',
    hostSh: 'web/install.sh',
    installPs1: 'scripts/install.ps1',
    hostPs1: 'web/install.ps1',
    cmd: 'coffee',
  },
  ctc: {
    pkg: 'cockpit-ctc',
    npm: '@cockpit-dev/ctc',
    repo: 'cockpit-sh/ctc',
    version: require('../ctc/package.json').version,
    cli: 'ctc/bin/ctc.js',
    hostCli: 'web/ctc.js',
    installSh: 'scripts/ctc-install.sh',
    hostSh: 'web/ctc-install.sh',
    installPs1: 'scripts/ctc-install.ps1',
    hostPs1: 'web/ctc-install.ps1',
    cmd: 'ctc',
  },
};

// --- Minimal tar.gz and zip (store) builders, zero dependencies ---
function tarHeader(name, size, mode, mtime) {
  const h = Buffer.alloc(512, 0);
  h.write(name, 0, 100, 'utf8');
  h.write(mode.toString(8).padStart(7, '0') + '\0', 100, 8, 'ascii');
  h.write('0000000\0', 108, 8, 'ascii');
  h.write('0000000\0', 116, 8, 'ascii');
  h.write(size.toString(8).padStart(11, '0') + '\0', 124, 12, 'ascii');
  h.write(Math.floor(mtime).toString(8).padStart(11, '0') + '\0', 136, 12, 'ascii');
  h.fill(0x20, 148, 156);
  h.write('0', 156, 1, 'ascii');
  h.write('ustar\0', 257, 6, 'ascii');
  h.write('00', 263, 2, 'ascii');
  let sum = 0;
  for (const b of h) sum += b;
  h.write(sum.toString(8).padStart(6, '0') + '\0 ', 148, 8, 'ascii');
  return h;
}
function tarGz(entries) {
  const parts = [];
  for (const e of entries) {
    const data = Buffer.isBuffer(e.data) ? e.data : Buffer.from(e.data);
    parts.push(tarHeader(e.name, data.length, e.mode || 0o644, 0));
    parts.push(data);
    const pad = (512 - (data.length % 512)) % 512;
    if (pad) parts.push(Buffer.alloc(pad));
  }
  parts.push(Buffer.alloc(1024));
  return zlib.gzipSync(Buffer.concat(parts));
}
const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    t[n] = c;
  }
  return t;
})();
function crc32(buf) {
  let c = -1;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}
function zipStore(entries) {
  const locals = [], centrals = [];
  let offset = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name, 'utf8');
    const data = Buffer.isBuffer(e.data) ? e.data : Buffer.from(e.data);
    const crc = crc32(data);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(0, 6);
    lh.writeUInt16LE(0, 8); // store
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(data.length, 18);
    lh.writeUInt32LE(data.length, 22);
    lh.writeUInt16LE(name.length, 26);
    locals.push(lh, name, data);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(20, 4);
    ch.writeUInt16LE(20, 6);
    ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(data.length, 20);
    ch.writeUInt32LE(data.length, 24);
    ch.writeUInt16LE(name.length, 28);
    ch.writeUInt32LE(offset, 42);
    centrals.push(ch, name);
    offset += lh.length + name.length + data.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}
function sha256(buf) { return crypto.createHash('sha256').update(buf).digest('hex'); }
function run(cmd, args, opts = {}) {
  return execFileSync(cmd, args, { stdio: opts.quiet ? 'ignore' : 'inherit', cwd: ROOT, ...opts });
}
function gh(args) {
  const exe = process.env.GH_EXE || 'C:\\Program Files\\GitHub CLI\\gh.exe';
  const real = fs.existsSync(exe) ? exe : 'gh';
  return run(real, args, { encoding: 'utf8' });
}

const selected = which === 'all' ? Object.keys(PRODUCTS) : [which];
for (const name of selected) {
  const p = PRODUCTS[name];
  if (!p) throw new Error('Unknown product: ' + name);

  const cli = fs.readFileSync(path.join(ROOT, p.cli));
  const sh = fs.readFileSync(path.join(ROOT, p.installSh));
  const ps1 = fs.readFileSync(path.join(ROOT, p.installPs1));
  const cmdFile = Buffer.from(`@echo off\nnode "%~dp0${p.cmd}.js" %*\n`, 'ascii');
  const ps1Wrapper = Buffer.from(`#!/usr/bin/env pwsh\nnode (Join-Path $PSScriptRoot "${p.cmd}.js") @args\n`, 'utf8');

  // Hosted downloads
  fs.copyFileSync(path.join(ROOT, p.cli), path.join(ROOT, p.hostCli));
  fs.copyFileSync(path.join(ROOT, p.installSh), path.join(ROOT, p.hostSh));
  fs.copyFileSync(path.join(ROOT, p.installPs1), path.join(ROOT, p.hostPs1));

  const outDir = path.join(ROOT, 'dist', 'releases', `${name}-v${p.version}`);
  fs.mkdirSync(outDir, { recursive: true });

  const assets = [
    [`${p.cmd}.js`, cli],
    [`${p.cmd}-install.sh`, sh],
    [`${p.cmd}-install.ps1`, ps1],
    [`${name}-win.zip`, zipStore([
      { name: `${p.cmd}.js`, data: cli },
      { name: `${p.cmd}.cmd`, data: cmdFile },
      { name: `${p.cmd}.ps1`, data: ps1Wrapper },
    ])],
    [`${name}-v${p.version}.tar.gz`, tarGz([
      { name: `${p.cmd}.js`, data: cli, mode: 0o755 },
      { name: `${p.cmd}-install.sh`, data: sh, mode: 0o755 },
      { name: `${p.cmd}-install.ps1`, data: ps1 },
      { name: `${p.cmd}.cmd`, data: cmdFile },
      { name: `${p.cmd}.ps1`, data: ps1Wrapper },
    ])],
  ];
  const sums = assets.map(([f, d]) => `${sha256(d)}  ${f}`).join('\n') + '\n';
  assets.push(['SHA256SUMS', Buffer.from(sums)]);
  for (const [f, d] of assets) fs.writeFileSync(path.join(outDir, f), d);
  console.log(`\n=== ${name} v${p.version} assets ===`);
  console.log('SHA256SUMS:\n' + sums.trim());
  console.log('Windows zip sha256: ' + sha256(assets.find(a => a[0].endsWith('-win.zip'))[1]));

  if (docsOnly) continue;

  // GitHub tag + release
  if (!assetsOnly) {
    try {
      const tag = 'v' + p.version;
      const tags = gh(['api', `repos/${p.repo}/tags`, '--jq', '.[].name']);
      if (!tags.split('\n').includes(tag)) {
        console.log(`\n→ Tagging ${tag} on ${p.repo}`);
        run('git', ['tag', tag]);
        run('git', ['push', 'origin', tag]);
      }
      let existing = '';
      try { existing = gh(['release', 'view', tag, '--repo', p.repo, '--json', 'tagName'], { stdio: 'pipe' }); }
      catch (_) {}
      if (!existing) {
        const notes = `${p.cmd} v${p.version} — released via Cockpit Releases.\n\nInstall: https://cockpitdev.surge.sh/${name === 'coffee' ? 'install' : 'ctc'}\nUpgrade: \`${p.cmd} upgrade\`\n`;
        gh(['release', 'create', tag, '--repo', p.repo, '--title', `${p.cmd} v${p.version}`, '--notes', notes,
          ...assets.map(([f]) => path.join(outDir, f))]);
      } else {
        console.log(`→ Release ${tag} already exists on ${p.repo}`);
      }
    } catch (e) { console.error('GitHub release step failed:', e.message); }
  }
}

// Shared hosted metadata + apt repo
const versionMap = { updated: new Date().toISOString() };
for (const k of Object.keys(PRODUCTS)) versionMap[k] = PRODUCTS[k].version;
fs.writeFileSync(path.join(ROOT, 'web', 'version.json'), JSON.stringify(versionMap, null, 2) + '\n');
run(process.execPath, [path.join(ROOT, 'scripts', 'build-apt.js')]);

if (assetsOnly || docsOnly) process.exit(0);

// npm publish (both products when building all; version already on registry is skipped)
const npmToken = process.env.NPM_TOKEN;
if (npmToken) {
  const npmrc = path.join(require('os').tmpdir(), '.npmrc-cockpit-release');
  fs.writeFileSync(npmrc, `//registry.npmjs.org/:_authToken=${npmToken}\n`, { mode: 0o600 });
  for (const name of selected) {
    const p = PRODUCTS[name];
    const dir = name === 'coffee' ? ROOT : path.join(ROOT, 'ctc');
    const npm = process.env.NPM_CLI || 'npm';
    try {
      const out = run(npm, ['view', p.npm, 'versions', '--json'], { cwd: dir, encoding: 'utf8', env: { ...process.env, NPM_CONFIG_USERCONFIG: npmrc } });
      const versions = JSON.parse(out);
      const list = Array.isArray(versions) ? versions : [versions];
      if (list.includes(p.version)) { console.log(`→ npm ${p.npm}@${p.version} already published`); continue; }
    } catch (_) {}
    run(npm, ['publish', '--access', 'public'], { cwd: dir, env: { ...process.env, NPM_CONFIG_USERCONFIG: npmrc } });
  }
  fs.unlinkSync(npmrc);
}

// Surge deploy
if (process.env.SURGE_TOKEN) {
  const surge = process.env.SURGE_CLI || 'C:\\Users\\Fran\\AppData\\Local\\Temp\\opencode\\npm-global\\surge.cmd';
  run(surge, ['web', 'cockpitdev.surge.sh'], { env: { ...process.env, SURGE_TOKEN: process.env.SURGE_TOKEN } });
}

console.log('\nRelease complete.');
