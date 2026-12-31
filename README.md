# Coffee by Cockpit

<img src="web/logo.svg" width="72" alt="Cockpit logo">

Cockpit brand assets: `logo.svg` (vector) and `logo.png` (512×512, for GitHub org avatars).

**Your terminal start page.** Weather, your local git commit streak, and top Hacker News stories — in one clean terminal UI.

> Coffee is a small, free tool by [Cockpit](https://cockpitdev.surge.sh).
> Product page: https://cockpitdev.surge.sh/coffee · Install: https://cockpitdev.surge.sh/install · Widget: https://cockpitdev.surge.sh/widget

## Install

### npm (macOS, Linux, Windows)
```bash
npm install -g @cockpit-dev/coffee
```

### Shell script (macOS / Linux)
```bash
curl -fsSL https://cockpitdev.surge.sh/install.sh | bash
```

### With sudo (system-wide)
```bash
curl -fsSL https://cockpitdev.surge.sh/install.sh | sudo bash
```

### PowerShell (Windows)
```powershell
irm https://cockpitdev.surge.sh/install.ps1 | iex
```

### Manual
Download [`coffee.js`](https://cockpitdev.surge.sh/coffee.js), put it on your `PATH`, and run it with Node 18+.

## Usage

```bash
coffee                 # full dashboard
coffee --widget        # compact one-line output (great for tmux/status bars)
coffee --json          # raw JSON output
coffee --plain         # no color / no box
coffee --location "Lisbon, PT"
coffee --units imperial
coffee --count 7
coffee --no-weather
coffee --no-git
coffee --no-hn
coffee --setup         # show config path & current settings
coffee --help
```

## Make it your start page

Add `coffee` to your shell profile so it runs on every new tab:

**zsh** (`~/.zshrc`)
```bash
coffee
```

**bash** (`~/.bashrc`)
```bash
coffee
```

**PowerShell** (`$PROFILE`)
```powershell
coffee
```

## What it shows

- **Weather** — live conditions for your location (no API key, powered by wttr.in). Auto-detects or set your own.
- **Git streak** — your consecutive-day local commit streak, today's commits, and a 7-day sparkline for the repo you're in.
- **Hacker News** — top stories with scores and comment counts.

## Widget

Use the compact widget mode in scripts and status bars:

```bash
coffee --widget
# ☕ ☀ 18°C Sunny  ·  🔥 12d streak (3 today)  ·  HN: A tiny tool that does one thing well
```

Or embed the web widget on any page:

```html
<div id="coffee-widget" data-location="Lisbon, PT" data-units="metric" data-hn="3"></div>
<script src="https://cockpitdev.surge.sh/widget.js" defer></script>
```

The web widget shows live weather and Hacker News. The git streak is a CLI-only feature (your commit history stays on your machine).

## Config

Coffee saves preferences to `~/.config/cockpit/coffee.json`.

```json
{
  "location": "Lisbon, PT",
  "units": "metric",
  "hnCount": 5,
  "showWeather": true,
  "showGit": true,
  "showHN": true
}
```

## Requirements

- Node.js 18+
- Git (optional, for streak tracking)

## License

MIT © Cockpit
