#!/usr/bin/env node
/**
 * Cockpit Terminal Companion (CTC)
 * A small, local-first AI helper for your terminal.
 * Works on macOS, Linux, and Windows (PowerShell) with Node 18+.
 */

const https = require('https');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const readline = require('readline');
const { execSync, spawn } = require('child_process');

const CONFIG_PATH = process.env.CTC_CONFIG || path.join(os.homedir(), '.config', 'cockpit', 'ctc.json');
const DEFAULT_CONFIG = {
  provider: null, // 'ollama' | 'webllm' | 'key'
  ollama: { host: 'http://127.0.0.1:11434', model: 'llama3.2' },
  webllm: {
    port: 4177,
    model: 'Llama-3.2-1B-Instruct-q4f32_1-MLC',
    cdn: 'https://cdn.jsdelivr.net/npm/@mlc-ai/web-llm@0.2.79/+esm'
  },
  key: { baseUrl: 'https://api.openai.com/v1', apiKey: '', model: 'gpt-4o-mini' },
  context: true,
};

const VERSION = '1.0.0';
const argv = process.argv.slice(2);

function loadConfig() {
  try {
    if (fs.existsSync(CONFIG_PATH)) {
      const saved = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
      const e = process.env;
      return {
        ...DEFAULT_CONFIG,
        ...saved,
        provider: e.CTC_PROVIDER || saved.provider,
        ollama: {
          ...DEFAULT_CONFIG.ollama, ...(saved.ollama || {}),
          ...(e.OLLAMA_HOST ? { host: e.OLLAMA_HOST } : {}),
          ...(e.OLLAMA_MODEL ? { model: e.OLLAMA_MODEL } : {}),
        },
        webllm: { ...DEFAULT_CONFIG.webllm, ...(saved.webllm || {}) },
        key: {
          ...DEFAULT_CONFIG.key, ...(saved.key || {}),
          ...(e.OPENAI_BASE_URL ? { baseUrl: e.OPENAI_BASE_URL } : {}),
          ...(e.OPENAI_API_KEY ? { apiKey: e.OPENAI_API_KEY } : {}),
          ...(e.OPENAI_MODEL ? { model: e.OPENAI_MODEL } : {}),
        },
      };
    }
  } catch (e) {
    console.error('ctc: could not read config (' + e.message + ')');
  }
  return JSON.parse(JSON.stringify(DEFAULT_CONFIG));
}

let config = loadConfig();

function saveConfig() {
  const dir = path.dirname(CONFIG_PATH);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(config, null, 2), { mode: 0o600 });
}

// --- Styling ---
const isTTY = !!process.stdout.isTTY;
const color = isTTY && !process.env.NO_COLOR;
const c = (code, s) => color ? `\x1b[${code}m${s}\x1b[0m` : s;
const bold = s => c('1', s);
const dim = s => c('2', s);
const cyan = s => c('36', s);
const yellow = s => c('33', s);
const green = s => c('32', s);
const red = s => c('31', s);
const boldCyan = s => c('1;36', s);
const boldWhite = s => c('1;37', s);

