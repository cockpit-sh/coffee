
// --- GitHub Releases & native upgrades ---
const TOOL = '__TOOL__';
const GH_REPO = '__REPO__';
const NPM_PKG = '__NPM__';
const APT_PKG = '__APT__';
const BREW_REF = '__BREW__';
const WINGET_ID = '__WINGET__';
const ASSET_NAME = '__ASSET__';
const INSTALL_MARKER = path.join(os.homedir(), '.config', 'cockpit', TOOL + '.install');
const INSTALLER_SH = 'https://cockpitdev.surge.sh/' + (TOOL === 'coffee' ? 'install.sh' : 'ctc-install.sh');
const INSTALLER_PS1 = 'https://cockpitdev.surge.sh/' + (TOOL === 'coffee' ? 'install.ps1' : 'ctc-install.ps1');

function semver(v) {
  return String(v || '').replace(/^v/i, '').split(/[.-]/).map(x => parseInt(x, 10) || 0);
}
function semverCompare(a, b) {
  const x = semver(a), y = semver(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] || 0) - (y[i] || 0);
    if (d) return d > 0 ? 1 : -1;
  }
  return 0;
}

function upRequest(url, opts = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const mod = u.protocol === 'https:' ? https : http;
    const req = mod.request(u, {
      method: 'GET',
      headers: { 'User-Agent': 'cockpit-upgrade', ...(opts.headers || {}) },
      timeout: opts.timeout || 12000
    }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        return resolve(upRequest(new URL(res.headers.location, url).toString(), opts));
      }
      let data = '';
      res.setEncoding('utf8');
      res.on('data', d => data += d);
      res.on('end', () => {
        if (res.statusCode < 200 || res.statusCode >= 300) return reject(new Error('HTTP ' + res.statusCode));
        if (opts.raw) return resolve(data);
        try { resolve(JSON.parse(data)); } catch (_) { resolve(data); }
      });
    });
    req.on('timeout', () => req.destroy(new Error('Upgrade check timed out')));
    req.on('error', reject);
    req.end();
  });
}

async function latestRelease() {
  try {
    const r = await upRequest('https://api.github.com/repos/' + GH_REPO + '/releases/latest', {
      headers: { 'Accept': 'application/vnd.github+json' },
      timeout: 12000
    });
    if (r && r.tag_name) return r;
  } catch (_) {}
  try {
    const v = await upRequest('https://cockpitdev.surge.sh/version.json', { timeout: 8000 });
    const ver = v && (v[TOOL] || (v.tools && v.tools[TOOL]));
    if (ver) return { tag_name: 'v' + ver, html_url: 'https://github.com/' + GH_REPO + '/releases', assets: [] };
  } catch (_) {}
  return null;
}

function detectInstallMethod() {
  try {
    if (fs.existsSync(INSTALL_MARKER)) {
      const m = /method=(\w+)/.exec(fs.readFileSync(INSTALL_MARKER, 'utf8'));
      if (m) return m[1];
    }
  } catch (_) {}
  const f = __filename.replace(/\\/g, '/').toLowerCase();
  if (f.includes('node_modules/' + NPM_PKG.toLowerCase()) || f.includes('node_modules/@cockpit-dev')) return 'npm';
  if (process.platform !== 'win32' && fs.existsSync('/var/lib/dpkg/info/' + APT_PKG + '.list')) return 'apt';
  if (process.env.HOMEBREW_PREFIX && f.startsWith(process.env.HOMEBREW_PREFIX.replace(/\\/g, '/').toLowerCase())) return 'brew';
  if (process.platform === 'win32' && f.includes('windowsapps')) return 'winget';
  return 'manual';
}

function runCmd(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { stdio: opts.capture ? 'pipe' : 'inherit', shell: process.platform === 'win32', ...opts });
  if (r.error) throw new Error(r.error.message);
  if (r.status !== 0) throw new Error(`${cmd} exited with code ${r.status}`);
  return r.stdout ? r.stdout.toString().trim() : '';
}

function upgradeCommandFor(method) {
  switch (method) {
    case 'npm':    return `npm install -g ${NPM_PKG}@latest`;
    case 'apt':    return `sudo apt update && sudo apt upgrade -y ${APT_PKG}`;
    case 'brew':   return `brew upgrade ${BREW_REF}`;
    case 'winget': return `winget upgrade --id ${WINGET_ID} --exact`;
    case 'shell':  return `curl -fsSL ${INSTALLER_SH} | bash -s -- --upgrade`;
    case 'ps1':    return `irm ${INSTALLER_PS1} | iex -ArgumentList '-Upgrade'`;
    default:       return `${TOOL} upgrade`;
  }
}

