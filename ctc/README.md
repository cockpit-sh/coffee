# Cockpit Terminal Companion (CTC)

<img src="logo.svg" width="72" alt="Cockpit logo">

**A small, local-first AI helper for your terminal.** CTC helps you decide what to do next, explains commands before you run them, and suggests steps for a goal — using Ollama, WebLLM, or your own API key.

> By [Cockpit](https://cockpitdev.surge.sh) · Product page: https://cockpitdev.surge.sh/ctc · Install: https://cockpitdev.surge.sh/ctc-install

## Install

### npm (macOS, Linux, Windows)
```bash
npm install -g @cockpit-dev/ctc
```

### Shell script (macOS / Linux)
```bash
curl -fsSL https://cockpitdev.surge.sh/ctc-install.sh | bash
```

### With sudo (system-wide)
```bash
curl -fsSL https://cockpitdev.surge.sh/ctc-install.sh | sudo bash
```

### PowerShell (Windows)
```powershell
irm https://cockpitdev.surge.sh/ctc-install.ps1 | iex
```

### Manual
Download [`ctc.js`](https://cockpitdev.surge.sh/ctc.js), put it on your `PATH`, and run it with Node 18+.

## First run: choose your AI provider

The first time you run `ctc`, a short wizard asks where your AI brain should run:

1. **Ollama** — free, private, local models on your machine (`ollama.com`)
2. **WebLLM** — free, private, runs in a WebGPU browser tab (Chrome/Edge 113+) via a local bridge
3. **Your own key** — any OpenAI-compatible API (OpenAI, OpenRouter, Groq, Ollama's OpenAI API, etc.)

Your choice is saved in `~/.config/cockpit/ctc.json` (permissions `0600`). Re-run anytime with `ctc setup`.

Environment variables can also configure it non-interactively: `CTC_PROVIDER=ollama|webllm|key`, `OLLAMA_HOST`, `OLLAMA_MODEL`, `OPENAI_BASE_URL`, `OPENAI_API_KEY`, `OPENAI_MODEL`, and `CTC_CONFIG` to override the config path.

## Usage

```bash
ctc                                   # interactive chat (first run: setup wizard)
ctc "how do I find large files?"      # one-shot question
ctc explain "git status --short"      # step-by-step explanation + safety notes
ctc suggest "undo my last commit"     # exact commands for a goal
ctc plan "publish a static site"      # break a goal into terminal steps
ctc next                              # look at local git status, suggest what to do next

ctc setup                             # re-run provider wizard
ctc provider                          # show provider
ctc provider ollama                   # switch provider (ollama|webllm|key)
ctc status                            # provider, model, connectivity
ctc bridge                            # run the local WebLLM bridge manually

ctc upgrade                           # upgrade to the latest GitHub release
ctc upgrade --check                   # check for a newer version only

# Options
-m, --model <name>                    # override model for one run
--no-context                          # don't include OS/shell/git context
--json                                # structured JSON output
--plain                               # no color
```

**Safety:** CTC only *suggests* commands. It never executes anything on its own. Local context is limited to OS, shell, working directory, and `git status --short` — file contents and command history are never sent.

## Upgrading

Releases live on [GitHub](https://github.com/cockpit-sh/ctc/releases). Upgrade with:

```bash
ctc upgrade                              # uses your native install method (npm/apt/brew/winget/github)
npm install -g @cockpit-dev/ctc@latest   # if installed with npm
sudo apt upgrade cockpit-ctc             # if installed from the Cockpit apt repo
brew upgrade cockpit-sh/tap/ctc          # if installed with Homebrew
winget upgrade Cockpit.CTC               # if installed with winget
```

Or re-run the installer with `--upgrade` / `-Upgrade`.

## License

MIT — see [LICENSE](LICENSE).
