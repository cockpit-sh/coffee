#!/usr/bin/env node
/**
 * Coffee by Cockpit
 * A personal terminal start page: weather, git streak, and Hacker News.
 * Works on macOS, Linux, and Windows (PowerShell/cmd) with Node 18+.
 */

const https = require('https');
const http = require('http');
const { execSync, spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');

// --- Config ---
const CONFIG_PATH = path.join(os.homedir(), '.config', 'cockpit', 'coffee.json');
const DEFAULT_CONFIG = {
  location: null,        // "City, Country" or null for auto-detect
  units: 'metric',       // 'metric' or 'imperial'
  hnCount: 5,
  showWeather: true,
  showGit: true,
  showHN: true,
  theme: 'mocha',        // mocha | latte
};

function loadConfig() {
  try {
    if (fs.existsSync(CONFIG_PATH)) {
      return { ...DEFAULT_CONFIG, ...JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8')) };
    }
  } catch (_) {}
  return { ...DEFAULT_CONFIG };
}

function saveConfig(cfg) {
  const dir = path.dirname(CONFIG_PATH);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(cfg, null, 2));
}

const VERSION = '1.0.1';
const args = process.argv.slice(2);
const config = loadConfig();

function parseArgs() {
  const opts = { plain: false, json: false, widget: false, help: false, version: false, setup: false, upgrade: false, check: false };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--plain' || a === '-p') opts.plain = true;
    else if (a === '--json') opts.json = true;
    else if (a === '--widget') opts.widget = true;
    else if (a === '--help' || a === '-h') opts.help = true;
    else if (a === '--version' || a === '-v') opts.version = true;
    else if (a === '--setup') opts.setup = true;
    else if (a === 'upgrade' || a === '--upgrade') opts.upgrade = true;
    else if (a === '--check') opts.check = true;
    else if (a === '--location' || a === '-l') { config.location = args[++i]; saveConfig(config); }
    else if (a === '--units') { config.units = args[++i] === 'imperial' ? 'imperial' : 'metric'; saveConfig(config); }
    else if (a === '--no-weather') config.showWeather = false;
    else if (a === '--no-git') config.showGit = false;
    else if (a === '--no-hn') config.showHN = false;
    else if (a === '--count') { const n = parseInt(args[++i], 10); if (n > 0) config.hnCount = n; }
  }
  return opts;
}

const opts = parseArgs();

if (opts.help) {
  console.log(`
  Coffee by Cockpit ☕  — your terminal start page

  Usage: coffee [options]

  Options:
    -h, --help            Show this help
    -v, --version         Show version
    -p, --plain           Plain output (no color/box)
        --json            Output raw data as JSON
        --widget          Compact single-line/widget output
    -l, --location <loc>  Set location (e.g. "Lisbon, PT") and save
        --units <u>       metric or imperial (saved)
        --count <n>       Number of HN stories (default 5)
        --no-weather      Hide weather
        --no-git          Hide git streak
        --no-hn           Hide Hacker News
        --setup           Show config path & current settings
        --upgrade         Upgrade coffee to the latest GitHub release
        --check           Check for a newer version without upgrading

  Config: ${CONFIG_PATH}
  Releases: https://github.com/cockpit-sh/coffee/releases
`);
  process.exit(0);
}

if (opts.version) {
  console.log(`coffee ${VERSION}`);
  process.exit(0);
}



if (opts.setup) {
  console.log('Coffee by Cockpit — config');
  console.log('Path:', CONFIG_PATH);
  console.log(JSON.stringify(config, null, 2));
  process.exit(0);
}

