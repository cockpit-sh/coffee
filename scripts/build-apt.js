#!/usr/bin/env node
/**
 * Build a static apt repository under web/apt/ for Cockpit tools.
 * Pure Node (no dpkg-deb required), works on Windows, macOS, and Linux.
 *
 * Usage: node scripts/build-apt.js
 * Install on Debian/Ubuntu:
 *   echo "deb [trusted=yes] https://cockpitdev.surge.sh/apt stable main" | sudo tee /etc/apt/sources.list.d/cockpit.list
 *   sudo apt update && sudo apt install cockpit-coffee cockpit-ctc
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const APT_ROOT = path.join(ROOT, 'web', 'apt');
const PRODUCTS = [
  { pkg: 'cockpit-coffee', bin: 'coffee', source: 'bin/coffee.js', version: require('../package.json').version,
    desc: 'Coffee by Cockpit - personal terminal start page (weather, git streak, Hacker News)' },
  { pkg: 'cockpit-ctc', bin: 'ctc', source: 'ctc/bin/ctc.js', version: require('../ctc/package.json').version,
    desc: 'Cockpit Terminal Companion (CTC) - local-first AI helper for the terminal' },
];

function tarHeader(name, size, mode, mtime) {
  const h = Buffer.alloc(512, 0);
  h.write(name, 0, 100, 'utf8');
  h.write('0000755\0', 100, 8, 'ascii');
  h.write('0000000\0', 108, 8, 'ascii');
  h.write('0000000\0', 116, 8, 'ascii');
  h.write(size.toString(8).padStart(11, '0') + '\0', 124, 12, 'ascii');
  h.write(Math.floor(mtime).toString(8).padStart(11, '0') + '\0', 136, 12, 'ascii');
  h.fill(0x20, 148, 156); // checksum placeholder spaces
  h.write('0', 156, 1, 'ascii'); // regular file
  h.write('ustar\0', 257, 6, 'ascii');
  h.write('00', 263, 2, 'ascii');
  let sum = 0;
  for (const b of h) sum += b;
  h.write(sum.toString(8).padStart(6, '0') + '\0 ', 148, 8, 'ascii');
  return h;
}

function buildTar(entries) {
  const parts = [];
  for (const e of entries) {
    const data = Buffer.isBuffer(e.data) ? e.data : Buffer.from(e.data, 'utf8');
    parts.push(tarHeader(e.name, data.length, e.mode || 0o755, e.mtime || 0));
    parts.push(data);
    const pad = (512 - (data.length % 512)) % 512;
    if (pad) parts.push(Buffer.alloc(pad, 0));
  }
  parts.push(Buffer.alloc(1024, 0)); // end of archive
  return Buffer.concat(parts);
}

function arEntry(name, data, mtime = 0) {
  const head = Buffer.alloc(60, 0x20);
  head.write(name.padEnd(16, ' '), 0, 16, 'ascii');
  head.write(String(mtime).padEnd(12, ' '), 16, 12, 'ascii');
  head.write('0'.padEnd(6, ' '), 28, 6, 'ascii');
  head.write('0'.padEnd(6, ' '), 34, 6, 'ascii');
  head.write('100644'.padEnd(8, ' '), 40, 8, 'ascii');
  head.write(String(data.length).padEnd(10, ' '), 48, 10, 'ascii');
  head.write('`\n', 58, 2, 'ascii');
  const out = [head, data];
  if (data.length % 2) out.push(Buffer.alloc(1, 0x0a));
  return Buffer.concat(out);
}

function buildDeb({ pkg, bin, code, version, desc }) {
  const control = [
    'Package: ' + pkg,
    'Version: ' + version,
    'Section: utils',
    'Priority: optional',
    'Architecture: all',
    'Maintainer: Cockpit <hello@cockpitdev.surge.sh>',
    'Depends: nodejs (>= 18)',
    'Description: ' + desc,
    'Homepage: https://cockpitdev.surge.sh',
    '',
  ].join('\n');
  const debBinary = Buffer.from('2.0\n', 'ascii');
  const controlTar = zlib.gzipSync(buildTar([{ name: './control', data: control, mode: 0o644 }]));
  const dataTar = zlib.gzipSync(buildTar([{ name: './usr/local/bin/' + bin, data: code, mode: 0o755 }]));
  return Buffer.concat([
    Buffer.from('!<arch>\n', 'ascii'),
    arEntry('debian-binary', debBinary),
    arEntry('control.tar.gz', controlTar),
    arEntry('data.tar.gz', dataTar),
  ]);
}

const poolDir = path.join(APT_ROOT, 'pool', 'main');
const distDir = path.join(APT_ROOT, 'dists', 'stable', 'main', 'binary-all');
fs.mkdirSync(poolDir, { recursive: true });
fs.mkdirSync(distDir, { recursive: true });

const packages = [];
for (const p of PRODUCTS) {
  const rel = path.join('pool', 'main', `${p.pkg}_${p.version}_all.deb`);
  const abs = path.join(APT_ROOT, rel);
  const code = fs.readFileSync(path.join(ROOT, p.source));
  const deb = buildDeb({ ...p, code });
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, deb);
  const sha256 = crypto.createHash('sha256').update(deb).digest('hex');
  packages.push([
    'Package: ' + p.pkg,
    'Version: ' + p.version,
    'Architecture: all',
    'Maintainer: Cockpit <hello@cockpitdev.surge.sh>',
    'Depends: nodejs (>= 18)',
    'Filename: ' + rel,
    'Size: ' + deb.length,
    'SHA256: ' + sha256,
    'Description: ' + p.desc,
    'Homepage: https://cockpitdev.surge.sh',
    '',
  ].join('\n'));
  console.log('built ' + rel + ' (' + deb.length + ' bytes)');
}

const packagesText = packages.join('\n');
fs.writeFileSync(path.join(distDir, 'Packages'), packagesText);
fs.writeFileSync(path.join(distDir, 'Packages.gz'), zlib.gzipSync(Buffer.from(packagesText)));

const files = [
  ['main/binary-all/Packages', path.join(distDir, 'Packages')],
  ['main/binary-all/Packages.gz', path.join(distDir, 'Packages.gz')],
];
let release = [
  'Origin: Cockpit',
  'Label: Cockpit',
  'Suite: stable',
  'Codename: stable',
  'Architectures: all',
  'Components: main',
  'Description: Cockpit terminal tools (Coffee and CTC)',
  'Date: ' + new Date().toUTCString(),
  'SHA256:',
].join('\n') + '\n';
for (const [rel, abs] of files) {
  const h = crypto.createHash('sha256').update(fs.readFileSync(abs)).digest('hex');
  release += ` ${h} ${fs.statSync(abs).size} ${rel}\n`;
}
fs.writeFileSync(path.join(APT_ROOT, 'dists', 'stable', 'Release'), release);

const readme = `# Cockpit apt repository

Hosted at https://cockpitdev.surge.sh/apt

Add the repository (Debian / Ubuntu):

\`\`\`bash
echo "deb [trusted=yes] https://cockpitdev.surge.sh/apt stable main" | sudo tee /etc/apt/sources.list.d/cockpit.list
sudo apt update
sudo apt install cockpit-coffee cockpit-ctc
\`\`\`

Upgrade everything from Cockpit with the native command:

\`\`\`bash
sudo apt upgrade
# or just Cockpit tools:
sudo apt upgrade cockpit-coffee cockpit-ctc
\`\`\`

Rebuild this repository after releasing a new version: \`node scripts/build-apt.js\`, then redeploy \`web/\` to Surge.
`;
fs.writeFileSync(path.join(APT_ROOT, 'README.md'), readme);
console.log('apt repo ready at web/apt');