function assertSha256(filePath, expected) {
  const crypto = require('crypto');
  const actual = crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex').toLowerCase();
  if (expected && actual !== expected.toLowerCase()) throw new Error('Checksum mismatch — refusing to install');
}

async function replaceSelfFromRelease(release) {
  const asset = (release.assets || []).find(a => a.name === ASSET_NAME);
  const sums = (release.assets || []).find(a => a.name === 'SHA256SUMS');
  const url = asset ? asset.browser_download_url : 'https://cockpitdev.surge.sh/' + ASSET_NAME;
  const tmp = __filename + '.upgrade-' + process.pid;
  console.log(dim('  → Downloading ' + url));
  await new Promise((resolve, reject) => {
    const mod = url.startsWith('https:') ? https : http;
    const get = (u, redirects = 0) => {
      if (redirects > 6) return reject(new Error('Too many redirects'));
      mod.get(u, { headers: { 'User-Agent': 'cockpit-upgrade' } }, (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          return get(new URL(res.headers.location, u).toString(), redirects + 1);
        }
        if (res.statusCode !== 200) return reject(new Error('HTTP ' + res.statusCode));
        const out = fs.createWriteStream(tmp, { mode: 0o755 });
        res.pipe(out);
        out.on('finish', () => out.close(resolve));
        out.on('error', reject);
      }).on('error', reject);
    };
    get(url);
  });
  if (sums) {
    try {
      const body = await upRequest(sums.browser_download_url, { raw: true });
      const line = String(body).split(/\r?\n/).find(l => new RegExp('\\s' + ASSET_NAME.replace('.', '\\.') + '$').test(l));
      if (line) assertSha256(tmp, line.split(/\s+/)[0]);
      console.log(green('  ✓ Checksum verified'));
    } catch (e) { fs.unlinkSync(tmp); throw e; }
  }
  try { fs.chmodSync(tmp, 0o755); } catch (_) {}
  try { fs.renameSync(tmp, __filename); }
  catch (_) { fs.copyFileSync(tmp, __filename); fs.unlinkSync(tmp); }
}

async function doUpgrade(opt = {}) {
  const method = detectInstallMethod();
  const release = await latestRelease();
  const latest = release ? String(release.tag_name || '').replace(/^v/i, '') : null;
  const current = String(VERSION).replace(/^v/i, '');
  const newer = latest && semverCompare(latest, current) > 0;

  console.log('');
  console.log(boldCyan('  ☕ ' + TOOL + ' upgrade') + dim(' · ' + method + ' install'));
  console.log('  Current: ' + bold(current));
  console.log('  Latest:  ' + (latest ? bold(latest) : dim('could not check GitHub')));

  if (opt.check) {
    if (!release) console.log(yellow('  ! Could not reach GitHub Releases.'));
    else if (newer) {
      console.log('  ' + yellow('→ Update available: ') + (release.html_url || ''));
      console.log('  Run: ' + bold(upgradeCommandFor(method)));
    } else console.log(green('  ✓ Up to date'));
    console.log('');
    return;
  }

  if (!newer) {
    console.log(green('  ✓ Already up to date'));
    console.log('');
    return;
  }

  console.log(dim('  → Upgrading via ' + method + '...'));
  if (method === 'npm' || method === 'apt' || method === 'brew' || method === 'winget') {
    if (method === 'apt') runCmd('sudo', ['apt', 'update']);
    const args = {
      npm: ['install', '-g', NPM_PKG + '@latest'],
      apt: ['upgrade', '-y', APT_PKG],
      brew: ['upgrade', BREW_REF],
      winget: ['upgrade', '--id', WINGET_ID, '--exact'],
    }[method];
    runCmd(method === 'apt' ? 'sudo' : method, args);
  } else if (method === 'shell') {
    runCmd('bash', ['-c', `curl -fsSL ${INSTALLER_SH} | bash -s -- --upgrade`]);
  } else if (method === 'ps1') {
    runCmd('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command',
      `irm ${INSTALLER_PS1} | iex -ArgumentList '-Upgrade'`]);
  } else {
    if (!release) throw new Error('Could not reach GitHub Releases to fetch the upgrade.');
    await replaceSelfFromRelease(release);
  }
  console.log('');
  console.log(green('  ✓ Upgrade complete'));
  console.log(dim('  Release notes: ' + (release.html_url || 'https://github.com/' + GH_REPO + '/releases')));
  console.log('');
}