// --- Color / style ---
const isTTY = process.stdout.isTTY && !opts.plain && !opts.json;
const useColor = isTTY && !process.env.NO_COLOR;
const c = (code, s) => useColor ? `\x1b[${code}m${s}\x1b[0m` : s;
const bold = (s) => c('1', s);
const dim = (s) => c('2', s);
const red = (s) => c('31', s);
const green = (s) => c('32', s);
const yellow = (s) => c('33', s);
const blue = (s) => c('34', s);
const magenta = (s) => c('35', s);
const cyan = (s) => c('36', s);
const white = (s) => c('37', s);
const boldYellow = (s) => c('1;33', s);
const boldCyan = (s) => c('1;36', s);
const boldGreen = (s) => c('1;32', s);
const boldMagenta = (s) => c('1;35', s);
const boldWhite = (s) => c('1;37', s);

function stripAnsi(str) {
  return str.replace(/\x1b\[[0-9;]*m/g, '');
}
function visLen(str) {
  return stripAnsi(str).length;
}
function padEndVis(str, len) {
  const diff = len - visLen(str);
  return str + (diff > 0 ? ' '.repeat(diff) : '');
}
function truncate(str, len) {
  if (str.length <= len) return str;
  return str.slice(0, len - 1) + '…';
}

// --- Fetch helpers ---
function fetch(url, timeoutMs = 6000) {
  return new Promise((resolve, reject) => {
    const mod = url.startsWith('https') ? https : http;
    const req = mod.get(url, {
      headers: { 'User-Agent': 'CoffeeByCockpit/1.0', 'Accept': 'application/json' },
      timeout: timeoutMs,
    }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        return fetch(res.headers.location, timeoutMs).then(resolve, reject);
      }
      let data = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => data += chunk);
      res.on('end', () => {
        if (res.statusCode < 200 || res.statusCode >= 300) {
          return reject(new Error(`HTTP ${res.statusCode}`));
        }
        try { resolve(JSON.parse(data)); }
        catch (e) { reject(new Error('Invalid JSON')); }
      });
    });
    req.on('timeout', () => { req.destroy(new Error('Timeout')); });
    req.on('error', reject);
  });
}
// --- Weather (wttr.in, no API key) ---
async function getWeather() {
  if (!config.showWeather) return null;
  try {
    const loc = config.location ? encodeURIComponent(config.location) : '';
    const url = `https://wttr.in/${loc}?format=j1`;
    const data = await fetch(url, 7000);
    const cur = data.current_condition && data.current_condition[0];
    const area = data.nearest_area && data.nearest_area[0];
    if (!cur) throw new Error('no current condition');
    const city = area && area.areaName && area.areaName[0] && area.areaName[0].value || (config.location || 'Your area');
    const region = area && area.region && area.region[0] && area.region[0].value || '';
    const country = area && area.country && area.country[0] && area.country[0].value || '';
    const place = [city, country].filter(Boolean).join(', ');
    const tempC = parseInt(cur.temp_C, 10);
    const tempF = parseInt(cur.temp_F, 10);
    const feelsC = parseInt(cur.FeelsLikeC, 10);
    const feelsF = parseInt(cur.FeelsLikeF, 10);
    const desc = cur.weatherDesc && cur.weatherDesc[0] && cur.weatherDesc[0].value || 'Unknown';
    const humidity = cur.humidity;
    const windKmph = cur.windspeedKmph;
    const windMph = cur.windspeedMiles;
    const isMetric = config.units !== 'imperial';
    return {
      place,
      desc,
      temp: isMetric ? tempC : tempF,
      feels: isMetric ? feelsC : feelsF,
      unit: isMetric ? '°C' : '°F',
      humidity: parseInt(humidity, 10),
      wind: isMetric ? `${windKmph} km/h` : `${windMph} mph`,
      code: parseInt(cur.weatherCode, 10),
    };
  } catch (e) {
    return { error: e.message || 'unavailable' };
  }
}