function stripAnsi(s) { return s.replace(/\x1b\[[0-9;]*m/g, ''); }

// --- HTTP helper ---
function request(url, opts = {}) {
  return new Promise((resolve, reject) => {
    let parsed;
    try { parsed = new URL(url); } catch (e) { return reject(new Error('Invalid URL: ' + url)); }
    const mod = parsed.protocol === 'https:' ? https : http;
    const method = opts.method || 'GET';
    const body = opts.body ? (typeof opts.body === 'string' ? opts.body : JSON.stringify(opts.body)) : null;
    const headers = { ...(opts.headers || {}) };
    if (body && !headers['Content-Type']) headers['Content-Type'] = 'application/json';
    if (body) headers['Content-Length'] = Buffer.byteLength(body);
    const req = mod.request(parsed, { method, headers, timeout: opts.timeout || 60000 }, (res) => {
      if (opts.onResponse) {
        return opts.onResponse(res, resolve, reject);
      }
      let data = '';
      res.setEncoding('utf8');
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        if (res.statusCode < 200 || res.statusCode >= 300) {
          return reject(new Error(`HTTP ${res.statusCode}: ${data.slice(0, 300)}`));
        }
        if (opts.raw) return resolve(data);
        try { resolve(JSON.parse(data)); } catch (_) { resolve(data); }
      });
    });
    req.on('timeout', () => req.destroy(new Error('Request timed out')));
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

// --- Local environment context (never sends file contents or command history) ---
function shellName() {
  if (process.platform === 'win32') {
    const p = (process.env.ComSpec || '').toLowerCase();
    return p.includes('pwsh') || process.env.PSModulePath ? 'PowerShell' : 'cmd';
  }
  try {
    return path.basename(process.env.SHELL || 'bash');
  } catch (_) { return 'bash'; }
}

const GIT = process.platform === 'win32'
  ? (fs.existsSync('C:\\Program Files\\Git\\cmd\\git.exe') ? '"C:\\Program Files\\Git\\cmd\\git.exe"' : 'git')
  : 'git';

function gitInfo() {
  const run = (cmd) => execSync(cmd, { encoding: 'utf8', timeout: 1500, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  try {
    const inside = run(`${GIT} rev-parse --is-inside-work-tree`);
    if (inside !== 'true') return null;
    const branch = run(`${GIT} branch --show-current`) || '(detached)';
    const status = run(`${GIT} status --short`).split(/\r?\n/).filter(Boolean);
    const top = run(`${GIT} rev-parse --show-toplevel`);
    return { repo: top ? path.basename(top.replace(/^"|"$/g, '')) : path.basename(process.cwd()), branch, changes: status.length, statusSample: status.slice(0, 12) };
  } catch (_) { return null; }
}

function buildContext() {
  const parts = [
    `OS: ${os.platform()} (${os.release()})`,
    `Shell: ${shellName()}`,
    `Working directory: ${process.cwd()}`,
  ];
  const g = gitInfo();
  if (g) {
    parts.push(`Git repo: ${g.repo} on branch ${g.branch}, ${g.changes} changed file(s)`);
    if (g.statusSample.length) parts.push('Git status (short):\n' + g.statusSample.join('\n'));
  } else {
    parts.push('Not inside a git repository.');
  }
  return parts.join('\n');
}

function systemPrompt(includeContext = true) {
  return [
    'You are Cockpit Terminal Companion (CTC), a concise, practical AI helper living in the user\'s terminal.',
    'Rules:',
    '- Be brief and actionable. Prefer concrete steps over theory.',
    '- Put commands in fenced code blocks tagged with the user\'s shell language (`powershell` or `bash`).',
    '- When a command is destructive or has elevated privileges (sudo, rm -rf, git reset --hard, force push, etc.), add a one-line warning.',
    '- Never claim you ran a command. You only advise.',
    '- If asked what to do next, use the local git context to give tailored suggestions.',
    includeContext && config.context ? '\nLocal context (use to tailor shell syntax and advice):\n' + buildContext() : '',
  ].filter(Boolean).join('\n');
}

// --- Provider: Ollama ---
async function askOllama(messages, onToken) {
  const host = config.ollama.host.replace(/\/$/, '');
  const url = host + '/api/chat';
  let full = '';
  await request(url, {
    method: 'POST',
    body: { model: config.ollama.model, messages, stream: true },
    timeout: 120000,
    onResponse: (res, done, fail) => new Promise((resolve, reject) => {
      if (res.statusCode < 200 || res.statusCode >= 300) {
        let err = '';
        res.setEncoding('utf8');
        res.on('data', d => err += d);
        res.on('end', () => { fail(new Error(`Ollama HTTP ${res.statusCode}: ${err.slice(0, 300)}`)); done(); });
        return;
      }
      let buf = '';
      res.setEncoding('utf8');
      res.on('data', chunk => {
        buf += chunk;
        const lines = buf.split('\n');
        buf = lines.pop();
        for (const line of lines) {
          if (!line.trim()) continue;
          try {
            const j = JSON.parse(line);
            const t = j.message && j.message.content || '';
            if (t) { full += t; if (onToken) onToken(t); }
          } catch (_) {}
        }
      });
      res.on('end', () => {
        if (buf.trim()) {
          try { const j = JSON.parse(buf); const t = (j.message && j.message.content) || ''; if (t) { full += t; if (onToken) onToken(t); } } catch (_) {}
        }
        resolve(); done();
      });
      res.on('error', fail);
    })
  });
  return full;
}

// --- Provider: OpenAI-compatible key ---
async function askKey(messages, onToken) {
  const base = config.key.baseUrl.replace(/\/$/, '');
  const url = base.endsWith('/chat/completions') ? base : base + '/chat/completions';
  let full = '';
  await request(url, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + config.key.apiKey },
    body: { model: config.key.model, messages, stream: true },
    timeout: 120000,
    onResponse: (res, done, fail) => new Promise((resolve, reject) => {
      if (res.statusCode < 200 || res.statusCode >= 300) {
        let err = '';
        res.setEncoding('utf8');
        res.on('data', d => err += d);
        res.on('end', () => { fail(new Error(`API HTTP ${res.statusCode}: ${err.slice(0, 300)}`)); done(); });
        return;
      }
      let buf = '';
      res.setEncoding('utf8');
      res.on('data', chunk => {
        buf += chunk;
        const lines = buf.split('\n');
        buf = lines.pop();
        for (const line of lines) {
          const s = line.trim();
          if (!s.startsWith('data:')) continue;
          const payload = s.slice(5).trim();
          if (payload === '[DONE]') continue;
          try {
            const j = JSON.parse(payload);
            const t = j.choices && j.choices[0] && j.choices[0].delta && j.choices[0].delta.content || '';
            if (t) { full += t; if (onToken) onToken(t); }
          } catch (_) {}
        }
      });
      res.on('end', () => { resolve(); done(); });
      res.on('error', fail);
    })
  });
  return full;
}

// --- Provider: WebLLM local bridge ---
const bridgeState = {
  queue: [],
  waiting: new Map(),
  ready: false,
  status: 'Waiting for browser to load WebLLM...',
};

function bridgePage(model, cdn) {
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Cockpit Terminal Companion — WebLLM Bridge</title>
<style>
  body{font-family:system-ui,-apple-system,sans-serif;background:#FAF7F2;color:#2C241B;margin:0;padding:48px 24px;display:flex;justify-content:center}
  .card{max-width:560px;width:100%;background:#FFFDFB;border:1px solid #E6DDD1;border-radius:14px;padding:32px;box-shadow:0 8px 30px rgba(44,36,27,.06)}
  .brand{font-family:Georgia,serif;font-size:26px;font-weight:700;margin-bottom:6px}.brand span{color:#C86A3A}
  .sub{color:#6A6259;font-size:14px;margin-bottom:24px}
  .dot{display:inline-block;width:10px;height:10px;border-radius:50%;background:#E8C468;margin-right:8px}
  .dot.ready{background:#6B8F71}.dot.err{background:#C86A3A}
  pre{background:#F6F1EA;border:1px solid #E8DFD3;border-radius:8px;padding:14px;font:13px ui-monospace,Menlo,Consolas,monospace;white-space:pre-wrap;word-break:break-word;color:#2C241B}
  .small{font-size:12px;color:#8A8279;margin-top:16px;line-height:1.7}
</style></head><body><div class="card">
  <div class="brand">cock<span>pit</span> terminal companion</div>
  <div class="sub">WebLLM bridge — keep this tab open while you use <code>ctc</code></div>
  <div><span class="dot" id="dot"></span><span id="status">Loading WebLLM engine...</span></div>
  <pre id="detail">Model: ${model.replace(/[<>&"]/g, '')}</pre>
  <div class="small">The model runs entirely in your browser with WebGPU. Prompts are sent from your local <code>ctc</code> CLI to this local bridge, never to Cockpit servers. Requires a WebGPU-capable browser (Chrome/Edge 113+).</div>
</div>
<script type="module">
  const base = location.origin;
  const setStatus = async (text, ready=false, err=false) => {
    document.getElementById('status').textContent = text;
    document.getElementById('detail').textContent = document.getElementById('detail').textContent + '\\n' + text;
    const dot = document.getElementById('dot');
    dot.className = 'dot' + (ready ? ' ready' : err ? ' err' : '');
    try { await fetch(base + '/status', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({text}) }); } catch(_){}
  };
  try {
    if (!navigator.gpu) throw new Error('WebGPU is not available in this browser. Try Chrome or Edge 113+.');
    await setStatus('Importing WebLLM runtime...');
    const webllm = await import(${JSON.stringify(cdn)});
    const engine = await webllm.CreateMLCEngine(${JSON.stringify(model)}, {
      initProgressCallback: (p) => setStatus(p.text || 'Loading model...')
    });
    await fetch(base + '/ready', { method:'POST', headers:{'Content-Type':'application/json'}, body:'{}' });
    await setStatus('Ready — waiting for prompts from ctc', true);
    while (true) {
      const q = await (await fetch(base + '/queue')).json();
      if (!q || !q.id) { await new Promise(r => setTimeout(r, 400)); continue; }
      await setStatus('Answering prompt...');
      try {
        const reply = await engine.chat.completions.create({
          messages: q.messages, temperature: 0.2, max_tokens: 1200
        });
        const content = (reply.choices && reply.choices[0] && reply.choices[0].message && reply.choices[0].message.content) || '';
        await fetch(base + '/answer/' + encodeURIComponent(q.id), {
          method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({content})
        });
      } catch (e) {
        await fetch(base + '/answer/' + encodeURIComponent(q.id), {
          method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({error: e.message || String(e)})
        });
      }
      await setStatus('Ready — waiting for prompts from ctc', true);
    }
  } catch (e) {
    await setStatus('Error: ' + (e && e.message ? e.message : e), false, true);
    await fetch(base + '/ready', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({error: e.message || String(e)}) });
  }
</script></body></html>`;
}

function startBridge(port, model, cdn) {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const send = (code, obj, type = 'application/json') => {
      res.writeHead(code, { 'Content-Type': type, 'Access-Control-Allow-Origin': '*' });
      res.end(typeof obj === 'string' || Buffer.isBuffer(obj) ? obj : JSON.stringify(obj));
    };
    const readBody = () => new Promise((resolve) => {
      let data = '';
      req.setEncoding('utf8');
      req.on('data', d => data += d);
      req.on('end', () => { try { resolve(JSON.parse(data || '{}')); } catch (_) { resolve({}); } });
    });

    (async () => {
      if (req.method === 'GET' && url.pathname === '/') {
        return send(200, bridgePage(model, cdn), 'text/html; charset=utf-8');
      }
      if (req.method === 'GET' && url.pathname === '/health') {
        return send(200, { ok: true, model, ready: bridgeState.ready, status: bridgeState.status, waiting: bridgeState.queue.length });
      }
      if (req.method === 'POST' && url.pathname === '/status') {
        const b = await readBody();
        bridgeState.status = b.text || bridgeState.status;
        return send(200, { ok: true });
      }
      if (req.method === 'POST' && url.pathname === '/ready') {
        const b = await readBody();
        if (b.error) { bridgeState.ready = false; bridgeState.status = 'Error: ' + b.error; }
        else { bridgeState.ready = true; bridgeState.status = b.text || 'Ready'; }
        return send(200, { ok: true });
      }
      if (req.method === 'GET' && url.pathname === '/queue') {
        if (bridgeState.queue.length) {
          const item = bridgeState.queue.shift();
          return send(200, item);
        }
        return send(200, {});
      }
      if (req.method === 'POST' && url.pathname === '/ask') {
        const b = await readBody();
        if (!b.messages || !Array.isArray(b.messages)) return send(400, { error: 'messages required' });
        const id = Math.random().toString(36).slice(2) + Date.now().toString(36);
        return new Promise((resolve) => {
          const timer = setTimeout(() => {
            bridgeState.waiting.delete(id);
            send(504, { error: 'WebLLM timed out. Is the bridge tab still open?' });
            resolve();
          }, 180000);
          bridgeState.waiting.set(id, {
            reply: (payload) => {
              clearTimeout(timer);
              bridgeState.waiting.delete(id);
              if (payload.error) send(502, { error: payload.error });
              else send(200, { content: payload.content || '' });
              resolve();
            }
          });
          bridgeState.queue.push({ id, messages: b.messages });
        });
      }
      const m = url.pathname.match(/^\/answer\/([^/]+)$/);
      if (req.method === 'POST' && m) {
        const b = await readBody();
        const entry = bridgeState.waiting.get(decodeURIComponent(m[1]));
        if (entry) entry.reply(b);
        return send(200, { ok: true });
      }
      return send(404, { error: 'Not found' });
    })().catch(e => send(500, { error: e.message }));
  });
  server.listen(port, '127.0.0.1', () => {
    console.log(boldCyan('  ☕ Cockpit Terminal Companion — WebLLM bridge'));
    console.log('  Local URL: ' + cyan(`http://127.0.0.1:${port}`));
    console.log('  Model: ' + dim(model));
    console.log('  Keep this running and the browser tab open while using ctc.\n');
  });
  return server;
}

function openBrowser(url) {
  try {
    if (process.platform === 'win32') spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' }).unref();
    else if (process.platform === 'darwin') spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
    else spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
  } catch (_) {}
}

function bridgeHealth(port) {
  return request(`http://127.0.0.1:${port}/health`, { timeout: 1500 }).catch(() => null);
}

async function ensureBridge() {
  const port = config.webllm.port;
  let health = await bridgeHealth(port);
  if (!health) {
    console.log(dim('  → Starting local WebLLM bridge...'));
    const child = spawn(process.execPath, [__filename, 'bridge'], {
      detached: true, stdio: 'ignore',
      env: { ...process.env, CTC_CONFIG: CONFIG_PATH }
    });
    child.unref();
    for (let i = 0; i < 20; i++) {
      await new Promise(r => setTimeout(r, 250));
      health = await bridgeHealth(port);
      if (health) break;
    }
    if (!health) throw new Error('Could not start WebLLM bridge. Run "ctc bridge" manually.');
    console.log('  → Open ' + cyan(`http://127.0.0.1:${port}`) + ' in a WebGPU browser to load the model.');
    openBrowser(`http://127.0.0.1:${port}`);
  } else if (!health.ready) {
    console.log('  → Opening ' + cyan(`http://127.0.0.1:${port}`) + ' — waiting for WebLLM model to load...');
    openBrowser(`http://127.0.0.1:${port}`);
  }
  const start = Date.now();
  let lastMsg = '';
  while (Date.now() - start < 240000) {
    health = await bridgeHealth(port);
    if (health && health.error) throw new Error('WebLLM: ' + health.error);
    if (health && health.ready) return port;
    if (health && health.status && health.status !== lastMsg) {
      lastMsg = health.status;
      console.log(dim('  · ' + lastMsg));
    }
    await new Promise(r => setTimeout(r, 1500));
  }
  throw new Error('WebLLM model did not become ready in time. Keep the bridge tab open and try again.');
}

async function askWebLLM(messages, onToken) {
  const port = await ensureBridge();
  const res = await request(`http://127.0.0.1:${port}/ask`, {
    method: 'POST', body: { messages }, timeout: 190000
  });
  const text = res.content || '';
  if (onToken && text) onToken(text);
  return text;
}

async function ask(messages, onToken) {
  const p = config.provider;
  if (p === 'ollama') return askOllama(messages, onToken);
  if (p === 'key') return askKey(messages, onToken);
  if (p === 'webllm') return askWebLLM(messages, onToken);
  throw new Error('No provider configured. Run "ctc setup" first.');
}

// --- Interactive prompts / setup wizard ---
function question(rl, prompt, def = '', hidden = false) {
  return new Promise((resolve) => {
    const orig = rl._writeToOutput;
    if (hidden) rl._writeToOutput = function (s) { if (s.length > 1) orig.call(this, s); };
    const suffix = def ? ` [${def}]` : '';
    rl.question(`${prompt}${suffix}: `, (ans) => {
      if (hidden) rl._writeToOutput = orig;
      resolve((ans || '').trim() || def);
    });
  });
}

async function ollamaModels(host) {
  try {
    const r = await request(host.replace(/\/$/, '') + '/api/tags', { timeout: 2000 });
    return (r.models || []).map(m => m.name).filter(Boolean);
  } catch (_) { return []; }
}

function envDefaults() {
  return {
    provider: process.env.CTC_PROVIDER || null,
    ollamaHost: process.env.OLLAMA_HOST || null,
    ollamaModel: process.env.OLLAMA_MODEL || null,
    baseUrl: process.env.OPENAI_BASE_URL || null,
    apiKey: process.env.OPENAI_API_KEY || null,
    model: process.env.OPENAI_MODEL || null,
  };
}

async function setupWizard() {
  const env = envDefaults();
  console.log('');
  console.log(boldCyan('  Cockpit Terminal Companion (CTC)') + dim('  ·  first-time setup'));
  console.log('');
  console.log('  Pick where your AI brain runs:');
  console.log(`  ${bold('1) Ollama')}       ${dim('local models on your machine (free, private)')}`);
  console.log(`  ${bold('2) WebLLM')}       ${dim('runs in your browser with WebGPU (free, private)')}`);
  console.log(`  ${bold('3) Your own key')} ${dim('OpenAI-compatible API (OpenAI, OpenRouter, Groq, ...)')}`);
  console.log('');

  let provider = env.provider;
  if (provider && ['ollama', 'webllm', 'key'].includes(provider.toLowerCase())) {
    provider = provider.toLowerCase();
    console.log(dim(`  Using CTC_PROVIDER=${provider}`));
  }

  if (!provider) {
    if (!process.stdin.isTTY) {
      console.error(red('  ✗ No provider configured and no interactive terminal.'));
      console.error('  Run "ctc setup" in a terminal, or set CTC_PROVIDER=ollama|webllm|key');
      console.error('  (with OLLAMA_HOST / OPENAI_API_KEY / OPENAI_BASE_URL as appropriate).');
      process.exit(1);
    }
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    const choice = await question(rl, '  Choose [1/2/3]', '1');
    provider = { '1': 'ollama', '2': 'webllm', '3': 'key', ollama: 'ollama', webllm: 'webllm', key: 'key' }[choice.toLowerCase()] || 'ollama';

    console.log('');
    if (provider === 'ollama') {
      const host = env.ollamaHost || await question(rl, '  Ollama host', config.ollama.host);
      config.ollama.host = host;
      console.log(dim('  → Checking Ollama for installed models...'));
      const models = await ollamaModels(host);
      if (models.length) {
        console.log('  Found models:');
        models.forEach((m, i) => console.log(`    ${i + 1}) ${m}`));
        const pick = await question(rl, '  Pick a model (number or name)', '1');
        config.ollama.model = /^\d+$/.test(pick) && models[parseInt(pick, 10) - 1] ? models[parseInt(pick, 10) - 1] : pick;
      } else {
        console.log(dim('  → No Ollama server reachable or no models found yet.'));
        console.log(dim('    Install Ollama from https://ollama.com and run: ollama pull llama3.2'));
        config.ollama.model = await question(rl, '  Model name', env.ollamaModel || config.ollama.model);
      }
    } else if (provider === 'webllm') {
      console.log('  WebLLM runs in a WebGPU browser tab (Chrome/Edge 113+).');
      console.log(dim('  ctc will start a local bridge and open the model page when needed.'));
      config.webllm.model = await question(rl, '  WebLLM model id', config.webllm.model);
      config.webllm.port = parseInt(await question(rl, '  Local bridge port', String(config.webllm.port)), 10) || 4177;
    } else {
      console.log('  Works with any OpenAI-compatible chat completions endpoint.');
      config.key.baseUrl = await question(rl, '  API base URL', env.baseUrl || config.key.baseUrl);
      config.key.apiKey = await question(rl, '  API key', env.apiKey || '', true);
      config.key.model = await question(rl, '  Model', env.model || config.key.model);
    }
    rl.close();
  } else {
    if (provider === 'ollama') {
      config.ollama.host = env.ollamaHost || config.ollama.host;
      config.ollama.model = env.ollamaModel || config.ollama.model;
    } else if (provider === 'key') {
      config.key.baseUrl = env.baseUrl || config.key.baseUrl;
      config.key.apiKey = env.apiKey || config.key.apiKey;
      config.key.model = env.model || config.key.model;
      if (!config.key.apiKey) throw new Error('OPENAI_API_KEY is required for provider=key');
    }
  }

  config.provider = provider;
  saveConfig();
  console.log('');
  console.log(green('  ✓ Configured: ' + providerLabel()));
  console.log(dim('  Config saved to ' + CONFIG_PATH));
  console.log('');
  console.log('  Try it: ' + bold('ctc "how do I find the largest files in this folder?"'));
  console.log('  Or just run ' + bold('ctc') + ' for an interactive chat.');
  console.log('');
}

function providerLabel() {
  if (config.provider === 'ollama') return `Ollama (${config.ollama.model} @ ${config.ollama.host})`;
  if (config.provider === 'webllm') return `WebLLM (${config.webllm.model}, port ${config.webllm.port})`;
  if (config.provider === 'key') return `API key (${config.key.model} @ ${config.key.baseUrl})`;
  return '(none)';
}

// --- Interactive chat loop ---
async function startREPL() {
  console.log(boldCyan('  ☕ Cockpit Terminal Companion') + dim(' · ' + providerLabel()));
  console.log(dim('  Type /help for commands, /exit to quit. Commands are suggested, never auto-run.'));
  console.log('');
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, prompt: cyan('ctc') + dim(' › ') + (color ? '\x1b[0m' : '') });
  rl.prompt();
  rl.on('line', async (line) => {
    const text = line.trim();
    if (!text) return rl.prompt();
    const low = text.toLowerCase();
    if (['/exit', '/quit', 'exit', 'quit'].includes(low)) return rl.close();
    if (low === '/clear') { console.clear(); return rl.prompt(); }
    if (low === '/help') {
      console.log(dim('  /help      show this help'));
      console.log(dim('  /provider  show current provider'));
      console.log(dim('  /setup     re-run provider setup'));
      console.log(dim('  /context   toggle local git/OS context'));
      console.log(dim('  /exit      quit'));
      return rl.prompt();
    }
    if (low === '/provider') { console.log('  ' + providerLabel()); return rl.prompt(); }
    if (low === '/setup') { rl.close(); await setupWizard(); return startREPL(); }
    if (low === '/context') {
      config.context = !config.context; saveConfig();
      console.log('  Local context ' + (config.context ? green('on') : dim('off')));
      return rl.prompt();
    }
    rl.pause();
    try {
      process.stdout.write('\n' + boldCyan('  ctc') + ' ');
      const answer = await ask([
        { role: 'system', content: systemPrompt() },
        { role: 'user', content: text }
      ], (t) => process.stdout.write(t));
      if (!answer) process.stdout.write(dim('(no response)'));
      console.log('\n');
    } catch (e) {
      console.log('\n' + red('  ✗ ' + (e.message || e)) + '\n');
    }
    rl.resume();
    rl.prompt();
  });
  rl.on('close', () => { console.log(''); process.exit(0); });
}

// --- Argument parsing ---
function parseArgs() {
  const o = { command: 'chat', args: [], json: false, plain: false, noContext: false, model: null, check: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h' || a === 'help') o.command = 'help';
    else if (a === '--version' || a === '-v') o.command = 'version';
    else if (a === '--setup' || a === 'setup') o.command = 'setup';
    else if (a === 'provider') { o.command = 'provider'; if (argv[i + 1] && !argv[i + 1].startsWith('-')) o.args.push(argv[++i]); }
    else if (a === 'status') o.command = 'status';
    else if (a === 'bridge') o.command = 'bridge';
    else if (a === 'ask' || a === 'explain' || a === 'suggest' || a === 'plan' || a === 'next') {
      o.command = a;
      if (a !== 'next') { while (argv[i + 1] && !argv[i + 1].startsWith('-')) o.args.push(argv[++i]); }
    }
    else if (a === '--json') o.json = true;
    else if (a === '--plain') o.plain = true;
    else if (a === '--no-context') o.noContext = true;
    else if (a === 'upgrade' || a === '--upgrade') o.command = 'upgrade';
    else if (a === '--check') o.check = true;
    else if (a === '--model' || a === '-m') { o.model = argv[++i]; }
    else o.args.push(a);
  }
  if (o.model) {
    if (config.provider === 'ollama') config.ollama.model = o.model;
    else if (config.provider === 'key') config.key.model = o.model;
    else if (config.provider === 'webllm') config.webllm.model = o.model;
  }
  return o;
}

function help() {
  console.log(`
  Cockpit Terminal Companion (CTC) ☕ — a small AI helper in your terminal

  Usage: ctc [command] [options]

  Commands:
    ctc                       Interactive chat (first run: provider setup)
    ctc "question"            Ask a one-shot question
    ctc ask "question"        Same as above
    ctc explain "<command>"   Explain a command step by step, with safety notes
    ctc suggest "<goal>"      Suggest commands / steps for a goal
    ctc plan "<goal>"         Break a goal into terminal steps
    ctc next                  Look at local git status and suggest what to do next
    ctc setup                 Re-run first-time provider setup
    ctc provider [name]       Show or switch provider (ollama|webllm|key)
    ctc status                Show provider, model, and connectivity
    ctc bridge                Run the local WebLLM bridge manually
    ctc upgrade               Upgrade ctc to the latest GitHub release
    ctc upgrade --check       Check for a newer version without upgrading

  Options:
    -h, --help                Show this help
    -v, --version             Show version
    -m, --model <name>        Override model for this run
        --json                Output structured JSON
        --plain               No color / plain text
        --no-context          Don't include OS/shell/git context
        --check               With upgrade: check only

  Providers (chosen on first run):
    ollama   Local models via https://ollama.com
    webllm   In-browser WebGPU via a local bridge (Chrome/Edge 113+)
    key      Your own OpenAI-compatible API key

  Releases: https://github.com/cockpit-sh/ctc/releases
  Config: ${CONFIG_PATH}
  CTC only suggests commands — it never executes them.
`);
}

function promptFor(command, args) {
  const q = args.join(' ').trim();
  switch (command) {
    case 'explain':
      return `Explain this shell command step by step and flag any risks:\n\n${q}`;
    case 'suggest':
      return `I want to: ${q}\nSuggest the exact commands to run in my shell, in order, and briefly why.`;
    case 'plan':
      return `Break this goal into a short, practical sequence of terminal steps: ${q}`;
    case 'next':
      return `Based on my local git context, what should I do next? Give concrete commands and a brief reason.`;
    default:
      return q;
  }
}

async function main() {
  const o = parseArgs();
  if (o.command === 'help') return help();
  if (o.command === 'version') return console.log('ctc ' + VERSION);
  if (o.command === 'setup') return setupWizard();

  if (o.command === 'provider') {
    const target = o.args[0];
    if (!target) return console.log('  ' + providerLabel() + '\n  Config: ' + CONFIG_PATH);
    if (!['ollama', 'webllm', 'key'].includes(target)) throw new Error('Provider must be ollama, webllm, or key');
    config.provider = target;
    saveConfig();
    console.log(green('  ✓ Switched to ' + providerLabel()));
    return;
  }

  if (o.command === 'status') {
    let conn = dim('not checked');
    if (config.provider === 'ollama') {
      const models = await ollamaModels(config.ollama.host);
      conn = models.length ? green('reachable (' + models.length + ' model' + (models.length === 1 ? '' : 's') + ')') : yellow('unreachable or no models');
    } else if (config.provider === 'webllm') {
      const h = await bridgeHealth(config.webllm.port);
      conn = h ? (h.ready ? green('bridge ready') : yellow('bridge running, model loading')) : yellow('bridge not running (starts on first ask)');
    } else if (config.provider === 'key') {
      conn = config.key.apiKey ? green('API key set') : red('missing API key');
    }
    console.log('');
    console.log(boldCyan('  ☕ Cockpit Terminal Companion') + ' v' + VERSION);
    console.log('  Provider: ' + boldWhite(config.provider || '(not configured)'));
    console.log('  Details:  ' + providerLabel());
    console.log('  Status:   ' + conn);
    console.log('  Config:   ' + dim(CONFIG_PATH));
    console.log('  Context:  ' + (config.context ? 'on' : 'off'));
    console.log('');
    return;
  }

  if (o.command === 'upgrade') return doUpgrade({ check: o.check });

  if (o.command === 'bridge') {
    startBridge(config.webllm.port, config.webllm.model, config.webllm.cdn);
    return;
  }

  // Ensure provider exists (first-run wizard)
  if (!config.provider) {
    if (o.command === 'chat' && o.args.length === 0 && process.stdin.isTTY) {
      await setupWizard();
      return startREPL();
    }
    await setupWizard();
    if (!config.provider) process.exit(1);
  }

  // Interactive chat when no question given
  if ((o.command === 'chat' || o.command === 'ask') && o.args.length === 0) {
    if (process.stdin.isTTY && !o.json) return startREPL();
    throw new Error('Give a question, e.g. ctc "how do I list large files?" — or run ctc interactively in a terminal.');
  }

  const questionText = promptFor(o.command === 'chat' ? 'ask' : o.command, o.args);
  const messages = [
    { role: 'system', content: systemPrompt(!o.noContext) },
    { role: 'user', content: questionText },
  ];

  if (o.json) {
    const answer = await ask(messages);
    return console.log(JSON.stringify({ provider: config.provider, model: config.provider === 'ollama' ? config.ollama.model : config.provider === 'key' ? config.key.model : config.webllm.model, question: questionText, answer }, null, 2));
  }

  if (!color || o.plain || !process.stdout.isTTY) {
    const answer = await ask(messages);
    return console.log(answer);
  }

  process.stdout.write(boldCyan('  ctc') + ' ');
  const answer = await ask(messages, t => process.stdout.write(t));
  if (!answer) process.stdout.write(dim('(no response)'));
  console.log('\n');
}


// --- GitHub Releases & native upgrades ---
const TOOL = 'ctc';
const GH_REPO = 'cockpit-sh/ctc';
const NPM_PKG = '@cockpit-dev/ctc';
const APT_PKG = 'cockpit-ctc';
const BREW_REF = 'cockpit-sh/tap/ctc';
const WINGET_ID = 'Cockpit.CTC';
const ASSET_NAME = 'ctc.js';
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

main().catch(e => {
  console.error(red('ctc: ') + (e && e.message ? e.message : e));
  process.exit(1);
});