function weatherIcon(desc, code) {
  const d = (desc || '').toLowerCase();
  if (d.includes('thunder') || d.includes('storm')) return '⛈';
  if (d.includes('snow') || d.includes('blizzard') || d.includes('sleet')) return '❄';
  if (d.includes('rain') || d.includes('drizzle') || d.includes('shower')) return '🌧';
  if (d.includes('fog') || d.includes('mist') || d.includes('haze')) return '🌫';
  if (d.includes('cloud') || d.includes('overcast')) return '☁';
  if (d.includes('sun') || d.includes('clear')) {
    // rough night/day guess based on code not reliable; use sun as default
    return '☀';
  }
  if (code === 113) return '☀';
  if ([116, 119, 122].includes(code)) return '☁';
  return '🌤';
}

// --- Git streak ---
function getGitStreak() {
  if (!config.showGit) return null;
  try {
    // Check if we're in a git repo
    execSync('git rev-parse --is-inside-work-tree', { stdio: 'ignore', timeout: 2000 });
  } catch (_) {
    return { error: 'not a git repo', streak: 0, today: 0, total: 0, name: null };
  }

  try {
    // Get local author email/name for "your" commits; fall back to all authors
    let author = '';
    try {
      const name = execSync('git config user.name', { encoding: 'utf8', timeout: 1500 }).trim();
      if (name) author = `--author=${JSON.stringify(name)}`;
    } catch (_) {}

    // Get commit dates (local) as YYYY-MM-DD, newest first, unique
    const cmd = `git log --format=%cd --date=short --max-count=500 ${author}`.trim();
    let out = '';
    try {
      out = execSync(cmd, { encoding: 'utf8', timeout: 4000, stdio: ['ignore', 'pipe', 'ignore'] });
    } catch (_) {
      // fallback without author filter
      out = execSync('git log --format=%cd --date=short --max-count=500', { encoding: 'utf8', timeout: 4000, stdio: ['ignore', 'pipe', 'ignore'] });
    }
    const dates = [...new Set(out.split(/\r?\n/).map(s => s.trim()).filter(Boolean))];
    if (dates.length === 0) {
      return { streak: 0, today: 0, total: 0, lastDate: null, name: getRepoName() };
    }

    const todayStr = localDateStr(new Date());
    const yesterdayStr = localDateStr(new Date(Date.now() - 86400000));
    const todayCount = countCommitsToday(author);

    // Streak: consecutive days ending today or yesterday
    let streak = 0;
    let cursor = null;
    if (dates[0] === todayStr) cursor = new Date();
    else if (dates[0] === yesterdayStr) cursor = new Date(Date.now() - 86400000);
    else cursor = null;

    if (cursor) {
      const dateSet = new Set(dates);
      for (let i = 0; i < 400; i++) {
        const ds = localDateStr(new Date(cursor.getTime() - i * 86400000));
        if (dateSet.has(ds)) streak++;
        else break;
      }
    }

    // total commits (all time, in this repo) - quick count
    let total = 0;
    try {
      const totalOut = execSync('git rev-list --count HEAD', { encoding: 'utf8', timeout: 3000, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
      total = parseInt(totalOut, 10) || 0;
    } catch (_) { total = dates.length; }

    // last 7 days activity
    const last7 = [];
    for (let i = 6; i >= 0; i--) {
      const ds = localDateStr(new Date(Date.now() - i * 86400000));
      last7.push(dates.includes(ds) ? 1 : 0);
    }

    return {
      streak,
      today: todayCount,
      total,
      lastDate: dates[0],
      last7,
      name: getRepoName(),
    };
  } catch (e) {
    return { error: e.message || 'git unavailable', streak: 0, today: 0, total: 0 };
  }
}

function localDateStr(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function countCommitsToday(author) {
  try {
    const today = localDateStr(new Date());
    const cmd = `git log --since="${today} 00:00:00" --format=%h ${author}`.trim();
    const out = execSync(cmd, { encoding: 'utf8', timeout: 3000, stdio: ['ignore', 'pipe', 'ignore'] });
    return out.split(/\r?\n/).filter(Boolean).length;
  } catch (_) {
    return 0;
  }
}

function getRepoName() {
  try {
    const top = execSync('git rev-parse --show-toplevel', { encoding: 'utf8', timeout: 1500, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    return path.basename(top);
  } catch (_) {
    return null;
  }
}

// --- Hacker News ---
async function getHN() {
  if (!config.showHN) return null;
  try {
    const ids = await fetch('https://hacker-news.firebaseio.com/v0/topstories.json', 7000);
    const top = (ids || []).slice(0, config.hnCount);
    const stories = await Promise.all(top.map(async (id) => {
      try {
        const s = await fetch(`https://hacker-news.firebaseio.com/v0/item/${id}.json`, 6000);
        return {
          id: s.id,
          title: s.title || '(no title)',
          url: s.url || `https://news.ycombinator.com/item?id=${s.id}`,
          score: s.score || 0,
          by: s.by || '',
          comments: s.descendants || 0,
        };
      } catch (_) {
        return null;
      }
    }));
    return stories.filter(Boolean);
  } catch (e) {
    return { error: e.message || 'unavailable' };
  }
}

// --- Rendering ---
function renderBox(title, lines, width) {
  const inner = width - 4;
  const top = `  ╭${'─'.repeat(width - 2)}╮`;
  const bot = `  ╰${'─'.repeat(width - 2)}╯`;
  const out = [top];
  const titleLine = `  │ ${padEndVis(boldWhite(title), inner)} │`;
  out.push(titleLine);
  out.push(`  │ ${' '.repeat(inner)} │`);
  for (const line of lines) {
    out.push(`  │ ${padEndVis(line, inner)} │`);
  }
  out.push(bot);
  return out;
}

function sparkline(arr) {
  const chars = ['▁','▂','▃','▄','▅','▆','▇','█'];
  if (!arr || arr.length === 0) return '';
  return arr.map(v => v ? green(chars[6]) : dim(chars[0])).join('');
}

function render(data, opts) {
  const w = data.weather;
  const g = data.git;
  const hn = data.hn;

  if (opts.json) {
    console.log(JSON.stringify({ weather: w, git: g, hn, generatedAt: new Date().toISOString() }, null, 2));
    return;
  }

  if (opts.widget) {
    const parts = [];
    if (w && !w.error) parts.push(`${weatherIcon(w.desc, w.code)} ${w.temp}${w.unit} ${w.desc}`);
    else if (w && w.error) parts.push(`weather: n/a`);
    if (g && !g.error) parts.push(`🔥 ${g.streak}d streak (${g.today} today)`);
    else if (g) parts.push(`git: ${g.error}`);
    if (Array.isArray(hn) && hn[0]) parts.push(`HN: ${truncate(hn[0].title, 50)}`);
    console.log(`☕ ${parts.join('  ·  ')}`);
    return;
  }

  const width = Math.min(Math.max((process.stdout.columns || 80), 60), 96);
  const inner = width - 6;
  const now = new Date();
  const timeStr = now.toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });

  const lines = [];
  lines.push('');
  lines.push(`  ${boldYellow('☕ coffee')} ${dim('by cockpit')} ${dim('·')} ${dim(timeStr)}`);
  lines.push('');

  // Weather
  if (config.showWeather) {
    lines.push(`  ${boldCyan('WEATHER')}`);
    if (!w) {
      lines.push(`  ${dim('  (disabled)')}`);
    } else if (w.error) {
      lines.push(`  ${dim('  unavailable: ' + w.error)}`);
    } else {
      const icon = weatherIcon(w.desc, w.code);
      lines.push(`  ${icon}  ${boldWhite(w.temp + w.unit)} ${dim('·')} ${w.desc}`);
      lines.push(`     ${dim(w.place)}  ${dim('feels like')} ${w.feels}${w.unit}  ${dim('·')} ${dim('humidity')} ${w.humidity}%  ${dim('·')} ${dim('wind')} ${w.wind}`);
    }
    lines.push('');
  }

  // Git
  if (config.showGit) {
    lines.push(`  ${boldGreen('GIT STREAK')}`);
    if (!g) {
      lines.push(`  ${dim('  (disabled)')}`);
    } else if (g.error && g.streak === 0 && !g.name) {
      lines.push(`  ${dim('  not a git repo')} ${dim('(run inside a repo to see your streak)')}`);
    } else {
      const name = g.name ? dim(` (${g.name})`) : '';
      const streakLabel = g.streak === 1 ? 'day' : 'days';
      const flame = g.streak > 0 ? '🔥 ' : '○ ';
      lines.push(`  ${flame}${boldWhite(g.streak + ' ' + streakLabel)} streak${name}  ${dim('·')} ${boldGreen(String(g.today))} ${dim('commit' + (g.today === 1 ? '' : 's') + ' today')}  ${dim('·')} ${dim(g.total + ' total')}`);
      if (g.last7) {
        const days = ['S','M','T','W','T','F','S'];
        const now = new Date();
        const labels = [];
        for (let i = 6; i >= 0; i--) {
          const d = new Date(now.getTime() - i * 86400000);
          labels.push(days[d.getDay()]);
        }
        const spark = g.last7.map(v => v ? green('■') : dim('·')).join(' ');
        const labelStr = dim(labels.join(' '));
        lines.push(`     ${labelStr}`);
        lines.push(`     ${spark}  ${dim('last 7 days')}`);
      }
      if (g.lastDate && g.streak === 0) {
        lines.push(`     ${dim('last commit: ' + g.lastDate)}`);
      }
    }
    lines.push('');
  }

  // Hacker News
  if (config.showHN) {
    lines.push(`  ${boldMagenta('HACKER NEWS')}`);
    if (!hn) {
      lines.push(`  ${dim('  (disabled)')}`);
    } else if (hn.error) {
      lines.push(`  ${dim('  unavailable: ' + hn.error)}`);
    } else if (Array.isArray(hn) && hn.length === 0) {
      lines.push(`  ${dim('  no stories')}`);
    } else {
      const maxTitle = Math.max(20, inner - 18);
      hn.forEach((s, i) => {
        const n = dim(String(i + 1).padStart(2, ' ') + '.');
        const title = truncate(s.title, maxTitle);
        const meta = dim(`▲${s.score}  ${s.comments}c`);
        lines.push(`  ${n} ${title}  ${meta}`);
      });
      lines.push(`     ${dim('https://news.ycombinator.com')}`);
    }
    lines.push('');
  }

  lines.push(`  ${dim('coffee --help for options - config: ~/.config/cockpit/coffee.json')}`);
  lines.push('');

  console.log(lines.join('\n'));
}

// --- Main ---
async function main() {
  const [weather, git, hn] = await Promise.all([
    getWeather().catch(e => ({ error: e.message })),
    Promise.resolve().then(() => getGitStreak()).catch(e => ({ error: e.message })),
    getHN().catch(e => ({ error: e.message })),
  ]);
  render({ weather, git, hn }, opts);
}


// --- GitHub Releases & native upgrades ---
const TOOL = 'coffee';
const GH_REPO = 'cockpit-sh/coffee';
const NPM_PKG = '@cockpit-dev/coffee';
const APT_PKG = 'cockpit-coffee';
const BREW_REF = 'cockpit-sh/tap/coffee';
const WINGET_ID = 'Cockpit.Coffee';
const ASSET_NAME = 'coffee.js';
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

// --- Upgrade command (runs after all helpers are defined) ---
if (opts.upgrade || opts.check) {
  doUpgrade({ check: opts.check || !opts.upgrade })
    .then(() => process.exit(0))
    .catch(e => { console.error(red('coffee upgrade: ') + (e && e.message ? e.message : e)); process.exit(1); });
} else {
  main().catch((e) => {
    console.error('coffee: ' + (e && e.message ? e.message : e));
    process.exit(1);
  });
}

